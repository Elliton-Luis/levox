import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardStroke } from '../types';

interface WhiteboardProps {
  theme: 'dark' | 'light';
  strokes: BoardStroke[];
  onAddStroke: (stroke: BoardStroke) => void;
  onUndo: () => void;
  onClear: () => void;
  onClose: () => void;
}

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
  }

  ctx.beginPath();
  const [x0, y0] = stroke.points[0];
  ctx.moveTo(x0 * w, y0 * h);

  if (stroke.points.length === 1) {
    ctx.lineTo(x0 * w + 0.01, y0 * h + 0.01);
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
  const palette = [defaultInk, '#8fa8c8', '#8ab89d', '#d98a8a', '#d8be89'];

  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [color, setColor] = useState(palette[1]);
  const [width, setWidth] = useState(3);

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
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormPoint(e);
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

  return (
    <div className="board-shell">
      <div className="board-toolbar">
        <div className="board-group">
          <button
            className={`btn btn-sm ${tool === 'pen' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTool('pen')}
          >
            Lápis
          </button>
          <button
            className={`btn btn-sm ${tool === 'eraser' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTool('eraser')}
          >
            Borracha
          </button>
        </div>

        <div className="board-group">
          {palette.map((c) => (
            <button
              key={c}
              type="button"
              className={`color-dot ${color === c && tool === 'pen' ? 'selected' : ''}`}
              style={{ backgroundColor: c }}
              onClick={() => {
                setColor(c);
                setTool('pen');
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
          <button className="btn btn-danger btn-sm" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>

      <div className="board-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="board-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
      </div>
    </div>
  );
}
