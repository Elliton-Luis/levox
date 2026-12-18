import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Server } from 'node:http';
import { checkRateLimit, getClientIp, isOriginAllowed } from './rateLimit.js';
import {
  generateShortId,
  generateToken,
  getRoom,
  hashToken,
  safeEqualHex,
  updateRoom,
} from './store.js';
import type {
  ActiveRoom,
  ChatMessage,
  Participant,
  PendingJoinRequest,
  RoomRecord,
} from './types.js';

const activeRooms = new Map<string, ActiveRoom>();
const MAX_PARTICIPANTS_PER_ROOM = 10;
const MAX_PENDING_REQUESTS = 5;

interface WsMeta {
  roomId?: string;
  peerId?: string;
  requestId?: string;
  isAlive: boolean;
  msgCount: number;
  msgResetAt: number;
}

const wsMetaMap = new WeakMap<WebSocket, WsMeta>();

export function getActiveParticipantCount(roomId: string): number {
  return activeRooms.get(roomId)?.participants.size ?? 0;
}

function send(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room: ActiveRoom, payload: unknown, excludePeerId?: string): void {
  const raw = JSON.stringify(payload);
  for (const p of room.participants.values()) {
    if (p.peerId !== excludePeerId && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(raw);
    }
  }
}

function getOrCreateActiveRoom(roomId: string): ActiveRoom {
  let active = activeRooms.get(roomId);
  if (!active) {
    active = {
      roomId,
      participants: new Map(),
      chatHistory: [],
      boardStrokes: [],
      polls: [],
      clock: {
        mode: 'stopwatch',
        running: false,
        accumulatedMs: 0,
        startedAt: null,
        durationMs: 5 * 60 * 1000,
      },
      pendingRequests: new Map(),
    };
    activeRooms.set(roomId, active);
  }
  return active;
}

function hasOwnerInRoom(active: ActiveRoom): boolean {
  for (const p of active.participants.values()) {
    if (p.isOwner) return true;
  }
  return false;
}

function getOwnerParticipant(active: ActiveRoom): Participant | undefined {
  for (const p of active.participants.values()) {
    if (p.isOwner) return p;
  }
  return undefined;
}

function getPublicParticipants(active: ActiveRoom) {
  return Array.from(active.participants.values()).map((p) => ({
    peerId: p.peerId,
    memberId: p.memberId,
    name: p.name,
    isOwner: p.isOwner,
    audioEnabled: p.audioEnabled,
    videoEnabled: p.videoEnabled,
    screenEnabled: p.screenEnabled,
    tag: p.tag || '',
    subtitle: p.subtitle || '',
    speakingColor: p.speakingColor || '',
  }));
}

function getVoteSummary(active: ActiveRoom, req: PendingJoinRequest) {
  const totalVoters = active.participants.size;
  const needed = totalVoters > 0 ? Math.floor(totalVoters / 2) + 1 : 1;
  let yesCount = 0;
  let noCount = 0;

  for (const [voterPeerId, vote] of req.votes.entries()) {
    if (!active.participants.has(voterPeerId)) {
      req.votes.delete(voterPeerId);
      continue;
    }
    if (vote) yesCount++;
    else noCount++;
  }

  return { totalVoters, needed, yesCount, noCount };
}

function serializeJoinRequest(active: ActiveRoom, req: PendingJoinRequest) {
  const ownerPresent = hasOwnerInRoom(active);
  const summary = getVoteSummary(active, req);
  return {
    requestId: req.requestId,
    name: req.name,
    mode: ownerPresent ? ('owner' as const) : ('vote' as const),
    ...summary,
  };
}

