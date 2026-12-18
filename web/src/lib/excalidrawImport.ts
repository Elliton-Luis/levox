import type { BoardStroke } from '../types';

interface ExcalidrawElement {
  id?: string;
  type?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  angle?: number;
  strokeColor?: string;
  strokeWidth?: number;
  isDeleted?: boolean;
  points?: Array<[number, number]>;
  text?: string;
  groupIds?: string[];
}

interface ExcalidrawFile {
  type?: string;
  elements?: ExcalidrawElement[];
}

export function parseExcalidrawJson(rawJson: string, theme: 'dark' | 'light'): BoardStroke[] {
  const parsed = JSON.parse(rawJson) as ExcalidrawFile;
  const elements = Array.isArray(parsed?.elements) ? parsed.elements : [];

  const valid = elements
    .filter((el) => el && !el.isDeleted && typeof el.x === 'number' && typeof el.y === 'number')
    .slice(0, 150);

  if (valid.length === 0) return [];

  // Compute global bounding box in Excalidraw coordinates
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of valid) {
    const x = el.x || 0;
    const y = el.y || 0;
    const w = el.width || 0;
    const h = el.height || 0;

    if (Array.isArray(el.points) && el.points.length > 0) {
      for (const [dx, dy] of el.points) {
        minX = Math.min(minX, x + dx);
        minY = Math.min(minY, y + dy);
        maxX = Math.max(maxX, x + dx);
        maxY = Math.max(maxY, y + dy);
      }
    } else {
      minX = Math.min(minX, x, x + w);
      minY = Math.min(minY, y, y + h);
      maxX = Math.max(maxX, x, x + w);
      maxY = Math.max(maxY, y, y + h);
    }
  }

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = 0.84 / Math.max(spanX, spanY);
  const offsetX = (1 - spanX * scale) / 2;
  const offsetY = (1 - spanY * scale) / 2;

  const normX = (x: number) => Number(Math.min(0.98, Math.max(0.02, (x - minX) * scale + offsetX)).toFixed(4));
  const normY = (y: number) => Number(Math.min(0.98, Math.max(0.02, (y - minY) * scale + offsetY)).toFixed(4));

  const out: BoardStroke[] = [];
  const prefix = `ex-${Date.now().toString(36)}`;

  for (let i = 0; i < valid.length; i++) {
    const el = valid[i];
    const x = el.x || 0;
    const y = el.y || 0;
    const w = el.width || 40;
    const h = el.height || 40;

    let color = el.strokeColor || (theme === 'dark' ? '#f3f2ee' : '#1c1e24');
    if (theme === 'dark' && (color.toLowerCase() === '#1e1e1e' || color.toLowerCase() === '#000000')) {
      color = '#f3f2ee';
    }

    const width = Math.min(12, Math.max(2, Math.round(el.strokeWidth || 2)));
    const rotation = typeof el.angle === 'number' && el.angle !== 0 ? el.angle : undefined;
    const groupId = el.groupIds?.[0] ? `${prefix}-${el.groupIds[0].slice(0, 12)}` : undefined;
    const id = `${prefix}-${i}`;

    if (el.type === 'text' && typeof el.text === 'string' && el.text.trim()) {
      out.push({
        id,
        tool: 'text',
        color,
        width: 4,
        text: el.text.trim().slice(0, 300),
        groupId,
        rotation,
        points: [[normX(x), normY(y)]],
      });
      continue;
    }

    if (el.type === 'rectangle' || el.type === 'diamond') {
      out.push({
        id,
        tool: 'rect',
        color,
        width,
        groupId,
        rotation,
        points: [
          [normX(x), normY(y)],
          [normX(x + w), normY(y + h)],
        ],
      });
      continue;
    }

    if (el.type === 'ellipse') {
      out.push({
        id,
        tool: 'circle',
        color,
        width,
        groupId,
        rotation,
        points: [
          [normX(x), normY(y)],
          [normX(x + w), normY(y + h)],
        ],
      });
      continue;
    }

    if ((el.type === 'arrow' || el.type === 'line') && Array.isArray(el.points) && el.points.length >= 2) {
      const first = el.points[0];
      const last = el.points[el.points.length - 1];
      out.push({
        id,
        tool: el.type === 'arrow' ? 'arrow' : el.points.length > 2 ? 'pen' : 'line',
        color,
        width,
        groupId,
        rotation,
        points:
          el.type === 'line' && el.points.length > 2
            ? el.points.map(([dx, dy]) => [normX(x + dx), normY(y + dy)])
            : [
                [normX(x + first[0]), normY(y + first[1])],
                [normX(x + last[0]), normY(y + last[1])],
              ],
      });
      continue;
    }

    if (el.type === 'freedraw' && Array.isArray(el.points) && el.points.length >= 1) {
      const step = Math.max(1, Math.ceil(el.points.length / 200));
      const pts: Array<[number, number]> = [];
      for (let p = 0; p < el.points.length; p += step) {
        const [dx, dy] = el.points[p];
        pts.push([normX(x + dx), normY(y + dy)]);
      }
      out.push({
        id,
        tool: 'pen',
        color,
        width,
        groupId,
        rotation,
        points: pts,
      });
    }
  }

  return out;
}
