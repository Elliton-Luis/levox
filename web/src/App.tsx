import { useEffect, useState } from 'react';
import { CallRoom } from './components/CallRoom';
import { usePwaInstall } from './hooks/usePwaInstall';
import { saveOwnerToken, useRoom } from './hooks/useRoom';
import { apiUrl } from './lib/config';

const NAME_STORAGE_KEY = 'streamfree_display_name';
const THEME_STORAGE_KEY = 'orbee_theme';

type ThemeMode = 'dark' | 'light';

function getInitialTheme(): ThemeMode {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function getRoomIdFromPath(): string | null {
  const match = window.location.pathname.match(/^\/r\/([A-Za-z0-9_-]+)\/?$/);
  return match ? match[1] : null;
}

function HomeView({ onEnterRoom }: { onEnterRoom: (roomId: string) => void }) {
  const [roomTitle, setRoomTitle] = useState('');
  const [roomPin, setRoomPin] = useState('');
  const [joinInput, setJoinInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [showAd, setShowAd] = useState<boolean>(() => localStorage.getItem('showAd') !== 'false');
  const [iosTipOpen, setIosTipOpen] = useState(false);
  const { canInstall, isIos, triggerInstall } = usePwaInstall();

  const dismissAd = () => {
    setShowAd(false);
    localStorage.setItem('showAd', 'false');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    try {
      const res = await fetch(apiUrl('/api/rooms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: roomTitle, pin: roomPin }),
      });
      if (!res.ok) throw new Error('Falha ao criar sala.');
      const data = (await res.json()) as { roomId: string; ownerToken: string };
      saveOwnerToken(data.roomId, data.ownerToken);
      onEnterRoom(data.roomId);
    } catch {
      setError('Não foi possível criar a sala. Tente novamente.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = joinInput.trim();
    if (!raw) return;
    const match = raw.match(/\/r\/([A-Za-z0-9_-]+)/);
    const id = match ? match[1] : raw;
    onEnterRoom(id);
  };

  return (
    <div className="center-page">
      <div className="brand">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <img src="/orbee-logo.svg" alt="Orbee" width={36} height={36} />
          <h1>Orbee</h1>
        </div>
        <p>Chamadas leves, gratuitas e sem limite de tempo para seu grupo.</p>
      </div>

      <div className="card-grid">
        <form className="card" onSubmit={handleCreate}>
          <h2>Criar nova sala</h2>
          <p className="muted">
            Gera um canal permanente com aprovação única. Você será o dono desta sala.
          </p>
          <input
            className="input"
            placeholder="Nome da sala (opcional)"
            value={roomTitle}
            onChange={(e) => setRoomTitle(e.target.value)}
            maxLength={60}
          />
          <input
            className="input"
            type="password"
            placeholder="PIN/Senha da sala (opcional)"
            value={roomPin}
            onChange={(e) => setRoomPin(e.target.value)}
            maxLength={32}
            autoComplete="new-password"
          />
          {error && <p style={{ color: '#fca5a5', fontSize: '0.85rem' }}>{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={creating}>
            <i className="bi bi-plus-circle-fill" />
            {creating ? 'Criando...' : 'Criar sala'}
          </button>
        </form>

        <form className="card" onSubmit={handleJoin}>
          <h2>Entrar em uma sala</h2>
          <p className="muted">Cole o link ou código compartilhado por alguém do grupo.</p>
          <input
            className="input"
            placeholder="Link ou código da sala"
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value)}
          />
          <button className="btn btn-secondary" type="submit">
            <i className="bi bi-box-arrow-in-right" />
            Ir para a sala
          </button>
        </form>
      </div>

      {showAd && (
        <section className="landing-highlights" aria-label="Diferenciais do Orbee">
          <div className="landing-highlights-head">
            <span className="landing-highlights-title">
              <i className="bi bi-stars" /> Por que o Orbee é diferente?
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={dismissAd}
              title="Fechar"
              aria-label="Fechar"
            >
              <i className="bi bi-x-lg" />
            </button>
          </div>
          <div className="landing-highlights-grid">
            <div className="highlight-pill">
              <strong>Tempo infinito</strong>
              <span>Sem corte de 40 ou 60 min como Zoom e Meet.</span>
            </div>
            <div className="highlight-pill">
              <strong>Ultra leve (~430 KB)</strong>
              <span>Sem instalar app pesado nem gastar RAM como o Discord.</span>
            </div>
            <div className="highlight-pill">
              <strong>Zero conta e efêmero</strong>
              <span>Sem login; chat e quadro somem ao sair.</span>
            </div>
            <div className="highlight-pill">
              <strong>Feito para internet fraca</strong>
              <span>De 24px a 1080p, 1–30 fps, PIN e Trancar sala.</span>
            </div>
          </div>
        </section>
      )}

      <p className="landing-disclaimer">
        <i className="bi bi-shield-check" />{' '}
        <span>
          <strong>Aviso de uso e responsabilidade:</strong> o Orbee apenas provê um meio livre,
          seguro e leve para conversas entre pessoas. O propósito do projeto é garantir a
          comunicação livre, e não a prática ou proliferação de crimes ou atos ilícitos. Tudo o
          que for dito, compartilhado ou realizado durante uma chamada é de responsabilidade
          exclusiva e pessoal de cada participante, não cabendo ao Orbee qualquer responsabilidade
          sobre o conteúdo das reuniões.
        </span>
      </p>

      <footer className="landing-footer">
        {(canInstall || isIos) && (
          <button
            type="button"
            className="landing-footer-link"
            style={{ cursor: 'pointer' }}
            onClick={() => {
              if (canInstall) {
                void triggerInstall();
              } else {
                setIosTipOpen((v) => !v);
              }
            }}
          >
            <i className="bi bi-download" />
            <span>Instalar app (PWA)</span>
          </button>
        )}
        <a
          href="https://github.com/Elliton-Luis"
          target="_blank"
          rel="noopener noreferrer"
          className="landing-footer-link"
        >
          <i className="bi bi-github" />
          <span>GitHub · Elliton-Luis</span>
        </a>
        <a
          href="https://aethel-root.vercel.app/"
          target="_blank"
          rel="noopener noreferrer"
          className="landing-footer-link"
        >
          <i className="bi bi-window" />
          <span>Aethel Root · Outros apps</span>
        </a>
      </footer>

      {iosTipOpen && isIos && (
        <p className="muted" style={{ fontSize: '0.8rem', textAlign: 'center', maxWidth: 420 }}>
          No iPhone/iPad: toque no botão <strong>Compartilhar</strong> do Safari e escolha{' '}
          <strong>Adicionar à Tela de Início</strong>.
        </p>
      )}
    </div>
  );
}

function RoomView({
  roomId,
  theme,
  onToggleTheme,
  onBackHome,
}: {
  roomId: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBackHome: () => void;
}) {
  const room = useRoom(roomId);
  const [name, setName] = useState(() => localStorage.getItem(NAME_STORAGE_KEY) || '');
  const [pin, setPin] = useState('');
  const [startAudio, setStartAudio] = useState(true);
  const [startVideo, setStartVideo] = useState(false);
  const [meta, setMeta] = useState<{
    loaded: boolean;
    exists: boolean;
    name: string;
    activeCount: number;
    hasPin: boolean;
    locked: boolean;
  }>({ loaded: false, exists: true, name: 'Sala Privada', activeCount: 0, hasPin: false, locked: false });

  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomId)}`))
      .then(async (res) => {
        if (!res.ok) return { exists: false };
        return res.json();
      })
      .then((data: { exists: boolean; name?: string; activeCount?: number; hasPin?: boolean; locked?: boolean }) => {
        if (cancelled) return;
        setMeta({
          loaded: true,
          exists: Boolean(data.exists),
          name: data.name || 'Sala Privada',
          activeCount: data.activeCount || 0,
          hasPin: Boolean(data.hasPin),
          locked: Boolean(data.locked),
        });
      })
      .catch(() => {
        if (!cancelled) setMeta((m) => ({ ...m, loaded: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  if (room.phase === 'in-call') {
    return (
      <CallRoom
        theme={theme}
        onToggleTheme={onToggleTheme}
        roomName={room.roomName}
        myName={name.trim() || 'Convidado'}
        myPeerId={room.myPeerId}
        isOwner={room.isOwner}
        requireApprovalEveryTime={room.requireApprovalEveryTime}
        roomLocked={room.roomLocked}
        peers={room.peers}
        peerStates={room.peerStates}
        remoteStreams={room.remoteStreams}
        chatMessages={room.chatMessages}
        boardStrokes={room.boardStrokes}
        polls={room.polls}
        clock={room.clock}
        lastFunEvent={room.lastFunEvent}
        funRevealed={room.funRevealed}
        reactions={room.reactions}
        joinRequests={room.joinRequests}
        audioEnabled={room.audioEnabled}
        videoEnabled={room.videoEnabled}
        screenEnabled={room.screenEnabled}
        myTag={room.myTag}
        mySubtitle={room.mySubtitle}
        mySpeakingColor={room.mySpeakingColor}
        streamQuality={room.streamQuality}
        localAudioStream={room.localAudioStream}
        localCameraStream={room.localCameraStream}
        localScreenStream={room.localScreenStream}
        onToggleAudio={(force, silent) => void room.toggleAudio(force, silent)}
        onToggleVideo={() => void room.toggleVideo()}
        onToggleScreen={() => void room.toggleScreenShare()}
        onChangeTag={room.setMyTag}
        onChangeSubtitle={room.setMySubtitle}
        onChangeSpeakingColor={room.setMySpeakingColor}
        onChangeStreamQuality={(q) => void room.updateStreamQuality(q)}
        onSendChat={room.sendChatMessage}
        onAddBoardStroke={room.sendBoardStroke}
        onUpdateBoardStrokes={room.updateBoardStrokes}
        onDeleteBoardStrokes={room.deleteBoardStrokes}
        onUndoBoard={room.undoBoardStroke}
        onClearBoard={room.clearBoard}
        onCreatePoll={room.createPoll}
        onVotePoll={room.votePoll}
        onClosePoll={room.closePoll}
        onControlClock={room.controlClock}
        onFlipCoin={room.flipCoin}
        onRollDice={(s, c, m) => room.rollDice(s, c, m)}
        onSpinWheel={room.spinWheel}
        onDismissFunEvent={room.dismissFunEvent}
        onSendReaction={room.sendReaction}
        onDecideJoin={room.decideJoinRequest}
        onToggleRequireApproval={room.toggleRequireApproval}
        onToggleRoomLock={room.toggleRoomLock}
        onKickMember={room.kickMember}
        onRevokeMember={room.revokeMember}
        onLeave={room.leaveRoom}
      />
    );
  }

  if (room.phase === 'waiting') {
    return (
      <div className="center-page">
        <div className="card card-single">
          <h2>Aguardando aprovação</h2>
          <p className="muted">{room.waitingState?.message}</p>
          <button className="btn btn-secondary" onClick={room.leaveRoom}>
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  if (room.phase === 'denied' || room.phase === 'error' || (meta.loaded && !meta.exists)) {
    return (
      <div className="center-page">
        <div className="card card-single">
          <h2>{!meta.exists ? 'Sala não encontrada' : 'Não foi possível entrar'}</h2>
          <p className="muted">
            {room.errorMsg || 'Verifique se o link está correto ou crie uma nova sala.'}
          </p>
          <button className="btn btn-primary" onClick={onBackHome}>
            Voltar ao início
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="center-page">
      <form
        className="card card-single"
        onSubmit={(e) => {
          e.preventDefault();
          const clean = name.trim() || 'Convidado';
          localStorage.setItem(NAME_STORAGE_KEY, clean);
          void room.joinRoom(clean, startAudio, startVideo, pin);
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2>{meta.name}</h2>
          <span className="badge">
            {meta.locked ? 'Trancada · ' : ''}
            {meta.activeCount}/10 na sala
          </span>
        </div>
        <p className="muted">Escolha seu nome e quais canais quer ligar ao entrar.</p>

        <input
          className="input"
          placeholder="Seu nome ou apelido"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={32}
          autoFocus
        />

        {meta.hasPin && (
          <input
            className="input"
            type="password"
            placeholder="PIN da sala"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            maxLength={32}
            autoComplete="off"
          />
        )}

        <div className="toggle-row">
          <button
            type="button"
            className={`btn ${startAudio ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStartAudio((v) => !v)}
          >
            <i className={`bi ${startAudio ? 'bi-mic-fill' : 'bi-mic-mute'}`} />
            {startAudio ? 'Mic: Ligado' : 'Mic: Mudo'}
          </button>
          <button
            type="button"
            className={`btn ${startVideo ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStartVideo((v) => !v)}
          >
            <i className={`bi ${startVideo ? 'bi-camera-video-fill' : 'bi-camera-video-off'}`} />
            {startVideo ? 'Câmera: Ligada' : 'Câmera: Off'}
          </button>
        </div>

        <button
          className="btn btn-primary"
          type="submit"
          disabled={room.phase === 'connecting'}
        >
          <i className="bi bi-telephone-fill" />
          {room.phase === 'connecting' ? 'Conectando...' : 'Entrar na chamada'}
        </button>

        <button type="button" className="btn btn-secondary" onClick={onBackHome}>
          Voltar
        </button>
      </form>
    </div>
  );
}

export function App() {
  const [roomId, setRoomId] = useState<string | null>(() => getRoomIdFromPath());
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  useEffect(() => {
    const onPop = () => setRoomId(getRoomIdFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigateToRoom = (id: string) => {
    window.history.pushState({}, '', `/r/${id}`);
    setRoomId(id);
  };

  const navigateHome = () => {
    window.history.pushState({}, '', '/');
    setRoomId(null);
  };

  if (roomId) {
    return (
      <>
        {roomId && (
          <RoomView
            roomId={roomId}
            theme={theme}
            onToggleTheme={toggleTheme}
            onBackHome={navigateHome}
          />
        )}
      </>
    );
  }
  return (
    <>
      <button className="btn btn-secondary btn-sm theme-corner" onClick={toggleTheme}>
        <i className={`bi ${theme === 'dark' ? 'bi-sun' : 'bi-moon-fill'}`} />
        {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
      </button>
      <HomeView onEnterRoom={navigateToRoom} />
    </>
  );
}
