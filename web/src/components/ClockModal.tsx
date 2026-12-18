import { useState } from 'react';
import type { SharedClock } from '../types';

export function formatClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeClockDisplayMs(clock: SharedClock, nowMs: number): number {
  const elapsed =
    clock.accumulatedMs + (clock.running && clock.startedAt ? Math.max(0, nowMs - clock.startedAt) : 0);
  if (clock.mode === 'timer') {
    return Math.max(0, clock.durationMs - elapsed);
  }
  return elapsed;
}

interface ClockModalProps {
  clock: SharedClock;
  displayMs: number;
  pinCorner: boolean;
  onTogglePinCorner: (next: boolean) => void;
  onControl: (
    action: 'start' | 'pause' | 'reset' | 'set-mode' | 'set-timer',
    extra?: { mode?: 'stopwatch' | 'timer'; durationMs?: number }
  ) => void;
  onClose: () => void;
}

export function ClockModal({
  clock,
  displayMs,
  pinCorner,
  onTogglePinCorner,
  onControl,
  onClose,
}: ClockModalProps) {
  const [customMinutes, setCustomMinutes] = useState('5');

  return (
    <div className="mobile-menu-backdrop" onClick={onClose}>
      <div className="mobile-menu-sheet fun-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mobile-menu-header">
          <strong>Cronômetro & Timer</strong>
          <button className="btn btn-secondary btn-sm" onClick={onClose} title="Fechar">
            <i className="bi bi-x-lg" />
          </button>
        </div>

        <div className="fun-tabs" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <button
            className={`btn btn-sm ${clock.mode === 'stopwatch' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => onControl('set-mode', { mode: 'stopwatch' })}
          >
            <i className={`bi ${clock.mode === 'stopwatch' ? 'bi-stopwatch-fill' : 'bi-stopwatch'}`} /> Cronômetro
          </button>
          <button
            className={`btn btn-sm ${clock.mode === 'timer' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => onControl('set-mode', { mode: 'timer' })}
          >
            <i className={`bi ${clock.mode === 'timer' ? 'bi-hourglass-split' : 'bi-hourglass'}`} /> Timer
          </button>
        </div>

        <div className="fun-result-box">
          <span className="fun-big" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {formatClockMs(displayMs)}
          </span>
          <span className="muted">
            {clock.mode === 'stopwatch' ? 'Cronômetro compartilhado' : 'Contagem regressiva'}
          </span>
        </div>

        {clock.mode === 'timer' && (
          <div className="dice-row">
            {[1, 5, 10, 15, 25].map((m) => (
              <button
                key={m}
                className="btn btn-secondary btn-sm"
                onClick={() => onControl('set-timer', { durationMs: m * 60 * 1000 })}
              >
                {m}m
              </button>
            ))}
            <form
              style={{ display: 'flex', gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                const mins = Math.max(0.25, Math.min(180, Number(customMinutes) || 5));
                onControl('set-timer', { durationMs: Math.round(mins * 60 * 1000) });
              }}
            >
              <input
                className="input"
                style={{ width: 64, padding: '5px 8px', fontSize: '0.82rem' }}
                type="number"
                min="1"
                max="180"
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
              />
              <button className="btn btn-secondary btn-sm" type="submit">
                Definir
              </button>
            </form>
          </div>
        )}

        <div className="toggle-row">
          {clock.running ? (
            <button className="btn btn-secondary" onClick={() => onControl('pause')}>
              <i className="bi bi-pause-fill" /> Pausar
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => onControl('start')}>
              <i className="bi bi-play-fill" /> Iniciar
            </button>
          )}
          <button className="btn btn-secondary" onClick={() => onControl('reset')}>
            <i className="bi bi-arrow-counterclockwise" /> Zerar
          </button>
        </div>

        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={pinCorner}
            onChange={(e) => onTogglePinCorner(e.target.checked)}
          />
          <span>Manter no canto da tela enquanto estiver rodando</span>
        </label>
      </div>
    </div>
  );
}
