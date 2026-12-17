import { useEffect, useRef, useState } from 'react';
import type {
  ChatMessage,
  JoinRequestItem,
  PeerInfo,
  RemoteStreams,
  ScreenQualityPreset,
  VideoQualityPreset,
} from '../types';
import { VideoTile } from './VideoTile';

interface CallRoomProps {
  roomName: string;
  myName: string;
  myPeerId: string;
  isOwner: boolean;
  requireApprovalEveryTime: boolean;
  peers: PeerInfo[];
  remoteStreams: Record<string, RemoteStreams>;
  chatMessages: ChatMessage[];
  joinRequests: JoinRequestItem[];
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenEnabled: boolean;
  videoQuality: VideoQualityPreset;
  screenQuality: ScreenQualityPreset;
  localCameraStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
  onToggleScreen: () => void;
  onChangeVideoQuality: (q: VideoQualityPreset) => void;
  onChangeScreenQuality: (q: ScreenQualityPreset) => void;
  onSendChat: (text: string) => void;
  onDecideJoin: (requestId: string, approve: boolean) => void;
  onToggleRequireApproval: (next: boolean) => void;
  onRevokeMember: (memberId: string) => void;
  onLeave: () => void;
}

export function CallRoom({
  roomName,
  myName,
  myPeerId,
  isOwner,
  requireApprovalEveryTime,
  peers,
  remoteStreams,
  chatMessages,
  joinRequests,
  audioEnabled,
  videoEnabled,
  screenEnabled,
  videoQuality,
  screenQuality,
  localCameraStream,
  localScreenStream,
  onToggleAudio,
  onToggleVideo,
  onToggleScreen,
  onChangeVideoQuality,
  onChangeScreenQuality,
  onSendChat,
  onDecideJoin,
  onToggleRequireApproval,
  onRevokeMember,
  onLeave,
}: CallRoomProps) {
  const [sidebar, setSidebar] = useState<'none' | 'chat' | 'people'>('none');
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [copied, setCopied] = useState(false);

  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const prevChatLenRef = useRef(chatMessages.length);

  // Determine active screen share (remote or local)
  const remoteSharer = peers.find(
    (p) => p.screenEnabled && remoteStreams[p.peerId]?.screenStream
  );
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

  useEffect(() => {
    const el = screenVideoRef.current;
    if (el) {
      el.srcObject = activeScreenStream;
    }
  }, [activeScreenStream]);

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

        <div className="header-right">
          <select
            className="select-compact"
            title="Qualidade do vídeo enviado"
            value={videoQuality}
            onChange={(e) => onChangeVideoQuality(e.target.value as VideoQualityPreset)}
          >
            <option value="auto">Vídeo: Auto</option>
            <option value="eco">Vídeo: Eco (180p)</option>
            <option value="balanced">Vídeo: Padrão (360p)</option>
            <option value="hd">Vídeo: HD (720p)</option>
          </select>

          <select
            className="select-compact"
            title="Modo de compartilhamento de tela"
            value={screenQuality}
            onChange={(e) => onChangeScreenQuality(e.target.value as ScreenQualityPreset)}
          >
            <option value="detail">Tela: Nitidez</option>
            <option value="motion">Tela: Fluidez</option>
          </select>

          <button className="btn btn-secondary btn-sm" onClick={copyInvite}>
            {copied ? 'Link copiado!' : 'Copiar link'}
          </button>
        </div>
      </header>

      <div className="call-body">
        <main className="stage">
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

          {activeScreenStream ? (
            <div className="screen-layout">
              <div className="screen-main">
                <video ref={screenVideoRef} autoPlay playsInline muted />
                <span className="screen-label">{activeScreenOwner}</span>
              </div>
              <div className="strip-grid">
                <VideoTile
                  name={myName}
                  isLocal
                  isOwner={isOwner}
                  audioEnabled={audioEnabled}
                  videoEnabled={videoEnabled}
                  videoStream={localCameraStream}
                />
                {peers.map((peer) => (
                  <VideoTile
                    key={peer.peerId}
                    name={peer.name}
                    isOwner={peer.isOwner}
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
                audioEnabled={audioEnabled}
                videoEnabled={videoEnabled}
                videoStream={localCameraStream}
              />
              {peers.map((peer) => (
                <VideoTile
                  key={peer.peerId}
                  name={peer.name}
                  isOwner={peer.isOwner}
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
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => onRevokeMember(p.memberId)}
                      >
                        Revogar
                      </button>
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
          {videoEnabled ? 'Câmera ligada' : 'Câmera desligada'}
        </button>

        <button
          className={`ctrl-btn ${screenEnabled ? 'active' : ''}`}
          onClick={onToggleScreen}
        >
          {screenEnabled ? 'Parar tela' : 'Compartilhar tela'}
        </button>

        <button
          className={`ctrl-btn ${sidebar === 'chat' ? 'active' : ''}`}
          onClick={() => setSidebar((s) => (s === 'chat' ? 'none' : 'chat'))}
        >
          Chat
          {unreadCount > 0 && <span className="unread-dot">{unreadCount}</span>}
        </button>

        <button
          className={`ctrl-btn ${sidebar === 'people' ? 'active' : ''}`}
          onClick={() => setSidebar((s) => (s === 'people' ? 'none' : 'people'))}
        >
          Pessoas
        </button>

        <button className="ctrl-btn leave" onClick={onLeave}>
          Sair
        </button>
      </footer>
    </div>
  );
}