function notifyPendingRequestsState(active: ActiveRoom): void {
  if (active.pendingRequests.size === 0) return;

  const owner = getOwnerParticipant(active);
  const totalParticipants = active.participants.size;

  for (const req of active.pendingRequests.values()) {
    if (totalParticipants === 0) {
      req.votes.clear();
      send(req.ws, {
        type: 'waiting',
        requestId: req.requestId,
        mode: 'empty',
        message: 'Aguardando o dono ou um membro aprovado entrar na sala...',
      });
      continue;
    }

    if (owner) {
      send(req.ws, {
        type: 'waiting',
        requestId: req.requestId,
        mode: 'owner',
        message: 'Aguardando o dono da sala aceitar sua entrada...',
      });
      send(owner.ws, {
        type: 'join-request',
        request: serializeJoinRequest(active, req),
      });
    } else {
      const serialized = serializeJoinRequest(active, req);
      send(req.ws, {
        type: 'waiting',
        requestId: req.requestId,
        mode: 'vote',
        yesCount: serialized.yesCount,
        noCount: serialized.noCount,
        needed: serialized.needed,
        totalVoters: serialized.totalVoters,
        message: `Votação aberta entre os participantes (${serialized.yesCount}/${serialized.needed} votos necessários)...`,
      });
      broadcast(active, {
        type: 'join-request',
        request: serialized,
      });
    }
  }
}

function admitParticipant(
  room: RoomRecord,
  active: ActiveRoom,
  ws: WebSocket,
  options: {
    name: string;
    isOwner: boolean;
    memberId: string;
    memberToken?: string;
    audioEnabled: boolean;
    videoEnabled: boolean;
  }
): void {
  const peerId = generateShortId();
  const participant: Participant = {
    peerId,
    memberId: options.memberId,
    name: options.name,
    isOwner: options.isOwner,
    audioEnabled: options.audioEnabled,
    videoEnabled: options.videoEnabled,
    screenEnabled: false,
    ws,
  };

  const meta = wsMetaMap.get(ws);
  if (meta) {
    meta.roomId = room.id;
    meta.peerId = peerId;
    meta.requestId = undefined;
  }

  const existingPeers = getPublicParticipants(active);
  active.participants.set(peerId, participant);

  send(ws, {
    type: 'joined',
    peerId,
    memberId: participant.memberId,
    memberToken: options.memberToken,
    isOwner: participant.isOwner,
    room: {
      id: room.id,
      name: room.name,
      requireApprovalEveryTime: room.requireApprovalEveryTime,
      locked: Boolean(room.locked),
    },
    peers: existingPeers,
    chatHistory: active.chatHistory,
    boardStrokes: active.boardStrokes,
    polls: active.polls,
    clock: active.clock,
  });

  broadcast(
    active,
    {
      type: 'peer-joined',
      peer: {
        peerId: participant.peerId,
        memberId: participant.memberId,
        name: participant.name,
        isOwner: participant.isOwner,
        audioEnabled: participant.audioEnabled,
        videoEnabled: participant.videoEnabled,
        screenEnabled: participant.screenEnabled,
        tag: participant.tag || '',
        subtitle: participant.subtitle || '',
        speakingColor: participant.speakingColor || '',
      },
    },
    peerId
  );

  // Notify newly joined approved member/owner about any waiting requests
  notifyPendingRequestsState(active);
}

function approvePendingRequest(room: RoomRecord, active: ActiveRoom, req: PendingJoinRequest): void {
  active.pendingRequests.delete(req.requestId);

  let memberId = generateShortId();
  const existing = room.approvedMembers[req.candidateTokenHash];
  if (existing) {
    memberId = existing.memberId;
    existing.name = req.name;
  } else {
    room.approvedMembers[req.candidateTokenHash] = {
      memberId,
      name: req.name,
      approvedAt: Date.now(),
    };
  }
  updateRoom(room);

  broadcast(active, { type: 'join-request-resolved', requestId: req.requestId, approved: true });

  admitParticipant(room, active, req.ws, {
    name: req.name,
    isOwner: false,
    memberId,
    memberToken: req.candidateToken,
    audioEnabled: false,
    videoEnabled: false,
  });
}

function denyPendingRequest(active: ActiveRoom, req: PendingJoinRequest, reason = 'Entrada recusada.'): void {
  active.pendingRequests.delete(req.requestId);
  const meta = wsMetaMap.get(req.ws);
  if (meta) {
    meta.requestId = undefined;
  }
  send(req.ws, { type: 'join-denied', reason });
  broadcast(active, { type: 'join-request-resolved', requestId: req.requestId, approved: false });
}

