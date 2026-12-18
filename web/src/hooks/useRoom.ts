import { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl, wsUrl } from '../lib/config';
import {
  playCameraSound,
  playChatSound,
  playCoinSound,
  playDeniedSound,
  playDiceSound,
  playJoinRoomSound,
  playKnockSound,
  playLeaveRoomSound,
  playMicSound,
  playPeerJoinedSound,
  playPeerLeftSound,
  playReactionSound,
  playScreenShareSound,
  playWheelSound,
} from '../lib/sound';
import {
  applySenderLimits,
  getScreenQualitySpec,
  getStreamQualitySpec,
  optimizeSdpForVoice,
} from '../lib/webrtc';
import type {
  BoardStroke,
  ChatMessage,
  FloatingReaction,
  FunEvent,
  JoinRequestItem,
  PeerInfo,
  PollItem,
  RemoteStreams,
  SharedClock,
  StreamQuality,
  WaitingState,
} from '../types';

export type RoomConnectionPhase =
  | 'lobby'
  | 'connecting'
  | 'waiting'
  | 'in-call'
  | 'denied'
  | 'error';

interface PeerSlot {
  pc: RTCPeerConnection;
  micSender: RTCRtpSender | null;
  cameraSender: RTCRtpSender | null;
  screenSender: RTCRtpSender | null;
  screenAudioSender: RTCRtpSender | null;
  pendingIce: RTCIceCandidateInit[];
  remoteDescSet: boolean;
}

const STORAGE_OWNER_PREFIX = 'streamfree_owner_';
const STORAGE_MEMBER_PREFIX = 'streamfree_member_';

export function getSavedOwnerToken(roomId: string): string {
  return localStorage.getItem(`${STORAGE_OWNER_PREFIX}${roomId}`) || '';
}

export function saveOwnerToken(roomId: string, token: string): void {
  localStorage.setItem(`${STORAGE_OWNER_PREFIX}${roomId}`, token);
}

export function getSavedMemberToken(roomId: string): string {
  return localStorage.getItem(`${STORAGE_MEMBER_PREFIX}${roomId}`) || '';
}

export function saveMemberToken(roomId: string, token: string): void {
  localStorage.setItem(`${STORAGE_MEMBER_PREFIX}${roomId}`, token);
}

