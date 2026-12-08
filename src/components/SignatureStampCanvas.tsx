import React, { useRef, useState, useEffect } from 'react';
import { Move } from 'lucide-react';
import { ExportDocumentConfig, ExportMediaPlacement } from '../types';
import {
  DEFAULT_SIGNATURE_PLACEMENT,
  DEFAULT_STAMP_PLACEMENT
} from '../utils/exportSettingsHelper';
import { getAppBaseOrigin, getQrVectorData } from '../utils/qrCodeHelper';

export type ActiveMediaLayer = 'signature' | 'stamp' | null;

interface SignatureStampCanvasProps {
  mode: 'mini' | 'studio';
  config: ExportDocumentConfig;
  signatureUrl?: string;
  stampUrl?: string;
  companyName: string;
  selectedLayer: ActiveMediaLayer;
  onSelectLayer: (layer: ActiveMediaLayer) => void;
  onChangePlacement: (layer: 'signature' | 'stamp', next: ExportMediaPlacement) => void;
}

interface DragState {
  layer: 'signature' | 'stamp';
  action: 'move' | 'resize';
  startClientX: number;
  startClientY: number;
  origin: ExportMediaPlacement;
}

const clampPlacement = (next: ExportMediaPlacement): ExportMediaPlacement => {
  const wPct = Math.max(8, Math.min(68, next.wPct));
  const hPct = Math.max(18, Math.min(92, next.hPct));
  const xPct = Math.max(0, Math.min(100 - wPct, next.xPct));
  const yPct = Math.max(0, Math.min(100 - hPct, next.yPct));
  return {
    xPct: Math.round(xPct * 10) / 10,
    yPct: Math.round(yPct * 10) / 10,
    wPct: Math.round(wPct * 10) / 10,
    hPct: Math.round(hPct * 10) / 10
  };
};

