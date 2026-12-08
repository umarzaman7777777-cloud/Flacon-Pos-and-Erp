import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  PenTool,
  Stamp,
  Upload,
  RotateCcw,
  Trash2,
  Check,
  Sparkles
} from 'lucide-react';
import { normalizeSignatureImageFile } from '../utils/signatureStore';

interface InkStroke {
  color: string;
  width: number;
  points: { x: number; y: number }[];
}

type SignatureInputMode = 'draw' | 'upload';
type StampInputMode = 'designer' | 'draw' | 'upload';
type StampShape = 'circle' | 'rectangle' | 'oval';

const INK_COLORS = [
  { id: 'slate', label: 'Ink Black', hex: '#0f172a' },
  { id: 'blue', label: 'Royal Blue', hex: '#1d4ed8' },
  { id: 'red', label: 'Official Red', hex: '#b91c1c' },
  { id: 'emerald', label: 'Deep Green', hex: '#047857' }
] as const;

const PEN_WIDTHS = [
  { id: 'fine', label: 'Fine', px: 2.0 },
  { id: 'medium', label: 'Medium', px: 3.2 },
  { id: 'bold', label: 'Bold', px: 4.8 }
] as const;

const STAMP_LABELS = ['CERTIFIED', 'APPROVED', 'AUTHORIZED', 'PAID', 'ORIGINAL'] as const;

interface OfficialCertificationStudioProps {
  signatureUrl?: string;
  stampUrl?: string;
  companyName: string;
  companyTagline?: string;
  onSaveAssets: (
    nextSignatureUrl: string | undefined,
    nextStampUrl: string | undefined,
    notice?: string
  ) => void;
  compact?: boolean;
}

/**
 * Crops excess transparent border around drawn strokes so the signature/stamp
 * sits naturally and sharply inside any PDF footer slot without tiny margins.
 */
function exportTrimmedCanvasPng(
  sourceCanvas: HTMLCanvasElement,
  targetMaxDim: number = 440
): string | undefined {
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return undefined;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const pixels = ctx.getImageData(0, 0, w, h).data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOffset = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (pixels[rowOffset + x * 4 + 3] > 6) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return undefined;

  const pad = 14;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);

  const scale = Math.min(1, targetMaxDim / Math.max(sw, sh));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(sw * scale));
  out.height = Math.max(1, Math.round(sh * scale));
  const oCtx = out.getContext('2d');
  if (!oCtx) return sourceCanvas.toDataURL('image/png');
  oCtx.clearRect(0, 0, out.width, out.height);
  oCtx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

function drawStrokesToCanvas(
  canvas: HTMLCanvasElement,
  logicalW: number,
  logicalH: number,
  strokes: InkStroke[],
  activeStroke: InkStroke | null
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(logicalW * dpr);
  const targetH = Math.round(logicalH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, logicalW, logicalH);

  const list = activeStroke ? [...strokes, activeStroke] : strokes;
  for (const stroke of list) {
    if (stroke.points.length === 0) continue;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x, stroke.points[0].y, stroke.width * 0.55, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length - 1; i++) {
      const mx = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
      const my = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
      ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, mx, my);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
  ctx.restore();
}

