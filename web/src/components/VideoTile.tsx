import { useEffect, useRef } from 'react';
import { useSpeakingDetector } from '../hooks/useSpeakingDetector';

interface VideoTileProps {
  name: string;
  isLocal?: boolean;
  isOwner?: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  tag?: string;
  subtitle?: string;
  speakingColor?: string;
  tabHidden?: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  videoStream: MediaStream | null;
  localAudioStream?: MediaStream | null;
  audioStream?: MediaStream | null;
  screenAudioStream?: MediaStream | null;
  audioVolume?: number;
  screenAudioVolume?: number;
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
  subtitle,
  speakingColor = '#8fa8c8',
  tabHidden = false,
  audioEnabled,
  videoEnabled,
  videoStream,
  localAudioStream = null,
  audioStream = null,
  screenAudioStream = null,
  audioVolume = 1,
  screenAudioVolume = 1,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const screenAudioRef = useRef<HTMLAudioElement>(null);

  const shouldRenderVideo = Boolean(videoEnabled && videoStream && (!tabHidden || isLocal));
  const isSpeaking = useSpeakingDetector(isLocal ? localAudioStream : audioStream, audioEnabled);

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
    const el = audioRef.current;
    if (!el || isLocal) return;
    el.volume = Math.min(1, Math.max(0, audioVolume));
  }, [audioVolume, isLocal]);

  useEffect(() => {
    const el = screenAudioRef.current;
    if (!el || isLocal) return;
    el.srcObject = screenAudioStream || null;
  }, [screenAudioStream, isLocal]);

  useEffect(() => {
    const el = screenAudioRef.current;
    if (!el || isLocal) return;
    el.volume = Math.min(1, Math.max(0, screenAudioVolume));
  }, [screenAudioVolume, isLocal]);

  const activeColor = speakingColor || '#8fa8c8';
  const tileStyle = {
    '--speak-color': activeColor,
  } as React.CSSProperties;

  return (
    <div className={`tile ${isSpeaking ? 'speaking' : ''}`} style={tileStyle}>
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
          <i className={`bi ${isPinned ? 'bi-pin-angle-fill' : 'bi-pin-angle'}`} />{' '}
          {isPinned ? 'Fixado' : 'Fixar'}
        </button>
      )}

      <div className="tile-footer">
        <span className="tile-name">
          <span className="tile-name-row">
            <span>{isLocal ? `${name} (Você)` : name}</span>
            {isOwner && <span className="badge badge-owner">Dono</span>}
            {!audioEnabled && (
              <span className="mic-off-pill" title="Microfone mutado">
                <i className="bi bi-mic-mute-fill" />
              </span>
            )}
          </span>
          {subtitle && <span className="tile-subtitle">{subtitle}</span>}
        </span>
      </div>
    </div>
  );
}