export function useRoom(roomId: string) {
  const [phase, setPhase] = useState<RoomConnectionPhase>('lobby');
  const [errorMsg, setErrorMsg] = useState('');
  const [waitingState, setWaitingState] = useState<WaitingState | null>(null);
  const [roomName, setRoomName] = useState('Sala Privada');
  const [requireApprovalEveryTime, setRequireApprovalEveryTime] = useState(false);
  const [roomLocked, setRoomLocked] = useState(false);

  const [myPeerId, setMyPeerId] = useState('');
  const [isOwner, setIsOwner] = useState(false);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [peerStates, setPeerStates] = useState<Record<string, RTCPeerConnectionState>>({});
  const [remoteStreams, setRemoteStreams] = useState<Record<string, RemoteStreams>>({});
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [boardStrokes, setBoardStrokes] = useState<BoardStroke[]>([]);
  const [lastFunEvent, setLastFunEvent] = useState<FunEvent | null>(null);
  const [funRevealed, setFunRevealed] = useState(true);
  const funTimerRef = useRef<number | null>(null);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [joinRequests, setJoinRequests] = useState<JoinRequestItem[]>([]);

  const [audioEnabled, setAudioEnabled] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(false);
  const [screenEnabled, setScreenEnabled] = useState(false);
  const [myTag, setMyTagState] = useState('');
  const [mySubtitle, setMySubtitleState] = useState('');
  const [mySpeakingColor, setMySpeakingColorState] = useState(
    () => localStorage.getItem('orbee_speaking_color') || '#8fa8c8'
  );
  const [polls, setPolls] = useState<PollItem[]>([]);
  const [clock, setClock] = useState<SharedClock>({
    mode: 'stopwatch',
    running: false,
    accumulatedMs: 0,
    startedAt: null,
    durationMs: 5 * 60 * 1000,
  });
  const [streamQuality, setStreamQuality] = useState<StreamQuality>({ height: 360, fps: 24 });

  const [localAudioStream, setLocalAudioStream] = useState<MediaStream | null>(null);
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const manualLeaveRef = useRef(false);
  const rejectedRef = useRef(false);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const peerSlotsRef = useRef<Map<string, PeerSlot>>(new Map());
  const myPeerIdRef = useRef('');

  const micTrackRef = useRef<MediaStreamTrack | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenAudioTrackRef = useRef<MediaStreamTrack | null>(null);

  const audioEnabledRef = useRef(false);
  const videoEnabledRef = useRef(false);
  const screenEnabledRef = useRef(false);
  const streamQualityRef = useRef<StreamQuality>({ height: 360, fps: 24 });
  const participantCountRef = useRef(1);

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const syncMediaState = useCallback(() => {
    sendWs({
      type: 'media-state',
      audioEnabled: audioEnabledRef.current,
      videoEnabled: videoEnabledRef.current,
      screenEnabled: screenEnabledRef.current,
    });
  }, [sendWs]);

  const stopAllLocalMedia = useCallback(() => {
    if (micTrackRef.current) {
      micTrackRef.current.stop();
      micTrackRef.current = null;
    }
    if (cameraTrackRef.current) {
      cameraTrackRef.current.stop();
      cameraTrackRef.current = null;
    }
    if (screenVideoTrackRef.current) {
      screenVideoTrackRef.current.stop();
      screenVideoTrackRef.current = null;
    }
    if (screenAudioTrackRef.current) {
      screenAudioTrackRef.current.stop();
      screenAudioTrackRef.current = null;
    }
    setLocalAudioStream(null);
    setLocalCameraStream(null);
    setLocalScreenStream(null);
    audioEnabledRef.current = false;
    videoEnabledRef.current = false;
    screenEnabledRef.current = false;
    setAudioEnabled(false);
    setVideoEnabled(false);
    setScreenEnabled(false);
  }, []);

  const closeAllPeers = useCallback(() => {
    for (const slot of peerSlotsRef.current.values()) {
      slot.pc.close();
    }
    peerSlotsRef.current.clear();
    setPeerStates({});
    setRemoteStreams({});
  }, []);

  const attachLocalTracksToSlot = useCallback(async (slot: PeerSlot) => {
    const camSpec = getStreamQualitySpec(streamQualityRef.current);
    const scrSpec = getScreenQualitySpec(streamQualityRef.current);
    if (micTrackRef.current && slot.micSender) {
      await slot.micSender.replaceTrack(micTrackRef.current);
      await applySenderLimits(slot.micSender, 48_000, 'high');
    }
    if (cameraTrackRef.current && slot.cameraSender) {
      await slot.cameraSender.replaceTrack(cameraTrackRef.current);
      await applySenderLimits(slot.cameraSender, camSpec.maxBitrateBps, 'medium', {
        maxFramerate: camSpec.frameRate,
        targetHeight: camSpec.height,
      });
    }
    if (screenVideoTrackRef.current && slot.screenSender) {
      await slot.screenSender.replaceTrack(screenVideoTrackRef.current);
      await applySenderLimits(slot.screenSender, scrSpec.maxBitrateBps, 'medium', {
        maxFramerate: scrSpec.frameRate,
        targetHeight: scrSpec.height,
        degradationPreference: 'maintain-resolution',
      });
    }
    if (screenAudioTrackRef.current && slot.screenAudioSender) {
      await slot.screenAudioSender.replaceTrack(screenAudioTrackRef.current);
      await applySenderLimits(slot.screenAudioSender, 64_000, 'medium');
    }
  }, []);

  const createPeerSlot = useCallback(
    (remotePeerId: string, isInitiator: boolean): PeerSlot => {
      const existing = peerSlotsRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });

      const slot: PeerSlot = {
        pc,
        micSender: null,
        cameraSender: null,
        screenSender: null,
        screenAudioSender: null,
        pendingIce: [],
        remoteDescSet: false,
      };

      if (isInitiator) {
        // Fixed 4 transceivers: 0=mic, 1=camera, 2=screen, 3=screenAudio
        // Answerer binds to these same 4 transceivers created by setRemoteDescription(offer)
        slot.micSender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
        slot.cameraSender = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
        slot.screenSender = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
        slot.screenAudioSender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
        void attachLocalTracksToSlot(slot);
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'signal',
            toPeerId: remotePeerId,
            data: { kind: 'ice', candidate: event.candidate.toJSON() },
          });
        }
      };

      pc.ontrack = (event) => {
        const transceivers = pc.getTransceivers();
        const index = transceivers.indexOf(event.transceiver);
        const stream = new MediaStream([event.track]);

        setRemoteStreams((prev) => {
          const current = prev[remotePeerId] ?? {
            audioStream: null,
            cameraStream: null,
            screenStream: null,
            screenAudioStream: null,
          };
          const updated = { ...current };
          if (index === 0) updated.audioStream = stream;
          else if (index === 1) updated.cameraStream = stream;
          else if (index === 2) updated.screenStream = stream;
          else if (index === 3) updated.screenAudioStream = stream;
          return { ...prev, [remotePeerId]: updated };
        });
      };

      pc.onconnectionstatechange = () => {
        setPeerStates((prev) => ({ ...prev, [remotePeerId]: pc.connectionState }));
        if (pc.connectionState === 'failed' && myPeerIdRef.current < remotePeerId) {
          void (async () => {
            try {
              const offer = await pc.createOffer({ iceRestart: true });
              if (offer.sdp) offer.sdp = optimizeSdpForVoice(offer.sdp);
              await pc.setLocalDescription(offer);
              sendWs({
                type: 'signal',
                toPeerId: remotePeerId,
                data: { kind: 'sdp', sdp: pc.localDescription },
              });
            } catch {
              // Ignore ICE restart failure if peer already closed
            }
          })();
        }
      };

      peerSlotsRef.current.set(remotePeerId, slot);

      if (isInitiator) {
        void (async () => {
          try {
            const offer = await pc.createOffer();
            if (offer.sdp) {
              offer.sdp = optimizeSdpForVoice(offer.sdp);
            }
            await pc.setLocalDescription(offer);
            sendWs({
              type: 'signal',
              toPeerId: remotePeerId,
              data: { kind: 'sdp', sdp: pc.localDescription },
            });
          } catch (err) {
            console.error('Offer error:', err);
          }
        })();
      }

      return slot;
    },
    [attachLocalTracksToSlot, sendWs]
  );

  const handleSignal = useCallback(
    async (fromPeerId: string, data: { kind: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => {
      const slot =
        peerSlotsRef.current.get(fromPeerId) ??
        createPeerSlot(fromPeerId, false);
      const { pc } = slot;

      try {
        if (data.kind === 'sdp' && data.sdp) {
          if (data.sdp.type === 'offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            slot.remoteDescSet = true;

            // Bind senders to the 4 transceivers created by the remote offer
            const transceivers = pc.getTransceivers();
            for (const t of transceivers) {
              t.direction = 'sendrecv';
            }
            slot.micSender = transceivers[0]?.sender ?? null;
            slot.cameraSender = transceivers[1]?.sender ?? null;
            slot.screenSender = transceivers[2]?.sender ?? null;
            slot.screenAudioSender = transceivers[3]?.sender ?? null;
            await attachLocalTracksToSlot(slot);

            for (const c of slot.pendingIce) {
              await pc.addIceCandidate(new RTCIceCandidate(c));
            }
            slot.pendingIce = [];

            const answer = await pc.createAnswer();
            if (answer.sdp) {
              answer.sdp = optimizeSdpForVoice(answer.sdp);
            }
            await pc.setLocalDescription(answer);
            sendWs({
              type: 'signal',
              toPeerId: fromPeerId,
              data: { kind: 'sdp', sdp: pc.localDescription },
            });
          } else if (data.sdp.type === 'answer') {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            slot.remoteDescSet = true;
            for (const c of slot.pendingIce) {
              await pc.addIceCandidate(new RTCIceCandidate(c));
            }
            slot.pendingIce = [];
          }
        } else if (data.kind === 'ice' && data.candidate) {
          if (slot.remoteDescSet) {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } else {
            slot.pendingIce.push(data.candidate);
          }
        }
      } catch (err) {
        console.error('Signal handling error:', err);
      }
    },
    [attachLocalTracksToSlot, createPeerSlot, sendWs]
  );

  const toggleAudio = useCallback(
    async (forceState?: boolean, silent = false) => {
      const next = forceState ?? !audioEnabledRef.current;
      if (next) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          const track = stream.getAudioTracks()[0];
          micTrackRef.current = track;
          setLocalAudioStream(new MediaStream([track]));
          for (const slot of peerSlotsRef.current.values()) {
            await slot.micSender?.replaceTrack(track);
            await applySenderLimits(slot.micSender, 48_000, 'high');
          }
          audioEnabledRef.current = true;
          setAudioEnabled(true);
          if (!silent) playMicSound(true);
        } catch {
          setErrorMsg('Não foi possível acessar o microfone.');
          return false;
        }
      } else {
        if (micTrackRef.current) {
          micTrackRef.current.stop();
          micTrackRef.current = null;
        }
        setLocalAudioStream(null);
        for (const slot of peerSlotsRef.current.values()) {
          await slot.micSender?.replaceTrack(null);
        }
        audioEnabledRef.current = false;
        setAudioEnabled(false);
        if (!silent) playMicSound(false);
      }
      syncMediaState();
      return true;
    },
    [syncMediaState]
  );

  const toggleVideo = useCallback(
    async (forceState?: boolean, silent = false) => {
      const next = forceState ?? !videoEnabledRef.current;
      if (next) {
        try {
          const spec = getStreamQualitySpec(streamQualityRef.current);
          const stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: spec.width },
              height: { ideal: spec.height },
              frameRate: { ideal: spec.frameRate, max: spec.frameRate },
            },
          });
          const track = stream.getVideoTracks()[0];
          cameraTrackRef.current = track;
          setLocalCameraStream(new MediaStream([track]));

          for (const slot of peerSlotsRef.current.values()) {
            await slot.cameraSender?.replaceTrack(track);
            await applySenderLimits(slot.cameraSender, spec.maxBitrateBps, 'medium', {
              maxFramerate: spec.frameRate,
              targetHeight: spec.height,
            });
          }
          videoEnabledRef.current = true;
          setVideoEnabled(true);
          if (!silent) playCameraSound(true);
        } catch {
          setErrorMsg('Não foi possível acessar a câmera.');
          return false;
        }
      } else {
        if (cameraTrackRef.current) {
          cameraTrackRef.current.stop();
          cameraTrackRef.current = null;
        }
        setLocalCameraStream(null);
        for (const slot of peerSlotsRef.current.values()) {
          await slot.cameraSender?.replaceTrack(null);
        }
        videoEnabledRef.current = false;
        setVideoEnabled(false);
        if (!silent) playCameraSound(false);
      }
      syncMediaState();
      return true;
    },
    [syncMediaState]
  );

  const stopScreenShare = useCallback(async () => {
    if (screenVideoTrackRef.current) {
      screenVideoTrackRef.current.stop();
      screenVideoTrackRef.current = null;
    }
    if (screenAudioTrackRef.current) {
      screenAudioTrackRef.current.stop();
      screenAudioTrackRef.current = null;
    }
    setLocalScreenStream(null);
    for (const slot of peerSlotsRef.current.values()) {
      await slot.screenSender?.replaceTrack(null);
      await slot.screenAudioSender?.replaceTrack(null);
    }
    if (screenEnabledRef.current) {
      playScreenShareSound(false);
    }
    screenEnabledRef.current = false;
    setScreenEnabled(false);
    syncMediaState();
  }, [syncMediaState]);

  const toggleScreenShare = useCallback(async () => {
    if (screenEnabledRef.current) {
      await stopScreenShare();
      return;
    }
    try {
      const spec = getScreenQualitySpec(streamQualityRef.current);
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: spec.width },
          height: { ideal: spec.height },
          frameRate: { ideal: spec.frameRate, max: spec.frameRate },
        },
        audio: true,
      });

      const vTrack = stream.getVideoTracks()[0];
      const aTrack = stream.getAudioTracks()[0] || null;
      if ('contentHint' in vTrack) {
        vTrack.contentHint = 'detail';
      }

      vTrack.onended = () => {
        void stopScreenShare();
      };

      screenVideoTrackRef.current = vTrack;
      screenAudioTrackRef.current = aTrack;
      setLocalScreenStream(new MediaStream([vTrack]));

      for (const slot of peerSlotsRef.current.values()) {
        await slot.screenSender?.replaceTrack(vTrack);
        await applySenderLimits(slot.screenSender, spec.maxBitrateBps, 'medium', {
          maxFramerate: spec.frameRate,
          targetHeight: spec.height,
          degradationPreference: 'maintain-resolution',
        });
        if (aTrack) {
          await slot.screenAudioSender?.replaceTrack(aTrack);
          await applySenderLimits(slot.screenAudioSender, 64_000, 'medium');
        }
      }
      screenEnabledRef.current = true;
      setScreenEnabled(true);
      playScreenShareSound(true);
      syncMediaState();
    } catch {
      // User cancelled screen picker
    }
  }, [stopScreenShare, syncMediaState]);

  const updateStreamQuality = useCallback(async (next: StreamQuality) => {
    const clamped: StreamQuality = {
      height: Math.min(1080, Math.max(24, Math.round(next.height))),
      fps: Math.min(30, Math.max(1, Math.round(next.fps))),
    };
    streamQualityRef.current = clamped;
    setStreamQuality(clamped);
    const camSpec = getStreamQualitySpec(clamped);
    const scrSpec = getScreenQualitySpec(clamped);

    if (cameraTrackRef.current) {
      try {
        await cameraTrackRef.current.applyConstraints({
          width: { ideal: camSpec.width },
          height: { ideal: camSpec.height },
          frameRate: { ideal: camSpec.frameRate, max: camSpec.frameRate },
        });
      } catch {
        // Ignore if device rejects dynamic constraints; sender scaleResolutionDownBy still applies
      }
    }

    if (screenVideoTrackRef.current) {
      try {
        await screenVideoTrackRef.current.applyConstraints({
          width: { ideal: scrSpec.width },
          height: { ideal: scrSpec.height },
          frameRate: { ideal: scrSpec.frameRate, max: scrSpec.frameRate },
        });
      } catch {
        // Ignore if device rejects dynamic constraints
      }
    }

    for (const slot of peerSlotsRef.current.values()) {
      if (cameraTrackRef.current) {
        await applySenderLimits(slot.cameraSender, camSpec.maxBitrateBps, 'medium', {
          maxFramerate: camSpec.frameRate,
          targetHeight: camSpec.height,
        });
      }
      if (screenVideoTrackRef.current) {
        await applySenderLimits(slot.screenSender, scrSpec.maxBitrateBps, 'medium', {
          maxFramerate: scrSpec.frameRate,
          targetHeight: scrSpec.height,
          degradationPreference: 'maintain-resolution',
        });
      }
    }
  }, []);

  const joinRoom = useCallback(
    async (name: string, startAudio: boolean, startVideo: boolean, pin?: string) => {
      setErrorMsg('');
      manualLeaveRef.current = false;
      rejectedRef.current = false;
      setPhase('connecting');

      try {
        const res = await fetch(apiUrl('/api/ice-servers'));
        if (res.ok) {
          const data = (await res.json()) as { iceServers?: RTCIceServer[] };
          if (data.iceServers?.length) {
            iceServersRef.current = data.iceServers;
          }
        }
      } catch {
        // Fallback to default STUN
      }

      if (startAudio) await toggleAudio(true, true);
      if (startVideo) await toggleVideo(true, true);

      const ws = new WebSocket(wsUrl(roomId));
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'join',
            roomId,
            name,
            ownerToken: getSavedOwnerToken(roomId),
            memberToken: getSavedMemberToken(roomId),
            pin: pin || '',
            audioEnabled: audioEnabledRef.current,
            videoEnabled: videoEnabledRef.current,
          })
        );
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as Record<string, unknown>;
        const type = msg.type;

        if (type === 'error') {
          rejectedRef.current = true;
          setErrorMsg((msg.message as string) || 'Erro na sala.');
          setPhase('error');
          stopAllLocalMedia();
          return;
        }

        if (type === 'waiting') {
          setWaitingState(msg as unknown as WaitingState);
          setPhase('waiting');
          return;
        }

        if (type === 'join-denied' || type === 'revoked' || type === 'kicked') {
          rejectedRef.current = true;
          playDeniedSound();
          setErrorMsg((msg.reason as string) || 'Acesso negado.');
          setPhase('denied');
          stopAllLocalMedia();
          closeAllPeers();
          return;
        }

        if (type === 'joined') {
          const peerId = msg.peerId as string;
          const memberToken = msg.memberToken as string | undefined;
          if (memberToken) {
            saveMemberToken(roomId, memberToken);
          }

          myPeerIdRef.current = peerId;
          setMyPeerId(peerId);
          setIsOwner(Boolean(msg.isOwner));

          const roomInfo = msg.room as {
            name: string;
            requireApprovalEveryTime: boolean;
            locked?: boolean;
          };
          setRoomName(roomInfo.name);
          setRequireApprovalEveryTime(roomInfo.requireApprovalEveryTime);
          setRoomLocked(Boolean(roomInfo.locked));

          const initialPeers = (msg.peers as PeerInfo[]) || [];
          setPeers(initialPeers);
          participantCountRef.current = initialPeers.length + 1;
          setChatMessages((msg.chatHistory as ChatMessage[]) || []);
          setBoardStrokes((msg.boardStrokes as BoardStroke[]) || []);
          setPolls((msg.polls as PollItem[]) || []);
          if (msg.clock) setClock(msg.clock as SharedClock);
          setWaitingState(null);
          setPhase('in-call');
          playJoinRoomSound();

          // Sync media state & speaking color in case user enabled mic/cam before admission
          syncMediaState();
          sendWs({ type: 'peer-color', color: mySpeakingColor });

          // Initiate WebRTC connections to all peers already in the room
          for (const peer of initialPeers) {
            createPeerSlot(peer.peerId, true);
          }
          return;
        }

        if (type === 'peer-joined') {
          const peer = msg.peer as PeerInfo;
          playPeerJoinedSound();
          setPeers((prev) => {
            const next = [...prev.filter((p) => p.peerId !== peer.peerId), peer];
            participantCountRef.current = next.length + 1;
            return next;
          });
          return;
        }

        if (type === 'peer-left') {
          const leftId = msg.peerId as string;
          playPeerLeftSound();
          const slot = peerSlotsRef.current.get(leftId);
          if (slot) {
            slot.pc.close();
            peerSlotsRef.current.delete(leftId);
          }
          setPeers((prev) => {
            const next = prev.filter((p) => p.peerId !== leftId);
            participantCountRef.current = next.length + 1;
            return next;
          });
          setRemoteStreams((prev) => {
            const copy = { ...prev };
            delete copy[leftId];
            return copy;
          });
          setPeerStates((prev) => {
            const copy = { ...prev };
            delete copy[leftId];
            return copy;
          });
          return;
        }

        if (type === 'peer-media-state') {
          const peerId = msg.peerId as string;
          setPeers((prev) =>
            prev.map((p) =>
              p.peerId === peerId
                ? {
                    ...p,
                    audioEnabled: Boolean(msg.audioEnabled),
                    videoEnabled: Boolean(msg.videoEnabled),
                    screenEnabled: Boolean(msg.screenEnabled),
                  }
                : p
            )
          );
          return;
        }

        if (type === 'peer-tag') {
          const peerId = msg.peerId as string;
          const tag = typeof msg.tag === 'string' ? msg.tag : '';
          setPeers((prev) => prev.map((p) => (p.peerId === peerId ? { ...p, tag } : p)));
          return;
        }

        if (type === 'peer-subtitle') {
          const peerId = msg.peerId as string;
          const subtitle = typeof msg.subtitle === 'string' ? msg.subtitle : '';
          setPeers((prev) => prev.map((p) => (p.peerId === peerId ? { ...p, subtitle } : p)));
          return;
        }

        if (type === 'peer-color') {
          const peerId = msg.peerId as string;
          const speakingColor = typeof msg.color === 'string' ? msg.color : '';
          setPeers((prev) =>
            prev.map((p) => (p.peerId === peerId ? { ...p, speakingColor } : p))
          );
          return;
        }

        if (type === 'polls-update') {
          setPolls((msg.polls as PollItem[]) || []);
          return;
        }

        if (type === 'clock-update') {
          if (msg.clock) setClock(msg.clock as SharedClock);
          return;
        }

        if (type === 'signal') {
          void handleSignal(
            msg.fromPeerId as string,
            msg.data as { kind: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
          );
          return;
        }

        if (type === 'chat-message') {
          const chatMessage = msg.message as ChatMessage;
          if (chatMessage.peerId !== myPeerIdRef.current) {
            playChatSound();
          }
          setChatMessages((prev) => [...prev, chatMessage]);
          return;
        }

        if (type === 'board-stroke') {
          const stroke = msg.stroke as BoardStroke;
          setBoardStrokes((prev) => [...prev, stroke]);
          return;
        }

        if (type === 'board-undo') {
          const strokeId = msg.strokeId as string;
          setBoardStrokes((prev) => prev.filter((s) => s.id !== strokeId));
          return;
        }

        if (type === 'board-clear') {
          setBoardStrokes([]);
          return;
        }

        if (type === 'board-update') {
          const updated = (msg.strokes as BoardStroke[]) || [];
          const map = new Map(updated.map((s) => [s.id, s]));
          setBoardStrokes((prev) => prev.map((s) => map.get(s.id) ?? s));
          return;
        }

        if (type === 'board-delete') {
          const ids = new Set((msg.strokeIds as string[]) || []);
          setBoardStrokes((prev) => prev.filter((s) => !ids.has(s.id)));
          return;
        }

        if (type === 'fun-event') {
          const ev = msg.event as FunEvent;
          if (funTimerRef.current) {
            window.clearTimeout(funTimerRef.current);
          }
          setLastFunEvent(ev);
          setFunRevealed(false);

          const delayMs = ev.kind === 'wheel' ? 2450 : 1150;
          funTimerRef.current = window.setTimeout(() => {
            setFunRevealed(true);
            if (ev.kind === 'coin') playCoinSound();
            else if (ev.kind === 'dice') playDiceSound();
            else if (ev.kind === 'wheel') playWheelSound();
          }, delayMs);
          return;
        }

        if (type === 'reaction') {
          const r = msg.reaction as { id: string; peerId: string; name: string; emoji: string };
          const item: FloatingReaction = {
            ...r,
            leftPct: 14 + Math.random() * 72,
          };
          playReactionSound();
          setReactions((prev) => [...prev.slice(-18), item]);
          setTimeout(() => {
            setReactions((prev) => prev.filter((x) => x.id !== item.id));
          }, 2300);
          return;
        }

        if (type === 'join-request') {
          const req = msg.request as JoinRequestItem;
          setJoinRequests((prev) => {
            const exists = prev.some((r) => r.requestId === req.requestId);
            if (!exists) {
              playKnockSound();
            }
            return exists
              ? prev.map((r) => (r.requestId === req.requestId ? req : r))
              : [...prev, req];
          });
          return;
        }

        if (type === 'join-request-resolved') {
          const reqId = msg.requestId as string;
          setJoinRequests((prev) => prev.filter((r) => r.requestId !== reqId));
          return;
        }

        if (type === 'room-settings') {
          setRequireApprovalEveryTime(Boolean(msg.requireApprovalEveryTime));
          setRoomLocked(Boolean(msg.locked));
        }
      };

      ws.onclose = () => {
        closeAllPeers();
        if (!manualLeaveRef.current && !rejectedRef.current) {
          stopAllLocalMedia();
          setErrorMsg('Conexão com a sala foi perdida. Tente entrar novamente.');
          setPhase('error');
        }
      };
    },
    [
      closeAllPeers,
      createPeerSlot,
      handleSignal,
      roomId,
      stopAllLocalMedia,
      syncMediaState,
      toggleAudio,
      toggleVideo,
    ]
  );

  const leaveRoom = useCallback(() => {
    manualLeaveRef.current = true;
    playLeaveRoomSound();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'leave' }));
      } catch {
        // Ignore
      }
    }
    wsRef.current?.close(1000, 'leave');
    wsRef.current = null;
    closeAllPeers();
    stopAllLocalMedia();
    setPeers([]);
    setChatMessages([]);
    setBoardStrokes([]);
    setLastFunEvent(null);
    setReactions([]);
    setPolls([]);
    setJoinRequests([]);
    setMyTagState('');
    setMySubtitleState('');
    setPhase('lobby');
  }, [closeAllPeers, stopAllLocalMedia]);

  const setMyTag = useCallback(
    (tag: string) => {
      setMyTagState(tag);
      sendWs({ type: 'peer-tag', tag });
    },
    [sendWs]
  );

  const setMySubtitle = useCallback(
    (subtitle: string) => {
      const clean = subtitle.trim().slice(0, 60);
      setMySubtitleState(clean);
      sendWs({ type: 'peer-subtitle', subtitle: clean });
    },
    [sendWs]
  );

  const setMySpeakingColor = useCallback(
    (color: string) => {
      setMySpeakingColorState(color);
      localStorage.setItem('orbee_speaking_color', color);
      sendWs({ type: 'peer-color', color });
    },
    [sendWs]
  );

  const createPoll = useCallback(
    (question: string, options: string[]) => {
      sendWs({ type: 'poll-create', question, options });
    },
    [sendWs]
  );

  const votePoll = useCallback(
    (pollId: string, optionIndex: number) => {
      sendWs({ type: 'poll-vote', pollId, optionIndex });
    },
    [sendWs]
  );

  const closePoll = useCallback(
    (pollId: string) => {
      sendWs({ type: 'poll-close', pollId });
    },
    [sendWs]
  );

  const controlClock = useCallback(
    (
      action: 'start' | 'pause' | 'reset' | 'set-mode' | 'set-timer',
      extra?: { mode?: 'stopwatch' | 'timer'; durationMs?: number }
    ) => {
      sendWs({ type: 'clock-control', action, ...extra });
    },
    [sendWs]
  );

  const sendChatMessage = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      sendWs({ type: 'chat-send', text: clean });
    },
    [sendWs]
  );

  const sendBoardStroke = useCallback(
    (stroke: BoardStroke) => {
      const withPeer = { ...stroke, peerId: myPeerIdRef.current };
      setBoardStrokes((prev) => [...prev, withPeer]);
      sendWs({ type: 'board-stroke', stroke });
    },
    [sendWs]
  );

  const undoBoardStroke = useCallback(() => {
    setBoardStrokes((prev) => {
      for (let i = prev.length - 1; i >= 0; i--) {
        if (prev[i].peerId === myPeerIdRef.current) {
          return [...prev.slice(0, i), ...prev.slice(i + 1)];
        }
      }
      return prev;
    });
    sendWs({ type: 'board-undo' });
  }, [sendWs]);

  const clearBoard = useCallback(() => {
    setBoardStrokes([]);
    sendWs({ type: 'board-clear' });
  }, [sendWs]);

  const updateBoardStrokes = useCallback(
    (updated: BoardStroke[]) => {
      if (updated.length === 0) return;
      const map = new Map(updated.map((s) => [s.id, s]));
      setBoardStrokes((prev) => prev.map((s) => map.get(s.id) ?? s));
      sendWs({ type: 'board-update', strokes: updated });
    },
    [sendWs]
  );

  const deleteBoardStrokes = useCallback(
    (strokeIds: string[]) => {
      if (strokeIds.length === 0) return;
      const ids = new Set(strokeIds);
      setBoardStrokes((prev) => prev.filter((s) => !ids.has(s.id)));
      sendWs({ type: 'board-delete', strokeIds });
    },
    [sendWs]
  );

  const flipCoin = useCallback(() => {
    sendWs({ type: 'fun-event', kind: 'coin' });
  }, [sendWs]);

  const rollDice = useCallback(
    (sides: number, count = 1, modifier = 0) => {
      sendWs({ type: 'fun-event', kind: 'dice', sides, count, modifier });
    },
    [sendWs]
  );

  const spinWheel = useCallback(
    (options: string[]) => {
      sendWs({ type: 'fun-event', kind: 'wheel', options });
    },
    [sendWs]
  );

  const dismissFunEvent = useCallback(() => {
    setLastFunEvent(null);
  }, []);

  const sendReaction = useCallback(
    (emoji: string) => {
      sendWs({ type: 'reaction', emoji });
    },
    [sendWs]
  );

  const decideJoinRequest = useCallback(
    (requestId: string, approve: boolean) => {
      sendWs({ type: 'decide-join', requestId, approve });
    },
    [sendWs]
  );

  const toggleRequireApproval = useCallback(
    (next: boolean) => {
      sendWs({ type: 'owner-settings', requireApprovalEveryTime: next, locked: roomLocked });
    },
    [roomLocked, sendWs]
  );

  const toggleRoomLock = useCallback(
    (next: boolean) => {
      sendWs({ type: 'owner-settings', requireApprovalEveryTime, locked: next });
    },
    [requireApprovalEveryTime, sendWs]
  );

  const kickMember = useCallback(
    (peerId: string) => {
      sendWs({ type: 'owner-kick', peerId });
    },
    [sendWs]
  );

  const revokeMember = useCallback(
    (memberId: string) => {
      sendWs({ type: 'owner-revoke', memberId });
    },
    [sendWs]
  );

  useEffect(() => {
    const handlePageExit = () => {
      manualLeaveRef.current = true;
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'leave' }));
        } catch {
          // Ignore
        }
      }
      try {
        wsRef.current?.close(1000, 'pagehide');
      } catch {
        // Ignore
      }
      closeAllPeers();
      stopAllLocalMedia();
    };
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);
    return () => {
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      wsRef.current?.close(1000, 'unmount');
      closeAllPeers();
      stopAllLocalMedia();
    };
  }, [closeAllPeers, stopAllLocalMedia]);

  return {
    phase,
    errorMsg,
    waitingState,
    roomName,
    requireApprovalEveryTime,
    myPeerId,
    roomLocked,
    isOwner,
    peers,
    peerStates,
    remoteStreams,
    chatMessages,
    boardStrokes,
    lastFunEvent,
    funRevealed,
    reactions,
    joinRequests,
    audioEnabled,
    videoEnabled,
    screenEnabled,
    myTag,
    mySubtitle,
    mySpeakingColor,
    polls,
    clock,
    streamQuality,
    localAudioStream,
    localCameraStream,
    localScreenStream,
    joinRoom,
    leaveRoom,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    updateStreamQuality,
    setMyTag,
    setMySubtitle,
    setMySpeakingColor,
    createPoll,
    votePoll,
    closePoll,
    controlClock,
    sendChatMessage,
    sendBoardStroke,
    undoBoardStroke,
    clearBoard,
    updateBoardStrokes,
    deleteBoardStrokes,
    flipCoin,
    rollDice,
    spinWheel,
    dismissFunEvent,
    sendReaction,
    decideJoinRequest,
    toggleRequireApproval,
    toggleRoomLock,
    kickMember,
    revokeMember,
  };
}