function renderCurvedRingText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  radius: number,
  topHalf: boolean
) {
  const clean = text.trim();
  if (!clean) return;
  const chars = Array.from(clean);
  const maxArc = Math.PI * 0.78;
  const stepAngle = Math.min(0.17, maxArc / Math.max(chars.length, 1));
  const totalSpan = stepAngle * (chars.length - 1);

  ctx.save();
  for (let i = 0; i < chars.length; i++) {
    const offset = -totalSpan / 2 + i * stepAngle;
    const angle = topHalf ? -Math.PI / 2 + offset : Math.PI / 2 - offset;
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.rotate(topHalf ? angle + Math.PI / 2 : angle - Math.PI / 2);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function renderRubberStampCanvas(
  canvas: HTMLCanvasElement,
  opts: {
    shape: StampShape;
    inkColor: string;
    topText: string;
    bottomText: string;
    centerText: string;
    showSubBadge: boolean;
  }
) {
  const w = opts.shape === 'rectangle' ? 420 : opts.shape === 'oval' ? 420 : 360;
  const h = opts.shape === 'rectangle' ? 210 : opts.shape === 'oval' ? 270 : 360;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, w, h);
  ctx.save();

  // Authentic slightly weathered rubber-stamp ink transparency
  ctx.globalAlpha = 0.92;
  ctx.strokeStyle = opts.inkColor;
  ctx.fillStyle = opts.inkColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const cx = w / 2;
  const cy = h / 2;

  if (opts.shape === 'circle') {
    const outerR = 160;
    const innerR = 112;

    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - 8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // Side stars
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('★', cx - (outerR + innerR) / 2, cy);
    ctx.fillText('★', cx + (outerR + innerR) / 2, cy);

    // Top & bottom curved ring text
    const ringR = (outerR + innerR) / 2 - 2;
    ctx.font = '700 21px "Plus Jakarta Sans", Arial, sans-serif';
    renderCurvedRingText(ctx, (opts.topText || 'FALCON ROD MAKER').toUpperCase(), cx, cy, ringR, true);

    ctx.font = '600 17px "Plus Jakarta Sans", Arial, sans-serif';
    renderCurvedRingText(ctx, (opts.bottomText || 'GUJRAT · PAKISTAN').toUpperCase(), cx, cy, ringR, false);

    // Center stamp plaque lines
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 86, cy - 26);
    ctx.lineTo(cx + 86, cy - 26);
    ctx.moveTo(cx - 86, cy + 26);
    ctx.lineTo(cx + 86, cy + 26);
    ctx.stroke();

    const mainCenter = (opts.centerText || 'CERTIFIED').toUpperCase();
    const cFontSize = mainCenter.length > 10 ? 22 : 28;
    ctx.font = `800 ${cFontSize}px "IBM Plex Mono", monospace`;
    ctx.fillText(mainCenter, cx, cy - (opts.showSubBadge ? 4 : 0), 178);

    if (opts.showSubBadge) {
      ctx.font = '700 12px "IBM Plex Mono", monospace';
      ctx.fillText('ORDER VERIFIED', cx, cy + 44, 150);
    }
  } else if (opts.shape === 'oval') {
    const rxOuter = 190;
    const ryOuter = 116;

    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rxOuter, ryOuter, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rxOuter - 8, ryOuter - 8, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rxOuter - 40, ryOuter - 40, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = '700 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText((opts.topText || 'FALCON ROD MAKER').toUpperCase(), cx, cy - 58, 280);

    ctx.font = '800 28px "IBM Plex Mono", monospace';
    ctx.fillText((opts.centerText || 'CERTIFIED').toUpperCase(), cx, cy, 240);

    ctx.font = '600 14px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText((opts.bottomText || 'GUJRAT · PAKISTAN').toUpperCase(), cx, cy + 58, 250);
  } else {
    // Rectangular double-border official workshop stamp
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.lineWidth = 2;
    ctx.strokeRect(19, 19, w - 38, h - 38);

    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(28, 68);
    ctx.lineTo(w - 28, 68);
    ctx.moveTo(28, h - 62);
    ctx.lineTo(w - 28, h - 62);
    ctx.stroke();

    ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText((opts.topText || 'FALCON ROD MAKER').toUpperCase(), cx, 44, w - 64);

    const mainCenter = (opts.centerText || 'CERTIFIED').toUpperCase();
    ctx.font = `800 ${mainCenter.length > 11 ? 26 : 32}px "IBM Plex Mono", monospace`;
    ctx.fillText(mainCenter, cx, cy + 2, w - 64);

    ctx.font = '600 14px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(
      (opts.showSubBadge ? `${opts.bottomText || 'GUJRAT'} · VERIFIED` : opts.bottomText || 'GUJRAT · PAKISTAN').toUpperCase(),
      cx,
      h - 40,
      w - 64
    );
  }

  ctx.restore();
}

