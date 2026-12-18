import { useCallback, useEffect, useRef, useState } from 'react';
import { parseExcalidrawJson } from '../lib/excalidrawImport';
import type { BoardStroke, BoardTool } from '../types';

interface WhiteboardProps {
  theme: 'dark' | 'light';
  strokes: BoardStroke[];
  onAddStroke: (stroke: BoardStroke) => void;
  onUpdateStrokes: (strokes: BoardStroke[]) => void;
  onDeleteStrokes: (strokeIds: string[]) => void;
  onUndo: () => void;
  onClear: () => void;
  onClose: () => void;
}

const TOOLS: Array<{ id: BoardTool; label: string; icon: string; activeIcon: string }> = [
  { id: 'select', label: 'Seleção', icon: 'bi-bounding-box', activeIcon: 'bi-bounding-box-circles' },
  { id: 'pen', label: 'Lápis', icon: 'bi-pencil', activeIcon: 'bi-pencil-fill' },
  { id: 'line', label: 'Linha', icon: 'bi-slash-lg', activeIcon: 'bi-slash-lg' },
  { id: 'arrow', label: 'Seta', icon: 'bi-arrow-up-right', activeIcon: 'bi-arrow-up-right' },
  { id: 'rect', label: 'Retângulo', icon: 'bi-square', activeIcon: 'bi-square-fill' },
  { id: 'circle', label: 'Círculo', icon: 'bi-circle', activeIcon: 'bi-circle-fill' },
  { id: 'text', label: 'Texto', icon: 'bi-fonts', activeIcon: 'bi-fonts' },
  { id: 'stickman', label: 'Boneco', icon: 'bi-person', activeIcon: 'bi-person-fill' },
  { id: 'eraser', label: 'Borracha', icon: 'bi-eraser', activeIcon: 'bi-eraser-fill' },
];

function hslToHex(h: number, s = 85, l = 58): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n: number) =>
    lNorm - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function rotatePoint(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angle: number
): [number, number] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = px - cx;
  const dy = py - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

