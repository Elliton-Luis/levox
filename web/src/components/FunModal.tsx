import { useEffect, useState } from 'react';
import { WHEEL_COLORS, type FunEvent, type PollItem } from '../types';

interface FunModalProps {
  myPeerId: string;
  isOwner: boolean;
  polls: PollItem[];
  lastEvent: FunEvent | null;
  revealed: boolean;
  onCreatePoll: (question: string, options: string[]) => void;
  onVotePoll: (pollId: string, optionIndex: number) => void;
  onClosePoll: (pollId: string) => void;
  onFlipCoin: () => void;
  onRollDice: (sides: number, count: number, modifier: number) => void;
  onSpinWheel: (options: string[]) => void;
  onClose: () => void;
}

const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100];

function describeSlicePath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): string {
  const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startDeg));
  const y1 = cy + r * Math.sin(rad(startDeg));
  const x2 = cx + r * Math.cos(rad(endDeg));
  const y2 = cy + r * Math.sin(rad(endDeg));
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
}

export function FunModal({
  myPeerId,
  isOwner,
  polls,
  lastEvent,
  revealed,
  onCreatePoll,
  onVotePoll,
  onClosePoll,
  onFlipCoin,
  onRollDice,
  onSpinWheel,
  onClose,
}: FunModalProps) {
  const [tab, setTab] = useState<'polls' | 'wheel' | 'dice' | 'coin'>('polls');
  const [sides, setSides] = useState(20);
  const [diceCount, setDiceCount] = useState(1);
  const [diceModifierInput, setDiceModifierInput] = useState('0');
  const diceModifier = (() => {
    const parsed = parseInt(diceModifierInput, 10);
    return Number.isFinite(parsed) ? Math.min(99, Math.max(-99, parsed)) : 0;
  })();
  const [wheelInput, setWheelInput] = useState('Pizza\nHambúrguer\nSushi\nTacos');
  const [wheelRotation, setWheelRotation] = useState(0);
  const [dicePreviews, setDicePreviews] = useState<number[]>([1]);

  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsInput, setPollOptionsInput] = useState('Sim\nNão');

  const parsedWheelOptions = wheelInput
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);

  const parsedPollOptions = pollOptionsInput
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 10);

  // Spin wheel on every new wheel event
  useEffect(() => {
    if (lastEvent?.kind === 'wheel' && lastEvent.options.length >= 2) {
      const n = lastEvent.options.length;
      const sliceAngle = 360 / n;
      const targetCenter = lastEvent.winnerIndex * sliceAngle + sliceAngle / 2;
      setWheelRotation((prev) => {
        const base = Math.ceil(prev / 360) * 360 + 1440;
        return base + (360 - targetCenter);
      });
    }
  }, [lastEvent]);

  // Suspenseful rapid number shuffle while dice is rolling (raw die values, no modifier)
  useEffect(() => {
    if (lastEvent?.kind === 'dice' && !revealed) {
      const count = Math.max(1, lastEvent.count);
      const maxSides = Math.max(2, lastEvent.sides);
      const rollFaces = () =>
        Array.from({ length: count }, () => Math.floor(Math.random() * maxSides) + 1);
      setDicePreviews(rollFaces());
      const id = window.setInterval(() => {
        setDicePreviews(rollFaces());
      }, 80);
      return () => window.clearInterval(id);
    }
  }, [lastEvent, revealed]);

  const displayWheelOptions =
    lastEvent?.kind === 'wheel' ? lastEvent.options : parsedWheelOptions;

  const isSpinning = lastEvent?.kind === 'wheel' && !revealed;
  const isRollingDice = lastEvent?.kind === 'dice' && !revealed;
  const isFlippingCoin = lastEvent?.kind === 'coin' && !revealed;

  const winnerColor =
    lastEvent?.kind === 'wheel'
      ? WHEEL_COLORS[lastEvent.winnerIndex % WHEEL_COLORS.length]
      : undefined;

  return (
    <div className="mobile-menu-backdrop" onClick={onClose}>
      <div className="mobile-menu-sheet fun-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mobile-menu-header">
          <strong>Enquetes & Sorteios</strong>
          <button className="btn btn-secondary btn-sm" onClick={onClose} title="Fechar">
            <i className="bi bi-x-lg" />
          </button>
        </div>

        <div className="fun-tabs-4">
          <button
            className={`btn btn-sm ${tab === 'polls' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('polls')}
          >
            <i className={`bi ${tab === 'polls' ? 'bi-bar-chart-fill' : 'bi-bar-chart'}`} /> Enquetes ({polls.length}/3)
          </button>
          <button
            className={`btn btn-sm ${tab === 'wheel' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('wheel')}
          >
            <i className={`bi ${tab === 'wheel' ? 'bi-vinyl-fill' : 'bi-vinyl'}`} /> Roleta
          </button>
          <button
            className={`btn btn-sm ${tab === 'dice' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('dice')}
          >
            <i className={`bi ${tab === 'dice' ? 'bi-dice-5-fill' : 'bi-dice-5'}`} /> Dados
          </button>
          <button
            className={`btn btn-sm ${tab === 'coin' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('coin')}
          >
            <i className="bi bi-coin" /> Moeda
          </button>
        </div>

        {tab === 'polls' && (
          <div className="fun-panel">
            {polls.length > 0 && (
              <div className="polls-list">
                {polls.map((poll) => {
                  const totalVotes = Object.keys(poll.votes).length;
                  const myVote = poll.votes[myPeerId];
                  const canClose = isOwner || poll.creatorPeerId === myPeerId;

                  return (
                    <div className="poll-card" key={poll.id}>
                      <div className="poll-header">
                        <div>
                          <strong>{poll.question}</strong>
                          <div className="muted" style={{ fontSize: '0.74rem' }}>
                            por {poll.creatorName} · {totalVotes} voto{totalVotes === 1 ? '' : 's'}
                          </div>
                        </div>
                        {canClose && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => onClosePoll(poll.id)}
                          >
                            Encerrar
                          </button>
                        )}
                      </div>

                      <div className="poll-options">
                        {poll.options.map((opt, idx) => {
                          const count = Object.values(poll.votes).filter((v) => v === idx).length;
                          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                          const selected = myVote === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              className={`poll-option ${selected ? 'selected' : ''}`}
                              onClick={() => onVotePoll(poll.id, idx)}
                            >
                              <div
                                className="poll-bar"
                                style={{ width: `${pct}%` }}
                                aria-hidden="true"
                              />
                              <span className="poll-opt-text">{opt}</span>
                              <span className="poll-opt-count">
                                {count} ({pct}%)
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {polls.length >= 3 ? (
              <p className="muted" style={{ textAlign: 'center' }}>
                Limite de 3 enquetes ativas atingido. Encerre uma para criar outra.
              </p>
            ) : (
              <form
                className="poll-create-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!pollQuestion.trim() || parsedPollOptions.length < 2) return;
                  onCreatePoll(pollQuestion.trim(), parsedPollOptions);
                  setPollQuestion('');
                  setPollOptionsInput('Sim\nNão');
                }}
              >
                <input
                  className="input"
                  placeholder="Pergunta da enquete..."
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  maxLength={120}
                />
                <textarea
                  className="input"
                  rows={3}
                  placeholder="Opções (uma por linha, até 10)..."
                  value={pollOptionsInput}
                  onChange={(e) => setPollOptionsInput(e.target.value)}
                />
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={!pollQuestion.trim() || parsedPollOptions.length < 2}
                >
                  <i className="bi bi-plus-circle-fill" /> Criar enquete ({parsedPollOptions.length}/10 opções)
                </button>
              </form>
            )}
          </div>
        )}

        {tab === 'coin' && (
          <div className="fun-panel">
            <div className="fun-result-box">
              <div className={`coin-disc ${isFlippingCoin ? 'flipping' : ''}`}>
                {isFlippingCoin
                  ? '...'
                  : lastEvent?.kind === 'coin'
                    ? lastEvent.result
                    : '?'}
              </div>
              {lastEvent?.kind === 'coin' ? (
                <span className="muted">
                  {isFlippingCoin
                    ? `${lastEvent.name} jogou a moeda...`
                    : `Jogado por ${lastEvent.name}`}
                </span>
              ) : (
                <span className="muted">Jogue a moeda para todo mundo ver o resultado.</span>
              )}
            </div>
            <button className="btn btn-primary" disabled={isFlippingCoin} onClick={onFlipCoin}>
              <i className="bi bi-coin" /> {isFlippingCoin ? 'Girando moeda...' : 'Jogar Cara ou Coroa'}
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

            <div className="dice-rpg-row">
              <label className="dice-rpg-field">
                <span className="muted">Multiplicador (qtd)</span>
                <input
                  type="number"
                  className="input"
                  min={1}
                  max={20}
                  value={diceCount}
                  onChange={(e) =>
                    setDiceCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))
                  }
                />
              </label>
              <label className="dice-rpg-field">
                <span className="muted">Somador (+ / -)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="input"
                  value={diceModifierInput}
                  onFocus={(e) => {
                    if (diceModifierInput === '0') setDiceModifierInput('');
                    else e.target.select();
                  }}
                  onBlur={() => {
                    if (diceModifierInput === '' || diceModifierInput === '-') {
                      setDiceModifierInput('0');
                    } else {
                      setDiceModifierInput(String(diceModifier));
                    }
                  }}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9-]/g, '').replace(/(?!^)-/g, '');
                    const cleaned = raw.replace(/^(-?)0+(?=\d)/, '$1');
                    if (cleaned === '' || cleaned === '-') {
                      setDiceModifierInput(cleaned);
                      return;
                    }
                    const parsed = parseInt(cleaned, 10);
                    if (Number.isFinite(parsed)) {
                      setDiceModifierInput(String(Math.min(99, Math.max(-99, parsed))));
                    }
                  }}
                />
              </label>
            </div>

            <div className="fun-result-box">
              {lastEvent?.kind === 'dice' ? (
                <>
                  <div className="dice-cubes-grid">
                    {(isRollingDice
                      ? Array.from({ length: lastEvent.count }, (_, i) => dicePreviews[i] ?? 1)
                      : lastEvent.rolls
                    ).map((val, idx) => (
                      <div
                        key={`${lastEvent.id}-${idx}`}
                        className={`dice-cube ${lastEvent.count > 4 ? 'compact' : ''} ${
                          isRollingDice ? 'rolling' : 'landed'
                        }`}
                        style={{ animationDelay: isRollingDice ? `${idx * 45}ms` : undefined }}
                      >
                        <span className="dice-cube-val">{val}</span>
                        <span className="dice-cube-sides">D{lastEvent.sides}</span>
                      </div>
                    ))}
                  </div>
                  {isRollingDice ? (
                    <span className="muted">
                      {lastEvent.name} está rolando {lastEvent.count}D{lastEvent.sides}
                      {lastEvent.modifier > 0
                        ? ` + ${lastEvent.modifier}`
                        : lastEvent.modifier < 0
                          ? ` - ${Math.abs(lastEvent.modifier)}`
                          : ''}
                      ...
                    </span>
                  ) : (
                    <>
                      <div className="dice-total-equation">
                        <span>[{lastEvent.rolls.join(', ')}]</span>
                        {lastEvent.modifier !== 0 && (
                          <span>
                            {lastEvent.modifier > 0
                              ? ` + ${lastEvent.modifier}`
                              : ` - ${Math.abs(lastEvent.modifier)}`}
                          </span>
                        )}
                        <span> = </span>
                        <strong className="dice-total-final">{lastEvent.result}</strong>
                      </div>
                      <span className="muted" style={{ fontSize: '0.78rem' }}>
                        Rolado por {lastEvent.name}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span className="muted">Escolha o dado, multiplicador e somador de RPG.</span>
              )}
            </div>
            <button
              className="btn btn-primary"
              disabled={isRollingDice}
              onClick={() => onRollDice(sides, diceCount, diceModifier)}
            >
              <i className="bi bi-dice-5-fill" />{' '}
              {isRollingDice
                ? 'Rolando...'
                : `Rolar ${diceCount}D${sides}${
                    diceModifier > 0
                      ? ` + ${diceModifier}`
                      : diceModifier < 0
                        ? ` - ${Math.abs(diceModifier)}`
                        : ''
                  }`}
            </button>
          </div>
        )}

        {tab === 'wheel' && (
          <div className="fun-panel">
            <div className="wheel-wrap">
              <div className="wheel-pointer" />
              <div
                className="wheel-disc"
                style={{ transform: `rotate(${wheelRotation}deg)` }}
              >
                <svg viewBox="0 0 260 260" width="100%" height="100%">
                  {displayWheelOptions.length >= 2 ? (
                    displayWheelOptions.map((opt, idx) => {
                      const n = displayWheelOptions.length;
                      const sliceDeg = 360 / n;
                      const startDeg = idx * sliceDeg;
                      const endDeg = startDeg + sliceDeg;
                      const midDeg = startDeg + sliceDeg / 2;
                      const sliceColor = WHEEL_COLORS[idx % WHEEL_COLORS.length];
                      const label = opt.length > 13 ? `${opt.slice(0, 12)}…` : opt;
                      const textAngle = midDeg - 90;
                      return (
                        <g key={`${idx}-${opt}`}>
                          <path
                            d={describeSlicePath(130, 130, 128, startDeg, endDeg)}
                            fill={sliceColor}
                            stroke="rgba(255,255,255,0.22)"
                            strokeWidth="1.2"
                          />
                          <text
                            x="130"
                            y="130"
                            fill="#ffffff"
                            fontSize={n > 8 ? '9.5' : '11.5'}
                            fontWeight="600"
                            textAnchor="end"
                            dominantBaseline="middle"
                            transform={`rotate(${textAngle} 130 130) translate(116 0)`}
                          >
                            {label}
                          </text>
                        </g>
                      );
                    })
                  ) : (
                    <circle cx="130" cy="130" r="126" fill="var(--surface-2)" />
                  )}
                  <circle cx="130" cy="130" r="14" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" />
                </svg>
              </div>
            </div>

            {lastEvent?.kind === 'wheel' && (
              <div className="fun-wheel-winner">
                {isSpinning ? (
                  <span className="muted">Girando a roleta...</span>
                ) : (
                  <>
                    Resultado:{' '}
                    <span
                      className="wheel-winner-pill"
                      style={{ backgroundColor: winnerColor }}
                    >
                      {lastEvent.winner}
                    </span>{' '}
                    <span className="muted">(por {lastEvent.name})</span>
                  </>
                )}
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
              disabled={parsedWheelOptions.length < 2 || isSpinning}
              onClick={() => onSpinWheel(parsedWheelOptions)}
            >
              <i className={`bi ${isSpinning ? 'bi-vinyl-fill' : 'bi-vinyl'}`} />{' '}
              {isSpinning
                ? 'Girando...'
                : parsedWheelOptions.length < 2
                  ? 'Adicione pelo menos 2 opções'
                  : `Girar roleta (${parsedWheelOptions.length} opções)`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
