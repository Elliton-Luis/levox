import { useEffect, useRef, useState, type ReactNode } from 'react';
import { playTimerDoneSound } from '../lib/sound';
import { ChatLink } from './ChatLink';

const URL_REGEX =
  /((?:https?:\/\/[^\s<]+)|(?<![@\w.-])(?:[a-zA-Z0-9-]+\.)+(?:vercel\.app|pages\.dev|fly\.dev|workers\.dev|com\.br|org\.br|net\.br|edu\.br|gov\.br|com|dev|io|app|org|net|ai|gg|me|co|tv|br|xyz|tech|live|cloud|site|online|store|info|be|ly|to|cc)(?::\d{2,5})?(?:\/[^\s<]*)?)/gi;

function isUrlToken(part: string): boolean {
  return /^(?:https?:\/\/|(?:[a-zA-Z0-9-]+\.)+(?:vercel\.app|pages\.dev|fly\.dev|workers\.dev|com\.br|org\.br|net\.br|edu\.br|gov\.br|com|dev|io|app|org|net|ai|gg|me|co|tv|br|xyz|tech|live|cloud|site|online|store|info|be|ly|to|cc)(?::\d{2,5})?(?:\/|$))/i.test(
    part
  );
}

function renderChatText(text: string): ReactNode {
  const parts = text.split(URL_REGEX);
  return parts.map((part, idx) => {
    if (part && isUrlToken(part)) {
      const cleanPart = part.replace(/[.,!?;:)]+$/, '');
      const trailing = part.slice(cleanPart.length);
      const href = /^https?:\/\//i.test(cleanPart) ? cleanPart : `https://${cleanPart}`;
      return (
        <span key={`${idx}-${cleanPart}`}>
          <ChatLink url={href} />
          {trailing}
        </span>
      );
    }
    return part;
  });
}
import {
  REACTION_EMOJIS,
  ROOM_TAGS,
  WHEEL_COLORS,
  type BoardStroke,
  type ChatMessage,
  type FloatingReaction,
  type FunEvent,
  type JoinRequestItem,
  type PeerInfo,
  type PollItem,
  type RemoteStreams,
  type SharedClock,
  type StreamQuality,
} from '../types';
import { AudioPrefsModal } from './AudioPrefsModal';
import { ClockModal, computeClockDisplayMs, formatClockMs } from './ClockModal';
import { FunModal } from './FunModal';
import { VideoTile } from './VideoTile';
import { Whiteboard } from './Whiteboard';

interface CallRoomProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  roomName: string;
  myName: string;
  myPeerId: string;
  isOwner: boolean;
  requireApprovalEveryTime: boolean;
  roomLocked: boolean;
  peers: PeerInfo[];
  peerStates: Record<string, RTCPeerConnectionState>;
  remoteStreams: Record<string, RemoteStreams>;
  chatMessages: ChatMessage[];
  boardStrokes: BoardStroke[];
  polls: PollItem[];
  clock: SharedClock;
  lastFunEvent: FunEvent | null;
  funRevealed: boolean;
  reactions: FloatingReaction[];
  joinRequests: JoinRequestItem[];
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenEnabled: boolean;
  myTag: string;
  mySubtitle: string;
  mySpeakingColor: string;
  streamQuality: StreamQuality;
  localAudioStream: MediaStream | null;
  localCameraStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  onToggleAudio: (forceState?: boolean, silent?: boolean) => void;
  onToggleVideo: () => void;
  onToggleScreen: () => void;
  onChangeTag: (tag: string) => void;
  onChangeSubtitle: (subtitle: string) => void;
  onChangeSpeakingColor: (color: string) => void;
  onChangeStreamQuality: (q: StreamQuality) => void;
  onSendChat: (text: string) => void;
  onAddBoardStroke: (stroke: BoardStroke) => void;
  onUpdateBoardStrokes: (strokes: BoardStroke[]) => void;
  onDeleteBoardStrokes: (strokeIds: string[]) => void;
  onUndoBoard: () => void;
  onClearBoard: () => void;
  onCreatePoll: (question: string, options: string[]) => void;
  onVotePoll: (pollId: string, optionIndex: number) => void;
  onClosePoll: (pollId: string) => void;
  onControlClock: (
    action: 'start' | 'pause' | 'reset' | 'set-mode' | 'set-timer',
    extra?: { mode?: 'stopwatch' | 'timer'; durationMs?: number }
  ) => void;
  onFlipCoin: () => void;
  onRollDice: (sides: number, count: number, modifier: number) => void;
  onSpinWheel: (options: string[]) => void;
  onDismissFunEvent: () => void;
  onSendReaction: (emoji: string) => void;
  onDecideJoin: (requestId: string, approve: boolean) => void;
  onToggleRequireApproval: (next: boolean) => void;
  onToggleRoomLock: (next: boolean) => void;
  onKickMember: (peerId: string) => void;
  onRevokeMember: (memberId: string) => void;
  onLeave: () => void;
}

