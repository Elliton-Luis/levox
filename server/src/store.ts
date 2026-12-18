import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { RoomRecord } from './types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');

interface StoreData {
  rooms: Record<string, RoomRecord>;
}

let store: StoreData = { rooms: {} };

export function generateRoomId(): string {
  return crypto.randomBytes(16).toString('base64url');
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateShortId(): string {
  return crypto.randomBytes(8).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function loadStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(ROOMS_FILE)) {
      const raw = fs.readFileSync(ROOMS_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as StoreData;
      if (parsed && typeof parsed.rooms === 'object') {
        store = parsed;
      }
    }
  } catch (err) {
    console.error('Failed to load room store:', err);
  }
}

let saveTimer: NodeJS.Timeout | null = null;

export function saveStore(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpFile = `${ROOMS_FILE}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
      fs.renameSync(tmpFile, ROOMS_FILE);
    } catch (err) {
      console.error('Failed to save room store:', err);
    }
  }, 150);
}

export function createRoom(name?: string, pin?: string): { room: RoomRecord; ownerToken: string } {
  const id = generateRoomId();
  const ownerToken = generateToken();
  const cleanName = (name ?? '').trim().slice(0, 60) || 'Sala Privada';
  const cleanPin = (pin ?? '').trim().slice(0, 32);

  const room: RoomRecord = {
    id,
    name: cleanName,
    ownerTokenHash: hashToken(ownerToken),
    ...(cleanPin ? { pinHash: hashToken(cleanPin) } : {}),
    locked: false,
    requireApprovalEveryTime: false,
    approvedMembers: {},
    revokedMemberIds: [],
    createdAt: Date.now(),
  };

  store.rooms[id] = room;
  saveStore();
  return { room, ownerToken };
}

export function getRoom(roomId: string): RoomRecord | undefined {
  return store.rooms[roomId];
}

export function updateRoom(room: RoomRecord): void {
  store.rooms[room.id] = room;
  saveStore();
}