function getStrokeBounds(stroke: BoardStroke, w: number, h: number) {
  if (stroke.points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  if (stroke.tool === 'text' && stroke.text) {
    const fontSize = Math.max(14, stroke.width * 3.5);
    const x = stroke.points[0][0] * w;
    const y = stroke.points[0][1] * h;
    const estW = Math.max(24, stroke.text.length * fontSize * 0.58);
    return { minX: x, minY: y, maxX: x + estW, maxY: y + fontSize * 1.25 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [xn, yn] of stroke.points) {
    const x = xn * w;
    const y = yn * h;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function boxesIntersect(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number }
): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function isPointInExpandedRing(
  px: number,
  py: number,
  b: { minX: number; minY: number; maxX: number; maxY: number },
  bw: number,
  bh: number,
  padX: number,
  padY: number
): boolean {
  const inOuter =
    px >= b.minX - padX && px <= b.maxX + padX && py >= b.minY - padY && py <= b.maxY + padY;
  if (!inOuter) return false;
  if (bw <= padX * 2 || bh <= padY * 2) return true;
  const inInner =
    px > b.minX + padX && px < b.maxX - padX && py > b.minY + padY && py < b.maxY - padY;
  return !inInner;
}

function hitTestStroke(
  stroke: BoardStroke,
  rawPx: number,
  rawPy: number,
  w: number,
  h: number,
  useExpandedArea = false
): boolean {
  if (stroke.points.length === 0) return false;
  let px = rawPx;
  let py = rawPy;
  const b = getStrokeBounds(stroke, w, h);
  if (stroke.rotation) {
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    [px, py] = rotatePoint(rawPx, rawPy, cx, cy, -stroke.rotation);
  }
  const bw = Math.max(12, b.maxX - b.minX);
  const bh = Math.max(12, b.maxY - b.minY);
  const padX = useExpandedArea ? Math.max(10, bw * 0.2) : 6;
  const padY = useExpandedArea ? Math.max(10, bh * 0.2) : 6;
  const pad = useExpandedArea
    ? Math.max(12, stroke.width * 2, Math.min(bw, bh) * 0.2)
    : Math.max(10, stroke.width * 2);

  if (stroke.tool === 'text' || stroke.tool === 'stickman') {
    return px >= b.minX - padX && px <= b.maxX + padX && py >= b.minY - padY && py <= b.maxY + padY;
  }

  if (stroke.tool === 'rect' && stroke.points.length >= 2) {
    if (useExpandedArea) {
      return isPointInExpandedRing(px, py, b, bw, bh, padX, padY);
    }
    const nearLeft = Math.abs(px - b.minX) <= pad && py >= b.minY - pad && py <= b.maxY + pad;
    const nearRight = Math.abs(px - b.maxX) <= pad && py >= b.minY - pad && py <= b.maxY + pad;
    const nearTop = Math.abs(py - b.minY) <= pad && px >= b.minX - pad && px <= b.maxX + pad;
    const nearBot = Math.abs(py - b.maxY) <= pad && px >= b.minX - pad && px <= b.maxX + pad;
    return nearLeft || nearRight || nearTop || nearBot;
  }

  if (stroke.tool === 'circle' && stroke.points.length >= 2) {
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const rx = Math.max(4, (b.maxX - b.minX) / 2);
    const ry = Math.max(4, (b.maxY - b.minY) / 2);
    const norm = Math.sqrt(((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2);
    if (useExpandedArea) {
      const minR = Math.min(rx, ry);
      const outer = Math.max(1.2, 1 + 10 / minR);
      const inner = minR > 15 ? 0.8 : 0;
      return norm >= inner && norm <= outer;
    }
    return Math.abs(norm - 1) * Math.min(rx, ry) <= pad + 4;
  }

  if ((stroke.tool === 'line' || stroke.tool === 'arrow') && stroke.points.length >= 2) {
    const [x1, y1] = [stroke.points[0][0] * w, stroke.points[0][1] * h];
    const last = stroke.points[stroke.points.length - 1];
    return distToSegment(px, py, x1, y1, last[0] * w, last[1] * h) <= pad;
  }

  for (let i = 0; i < stroke.points.length; i++) {
    const [x1, y1] = [stroke.points[i][0] * w, stroke.points[i][1] * h];
    if (i === stroke.points.length - 1) {
      if (Math.hypot(px - x1, py - y1) <= pad) return true;
    } else {
      const [x2, y2] = [stroke.points[i + 1][0] * w, stroke.points[i + 1][1] * h];
      if (distToSegment(px, py, x1, y1, x2, y2) <= pad) return true;
    }
  }
  return false;
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: BoardStroke,
  w: number,
  h: number
): void {
  if (stroke.points.length === 0) return;

  ctx.save();
  if (stroke.rotation) {
    const b = getStrokeBounds(stroke, w, h);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    ctx.translate(cx, cy);
    ctx.rotate(stroke.rotation);
    ctx.translate(-cx, -cy);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = stroke.width;
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;

  const [x0n, y0n] = stroke.points[0];
  const x0 = x0n * w;
  const y0 = y0n * h;

  if (stroke.tool === 'stickman' && stroke.points.length >= 2) {
    const [x1n, y1n] = stroke.points[stroke.points.length - 1];
    const x1 = x1n * w;
    const y1 = y1n * h;
    const left = Math.min(x0, x1);
    const top = Math.min(y0, y1);
    const bw = Math.max(24, Math.abs(x1 - x0));
    const bh = Math.max(46, Math.abs(y1 - y0));
    const cx = left + bw / 2;
    const headR = Math.min(bw * 0.28, bh * 0.16);
    const headCy = top + headR;
    const neckY = headCy + headR;
    const shoulderY = neckY + bh * 0.08;
    const hipY = top + bh * 0.62;
    const footY = top + bh;

    // Head
    ctx.beginPath();
    ctx.arc(cx, headCy, headR, 0, Math.PI * 2);
    ctx.stroke();

    // Torso
    ctx.beginPath();
    ctx.moveTo(cx, neckY);
    ctx.lineTo(cx, hipY);
    ctx.stroke();

    // Neutral arms down & relaxed legs
    ctx.beginPath();
    ctx.moveTo(cx, shoulderY);
    ctx.lineTo(left + bw * 0.18, hipY + bh * 0.04);
    ctx.moveTo(cx, shoulderY);
    ctx.lineTo(left + bw * 0.82, hipY + bh * 0.04);
    ctx.moveTo(cx, hipY);
    ctx.lineTo(left + bw * 0.24, footY);
    ctx.moveTo(cx, hipY);
    ctx.lineTo(left + bw * 0.76, footY);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (stroke.tool === 'text' && stroke.text) {
    const fontSize = Math.max(14, stroke.width * 3.5);
    ctx.font = `500 ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(stroke.text, x0, y0);
    ctx.restore();
    return;
  }

  if (stroke.tool === 'rect' && stroke.points.length >= 2) {
    const [x1n, y1n] = stroke.points[stroke.points.length - 1];
    ctx.strokeRect(x0, y0, x1n * w - x0, y1n * h - y0);
    ctx.restore();
    return;
  }

  if (stroke.tool === 'circle' && stroke.points.length >= 2) {
    const [x1n, y1n] = stroke.points[stroke.points.length - 1];
    const x1 = x1n * w;
    const y1 = y1n * h;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const rx = Math.abs(x1 - x0) / 2;
    const ry = Math.abs(y1 - y0) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (stroke.tool === 'line' && stroke.points.length >= 2) {
    const [x1n, y1n] = stroke.points[stroke.points.length - 1];
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1n * w, y1n * h);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (stroke.tool === 'arrow' && stroke.points.length >= 2) {
    const [x1n, y1n] = stroke.points[stroke.points.length - 1];
    const x1 = x1n * w;
    const y1 = y1n * h;
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const headLen = Math.max(10, stroke.width * 3.2);

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(
      x1 - headLen * Math.cos(angle - Math.PI / 6),
      y1 - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.moveTo(x1, y1);
    ctx.lineTo(
      x1 - headLen * Math.cos(angle + Math.PI / 6),
      y1 - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  if (stroke.points.length === 1) {
    ctx.lineTo(x0 + 0.01, y0 + 0.01);
  } else {
    for (let i = 1; i < stroke.points.length; i++) {
      const [x, y] = stroke.points[i];
      ctx.lineTo(x * w, y * h);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function Whiteboard({
  theme,
  strokes,
  onAddStroke,
  onUpdateStrokes,
  onDeleteStrokes,
  onUndo,
  onClear,
  onClose,
}: WhiteboardProps) {
  const defaultInk = theme === 'dark' ? '#f3f2ee' : '#1c1e24';
  const palette = [defaultInk, '#3b82f6', '#22c55e', '#ef4444', '#f59e0b', '#a855f7'];

  const [tool, setTool] = useState<BoardTool>('pen');
  const [hue, setHue] = useState(215);
  const [color, setColor] = useState('#3b82f6');
  const [width, setWidth] = useState(4);
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [textDraft, setTextDraft] = useState<{
    xNorm: number;
    yNorm: number;
    value: string;
    openedAt: number;
  } | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const activeStrokeRef = useRef<BoardStroke | null>(null);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    originals: BoardStroke[];
    currentMoved: BoardStroke[];
  } | null>(null);
  const rotateStateRef = useRef<{
    cx: number;
    cy: number;
    startAngle: number;
    originals: BoardStroke[];
    currentRotated: BoardStroke[];
  } | null>(null);
  const marqueeRef = useRef<{
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null>(null);
  const erasingRef = useRef(false);

  const getCombinedBounds = useCallback(
    (items: BoardStroke[], w: number, h: number) => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const s of items) {
        const b = getStrokeBounds(s, w, h);
        if (b.minX < minX) minX = b.minX;
        if (b.minY < minY) minY = b.minY;
        if (b.maxX > maxX) maxX = b.maxX;
        if (b.maxY > maxY) maxY = b.maxY;
      }
      return { minX, minY, maxX, maxY };
    },
    []
  );

  const getRotateHandlePos = useCallback(
    (items: BoardStroke[], w: number, h: number): { hx: number; hy: number; cx: number; cy: number } | null => {
      if (items.length === 0) return null;
      const b = getCombinedBounds(items, w, h);
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      if (items.length === 1 && items[0].rotation) {
        const [hx, hy] = rotatePoint(cx, b.minY - 26, cx, cy, items[0].rotation);
        return { hx, hy, cx, cy };
      }
      return { hx: cx, hy: b.minY - 26, cx, cy };
    },
    [getCombinedBounds]
  );

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const activeOverride =
      rotateStateRef.current?.currentRotated ?? dragStateRef.current?.currentMoved ?? [];
    const overrideMap = new Map(activeOverride.map((s) => [s.id, s]));

    const renderedSelected: BoardStroke[] = [];

    for (const raw of strokes) {
      const s = overrideMap.get(raw.id) ?? raw;
      drawStroke(ctx, s, cssW, cssH);

      if (selectedIds.includes(s.id)) {
        renderedSelected.push(s);
        const b = getStrokeBounds(s, cssW, cssH);
        const cx = (b.minX + b.maxX) / 2;
        const cy = (b.minY + b.maxY) / 2;
        ctx.save();
        if (s.rotation) {
          ctx.translate(cx, cy);
          ctx.rotate(s.rotation);
          ctx.translate(-cx, -cy);
        }
        ctx.strokeStyle = s.groupId ? '#f59e0b' : '#3b82f6';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(b.minX - 6, b.minY - 6, b.maxX - b.minX + 12, b.maxY - b.minY + 12);
        ctx.restore();
      }
    }

    // Draw rotation handle for active selection
    if (renderedSelected.length > 0 && tool === 'select') {
      const handle = getRotateHandlePos(renderedSelected, cssW, cssH);
      if (handle) {
        const b = getCombinedBounds(renderedSelected, cssW, cssH);
        const topX =
          renderedSelected.length === 1 && renderedSelected[0].rotation
            ? rotatePoint(handle.cx, b.minY - 6, handle.cx, handle.cy, renderedSelected[0].rotation)[0]
            : handle.cx;
        const topY =
          renderedSelected.length === 1 && renderedSelected[0].rotation
            ? rotatePoint(handle.cx, b.minY - 6, handle.cx, handle.cy, renderedSelected[0].rotation)[1]
            : b.minY - 6;

        ctx.save();
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.lineTo(handle.hx, handle.hy);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(handle.hx, handle.hy, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    if (activeStrokeRef.current) {
      drawStroke(ctx, activeStrokeRef.current, cssW, cssH);
    }

    if (marqueeRef.current) {
      const m = marqueeRef.current;
      const x = Math.min(m.startX, m.endX);
      const y = Math.min(m.startY, m.endY);
      const mw = Math.abs(m.endX - m.startX);
      const mh = Math.abs(m.endY - m.startY);
      ctx.save();
      ctx.fillStyle = 'rgba(59, 130, 246, 0.12)';
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(x, y, mw, mh);
      ctx.strokeRect(x, y, mw, mh);
      ctx.restore();
    }

    ctx.restore();
  }, [getCombinedBounds, getRotateHandlePos, selectedIds, strokes, tool]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      redrawAll();
    };

    resize();
    const obs = new ResizeObserver(resize);
    obs.observe(wrap);
    return () => obs.disconnect();
  }, [redrawAll]);

  useEffect(() => {
    redrawAll();
  }, [redrawAll]);

  useEffect(() => {
    const existing = new Set(strokes.map((s) => s.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => existing.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [strokes]);

  useEffect(() => {
    if (textDraft) {
      const id = window.setTimeout(() => textInputRef.current?.focus(), 0);
      return () => window.clearTimeout(id);
    }
  }, [textDraft?.openedAt]);

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / (rect.width || 1)));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / (rect.height || 1)));
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  };

  const getCssCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      px: e.clientX - rect.left,
      py: e.clientY - rect.top,
      w: rect.width || 1,
      h: rect.height || 1,
    };
  };

  const findTopStrokeAt = (
    px: number,
    py: number,
    w: number,
    h: number,
    useExpandedArea = false
  ): BoardStroke | null => {
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (hitTestStroke(strokes[i], px, py, w, h, useExpandedArea)) {
        return strokes[i];
      }
    }
    if (useExpandedArea) {
      const checkedGroups = new Set<string>();
      for (let i = strokes.length - 1; i >= 0; i--) {
        const gid = strokes[i].groupId;
        if (!gid || checkedGroups.has(gid)) continue;
        checkedGroups.add(gid);
        const groupItems = strokes.filter((s) => s.groupId === gid);
        const b = getCombinedBounds(groupItems, w, h);
        const bw = Math.max(12, b.maxX - b.minX);
        const bh = Math.max(12, b.maxY - b.minY);
        const padX = Math.max(10, bw * 0.2);
        const padY = Math.max(10, bh * 0.2);
        if (isPointInExpandedRing(px, py, b, bw, bh, padX, padY)) return strokes[i];
      }
    }
    return null;
  };

  const expandWithGroup = (seed: BoardStroke): string[] => {
    if (!seed.groupId) return [seed.id];
    return strokes.filter((s) => s.groupId === seed.groupId).map((s) => s.id);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormPoint(e);
    const { px, py, w, h } = getCssCoords(e);

    if (tool === 'text') {
      e.preventDefault();
      if (textDraft && textDraft.value.trim()) {
        onAddStroke({
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          tool: 'text',
          color,
          width,
          text: textDraft.value.trim().slice(0, 300),
          points: [[textDraft.xNorm, textDraft.yNorm]],
        });
      }
      setTextDraft({ xNorm: pt[0], yNorm: pt[1], value: '', openedAt: Date.now() });
      return;
    }

    if (tool === 'eraser') {
      e.currentTarget.setPointerCapture(e.pointerId);
      erasingRef.current = true;
      const hit = findTopStrokeAt(px, py, w, h);
      if (hit) onDeleteStrokes([hit.id]);
      return;
    }

    if (tool === 'select') {
      e.currentTarget.setPointerCapture(e.pointerId);

      // Check rotation handle first
      if (selectedIds.length > 0) {
        const currentSelected = strokes.filter((s) => selectedIds.includes(s.id));
        const handle = getRotateHandlePos(currentSelected, w, h);
        if (handle && Math.hypot(px - handle.hx, py - handle.hy) <= 13) {
          rotateStateRef.current = {
            cx: handle.cx,
            cy: handle.cy,
            startAngle: Math.atan2(py - handle.cy, px - handle.cx),
            originals: currentSelected,
            currentRotated: currentSelected,
          };
          return;
        }
      }

      const hit = findTopStrokeAt(px, py, w, h, true);
      if (!hit) {
        if (!e.shiftKey && !multiSelect) setSelectedIds([]);
        marqueeRef.current = { startX: px, startY: py, endX: px, endY: py };
        redrawAll();
        return;
      }

      const hitGroupIds = expandWithGroup(hit);
      let nextSelection: string[];
      if (e.shiftKey || multiSelect) {
        const already = hitGroupIds.every((id) => selectedIds.includes(id));
        if (already) {
          nextSelection = selectedIds.filter((id) => !hitGroupIds.includes(id));
        } else {
          nextSelection = Array.from(new Set([...selectedIds, ...hitGroupIds]));
        }
      } else if (selectedIds.includes(hit.id)) {
        nextSelection = selectedIds;
      } else {
        nextSelection = hitGroupIds;
      }

      setSelectedIds(nextSelection);
      const originals = strokes.filter((s) => nextSelection.includes(s.id));
      dragStateRef.current = {
        startX: pt[0],
        startY: pt[1],
        originals,
        currentMoved: originals,
      };
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    activeStrokeRef.current = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      tool,
      color,
      width,
      points: tool === 'stickman' ? [pt, [Math.min(1, pt[0] + 0.04), Math.min(1, pt[1] + 0.1)]] : [pt],
    };
    redrawAll();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'eraser' && erasingRef.current) {
      const { px, py, w, h } = getCssCoords(e);
      const hit = findTopStrokeAt(px, py, w, h);
      if (hit) onDeleteStrokes([hit.id]);
      return;
    }

    if (tool === 'select' && rotateStateRef.current) {
      const { px, py } = getCssCoords(e);
      const st = rotateStateRef.current;
      const angle = Math.atan2(py - st.cy, px - st.cx);
      const delta = angle - st.startAngle;
      st.currentRotated = st.originals.map((s) => ({
        ...s,
        rotation: (s.rotation || 0) + delta,
      }));
      redrawAll();
      return;
    }

    if (tool === 'select' && marqueeRef.current) {
      const { px, py } = getCssCoords(e);
      marqueeRef.current.endX = px;
      marqueeRef.current.endY = py;
      redrawAll();
      return;
    }

    if (tool === 'select' && dragStateRef.current) {
      const pt = getNormPoint(e);
      const dx = pt[0] - dragStateRef.current.startX;
      const dy = pt[1] - dragStateRef.current.startY;
      dragStateRef.current.currentMoved = dragStateRef.current.originals.map((s) => ({
        ...s,
        points: s.points.map(([x, y]) => [
          Number(Math.min(1, Math.max(0, x + dx)).toFixed(4)),
          Number(Math.min(1, Math.max(0, y + dy)).toFixed(4)),
        ]),
      }));
      redrawAll();
      return;
    }

    const cur = activeStrokeRef.current;
    if (!cur) return;
    const pt = getNormPoint(e);

    if (
      cur.tool === 'rect' ||
      cur.tool === 'circle' ||
      cur.tool === 'line' ||
      cur.tool === 'arrow' ||
      cur.tool === 'stickman'
    ) {
      cur.points = [cur.points[0], pt];
      redrawAll();
      return;
    }

    const last = cur.points[cur.points.length - 1];
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 0.002) return;
    cur.points.push(pt);
    redrawAll();
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    erasingRef.current = false;

    if (rotateStateRef.current) {
      const { currentRotated } = rotateStateRef.current;
      rotateStateRef.current = null;
      onUpdateStrokes(currentRotated);
      redrawAll();
      return;
    }

    if (marqueeRef.current) {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      const { w, h } = getCssCoords(e);
      const box = {
        minX: Math.min(m.startX, m.endX),
        minY: Math.min(m.startY, m.endY),
        maxX: Math.max(m.startX, m.endX),
        maxY: Math.max(m.startY, m.endY),
      };
      if (box.maxX - box.minX > 4 || box.maxY - box.minY > 4) {
        const hitIds = new Set<string>();
        for (const s of strokes) {
          if (boxesIntersect(box, getStrokeBounds(s, w, h))) {
            for (const gid of expandWithGroup(s)) hitIds.add(gid);
          }
        }
        setSelectedIds((prev) =>
          e.shiftKey || multiSelect
            ? Array.from(new Set([...prev, ...hitIds]))
            : Array.from(hitIds)
        );
      }
      redrawAll();
      return;
    }

    if (dragStateRef.current) {
      const { originals, currentMoved } = dragStateRef.current;
      dragStateRef.current = null;
      const moved = currentMoved.some((s, i) => {
        const o = originals[i];
        return s.points[0]?.[0] !== o?.points[0]?.[0] || s.points[0]?.[1] !== o?.points[0]?.[1];
      });
      if (moved) {
        onUpdateStrokes(currentMoved);
      }
      redrawAll();
      return;
    }

    const cur = activeStrokeRef.current;
    if (!cur) return;
    activeStrokeRef.current = null;
    onAddStroke(cur);
  };

  const commitText = () => {
    if (!textDraft) return;
    const clean = textDraft.value.trim();
    if (clean) {
      onAddStroke({
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        tool: 'text',
        color,
        width,
        text: clean.slice(0, 300),
        points: [[textDraft.xNorm, textDraft.yNorm]],
      });
    }
    setTextDraft(null);
  };

  const selectedStrokes = strokes.filter((s) => selectedIds.includes(s.id));
  const hasGroupSelected = selectedStrokes.some((s) => Boolean(s.groupId));

  const groupSelected = () => {
    if (selectedStrokes.length < 2) return;
    const groupId = `g-${Date.now().toString(36)}`;
    onUpdateStrokes(selectedStrokes.map((s) => ({ ...s, groupId })));
  };

  const ungroupSelected = () => {
    if (!hasGroupSelected) return;
    onUpdateStrokes(selectedStrokes.map((s) => ({ ...s, groupId: undefined })));
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseExcalidrawJson(text, theme);
      for (const stroke of imported) {
        onAddStroke(stroke);
      }
    } catch {
      // Ignore invalid JSON file
    }
  };

  const handleExport = () => {
    const src = canvasRef.current;
    if (!src) return;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = theme === 'dark' ? '#111216' : '#f6f4ef';
    ctx.fillRect(0, 0, out.width, out.height);
    const dpr = window.devicePixelRatio || 1;
    for (const s of strokes) {
      drawStroke(ctx, s, out.width / dpr, out.height / dpr);
    }

    const downloadBlob = (blob: Blob | null, ext: string) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `orbee-quadro-${Date.now()}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    };

    out.toBlob(
      (blob) => {
        if (blob && blob.type === 'image/webp') {
          downloadBlob(blob, 'webp');
        } else {
          out.toBlob((pngBlob) => downloadBlob(pngBlob, 'png'), 'image/png');
        }
      },
      'image/webp',
      0.9
    );
  };

  return (
    <div className="board-shell">
      <div className="board-toolbar">
        <div className="board-group" style={{ flexWrap: 'wrap' }}>
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`btn btn-sm ${tool === t.id ? 'btn-primary' : 'btn-secondary'}`}
              title={t.label}
              onClick={() => {
                setTool(t.id);
                setTextDraft(null);
              }}
            >
              <i className={`bi ${tool === t.id ? t.activeIcon : t.icon}`} />
              <span className="tool-label-text">{t.label}</span>
            </button>
          ))}
        </div>

        {tool === 'select' && (
          <div className="board-group">
            <button
              type="button"
              className={`btn btn-sm ${multiSelect ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setMultiSelect((v) => !v)}
              title="Selecionar vários itens para travar juntos"
            >
              <i className={`bi ${multiSelect ? 'bi-check-square-fill' : 'bi-check-square'}`} />
              <span className="tool-label-text">Multi</span>
            </button>
            {selectedStrokes.length >= 2 && (
              <button type="button" className="btn btn-primary btn-sm" onClick={groupSelected}>
                <i className="bi bi-lock-fill" /> Travar juntos
              </button>
            )}
            {hasGroupSelected && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={ungroupSelected}>
                <i className="bi bi-unlock" /> Destravar
              </button>
            )}
            {selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    onUpdateStrokes(
                      selectedStrokes.map((s) => ({
                        ...s,
                        rotation: (s.rotation || 0) + Math.PI / 4,
                      }))
                    )
                  }
                  title="Girar seleção 45°"
                >
                  <i className="bi bi-arrow-clockwise" /> 45°
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    onDeleteStrokes(selectedIds);
                    setSelectedIds([]);
                  }}
                >
                  <i className="bi bi-trash-fill" /> ({selectedIds.length})
                </button>
              </>
            )}
          </div>
        )}

        <div className="board-group" style={{ flexWrap: 'wrap' }}>
          {palette.map((c) => (
            <button
              key={c}
              type="button"
              className={`color-dot ${color === c && tool !== 'eraser' ? 'selected' : ''}`}
              style={{ backgroundColor: c }}
              onClick={() => {
                setColor(c);
                if (tool === 'eraser' || tool === 'select') setTool('pen');
              }}
              aria-label={`Cor ${c}`}
            />
          ))}
          <input
            type="color"
            className="color-wheel-input"
            value={color}
            onChange={(e) => {
              setColor(e.target.value);
              if (tool === 'eraser' || tool === 'select') setTool('pen');
            }}
            title="Círculo cromático"
            aria-label="Círculo cromático"
          />
          <input
            type="range"
            className="hue-slider"
            min={0}
            max={360}
            value={hue}
            title="Deslizar pelas cores"
            onChange={(e) => {
              const h = Number(e.target.value);
              setHue(h);
              setColor(hslToHex(h));
              if (tool === 'eraser' || tool === 'select') setTool('pen');
            }}
          />
        </div>

        <div className="board-group">
          <span className="muted" style={{ fontSize: '0.76rem' }}>
            {tool === 'text' ? `Letra ${Math.max(14, Math.round(width * 3.5))}px` : `Pincel ${width}px`}
          </span>
          <input
            type="range"
            className="size-slider"
            min={1}
            max={20}
            value={width}
            title="Tamanho do pincel e da letra"
            onChange={(e) => setWidth(Number(e.target.value))}
          />
        </div>

        <div className="board-group">
          <button className="btn btn-secondary btn-sm" onClick={onUndo} title="Desfazer">
            <i className="bi bi-arrow-counterclockwise" />
            <span className="tool-label-text">Desfazer</span>
          </button>
          <button className="btn btn-secondary btn-sm" onClick={onClear} title="Limpar tudo">
            <i className="bi bi-trash" />
            <span className="tool-label-text">Limpar</span>
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => importInputRef.current?.click()}
            title="Importar arquivo .excalidraw"
          >
            <i className="bi bi-upload" />
            <span className="tool-label-text">Importar</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".excalidraw,application/json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportFile(e)}
          />
          <button className="btn btn-secondary btn-sm" onClick={handleExport} title="Exportar imagem">
            <i className="bi bi-download" />
            <span className="tool-label-text">Exportar</span>
          </button>
          <button className="btn btn-danger btn-sm" onClick={onClose} title="Fechar quadro">
            <i className="bi bi-x-lg" />
          </button>
        </div>
      </div>

      {tool === 'select' && (
        <div className="board-hint">
          <i className="bi bi-info-circle" />
          {selectedIds.length === 0
            ? 'Clique em um item ou arraste uma caixa no fundo. Use Shift+clique ou o botão Multi para selecionar vários e clicar em Travar juntos.'
            : selectedIds.length === 1
              ? 'Arraste para mover, use a alça circular acima para girar, ou selecione mais itens para travar juntos.'
              : `${selectedIds.length} itens selecionados — arraste para mover juntos ou clique em Travar juntos para grudar permanentemente.`}
        </div>
      )}
      {tool === 'text' && (
        <div className="board-hint">
          <i className="bi bi-fonts" /> Clique em qualquer lugar do quadro, digite e aperte Enter.
        </div>
      )}
      {tool === 'eraser' && (
        <div className="board-hint">
          <i className="bi bi-eraser-fill" /> Clique ou passe o mouse pressionado sobre qualquer linha, forma ou texto para apagar a entidade inteira.
        </div>
      )}

      <div className="board-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="board-canvas"
          style={{
            cursor:
              tool === 'text' ? 'text' : tool === 'select' ? 'default' : 'crosshair',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />

        {textDraft && (
          <input
            ref={textInputRef}
            className="board-text-input"
            style={{
              left: `${Math.min(72, textDraft.xNorm * 100)}%`,
              top: `${Math.min(82, textDraft.yNorm * 100)}%`,
              color,
              fontSize: `${Math.max(14, Math.round(width * 3.5))}px`,
            }}
            placeholder="Digite e Enter..."
            value={textDraft.value}
            onChange={(e) =>
              setTextDraft((cur) => (cur ? { ...cur, value: e.target.value } : null))
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitText();
              } else if (e.key === 'Escape') {
                setTextDraft(null);
              }
            }}
            onBlur={() => {
              if (Date.now() - textDraft.openedAt < 200) return;
              commitText();
            }}
          />
        )}
      </div>
    </div>
  );
}
