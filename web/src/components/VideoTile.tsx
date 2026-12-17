import { useEffect, useRef } from 'react';

interface VideoTileProps {
  name: string;
  isLocal?: boolean;
  isOwner?: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  tag?: string;
  tabHidden?: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  videoStream: MediaStream | null;
  audioStream?: MediaStream | null;
  screenAudioStream?: MediaStream | null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0] || ''}${parts[1][0] || ''}`;
}

export function VideoTile({
  name,
  isLocal,
  isOwner,
  isPinned = false,
  onTogglePin,
  tag,
  tabHidden = false,
  audioEnabled,
  videoEnabled,
  videoStream,
  audioStream,
  screenAudioStream,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const screenAudioRef = useRef<HTMLAudioElement>(null);

  const shouldRenderVideo = Boolean(videoEnabled && videoStream && (!tabHidden || isLocal));

  useEffect(() => {
    if (!isLocal && videoStream) {
      for (const track of videoStream.getVideoTracks()) {
        track.enabled = !tabHidden;
      }
    }
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = shouldRenderVideo ? videoStream : null;
  }, [isLocal, shouldRenderVideo, tabHidden, videoStream]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || isLocal) return;
    el.srcObject = audioStream || null;
  }, [audioStream, isLocal]);

  useEffect(() => {
    const el = screenAudioRef.current;
    if (!el || isLocal) return;
    el.srcObject = screenAudioStream || null;
  }, [screenAudioStream, isLocal]);

  return (
    <div className="tile">
      {shouldRenderVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={isLocal ? 'mirror' : undefined}
        />
      ) : (
        <div className="avatar-circle">{getInitials(name)}</div>
      )}

      {/* Audio channels are kept independent of video so voice works even with cam off */}
      {!isLocal && <audio ref={audioRef} autoPlay playsInline />}
      {!isLocal && <audio ref={screenAudioRef} autoPlay playsInline />}

      {tag && <span className="tile-tag">{tag}</span>}

      {onTogglePin && (
        <button
          type="button"
          className={`tile-pin-btn ${isPinned ? 'pinned' : ''}`}
          onClick={onTogglePin}
          title={isPinned ? 'Desafixar' : 'Fixar em destaque'}
        >
          {isPinned ? 'Fixado' : 'Fixar'}
        </button>
      )}

      <div className="tile-footer">
        <span className="tile-name">
          <span>{isLocal ? `${name} (Você)` : name}</span>
          {isOwner && <span className="badge badge-owner">Dono</span>}
          {!audioEnabled && <span className="mic-off-pill">Mudo</span>}
        </span>
      </div>
    </div>
  );
}
