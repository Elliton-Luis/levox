import { useEffect, useState } from 'react';
import type { FunEvent } from '../types';

interface FunModalProps {
  lastEvent: FunEvent | null;
  onFlipCoin: () => void;
  onRollDice: (sides: number) => void;
  onSpinWheel: (options: string[]) => void;
  onClose: () => void;
}

const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100];
const WHEEL_COLORS = ['#8fa8c8', '#8ab89d', '#d98a8a', '#d8be89', '#a59ac8', '#89b8b4'];

export function FunModal({
  lastEvent,
  onFlipCoin,
  onRollDice,
  onSpinWheel,
  onClose,
}: FunModalProps) {
  const [tab, setTab] = useState<'coin' | 'dice' | 'wheel'>('wheel');
  const [sides, setSides] = useState(6);
  const [wheelInput, setWheelInput] = useState('Pizza\nHambúrguer\nSushi\nTacos');
  const [wheelRotation, setWheelRotation] = useState(0);

  const parsedOptions = wheelInput
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);

  useEffect(() => {
    if (lastEvent?.kind === 'wheel' && lastEvent.options.length >= 2) {
      const n = lastEvent.options.length;
      const sliceAngle = 360 / n;
      const targetCenter = lastEvent.winnerIndex * sliceAngle + sliceAngle / 2;
      // Rotate clockwise multiple turns so the top pointer (0deg) lands on winnerIndex
      setWheelRotation((prev) => {
        const base = Math.ceil(prev / 360) * 360 + 1080;
        return base + (360 - targetCenter);
      });
    }
  }, [lastEvent]);

  const wheelGradient =
    parsedOptions.length >= 2
      ? `conic-gradient(${parsedOptions
          .map((_, idx) => {
            const start = (idx * 100) / parsedOptions.length;
            const end = ((idx + 1) * 100) / parsedOptions.length;
            const color = WHEEL_COLORS[idx % WHEEL_COLORS.length];
            return `${color} ${start}% ${end}%`;
          })
          .join(', ')})`
      : 'var(--surface-2)';

  return (
    <div className="mobile-menu-backdrop" onClick={onClose}>
      <div className="mobile-menu-sheet fun-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mobile-menu-header">
          <strong>Sorteios da Sala</strong>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            Fechar
          </button>
        </div>

        <div className="fun-tabs">
          <button
            className={`btn btn-sm ${tab === 'wheel' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('wheel')}
          >
            Roleta
          </button>
          <button
            className={`btn btn-sm ${tab === 'dice' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('dice')}
          >
            Dados
          </button>
          <button
            className={`btn btn-sm ${tab === 'coin' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('coin')}
          >
            Moeda
          </button>
        </div>

        {tab === 'coin' && (
          <div className="fun-panel">
            <div className="fun-result-box">
              {lastEvent?.kind === 'coin' ? (
                <>
                  <span className="fun-big">{lastEvent.result}</span>
                  <span className="muted">Jogado por {lastEvent.name}</span>
                </>
              ) : (
                <span className="muted">Jogue a moeda para todo mundo ver o resultado.</span>
              )}
            </div>
            <button className="btn btn-primary" onClick={onFlipCoin}>
              Jogar Cara ou Coroa
            </button>
          </div>
        )}

        {tab === 'dice' && (
          <div className="fun-panel">
            <div className="dice-row">
              {DICE_SIDES.map((d) => (
                <button
                  key={d}
                  className={`btn btn-sm ${sides === d ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setSides(d)}
                >
                  D{d}
                </button>
              ))}
            </div>
            <div className="fun-result-box">
              {lastEvent?.kind === 'dice' ? (
                <>
                  <span className="fun-big">
                    {lastEvent.result}
                    <small style={{ fontSize: '0.9rem', opacity: 0.7 }}> / D{lastEvent.sides}</small>
                  </span>
                  <span className="muted">Rolado por {lastEvent.name}</span>
                </>
              ) : (
                <span className="muted">Escolha o dado e role para a sala inteira.</span>
              )}
            </div>
            <button className="btn btn-primary" onClick={() => onRollDice(sides)}>
              Rolar D{sides}
            </button>
          </div>
        )}

        {tab === 'wheel' && (
          <div className="fun-panel">
            <div className="wheel-wrap">
              <div className="wheel-pointer" />
              <div
                className="wheel-disc"
                style={{
                  background: wheelGradient,
                  transform: `rotate(${wheelRotation}deg)`,
                }}
              />
            </div>

            {lastEvent?.kind === 'wheel' && (
              <div className="fun-wheel-winner">
                Resultado: <strong>{lastEvent.winner}</strong>{' '}
                <span className="muted">(por {lastEvent.name})</span>
              </div>
            )}

            <textarea
              className="input"
              rows={3}
              placeholder="Uma opção por linha ou separadas por vírgula..."
              value={wheelInput}
              onChange={(e) => setWheelInput(e.target.value)}
            />

            <button
              className="btn btn-primary"
              disabled={parsedOptions.length < 2}
              onClick={() => onSpinWheel(parsedOptions)}
            >
              {parsedOptions.length < 2
                ? 'Adicione pelo menos 2 opções'
                : `Girar roleta (${parsedOptions.length} opções)`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
