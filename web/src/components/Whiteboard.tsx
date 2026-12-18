import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardStroke, BoardTool } from '../types';

interface WhiteboardProps {
  theme: 'dark' | 'light';
  strokes: BoardStroke[];
  onAddStroke: (stroke: BoardStroke) => void;
  onUndo: () => void;
  onClear: () => void;
  onClose: () => void;
}

const TOOLS: Array<{ id: BoardTool; label: string }> = [
  { id: 'pen', label: 'Lápis' },
  { id: 'line', label: 'Linha' },
  { id: 'arrow', label: 'Seta' },
  { id: 'rect', label: 'Retângulo' },
  { id: 'circle', label: 'Círculo' },
  { id: 'text', label: 'Texto' },
  { id: 'eraser', label: 'Borracha' },
];

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: BoardStroke,
  w: number,
  h: number
): void {
  if (stroke.points.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = stroke.width;

  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = stroke.width * 2.5;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  }

  const [x0n, y0n] = stroke.points[0];
  const x0 = x0n * w;
  const y0 = y0n * h;

  if (stroke.tool === 'text' && stroke.text) {
    const fontSize = Math.max(14, stroke.width * 4.5);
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

  // Freehand 'pen' or 'eraser'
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
  onUndo,
  onClear,
  onClose,
}: WhiteboardProps) {
  const defaultInk = theme === 'dark' ? '#f3f2ee' : '#1c1e24';
  const palette = [
    defaultInk,
    '#3b82f6',
    '#22c55e',
    '#ef4444',
    '#f59e0b',
    '#a855f7',
    '#06b6d4',
  ];

  const [tool, setTool] = useState<BoardTool>('pen');
  const [color, setColor] = useState('#3b82f6');
  const [width, setWidth] = useState(3);
  const [textDraft, setTextDraft] = useState<{
    xNorm: number;
    yNorm: number;
    value: string;
  } | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<BoardStroke | null>(null);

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

    for (const s of strokes) {
      drawStroke(ctx, s, cssW, cssH);
    }
    if (activeStrokeRef.current) {
      drawStroke(ctx, activeStrokeRef.current, cssW, cssH);
    }
    ctx.restore();
  }, [strokes]);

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

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / (rect.width || 1)));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / (rect.height || 1)));
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormPoint(e);
    if (tool === 'text') {
      setTextDraft({ xNorm: pt[0], yNorm: pt[1], value: '' });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    activeStrokeRef.current = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      tool,
      color,
      width,
      points: [pt],
    };
    redrawAll();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = activeStrokeRef.current;
    if (!cur) return;
    const pt = getNormPoint(e);

    if (cur.tool === 'rect' || cur.tool === 'circle' || cur.tool === 'line' || cur.tool === 'arrow') {
      cur.points = [cur.points[0], pt];
      redrawAll();
      return;
    }

    const last = cur.points[cur.points.length - 1];
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 0.002) return;
    cur.points.push(pt);
    redrawAll();
  };

  const finishStroke = () => {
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
    ctx.drawImage(src, 0, 0);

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
        <div className="board-group">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`btn btn-sm ${tool === t.id ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setTool(t.id);
                setTextDraft(null);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="board-group">
          {palette.map((c) => (
            <button
              key={c}
              type="button"
              className={`color-dot ${color === c && tool !== 'eraser' ? 'selected' : ''}`}
              style={{ backgroundColor: c }}
              onClick={() => {
                setColor(c);
                if (tool === 'eraser') setTool('pen');
              }}
              aria-label={`Cor ${c}`}
            />
          ))}
        </div>

        <div className="board-group">
          {[2, 4, 8].map((w) => (
            <button
              key={w}
              type="button"
              className={`btn btn-sm ${width === w ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setWidth(w)}
            >
              {w === 2 ? 'Fino' : w === 4 ? 'Médio' : 'Grosso'}
            </button>
          ))}
        </div>

        <div className="board-group">
          <button className="btn btn-secondary btn-sm" onClick={onUndo}>
            Desfazer
          </button>
          <button className="btn btn-secondary btn-sm" onClick={onClear}>
            Limpar
          </button>
          <button className="btn btn-secondary btn-sm" onClick={handleExport}>
            Exportar
          </button>
          <button className="btn btn-danger btn-sm" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>

      <div className="board-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="board-canvas"
          style={{ cursor: tool === 'text' ? 'text' : 'crosshair' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />

        {textDraft && (
          <input
            className="board-text-input"
            style={{
              left: `${Math.min(78, textDraft.xNorm * 100)}%`,
              top: `${Math.min(86, textDraft.yNorm * 100)}%`,
              color,
            }}
            placeholder="Digite e Enter..."
            autoFocus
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
            onBlur={commitText}
          />
        )}
      </div>
    </div>
  );
}