export function CallRoom({
  theme,
  onToggleTheme,
  roomName,
  myName,
  myPeerId,
  isOwner,
  requireApprovalEveryTime,
  roomLocked,
  peers,
  peerStates,
  remoteStreams,
  chatMessages,
  boardStrokes,
  polls,
  clock,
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
  streamQuality,
  localAudioStream,
  localCameraStream,
  localScreenStream,
  onToggleAudio,
  onToggleVideo,
  onToggleScreen,
  onChangeTag,
  onChangeSubtitle,
  onChangeSpeakingColor,
  onChangeStreamQuality,
  onSendChat,
  onAddBoardStroke,
  onUpdateBoardStrokes,
  onDeleteBoardStrokes,
  onUndoBoard,
  onClearBoard,
  onCreatePoll,
  onVotePoll,
  onClosePoll,
  onControlClock,
  onFlipCoin,
  onRollDice,
  onSpinWheel,
  onDismissFunEvent,
  onSendReaction,
  onDecideJoin,
  onToggleRequireApproval,
  onToggleRoomLock,
  onKickMember,
  onRevokeMember,
  onLeave,
}: CallRoomProps) {
  const [sidebar, setSidebar] = useState<'none' | 'chat' | 'people'>('none');
  const [boardOpen, setBoardOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [funOpen, setFunOpen] = useState(false);
  const [clockOpen, setClockOpen] = useState(false);
  const [audioPrefsOpen, setAudioPrefsOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [pinClockCorner, setPinClockCorner] = useState(true);
  const [subtitleOpen, setSubtitleOpen] = useState(false);
  const [subtitleDraft, setSubtitleDraft] = useState('');
  const [capacityNotice, setCapacityNotice] = useState<null | 5 | 10>(null);
  const seen5Ref = useRef(false);
  const seen10Ref = useRef(false);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const timerDoneRef = useRef(false);

  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [screenVolume, setScreenVolume] = useState(1);

  const [shortcutM, setShortcutM] = useState(
    () => localStorage.getItem('orbee_shortcut_m') === '1'
  );
  const [pushToTalk, setPushToTalk] = useState(
    () => localStorage.getItem('orbee_ptt') === '1'
  );
  const pttActiveRef = useRef(false);

  const [pinnedTarget, setPinnedTarget] = useState<{
    kind: 'camera' | 'screen';
    peerId: string;
  } | null>(null);
  const [tabHidden, setTabHidden] = useState(() => document.hidden);
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [copied, setCopied] = useState(false);

  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const prevChatLenRef = useRef(chatMessages.length);

  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMoreMenuOpen(false);
      setMobileMenuOpen(false);
      setTagsOpen(false);
      setFunOpen(false);
      setClockOpen(false);
      setAudioPrefsOpen(false);
      setConfirmLeaveOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  // Live clock tick only while running
  useEffect(() => {
    setClockNowMs(Date.now());
    if (!clock.running) {
      timerDoneRef.current = false;
      return;
    }
    const id = window.setInterval(() => setClockNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [clock.running, clock.startedAt, clock.accumulatedMs, clock.durationMs, clock.mode]);

  const clockDisplayMs = computeClockDisplayMs(clock, clockNowMs);

  useEffect(() => {
    if (clock.mode === 'timer' && clock.running && clockDisplayMs <= 0 && !timerDoneRef.current) {
      timerDoneRef.current = true;
      playTimerDoneSound();
      onControlClock('pause');
    }
  }, [clock.mode, clock.running, clockDisplayMs, onControlClock]);

  // Optional keyboard shortcuts: M to mute, Space for Push-to-Talk
  useEffect(() => {
    if (!shortcutM && !pushToTalk) return;

    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (shortcutM && !e.repeat && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        onToggleAudio();
      }
      if (pushToTalk && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        pttActiveRef.current = true;
        onToggleAudio(true, true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (pushToTalk && e.code === 'Space' && pttActiveRef.current) {
        e.preventDefault();
        pttActiveRef.current = false;
        onToggleAudio(false, true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [shortcutM, pushToTalk, onToggleAudio]);

  const remoteSharer = peers.find(
    (p) => p.screenEnabled && remoteStreams[p.peerId]?.screenStream
  );
  const activeScreenSharerId = remoteSharer
    ? remoteSharer.peerId
    : screenEnabled
      ? 'local'
      : '';
  const activeScreenStream =
    remoteSharer
      ? remoteStreams[remoteSharer.peerId]?.screenStream ?? null
      : screenEnabled
        ? localScreenStream
        : null;
  const activeScreenOwner = remoteSharer
    ? `${remoteSharer.name} está compartilhando a tela`
    : screenEnabled
      ? 'Você está compartilhando sua tela'
      : '';

  const validPin = (() => {
    if (!pinnedTarget) return null;
    if (pinnedTarget.kind === 'screen') {
      if (!activeScreenStream) return null;
      return pinnedTarget;
    }
    if (pinnedTarget.peerId === 'local') return pinnedTarget;
    const exists = peers.some((p) => p.peerId === pinnedTarget.peerId);
    return exists ? pinnedTarget : null;
  })();

  const pinnedCameraPeer =
    validPin?.kind === 'camera' && validPin.peerId !== 'local'
      ? peers.find((p) => p.peerId === validPin.peerId) ?? null
      : null;

  const showStageMode = !boardOpen && (Boolean(validPin) || Boolean(activeScreenStream));

  useEffect(() => {
    if (remoteSharer && activeScreenStream) {
      for (const track of activeScreenStream.getVideoTracks()) {
        track.enabled = !tabHidden;
      }
    }
    const el = screenVideoRef.current;
    if (el) {
      el.srcObject = remoteSharer && tabHidden ? null : activeScreenStream;
    }
  }, [activeScreenStream, remoteSharer, tabHidden]);

  useEffect(() => {
    if (sidebar === 'chat') {
      setUnreadCount(0);
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else if (chatMessages.length > prevChatLenRef.current) {
      setUnreadCount((c) => c + (chatMessages.length - prevChatLenRef.current));
    }
    prevChatLenRef.current = chatMessages.length;
  }, [chatMessages.length, sidebar]);

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const totalCount = peers.length + 1;
  const hasFailedP2P = peers.some((p) => peerStates[p.peerId] === 'failed');

  useEffect(() => {
    if (totalCount >= 10 && !seen10Ref.current) {
      seen10Ref.current = true;
      seen5Ref.current = true;
      setCapacityNotice(10);
    } else if (totalCount >= 5 && !seen5Ref.current) {
      seen5Ref.current = true;
      setCapacityNotice(5);
    }
  }, [totalCount]);

  return (
    <div className="call-shell">
      <header className="call-header">
        <div className="header-left">
          <img src="/orbee-logo.svg" alt="Orbee" width={22} height={22} style={{ flexShrink: 0 }} />
          <span className="room-title">{roomName}</span>
          <span className="badge">{totalCount} na call</span>
          {isOwner && <span className="badge badge-owner">Dono</span>}
          {roomLocked && (
            <span className="badge" style={{ borderColor: 'var(--danger-soft-border)', color: 'var(--danger)' }}>
              <i className="bi bi-lock-fill" /> Trancada
            </span>
          )}
        </div>

        <div className="header-right header-desktop-only">
          {isOwner && (
            <button
              className={`btn btn-sm ${roomLocked ? 'btn-danger' : 'btn-secondary'}`}
              onClick={() => onToggleRoomLock(!roomLocked)}
              title={roomLocked ? 'Destrancar sala' : 'Trancar sala para novas entradas'}
            >
              <i className={`bi ${roomLocked ? 'bi-lock-fill' : 'bi-unlock'}`} />
              {roomLocked ? 'Destrancar' : 'Trancar sala'}
            </button>
          )}
          <button className="btn btn-secondary btn-sm" onClick={onToggleTheme}>
            <i className={`bi ${theme === 'dark' ? 'bi-moon-fill' : 'bi-sun-fill'}`} />
            {theme === 'dark' ? 'Escuro' : 'Claro'}
          </button>

          <button className="btn btn-secondary btn-sm" onClick={copyInvite}>
            <i className={`bi ${copied ? 'bi-check2-all' : 'bi-link-45deg'}`} />
            {copied ? 'Copiado!' : 'Copiar link'}
          </button>
        </div>
      </header>

      <div className="call-body">
        {reactions.length > 0 && (
          <div className="reactions-layer" aria-hidden="true">
            {reactions.map((r) => (
              <div
                key={r.id}
                className="floating-reaction"
                style={{ left: `${r.leftPct}%` }}
              >
                <span className="floating-emoji">{r.emoji}</span>
                <span className="floating-author">{r.name}</span>
              </div>
            ))}
          </div>
        )}

        <main className="stage">
          {hasFailedP2P && (
            <div className="fun-banner" style={{ borderColor: 'var(--danger-soft-border)' }}>
              <span>
                Conexão P2P bloqueada pelo roteador/4G. Configure o servidor TURN gratuito
                (Metered.ca) no Worker para conectar em qualquer rede.
              </span>
            </div>
          )}

          {clock.running && pinClockCorner && (
            <div className="clock-corner-pill">
              <span>{clock.mode === 'timer' ? 'Timer' : 'Cronômetro'}</span>
              <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatClockMs(clockDisplayMs)}
              </strong>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => onControlClock('pause')}
                title="Pausar"
              >
                <i className="bi bi-pause-fill" /> Pausar
              </button>
            </div>
          )}

          {lastFunEvent && (
            <div className="fun-banner">
              <span>
                {lastFunEvent.kind === 'coin' &&
                  (funRevealed ? (
                    <>
                      <strong>{lastFunEvent.name}</strong> jogou a moeda:{' '}
                      <strong>{lastFunEvent.result}</strong>
                    </>
                  ) : (
                    <>
                      <strong>{lastFunEvent.name}</strong> jogou a moeda...
                    </>
                  ))}
                {lastFunEvent.kind === 'dice' &&
                  (funRevealed ? (
                    <>
                      <strong>{lastFunEvent.name}</strong> rolou{' '}
                      {lastFunEvent.count}D{lastFunEvent.sides}
                      {lastFunEvent.modifier > 0
                        ? ` + ${lastFunEvent.modifier}`
                        : lastFunEvent.modifier < 0
                          ? ` - ${Math.abs(lastFunEvent.modifier)}`
                          : ''}
                      : <strong>{lastFunEvent.result}</strong>
                    </>
                  ) : (
                    <>
                      <strong>{lastFunEvent.name}</strong> está rolando{' '}
                      {lastFunEvent.count}D{lastFunEvent.sides}...
                    </>
                  ))}
                {lastFunEvent.kind === 'wheel' &&
                  (funRevealed ? (
                    <>
                      <strong>{lastFunEvent.name}</strong> girou a roleta:{' '}
                      <span
                        className="wheel-winner-pill"
                        style={{
                          backgroundColor:
                            WHEEL_COLORS[lastFunEvent.winnerIndex % WHEEL_COLORS.length],
                        }}
                      >
                        {lastFunEvent.winner}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>{lastFunEvent.name}</strong> está girando a roleta...
                    </>
                  ))}
              </span>
              <button className="btn btn-secondary btn-sm" onClick={onDismissFunEvent}>
                Ok
              </button>
            </div>
          )}

          {joinRequests.length > 0 && (
            <div className="requests-bar">
              {joinRequests.map((req) => (
                <div className="request-toast" key={req.requestId}>
                  <div>
                    <strong>{req.name}</strong> quer entrar na sala
                    {req.mode === 'vote' && (
                      <span className="muted" style={{ marginLeft: 8 }}>
                        (Votação: {req.yesCount}/{req.needed} sim)
                      </span>
                    )}
                  </div>
                  <div className="request-actions">
                    <button
                      className="btn btn-success btn-sm"
                      onClick={() => onDecideJoin(req.requestId, true)}
                    >
                      <i className="bi bi-check-lg" /> Aceitar
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => onDecideJoin(req.requestId, false)}
                    >
                      <i className="bi bi-x-lg" /> Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {boardOpen ? (
            <div className="screen-layout">
              <Whiteboard
                theme={theme}
                strokes={boardStrokes}
                onAddStroke={onAddBoardStroke}
                onUpdateStrokes={onUpdateBoardStrokes}
                onDeleteStrokes={onDeleteBoardStrokes}
                onUndo={onUndoBoard}
                onClear={onClearBoard}
                onClose={() => setBoardOpen(false)}
              />
              <div className="strip-grid">
                <VideoTile
                  name={myName}
                  isLocal
                  isOwner={isOwner}
                  tag={myTag}
                  subtitle={mySubtitle}
                  speakingColor={mySpeakingColor}
                  audioEnabled={audioEnabled}
                  videoEnabled={videoEnabled}
                  videoStream={localCameraStream}
                  localAudioStream={localAudioStream}
                />
                {peers.map((peer) => (
                  <VideoTile
                    key={peer.peerId}
                    name={peer.name}
                    isOwner={peer.isOwner}
                    tag={peer.tag}
                    subtitle={peer.subtitle}
                    speakingColor={peer.speakingColor}
                    tabHidden={tabHidden}
                    audioEnabled={peer.audioEnabled}
                    videoEnabled={peer.videoEnabled}
                    videoStream={remoteStreams[peer.peerId]?.cameraStream ?? null}
                    audioStream={remoteStreams[peer.peerId]?.audioStream ?? null}
                    screenAudioStream={remoteStreams[peer.peerId]?.screenAudioStream ?? null}
                    audioVolume={peerVolumes[peer.peerId] ?? 1}
                    screenAudioVolume={screenVolume}
                  />
                ))}
              </div>
            </div>
          ) : showStageMode ? (
            <div className="screen-layout">
              {validPin?.kind === 'camera' ? (
                <div className="screen-main" style={{ background: 'var(--surface)' }}>
                  {validPin.peerId === 'local' ? (
                    <VideoTile
                      name={myName}
                      isLocal
                      isOwner={isOwner}
                      isPinned
                      onTogglePin={() => setPinnedTarget(null)}
                      tag={myTag}
                      subtitle={mySubtitle}
                      speakingColor={mySpeakingColor}
                      audioEnabled={audioEnabled}
                      videoEnabled={videoEnabled}
                      videoStream={localCameraStream}
                      localAudioStream={localAudioStream}
                    />
                  ) : pinnedCameraPeer ? (
                    <VideoTile
                      name={pinnedCameraPeer.name}
                      isOwner={pinnedCameraPeer.isOwner}
                      isPinned
                      onTogglePin={() => setPinnedTarget(null)}
                      tag={pinnedCameraPeer.tag}
                      subtitle={pinnedCameraPeer.subtitle}
                      speakingColor={pinnedCameraPeer.speakingColor}
                      tabHidden={tabHidden}
                      audioEnabled={pinnedCameraPeer.audioEnabled}
                      videoEnabled={pinnedCameraPeer.videoEnabled}
                      videoStream={remoteStreams[pinnedCameraPeer.peerId]?.cameraStream ?? null}
                      audioStream={remoteStreams[pinnedCameraPeer.peerId]?.audioStream ?? null}
                      screenAudioStream={
                        remoteStreams[pinnedCameraPeer.peerId]?.screenAudioStream ?? null
                      }
                      audioVolume={peerVolumes[pinnedCameraPeer.peerId] ?? 1}
                      screenAudioVolume={screenVolume}
                    />
                  ) : null}
                </div>
              ) : (
                <div className="screen-main">
                  <video ref={screenVideoRef} autoPlay playsInline muted />
                  <span className="screen-label">{activeScreenOwner}</span>
                  {remoteSharer && (
                    <div className="screen-vol-pill">
                      <span>Som: {Math.round(screenVolume * 100)}%</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(screenVolume * 100)}
                        onChange={(e) => setScreenVolume(Number(e.target.value) / 100)}
                      />
                    </div>
                  )}
                  {activeScreenSharerId && (
                    <button
                      type="button"
                      className={`tile-pin-btn ${validPin?.kind === 'screen' ? 'pinned' : ''}`}
                      onClick={() =>
                        setPinnedTarget((cur) =>
                          cur?.kind === 'screen'
                            ? null
                            : { kind: 'screen', peerId: activeScreenSharerId }
                        )
                      }
                    >
                      {validPin?.kind === 'screen' ? 'Fixado' : 'Fixar'}
                    </button>
                  )}
                </div>
              )}

              <div className="strip-grid">
                {!(validPin?.kind === 'camera' && validPin.peerId === 'local') && (
                  <VideoTile
                    name={myName}
                    isLocal
                    isOwner={isOwner}
                    isPinned={false}
                    onTogglePin={() => setPinnedTarget({ kind: 'camera', peerId: 'local' })}
                    tag={myTag}
                    subtitle={mySubtitle}
                    speakingColor={mySpeakingColor}
                    audioEnabled={audioEnabled}
                    videoEnabled={videoEnabled}
                    videoStream={localCameraStream}
                    localAudioStream={localAudioStream}
                  />
                )}
                {peers
                  .filter((p) => !(validPin?.kind === 'camera' && validPin.peerId === p.peerId))
                  .map((peer) => (
                    <VideoTile
                      key={peer.peerId}
                      name={peer.name}
                      isOwner={peer.isOwner}
                      isPinned={false}
                      onTogglePin={() => setPinnedTarget({ kind: 'camera', peerId: peer.peerId })}
                      tag={peer.tag}
                      subtitle={peer.subtitle}
                      speakingColor={peer.speakingColor}
                      tabHidden={tabHidden}
                      audioEnabled={peer.audioEnabled}
                      videoEnabled={peer.videoEnabled}
                      videoStream={remoteStreams[peer.peerId]?.cameraStream ?? null}
                      audioStream={remoteStreams[peer.peerId]?.audioStream ?? null}
                      screenAudioStream={remoteStreams[peer.peerId]?.screenAudioStream ?? null}
                      audioVolume={peerVolumes[peer.peerId] ?? 1}
                      screenAudioVolume={screenVolume}
                    />
                  ))}
              </div>
            </div>
          ) : (
            <div className="video-grid" data-count={totalCount}>
              <VideoTile
                name={myName}
                isLocal
                isOwner={isOwner}
                isPinned={false}
                onTogglePin={() => setPinnedTarget({ kind: 'camera', peerId: 'local' })}
                tag={myTag}
                subtitle={mySubtitle}
                speakingColor={mySpeakingColor}
                audioEnabled={audioEnabled}
                videoEnabled={videoEnabled}
                videoStream={localCameraStream}
                localAudioStream={localAudioStream}
              />
              {peers.map((peer) => (
                <VideoTile
                  key={peer.peerId}
                  name={peer.name}
                  isOwner={peer.isOwner}
                  isPinned={false}
                  onTogglePin={() => setPinnedTarget({ kind: 'camera', peerId: peer.peerId })}
                  tag={peer.tag}
                  subtitle={peer.subtitle}
                  speakingColor={peer.speakingColor}
                  tabHidden={tabHidden}
                  audioEnabled={peer.audioEnabled}
                  videoEnabled={peer.videoEnabled}
                  videoStream={remoteStreams[peer.peerId]?.cameraStream ?? null}
                  audioStream={remoteStreams[peer.peerId]?.audioStream ?? null}
                  screenAudioStream={remoteStreams[peer.peerId]?.screenAudioStream ?? null}
                  audioVolume={peerVolumes[peer.peerId] ?? 1}
                  screenAudioVolume={screenVolume}
                />
              ))}
            </div>
          )}
        </main>

        {sidebar !== 'none' && (
          <aside className="sidebar">
            <div className="sidebar-header">
              <strong>{sidebar === 'chat' ? 'Chat da chamada' : 'Participantes & Áudio'}</strong>
              <button className="btn btn-secondary btn-sm" onClick={() => setSidebar('none')} title="Fechar">
                <i className="bi bi-x-lg" />
              </button>
            </div>

            {sidebar === 'chat' ? (
              <>
                <div className="sidebar-body">
                  <div className="ephemeral-note">
                    Chat 100% em memória. Tudo é apagado quando o último participante sair.
                  </div>
                  {chatMessages.map((m) => (
                    <div className="chat-msg" key={m.id}>
                      <div className="chat-meta">
                        <span className="chat-author">
                          {m.peerId === myPeerId ? `${m.name} (Você)` : m.name}
                        </span>
                        <span className="chat-time">
                          {new Date(m.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="chat-text">{renderChatText(m.text)}</div>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>
                <form
                  className="chat-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!chatInput.trim()) return;
                    onSendChat(chatInput);
                    setChatInput('');
                  }}
                >
                  <input
                    className="input"
                    placeholder="Enviar mensagem..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    maxLength={2000}
                  />
                  <button className="btn btn-primary btn-sm" type="submit" title="Enviar">
                    <i className="bi bi-send-fill" />
                  </button>
                </form>
              </>
            ) : (
              <div className="sidebar-body">
                {isOwner && (
                  <div className="owner-box">
                    <strong style={{ fontSize: '0.88rem' }}>Controles do Dono</strong>
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={requireApprovalEveryTime}
                        onChange={(e) => onToggleRequireApproval(e.target.checked)}
                      />
                      <span>Exigir aprovação a cada entrada</span>
                    </label>
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={roomLocked}
                        onChange={(e) => onToggleRoomLock(e.target.checked)}
                      />
                      <span>Trancar sala (impedir novas entradas)</span>
                    </label>
                    <p className="muted" style={{ fontSize: '0.76rem' }}>
                      Quando desmarcado, quem já foi aprovado entra direto mesmo após a sala esvaziar.
                    </p>
                  </div>
                )}

                <div className="participant-row">
                  <span>
                    {myName} (Você) {isOwner && <span className="badge badge-owner">Dono</span>}
                  </span>
                </div>

                {peers.map((p) => {
                  const vol = peerVolumes[p.peerId] ?? 1;
                  return (
                    <div className="participant-card" key={p.peerId}>
                      <div className="participant-row" style={{ border: 'none', padding: 0 }}>
                        <span>
                          {p.name} {p.isOwner && <span className="badge badge-owner">Dono</span>}
                        </span>
                        {isOwner && !p.isOwner && (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => onKickMember(p.peerId)}
                              title="Remove da chamada agora (pode pedir para entrar depois)"
                            >
                              <i className="bi bi-person-dash" /> Expulsar
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={() => onRevokeMember(p.memberId)}
                              title="Remove e bloqueia o acesso permanentemente"
                            >
                              <i className="bi bi-person-x-fill" /> Revogar
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="peer-vol-row">
                        <span className="muted" style={{ fontSize: '0.75rem' }}>
                          Volume: {Math.round(vol * 100)}%
                        </span>
                        <input
                          type="range"
                          className="quality-slider"
                          min={0}
                          max={100}
                          value={Math.round(vol * 100)}
                          onChange={(e) =>
                            setPeerVolumes((prev) => ({
                              ...prev,
                              [p.peerId]: Number(e.target.value) / 100,
                            }))
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}
      </div>

      <footer className="call-controls">
        <button
          className={`ctrl-btn ${audioEnabled ? 'active' : 'off'}`}
          onClick={() => onToggleAudio()}
        >
          <i className={`bi ${audioEnabled ? 'bi-mic-fill' : 'bi-mic-mute'}`} />
          <span>{audioEnabled ? 'Mic ligado' : 'Mic mutado'}</span>
        </button>

        <button
          className={`ctrl-btn ${videoEnabled ? 'active' : 'off'}`}
          onClick={onToggleVideo}
        >
          <i className={`bi ${videoEnabled ? 'bi-camera-video-fill' : 'bi-camera-video-off'}`} />
          <span>{videoEnabled ? 'Câmera ligada' : 'Câmera off'}</span>
        </button>

        <button
          className={`ctrl-btn desktop-only ${screenEnabled ? 'active' : ''}`}
          onClick={onToggleScreen}
        >
          <i className={`bi ${screenEnabled ? 'bi-display-fill' : 'bi-display'}`} />
          <span>{screenEnabled ? 'Parar tela' : 'Compartilhar tela'}</span>
        </button>

        <button
          className={`ctrl-btn desktop-only ${sidebar === 'chat' ? 'active' : ''}`}
          onClick={() => setSidebar((s) => (s === 'chat' ? 'none' : 'chat'))}
        >
          <i className={`bi ${sidebar === 'chat' ? 'bi-chat-dots-fill' : 'bi-chat-dots'}`} />
          <span>Chat</span>
          {unreadCount > 0 && <span className="unread-dot">{unreadCount}</span>}
        </button>

        <div className="more-wrap desktop-only">
          <button
            className={`ctrl-btn ${moreMenuOpen || boardOpen || myTag || polls.length > 0 ? 'active' : ''}`}
            onClick={() => setMoreMenuOpen((v) => !v)}
          >
            <i className={`bi ${moreMenuOpen ? 'bi-grid-fill' : 'bi-grid'}`} />
            <span>Mais</span>
            {polls.length > 0 && <span className="unread-dot">{polls.length}</span>}
          </button>

          {moreMenuOpen && (
            <>
              <div className="more-backdrop" onClick={() => setMoreMenuOpen(false)} />
              <div className="more-popover">
                <div className="emoji-strip">
                  {REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className="emoji-btn"
                      onClick={() => onSendReaction(emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <button
                  className={`btn btn-sm ${boardOpen ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setBoardOpen((b) => !b);
                    setMoreMenuOpen(false);
                  }}
                >
                  <i className={`bi ${boardOpen ? 'bi-easel-fill' : 'bi-easel'}`} />
                  {boardOpen ? 'Fechar quadro' : 'Quadro branco'}
                </button>
                <button
                  className={`btn btn-sm ${funOpen || polls.length > 0 ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setFunOpen(true);
                    setMoreMenuOpen(false);
                  }}
                >
                  <i className={`bi ${funOpen || polls.length > 0 ? 'bi-bar-chart-fill' : 'bi-bar-chart'}`} />
                  Enquetes & Sorteios {polls.length > 0 ? `(${polls.length})` : ''}
                </button>
                <button
                  className={`btn btn-sm ${clock.running ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setClockOpen(true);
                    setMoreMenuOpen(false);
                  }}
                >
                  <i className={`bi ${clock.running ? 'bi-stopwatch-fill' : 'bi-stopwatch'}`} />
                  Cronômetro & Timer
                </button>
                <button
                  className={`btn btn-sm ${myTag ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setTagsOpen(true);
                    setMoreMenuOpen(false);
                  }}
                >
                  <i className={`bi ${myTag ? 'bi-tag-fill' : 'bi-tag'}`} />
                  {myTag ? `Tag: ${myTag}` : 'Tags de status'}
                </button>
                <button
                  className={`btn btn-sm ${mySubtitle ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setSubtitleDraft(mySubtitle);
                    setSubtitleOpen(true);
                    setMoreMenuOpen(false);
                  }}
                >
                  <i className={`bi ${mySubtitle ? 'bi-card-text' : 'bi-chat-square-text'}`} />
                  {mySubtitle ? `Subtítulo: ${mySubtitle}` : 'Subtítulo na call'}
                </button>
                <button
                  className={`btn btn-sm ${audioPrefsOpen ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setAudioPrefsOpen(true);
                    setMoreMenuOpen(false);
                  }}
                >
                  <i className={`bi ${audioPrefsOpen ? 'bi-volume-up-fill' : 'bi-sliders'}`} />
                  Áudio, Borda & Qualidade
                </button>
                <button
                  className={`btn btn-sm ${sidebar === 'people' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setSidebar((s) => (s === 'people' ? 'none' : 'people'));
                    setMoreMenuOpen(false);
                  }}
                >
                  <i className={`bi ${sidebar === 'people' ? 'bi-people-fill' : 'bi-people'}`} />
                  Pessoas & Áudio ({totalCount})
                </button>
              </div>
            </>
          )}
        </div>

        <button className="ctrl-btn desktop-only leave" onClick={() => setConfirmLeaveOpen(true)}>
          <i className="bi bi-telephone-x-fill" />
          <span>Sair</span>
        </button>

        <button
          className={`ctrl-btn mobile-only ${mobileMenuOpen ? 'active' : ''}`}
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label="Abrir menu"
        >
          <i className={`bi ${mobileMenuOpen ? 'bi-grid-fill' : 'bi-list'}`} />
          <span>Menu</span>
          {(unreadCount > 0 || polls.length > 0) && (
            <span className="unread-dot">{unreadCount + polls.length}</span>
          )}
        </button>
      </footer>

      {mobileMenuOpen && (
        <div className="mobile-menu-backdrop" onClick={() => setMobileMenuOpen(false)}>
          <div className="mobile-menu-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-header">
              <strong>Opções da chamada</strong>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setMobileMenuOpen(false)}
                title="Fechar"
              >
                <i className="bi bi-x-lg" />
              </button>
            </div>

            <div className="emoji-strip">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="emoji-btn"
                  onClick={() => onSendReaction(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <button
              className="btn btn-danger"
              onClick={() => {
                setMobileMenuOpen(false);
                setConfirmLeaveOpen(true);
              }}
            >
              <i className="bi bi-telephone-x-fill" />
              Sair da chamada
            </button>

            <button className="btn btn-secondary" onClick={() => void copyInvite()}>
              <i className={`bi ${copied ? 'bi-check2-all' : 'bi-link-45deg'}`} />
              {copied ? 'Link copiado!' : 'Copiar link da sala'}
            </button>

            <button
              className={`btn ${sidebar === 'chat' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setSidebar((s) => (s === 'chat' ? 'none' : 'chat'));
                setMobileMenuOpen(false);
              }}
            >
              <i className={`bi ${sidebar === 'chat' ? 'bi-chat-dots-fill' : 'bi-chat-dots'}`} />
              Chat {unreadCount > 0 ? `(${unreadCount} novas)` : ''}
            </button>

            <button
              className={`btn ${boardOpen ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setBoardOpen((b) => !b);
                setMobileMenuOpen(false);
              }}
            >
              <i className={`bi ${boardOpen ? 'bi-easel-fill' : 'bi-easel'}`} />
              {boardOpen ? 'Fechar quadro branco' : 'Abrir quadro branco'}
            </button>

            <button
              className={`btn ${funOpen || polls.length > 0 ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setFunOpen(true);
                setMobileMenuOpen(false);
              }}
            >
              <i className={`bi ${funOpen || polls.length > 0 ? 'bi-bar-chart-fill' : 'bi-bar-chart'}`} />
              Enquetes & Sorteios {polls.length > 0 ? `(${polls.length})` : ''}
            </button>

            <button
              className={`btn ${clock.running ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setClockOpen(true);
                setMobileMenuOpen(false);
              }}
            >
              <i className={`bi ${clock.running ? 'bi-stopwatch-fill' : 'bi-stopwatch'}`} />
              Cronômetro & Timer
            </button>

            <button
              className={`btn ${myTag ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setTagsOpen(true);
                setMobileMenuOpen(false);
              }}
            >
              <i className={`bi ${myTag ? 'bi-tag-fill' : 'bi-tag'}`} />
              {myTag ? `Tag: ${myTag}` : 'Escolher tag de status'}
            </button>

            <button
              className={`btn ${mySubtitle ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setSubtitleDraft(mySubtitle);
                setSubtitleOpen(true);
                setMobileMenuOpen(false);
              }}
            >
              <i className={`bi ${mySubtitle ? 'bi-card-text' : 'bi-chat-square-text'}`} />
              {mySubtitle ? `Subtítulo: ${mySubtitle}` : 'Subtítulo na call'}
            </button>

            <button
              className="btn btn-secondary"
              onClick={() => {
                setAudioPrefsOpen(true);
                setMobileMenuOpen(false);
              }}
            >
              <i className="bi bi-sliders" />
              Áudio, Borda & Qualidade
            </button>

            <button
              className={`btn ${sidebar === 'people' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setSidebar((s) => (s === 'people' ? 'none' : 'people'));
                setMobileMenuOpen(false);
              }}
            >
              <i className={`bi ${sidebar === 'people' ? 'bi-people-fill' : 'bi-people'}`} />
              Pessoas & Áudio ({totalCount})
            </button>

            {typeof navigator.mediaDevices?.getDisplayMedia === 'function' && (
              <button
                className={`btn ${screenEnabled ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  onToggleScreen();
                  setMobileMenuOpen(false);
                }}
              >
                <i className={`bi ${screenEnabled ? 'bi-display-fill' : 'bi-display'}`} />
                {screenEnabled ? 'Parar compartilhamento de tela' : 'Compartilhar tela'}
              </button>
            )}

            <button className="btn btn-secondary" onClick={onToggleTheme}>
              <i className={`bi ${theme === 'dark' ? 'bi-sun' : 'bi-moon-fill'}`} />
              {theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            </button>
          </div>
        </div>
      )}

      {capacityNotice && (
        <div className="capacity-toast" role="status">
          <i className="bi bi-speedometer2" style={{ color: 'var(--primary)', fontSize: '1.1rem', flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: '0.84rem', lineHeight: 1.35 }}>
            {capacityNotice === 10
              ? 'O sistema detectou 10 usuários (limite da sala). A qualidade de câmera e compartilhamento de tela é reduzida para manter a estabilidade.'
              : 'O sistema detectou 5 usuários. A partir de agora, o compartilhamento de tela e câmera reduz a qualidade para manter a call leve.'}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setCapacityNotice(null)}
            title="Fechar aviso"
          >
            <i className="bi bi-x-lg" />
          </button>
        </div>
      )}

      {subtitleOpen && (
        <div className="mobile-menu-backdrop" onClick={() => setSubtitleOpen(false)}>
          <div className="mobile-menu-sheet fun-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-header">
              <strong>Subtítulo do perfil (só nesta call)</strong>
              <button className="btn btn-secondary btn-sm" onClick={() => setSubtitleOpen(false)} title="Fechar">
                <i className="bi bi-x-lg" />
              </button>
            </div>
            <p className="muted">
              Aparece abaixo do seu nome para todos na sala e some automaticamente quando você sair.
            </p>
            <input
              type="text"
              className="input"
              maxLength={60}
              placeholder="Ex: Jogando, Só ouvindo, Trabalhando..."
              value={subtitleDraft}
              onChange={(e) => setSubtitleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onChangeSubtitle(subtitleDraft);
                  setSubtitleOpen(false);
                }
              }}
              autoFocus
            />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              {mySubtitle && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    onChangeSubtitle('');
                    setSubtitleDraft('');
                    setSubtitleOpen(false);
                  }}
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onChangeSubtitle(subtitleDraft);
                  setSubtitleOpen(false);
                }}
              >
                Salvar subtítulo
              </button>
            </div>
          </div>
        </div>
      )}

      {tagsOpen && (
        <div className="mobile-menu-backdrop" onClick={() => setTagsOpen(false)}>
          <div className="mobile-menu-sheet tags-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-header">
              <strong>Escolha sua tag</strong>
              <button className="btn btn-secondary btn-sm" onClick={() => setTagsOpen(false)} title="Fechar">
                <i className="bi bi-x-lg" />
              </button>
            </div>
            <div className="tags-grid">
              {ROOM_TAGS.map((tag) => (
                <button
                  key={tag}
                  className={`tag-chip ${myTag === tag ? 'selected' : ''}`}
                  onClick={() => {
                    onChangeTag(myTag === tag ? '' : tag);
                    setTagsOpen(false);
                  }}
                >
                  {tag}
                </button>
              ))}
            </div>
            {myTag && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onChangeTag('');
                  setTagsOpen(false);
                }}
              >
                <i className="bi bi-x-circle" /> Remover tag
              </button>
            )}
          </div>
        </div>
      )}

      {funOpen && (
        <FunModal
          myPeerId={myPeerId}
          isOwner={isOwner}
          polls={polls}
          lastEvent={lastFunEvent}
          revealed={funRevealed}
          onCreatePoll={onCreatePoll}
          onVotePoll={onVotePoll}
          onClosePoll={onClosePoll}
          onFlipCoin={onFlipCoin}
          onRollDice={onRollDice}
          onSpinWheel={onSpinWheel}
          onClose={() => setFunOpen(false)}
        />
      )}

      {clockOpen && (
        <ClockModal
          clock={clock}
          displayMs={clockDisplayMs}
          pinCorner={pinClockCorner}
          onTogglePinCorner={setPinClockCorner}
          onControl={onControlClock}
          onClose={() => setClockOpen(false)}
        />
      )}

      {audioPrefsOpen && (
        <AudioPrefsModal
          speakingColor={mySpeakingColor}
          onChangeSpeakingColor={onChangeSpeakingColor}
          shortcutM={shortcutM}
          onToggleShortcutM={(next) => {
            setShortcutM(next);
            localStorage.setItem('orbee_shortcut_m', next ? '1' : '0');
          }}
          pushToTalk={pushToTalk}
          onTogglePushToTalk={(next) => {
            setPushToTalk(next);
            localStorage.setItem('orbee_ptt', next ? '1' : '0');
          }}
          screenVolume={screenVolume}
          onChangeScreenVolume={setScreenVolume}
          streamQuality={streamQuality}
          onChangeStreamQuality={onChangeStreamQuality}
          onClose={() => setAudioPrefsOpen(false)}
        />
      )}

      {confirmLeaveOpen && (
        <div className="mobile-menu-backdrop" onClick={() => setConfirmLeaveOpen(false)}>
          <div className="mobile-menu-sheet fun-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-header">
              <strong>Sair da chamada</strong>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmLeaveOpen(false)}
                title="Fechar"
              >
                <i className="bi bi-x-lg" />
              </button>
            </div>
            <p className="muted">Tem certeza que quer sair da call?</p>
            <div className="toggle-row">
              <button
                className="btn btn-secondary"
                onClick={() => setConfirmLeaveOpen(false)}
              >
                Cancelar
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  setConfirmLeaveOpen(false);
                  onLeave();
                }}
              >
                <i className="bi bi-telephone-x-fill" /> Sair da call
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
