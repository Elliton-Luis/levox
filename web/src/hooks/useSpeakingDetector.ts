import { useEffect, useState } from 'react';

let detectorCtx: AudioContext | null = null;

function getDetectorContext(): AudioContext | null {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!detectorCtx || detectorCtx.state === 'closed') {
    detectorCtx = new AudioCtx();
  }
  if (detectorCtx.state === 'suspended') {
    void detectorCtx.resume();
  }
  return detectorCtx;
}

/**
 * Lightweight voice activity detector using AnalyserNode polling at 150ms.
 * Only runs when `enabled` is true and a live MediaStream is present.
 */
export function useSpeakingDetector(stream: MediaStream | null, enabled: boolean): boolean {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!enabled || !stream || stream.getAudioTracks().length === 0) {
      setSpeaking(false);
      return;
    }

    const ctx = getDetectorContext();
    if (!ctx) return;

    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    try {
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
    } catch {
      return;
    }

    const data = new Uint8Array(analyser.frequencyBinCount);
    let silentCount = 0;

    const timer = window.setInterval(() => {
      if (!analyser) return;
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length;

      if (avg > 14) {
        silentCount = 0;
        setSpeaking(true);
      } else {
        silentCount++;
        if (silentCount >= 3) {
          setSpeaking(false);
        }
      }
    }, 150);

    return () => {
      window.clearInterval(timer);
      try {
        source?.disconnect();
        analyser?.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      setSpeaking(false);
    };
  }, [stream, enabled]);

  return speaking;
}