function evaluateVotesForRequest(room: RoomRecord, active: ActiveRoom, req: PendingJoinRequest): void {
  if (active.participants.size === 0) return;

  const { totalVoters, needed, yesCount, noCount } = getVoteSummary(active, req);

  if (yesCount >= needed) {
    approvePendingRequest(room, active, req);
    return;
  }

  if (noCount > totalVoters - needed) {
    denyPendingRequest(active, req, 'A maioria dos participantes não aprovou a entrada.');
    return;
  }

  const serialized = serializeJoinRequest(active, req);
  broadcast(active, { type: 'join-request', request: serialized });
  send(req.ws, {
    type: 'waiting',
    requestId: req.requestId,
    mode: 'vote',
    yesCount: serialized.yesCount,
    noCount: serialized.noCount,
    needed: serialized.needed,
    totalVoters: serialized.totalVoters,
    message: `Votação em andamento (${serialized.yesCount}/${serialized.needed} votos para entrar)...`,
  });
}

function cleanupConnection(ws: WebSocket): void {
  const meta = wsMetaMap.get(ws);
  if (!meta || !meta.roomId) return;

  const room = getRoom(meta.roomId);
  const active = activeRooms.get(meta.roomId);
  if (!active) return;

  if (meta.requestId) {
    const req = active.pendingRequests.get(meta.requestId);
    if (req) {
      active.pendingRequests.delete(meta.requestId);
      broadcast(active, { type: 'join-request-resolved', requestId: meta.requestId, approved: false });
    }
  }

  if (meta.peerId) {
    const removed = active.participants.get(meta.peerId);
    if (removed) {
      active.participants.delete(meta.peerId);
      broadcast(active, { type: 'peer-left', peerId: meta.peerId });

      // Remove this peer's votes from any pending requests
      for (const req of active.pendingRequests.values()) {
        req.votes.delete(meta.peerId);
      }

      if (active.participants.size === 0) {
        // Last participant left: 100% of ephemeral chat, board, polls and clock are wiped!
        active.chatHistory = [];
        active.boardStrokes = [];
        active.polls = [];
        active.clock = {
          mode: 'stopwatch',
          running: false,
          accumulatedMs: 0,
          startedAt: null,
          durationMs: 5 * 60 * 1000,
        };
        notifyPendingRequestsState(active);
      } else if (room) {
        // Re-evaluate votes or transition from owner->vote if owner left
        for (const req of Array.from(active.pendingRequests.values())) {
          if (!hasOwnerInRoom(active)) {
            evaluateVotesForRequest(room, active, req);
          }
        }
        notifyPendingRequestsState(active);
      }
    }
  }

  if (active.participants.size === 0 && active.pendingRequests.size === 0) {
    activeRooms.delete(active.roomId);
  }
}

