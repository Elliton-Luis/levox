export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_STUN: IceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const OPEN_RELAY_FALLBACK: IceServerConfig[] = [
  { urls: 'stun:openrelay.metered.ca:80' },
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

let cachedMetered: { servers: IceServerConfig[]; expiresAt: number } | null = null;

export async function getIceServers(): Promise<IceServerConfig[]> {
  const meteredDomain = process.env.METERED_DOMAIN?.trim();
  const meteredKey = process.env.METERED_API_KEY?.trim();

  if (meteredDomain && meteredKey) {
    if (cachedMetered && Date.now() < cachedMetered.expiresAt) {
      return [...DEFAULT_STUN, ...cachedMetered.servers];
    }
    try {
      const res = await fetch(
        `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`
      );
      if (res.ok) {
        const servers = (await res.json()) as IceServerConfig[];
        if (Array.isArray(servers) && servers.length > 0) {
          cachedMetered = { servers, expiresAt: Date.now() + 5 * 60 * 1000 };
          return [...DEFAULT_STUN, ...servers];
        }
      }
    } catch (err) {
      console.warn('Metered TURN fetch failed, falling back:', err);
    }
  }

  const turnUrl = process.env.TURN_URL?.trim();
  if (turnUrl) {
    return [
      ...DEFAULT_STUN,
      {
        urls: turnUrl,
        username: process.env.TURN_USERNAME?.trim() || undefined,
        credential: process.env.TURN_CREDENTIAL?.trim() || undefined,
      },
    ];
  }

  if (process.env.ENABLE_OPEN_RELAY !== 'false') {
    return [...DEFAULT_STUN, ...OPEN_RELAY_FALLBACK];
  }

  return DEFAULT_STUN;
}
