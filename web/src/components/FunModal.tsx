import { useEffect, useState } from 'react';
import type { FunEvent, PollItem } from '../types';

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
  onRollDice: (sides: number) => void;
  onSpinWheel: (options: string[]) => void;
  onClose: () => void;
}

const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100];
const WHEEL_COLORS = ['#8fa8c8', '#8ab89d', '#d98a8a', '#d8be89', '#a59ac8', '#89b8b4'];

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
  const [sides, setSides] = useState(6);
  const [wheelInput, setWheelInput] = useState('Pizza\nHambúrguer\nSushi\nTacos');
  const [wheelRotation, setWheelRotation] = useState(0);
  const [dicePreview, setDicePreview] = useState<number>(1);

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

  // Suspenseful rapid number shuffle while dice is rolling
  useEffect(() => {
    if (lastEvent?.kind === 'dice' && !revealed) {
      const max = lastEvent.sides;
      const id = window.setInterval(() => {
        setDicePreview(Math.floor(Math.random() * max) + 1);
      }, 75);
      return () => window.clearInterval(id);
    }
  }, [lastEvent, revealed]);

  const wheelGradient =
    parsedWheelOptions.length >= 2
      ? `conic-gradient(${parsedWheelOptions
          .map((_, idx) => {
            const start = (idx * 100) / parsedWheelOptions.length;
            const end = ((idx + 1) * 100) / parsedWheelOptions.length;
            const color = WHEEL_COLORS[idx % WHEEL_COLORS.length];
            return `${color} ${start}% ${end}%`;
          })
          .join(', ')})`
      : 'var(--surface-2)';

  const isSpinning = lastEvent?.kind === 'wheel' && !revealed;
  const isRollingDice = lastEvent?.kind === 'dice' && !revealed;
  const isFlippingCoin = lastEvent?.kind === 'coin' && !revealed;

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
            <div className="fun-result-box">
              {lastEvent?.kind === 'dice' ? (
                <>
                  <div className={`dice-cube ${isRollingDice ? 'rolling' : ''}`}>
                    {isRollingDice ? dicePreview : lastEvent.result}
                  </div>
                  <span className="muted">
                    {isRollingDice
                      ? `${lastEvent.name} está rolando um D${lastEvent.sides}...`
                      : `D${lastEvent.sides} rolado por ${lastEvent.name}`}
                  </span>
                </>
              ) : (
                <span className="muted">Escolha o dado e role para a sala inteira.</span>
              )}
            </div>
            <button
              className="btn btn-primary"
              disabled={isRollingDice}
              onClick={() => onRollDice(sides)}
            >
              <i className="bi bi-dice-5-fill" /> {isRollingDice ? 'Rolando...' : `Rolar D${sides}`}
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
                {isSpinning ? (
                  <span className="muted">Girando a roleta...</span>
                ) : (
                  <>
                    Resultado: <strong>{lastEvent.winner}</strong>{' '}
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