export function attachSignaling(server: Server): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    verifyClient: (info, done) => {
      if (!isOriginAllowed(info.req)) {
        done(false, 403, 'Origin not allowed');
        return;
      }
      done(true);
    },
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const meta = wsMetaMap.get(ws);
      if (!meta) continue;
      if (!meta.isAlive) {
        ws.terminate();
        continue;
      }
      meta.isAlive = false;
      ws.ping();
    }
  }, 25000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`ws-conn:${ip}`, 25, 60_000)) {
      send(ws, { type: 'error', code: 'RATE_LIMIT', message: 'Muitas conexões. Aguarde um momento.' });
      ws.close(1008, 'Rate limit');
      return;
    }

    wsMetaMap.set(ws, { isAlive: true, msgCount: 0, msgResetAt: Date.now() + 10_000 });

    ws.on('pong', () => {
      const meta = wsMetaMap.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('close', () => {
      cleanupConnection(ws);
    });

    ws.on('message', (rawData) => {
      const meta = wsMetaMap.get(ws);
      if (!meta) return;
      const now = Date.now();
      if (now > meta.msgResetAt) {
        meta.msgCount = 0;
        meta.msgResetAt = now + 10_000;
      }
      meta.msgCount += 1;
      if (meta.msgCount > 80) {
        send(ws, { type: 'error', code: 'RATE_LIMIT', message: 'Muitas mensagens em pouco tempo.' });
        return;
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString('utf-8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'leave') {
        cleanupConnection(ws);
        try {
          ws.close(1000, 'leave');
        } catch {
          // Ignore
        }
        return;
      }

      if (type === 'join') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId.trim() : '';
        const name = (typeof msg.name === 'string' ? msg.name : 'Convidado').trim().slice(0, 32) || 'Convidado';
        const ownerToken = typeof msg.ownerToken === 'string' ? msg.ownerToken : '';
        const memberToken = typeof msg.memberToken === 'string' ? msg.memberToken : '';
        const pin = typeof msg.pin === 'string' ? msg.pin.trim() : '';
        const audioEnabled = Boolean(msg.audioEnabled);
        const videoEnabled = Boolean(msg.videoEnabled);

        const room = getRoom(roomId);
        if (!room) {
          send(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Sala não encontrada.' });
          return;
        }

        const active = getOrCreateActiveRoom(roomId);

        if (active.participants.size >= MAX_PARTICIPANTS_PER_ROOM) {
          send(ws, {
            type: 'join-denied',
            reason: `Sala cheia (limite máximo de ${MAX_PARTICIPANTS_PER_ROOM} pessoas).`,
          });
          return;
        }

        // 1. Check owner
        const isOwner =
          ownerToken.length > 0 && safeEqualHex(hashToken(ownerToken), room.ownerTokenHash);
        if (isOwner) {
          admitParticipant(room, active, ws, {
            name,
            isOwner: true,
            memberId: 'owner',
            audioEnabled,
            videoEnabled,
          });
          return;
        }

        if (room.locked) {
          send(ws, {
            type: 'join-denied',
            reason: 'Esta sala está trancada pelo dono no momento.',
          });
          return;
        }

        if (room.pinHash) {
          const pinOk = pin.length > 0 && safeEqualHex(hashToken(pin), room.pinHash);
          if (!pinOk) {
            send(ws, {
              type: 'error',
              code: 'PIN_INVALID',
              message: 'PIN incorreto ou obrigatório para entrar nesta sala.',
            });
            return;
          }
        }

        // 2. Check existing member token
        const candidateToken = memberToken.length >= 16 ? memberToken : generateToken();
        const candidateHash = hashToken(candidateToken);
        const approved = room.approvedMembers[candidateHash];

        if (approved && room.revokedMemberIds.includes(approved.memberId)) {
          send(ws, {
            type: 'join-denied',
            reason: 'Seu acesso a esta sala foi revogado pelo dono.',
          });
          return;
        }

        if (approved && !room.requireApprovalEveryTime) {
          approved.name = name;
          updateRoom(room);
          admitParticipant(room, active, ws, {
            name,
            isOwner: false,
            memberId: approved.memberId,
            memberToken: candidateToken,
            audioEnabled,
            videoEnabled,
          });
          return;
        }

        if (active.pendingRequests.size >= MAX_PENDING_REQUESTS) {
          send(ws, {
            type: 'join-denied',
            reason: 'Fila de espera cheia. Tente novamente em instantes.',
          });
          return;
        }

        // 3. Put in waiting room (owner approval or majority vote)
        const requestId = generateShortId();
        meta.roomId = roomId;
        meta.requestId = requestId;

        const pending: PendingJoinRequest = {
          requestId,
          name,
          candidateToken,
          candidateTokenHash: candidateHash,
          ws,
          votes: new Map(),
          createdAt: Date.now(),
        };

        active.pendingRequests.set(requestId, pending);
        notifyPendingRequestsState(active);
        return;
      }

      // All following messages require an active participant
      if (!meta.roomId || !meta.peerId) return;
      const room = getRoom(meta.roomId);
      const active = activeRooms.get(meta.roomId);
      if (!room || !active) return;

      const sender = active.participants.get(meta.peerId);
      if (!sender) return;

      if (type === 'decide-join') {
        const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
        const approve = Boolean(msg.approve);
        const pending = active.pendingRequests.get(requestId);
        if (!pending) return;

        if (sender.isOwner) {
          if (approve) {
            approvePendingRequest(room, active, pending);
          } else {
            denyPendingRequest(active, pending, 'O dono da sala não autorizou sua entrada.');
          }
          return;
        }

        // Non-owner can only vote if owner is NOT in the room
        if (hasOwnerInRoom(active)) return;

        pending.votes.set(sender.peerId, approve);
        evaluateVotesForRequest(room, active, pending);
        return;
      }

      if (type === 'signal') {
        const toPeerId = typeof msg.toPeerId === 'string' ? msg.toPeerId : '';
        const target = active.participants.get(toPeerId);
        if (!target) return;
        send(target.ws, {
          type: 'signal',
          fromPeerId: sender.peerId,
          data: msg.data,
        });
        return;
      }

      if (type === 'media-state') {
        sender.audioEnabled = Boolean(msg.audioEnabled);
        sender.videoEnabled = Boolean(msg.videoEnabled);
        sender.screenEnabled = Boolean(msg.screenEnabled);

        broadcast(
          active,
          {
            type: 'peer-media-state',
            peerId: sender.peerId,
            audioEnabled: sender.audioEnabled,
            videoEnabled: sender.videoEnabled,
            screenEnabled: sender.screenEnabled,
          },
          sender.peerId
        );
        return;
      }

      if (type === 'peer-tag') {
        const nextTag = typeof msg.tag === 'string' ? msg.tag.trim().slice(0, 48) : '';
        sender.tag = nextTag;
        broadcast(active, { type: 'peer-tag', peerId: sender.peerId, tag: nextTag }, sender.peerId);
        return;
      }

      if (type === 'peer-subtitle') {
        const nextSubtitle = typeof msg.subtitle === 'string' ? msg.subtitle.trim().slice(0, 60) : '';
        sender.subtitle = nextSubtitle;
        broadcast(
          active,
          { type: 'peer-subtitle', peerId: sender.peerId, subtitle: nextSubtitle },
          sender.peerId
        );
        return;
      }

      if (type === 'peer-color') {
        const nextColor = typeof msg.color === 'string' ? msg.color.trim().slice(0, 20) : '';
        sender.speakingColor = nextColor;
        broadcast(active, { type: 'peer-color', peerId: sender.peerId, color: nextColor }, sender.peerId);
        return;
      }

      if (type === 'poll-create') {
        if (active.polls.length >= 3) return;
        const question = typeof msg.question === 'string' ? msg.question.trim().slice(0, 120) : '';
        const rawOptions = Array.isArray(msg.options) ? msg.options : [];
        const options = rawOptions
          .filter((o): o is string => typeof o === 'string')
          .map((o) => o.trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 10);
        if (!question || options.length < 2) return;
        active.polls.push({
          id: generateShortId(),
          creatorPeerId: sender.peerId,
          creatorName: sender.name,
          question,
          options,
          votes: {},
          createdAt: Date.now(),
        });
        broadcast(active, { type: 'polls-update', polls: active.polls });
        return;
      }

      if (type === 'poll-vote') {
        const pollId = typeof msg.pollId === 'string' ? msg.pollId : '';
        const optionIndex = Number(msg.optionIndex);
        const poll = active.polls.find((p) => p.id === pollId);
        if (!poll || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= poll.options.length) {
          return;
        }
        poll.votes[sender.peerId] = optionIndex;
        broadcast(active, { type: 'polls-update', polls: active.polls });
        return;
      }

      if (type === 'poll-close') {
        const pollId = typeof msg.pollId === 'string' ? msg.pollId : '';
        const idx = active.polls.findIndex(
          (p) => p.id === pollId && (p.creatorPeerId === sender.peerId || sender.isOwner)
        );
        if (idx !== -1) {
          active.polls.splice(idx, 1);
          broadcast(active, { type: 'polls-update', polls: active.polls });
        }
        return;
      }

      if (type === 'clock-control') {
        const action = msg.action;
        const now = Date.now();
        const c = active.clock;
        if (action === 'set-mode') {
          c.mode = msg.mode === 'timer' ? 'timer' : 'stopwatch';
          c.running = false;
          c.accumulatedMs = 0;
          c.startedAt = null;
        } else if (action === 'set-timer') {
          const durationMs = Math.min(24 * 3600 * 1000, Math.max(10_000, Number(msg.durationMs) || 300_000));
          c.mode = 'timer';
          c.durationMs = durationMs;
          c.running = false;
          c.accumulatedMs = 0;
          c.startedAt = null;
        } else if (action === 'start') {
          if (!c.running) {
            c.running = true;
            c.startedAt = now;
          }
        } else if (action === 'pause') {
          if (c.running && c.startedAt !== null) {
            c.accumulatedMs += now - c.startedAt;
            c.running = false;
            c.startedAt = null;
          }
        } else if (action === 'reset') {
          c.running = false;
          c.accumulatedMs = 0;
          c.startedAt = null;
        }
        broadcast(active, { type: 'clock-update', clock: c });
        return;
      }

      if (type === 'fun-event') {
        const kind = msg.kind;
        if (kind === 'coin') {
          const result = crypto.randomInt(0, 2) === 0 ? 'Cara' : 'Coroa';
          broadcast(active, {
            type: 'fun-event',
            event: {
              id: generateShortId(),
              peerId: sender.peerId,
              name: sender.name,
              kind: 'coin',
              result,
              timestamp: Date.now(),
            },
          });
          return;
        }
        if (kind === 'dice') {
          const allowed = [4, 6, 8, 10, 12, 20, 100];
          const rawSides = Number(msg.sides);
          const sides = allowed.includes(rawSides) ? rawSides : 6;
          const count = Math.min(20, Math.max(1, Math.round(Number(msg.count) || 1)));
          const rawMod = Number(msg.modifier);
          const modifier = Number.isFinite(rawMod)
            ? Math.min(99, Math.max(-99, Math.round(rawMod)))
            : 0;
          const rolls = Array.from({ length: count }, () => crypto.randomInt(1, sides + 1));
          const result = rolls.reduce((sum, r) => sum + r, 0) + modifier;
          broadcast(active, {
            type: 'fun-event',
            event: {
              id: generateShortId(),
              peerId: sender.peerId,
              name: sender.name,
              kind: 'dice',
              count,
              sides,
              modifier,
              rolls,
              result,
              timestamp: Date.now(),
            },
          });
          return;
        }
        if (kind === 'wheel' && Array.isArray(msg.options)) {
          const options = msg.options
            .filter((o): o is string => typeof o === 'string')
            .map((o) => o.trim().slice(0, 32))
            .filter(Boolean)
            .slice(0, 12);
          if (options.length < 2) return;
          const winnerIndex = crypto.randomInt(0, options.length);
          broadcast(active, {
            type: 'fun-event',
            event: {
              id: generateShortId(),
              peerId: sender.peerId,
              name: sender.name,
              kind: 'wheel',
              options,
              winnerIndex,
              winner: options[winnerIndex],
              timestamp: Date.now(),
            },
          });
          return;
        }
      }

      if (type === 'reaction') {
        const emoji = typeof msg.emoji === 'string' ? msg.emoji.trim().slice(0, 8) : '';
        if (!emoji) return;
        broadcast(active, {
          type: 'reaction',
          reaction: {
            id: generateShortId(),
            peerId: sender.peerId,
            name: sender.name,
            emoji,
          },
        });
        return;
      }

      if (type === 'chat-send') {
        const rawText = typeof msg.text === 'string' ? msg.text.trim() : '';
        if (!rawText) return;
        const text = rawText.slice(0, 2000);

        const chatMessage: ChatMessage = {
          id: generateShortId(),
          peerId: sender.peerId,
          memberId: sender.memberId,
          name: sender.name,
          text,
          timestamp: Date.now(),
        };

        active.chatHistory.push(chatMessage);
        broadcast(active, { type: 'chat-message', message: chatMessage });
        return;
      }

      if (type === 'board-stroke') {
        const stroke = msg.stroke as Record<string, unknown> | undefined;
        if (!stroke || typeof stroke.id !== 'string' || !Array.isArray(stroke.points)) return;
        const allowedTools = [
          'pen',
          'eraser',
          'rect',
          'circle',
          'line',
          'arrow',
          'text',
          'stickman',
        ] as const;
        const tool =
          typeof stroke.tool === 'string' &&
          (allowedTools as readonly string[]).includes(stroke.tool)
            ? (stroke.tool as (typeof allowedTools)[number])
            : 'pen';
        const cleanStroke = {
          id: stroke.id.slice(0, 32),
          peerId: sender.peerId,
          tool,
          color: typeof stroke.color === 'string' ? stroke.color.slice(0, 20) : '#3b82f6',
          width: typeof stroke.width === 'number' ? Math.min(20, Math.max(1, stroke.width)) : 3,
          text: typeof stroke.text === 'string' ? stroke.text.slice(0, 300) : undefined,
          groupId: typeof stroke.groupId === 'string' ? stroke.groupId.slice(0, 32) : undefined,
          rotation: typeof stroke.rotation === 'number' && Number.isFinite(stroke.rotation) ? stroke.rotation : undefined,
          points: (stroke.points as Array<[number, number]>).slice(0, 2000),
        };
        active.boardStrokes.push(cleanStroke);
        broadcast(active, { type: 'board-stroke', stroke: cleanStroke }, sender.peerId);
        return;
      }

      if (type === 'board-update' && Array.isArray(msg.strokes)) {
        const updatedList: typeof active.boardStrokes = [];
        for (const item of msg.strokes.slice(0, 200)) {
          if (!item || typeof item !== 'object') continue;
          const s = item as Record<string, unknown>;
          if (typeof s.id !== 'string' || !Array.isArray(s.points)) continue;
          const idx = active.boardStrokes.findIndex((x) => x.id === s.id);
          if (idx === -1) continue;
          const existing = active.boardStrokes[idx];
          const updated = {
            ...existing,
            groupId: typeof s.groupId === 'string' && s.groupId ? s.groupId.slice(0, 32) : undefined,
            rotation: typeof s.rotation === 'number' && Number.isFinite(s.rotation) ? s.rotation : undefined,
            points: (s.points as Array<[number, number]>).slice(0, 2000),
          };
          active.boardStrokes[idx] = updated;
          updatedList.push(updated);
        }
        if (updatedList.length > 0) {
          broadcast(active, { type: 'board-update', strokes: updatedList }, sender.peerId);
        }
        return;
      }

      if (type === 'board-delete' && Array.isArray(msg.strokeIds)) {
        const ids = new Set(msg.strokeIds.filter((id): id is string => typeof id === 'string'));
        if (ids.size === 0) return;
        active.boardStrokes = active.boardStrokes.filter((s) => !ids.has(s.id));
        broadcast(active, { type: 'board-delete', strokeIds: Array.from(ids) }, sender.peerId);
        return;
      }

      if (type === 'board-undo') {
        for (let i = active.boardStrokes.length - 1; i >= 0; i--) {
          if (active.boardStrokes[i].peerId === sender.peerId) {
            const [removed] = active.boardStrokes.splice(i, 1);
            broadcast(active, { type: 'board-undo', strokeId: removed.id });
            break;
          }
        }
        return;
      }

      if (type === 'board-clear') {
        active.boardStrokes = [];
        broadcast(active, { type: 'board-clear' });
        return;
      }

      if (type === 'owner-settings') {
        if (!sender.isOwner) return;
        if (typeof msg.requireApprovalEveryTime === 'boolean') {
          room.requireApprovalEveryTime = msg.requireApprovalEveryTime;
        }
        if (typeof msg.locked === 'boolean') {
          room.locked = msg.locked;
        }
        updateRoom(room);

        broadcast(active, {
          type: 'room-settings',
          requireApprovalEveryTime: room.requireApprovalEveryTime,
          locked: Boolean(room.locked),
        });
        return;
      }

      if (type === 'owner-kick') {
        if (!sender.isOwner) return;
        const targetPeerId = typeof msg.peerId === 'string' ? msg.peerId : '';
        if (!targetPeerId || targetPeerId === sender.peerId) return;

        const target = active.participants.get(targetPeerId);
        if (target && !target.isOwner) {
          send(target.ws, {
            type: 'kicked',
            reason: 'Você foi expulso da sala pelo dono.',
          });
          target.ws.close(4002, 'Kicked');
        }
        return;
      }

      if (type === 'owner-revoke') {
        if (!sender.isOwner) return;
        const targetMemberId = typeof msg.memberId === 'string' ? msg.memberId : '';
        if (!targetMemberId || targetMemberId === 'owner') return;

        if (!room.revokedMemberIds.includes(targetMemberId)) {
          room.revokedMemberIds.push(targetMemberId);
        }
        for (const [hash, member] of Object.entries(room.approvedMembers)) {
          if (member.memberId === targetMemberId) {
            delete room.approvedMembers[hash];
          }
        }
        updateRoom(room);

        for (const p of Array.from(active.participants.values())) {
          if (p.memberId === targetMemberId) {
            send(p.ws, { type: 'revoked', reason: 'Você foi removido e revogado pelo dono da sala.' });
            p.ws.close(4003, 'Revoked');
          }
        }
      }
    });
  });

  return wss;
}
