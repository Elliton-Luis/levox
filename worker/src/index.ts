import { RoomDurableObject } from './RoomDurableObject';

export { RoomDurableObject };

interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
  TURNIX_API_TOKEN?: string;
  ALLOWED_ORIGINS?: string;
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
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

const previewCache = new Map<string, { title: string | null; hostname: string; expiresAt: number }>();

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '::1' || h.endsWith('.local')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^0\./.test(h) || /^169\.254\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function extractTitle(html: string): string | null {
  const ogMatch =
    html.match(/<meta[^>]+(?:property|name)=["'](?:og:title|twitter:title)["'][^>]+content=["']([^"']+)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:title|twitter:title)["'][^>]*>/i);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const raw = ogMatch?.[1] ?? titleMatch?.[1];
  if (!raw) return null;
  const cleaned = decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 120) : null;
}

async function fetchLinkPreview(rawUrl: string): Promise<{ title: string | null; hostname: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { title: null, hostname: rawUrl };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { title: null, hostname: parsed.hostname || rawUrl };
  }
  const hostname = parsed.hostname.replace(/^www\./, '');
  if (isPrivateHost(parsed.hostname)) {
    return { title: null, hostname };
  }
  const cacheKey = parsed.toString();
  const cached = previewCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { title: cached.title, hostname: cached.hostname };
  }
  let title: string | null = null;
  try {
    const res = await fetch(cacheKey, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(3500),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; OrbeePreview/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && /text\/html|application\/xhtml\+xml/i.test(contentType)) {
      const html = (await res.text()).slice(0, 65536);
      title = extractTitle(html);
    }
  } catch {
    title = null;
  }
  if (previewCache.size >= 200) {
    const firstKey = previewCache.keys().next().value;
    if (firstKey) previewCache.delete(firstKey);
  }
  previewCache.set(cacheKey, { title, hostname, expiresAt: Date.now() + 10 * 60 * 1000 });
  return { title, hostname };
}

function isOriginAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const allowedRaw = env.ALLOWED_ORIGINS?.trim();
  if (allowedRaw) {
    const allowed = allowedRaw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    if (allowed.includes(parsed.origin)) return true;
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  }
  const reqUrl = new URL(request.url);
  if (parsed.host === reqUrl.host) return true;
  const h = parsed.hostname;
  return h === 'localhost' || h === '127.0.0.1' || /^192\.168\./.test(h) || /^10\./.test(h);
}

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

    if (request.method === 'GET' && pathname === '/api/link-preview') {
      const targetUrl = url.searchParams.get('url') || '';
      if (!targetUrl) {
        return withCors(Response.json({ title: null, hostname: '' }, { status: 400 }));
      }
      const preview = await fetchLinkPreview(targetUrl);
      return withCors(Response.json(preview, { headers: { 'Cache-Control': 'no-store' } }));
    }

    if (request.method === 'POST' && pathname === '/api/rooms') {
      try {
        const body = (await request.json().catch(() => ({}))) as { name?: string; pin?: string };
        const roomId = randomBase64Url(16);
        const ownerToken = randomBase64Url(32);
        const ownerTokenHash = await sha256Hex(ownerToken);
        const cleanName =
          (typeof body.name === 'string' ? body.name : '').trim().slice(0, 60) || 'Sala Privada';
        const cleanPin = (typeof body.pin === 'string' ? body.pin : '').trim().slice(0, 32);
        const pinHash = cleanPin ? await sha256Hex(cleanPin) : '';

        const id = env.ROOMS.idFromName(roomId);
        const stub = env.ROOMS.get(id);
        const doRes = await stub.fetch('https://do.internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: roomId, name: cleanName, ownerTokenHash, pinHash }),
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
      if (!isOriginAllowed(request, env)) {
        return new Response('Origin not allowed', { status: 403 });
      }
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
