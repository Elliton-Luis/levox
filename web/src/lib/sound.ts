let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume();
  }
  return sharedCtx;
}

function playTones(
  tones: Array<{ freq: number; delay: number; duration?: number; gain?: number; type?: OscillatorType }>
): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      const start = now + t.delay;
      const duration = t.duration ?? 0.18;
      const peak = t.gain ?? 0.11;

      osc.type = t.type ?? 'sine';
      osc.frequency.setValueAtTime(t.freq, start);

      gainNode.gain.setValueAtTime(0.0001, start);
      gainNode.gain.exponentialRampToValueAtTime(peak, start + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + duration + 0.02);
    }
  } catch {
    // Ignore audio context errors if blocked by browser policy
  }
}

export function playKnockSound(): void {
  playTones([
    { freq: 523.25, delay: 0, duration: 0.2, gain: 0.13 },
    { freq: 659.25, delay: 0.11, duration: 0.24, gain: 0.13 },
  ]);
}

export function playJoinRoomSound(): void {
  playTones([
    { freq: 440, delay: 0, duration: 0.16, gain: 0.1 },
    { freq: 554.37, delay: 0.08, duration: 0.16, gain: 0.1 },
    { freq: 659.25, delay: 0.16, duration: 0.26, gain: 0.11 },
  ]);
}

export function playLeaveRoomSound(): void {
  playTones([
    { freq: 659.25, delay: 0, duration: 0.15, gain: 0.1 },
    { freq: 554.37, delay: 0.08, duration: 0.15, gain: 0.1 },
    { freq: 440, delay: 0.16, duration: 0.28, gain: 0.1 },
  ]);
}

export function playPeerJoinedSound(): void {
  playTones([
    { freq: 493.88, delay: 0, duration: 0.14, gain: 0.09 },
    { freq: 659.25, delay: 0.09, duration: 0.2, gain: 0.09 },
  ]);
}

export function playPeerLeftSound(): void {
  playTones([
    { freq: 587.33, delay: 0, duration: 0.14, gain: 0.08 },
    { freq: 440, delay: 0.09, duration: 0.2, gain: 0.08 },
  ]);
}

export function playMicSound(enabled: boolean): void {
  playTones(
    enabled
      ? [
          { freq: 480, delay: 0, duration: 0.09, gain: 0.09 },
          { freq: 640, delay: 0.05, duration: 0.12, gain: 0.09 },
        ]
      : [
          { freq: 560, delay: 0, duration: 0.09, gain: 0.09 },
          { freq: 390, delay: 0.05, duration: 0.12, gain: 0.09 },
        ]
  );
}

export function playCameraSound(enabled: boolean): void {
  playTones(
    enabled
      ? [
          { freq: 440, delay: 0, duration: 0.1, gain: 0.09 },
          { freq: 660, delay: 0.06, duration: 0.14, gain: 0.1 },
        ]
      : [
          { freq: 660, delay: 0, duration: 0.1, gain: 0.09 },
          { freq: 440, delay: 0.06, duration: 0.14, gain: 0.09 },
        ]
  );
}

export function playScreenShareSound(enabled: boolean): void {
  playTones(
    enabled
      ? [
          { freq: 587.33, delay: 0, duration: 0.1, gain: 0.09 },
          { freq: 880, delay: 0.07, duration: 0.18, gain: 0.1 },
        ]
      : [
          { freq: 880, delay: 0, duration: 0.1, gain: 0.09 },
          { freq: 587.33, delay: 0.07, duration: 0.16, gain: 0.09 },
        ]
  );
}

export function playChatSound(): void {
  playTones([{ freq: 880, delay: 0, duration: 0.12, gain: 0.055 }]);
}

export function playDeniedSound(): void {
  playTones([
    { freq: 329.63, delay: 0, duration: 0.16, gain: 0.1 },
    { freq: 246.94, delay: 0.12, duration: 0.24, gain: 0.1 },
  ]);
}

export function playCoinSound(): void {
  playTones([
    { freq: 1174.66, delay: 0, duration: 0.08, gain: 0.08, type: 'triangle' },
    { freq: 1567.98, delay: 0.07, duration: 0.18, gain: 0.09, type: 'triangle' },
  ]);
}

export function playDiceSound(): void {
  playTones([
    { freq: 220, delay: 0, duration: 0.05, gain: 0.09, type: 'triangle' },
    { freq: 290, delay: 0.07, duration: 0.05, gain: 0.09, type: 'triangle' },
    { freq: 380, delay: 0.14, duration: 0.09, gain: 0.1, type: 'triangle' },
  ]);
}

export function playWheelSound(): void {
  playTones([
    { freq: 523.25, delay: 0, duration: 0.1, gain: 0.09 },
    { freq: 659.25, delay: 0.09, duration: 0.1, gain: 0.09 },
    { freq: 783.99, delay: 0.18, duration: 0.22, gain: 0.11 },
  ]);
}

export function playReactionSound(): void {
  playTones([{ freq: 740, delay: 0, duration: 0.07, gain: 0.045 }]);
}

export function playTimerDoneSound(): void {
  playTones([
    { freq: 587.33, delay: 0, duration: 0.18, gain: 0.12 },
    { freq: 783.99, delay: 0.16, duration: 0.18, gain: 0.12 },
    { freq: 587.33, delay: 0.34, duration: 0.28, gain: 0.12 },
  ]);
}
