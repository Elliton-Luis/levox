import { DurableObject } from 'cloudflare:workers';

interface ParticipantAttachment {
  kind: 'participant';
  peerId: string;
  memberId: string;
  name: string;
  isOwner: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenEnabled: boolean;
  tag?: string;
  subtitle?: string;
  speakingColor?: string;
}

interface PollItem {
  id: string;
  creatorPeerId: string;
  creatorName: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
  createdAt: number;
}

interface SharedClock {
  mode: 'stopwatch' | 'timer';
  running: boolean;
  accumulatedMs: number;
  startedAt: number | null;
  durationMs: number;
}

interface PendingAttachment {
  kind: 'pending';
  requestId: string;
  name: string;
  candidateToken: string;
  candidateTokenHash: string;
  votes: Record<string, boolean>;
}

type WsAttachment = ParticipantAttachment | PendingAttachment | { kind: 'unjoined' };

interface RoomMetaRow {
  id: string;
  name: string;
  owner_token_hash: string;
  pin_hash?: string | null;
  locked?: number;
  require_approval: number;
  created_at: number;
}

const MAX_PARTICIPANTS_PER_ROOM = 10;
const MAX_PENDING_REQUESTS = 5;

interface ChatRow {
  id: string;
  peer_id: string;
  member_id: string;
  name: string;
  text: string;
  timestamp: number;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function randomBase64Url(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export class RoomDurableObject extends DurableObject {
  private sqlReady = false;

  private ensureSchema(): void {
    if (this.sqlReady) return;
    this.ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS room_meta (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_token_hash TEXT NOT NULL,
        pin_hash TEXT,
        locked INTEGER NOT NULL DEFAULT 0,
        require_approval INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      )`
    );
    try {
      this.ctx.storage.sql.exec('ALTER TABLE room_meta ADD COLUMN pin_hash TEXT');
    } catch {
      // Column already exists
    }
    try {
      this.ctx.storage.sql.exec('ALTER TABLE room_meta ADD COLUMN locked INTEGER NOT NULL DEFAULT 0');
    } catch {
      // Column already exists
    }
    this.ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS approved_members (
        token_hash TEXT PRIMARY KEY,
        member_id TEXT NOT NULL,
        name TEXT NOT NULL,
        approved_at INTEGER NOT NULL
      )`
    );
    this.ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS revoked_members (
        member_id TEXT PRIMARY KEY
      )`
    );
    this.ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS ephemeral_chat (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL,
        peer_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        name TEXT NOT NULL,
        text TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      )`
    );
    this.ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS ephemeral_board (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL,
        peer_id TEXT NOT NULL,
        payload TEXT NOT NULL
      )`
    );
    this.ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS ephemeral_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`
    );
    this.sqlReady = true;
  }

  private getRoomMeta(): RoomMetaRow | null {
    this.ensureSchema();
    const rows = this.ctx.storage.sql.exec('SELECT * FROM room_meta LIMIT 1').toArray();
    return (rows[0] as unknown as RoomMetaRow) || null;
  }

  private getParticipants(): Array<{ ws: WebSocket; att: ParticipantAttachment }> {
    const result: Array<{ ws: WebSocket; att: ParticipantAttachment }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att && att.kind === 'participant') {
        if (ws.readyState !== 1) {
          this.handleDisconnect(ws);
          continue;
        }
        result.push({ ws, att });
      }
    }
    return result;
  }

  private getPending(): Array<{ ws: WebSocket; att: PendingAttachment }> {
    const result: Array<{ ws: WebSocket; att: PendingAttachment }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att && att.kind === 'pending') {
        if (ws.readyState !== 1) continue;
        result.push({ ws, att });
      }
    }
    return result;
  }

  private send(ws: WebSocket, payload: unknown): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Socket already closing
    }
  }

  private broadcast(payload: unknown, excludePeerId?: string): void {
    const raw = JSON.stringify(payload);
    for (const { ws, att } of this.getParticipants()) {
      if (att.peerId !== excludePeerId) {
        try {
          ws.send(raw);
        } catch {
          // Ignore closed socket
        }
      }
    }
  }

  private getChatHistory() {
    this.ensureSchema();
    const rows = this.ctx.storage.sql
      .exec('SELECT id, peer_id, member_id, name, text, timestamp FROM ephemeral_chat ORDER BY seq ASC')
      .toArray() as unknown as ChatRow[];
    return rows.map((r) => ({
      id: r.id,
      peerId: r.peer_id,
      memberId: r.member_id,
      name: r.name,
      text: r.text,
      timestamp: r.timestamp,
    }));
  }

  private getBoardStrokes() {
    this.ensureSchema();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM ephemeral_board ORDER BY seq ASC')
      .toArray();
    return rows
      .map((r) => {
        try {
          return JSON.parse(String(r.payload));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  private getPolls(): PollItem[] {
    this.ensureSchema();
    const rows = this.ctx.storage.sql
      .exec("SELECT value FROM ephemeral_kv WHERE key = 'polls'")
      .toArray();
    if (rows.length === 0) return [];
    try {
      return JSON.parse(String(rows[0].value)) as PollItem[];
    } catch {
      return [];
    }
  }

  private savePolls(polls: PollItem[]): void {
    this.ensureSchema();
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO ephemeral_kv (key, value) VALUES ('polls', ?)",
      JSON.stringify(polls)
    );
  }

  private getClock(): SharedClock {
    this.ensureSchema();
    const rows = this.ctx.storage.sql
      .exec("SELECT value FROM ephemeral_kv WHERE key = 'clock'")
      .toArray();
    if (rows.length > 0) {
      try {
        return JSON.parse(String(rows[0].value)) as SharedClock;
      } catch {
        // Fallback default
      }
    }
    return {
      mode: 'stopwatch',
      running: false,
      accumulatedMs: 0,
      startedAt: null,
      durationMs: 5 * 60 * 1000,
    };
  }

  private saveClock(clock: SharedClock): void {
    this.ensureSchema();
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO ephemeral_kv (key, value) VALUES ('clock', ?)",
      JSON.stringify(clock)
    );
  }

  private getVoteSummary(
    participants: Array<{ ws: WebSocket; att: ParticipantAttachment }>,
    pending: PendingAttachment
  ) {
    const activeIds = new Set(participants.map((p) => p.att.peerId));
    let yesCount = 0;
    let noCount = 0;
    let changed = false;

    for (const voterId of Object.keys(pending.votes)) {
      if (!activeIds.has(voterId)) {
        delete pending.votes[voterId];
        changed = true;
        continue;
      }
      if (pending.votes[voterId]) yesCount++;
      else noCount++;
    }

    const totalVoters = participants.length;
    const needed = totalVoters > 0 ? Math.floor(totalVoters / 2) + 1 : 1;
    return { totalVoters, needed, yesCount, noCount, changed };
  }

  private notifyPendingState(): void {
    const pendingList = this.getPending();
    if (pendingList.length === 0) return;

    const participants = this.getParticipants();
    const owner = participants.find((p) => p.att.isOwner);
    const totalParticipants = participants.length;

    for (const { ws, att } of pendingList) {
      if (totalParticipants === 0) {
        att.votes = {};
        ws.serializeAttachment(att);
        this.send(ws, {
          type: 'waiting',
          requestId: att.requestId,
          mode: 'empty',
          message: 'Aguardando o dono ou um membro aprovado entrar na sala...',
        });
        continue;
      }

      if (owner) {
        this.send(ws, {
          type: 'waiting',
          requestId: att.requestId,
          mode: 'owner',
          message: 'Aguardando o dono da sala aceitar sua entrada...',
        });
        this.send(owner.ws, {
          type: 'join-request',
          request: {
            requestId: att.requestId,
            name: att.name,
            mode: 'owner',
            totalVoters: totalParticipants,
            needed: 1,
            yesCount: 0,
            noCount: 0,
          },
        });
      } else {
        const summary = this.getVoteSummary(participants, att);
        if (summary.changed) ws.serializeAttachment(att);
        this.send(ws, {
          type: 'waiting',
          requestId: att.requestId,
          mode: 'vote',
          yesCount: summary.yesCount,
          noCount: summary.noCount,
          needed: summary.needed,
          totalVoters: summary.totalVoters,
          message: `Votação aberta entre os participantes (${summary.yesCount}/${summary.needed} votos necessários)...`,
        });
        this.broadcast({
          type: 'join-request',
          request: {
            requestId: att.requestId,
            name: att.name,
            mode: 'vote',
            totalVoters: summary.totalVoters,
            needed: summary.needed,
            yesCount: summary.yesCount,
            noCount: summary.noCount,
          },
        });
      }
    }
  }

  private admitParticipant(
    meta: RoomMetaRow,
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
    const existingPeers = this.getParticipants().map((p) => ({
      peerId: p.att.peerId,
      memberId: p.att.memberId,
      name: p.att.name,
      isOwner: p.att.isOwner,
      audioEnabled: p.att.audioEnabled,
      videoEnabled: p.att.videoEnabled,
      screenEnabled: p.att.screenEnabled,
      tag: p.att.tag || '',
      subtitle: p.att.subtitle || '',
      speakingColor: p.att.speakingColor || '',
    }));

    const peerId = randomHex(8);
    const att: ParticipantAttachment = {
      kind: 'participant',
      peerId,
      memberId: options.memberId,
      name: options.name,
      isOwner: options.isOwner,
      audioEnabled: options.audioEnabled,
      videoEnabled: options.videoEnabled,
      screenEnabled: false,
    };
    ws.serializeAttachment(att);

    this.send(ws, {
      type: 'joined',
      peerId,
      memberId: att.memberId,
      memberToken: options.memberToken,
      isOwner: att.isOwner,
      room: {
        id: meta.id,
        name: meta.name,
        requireApprovalEveryTime: Boolean(meta.require_approval),
        locked: Boolean(meta.locked),
      },
      peers: existingPeers,
      chatHistory: this.getChatHistory(),
      boardStrokes: this.getBoardStrokes(),
      polls: this.getPolls(),
      clock: this.getClock(),
    });

    this.broadcast(
      {
        type: 'peer-joined',
        peer: {
          peerId: att.peerId,
          memberId: att.memberId,
          name: att.name,
          isOwner: att.isOwner,
          audioEnabled: att.audioEnabled,
          videoEnabled: att.videoEnabled,
          screenEnabled: att.screenEnabled,
          tag: att.tag || '',
          subtitle: att.subtitle || '',
          speakingColor: att.speakingColor || '',
        },
      },
      peerId
    );

    this.notifyPendingState();
  }

  private approvePending(meta: RoomMetaRow, ws: WebSocket, att: PendingAttachment): void {
    const existing = this.ctx.storage.sql
      .exec('SELECT member_id FROM approved_members WHERE token_hash = ?', att.candidateTokenHash)
      .toArray();

    let memberId: string;
    if (existing.length > 0) {
      memberId = String(existing[0].member_id);
      this.ctx.storage.sql.exec(
        'UPDATE approved_members SET name = ? WHERE token_hash = ?',
        att.name,
        att.candidateTokenHash
      );
    } else {
      memberId = randomHex(8);
      this.ctx.storage.sql.exec(
        'INSERT INTO approved_members (token_hash, member_id, name, approved_at) VALUES (?, ?, ?, ?)',
        att.candidateTokenHash,
        memberId,
        att.name,
        Date.now()
      );
    }

    this.broadcast({ type: 'join-request-resolved', requestId: att.requestId, approved: true });
    this.admitParticipant(meta, ws, {
      name: att.name,
      isOwner: false,
      memberId,
      memberToken: att.candidateToken,
      audioEnabled: false,
      videoEnabled: false,
    });
  }

  private denyPending(ws: WebSocket, att: PendingAttachment, reason: string): void {
    ws.serializeAttachment({ kind: 'unjoined' } satisfies WsAttachment);
    this.send(ws, { type: 'join-denied', reason });
    this.broadcast({ type: 'join-request-resolved', requestId: att.requestId, approved: false });
  }

  private evaluateVotes(meta: RoomMetaRow, ws: WebSocket, att: PendingAttachment): void {
    const participants = this.getParticipants();
    if (participants.length === 0) return;

    const { totalVoters, needed, yesCount, noCount } = this.getVoteSummary(participants, att);
    ws.serializeAttachment(att);

    if (yesCount >= needed) {
      this.approvePending(meta, ws, att);
      return;
    }

    if (noCount > totalVoters - needed) {
      this.denyPending(ws, att, 'A maioria dos participantes não aprovou a entrada.');
      return;
    }

    this.broadcast({
      type: 'join-request',
      request: {
        requestId: att.requestId,
        name: att.name,
        mode: 'vote',
        totalVoters,
        needed,
        yesCount,
        noCount,
      },
    });
    this.send(ws, {
      type: 'waiting',
      requestId: att.requestId,
      mode: 'vote',
      yesCount,
      noCount,
      needed,
      totalVoters,
      message: `Votação em andamento (${yesCount}/${needed} votos para entrar)...`,
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/init') {
      this.ensureSchema();
      const body = (await request.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        ownerTokenHash?: string;
        pinHash?: string;
      };
      if (!body.id || !body.ownerTokenHash) {
        return Response.json({ error: 'Invalid init' }, { status: 400 });
      }
      const cleanName = (body.name || '').trim().slice(0, 60) || 'Sala Privada';
      const cleanPinHash = typeof body.pinHash === 'string' && body.pinHash ? body.pinHash : null;
      this.ctx.storage.sql.exec(
        'INSERT OR IGNORE INTO room_meta (id, name, owner_token_hash, pin_hash, locked, require_approval, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)',
        body.id,
        cleanName,
        body.ownerTokenHash,
        cleanPinHash,
        Date.now()
      );
      return Response.json({ ok: true });
    }

    if (request.method === 'GET' && url.pathname === '/info') {
      const meta = this.getRoomMeta();
      if (!meta) {
        return Response.json({ exists: false }, { status: 404 });
      }
      return Response.json({
        exists: true,
        id: meta.id,
        name: meta.name,
        requireApprovalEveryTime: Boolean(meta.require_approval),
        hasPin: Boolean(meta.pin_hash),
        locked: Boolean(meta.locked),
        activeCount: this.getParticipants().length,
      });
    }

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Expected WebSocket', { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ kind: 'unjoined' } satisfies WsAttachment);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    if (typeof rawMessage !== 'string') return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(rawMessage) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type;
    if (typeof type !== 'string') return;

    if (type === 'leave') {
      this.handleDisconnect(ws);
      try {
        ws.close(1000, 'leave');
      } catch {
        // Ignore already-closed socket
      }
      return;
    }

    const meta = this.getRoomMeta();
    const att = ws.deserializeAttachment() as WsAttachment | null;

    if (type === 'join') {
      if (!meta) {
        this.send(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Sala não encontrada.' });
        return;
      }

      const name =
        (typeof msg.name === 'string' ? msg.name : 'Convidado').trim().slice(0, 32) || 'Convidado';
      const ownerToken = typeof msg.ownerToken === 'string' ? msg.ownerToken : '';
      const memberToken = typeof msg.memberToken === 'string' ? msg.memberToken : '';
      const pin = typeof msg.pin === 'string' ? msg.pin.trim() : '';
      const audioEnabled = Boolean(msg.audioEnabled);
      const videoEnabled = Boolean(msg.videoEnabled);

      if (this.getParticipants().length >= MAX_PARTICIPANTS_PER_ROOM) {
        this.send(ws, {
          type: 'join-denied',
          reason: `Sala cheia (limite máximo de ${MAX_PARTICIPANTS_PER_ROOM} pessoas).`,
        });
        return;
      }

      if (
        ownerToken.length > 0 &&
        safeEqualHex(await sha256Hex(ownerToken), meta.owner_token_hash)
      ) {
        this.admitParticipant(meta, ws, {
          name,
          isOwner: true,
          memberId: 'owner',
          audioEnabled,
          videoEnabled,
        });
        return;
      }

      if (meta.locked) {
        this.send(ws, {
          type: 'join-denied',
          reason: 'Esta sala está trancada pelo dono no momento.',
        });
        return;
      }

      if (meta.pin_hash) {
        const pinOk = pin.length > 0 && safeEqualHex(await sha256Hex(pin), meta.pin_hash);
        if (!pinOk) {
          this.send(ws, {
            type: 'error',
            code: 'PIN_INVALID',
            message: 'PIN incorreto ou obrigatório para entrar nesta sala.',
          });
          return;
        }
      }

      const candidateToken = memberToken.length >= 16 ? memberToken : randomBase64Url(32);
      const candidateHash = await sha256Hex(candidateToken);

      const approvedRows = this.ctx.storage.sql
        .exec('SELECT member_id FROM approved_members WHERE token_hash = ?', candidateHash)
        .toArray();

      if (approvedRows.length > 0) {
        const memberId = String(approvedRows[0].member_id);
        const revokedRows = this.ctx.storage.sql
          .exec('SELECT member_id FROM revoked_members WHERE member_id = ?', memberId)
          .toArray();
        if (revokedRows.length > 0) {
          this.send(ws, {
            type: 'join-denied',
            reason: 'Seu acesso a esta sala foi revogado pelo dono.',
          });
          return;
        }

        if (!meta.require_approval) {
          this.ctx.storage.sql.exec(
            'UPDATE approved_members SET name = ? WHERE token_hash = ?',
            name,
            candidateHash
          );
          this.admitParticipant(meta, ws, {
            name,
            isOwner: false,
            memberId,
            memberToken: candidateToken,
            audioEnabled,
            videoEnabled,
          });
          return;
        }
      }

      if (this.getPending().length >= MAX_PENDING_REQUESTS) {
        this.send(ws, {
          type: 'join-denied',
          reason: 'Fila de espera cheia. Tente novamente em instantes.',
        });
        return;
      }

      const pendingAtt: PendingAttachment = {
        kind: 'pending',
        requestId: randomHex(8),
        name,
        candidateToken,
        candidateTokenHash: candidateHash,
        votes: {},
      };
      ws.serializeAttachment(pendingAtt);
      this.notifyPendingState();
      return;
    }

    if (!meta || !att || att.kind !== 'participant') return;

    if (type === 'decide-join') {
      const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
      const approve = Boolean(msg.approve);
      const target = this.getPending().find((p) => p.att.requestId === requestId);
      if (!target) return;

      if (att.isOwner) {
        if (approve) {
          this.approvePending(meta, target.ws, target.att);
        } else {
          this.denyPending(target.ws, target.att, 'O dono da sala não autorizou sua entrada.');
        }
        return;
      }

      const ownerPresent = this.getParticipants().some((p) => p.att.isOwner);
      if (ownerPresent) return;

      target.att.votes[att.peerId] = approve;
      this.evaluateVotes(meta, target.ws, target.att);
      return;
    }

    if (type === 'signal') {
      const toPeerId = typeof msg.toPeerId === 'string' ? msg.toPeerId : '';
      const target = this.getParticipants().find((p) => p.att.peerId === toPeerId);
      if (!target) return;
      this.send(target.ws, {
        type: 'signal',
        fromPeerId: att.peerId,
        data: msg.data,
      });
      return;
    }

    if (type === 'media-state') {
      att.audioEnabled = Boolean(msg.audioEnabled);
      att.videoEnabled = Boolean(msg.videoEnabled);
      att.screenEnabled = Boolean(msg.screenEnabled);
      ws.serializeAttachment(att);

      this.broadcast(
        {
          type: 'peer-media-state',
          peerId: att.peerId,
          audioEnabled: att.audioEnabled,
          videoEnabled: att.videoEnabled,
          screenEnabled: att.screenEnabled,
        },
        att.peerId
      );
      return;
    }

    if (type === 'peer-tag') {
      const nextTag = typeof msg.tag === 'string' ? msg.tag.trim().slice(0, 48) : '';
      att.tag = nextTag;
      ws.serializeAttachment(att);
      this.broadcast({ type: 'peer-tag', peerId: att.peerId, tag: nextTag }, att.peerId);
      return;
    }

    if (type === 'peer-subtitle') {
      const nextSubtitle = typeof msg.subtitle === 'string' ? msg.subtitle.trim().slice(0, 60) : '';
      att.subtitle = nextSubtitle;
      ws.serializeAttachment(att);
      this.broadcast(
        { type: 'peer-subtitle', peerId: att.peerId, subtitle: nextSubtitle },
        att.peerId
      );
      return;
    }

    if (type === 'peer-color') {
      const nextColor = typeof msg.color === 'string' ? msg.color.trim().slice(0, 20) : '';
      att.speakingColor = nextColor;
      ws.serializeAttachment(att);
      this.broadcast({ type: 'peer-color', peerId: att.peerId, color: nextColor }, att.peerId);
      return;
    }

    if (type === 'poll-create') {
      const polls = this.getPolls();
      if (polls.length >= 3) return;
      const question = typeof msg.question === 'string' ? msg.question.trim().slice(0, 120) : '';
      const rawOptions = Array.isArray(msg.options) ? msg.options : [];
      const options = rawOptions
        .filter((o): o is string => typeof o === 'string')
        .map((o) => o.trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, 10);
      if (!question || options.length < 2) return;
      polls.push({
        id: randomHex(6),
        creatorPeerId: att.peerId,
        creatorName: att.name,
        question,
        options,
        votes: {},
        createdAt: Date.now(),
      });
      this.savePolls(polls);
      this.broadcast({ type: 'polls-update', polls });
      return;
    }

    if (type === 'poll-vote') {
      const pollId = typeof msg.pollId === 'string' ? msg.pollId : '';
      const optionIndex = Number(msg.optionIndex);
      const polls = this.getPolls();
      const poll = polls.find((p) => p.id === pollId);
      if (!poll || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= poll.options.length) {
        return;
      }
      poll.votes[att.peerId] = optionIndex;
      this.savePolls(polls);
      this.broadcast({ type: 'polls-update', polls });
      return;
    }

    if (type === 'poll-close') {
      const pollId = typeof msg.pollId === 'string' ? msg.pollId : '';
      const polls = this.getPolls();
      const idx = polls.findIndex(
        (p) => p.id === pollId && (p.creatorPeerId === att.peerId || att.isOwner)
      );
      if (idx !== -1) {
        polls.splice(idx, 1);
        this.savePolls(polls);
        this.broadcast({ type: 'polls-update', polls });
      }
      return;
    }

    if (type === 'clock-control') {
      const action = msg.action;
      const now = Date.now();
      const c = this.getClock();
      if (action === 'set-mode') {
        c.mode = msg.mode === 'timer' ? 'timer' : 'stopwatch';
        c.running = false;
        c.accumulatedMs = 0;
        c.startedAt = null;
      } else if (action === 'set-timer') {
        const durationMs = Math.min(
          24 * 3600 * 1000,
          Math.max(10_000, Number(msg.durationMs) || 300_000)
        );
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
      this.saveClock(c);
      this.broadcast({ type: 'clock-update', clock: c });
      return;
    }

    if (type === 'fun-event') {
      const kind = msg.kind;
      const randBytes = crypto.getRandomValues(new Uint32Array(1))[0];

      if (kind === 'coin') {
        const result = randBytes % 2 === 0 ? 'Cara' : 'Coroa';
        this.broadcast({
          type: 'fun-event',
          event: {
            id: randomHex(6),
            peerId: att.peerId,
            name: att.name,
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
        const rollBytes = crypto.getRandomValues(new Uint32Array(count));
        const rolls = Array.from(rollBytes, (v) => (v % sides) + 1);
        const result = rolls.reduce((sum, r) => sum + r, 0) + modifier;
        this.broadcast({
          type: 'fun-event',
          event: {
            id: randomHex(6),
            peerId: att.peerId,
            name: att.name,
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
        const winnerIndex = randBytes % options.length;
        this.broadcast({
          type: 'fun-event',
          event: {
            id: randomHex(6),
            peerId: att.peerId,
            name: att.name,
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
      this.broadcast({
        type: 'reaction',
        reaction: {
          id: randomHex(6),
          peerId: att.peerId,
          name: att.name,
          emoji,
        },
      });
      return;
    }

    if (type === 'chat-send') {
      const rawText = typeof msg.text === 'string' ? msg.text.trim() : '';
      if (!rawText) return;
      const text = rawText.slice(0, 2000);
      const chatMessage = {
        id: randomHex(8),
        peerId: att.peerId,
        memberId: att.memberId,
        name: att.name,
        text,
        timestamp: Date.now(),
      };

      this.ctx.storage.sql.exec(
        'INSERT INTO ephemeral_chat (id, peer_id, member_id, name, text, timestamp) VALUES (?, ?, ?, ?, ?, ?)',
        chatMessage.id,
        chatMessage.peerId,
        chatMessage.memberId,
        chatMessage.name,
        chatMessage.text,
        chatMessage.timestamp
      );

      this.broadcast({ type: 'chat-message', message: chatMessage });
      return;
    }

    if (type === 'board-stroke') {
      const stroke = msg.stroke as Record<string, unknown> | undefined;
      if (!stroke || typeof stroke.id !== 'string' || !Array.isArray(stroke.points)) return;
      const allowedTools = ['pen', 'eraser', 'rect', 'circle', 'line', 'arrow', 'text', 'stickman'];
      const tool =
        typeof stroke.tool === 'string' && allowedTools.includes(stroke.tool)
          ? stroke.tool
          : 'pen';
      const cleanStroke = {
        id: stroke.id.slice(0, 32),
        peerId: att.peerId,
        tool,
        color: typeof stroke.color === 'string' ? stroke.color.slice(0, 20) : '#3b82f6',
        width: typeof stroke.width === 'number' ? Math.min(20, Math.max(1, stroke.width)) : 3,
        text: typeof stroke.text === 'string' ? stroke.text.slice(0, 300) : undefined,
        groupId: typeof stroke.groupId === 'string' ? stroke.groupId.slice(0, 32) : undefined,
        rotation: typeof stroke.rotation === 'number' && Number.isFinite(stroke.rotation) ? stroke.rotation : undefined,
        points: stroke.points.slice(0, 2000),
      };
      this.ctx.storage.sql.exec(
        'INSERT INTO ephemeral_board (id, peer_id, payload) VALUES (?, ?, ?)',
        cleanStroke.id,
        att.peerId,
        JSON.stringify(cleanStroke)
      );
      this.broadcast({ type: 'board-stroke', stroke: cleanStroke }, att.peerId);
      return;
    }

    if (type === 'board-update' && Array.isArray(msg.strokes)) {
      const updatedList: Array<Record<string, unknown>> = [];
      for (const item of msg.strokes.slice(0, 200)) {
        if (!item || typeof item !== 'object') continue;
        const s = item as Record<string, unknown>;
        if (typeof s.id !== 'string' || !Array.isArray(s.points)) continue;
        const rows = this.ctx.storage.sql
          .exec('SELECT seq, payload FROM ephemeral_board WHERE id = ? LIMIT 1', s.id)
          .toArray();
        if (rows.length === 0) continue;
        try {
          const existing = JSON.parse(String(rows[0].payload)) as Record<string, unknown>;
          const updated = {
            ...existing,
            groupId: typeof s.groupId === 'string' && s.groupId ? s.groupId.slice(0, 32) : undefined,
            rotation: typeof s.rotation === 'number' && Number.isFinite(s.rotation) ? s.rotation : undefined,
            points: s.points.slice(0, 2000),
          };
          this.ctx.storage.sql.exec(
            'UPDATE ephemeral_board SET payload = ? WHERE seq = ?',
            JSON.stringify(updated),
            Number(rows[0].seq)
          );
          updatedList.push(updated);
        } catch {
          // Ignore malformed row
        }
      }
      if (updatedList.length > 0) {
        this.broadcast({ type: 'board-update', strokes: updatedList }, att.peerId);
      }
      return;
    }

    if (type === 'board-delete' && Array.isArray(msg.strokeIds)) {
      const ids = msg.strokeIds.filter((id): id is string => typeof id === 'string').slice(0, 200);
      for (const id of ids) {
        this.ctx.storage.sql.exec('DELETE FROM ephemeral_board WHERE id = ?', id);
      }
      if (ids.length > 0) {
        this.broadcast({ type: 'board-delete', strokeIds: ids }, att.peerId);
      }
      return;
    }

    if (type === 'board-undo') {
      const rows = this.ctx.storage.sql
        .exec('SELECT seq, id FROM ephemeral_board WHERE peer_id = ? ORDER BY seq DESC LIMIT 1', att.peerId)
        .toArray();
      if (rows.length > 0) {
        this.ctx.storage.sql.exec('DELETE FROM ephemeral_board WHERE seq = ?', Number(rows[0].seq));
        this.broadcast({ type: 'board-undo', strokeId: String(rows[0].id) });
      }
      return;
    }

    if (type === 'board-clear') {
      this.ctx.storage.sql.exec('DELETE FROM ephemeral_board');
      this.broadcast({ type: 'board-clear' });
      return;
    }

    if (type === 'owner-settings') {
      if (!att.isOwner) return;
      const reqApproval =
        typeof msg.requireApprovalEveryTime === 'boolean'
          ? msg.requireApprovalEveryTime
          : Boolean(meta.require_approval);
      const nextLocked =
        typeof msg.locked === 'boolean' ? msg.locked : Boolean(meta.locked);
      this.ctx.storage.sql.exec(
        'UPDATE room_meta SET require_approval = ?, locked = ? WHERE id = ?',
        reqApproval ? 1 : 0,
        nextLocked ? 1 : 0,
        meta.id
      );
      this.broadcast({
        type: 'room-settings',
        requireApprovalEveryTime: reqApproval,
        locked: nextLocked,
      });
      return;
    }

    if (type === 'owner-kick') {
      if (!att.isOwner) return;
      const targetPeerId = typeof msg.peerId === 'string' ? msg.peerId : '';
      if (!targetPeerId || targetPeerId === att.peerId) return;

      for (const p of this.getParticipants()) {
        if (p.att.peerId === targetPeerId && !p.att.isOwner) {
          this.send(p.ws, {
            type: 'kicked',
            reason: 'Você foi expulso da sala pelo dono.',
          });
          p.ws.close(4002, 'Kicked');
        }
      }
      return;
    }

    if (type === 'owner-revoke') {
      if (!att.isOwner) return;
      const targetMemberId = typeof msg.memberId === 'string' ? msg.memberId : '';
      if (!targetMemberId || targetMemberId === 'owner') return;

      this.ctx.storage.sql.exec(
        'INSERT OR IGNORE INTO revoked_members (member_id) VALUES (?)',
        targetMemberId
      );
      this.ctx.storage.sql.exec(
        'DELETE FROM approved_members WHERE member_id = ?',
        targetMemberId
      );

      for (const p of this.getParticipants()) {
        if (p.att.memberId === targetMemberId) {
          this.send(p.ws, {
            type: 'revoked',
            reason: 'Você foi removido e revogado pelo dono da sala.',
          });
          p.ws.close(4003, 'Revoked');
        }
      }
    }
  }

  private handleDisconnect(ws: WebSocket): void {
    const att = ws.deserializeAttachment() as WsAttachment | null;
    if (!att || att.kind === 'unjoined') return;

    if (att.kind === 'pending') {
      this.broadcast({ type: 'join-request-resolved', requestId: att.requestId, approved: false });
      return;
    }

    if (att.kind === 'participant') {
      ws.serializeAttachment({ kind: 'unjoined' } satisfies WsAttachment);
      this.broadcast({ type: 'peer-left', peerId: att.peerId });

      const remaining = this.getParticipants();
      if (remaining.length === 0) {
        // Last participant left: wipe 100% of ephemeral chat and board!
        this.ensureSchema();
        this.ctx.storage.sql.exec('DELETE FROM ephemeral_chat');
        this.ctx.storage.sql.exec('DELETE FROM ephemeral_board');
        this.ctx.storage.sql.exec('DELETE FROM ephemeral_kv');
        this.notifyPendingState();
        return;
      }

      const meta = this.getRoomMeta();
      const ownerPresent = remaining.some((p) => p.att.isOwner);
      if (meta && !ownerPresent) {
        for (const pending of this.getPending()) {
          delete pending.att.votes[att.peerId];
          this.evaluateVotes(meta, pending.ws, pending.att);
        }
      }
      this.notifyPendingState();
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }
}
