import { SPEAKING_BORDER_COLORS, type StreamQuality } from '../types';

interface AudioPrefsModalProps {
  speakingColor: string;
  onChangeSpeakingColor: (color: string) => void;
  shortcutM: boolean;
  onToggleShortcutM: (next: boolean) => void;
  pushToTalk: boolean;
  onTogglePushToTalk: (next: boolean) => void;
  screenVolume: number;
  onChangeScreenVolume: (vol: number) => void;
  streamQuality: StreamQuality;
  onChangeStreamQuality: (q: StreamQuality) => void;
  onClose: () => void;
}

export function AudioPrefsModal({
  speakingColor,
  onChangeSpeakingColor,
  shortcutM,
  onToggleShortcutM,
  pushToTalk,
  onTogglePushToTalk,
  screenVolume,
  onChangeScreenVolume,
  streamQuality,
  onChangeStreamQuality,
  onClose,
}: AudioPrefsModalProps) {
  return (
    <div className="mobile-menu-backdrop" onClick={onClose}>
      <div className="mobile-menu-sheet fun-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mobile-menu-header">
          <strong>Áudio, Borda & Qualidade</strong>
          <button className="btn btn-secondary btn-sm" onClick={onClose} title="Fechar">
            <i className="bi bi-x-lg" />
          </button>
        </div>

        <div className="quality-control">
          <div className="quality-label">
            <span>Cor da sua borda ao falar</span>
          </div>
          <div className="board-group" style={{ marginTop: 4, flexWrap: 'wrap' }}>
            {SPEAKING_BORDER_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`color-dot ${speakingColor === c ? 'selected' : ''}`}
                style={{ backgroundColor: c }}
                onClick={() => onChangeSpeakingColor(c)}
                aria-label={`Cor ${c}`}
              />
            ))}
            <input
              type="color"
              className="color-picker-input"
              value={speakingColor}
              onChange={(e) => onChangeSpeakingColor(e.target.value)}
              title="Escolher qualquer cor"
              aria-label="Escolher cor personalizada da borda"
            />
          </div>
        </div>

        <div className="quality-control">
          <div className="quality-label">
            <span>Volume do som da apresentação</span>
            <strong>{Math.round(screenVolume * 100)}%</strong>
          </div>
          <input
            type="range"
            className="quality-slider"
            min={0}
            max={100}
            value={Math.round(screenVolume * 100)}
            onChange={(e) => onChangeScreenVolume(Number(e.target.value) / 100)}
          />
        </div>

        <div className="quality-control">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={shortcutM}
              onChange={(e) => onToggleShortcutM(e.target.checked)}
            />
            <span>Atalho tecla M para mutar/desmutar</span>
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={pushToTalk}
              onChange={(e) => onTogglePushToTalk(e.target.checked)}
            />
            <span>Push-to-Talk (segurar Espaço para falar)</span>
          </label>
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
              onChangeStreamQuality({ ...streamQuality, height: Number(e.target.value) })
            }
          />
          <div className="quality-label" style={{ marginTop: 4 }}>
            <span>FPS da Transmissão</span>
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
              onChangeStreamQuality({ ...streamQuality, fps: Number(e.target.value) })
            }
          />
          <div className="dice-row" style={{ marginTop: 4 }}>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => onChangeStreamQuality({ height: 24, fps: 1 })}
            >
              24p · 1fps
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
    </div>
  );
}
