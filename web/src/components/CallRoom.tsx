import { useEffect, useRef, useState } from 'react';
import {
  REACTION_EMOJIS,
  ROOM_TAGS,
  type BoardStroke,
  type ChatMessage,
  type FloatingReaction,
  type FunEvent,
  type JoinRequestItem,
  type PeerInfo,
  type RemoteStreams,
  type StreamQuality,
} from '../types';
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
  peers: PeerInfo[];
  remoteStreams: Record<string, RemoteStreams>;
  chatMessages: ChatMessage[];
  boardStrokes: BoardStroke[];
  lastFunEvent: FunEvent | null;
  reactions: FloatingReaction[];
  joinRequests: JoinRequestItem[];
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenEnabled: boolean;
  myTag: string;
  streamQuality: StreamQuality;
  localCameraStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
  onToggleScreen: () => void;
  onChangeTag: (tag: string) => void;
  onChangeStreamQuality: (q: StreamQuality) => void;
  onSendChat: (text: string) => void;
  onAddBoardStroke: (stroke: BoardStroke) => void;
  onUndoBoard: () => void;
  onClearBoard: () => void;
  onFlipCoin: () => void;
  onRollDice: (sides: number) => void;
  onSpinWheel: (options: string[]) => void;
  onDismissFunEvent: () => void;
  onSendReaction: (emoji: string) => void;
  onDecideJoin: (requestId: string, approve: boolean) => void;
  onToggleRequireApproval: (next: boolean) => void;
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
  peers,
  remoteStreams,
  chatMessages,
  boardStrokes,
  lastFunEvent,
  reactions,
  joinRequests,
  audioEnabled,
  videoEnabled,
  screenEnabled,
  myTag,
  streamQuality,
  localCameraStream,
  localScreenStream,
  onToggleAudio,
  onToggleVideo,
  onToggleScreen,
  onChangeTag,
  onChangeStreamQuality,
  onSendChat,
  onAddBoardStroke,
  onUndoBoard,
  onClearBoard,
  onFlipCoin,
  onRollDice,
  onSpinWheel,
  onDismissFunEvent,
  onSendReaction,
  onDecideJoin,
  onToggleRequireApproval,
  onKickMember,
  onRevokeMember,
  onLeave,
}: CallRoomProps) {
  const [sidebar, setSidebar] = useState<'none' | 'chat' | 'people'>('none');
  const [boardOpen, setBoardOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [funOpen, setFunOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pinnedTarget, setPinnedTarget] = useState<{
    kind: 'camera' | 'screen';
    peerId: string;
  } | null>(null);
  const [tabHidden, setTabHidden] = useState(() => document.hidden);
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const prevChatLenRef = useRef(chatMessages.length);

  // Determine active screen share (remote or local)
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

  // Clear pin if the pinned peer left or stopped sharing screen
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

  const showStageMode =
    !boardOpen && (Boolean(validPin) || Boolean(activeScreenStream));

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

  return (
    <div className="call-shell">
      <header className="call-header">
        <div className="header-left">
          <span className="room-title">{roomName}</span>
          <span className="badge">{totalCount} na call</span>
          {isOwner && <span className="badge badge-owner">Dono</span>}
        </div>

        <div className="header-right header-desktop-only">
          <button className="btn btn-secondary btn-sm" onClick={onToggleTheme}>
            {theme === 'dark' ? 'Tema: Escuro' : 'Tema: Claro'}
          </button>

          <button className="btn btn-secondary btn-sm" onClick={copyInvite}>
            {copied ? 'Link copiado!' : 'Copiar link'}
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
          {lastFunEvent && (
            <div className="fun-banner">
              <span>
                {lastFunEvent.kind === 'coin' && (
                  <>
                    <strong>{lastFunEvent.name}</strong> jogou a moeda:{' '}
                    <strong>{lastFunEvent.result}</strong>
                  </>
                )}
                {lastFunEvent.kind === 'dice' && (
                  <>
                    <strong>{lastFunEvent.name}</strong> rolou um D{lastFunEvent.sides}:{' '}
                    <strong>{lastFunEvent.result}</strong>
                  </>
                )}
                {lastFunEvent.kind === 'wheel' && (
                  <>
                    <strong>{lastFunEvent.name}</strong> girou a roleta:{' '}
                    <strong>{lastFunEvent.winner}</strong>
                  </>
                )}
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
                      Aceitar
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => onDecideJoin(req.requestId, false)}
                    >
                      Recusar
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
                  audioEnabled={audioEnabled}
                  videoEnabled={videoEnabled}
                  videoStream={localCameraStream}
                />
                {peers.map((peer) => (
                  <VideoTile
                    key={peer.peerId}
                    name={peer.name}
                    isOwner={peer.isOwner}
                    tag={peer.tag}
                    tabHidden={tabHidden}
                    audioEnabled={peer.audioEnabled}
                    videoEnabled={peer.videoEnabled}
                    videoStream={remoteStreams[peer.peerId]?.cameraStream ?? null}
                    audioStream={remoteStreams[peer.peerId]?.audioStream ?? null}
                    screenAudioStream={remoteStreams[peer.peerId]?.screenAudioStream ?? null}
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
                      audioEnabled={audioEnabled}
                      videoEnabled={videoEnabled}
                      videoStream={localCameraStream}
                    />
                  ) : pinnedCameraPeer ? (
                    <VideoTile
                      name={pinnedCameraPeer.name}
                      isOwner={pinnedCameraPeer.isOwner}
                      isPinned
                      onTogglePin={() => setPinnedTarget(null)}
                      tag={pinnedCameraPeer.tag}
                      tabHidden={tabHidden}
                      audioEnabled={pinnedCameraPeer.audioEnabled}
                      videoEnabled={pinnedCameraPeer.videoEnabled}
                      videoStream={remoteStreams[pinnedCameraPeer.peerId]?.cameraStream ?? null}
                      audioStream={remoteStreams[pinnedCameraPeer.peerId]?.audioStream ?? null}
                      screenAudioStream={
                        remoteStreams[pinnedCameraPeer.peerId]?.screenAudioStream ?? null
                      }
                    />
                  ) : null}
                </div>
              ) : (
                <div className="screen-main">
                  <video ref={screenVideoRef} autoPlay playsInline muted />
                  <span className="screen-label">{activeScreenOwner}</span>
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
                    audioEnabled={audioEnabled}
                    videoEnabled={videoEnabled}
                    videoStream={localCameraStream}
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
                      tabHidden={tabHidden}
                      audioEnabled={peer.audioEnabled}
                      videoEnabled={peer.videoEnabled}
                      videoStream={remoteStreams[peer.peerId]?.cameraStream ?? null}
                      audioStream={remoteStreams[peer.peerId]?.audioStream ?? null}
                      screenAudioStream={remoteStreams[peer.peerId]?.screenAudioStream ?? null}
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
                audioEnabled={audioEnabled}
                videoEnabled={videoEnabled}
                videoStream={localCameraStream}
              />
              {peers.map((peer) => (
                <VideoTile
                  key={peer.peerId}
                  name={peer.name}
                  isOwner={peer.isOwner}
                  isPinned={false}
                  onTogglePin={() => setPinnedTarget({ kind: 'camera', peerId: peer.peerId })}
                  tag={peer.tag}
                  tabHidden={tabHidden}
                  audioEnabled={peer.audioEnabled}
                  videoEnabled={peer.videoEnabled}
                  videoStream={remoteStreams[peer.peerId]?.cameraStream ?? null}
                  audioStream={remoteStreams[peer.peerId]?.audioStream ?? null}
                  screenAudioStream={remoteStreams[peer.peerId]?.screenAudioStream ?? null}
                />
              ))}
            </div>
          )}
        </main>

        {sidebar !== 'none' && (
          <aside className="sidebar">
            <div className="sidebar-header">
              <strong>{sidebar === 'chat' ? 'Chat da chamada' : 'Participantes & Segurança'}</strong>
              <button className="btn btn-secondary btn-sm" onClick={() => setSidebar('none')}>
                Fechar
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
                      <div className="chat-text">{m.text}</div>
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
                  <button className="btn btn-primary btn-sm" type="submit">
                    Enviar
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

                {peers.map((p) => (
                  <div className="participant-row" key={p.peerId}>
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
                          Expulsar
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => onRevokeMember(p.memberId)}
                          title="Remove e bloqueia o acesso permanentemente"
                        >
                          Revogar
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      <footer className="call-controls">
        <button
          className={`ctrl-btn ${audioEnabled ? 'active' : 'off'}`}
          onClick={onToggleAudio}
        >
          {audioEnabled ? 'Mic ligado' : 'Mic mutado'}
        </button>

        <button
          className={`ctrl-btn ${videoEnabled ? 'active' : 'off'}`}
          onClick={onToggleVideo}
        >
          {videoEnabled ? 'Câmera ligada' : 'Câmera off'}
        </button>

        <button
          className={`ctrl-btn desktop-only ${screenEnabled ? 'active' : ''}`}
          onClick={onToggleScreen}
        >
          {screenEnabled ? 'Parar tela' : 'Compartilhar tela'}
        </button>

        <button
          className={`ctrl-btn desktop-only ${sidebar === 'chat' ? 'active' : ''}`}
          onClick={() => setSidebar((s) => (s === 'chat' ? 'none' : 'chat'))}
        >
          Chat
          {unreadCount > 0 && <span className="unread-dot">{unreadCount}</span>}
        </button>

        <div className="more-wrap desktop-only">
          <button
            className={`ctrl-btn ${moreMenuOpen || boardOpen || myTag ? 'active' : ''}`}
            onClick={() => setMoreMenuOpen((v) => !v)}
          >
            Mais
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
                      onClick={() => {
                        onSendReaction(emoji);
                      }}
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
                  {boardOpen ? 'Fechar quadro' : 'Quadro branco'}
                </button>
                <button
                  className={`btn btn-sm ${myTag ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setTagsOpen(true);
                    setMoreMenuOpen(false);
                  }}
                >
                  {myTag ? `Tag: ${myTag}` : 'Tags de status'}
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setFunOpen(true);
                    setMoreMenuOpen(false);
                  }}
                >
                  Roleta, Dados & Moeda
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setQualityOpen(true);
                    setMoreMenuOpen(false);
                  }}
                >
                  Qualidade ({streamQuality.height}p · {streamQuality.fps}fps)
                </button>
                <button
                  className={`btn btn-sm ${sidebar === 'people' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setSidebar((s) => (s === 'people' ? 'none' : 'people'));
                    setMoreMenuOpen(false);
                  }}
                >
                  Pessoas & Segurança ({totalCount})
                </button>
              </div>
            </>
          )}
        </div>

        <button className="ctrl-btn desktop-only leave" onClick={onLeave}>
          Sair
        </button>

        <button
          className={`ctrl-btn mobile-only ${mobileMenuOpen ? 'active' : ''}`}
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label="Abrir menu"
        >
          ☰ Menu
          {unreadCount > 0 && <span className="unread-dot">{unreadCount}</span>}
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
              >
                Fechar
              </button>
            </div>

            <div className="emoji-strip">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="emoji-btn"
                  onClick={() => {
                    onSendReaction(emoji);
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <button
              className="btn btn-secondary"
              onClick={() => {
                void copyInvite();
              }}
            >
              {copied ? 'Link copiado!' : 'Copiar link da sala'}
            </button>

            <button
              className={`btn ${boardOpen ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setBoardOpen((b) => !b);
                setMobileMenuOpen(false);
              }}
            >
              {boardOpen ? 'Fechar quadro branco' : 'Abrir quadro branco'}
            </button>

            <button
              className={`btn ${myTag ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setTagsOpen(true);
                setMobileMenuOpen(false);
              }}
            >
              {myTag ? `Tag: ${myTag}` : 'Escolher tag de status'}
            </button>

            <button
              className="btn btn-secondary"
              onClick={() => {
                setFunOpen(true);
                setMobileMenuOpen(false);
              }}
            >
              Roleta, Dados & Moeda
            </button>

            <button
              className="btn btn-secondary"
              onClick={() => {
                setSidebar((s) => (s === 'chat' ? 'none' : 'chat'));
                setMobileMenuOpen(false);
              }}
            >
              Chat {unreadCount > 0 ? `(${unreadCount} novas)` : ''}
            </button>

            <button
              className="btn btn-secondary"
              onClick={() => {
                setSidebar((s) => (s === 'people' ? 'none' : 'people'));
                setMobileMenuOpen(false);
              }}
            >
              Pessoas & Segurança ({totalCount})
            </button>

            {typeof navigator.mediaDevices?.getDisplayMedia === 'function' && (
              <button
                className={`btn ${screenEnabled ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  onToggleScreen();
                  setMobileMenuOpen(false);
                }}
              >
                {screenEnabled ? 'Parar compartilhamento de tela' : 'Compartilhar tela'}
              </button>
            )}

            <button
              className="btn btn-secondary"
              onClick={() => {
                setQualityOpen(true);
                setMobileMenuOpen(false);
              }}
            >
              Qualidade ({streamQuality.height}p · {streamQuality.fps}fps)
            </button>

            <button
              className="btn btn-secondary"
              onClick={onToggleTheme}
            >
              {theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            </button>

            <button
              className="btn btn-danger"
              onClick={() => {
                setMobileMenuOpen(false);
                onLeave();
              }}
            >
              Sair da chamada
            </button>
          </div>
        </div>
      )}

      {tagsOpen && (
        <div className="mobile-menu-backdrop" onClick={() => setTagsOpen(false)}>
          <div className="mobile-menu-sheet tags-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-header">
              <strong>Escolha sua tag</strong>
              <button className="btn btn-secondary btn-sm" onClick={() => setTagsOpen(false)}>
                Fechar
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
                Remover tag
              </button>
            )}
          </div>
        </div>
      )}

      {funOpen && (
        <FunModal
          lastEvent={lastFunEvent}
          onFlipCoin={onFlipCoin}
          onRollDice={onRollDice}
          onSpinWheel={onSpinWheel}
          onClose={() => setFunOpen(false)}
        />
      )}

      {qualityOpen && (
        <div className="mobile-menu-backdrop" onClick={() => setQualityOpen(false)}>
          <div className="mobile-menu-sheet fun-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-header">
              <strong>Qualidade da Transmissão</strong>
              <button className="btn btn-secondary btn-sm" onClick={() => setQualityOpen(false)}>
                Fechar
              </button>
            </div>

            <div className="quality-control">
              <div className="quality-label">
                <span>Resolução da Câmera</span>
                <strong>
                  {Math.max(42, Math.round((streamQuality.height * 16) / 9))}×{streamQuality.height}px
                  {streamQuality.height <= 48 ? ' (Batata)' : streamQuality.height >= 1080 ? ' (Full HD)' : ''}
                </strong>
              </div>
              <input
                type="range"
                className="quality-slider"
                min={24}
                max={1080}
                step={2}
                value={streamQuality.height}
                onChange={(e) =>
                  onChangeStreamQuality({
                    ...streamQuality,
                    height: Number(e.target.value),
                  })
                }
              />
              <div className="quality-bounds">
                <span>24px</span>
                <span>1080p</span>
              </div>
              <p className="muted" style={{ fontSize: '0.75rem' }}>
                A apresentação de tela sempre mantém no mínimo 720p · 15fps para continuar legível.
              </p>
            </div>

            <div className="quality-control">
              <div className="quality-label">
                <span>Taxa de quadros (FPS)</span>
                <strong>{streamQuality.fps} fps</strong>
              </div>
              <input
                type="range"
                className="quality-slider"
                min={1}
                max={30}
                step={1}
                value={streamQuality.fps}
                onChange={(e) =>
                  onChangeStreamQuality({
                    ...streamQuality,
                    fps: Number(e.target.value),
                  })
                }
              />
              <div className="quality-bounds">
                <span>1 fps</span>
                <span>30 fps</span>
              </div>
            </div>

            <div className="dice-row">
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => onChangeStreamQuality({ height: 24, fps: 1 })}
              >
                24p · 1fps
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => onChangeStreamQuality({ height: 144, fps: 12 })}
              >
                144p · 12fps
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => onChangeStreamQuality({ height: 360, fps: 24 })}
              >
                360p · 24fps
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => onChangeStreamQuality({ height: 1080, fps: 30 })}
              >
                Full HD · 30fps
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
