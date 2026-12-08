import React, { useRef, useState, useEffect, useCallback } from 'react';
import { PenTool, RotateCcw, Trash2, CheckCircle2 } from 'lucide-react';

interface StrokePoint {
  x: number;
  y: number;
}

interface CustomerSignaturePadProps {
  value?: string;
  onChange: (signatureDataUrl: string | undefined) => void;
  signerLabel?: string;
  height?: number;
}

const LOGICAL_WIDTH = 420;
const DEFAULT_HEIGHT = 128;

export const CustomerSignaturePad: React.FC<CustomerSignaturePadProps> = ({
  value,
  onChange,
  signerLabel,
  height = DEFAULT_HEIGHT
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<StrokePoint[][]>([]);
  const activeStrokeRef = useRef<StrokePoint[] | null>(null);
  const isDrawingRef = useRef(false);
  const [strokeCount, setStrokeCount] = useState(0);

  const redrawStrokes = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(LOGICAL_WIDTH * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, LOGICAL_WIDTH, height);

    ctx.strokeStyle = '#0f172a';
    ctx.fillStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawList = [...strokesRef.current];
    if (activeStrokeRef.current && activeStrokeRef.current.length > 0) {
      drawList.push(activeStrokeRef.current);
    }

    for (const stroke of drawList) {
      if (stroke.length === 0) continue;
      if (stroke.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke[0].x, stroke[0].y, 1.3, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length - 1; i++) {
        const midX = (stroke[i].x + stroke[i + 1].x) / 2;
        const midY = (stroke[i].y + stroke[i + 1].y) / 2;
        ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, midX, midY);
      }
      const last = stroke[stroke.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }

    ctx.restore();
  }, [height]);

  // Reset internal stroke history cleanly when external value is cleared (e.g., after checkout)
  useEffect(() => {
    if (!value && (strokesRef.current.length > 0 || activeStrokeRef.current)) {
      strokesRef.current = [];
      activeStrokeRef.current = null;
      isDrawingRef.current = false;
      setStrokeCount(0);
      redrawStrokes();
    }
  }, [value, redrawStrokes]);

  useEffect(() => {
    redrawStrokes();
  }, [redrawStrokes]);

  const exportSignatureDataUrl = (): string | undefined => {
    const canvas = canvasRef.current;
    if (!canvas || strokesRef.current.length === 0) return undefined;

    // Export normalized crisp transparent PNG scaled to a consistent compact width
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = 360;
    exportCanvas.height = Math.round((360 * height) / LOGICAL_WIDTH);
    const eCtx = exportCanvas.getContext('2d');
    if (!eCtx) return canvas.toDataURL('image/png');

    eCtx.clearRect(0, 0, exportCanvas.width, exportCanvas.height);
    eCtx.drawImage(canvas, 0, 0, exportCanvas.width, exportCanvas.height);
    return exportCanvas.toDataURL('image/png');
  };

  const getRelativePoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = LOGICAL_WIDTH / Math.max(rect.width, 1);
    const scaleY = height / Math.max(rect.height, 1);
    return {
      x: Math.max(0, Math.min(LOGICAL_WIDTH, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(height, (e.clientY - rect.top) * scaleY))
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if pointer capture is unsupported
    }
    const pt = getRelativePoint(e);
    isDrawingRef.current = true;
    activeStrokeRef.current = [pt];
    redrawStrokes();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getRelativePoint(e);
    const prev = activeStrokeRef.current[activeStrokeRef.current.length - 1];
    const dx = pt.x - prev.x;
    const dy = pt.y - prev.y;
    if (dx * dx + dy * dy < 1.5) return;
    activeStrokeRef.current.push(pt);
    redrawStrokes();
  };

  const finalizeStroke = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore release error
      }
    }
    if (activeStrokeRef.current && activeStrokeRef.current.length > 0) {
      strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
      activeStrokeRef.current = null;
      setStrokeCount(strokesRef.current.length);
      redrawStrokes();
      onChange(exportSignatureDataUrl());
    }
  };

  const handleUndo = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    redrawStrokes();
    onChange(exportSignatureDataUrl());
  };

  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
    setStrokeCount(0);
    redrawStrokes();
    onChange(undefined);
  };

  const hasSignature = strokeCount > 0 || Boolean(value);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-[var(--text-dim)]">
          <PenTool size={11} className="text-[var(--yellow)]" />
          <span>Customer Signature</span>
          {hasSignature && (
            <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 normal-case font-semibold">
              <CheckCircle2 size={10} />
              Signed
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleUndo}
            disabled={strokeCount === 0}
            className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-40 cursor-pointer flex items-center gap-1 transition"
            title="Undo last stroke"
          >
            <RotateCcw size={10} />
            <span>Undo</span>
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={!hasSignature}
            className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] text-[var(--text-dim)] hover:text-[var(--red)] hover:border-[var(--red)] disabled:opacity-40 cursor-pointer flex items-center gap-1 transition"
            title="Clear signature"
          >
            <Trash2 size={10} />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* High-contrast paper surface for reliable pen/finger capture in both dark & light themes */}
      <div className="relative rounded-lg border border-dashed border-slate-400/70 bg-white overflow-hidden shadow-inner">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finalizeStroke}
          onPointerCancel={finalizeStroke}
          className="w-full block touch-none cursor-crosshair select-none"
          style={{ aspectRatio: `${LOGICAL_WIDTH} / ${height}` }}
          aria-label="Customer digital signature pad"
        />

        {/* Baseline guide */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 bottom-3 border-b border-slate-300/80"
        />

        {!hasSignature && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400 select-none px-3 text-center">
            <span className="text-[11px] font-mono font-medium">
              Sign on screen ({signerLabel || 'Customer / Receiver'})
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
