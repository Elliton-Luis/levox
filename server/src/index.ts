import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { getIceServers } from './ice.js';
import { attachSignaling, getActiveParticipantCount } from './signaling.js';
import { createRoom, getRoom, loadStore } from './store.js';

loadStore();

const PORT = Number(process.env.PORT || 3001);
const WEB_DIST_DIR = path.resolve(process.cwd(), '../web/dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 16384) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function serveStatic(res: http.ServerResponse, urlPath: string): void {
  if (!fs.existsSync(WEB_DIST_DIR)) {
    res.writeHead(404);
    res.end('Frontend build not found.');
    return;
  }

  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(WEB_DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(WEB_DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  if (req.method === 'GET' && pathname === '/api/health') {
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/ice-servers') {
    const iceServers = await getIceServers();
    json(res, 200, { iceServers });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/rooms') {
    const body = await readJsonBody(req);
    const name = typeof body.name === 'string' ? body.name : undefined;
    const { room, ownerToken } = createRoom(name);
    json(res, 201, {
      roomId: room.id,
      name: room.name,
      ownerToken,
    });
    return;
  }

  if (req.method === 'GET' && pathname.startsWith('/api/rooms/')) {
    const roomId = pathname.slice('/api/rooms/'.length).split('/')[0];
    const room = getRoom(roomId);
    if (!room) {
      json(res, 404, { exists: false });
      return;
    }
    json(res, 200, {
      exists: true,
      id: room.id,
      name: room.name,
      requireApprovalEveryTime: room.requireApprovalEveryTime,
      activeCount: getActiveParticipantCount(room.id),
    });
    return;
  }

  serveStatic(res, pathname);
});

attachSignaling(server);

server.listen(PORT, () => {
  console.log(`Stream Free signaling server running on http://localhost:${PORT}`);
});
