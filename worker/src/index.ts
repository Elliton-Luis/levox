import { RoomDurableObject } from './RoomDurableObject';

export { RoomDurableObject };

interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
  TURNIX_API_TOKEN?: string;
  METERED_DOMAIN?: string;
  METERED_API_KEY?: string;
  TURN_URL?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
  ENABLE_OPEN_RELAY?: string;
}

interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_STUN: IceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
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

function randomBase64Url(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getIceServers(env: Env, clientIp?: string | null): Promise<IceServerConfig[]> {
  const turnixToken = env.TURNIX_API_TOKEN?.trim();
  if (turnixToken) {
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${turnixToken}`,
        'Content-Type': 'application/json',
      };
      if (clientIp) {
        headers['X-TURN-CLIENT-IP'] = clientIp;
      }
      const res = await fetch('https://turnix.io/api/v1/credentials/ice', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ttl: 7200 }),
      });
      if (res.ok) {
        const data = (await res.json()) as { iceServers?: IceServerConfig[] };
        if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          return [...DEFAULT_STUN, ...data.iceServers];
        }
      }
    } catch {
      // Fallback below
    }
  }

  const meteredDomain = env.METERED_DOMAIN?.trim();
  const meteredKey = env.METERED_API_KEY?.trim();

  if (meteredDomain && meteredKey) {
    try {
      const res = await fetch(
        `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`
      );
      if (res.ok) {
        const servers = (await res.json()) as IceServerConfig[];
        if (Array.isArray(servers) && servers.length > 0) {
          return [...DEFAULT_STUN, ...servers];
        }
      }
    } catch {
      // Fallback below
    }
  }

  if (env.TURN_URL?.trim()) {
    return [
      ...DEFAULT_STUN,
      {
        urls: env.TURN_URL.trim(),
        username: env.TURN_USERNAME?.trim() || undefined,
        credential: env.TURN_CREDENTIAL?.trim() || undefined,
      },
    ];
  }

  return DEFAULT_STUN;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'OPTIONS' && pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method === 'GET' && pathname === '/api/health') {
      return withCors(Response.json({ ok: true, runtime: 'cloudflare-worker' }));
    }

    if (request.method === 'GET' && pathname === '/api/ice-servers') {
      const clientIp = request.headers.get('CF-Connecting-IP');
      const iceServers = await getIceServers(env, clientIp);
      return withCors(
        Response.json({ iceServers }, { headers: { 'Cache-Control': 'no-store' } })
      );
    }

    if (request.method === 'POST' && pathname === '/api/rooms') {
      try {
        const body = (await request.json().catch(() => ({}))) as { name?: string };
        const roomId = randomBase64Url(16);
        const ownerToken = randomBase64Url(32);
        const ownerTokenHash = await sha256Hex(ownerToken);
        const cleanName =
          (typeof body.name === 'string' ? body.name : '').trim().slice(0, 60) || 'Sala Privada';

        const id = env.ROOMS.idFromName(roomId);
        const stub = env.ROOMS.get(id);
        const doRes = await stub.fetch('https://do.internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: roomId, name: cleanName, ownerTokenHash }),
        });

        if (!doRes.ok) {
          const detail = await doRes.text().catch(() => '');
          return withCors(
            Response.json({ error: 'DO init failed', status: doRes.status, detail }, { status: 500 })
          );
        }

        return withCors(
          Response.json(
            { roomId, name: cleanName, ownerToken },
            { status: 201, headers: { 'Cache-Control': 'no-store' } }
          )
        );
      } catch (err) {
        return withCors(
          Response.json(
            { error: err instanceof Error ? err.message : 'Unknown error' },
            { status: 500 }
          )
        );
      }
    }

    if (request.method === 'GET' && pathname.startsWith('/api/rooms/')) {
      const roomId = pathname.slice('/api/rooms/'.length).split('/')[0];
      if (!roomId) return withCors(Response.json({ exists: false }, { status: 404 }));
      const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId));
      return withCors(await stub.fetch('https://do.internal/info'));
    }

    if (pathname === '/ws') {
      const roomId = url.searchParams.get('roomId')?.trim();
      if (!roomId) {
        return new Response('Missing roomId query parameter', { status: 400 });
      }
      const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId));
      return stub.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
