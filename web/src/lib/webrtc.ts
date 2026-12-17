import type { StreamQuality } from '../types';

export interface QualitySpec {
  width: number;
  height: number;
  frameRate: number;
  maxBitrateBps: number;
}

export function getStreamQualitySpec(quality: StreamQuality): QualitySpec {
  const height = Math.min(1080, Math.max(24, Math.round(quality.height)));
  const frameRate = Math.min(30, Math.max(1, Math.round(quality.fps)));
  const width = Math.max(42, Math.round((height * 16) / 9));

  // Scale bitrate proportionally from ultra-potato (~12 kbps at 24p/1fps) up to ~2.5 Mbps at 1080p/30fps
  const pixelsFactor = (width * height) / (1920 * 1080);
  const fpsFactor = frameRate / 30;
  const maxBitrateBps = Math.round(
    Math.max(12_000, Math.min(2_600_000, 2_500_000 * pixelsFactor * (0.25 + 0.75 * fpsFactor)))
  );

  return { width, height, frameRate, maxBitrateBps };
}

/**
 * Screen share always enforces a readable minimum (at least 720p / 15fps)
 * even when the camera is set to potato mode (e.g. 24p / 1fps).
 */
export function getScreenQualitySpec(quality: StreamQuality): QualitySpec {
  const height = Math.min(1080, Math.max(720, Math.round(quality.height)));
  const frameRate = Math.min(30, Math.max(15, Math.round(quality.fps)));
  const width = Math.round((height * 16) / 9);
  const maxBitrateBps = height >= 1080 ? 2_500_000 : 1_200_000;

  return { width, height, frameRate, maxBitrateBps };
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
  priority: RTCPriorityType = 'medium',
  options?: {
    maxFramerate?: number;
    targetHeight?: number;
    degradationPreference?: RTCDegradationPreference;
  }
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
      params.degradationPreference = options?.degradationPreference ?? 'maintain-framerate';
      if (options?.maxFramerate) {
        params.encodings[0].maxFramerate = options.maxFramerate;
      }
      if (options?.targetHeight) {
        const settings = sender.track.getSettings();
        const actualHeight = settings.height || 480;
        const scale =
          actualHeight > options.targetHeight
            ? Math.min(16, actualHeight / options.targetHeight)
            : 1;
        params.encodings[0].scaleResolutionDownBy = scale;
      }
    }
    await sender.setParameters(params);
  } catch {
    // Some browsers restrict setParameters before track is active
  }
}