export const OfficialCertificationStudio: React.FC<OfficialCertificationStudioProps> = ({
  signatureUrl,
  stampUrl,
  companyName,
  companyTagline,
  onSaveAssets,
  compact = false
}) => {
  // Signature pad state
  const [sigMode, setSigMode] = useState<SignatureInputMode>('draw');
  const [sigInk, setSigInk] = useState<string>('#0f172a');
  const [sigWidth, setSigWidth] = useState<number>(3.2);
  const [sigHasStrokes, setSigHasStrokes] = useState(false);
  const [sigBusy, setSigBusy] = useState(false);
  const [removeBgOnUpload, setRemoveBgOnUpload] = useState(true);
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const sigStrokesRef = useRef<InkStroke[]>([]);
  const sigActiveStrokeRef = useRef<InkStroke | null>(null);
  const sigDrawingRef = useRef(false);

  // Stamp studio state
  const [stampMode, setStampMode] = useState<StampInputMode>('designer');
  const [stampInk, setStampInk] = useState<string>('#1d4ed8');
  const [stampWidth, setStampWidth] = useState<number>(3.2);
  const [stampHasStrokes, setStampHasStrokes] = useState(false);
  const [stampShape, setStampShape] = useState<StampShape>('circle');
  const [stampTopText, setStampTopText] = useState<string>(() => (companyName || 'FALCON ROD MAKER').toUpperCase());
  const [stampBottomText, setStampBottomText] = useState<string>(() => {
    const clean = (companyTagline || 'Gujrat · Pakistan').split('—')[0].trim();
    return clean.slice(0, 26).toUpperCase();
  });
  const [stampCenterText, setStampCenterText] = useState<string>('CERTIFIED');
  const [stampShowSubBadge, setStampShowSubBadge] = useState<boolean>(true);
  const [stampGuide, setStampGuide] = useState<'circle' | 'rect' | 'none'>('circle');
  const [stampBusy, setStampBusy] = useState(false);

  const stampDrawCanvasRef = useRef<HTMLCanvasElement>(null);
  const stampDesignCanvasRef = useRef<HTMLCanvasElement>(null);
  const stampStrokesRef = useRef<InkStroke[]>([]);
  const stampActiveStrokeRef = useRef<InkStroke | null>(null);
  const stampDrawingRef = useRef(false);

  const SIG_W = 440;
  const SIG_H = compact ? 132 : 156;
  const STAMP_DRAW_W = 360;
  const STAMP_DRAW_H = compact ? 170 : 196;

  useEffect(() => {
    if (companyName && stampTopText === 'FALCON ROD MAKER') {
      setStampTopText(companyName.toUpperCase());
    }
  }, [companyName, stampTopText]);

  const redrawSig = useCallback(() => {
    if (!sigCanvasRef.current) return;
    drawStrokesToCanvas(
      sigCanvasRef.current,
      SIG_W,
      SIG_H,
      sigStrokesRef.current,
      sigActiveStrokeRef.current
    );
  }, [SIG_H]);

  const redrawStampDraw = useCallback(() => {
    if (!stampDrawCanvasRef.current) return;
    drawStrokesToCanvas(
      stampDrawCanvasRef.current,
      STAMP_DRAW_W,
      STAMP_DRAW_H,
      stampStrokesRef.current,
      stampActiveStrokeRef.current
    );
  }, [STAMP_DRAW_H]);

  useEffect(() => {
    if (sigMode === 'draw') redrawSig();
  }, [sigMode, redrawSig]);

  useEffect(() => {
    if (stampMode === 'draw') redrawStampDraw();
  }, [stampMode, redrawStampDraw]);

  useEffect(() => {
    if (stampMode === 'designer' && stampDesignCanvasRef.current) {
      renderRubberStampCanvas(stampDesignCanvasRef.current, {
        shape: stampShape,
        inkColor: stampInk,
        topText: stampTopText,
        bottomText: stampBottomText,
        centerText: stampCenterText,
        showSubBadge: stampShowSubBadge
      });
    }
  }, [
    stampMode,
    stampShape,
    stampInk,
    stampTopText,
    stampBottomText,
    stampCenterText,
    stampShowSubBadge
  ]);

  const getCanvasPoint = (
    e: React.PointerEvent<HTMLCanvasElement>,
    logicalW: number,
    logicalH: number
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(logicalW, ((e.clientX - rect.left) / Math.max(1, rect.width)) * logicalW)),
      y: Math.max(0, Math.min(logicalH, ((e.clientY - rect.top) / Math.max(1, rect.height)) * logicalH))
    };
  };

  // Signature Pointer Handlers
  const handleSigDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    sigDrawingRef.current = true;
    sigActiveStrokeRef.current = {
      color: sigInk,
      width: sigWidth,
      points: [getCanvasPoint(e, SIG_W, SIG_H)]
    };
    redrawSig();
  };

  const handleSigMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sigDrawingRef.current || !sigActiveStrokeRef.current) return;
    e.preventDefault();
    const pt = getCanvasPoint(e, SIG_W, SIG_H);
    const pts = sigActiveStrokeRef.current.points;
    const prev = pts[pts.length - 1];
    if ((pt.x - prev.x) ** 2 + (pt.y - prev.y) ** 2 < 1.5) return;
    pts.push(pt);
    redrawSig();
  };

  const handleSigUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sigDrawingRef.current) return;
    sigDrawingRef.current = false;
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {}
    }
    if (sigActiveStrokeRef.current && sigActiveStrokeRef.current.points.length > 0) {
      sigStrokesRef.current = [...sigStrokesRef.current, sigActiveStrokeRef.current];
      sigActiveStrokeRef.current = null;
      setSigHasStrokes(sigStrokesRef.current.length > 0);
      redrawSig();
    }
  };

  const handleSaveDrawnSignature = () => {
    if (!sigCanvasRef.current || sigStrokesRef.current.length === 0) return;
    const png = exportTrimmedCanvasPng(sigCanvasRef.current, 460);
    if (!png) return;
    onSaveAssets(png, stampUrl, 'Drawn authorized signature saved for PDF & JPG certification.');
  };

  // Stamp Draw Pointer Handlers
  const handleStampDrawDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    stampDrawingRef.current = true;
    stampActiveStrokeRef.current = {
      color: stampInk,
      width: stampWidth,
      points: [getCanvasPoint(e, STAMP_DRAW_W, STAMP_DRAW_H)]
    };
    redrawStampDraw();
  };

  const handleStampDrawMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!stampDrawingRef.current || !stampActiveStrokeRef.current) return;
    e.preventDefault();
    const pt = getCanvasPoint(e, STAMP_DRAW_W, STAMP_DRAW_H);
    const pts = stampActiveStrokeRef.current.points;
    const prev = pts[pts.length - 1];
    if ((pt.x - prev.x) ** 2 + (pt.y - prev.y) ** 2 < 1.5) return;
    pts.push(pt);
    redrawStampDraw();
  };

  const handleStampDrawUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (!stampDrawingRef.current) return;
    stampDrawingRef.current = false;
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {}
    }
    if (stampActiveStrokeRef.current && stampActiveStrokeRef.current.points.length > 0) {
      stampStrokesRef.current = [...stampStrokesRef.current, stampActiveStrokeRef.current];
      stampActiveStrokeRef.current = null;
      setStampHasStrokes(stampStrokesRef.current.length > 0);
      redrawStampDraw();
    }
  };

  const handleSaveDrawnStamp = () => {
    if (!stampDrawCanvasRef.current || stampStrokesRef.current.length === 0) return;
    const png = exportTrimmedCanvasPng(stampDrawCanvasRef.current, 440);
    if (!png) return;
    onSaveAssets(signatureUrl, png, 'Drawn company stamp saved for PDF certification overlays.');
  };

  const handleApplyDesignedStamp = () => {
    if (!stampDesignCanvasRef.current) return;
    const png = stampDesignCanvasRef.current.toDataURL('image/png');
    onSaveAssets(signatureUrl, png, 'Custom company rubber stamp applied to all PDF exports.');
  };

  const handleFileUpload = async (
    kind: 'signature' | 'stamp',
    file: File | undefined
  ) => {
    if (!file) return;
    if (kind === 'signature') setSigBusy(true);
    else setStampBusy(true);
    try {
      const png = await normalizeSignatureImageFile(file, 480, {
        removeWhiteBg: removeBgOnUpload
      });
      if (kind === 'signature') {
        onSaveAssets(png, stampUrl, 'Uploaded authorized signature saved as transparent overlay.');
      } else {
        onSaveAssets(signatureUrl, png, 'Uploaded company stamp saved as transparent overlay.');
      }
    } catch (err) {
      console.warn('Signature/stamp file upload failed:', err);
    } finally {
      setSigBusy(false);
      setStampBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Shared Transparent Background Option for Scanned Uploads */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs">
        <span className="text-[var(--text-dim)]">
          Draw or upload transparent PNGs — overlaid cleanly over order &amp; ledger PDFs without white boxes.
        </span>
        <label className="flex items-center gap-2 cursor-pointer text-[var(--text)] font-medium whitespace-nowrap shrink-0">
          <input
            type="checkbox"
            checked={removeBgOnUpload}
            onChange={e => setRemoveBgOnUpload(e.target.checked)}
            className="rounded accent-amber-500"
          />
          <span>Remove white paper BG on upload</span>
        </label>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* ============================================================ */}
        {/* CARD 1: OFFICIAL SIGNATURE (DRAW OR UPLOAD)                  */}
        {/* ============================================================ */}
        <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PenTool size={15} className="text-[var(--yellow)]" />
                <span className="text-xs font-bold text-[var(--text)]">Official Authorized Signature</span>
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[11px]">
                <button
                  type="button"
                  onClick={() => setSigMode('draw')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                    sigMode === 'draw'
                      ? 'bg-amber-500 text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Draw Pad
                </button>
                <button
                  type="button"
                  onClick={() => setSigMode('upload')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                    sigMode === 'upload'
                      ? 'bg-amber-500 text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Upload Image
                </button>
              </div>
            </div>

            {sigMode === 'draw' ? (
              <div className="space-y-2.5">
                {/* Ink & Stroke Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-dim)]">Ink:</span>
                    {INK_COLORS.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSigInk(c.hex)}
                        title={c.label}
                        className={`w-5 h-5 rounded-full border-2 transition cursor-pointer ${
                          sigInk === c.hex ? 'border-amber-400 scale-110' : 'border-slate-500/50'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1">
                    {PEN_WIDTHS.map(w => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setSigWidth(w.px)}
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono transition cursor-pointer ${
                          sigWidth === w.px
                            ? 'border-amber-500 bg-amber-500/15 text-[var(--text)] font-bold'
                            : 'border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Drawing Surface */}
                <div className="relative rounded-lg border border-dashed border-slate-400 bg-white overflow-hidden shadow-inner">
                  <canvas
                    ref={sigCanvasRef}
                    onPointerDown={handleSigDown}
                    onPointerMove={handleSigMove}
                    onPointerUp={handleSigUp}
                    onPointerCancel={handleSigUp}
                    className="w-full block touch-none cursor-crosshair select-none"
                    style={{ aspectRatio: `${SIG_W} / ${SIG_H}` }}
                    aria-label="Draw official company signature"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-5 bottom-4 border-b border-slate-300"
                  />
                  {!sigHasStrokes && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-slate-400 text-xs font-mono">
                      Sign freely here using mouse, stylus, or finger
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!sigHasStrokes}
                      onClick={() => {
                        sigStrokesRef.current = sigStrokesRef.current.slice(0, -1);
                        setSigHasStrokes(sigStrokesRef.current.length > 0);
                        redrawSig();
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-40 cursor-pointer flex items-center gap-1"
                    >
                      <RotateCcw size={12} />
                      <span>Undo</span>
                    </button>
                    <button
                      type="button"
                      disabled={!sigHasStrokes}
                      onClick={() => {
                        sigStrokesRef.current = [];
                        sigActiveStrokeRef.current = null;
                        setSigHasStrokes(false);
                        redrawSig();
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-xs text-[var(--text-dim)] hover:text-rose-400 disabled:opacity-40 cursor-pointer flex items-center gap-1"
                    >
                      <Trash2 size={12} />
                      <span>Clear</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!sigHasStrokes}
                    onClick={handleSaveDrawnSignature}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1.5 transition"
                  >
                    <Check size={13} />
                    <span>Save Drawn Signature</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 border-dashed border-[var(--steel-line)] hover:border-amber-500 bg-[var(--panel)] cursor-pointer transition text-center">
                  <Upload size={20} className="text-[var(--yellow)]" />
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {sigBusy ? 'Processing transparent PNG...' : 'Click to upload signature PNG / JPG / SVG'}
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)]">
                    Auto-resized to 480px PNG{removeBgOnUpload ? ' with white background stripped' : ''}
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      handleFileUpload('signature', e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Saved Signature Preview Strip */}
          <div className="pt-2 border-t border-[var(--steel-line)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-24 h-12 rounded-md bg-white border border-slate-300 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                {signatureUrl ? (
                  <img
                    src={signatureUrl}
                    alt="Active Authorized Signature"
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-[10px] text-slate-400 italic">Not set</span>
                )}
              </div>
              <div className="min-w-0 text-xs">
                <div className="font-semibold text-[var(--text)] truncate">
                  {signatureUrl ? 'Active Signature Saved' : 'No Active Signature'}
                </div>
                <div className="text-[11px] text-[var(--text-dim)] truncate">
                  Synced to PDF &amp; JPG exports
                </div>
              </div>
            </div>
            {signatureUrl && (
              <button
                type="button"
                onClick={() => onSaveAssets(undefined, stampUrl, 'Authorized signature removed.')}
                className="px-2.5 py-1.5 rounded-lg border border-rose-500/35 text-rose-400 hover:bg-rose-500/10 text-xs font-semibold shrink-0 cursor-pointer"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        {/* ============================================================ */}
        {/* CARD 2: COMPANY STAMP / SEAL (DESIGN, DRAW OR UPLOAD)        */}
        {/* ============================================================ */}
        <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Stamp size={15} className="text-[var(--yellow)]" />
                <span className="text-xs font-bold text-[var(--text)]">Company Stamp / Seal</span>
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[11px]">
                <button
                  type="button"
                  onClick={() => setStampMode('designer')}
                  className={`px-2 py-1 rounded-md font-semibold transition cursor-pointer ${
                    stampMode === 'designer'
                      ? 'bg-amber-500 text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Stamp Maker
                </button>
                <button
                  type="button"
                  onClick={() => setStampMode('draw')}
                  className={`px-2 py-1 rounded-md font-semibold transition cursor-pointer ${
                    stampMode === 'draw'
                      ? 'bg-amber-500 text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Draw Stamp
                </button>
                <button
                  type="button"
                  onClick={() => setStampMode('upload')}
                  className={`px-2 py-1 rounded-md font-semibold transition cursor-pointer ${
                    stampMode === 'upload'
                      ? 'bg-amber-500 text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Upload
                </button>
              </div>
            </div>

            {stampMode === 'designer' && (
              <div className="space-y-2.5">
                {/* Shape & Ink */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'circle', label: 'Circle' },
                        { id: 'oval', label: 'Oval' },
                        { id: 'rectangle', label: 'Box' }
                      ] as const
                    ).map(s => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setStampShape(s.id)}
                        className={`px-2 py-1 rounded border font-semibold transition cursor-pointer ${
                          stampShape === s.id
                            ? 'border-amber-500 bg-amber-500/15 text-[var(--text)]'
                            : 'border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-dim)]">Ink:</span>
                    {INK_COLORS.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setStampInk(c.hex)}
                        title={c.label}
                        className={`w-5 h-5 rounded-full border-2 transition cursor-pointer ${
                          stampInk === c.hex ? 'border-amber-400 scale-110' : 'border-slate-500/50'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* Live Stamp Canvas + Text Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-[136px_minmax(0,1fr)] gap-3 items-center">
                  <div className="h-[136px] rounded-xl bg-white border border-slate-300 flex items-center justify-center p-2 shadow-inner overflow-hidden">
                    <canvas
                      ref={stampDesignCanvasRef}
                      className="max-h-full max-w-full object-contain"
                      aria-label="Live custom rubber stamp preview"
                    />
                  </div>

                  <div className="space-y-2 text-xs">
                    <input
                      type="text"
                      value={stampTopText}
                      onChange={e => setStampTopText(e.target.value)}
                      placeholder="Workshop / Company Name"
                      className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="text"
                      value={stampBottomText}
                      onChange={e => setStampBottomText(e.target.value)}
                      placeholder="City / Tagline (e.g. Gujrat · Pakistan)"
                      className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-amber-500"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={stampCenterText}
                        onChange={e => setStampCenterText(e.target.value)}
                        placeholder="Center label (CERTIFIED)"
                        className="flex-1 min-w-0 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[var(--text)] focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {STAMP_LABELS.map(lbl => (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() => setStampCenterText(lbl)}
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-mono cursor-pointer ${
                            stampCenterText.toUpperCase() === lbl
                              ? 'border-amber-500 bg-amber-500/15 text-[var(--text)] font-bold'
                              : 'border-[var(--steel-line)] text-[var(--text-dim)]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-[11px] text-[var(--text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stampShowSubBadge}
                      onChange={e => setStampShowSubBadge(e.target.checked)}
                      className="rounded accent-amber-500"
                    />
                    <span>Include VERIFIED line</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleApplyDesignedStamp}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold cursor-pointer flex items-center gap-1.5 transition"
                  >
                    <Sparkles size={13} />
                    <span>Apply Custom Stamp</span>
                  </button>
                </div>
              </div>
            )}

            {stampMode === 'draw' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-dim)]">Ink:</span>
                    {INK_COLORS.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setStampInk(c.hex)}
                        title={c.label}
                        className={`w-5 h-5 rounded-full border-2 transition cursor-pointer ${
                          stampInk === c.hex ? 'border-amber-400 scale-110' : 'border-slate-500/50'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'circle', label: 'Circle Guide' },
                        { id: 'rect', label: 'Box Guide' },
                        { id: 'none', label: 'No Guide' }
                      ] as const
                    ).map(g => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setStampGuide(g.id)}
                        className={`px-2 py-0.5 rounded border text-[10px] transition cursor-pointer ${
                          stampGuide === g.id
                            ? 'border-amber-500 bg-amber-500/15 text-[var(--text)] font-bold'
                            : 'border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative rounded-lg border border-dashed border-slate-400 bg-white overflow-hidden shadow-inner">
                  <canvas
                    ref={stampDrawCanvasRef}
                    onPointerDown={handleStampDrawDown}
                    onPointerMove={handleStampDrawMove}
                    onPointerUp={handleStampDrawUp}
                    onPointerCancel={handleStampDrawUp}
                    className="w-full block touch-none cursor-crosshair select-none"
                    style={{ aspectRatio: `${STAMP_DRAW_W} / ${STAMP_DRAW_H}` }}
                    aria-label="Draw custom company stamp"
                  />
                  {stampGuide === 'circle' && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 flex items-center justify-center"
                    >
                      <div className="w-32 h-32 rounded-full border-2 border-dashed border-slate-300" />
                    </div>
                  )}
                  {stampGuide === 'rect' && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-4 rounded border-2 border-dashed border-slate-300"
                    />
                  )}
                  {!stampHasStrokes && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-slate-400 text-xs font-mono text-center px-4">
                      Draw custom seal, emblem, or monogram here
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!stampHasStrokes}
                      onClick={() => {
                        stampStrokesRef.current = stampStrokesRef.current.slice(0, -1);
                        setStampHasStrokes(stampStrokesRef.current.length > 0);
                        redrawStampDraw();
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-40 cursor-pointer flex items-center gap-1"
                    >
                      <RotateCcw size={12} />
                      <span>Undo</span>
                    </button>
                    <button
                      type="button"
                      disabled={!stampHasStrokes}
                      onClick={() => {
                        stampStrokesRef.current = [];
                        stampActiveStrokeRef.current = null;
                        setStampHasStrokes(false);
                        redrawStampDraw();
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-xs text-[var(--text-dim)] hover:text-rose-400 disabled:opacity-40 cursor-pointer flex items-center gap-1"
                    >
                      <Trash2 size={12} />
                      <span>Clear</span>
                    </button>
                    <select
                      value={stampWidth}
                      onChange={e => setStampWidth(Number(e.target.value))}
                      aria-label="Stamp stroke width"
                      className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1 text-[11px] text-[var(--text)]"
                    >
                      {PEN_WIDTHS.map(w => (
                        <option key={w.id} value={w.px}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={!stampHasStrokes}
                    onClick={handleSaveDrawnStamp}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1.5 transition"
                  >
                    <Check size={13} />
                    <span>Save Drawn Stamp</span>
                  </button>
                </div>
              </div>
            )}

            {stampMode === 'upload' && (
              <div className="space-y-3">
                <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 border-dashed border-[var(--steel-line)] hover:border-amber-500 bg-[var(--panel)] cursor-pointer transition text-center">
                  <Upload size={20} className="text-[var(--yellow)]" />
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {stampBusy ? 'Processing transparent PNG...' : 'Click to upload company stamp PNG / JPG / SVG'}
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)]">
                    Auto-resized to 480px PNG{removeBgOnUpload ? ' with white paper BG removed' : ''}
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      handleFileUpload('stamp', e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Saved Stamp Preview Strip */}
          <div className="pt-2 border-t border-[var(--steel-line)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-16 h-12 rounded-md bg-white border border-slate-300 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                {stampUrl ? (
                  <img
                    src={stampUrl}
                    alt="Active Official Company Stamp"
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-[10px] text-slate-400 italic">Not set</span>
                )}
              </div>
              <div className="min-w-0 text-xs">
                <div className="font-semibold text-[var(--text)] truncate">
                  {stampUrl ? 'Active Company Stamp Saved' : 'No Active Stamp'}
                </div>
                <div className="text-[11px] text-[var(--text-dim)] truncate">
                  Overlaid cleanly on exported PDFs
                </div>
              </div>
            </div>
            {stampUrl && (
              <button
                type="button"
                onClick={() => onSaveAssets(signatureUrl, undefined, 'Company stamp removed.')}
                className="px-2.5 py-1.5 rounded-lg border border-rose-500/35 text-rose-400 hover:bg-rose-500/10 text-xs font-semibold shrink-0 cursor-pointer"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
