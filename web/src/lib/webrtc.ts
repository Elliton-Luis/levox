import type { ScreenQualityPreset, VideoQualityPreset } from '../types';

export interface QualitySpec {
  width: number;
  height: number;
  frameRate: number;
  maxBitrateBps: number;
}

export function getVideoQualitySpec(
  preset: VideoQualityPreset,
  participantCount: number
): QualitySpec {
  if (preset === 'eco') {
    return { width: 320, height: 180, frameRate: 15, maxBitrateBps: 150_000 };
  }
  if (preset === 'balanced') {
    return { width: 640, height: 360, frameRate: 24, maxBitrateBps: 450_000 };
  }
  if (preset === 'hd') {
    return { width: 1280, height: 720, frameRate: 30, maxBitrateBps: 1_100_000 };
  }

  // 'auto' adapts to group size to keep CPU/RAM and upload light
  if (participantCount <= 3) {
    return { width: 640, height: 360, frameRate: 24, maxBitrateBps: 500_000 };
  }
  if (participantCount <= 5) {
    return { width: 480, height: 270, frameRate: 20, maxBitrateBps: 300_000 };
  }
  return { width: 320, height: 180, frameRate: 15, maxBitrateBps: 180_000 };
}

export function getScreenQualitySpec(preset: ScreenQualityPreset): QualitySpec {
  if (preset === 'motion') {
    return { width: 1280, height: 720, frameRate: 30, maxBitrateBps: 1_500_000 };
  }
  return { width: 1920, height: 1080, frameRate: 12, maxBitrateBps: 900_000 };
}

/**
 * Prioritizes Opus with FEC (packet loss resilience) and DTX (silence bandwidth saving).
 */
export function optimizeSdpForVoice(sdp: string): string {
  const lines = sdp.split('\r\n');
  const opusLine = lines.find((l) => l.includes('opus/48000'));
  if (!opusLine) return sdp;

  const match = opusLine.match(/^a=rtpmap:(\d+)\s+opus\/48000/);
  if (!match) return sdp;
  const pt = match[1];

  return lines
    .map((line) => {
      if (line.startsWith(`a=fmtp:${pt} `)) {
        const params = new Set(line.slice(`a=fmtp:${pt} `.length).split(';').filter(Boolean));
        params.add('useinbandfec=1');
        params.add('usedtx=1');
        params.add('maxaveragebitrate=40000');
        return `a=fmtp:${pt} ${Array.from(params).join(';')}`;
      }
      return line;
    })
    .join('\r\n');
}

export async function applySenderLimits(
  sender: RTCRtpSender | null,
  maxBitrateBps: number,
  priority: RTCPriorityType = 'medium'
): Promise<void> {
  if (!sender) return;
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxBitrate = maxBitrateBps;
    params.encodings[0].networkPriority = priority;
    if (sender.track?.kind === 'video') {
      params.degradationPreference = 'maintain-framerate';
    }
    await sender.setParameters(params);
  } catch {
    // Some browsers restrict setParameters before track is active
  }
}