export const SignatureStampCanvas: React.FC<SignatureStampCanvasProps> = ({
  mode,
  config,
  signatureUrl,
  stampUrl,
  companyName,
  selectedLayer,
  onSelectLayer,
  onChangePlacement
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [brokenImages, setBrokenImages] = useState<{ sig?: boolean; stamp?: boolean }>({});

  useEffect(() => {
    setBrokenImages({});
  }, [signatureUrl, stampUrl]);

  const sigPlacement = config.signaturePlacement || DEFAULT_SIGNATURE_PLACEMENT;
  const stampPlacement = config.stampPlacement || DEFAULT_STAMP_PLACEMENT;

  const showStamp = config.showOfficialStamp !== false && Boolean(stampUrl) && !brokenImages.stamp;
  const showSignature = config.showOfficialSignature !== false && Boolean(signatureUrl) && !brokenImages.sig;
  const showQr = config.showQrCode !== false;
  const showBaseline = config.showSignatureLine || showSignature || showStamp;

  useEffect(() => {
    if (!dragState) return;

    const handlePointerMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxPct = ((e.clientX - dragState.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - dragState.startClientY) / rect.height) * 100;

      if (dragState.action === 'move') {
        onChangePlacement(
          dragState.layer,
          clampPlacement({
            ...dragState.origin,
            xPct: dragState.origin.xPct + dxPct,
            yPct: dragState.origin.yPct + dyPct
          })
        );
      } else {
        onChangePlacement(
          dragState.layer,
          clampPlacement({
            ...dragState.origin,
            wPct: dragState.origin.wPct + dxPct,
            hPct: dragState.origin.hPct + dyPct
          })
        );
      }
    };

    const handlePointerUp = () => {
      setDragState(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [dragState, onChangePlacement]);

  const startDrag = (
    e: React.PointerEvent,
    layer: 'signature' | 'stamp',
    action: 'move' | 'resize'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    onSelectLayer(layer);
    const origin = layer === 'signature' ? sigPlacement : stampPlacement;
    setDragState({
      layer,
      action,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origin: { ...origin }
    });
  };

  const handleLayerKeyDown = (
    e: React.KeyboardEvent,
    layer: 'signature' | 'stamp',
    placement: ExportMediaPlacement
  ) => {
    const step = e.shiftKey ? 4 : 1;
    let next: ExportMediaPlacement | null = null;
    if (e.key === 'ArrowLeft') next = { ...placement, xPct: placement.xPct - step };
    if (e.key === 'ArrowRight') next = { ...placement, xPct: placement.xPct + step };
    if (e.key === 'ArrowUp') next = { ...placement, yPct: placement.yPct - step };
    if (e.key === 'ArrowDown') next = { ...placement, yPct: placement.yPct + step };
    if (e.key === '+' || e.key === '=') {
      next = { ...placement, wPct: placement.wPct + 2, hPct: placement.hPct + 4 };
    }
    if (e.key === '-' || e.key === '_') {
      next = { ...placement, wPct: placement.wPct - 2, hPct: placement.hPct - 4 };
    }
    if (next) {
      e.preventDefault();
      onChangePlacement(layer, clampPlacement(next));
    }
  };

  const previewQr = showQr ? getQrVectorData(getAppBaseOrigin(), 2) : null;
  const isMini = mode === 'mini';

  const renderInteractiveMedia = (
    layer: 'signature' | 'stamp',
    src: string,
    placement: ExportMediaPlacement,
    label: string
  ) => {
    const isSelected = selectedLayer === layer;
    const isDraggingThis = dragState?.layer === layer;

    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={`${label} — drag to reposition or drag corner handle to resize`}
        onPointerDown={e => startDrag(e, layer, 'move')}
        onKeyDown={e => handleLayerKeyDown(e, layer, placement)}
        onClick={e => {
          e.stopPropagation();
          onSelectLayer(layer);
        }}
        className={`absolute touch-none select-none cursor-grab active:cursor-grabbing rounded transition-shadow focus:outline-none ${
          isSelected || isDraggingThis
            ? 'ring-2 ring-amber-500 bg-amber-500/5 shadow-sm z-20'
            : 'hover:ring-1 hover:ring-amber-400/80 z-10'
        }`}
        style={{
          left: `${placement.xPct}%`,
          top: `${placement.yPct}%`,
          width: `${placement.wPct}%`,
          height: `${placement.hPct}%`
        }}
      >
        <img
          src={src}
          alt={label}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() =>
            setBrokenImages(prev => ({
              ...prev,
              [layer === 'signature' ? 'sig' : 'stamp']: true
            }))
          }
          className="w-full h-full object-contain pointer-events-none select-none"
        />

        {(isSelected || !isMini) && (
          <span
            className={`absolute -top-4 left-0 flex items-center gap-1 px-1 py-0.5 rounded bg-slate-900/90 text-amber-300 font-mono leading-none pointer-events-none whitespace-nowrap ${
              isMini ? 'text-[7px]' : 'text-[9px]'
            } ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
          >
            <Move size={isMini ? 7 : 9} />
            <span>{layer === 'signature' ? 'Sign' : 'Stamp'}</span>
          </span>
        )}

        {/* Bottom-Right Resize Grip Handle */}
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Resize ${label}`}
          title={`Drag to resize ${label}`}
          onPointerDown={e => startDrag(e, layer, 'resize')}
          className={`absolute -right-1.5 -bottom-1.5 flex items-center justify-center touch-none cursor-nwse-resize transition-opacity ${
            isMini ? 'w-4 h-4' : 'w-6 h-6'
          } ${isSelected || isDraggingThis ? 'opacity-100' : 'opacity-70 hover:opacity-100'}`}
        >
          <span
            className={`block rounded-xs border border-slate-900 shadow-sm ${
              isSelected ? 'bg-amber-400' : 'bg-amber-500/85'
            } ${isMini ? 'w-2 h-2' : 'w-3 h-3'}`}
          />
        </button>
      </div>
    );
  };

  return (
    <div
      ref={stageRef}
      onClick={() => onSelectLayer(null)}
      className={`relative w-full select-none overflow-hidden bg-white ${
        isMini
          ? 'mt-2.5 pt-1.5 border-t border-slate-200 h-[66px]'
          : 'rounded-lg border border-slate-300 shadow-inner h-[176px] sm:h-[196px]'
      }`}
    >
      {/* Subtle Paper Top Band in Studio Mode */}
      {!isMini && (
        <div
          className="absolute inset-x-0 top-0 h-1.5 pointer-events-none opacity-90"
          style={{ backgroundColor: config.accentColor }}
        />
      )}

      {/* Subtle Placement Grid while Dragging or in Studio Mode */}
      {(!isMini || dragState) && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.14) 1px, transparent 1px)',
            backgroundSize: isMini ? '16px 16px' : '24px 24px'
          }}
        />
      )}

      {/* Active Drag Center & Baseline Alignment Guides */}
      {dragState && (
        <>
          <div className="absolute inset-y-0 left-1/2 border-l border-dashed border-amber-400/60 pointer-events-none" />
          <div
            className="absolute inset-x-0 border-t border-dashed border-amber-400/70 pointer-events-none"
            style={{ top: '70%' }}
          />
        </>
      )}

      {/* Left QR Verification Reference Block */}
      {previewQr && (
        <div
          className={`absolute left-1.5 flex items-center gap-1.5 pointer-events-none ${
            isMini ? 'bottom-1.5' : 'bottom-3 left-3 bg-slate-50/90 border border-slate-200 rounded-md px-2 py-1.5'
          }`}
        >
          <svg
            viewBox={previewQr.viewBox}
            width={isMini ? 26 : 52}
            height={isMini ? 26 : 52}
            shapeRendering="crispEdges"
            className="border border-slate-200 rounded-xs shrink-0 bg-white"
          >
            <rect width={previewQr.totalSize} height={previewQr.totalSize} fill="#ffffff" />
            <path d={previewQr.pathD} fill="#000000" />
          </svg>
          <div className="leading-tight">
            <div className={`${isMini ? 'text-[6px]' : 'text-[9px]'} font-bold uppercase text-slate-700`}>
              QR Verify
            </div>
            {!isMini && (
              <div className="text-[8px] text-slate-500 max-w-[110px] truncate">
                {companyName || 'Falcon Rod Maker'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Signatory Baseline Reference (Right Side) */}
      {showBaseline && (
        <div
          className={`absolute pointer-events-none text-center ${
            isMini ? 'right-1.5 bottom-1 w-[46%]' : 'right-4 bottom-3 w-[44%]'
          }`}
        >
          {config.showSignatureLine !== false && (
            <div className="w-full border-t border-dashed border-slate-400" />
          )}
          <div
            className={`${
              isMini ? 'text-[6.5px] mt-0.5' : 'text-[10px] mt-1 font-medium'
            } text-slate-500 whitespace-nowrap truncate`}
          >
            {config.certificationLabel || 'Authorized Signature & Stamp'}
          </div>
        </div>
      )}

      {/* Empty Hint inside Studio Canvas when neither image exists yet */}
      {!isMini && !showSignature && !showStamp && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-6 text-center">
          <p className="text-xs text-slate-400">
            Upload a signature or official stamp image above to position and resize it directly on this document sheet.
          </p>
        </div>
      )}

      {/* Draggable & Resizable Signature Layer */}
      {showSignature &&
        signatureUrl &&
        renderInteractiveMedia('signature', signatureUrl, sigPlacement, 'Authorized Signature')}

      {/* Draggable & Resizable Official Stamp Layer */}
      {showStamp &&
        stampUrl &&
        renderInteractiveMedia('stamp', stampUrl, stampPlacement, 'Official Rubber Stamp')}
    </div>
  );
};
