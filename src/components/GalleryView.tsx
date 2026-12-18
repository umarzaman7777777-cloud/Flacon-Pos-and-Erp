import React, { useState, useEffect, useMemo } from 'react';
import {
  Images,
  Package,
  Layers,
  Sparkles,
  Search,
  ShoppingCart,
  Check,
  Eye,
  FileText,
  Printer,
  Sliders,
  Scale,
  Ruler,
  Plus,
  Compass,
  Download,
  Trash2,
  FileSpreadsheet,
  Image as ImageIcon,
  Filter,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Wrench,
  Share2,
  Maximize2,
  SlidersHorizontal,
  Save,
  FileDown,
  Settings2,
  Shield,
  Circle,
  X,
  ArrowRight,
  GitCompare,
  CheckSquare,
  Square,
  LayoutGrid,
  Table2,
  Copy,
  Calendar,
  Database,
  Calculator,
  RotateCcw,
  Box,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Phone,
  Send,
  Settings,
  Edit2,
  ArrowLeft
} from 'lucide-react';
import { Product, AppLanguage, RecipeItem, ExportedItem, RodBlueprintSpecs } from '../types';
import { DesignBlueprintStudio, RodBlueprintSvgOverlay } from './DesignBlueprintStudio';
import { Rod3DViewer } from './Rod3DViewer';
import { TRANSLATIONS } from '../utils/i18n';
import {
  fmt,
  parseDiameterToInches,
  formatDiameterMm,
  STANDARD_DIAMETER_OPTIONS,
  computeRodSpecsWeightKg,
  resolveProductWeightKg,
  formatWeightKg,
  getGaugeWallMm,
  normalizeClampType,
  formatClampTypeLabel,
  downloadCSV,
  exportTablePDF,
  downloadJSON
} from '../utils/helpers';
import { exportRodBlueprintPDF } from '../utils/blueprintPdfExport';
import {
  getExportedItems,
  loadExportedItems,
  deleteExportedItem,
  clearAllExportedItems,
  subscribeToExports,
  exportBlueprintJPG,
  exportSingleTransactionJPG
} from '../utils/exportManager';
import { triggerUniversalDownload, shareExportFile } from '../utils/universalDownloader';
import { getAllExportsFromIndexedDb } from '../utils/exportDb';
import { triggerHaptic } from '../utils/haptics';
import { triggerDirectPrint } from '../utils/printPortal';
import {
  DEFAULT_PRODUCT_SMS_PRESETS,
  SMS_CUSTOMER_TYPES,
  ProductSmsAvailabilityPreset,
  formatProductSpecSmsMessage,
  renderProductSmsPresetMessage,
  formatSmsRecipient,
  shareCustomTextViaSms
} from '../utils/smsShare';
import { formatWhatsAppPhone } from '../utils/whatsappShare';

interface GalleryViewProps {
  products: Product[];
  language: AppLanguage;
  companyName: string;
  initialTab?: 'catalog' | 'custom_designer' | 'exports';
  onAddToCart: (product: Product, color?: string, size?: string, initialQty?: number) => void;
  onNavigateToPos?: () => void;
  onSaveProduct?: (product: Product) => void;
  onDeleteProduct?: (id: number) => void;
  onOpenTaxReportModal?: () => void;
}

type GallerySortKey =
  | 'name'
  | 'price_asc'
  | 'price_desc'
  | 'weight_asc'
  | 'weight_desc'
  | 'rate_per_kg_asc'
  | 'length_asc'
  | 'length_desc';
type GalleryFinishFilter = 'all' | 'painted' | 'raw';
type GalleryWeightBand = 'all' | 'light' | 'medium' | 'heavy';
type ExportSortKey = 'newest' | 'oldest' | 'amount_desc' | 'title';

const CATALOG_COLOR_CHOICES = [
  'Matt Black',
  'Shine Black',
  'Pure White',
  'Off-White',
  'Smoke Grey',
  'Silver',
  'Golden',
  'None (Without Colour / Raw)'
];

const CATALOG_SIZE_CHOICES = ['12 inch', '18 inch', '20 inch', '24 inch', '30 inch', '36 inch', '48 inch', '60 inch'];
const CATALOG_GAUGE_CHOICES = ['14 Gauge', '16 Gauge', '18 Gauge', '20 Gauge', '22 Gauge'];

function isRawFinish(color?: string): boolean {
  if (!color) return true;
  const c = color.toLowerCase();
  return c.includes('none') || c.includes('without') || c.includes('raw') || c.includes('unpainted');
}

function normalizeSizeDimension(rawSize?: string): string | null {
  const trimmed = (rawSize || '').trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(\d+(?:\.\d+)?)/);
  if (match) return `${match[1]} inch`;
  return trimmed;
}

function extractLengthNumber(rawSize?: string): number {
  const match = (rawSize || '').match(/(\d+(?:\.\d+)?)/);
  return match ? parseFloat(match[1]) : 18;
}

function decodeArchiveText(dataUrl?: string): string {
  if (!dataUrl) return '';
  try {
    if (!dataUrl.startsWith('data:')) return dataUrl;
    if (dataUrl.includes(';base64,')) {
      const b64 = dataUrl.split(';base64,')[1] || '';
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder('utf-8').decode(bytes);
    }
    if (dataUrl.includes(',')) {
      return decodeURIComponent(dataUrl.split(',')[1] || '');
    }
  } catch (err) {
    console.warn('Failed to decode archive text:', err);
  }
  return '';
}

function parseCsvPreviewData(raw: string): { headers: string[]; rows: string[][]; footer?: string } {
  const clean = raw.replace(/^\ufeff/, '').trim();
  if (!clean) return { headers: [], rows: [] };
  const lines = clean.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };

  const parseLine = (line: string): string[] => {
    const result: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += char;
      }
    }
    result.push(cur.trim());
    return result;
  };

  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).map(parseLine);
  let footer: string | undefined;
  if (rows.length > 0 && rows[rows.length - 1].length === 1 && headers.length > 1) {
    footer = rows.pop()![0];
  }
  return { headers, rows, footer };
}

function parseFileSizeKb(item: ExportedItem): number {
  if (item.fileSize) {
    const m = item.fileSize.match(/([\d.]+)\s*(kb|mb|b)/i);
    if (m) {
      const val = parseFloat(m[1]) || 0;
      const unit = m[2].toLowerCase();
      if (unit === 'mb') return val * 1024;
      if (unit === 'b') return val / 1024;
      return val;
    }
  }
  if (item.dataUrl) {
    return Math.max(1, Math.round((item.dataUrl.length * 0.75) / 1024));
  }
  return 24;
}

function formatVaultStorage(totalKb: number): string {
  if (totalKb >= 1024) return `${(totalKb / 1024).toFixed(2)} MB`;
  return `${Math.round(totalKb)} KB`;
}

function escapeHtmlText(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Technical fan down rod SVG engineering visualizer component (dark drafting canvas)
const FanRodWireframe: React.FC<{
  sizeInches?: number;
  colorName?: string;
  isInspecting?: boolean;
  wireGauge?: string;
  weightKg?: number;
  imageUrl?: string;
  showPhoto?: boolean;
  specs?: RodBlueprintSpecs;
  clampSize?: string;
  clampGauge?: string;
  threadType?: 'without_thread' | 'top_only' | 'bottom_only' | 'both_ends';
  threadStandard?: 'BSPT' | 'Metric' | 'None';
  hasTopClamp?: boolean;
  hasBottomClamp?: boolean;
}> = ({
  sizeInches: propSizeInches,
  colorName: propColorName,
  isInspecting = false,
  wireGauge: propWireGauge,
  weightKg: propWeightKg,
  imageUrl,
  showPhoto = false,
  specs,
  clampSize: propClampSize,
  clampGauge: propClampGauge,
  threadType: propThreadType,
  threadStandard: propThreadStandard,
  hasTopClamp: propHasTopClamp,
  hasBottomClamp: propHasBottomClamp
}) => {
  const sizeInches = specs?.lengthInches ?? propSizeInches ?? 18;
  const colorName = specs?.finishColor ?? propColorName ?? 'Matt Black';
  const wireGauge = specs?.gauge ?? propWireGauge ?? '16 Gauge';
  const diameterInches = specs?.diameterInches ?? (specs?.rodType === 'pedestal' ? '1"' : '3/4"');
  const clampSize = specs?.clampSize ?? propClampSize ?? '3/4"';
  const clampGauge = specs?.clampGauge ?? propClampGauge ?? '16 Gauge';
  const threadType = specs?.threadType ?? propThreadType ?? 'without_thread';
  const threadStandard = specs?.threadStandard ?? propThreadStandard ?? 'BSPT';
  const hasTopClamp = specs ? specs.hasTopClamp : propHasTopClamp !== undefined ? propHasTopClamp : true;
  const hasBottomClamp = specs ? specs.hasBottomClamp : propHasBottomClamp !== undefined ? propHasBottomClamp : true;
  const clampType = normalizeClampType(specs?.clampStyle);
  const clampTypeLabel = formatClampTypeLabel(specs?.clampStyle);
  const holeSizeMm = specs?.holeSizeMm ?? 8;
  const topHoleCount = specs ? specs.topHoleCount : 1;
  const bottomHoleCount = specs ? specs.bottomHoleCount : 2;
  const hasSafetySlit = specs ? specs.hasSafetySlit : true;
  const hasWireConduit = specs ? specs.hasWireConduit : true;
  const canopyRings = specs ? specs.canopyRings : true;

  const resolvedWeightKg =
    propWeightKg && propWeightKg > 0
      ? propWeightKg
      : computeRodSpecsWeightKg({
          rodType: specs?.rodType,
          lengthInches: sizeInches,
          diameterInches,
          clampSize,
          gauge: wireGauge,
          clampGauge,
          hasTopClamp,
          hasBottomClamp,
          hasSafetySlit
        }).totalWeightKg;
  const unitWeightLabel = formatWeightKg(resolvedWeightKg);
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => {
    setPhotoFailed(false);
  }, [imageUrl]);
  const renderPhoto = showPhoto && Boolean((imageUrl || '').trim()) && !photoFailed;

  const lowerColor = colorName.toLowerCase();
  let strokeColor = '#38bdf8';
  let rodFill = 'url(#darkSheen)';
  if (lowerColor.includes('black')) {
    strokeColor = lowerColor.includes('shine') ? '#64748b' : '#475569';
    rodFill = 'url(#darkSheen)';
  } else if (lowerColor.includes('white')) {
    strokeColor = '#e2e8f0';
    rodFill = 'url(#whiteSheen)';
  } else if (lowerColor.includes('silver') || lowerColor.includes('grey') || lowerColor.includes('zinc')) {
    strokeColor = '#94a3b8';
    rodFill = 'url(#silverSheen)';
  } else if (lowerColor.includes('gold') || lowerColor.includes('brass')) {
    strokeColor = '#fbbf24';
    rodFill = 'url(#goldSheen)';
  } else if (isRawFinish(colorName)) {
    strokeColor = '#94a3b8';
    rodFill = 'url(#silverSheen)';
  }

  const clampedLen = Math.max(1, Math.min(240, sizeInches));
  const lenRatio = Math.log10(clampedLen) / Math.log10(240);
  const pipeWidth = Math.round(70 + lenRatio * 140);
  const diaIn = parseDiameterToInches(diameterInches);
  const pipeHeight = Math.max(9, Math.min(34, Math.round(9 + Math.sqrt(Math.max(0.1, diaIn) / 0.125) * 4.2)));
  const startX = (260 - pipeWidth) / 2;
  const centerY = 110;
  const holeRadius = Math.max(2.2, (holeSizeMm / 8) * 3.2);

  return (
    <div
      className={`relative flex items-center justify-center p-3 rounded-xl bg-gradient-to-b from-[#0b1320] to-[#040810] border border-[#1e293b] select-none overflow-hidden ${
        isInspecting ? 'h-64 sm:h-76' : 'h-48'
      }`}
    >
      <div className="absolute inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:12px_12px] opacity-40 rounded-xl" />

      {renderPhoto ? (
        <img
          src={imageUrl}
          alt={`${sizeInches}" ${wireGauge} fan down rod`}
          referrerPolicy="no-referrer"
          onError={() => setPhotoFailed(true)}
          className="relative z-0 max-h-full max-w-full object-contain rounded-lg shadow-lg"
        />
      ) : (
        <svg
          viewBox="0 0 280 220"
          className="w-full h-full max-h-full drop-shadow-[0_0_15px_rgba(56,189,248,0.15)] transition-transform duration-300 group-hover:scale-[1.03]"
        >
        <defs>
          <linearGradient id="darkSheen" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#64748b" />
            <stop offset="35%" stopColor="#1e293b" />
            <stop offset="65%" stopColor="#0f172a" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
          <linearGradient id="whiteSheen" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#f8fafc" />
            <stop offset="35%" stopColor="#cbd5e1" />
            <stop offset="70%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </linearGradient>
          <linearGradient id="silverSheen" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#f1f5f9" />
            <stop offset="35%" stopColor="#94a3b8" />
            <stop offset="65%" stopColor="#64748b" />
            <stop offset="100%" stopColor="#cbd5e1" />
          </linearGradient>
          <linearGradient id="goldSheen" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="40%" stopColor="#eab308" />
            <stop offset="70%" stopColor="#a16207" />
            <stop offset="100%" stopColor="#ca8a04" />
          </linearGradient>
        </defs>

        <line
          x1="20"
          y1={centerY}
          x2="260"
          y2={centerY}
          stroke="#0284c7"
          strokeWidth="0.8"
          strokeDasharray="8 4 2 4"
          className="opacity-40"
        />

        <rect
          x={startX}
          y={centerY - pipeHeight / 2}
          width={pipeWidth}
          height={pipeHeight}
          rx="3"
          fill={rodFill}
          stroke={strokeColor}
          strokeWidth="1.8"
          className="opacity-95"
        />

        {!hasTopClamp && (
          <path
            d={`M ${startX} ${centerY - pipeHeight / 2} L ${startX + 4} ${centerY} L ${startX} ${centerY + pipeHeight / 2} Z`}
            fill="#38bdf8"
            opacity="0.3"
          />
        )}
        {!hasBottomClamp && (
          <path
            d={`M ${startX + pipeWidth} ${centerY - pipeHeight / 2} L ${startX + pipeWidth - 4} ${centerY} L ${startX + pipeWidth} ${centerY + pipeHeight / 2} Z`}
            fill="#38bdf8"
            opacity="0.3"
          />
        )}

        {(threadType === 'top_only' || threadType === 'both_ends') && (
          <g>
            <rect
              x={startX}
              y={centerY - pipeHeight / 2}
              width={24}
              height={pipeHeight}
              fill="url(#goldSheen)"
              stroke="#eab308"
              strokeWidth="1.2"
              className="opacity-90"
            />
            {[0, 3, 6, 9, 12, 15, 18, 21].map(offset => (
              <line
                key={offset}
                x1={startX + offset}
                y1={centerY - pipeHeight / 2}
                x2={startX + offset + 2.5}
                y2={centerY + pipeHeight / 2}
                stroke="#78350f"
                strokeWidth="1.2"
              />
            ))}
          </g>
        )}

        {(threadType === 'bottom_only' || threadType === 'both_ends') && (
          <g>
            <rect
              x={startX + pipeWidth - 24}
              y={centerY - pipeHeight / 2}
              width={24}
              height={pipeHeight}
              fill="url(#goldSheen)"
              stroke="#eab308"
              strokeWidth="1.2"
              className="opacity-90"
            />
            {[0, 3, 6, 9, 12, 15, 18, 21].map(offset => (
              <line
                key={offset}
                x1={startX + pipeWidth - 24 + offset}
                y1={centerY - pipeHeight / 2}
                x2={startX + pipeWidth - 24 + offset + 2.5}
                y2={centerY + pipeHeight / 2}
                stroke="#78350f"
                strokeWidth="1.2"
              />
            ))}
          </g>
        )}

        {hasWireConduit && (
          <>
            <line
              x1={startX + (hasTopClamp ? 16 : 6)}
              y1={centerY - 4}
              x2={startX + pipeWidth - (hasBottomClamp ? 16 : 6)}
              y2={centerY - 4}
              stroke="#38bdf8"
              strokeWidth="0.8"
              strokeDasharray="3 2"
              className="opacity-60"
            />
            <line
              x1={startX + (hasTopClamp ? 16 : 6)}
              y1={centerY + 4}
              x2={startX + pipeWidth - (hasBottomClamp ? 16 : 6)}
              y2={centerY + 4}
              stroke="#38bdf8"
              strokeWidth="0.8"
              strokeDasharray="3 2"
              className="opacity-60"
            />
          </>
        )}

        {hasTopClamp ? (
          <g>
            {clampType === 'non_welded' ? (
              <>
                <path
                  d={`M ${startX + 10} ${centerY - pipeHeight / 2 - 2.5} L ${startX} ${centerY - pipeHeight / 2 - 2.5} Q ${startX - 8} ${centerY - 14} ${startX - 18} ${centerY - 14} L ${startX - 18} ${centerY - 10} Q ${startX - 7} ${centerY - 10} ${startX} ${centerY - pipeHeight / 2 + 1} L ${startX + 10} ${centerY - pipeHeight / 2 + 1} Z`}
                  fill="url(#goldSheen)"
                  stroke="#eab308"
                  strokeWidth="0.9"
                />
                <path
                  d={`M ${startX + 10} ${centerY + pipeHeight / 2 + 2.5} L ${startX} ${centerY + pipeHeight / 2 + 2.5} Q ${startX - 8} ${centerY + 14} ${startX - 18} ${centerY + 14} L ${startX - 18} ${centerY + 10} Q ${startX - 7} ${centerY + 10} ${startX} ${centerY + pipeHeight / 2 - 1} L ${startX + 10} ${centerY + pipeHeight / 2 - 1} Z`}
                  fill="url(#goldSheen)"
                  stroke="#eab308"
                  strokeWidth="0.9"
                />
                <rect x={startX - 17} y={centerY - 10} width="10" height="20" rx="2" fill="#0f172a" stroke="#64748b" strokeWidth="1" />
                <line x1={startX - 12} y1={centerY - 19} x2={startX - 12} y2={centerY + 19} stroke="#eab308" strokeWidth="1.6" />
                <line x1={startX + 5} y1={centerY - pipeHeight / 2 - 6} x2={startX + 5} y2={centerY + pipeHeight / 2 + 6} stroke="#eab308" strokeWidth="1.6" />
              </>
            ) : (
              <>
                <rect
                  x={startX - 14}
                  y={centerY - 16}
                  width="16"
                  height="32"
                  rx={clampType === 'special_type' ? 5 : 3}
                  fill="#1e293b"
                  stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'}
                  strokeWidth="2"
                />
                {clampType === 'welded_local' && (
                  <line
                    x1={startX + 2}
                    y1={centerY - pipeHeight / 2 - 1}
                    x2={startX + 2}
                    y2={centerY + pipeHeight / 2 + 1}
                    stroke="#fb923c"
                    strokeWidth="2.4"
                    strokeDasharray="2.5 1.5"
                  />
                )}
                {clampType === 'special_type' && (
                  <rect x={startX - 11} y={centerY - 13} width="10" height="26" rx="2" fill="none" stroke="#38bdf8" strokeWidth="1" />
                )}
                <rect x={startX - 16} y={centerY - 22} width="5" height="8" rx="1" fill="#475569" stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'} strokeWidth="1" />
                <rect x={startX - 16} y={centerY + 14} width="5" height="8" rx="1" fill="#475569" stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'} strokeWidth="1" />
                <line x1={startX - 13.5} y1={centerY - 24} x2={startX - 13.5} y2={centerY + 24} stroke="#94a3b8" strokeWidth="1.5" />
              </>
            )}
            {topHoleCount > 0 && (
              <circle
                cx={clampType === 'non_welded' ? startX + 5 : startX - 6}
                cy={centerY}
                r={holeRadius}
                fill="#0b1320"
                stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'}
                strokeWidth="1.4"
              />
            )}
            {hasSafetySlit && (
              <line x1={startX + 4} y1={centerY - 10} x2={startX + 4} y2={centerY + 10} stroke="#f59e0b" strokeWidth="1.2" strokeLinecap="round" />
            )}
          </g>
        ) : (
          <g>
            {topHoleCount > 0 && (
              <circle cx={startX + 10} cy={centerY} r={holeRadius} fill="#0b1320" stroke="#38bdf8" strokeWidth="1.4" />
            )}
            {hasSafetySlit && (
              <line x1={startX + 18} y1={centerY - 6} x2={startX + 18} y2={centerY + 6} stroke="#f59e0b" strokeWidth="1.1" strokeLinecap="round" />
            )}
          </g>
        )}

        {canopyRings && (
          <>
            <rect x={startX + 22} y={centerY - pipeHeight / 2 - 2} width="5" height={pipeHeight + 4} rx="1.5" fill="#334155" stroke="#64748b" strokeWidth="1" />
            <rect x={startX + pipeWidth - 28} y={centerY - pipeHeight / 2 - 2} width="5" height={pipeHeight + 4} rx="1.5" fill="#334155" stroke="#64748b" strokeWidth="1" />
          </>
        )}

        {hasBottomClamp ? (
          <g>
            {clampType === 'non_welded' ? (
              <>
                <path
                  d={`M ${startX + pipeWidth - 10} ${centerY - pipeHeight / 2 - 2.5} L ${startX + pipeWidth} ${centerY - pipeHeight / 2 - 2.5} Q ${startX + pipeWidth + 8} ${centerY - 14} ${startX + pipeWidth + 18} ${centerY - 14} L ${startX + pipeWidth + 18} ${centerY - 10} Q ${startX + pipeWidth + 7} ${centerY - 10} ${startX + pipeWidth} ${centerY - pipeHeight / 2 + 1} L ${startX + pipeWidth - 10} ${centerY - pipeHeight / 2 + 1} Z`}
                  fill="url(#goldSheen)"
                  stroke="#eab308"
                  strokeWidth="0.9"
                />
                <path
                  d={`M ${startX + pipeWidth - 10} ${centerY + pipeHeight / 2 + 2.5} L ${startX + pipeWidth} ${centerY + pipeHeight / 2 + 2.5} Q ${startX + pipeWidth + 8} ${centerY + 14} ${startX + pipeWidth + 18} ${centerY + 14} L ${startX + pipeWidth + 18} ${centerY + 10} Q ${startX + pipeWidth + 7} ${centerY + 10} ${startX + pipeWidth} ${centerY + pipeHeight / 2 - 1} L ${startX + pipeWidth - 10} ${centerY + pipeHeight / 2 - 1} Z`}
                  fill="url(#goldSheen)"
                  stroke="#eab308"
                  strokeWidth="0.9"
                />
                <rect x={startX + pipeWidth + 7} y={centerY - 10} width="10" height="20" rx="2" fill="#0f172a" stroke="#64748b" strokeWidth="1" />
                <line x1={startX + pipeWidth + 12} y1={centerY - 19} x2={startX + pipeWidth + 12} y2={centerY + 19} stroke="#eab308" strokeWidth="1.6" />
                <line x1={startX + pipeWidth - 5} y1={centerY - pipeHeight / 2 - 6} x2={startX + pipeWidth - 5} y2={centerY + pipeHeight / 2 + 6} stroke="#eab308" strokeWidth="1.6" />
              </>
            ) : (
              <>
                <rect
                  x={startX + pipeWidth - 2}
                  y={centerY - 16}
                  width="18"
                  height="32"
                  rx={clampType === 'special_type' ? 5 : 3}
                  fill="#1e293b"
                  stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'}
                  strokeWidth="2"
                />
                {clampType === 'welded_local' && (
                  <line
                    x1={startX + pipeWidth - 2}
                    y1={centerY - pipeHeight / 2 - 1}
                    x2={startX + pipeWidth - 2}
                    y2={centerY + pipeHeight / 2 + 1}
                    stroke="#fb923c"
                    strokeWidth="2.4"
                    strokeDasharray="2.5 1.5"
                  />
                )}
                {clampType === 'special_type' && (
                  <rect x={startX + pipeWidth + 1} y={centerY - 13} width="12" height="26" rx="2" fill="none" stroke="#38bdf8" strokeWidth="1" />
                )}
                <rect x={startX + pipeWidth + 11} y={centerY - 22} width="5" height="8" rx="1" fill="#475569" stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'} strokeWidth="1" />
                <rect x={startX + pipeWidth + 11} y={centerY + 14} width="5" height="8" rx="1" fill="#475569" stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'} strokeWidth="1" />
                <line x1={startX + pipeWidth + 13.5} y1={centerY - 24} x2={startX + pipeWidth + 13.5} y2={centerY + 24} stroke="#94a3b8" strokeWidth="1.5" />
              </>
            )}
            {bottomHoleCount >= 1 && (
              <circle
                cx={clampType === 'non_welded' ? startX + pipeWidth - 5 : startX + pipeWidth + 6}
                cy={bottomHoleCount === 2 ? centerY - 5 : centerY}
                r={holeRadius}
                fill="#0b1320"
                stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'}
                strokeWidth="1.4"
              />
            )}
            {bottomHoleCount === 2 && (
              <circle
                cx={clampType === 'non_welded' ? startX + pipeWidth - 5 : startX + pipeWidth + 6}
                cy={centerY + 5}
                r={holeRadius}
                fill="#0b1320"
                stroke={clampType === 'special_type' ? '#34d399' : '#f59e0b'}
                strokeWidth="1.4"
              />
            )}
          </g>
        ) : (
          <g>
            {bottomHoleCount >= 1 && (
              <circle cx={startX + pipeWidth - 10} cy={bottomHoleCount === 2 ? centerY - 4 : centerY} r={holeRadius} fill="#0b1320" stroke="#38bdf8" strokeWidth="1.4" />
            )}
            {bottomHoleCount === 2 && (
              <circle cx={startX + pipeWidth - 10} cy={centerY + 4} r={holeRadius} fill="#0b1320" stroke="#38bdf8" strokeWidth="1.4" />
            )}
          </g>
        )}

        <image href="/falcon-theme-rod-logo.svg" x={126} y={centerY - 8} width="24" height="16" className="select-none opacity-85" />

        <line x1={startX - (hasTopClamp ? 14 : 0)} y1={centerY + 36} x2={startX + pipeWidth + (hasBottomClamp ? 16 : 0)} y2={centerY + 36} stroke="#f59e0b" strokeWidth="1.2" />
        <line x1={startX - (hasTopClamp ? 14 : 0)} y1={centerY + 28} x2={startX - (hasTopClamp ? 14 : 0)} y2={centerY + 44} stroke="#f59e0b" strokeWidth="1.2" />
        <line x1={startX + pipeWidth + (hasBottomClamp ? 16 : 0)} y1={centerY + 28} x2={startX + pipeWidth + (hasBottomClamp ? 16 : 0)} y2={centerY + 44} stroke="#f59e0b" strokeWidth="1.2" />
        <text x="140" y={centerY + 52} textAnchor="middle" fill="#f59e0b" fontSize="9.5" fontFamily="monospace" fontWeight="bold">
          L = {sizeInches}&quot; ({Math.round(sizeInches * 25.4)} mm)
        </text>

        {isInspecting && (
          <>
            <line x1={startX - 24} y1={centerY - pipeHeight / 2} x2={startX - 24} y2={centerY + pipeHeight / 2} stroke="#38bdf8" strokeWidth="1" />
            <line x1={startX - 28} y1={centerY - pipeHeight / 2} x2={startX - 20} y2={centerY - pipeHeight / 2} stroke="#38bdf8" strokeWidth="1" />
            <line x1={startX - 28} y1={centerY + pipeHeight / 2} x2={startX - 20} y2={centerY + pipeHeight / 2} stroke="#38bdf8" strokeWidth="1" />
            <text x={startX - 30} y={centerY + 3} textAnchor="end" fill="#38bdf8" fontSize="8" fontFamily="monospace">
              Ø {diameterInches}
            </text>
            <text x="140" y="28" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">
              TUBE: {wireGauge} ({unitWeightLabel}) · CLAMP: {clampSize} ({clampGauge}) · HOLE Ø{holeSizeMm}mm
            </text>
          </>
        )}
      </svg>
      )}

      {/* Clean Corner Technical Callouts (No decorative status dots or pill spam) */}
      <div className="absolute top-2 left-2.5 px-1.5 py-0.5 rounded bg-black/55 font-mono text-[10px] text-slate-300 tabular-nums">
        {sizeInches}&quot; · Ø{diameterInches}
      </div>
      <div className="absolute top-2 right-2.5 px-1.5 py-0.5 rounded bg-black/55 font-mono text-[10px] text-sky-300 font-semibold">
        {threadType === 'without_thread' ? 'Unthreaded' : `Threaded (${threadStandard})`}
      </div>
      <div className="absolute bottom-2 left-2.5 px-1.5 py-0.5 rounded bg-black/55 font-mono text-[10px] text-slate-300">
        {hasTopClamp && hasBottomClamp
          ? `Dual Clamps · ${clampTypeLabel}`
          : !hasTopClamp && !hasBottomClamp
          ? 'Bare Pipe'
          : hasTopClamp
          ? `Top Clamp · ${clampTypeLabel}`
          : `Bottom Coupler · ${clampTypeLabel}`}
      </div>
      <div className="absolute bottom-2 right-2.5 px-1.5 py-0.5 rounded bg-black/65 font-mono text-[10px] text-amber-300 font-semibold tabular-nums">
        {wireGauge} · {unitWeightLabel}
      </div>
    </div>
  );
};

export const GalleryView: React.FC<GalleryViewProps> = ({
  products,
  language,
  companyName,
  initialTab = 'catalog',
  onAddToCart,
  onNavigateToPos,
  onSaveProduct,
  onDeleteProduct,
  onOpenTaxReportModal
}) => {
  const [selectedCat, setSelectedCat] = useState<string>('All');
  const [sizeFilter, setSizeFilter] = useState<string>('all');
  const [gaugeFilter, setGaugeFilter] = useState<string>('all');
  const [weightBandFilter, setWeightBandFilter] = useState<GalleryWeightBand>('all');
  const [finishFilter, setFinishFilter] = useState<GalleryFinishFilter>('all');
  const [sortBy, setSortBy] = useState<GallerySortKey>('name');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [viewerMediaMode, setViewerMediaMode] = useState<'3d' | 'blueprint' | 'photo'>('blueprint');
  const [viewerOrderUnit, setViewerOrderUnit] = useState<'pcs' | 'kg'>('pcs');
  const [viewerTargetKgInput, setViewerTargetKgInput] = useState<string>('');
  const [cartFeedback, setCartFeedback] = useState<number | null>(null);
  const [smsFeedbackId, setSmsFeedbackId] = useState<number | null>(null);
  const [customSmsPresets, setCustomSmsPresets] = useState<ProductSmsAvailabilityPreset[]>(() => {
    try {
      const saved = localStorage.getItem('falcon_product_sms_presets');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [productSmsModal, setProductSmsModal] = useState<{
    productId: number;
    baseParams: Parameters<typeof formatProductSpecSmsMessage>[0];
    selectedPresetId: string;
    customerTypeFilter: string;
    availabilityTemplate: string;
    newPresetLabel: string;
    phone: string;
    message: string;
    copied: boolean;
    settingsOpen: boolean;
    editingPresetId: string | null;
    draftLabel: string;
    draftCustomerType: string;
    draftStockLine: string;
    draftCustomBody: string;
  } | null>(null);
  const [selectedColors, setSelectedColors] = useState<Record<number, string>>({});
  const [selectedSizes, setSelectedSizes] = useState<Record<number, string>>({});
  const [customSizeEditingId, setCustomSizeEditingId] = useState<number | null>(null);
  const [customSizeDraft, setCustomSizeDraft] = useState<string>('');
  const [selectedGauges, setSelectedGauges] = useState<Record<number, string>>({});
  const [selectedWeightsKg, setSelectedWeightsKg] = useState<Record<number, number>>({});
  const [savedSpecFeedbackId, setSavedSpecFeedbackId] = useState<number | null>(null);
  const [selectedQtys, setSelectedQtys] = useState<Record<number, number>>({});
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<number, boolean>>({});
  const [activeTab, setActiveTab] = useState<'catalog' | 'custom_designer' | 'exports'>(initialTab);
  const [customCartAdded, setCustomCartAdded] = useState(false);
  const [catalogDeleteTarget, setCatalogDeleteTarget] = useState<Product | null>(null);

  // Rod Blueprint Studio State
  const [blueprintStudioProduct, setBlueprintStudioProduct] = useState<Product | null>(null);
  const [customBlueprints, setCustomBlueprints] = useState<Record<number, RodBlueprintSpecs>>(() => {
    try {
      const saved = localStorage.getItem('falcon_rod_blueprints');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const persistCustomBlueprints = (updater: (prev: Record<number, RodBlueprintSpecs>) => Record<number, RodBlueprintSpecs>) => {
    setCustomBlueprints(prev => {
      const updated = updater(prev);
      try {
        localStorage.setItem('falcon_rod_blueprints', JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save rod blueprint', e);
      }
      return updated;
    });
  };

  const handleSaveBlueprint = (productId: number, updatedSpecs: RodBlueprintSpecs) => {
    persistCustomBlueprints(prev => ({ ...prev, [productId]: updatedSpecs }));

    const resolvedWeight =
      updatedSpecs.weightKgOverride && Number(updatedSpecs.weightKgOverride) > 0
        ? Math.round(Number(updatedSpecs.weightKgOverride) * 100) / 100
        : computeRodSpecsWeightKg(updatedSpecs).totalWeightKg;

    const clearOverride = <T,>(rec: Record<number, T>): Record<number, T> => {
      if (!(productId in rec)) return rec;
      const copy = { ...rec };
      delete copy[productId];
      return copy;
    };
    setSelectedGauges(clearOverride);
    setSelectedSizes(clearOverride);
    setSelectedWeightsKg(clearOverride);
    setSelectedColors(clearOverride);

    if (onSaveProduct) {
      const found = products.find(p => p.id === productId);
      if (found) {
        const updatedProduct: Product = {
          ...found,
          size: `${updatedSpecs.lengthInches} inch`,
          gauge: updatedSpecs.gauge,
          color: updatedSpecs.finishColor || found.color,
          weight: formatWeightKg(resolvedWeight),
          blueprintSpecs: updatedSpecs
        };
        onSaveProduct(updatedProduct);
        setSelectedProduct(curr => (curr && curr.id === productId ? updatedProduct : curr));
      }
    }
  };

  const resolveCardEngineering = (prod: Product) => {
    const savedSpec = customBlueprints[prod.id] || prod.blueprintSpecs;
    const hasLocalSize = Boolean(selectedSizes[prod.id]);
    const hasLocalGauge = Boolean(selectedGauges[prod.id]);
    const hasLocalWeight = selectedWeightsKg[prod.id] !== undefined && selectedWeightsKg[prod.id] > 0;
    const hasLocalColor = Boolean(selectedColors[prod.id]);

    const chosenSize =
      selectedSizes[prod.id] ||
      (savedSpec ? `${savedSpec.lengthInches} inch` : prod.size || '18 inch');
    const sizeVal = hasLocalSize
      ? extractLengthNumber(chosenSize)
      : savedSpec?.lengthInches || extractLengthNumber(chosenSize);
    const activeColor = selectedColors[prod.id] || savedSpec?.finishColor || prod.color || 'Matt Black';
    const activeGauge = selectedGauges[prod.id] || savedSpec?.gauge || prod.gauge || '16 Gauge';
    const isPedestal = (prod.cat || '').toLowerCase().includes('pedestal');

    const baseTemplate: RodBlueprintSpecs = savedSpec || {
      rodType: isPedestal ? 'pedestal' : 'ceiling',
      lengthInches: sizeVal,
      diameterInches: isPedestal ? '1"' : '3/4"',
      gauge: activeGauge,
      hasTopClamp: true,
      hasBottomClamp: true,
      clampStyle: isPedestal ? 'special_type' : 'welded_local',
      clampSize: isPedestal ? '1"' : '3/4"',
      clampGauge: '16 Gauge',
      threadType: 'without_thread',
      threadStandard: 'BSPT',
      holeSizeMm: 8,
      topHoleCount: 1,
      bottomHoleCount: 2,
      hasSafetySlit: !isPedestal,
      hasWireConduit: true,
      canopyRings: !isPedestal,
      hasGarterPin: !isPedestal,
      garterPinType: 'split_cotter',
      garterPinDiameterMm: 3.2,
      garterPinLengthMm: 45,
      garterPinMaterial: 'zinc_plated_steel',
      finishColor: activeColor,
      notes: prod.name
    };

    const effectiveSpec: RodBlueprintSpecs = {
      ...baseTemplate,
      lengthInches: sizeVal,
      gauge: activeGauge,
      finishColor: activeColor,
      weightKgOverride: hasLocalWeight
        ? Math.round(selectedWeightsKg[prod.id] * 100) / 100
        : hasLocalGauge || hasLocalSize
        ? undefined
        : savedSpec?.weightKgOverride
    };

    const autoComputedKg = computeRodSpecsWeightKg({
      rodType: effectiveSpec.rodType,
      lengthInches: sizeVal,
      diameterInches: effectiveSpec.diameterInches || effectiveSpec.clampSize,
      clampSize: effectiveSpec.clampSize,
      gauge: activeGauge,
      clampGauge: effectiveSpec.clampGauge,
      hasTopClamp: effectiveSpec.hasTopClamp,
      hasBottomClamp: effectiveSpec.hasBottomClamp,
      hasSafetySlit: effectiveSpec.hasSafetySlit
    }).totalWeightKg;

    const unitWeightKg = hasLocalWeight
      ? Math.round(selectedWeightsKg[prod.id] * 100) / 100
      : hasLocalGauge || hasLocalSize
      ? autoComputedKg
      : resolveProductWeightKg(prod, savedSpec, sizeVal);

    const hasManualOverride =
      hasLocalWeight ||
      (!hasLocalGauge && !hasLocalSize && Boolean(savedSpec?.weightKgOverride && savedSpec.weightKgOverride > 0));
    const hasUnsavedChanges = hasLocalGauge || hasLocalSize || hasLocalWeight || hasLocalColor;

    return {
      savedSpec,
      effectiveSpec,
      chosenSize,
      sizeVal,
      activeColor,
      activeGauge,
      unitWeightKg,
      autoComputedKg,
      hasManualOverride,
      hasUnsavedChanges
    };
  };

  const handleSaveCardWeightGauge = (prod: Product) => {
    const state = resolveCardEngineering(prod);
    const updatedSpec: RodBlueprintSpecs = {
      ...state.effectiveSpec,
      weightKgOverride: state.hasManualOverride ? state.unitWeightKg : undefined
    };
    handleSaveBlueprint(prod.id, updatedSpec);
    triggerHaptic('success');
    setSavedSpecFeedbackId(prod.id);
    setTimeout(() => {
      setSavedSpecFeedbackId(curr => (curr === prod.id ? null : curr));
    }, 2000);
  };

  const handleApplyCustomCardSize = (productId: number) => {
    const parsed = parseFloat(customSizeDraft.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) {
      const clamped = Math.round(Math.max(0.5, Math.min(240, parsed)) * 100) / 100;
      const nextSize = `${clamped} inch`;
      setSelectedSizes(prev => ({ ...prev, [productId]: nextSize }));
      setSelectedWeightsKg(prev => {
        if (!(productId in prev)) return prev;
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      });
    }
    setCustomSizeEditingId(null);
    setCustomSizeDraft('');
  };

  const handleDeleteCustomBlueprint = (prod: Product) => {
    persistCustomBlueprints(prev => {
      if (!(prod.id in prev)) return prev;
      const copy = { ...prev };
      delete copy[prod.id];
      return copy;
    });
    setSelectedGauges(prev => {
      const copy = { ...prev };
      delete copy[prod.id];
      return copy;
    });
    setSelectedWeightsKg(prev => {
      const copy = { ...prev };
      delete copy[prod.id];
      return copy;
    });
    if (onSaveProduct && prod.blueprintSpecs) {
      const updated = { ...prod, blueprintSpecs: undefined };
      onSaveProduct(updated);
      setSelectedProduct(curr => (curr && curr.id === prod.id ? updated : curr));
    }
    triggerHaptic('click');
    setCatalogDeleteTarget(null);
  };

  const handleRemoveProductPhoto = (prod: Product) => {
    if (onSaveProduct) {
      const updated = { ...prod, imageUrl: '' };
      onSaveProduct(updated);
      setSelectedProduct(curr => (curr && curr.id === prod.id ? updated : curr));
    }
    setViewerMediaMode('blueprint');
    triggerHaptic('click');
    setCatalogDeleteTarget(null);
  };

  const handleDeleteCatalogProduct = (prod: Product) => {
    persistCustomBlueprints(prev => {
      if (!(prod.id in prev)) return prev;
      const copy = { ...prev };
      delete copy[prod.id];
      return copy;
    });
    if (onDeleteProduct) {
      onDeleteProduct(prod.id);
    }
    setCompareIds(prev => prev.filter(id => id !== prod.id));
    setSelectedProduct(curr => (curr && curr.id === prod.id ? null : curr));
    setBlueprintStudioProduct(curr => (curr && curr.id === prod.id ? null : curr));
    if (selectedCatalogProductId === prod.id) {
      setSelectedCatalogProductId('custom');
    }
    triggerHaptic('click');
    setCatalogDeleteTarget(null);
  };

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Gallery Exports Archive State
  const [exportedItems, setExportedItems] = useState<ExportedItem[]>([]);
  const [exportFilterFormat, setExportFilterFormat] = useState<'all' | 'jpg' | 'pdf' | 'csv' | 'json'>('all');
  const [exportFilterCategory, setExportFilterCategory] = useState<'all' | 'invoice' | 'report' | 'blueprint' | 'receipt' | 'backup'>('all');
  const [exportDateRange, setExportDateRange] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [exportSort, setExportSort] = useState<ExportSortKey>('newest');
  const [exportSearch, setExportSearch] = useState('');
  const [exportViewMode, setExportViewMode] = useState<'grid' | 'table'>('grid');
  const [selectedExportIds, setSelectedExportIds] = useState<string[]>([]);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [bulkActionBusy, setBulkActionBusy] = useState(false);
  const [previewItem, setPreviewItem] = useState<ExportedItem | null>(null);
  const [isHydratingPreview, setIsHydratingPreview] = useState(false);
  const [previewCsvSearch, setPreviewCsvSearch] = useState('');
  const [previewCopied, setPreviewCopied] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<ExportedItem | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);
  const [isExportingBlueprint, setIsExportingBlueprint] = useState(false);
  const [blueprintSuccess, setBlueprintSuccess] = useState(false);
  const [isGeneratingSampleJpg, setIsGeneratingSampleJpg] = useState(false);
  const [quickExportFeedback, setQuickExportFeedback] = useState<string | null>(null);
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});
  const [downloadFeedbackId, setDownloadFeedbackId] = useState<string | null>(null);
  const [sharingFeedbackId, setSharingFeedbackId] = useState<string | null>(null);

  const handleGenerateSampleJpg = async () => {
    try {
      setIsGeneratingSampleJpg(true);
      const demoTxn = {
        id: `TXN-${Math.floor(1000 + Math.random() * 9000)}`,
        date: new Date().toISOString().split('T')[0],
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        factory: 'Royal Fan Works (Gujrat)',
        itemsSummary: '24" Heavy Duty Fan Rod (Matt Black) x 100 pcs\n18" Standard Fan Rod (Pure White) x 50 pcs',
        itemCount: 150,
        total: 185000,
        paid: true,
        confirmed: true,
        method: 'Bank Transfer / Meezan'
      };
      await exportSingleTransactionJPG({
        transaction: demoTxn,
        customerPayments: [],
        companyName
      });
      if (exportFilterFormat !== 'all' && exportFilterFormat !== 'jpg') {
        setExportFilterFormat('all');
      }
    } catch (err) {
      console.error('Failed to generate sample JPG invoice', err);
    } finally {
      setIsGeneratingSampleJpg(false);
    }
  };

  useEffect(() => {
    setExportedItems(getExportedItems());
    loadExportedItems().then(items => {
      if (items && items.length > 0) {
        setExportedItems(items);
      }
    });

    const unsubscribe = subscribeToExports(items => {
      setExportedItems(items);
      setPreviewItem(currentPreview => {
        if (!currentPreview) return null;
        const matching = items.find(i => i.id === currentPreview.id);
        return matching || currentPreview;
      });
    });
    return () => unsubscribe();
  }, []);

  // Comprehensive CAD Blueprint Designer & Specification State
  const [selectedCatalogProductId, setSelectedCatalogProductId] = useState<number | 'custom'>('custom');
  const [designerTab, setDesignerTab] = useState<'dimensions' | 'clamps' | 'holes' | 'threads' | 'cotter_pin' | 'finish_qa'>('dimensions');
  const [designerCadViewMode, setDesignerCadViewMode] = useState<'assembly' | 'rod' | 'clamps' | 'garter_pin' | 'exploded' | '3d'>('assembly');
  const [customDiameterInput, setCustomDiameterInput] = useState<string>('');
  const [designerSaveSuccess, setDesignerSaveSuccess] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [pdfSuccess, setPdfSuccess] = useState<boolean>(false);
  const [designerBatchQty, setDesignerBatchQty] = useState<number>(100);
  const designerSvgRef = React.useRef<SVGSVGElement | null>(null);

  // Core dimensional & engineering parameters
  const [calcDiameter, setCalcDiameter] = useState<number>(18);
  const [calcGauge, setCalcGauge] = useState<string>('16 Gauge');
  const [calcColor, setCalcColor] = useState<string>('Matt Black');
  const [calcHasMono, setCalcHasMono] = useState<boolean>(true);
  const [calcClampSize, setCalcClampSize] = useState<string>('3/4"');
  const [calcClampGauge, setCalcClampGauge] = useState<string>('16 Gauge');
  const [calcThreadType, setCalcThreadType] = useState<'without_thread' | 'top_only' | 'bottom_only' | 'both_ends'>('without_thread');
  const [calcThreadStandard, setCalcThreadStandard] = useState<'BSPT' | 'Metric'>('BSPT');
  const [calcHasTopClamp, setCalcHasTopClamp] = useState<boolean>(true);
  const [calcHasBottomClamp, setCalcHasBottomClamp] = useState<boolean>(true);

  // Extended precision detail specifications
  const [calcRodType, setCalcRodType] = useState<'ceiling' | 'pedestal'>('ceiling');
  const [calcClampStyle, setCalcClampStyle] = useState<'welded_local' | 'non_welded' | 'special_type'>('welded_local');
  const [calcHoleSizeMm, setCalcHoleSizeMm] = useState<number>(8);
  const [calcTopHoleCount, setCalcTopHoleCount] = useState<number>(1);
  const [calcBottomHoleCount, setCalcBottomHoleCount] = useState<number>(2);
  const [calcTopHoleOffsetMm, setCalcTopHoleOffsetMm] = useState<number>(15);
  const [calcBottomHoleOffsetMm, setCalcBottomHoleOffsetMm] = useState<number>(25);
  const [calcSlitWidthMm] = useState<number>(3.5);
  const [calcSlitLengthMm] = useState<number>(18);
  const [calcHasWireConduit, setCalcHasWireConduit] = useState<boolean>(true);
  const [calcMaxWiringCables] = useState<number>(4);
  const [calcCanopyRings, setCalcCanopyRings] = useState<boolean>(true);
  const [calcHasGarterPin, setCalcHasGarterPin] = useState<boolean>(true);
  const [calcGarterPinType, setCalcGarterPinType] = useState<'split_cotter' | 'hairpin_r_clip' | 'through_bolt_locknut'>('split_cotter');
  const [calcGarterPinDiameterMm, setCalcGarterPinDiameterMm] = useState<number>(3.2);
  const [calcGarterPinLengthMm, setCalcGarterPinLengthMm] = useState<number>(45);
  const [calcGarterPinMaterial, setCalcGarterPinMaterial] = useState<'zinc_plated_steel' | 'stainless_steel' | 'brass'>('zinc_plated_steel');
  const [calcClampBoltSize, setCalcClampBoltSize] = useState<'M6' | 'M8' | 'M10'>('M8');
  const [calcClampEarWidthMm, setCalcClampEarWidthMm] = useState<number>(22);
  const [calcCoatingType] = useState<'powder_coated' | 'liquid_enamel' | 'chrome_plated' | 'galvanized' | 'raw_primed'>('powder_coated');
  const [calcPipeEndCut, setCalcPipeEndCut] = useState<'square_deburred' | 'chamfer_45' | 'beveled' | 'slotted'>('square_deburred');
  const [calcToleranceMm] = useState<number>(0.1);
  const [calcLoadRatingKg, setCalcLoadRatingKg] = useState<number>(35);
  const [calcCadRevision, setCalcCadRevision] = useState<string>('Rev A');
  const [calcEngineerSignOff, setCalcEngineerSignOff] = useState<string>('M. Bilal (Falcon Lead QA)');
  const [calcNotes, setCalcNotes] = useState<string>('Precision Fan Down Rod Manufacturing Specification Sheet');
  const [calcWeightKgOverride, setCalcWeightKgOverride] = useState<number | null>(null);

  const currentBlueprintSpecs: RodBlueprintSpecs = {
    rodType: calcRodType,
    lengthInches: calcDiameter,
    diameterInches: calcClampSize,
    gauge: calcGauge,
    hasTopClamp: calcHasTopClamp,
    hasBottomClamp: calcHasBottomClamp,
    clampStyle: calcClampStyle,
    clampSize: calcClampSize,
    clampGauge: calcClampGauge,
    threadType: calcThreadType,
    threadStandard: calcThreadStandard,
    holeSizeMm: calcHoleSizeMm,
    topHoleCount: calcTopHoleCount,
    bottomHoleCount: calcBottomHoleCount,
    topHoleOffsetMm: calcTopHoleOffsetMm,
    bottomHoleOffsetMm: calcBottomHoleOffsetMm,
    hasSafetySlit: calcHasMono,
    slitWidthMm: calcSlitWidthMm,
    slitLengthMm: calcSlitLengthMm,
    hasWireConduit: calcHasWireConduit,
    maxWiringCables: calcMaxWiringCables,
    canopyRings: calcCanopyRings,
    hasGarterPin: calcHasGarterPin,
    garterPinType: calcGarterPinType,
    garterPinDiameterMm: calcGarterPinDiameterMm,
    garterPinLengthMm: calcGarterPinLengthMm,
    garterPinMaterial: calcGarterPinMaterial,
    clampBoltSize: calcClampBoltSize,
    clampEarWidthMm: calcClampEarWidthMm,
    coatingType: calcCoatingType,
    pipeEndCut: calcPipeEndCut,
    toleranceMm: calcToleranceMm,
    loadRatingKg: calcLoadRatingKg,
    cadRevision: calcCadRevision,
    engineerSignOff: calcEngineerSignOff,
    finishColor: calcColor,
    notes: calcNotes,
    weightKgOverride: calcWeightKgOverride && calcWeightKgOverride > 0 ? calcWeightKgOverride : undefined
  };

  const applyEngineeringPreset = (preset: {
    rodType: 'ceiling' | 'pedestal';
    lengthInches: number;
    od: string;
    gauge: string;
    clampGauge: string;
    topClamp: boolean;
    bottomClamp: boolean;
    loadKg: number;
  }) => {
    setSelectedCatalogProductId('custom');
    setCalcRodType(preset.rodType);
    setCalcDiameter(preset.lengthInches);
    setCalcClampSize(preset.od);
    setCalcGauge(preset.gauge);
    setCalcClampGauge(preset.clampGauge);
    setCalcHasTopClamp(preset.topClamp);
    setCalcHasBottomClamp(preset.bottomClamp);
    setCalcClampStyle(preset.rodType === 'pedestal' ? 'special_type' : 'welded_local');
    setCalcLoadRatingKg(preset.loadKg);
    setCalcCanopyRings(preset.rodType === 'ceiling');
    setCalcHasMono(preset.rodType === 'ceiling');
    setCalcWeightKgOverride(null);
  };

  const handleLoadProductIntoDesigner = (prodId: number | 'custom') => {
    setSelectedCatalogProductId(prodId);
    if (prodId === 'custom') {
      setCalcWeightKgOverride(null);
      return;
    }
    const found = products.find(p => p.id === prodId);
    if (!found) return;

    const specs = customBlueprints[found.id] || found.blueprintSpecs;
    const sizeNum = extractLengthNumber(found.size);
    setCalcDiameter(specs?.lengthInches || sizeNum);
    setCalcColor(found.color || specs?.finishColor || 'Matt Black');
    setCalcGauge(specs?.gauge || found.gauge || '16 Gauge');
    setCalcWeightKgOverride(
      specs?.weightKgOverride && Number(specs.weightKgOverride) > 0 ? Number(specs.weightKgOverride) : null
    );
    if (specs) {
      setCalcRodType(specs.rodType || 'ceiling');
      setCalcClampSize(specs.clampSize || specs.diameterInches || '3/4"');
      setCalcClampGauge(specs.clampGauge || '16 Gauge');
      setCalcHasTopClamp(specs.hasTopClamp ?? true);
      setCalcHasBottomClamp(specs.hasBottomClamp ?? true);
      setCalcClampStyle(normalizeClampType(specs.clampStyle));
      setCalcThreadType(specs.threadType || 'without_thread');
      setCalcThreadStandard(specs.threadStandard === 'Metric' ? 'Metric' : 'BSPT');
      setCalcHoleSizeMm(specs.holeSizeMm || 8);
      setCalcTopHoleCount(specs.topHoleCount ?? 1);
      setCalcBottomHoleCount(specs.bottomHoleCount ?? 2);
      setCalcTopHoleOffsetMm(specs.topHoleOffsetMm ?? 15);
      setCalcBottomHoleOffsetMm(specs.bottomHoleOffsetMm ?? 25);
      setCalcHasMono(specs.hasSafetySlit ?? true);
      setCalcHasWireConduit(specs.hasWireConduit ?? true);
      setCalcCanopyRings(specs.canopyRings ?? true);
      setCalcHasGarterPin(specs.hasGarterPin ?? true);
      setCalcGarterPinType(specs.garterPinType || 'split_cotter');
      setCalcGarterPinDiameterMm(specs.garterPinDiameterMm || 3.2);
      setCalcGarterPinLengthMm(specs.garterPinLengthMm || 45);
      setCalcGarterPinMaterial(specs.garterPinMaterial || 'zinc_plated_steel');
      setCalcClampBoltSize(specs.clampBoltSize || 'M8');
      setCalcClampEarWidthMm(specs.clampEarWidthMm || 22);
      setCalcPipeEndCut(specs.pipeEndCut || 'square_deburred');
      setCalcLoadRatingKg(specs.loadRatingKg || 35);
      setCalcCadRevision(specs.cadRevision || 'Rev A');
      setCalcEngineerSignOff(specs.engineerSignOff || 'M. Bilal (Falcon Lead QA)');
      setCalcNotes(specs.notes || found.name);
    } else {
      const isPed = (found.cat || '').toLowerCase().includes('pedestal');
      setCalcRodType(isPed ? 'pedestal' : 'ceiling');
      setCalcClampSize(isPed ? '1"' : '3/4"');
      setCalcClampStyle(isPed ? 'special_type' : 'welded_local');
    }
  };

  // Physical engineering calculations for custom fan rod designer
  const diaInchesVal = parseDiameterToInches(calcClampSize);
  const diaMmVal = diaInchesVal * 25.4;
  const wallMmVal = getGaugeWallMm(calcGauge);
  const pipeWeightPerInchKg = Math.PI * Math.max(1, diaMmVal - wallMmVal) * wallMmVal * 25.4 * 0.00000785;
  const estimatedPipeWeightKg = Math.round(calcDiameter * pipeWeightPerInchKg * 100) / 100;

  const clampUnitWeight =
    (calcClampGauge === '14 Gauge' ? 0.045 : calcClampGauge === '16 Gauge' ? 0.035 : 0.025) *
    Math.max(0.65, diaInchesVal / 0.75);
  const clampCount = (calcHasTopClamp ? 1 : 0) + (calcHasBottomClamp ? 1 : 0);
  const estimatedFittingsWeightKg = Math.round((clampCount * clampUnitWeight + (calcHasMono ? 0.02 : 0)) * 100) / 100;
  const autoEstimatedWeightKg = Math.round((estimatedPipeWeightKg + estimatedFittingsWeightKg) * 100) / 100;
  const totalEstimatedWeightKg =
    calcWeightKgOverride && calcWeightKgOverride > 0
      ? Math.round(calcWeightKgOverride * 100) / 100
      : autoEstimatedWeightKg;
  const effectivePipeWeightForRun =
    calcWeightKgOverride && calcWeightKgOverride > 0
      ? Math.max(0.05, Math.round((totalEstimatedWeightKg - estimatedFittingsWeightKg) * 100) / 100)
      : estimatedPipeWeightKg;

  const threadCost = calcThreadType === 'both_ends' ? 65 : calcThreadType !== 'without_thread' ? 35 : 0;
  const clampBaseCost = clampCount * Math.round(18 + diaInchesVal * 16);
  const estimatedWholesalePrice = Math.round(effectivePipeWeightForRun * 290 + clampBaseCost + threadCost + 25);

  const currentBlueprintProduct: Product = {
    id: typeof selectedCatalogProductId === 'number' ? selectedCatalogProductId : Date.now(),
    name:
      typeof selectedCatalogProductId === 'number'
        ? products.find(p => p.id === selectedCatalogProductId)?.name || `Falcon ${calcDiameter}" Down Rod (${calcColor})`
        : `Fan Rod ${calcDiameter}" × Ø${calcClampSize} [${calcGauge.replace(' Gauge', 'G')} · ${calcColor}]`,
    price: estimatedWholesalePrice,
    cat: calcRodType === 'pedestal' ? 'Rod (Pedestal)' : 'Rod (Ceiling)',
    color: calcColor,
    size: `${calcDiameter} inch`,
    gauge: calcGauge,
    weight: formatWeightKg(totalEstimatedWeightKg),
    stock: 25,
    reorderLevel: 5,
    blueprintSpecs: currentBlueprintSpecs
  };

  const handleSaveBlueprintToCatalog = (asNew: boolean = false) => {
    if (!onSaveProduct) return;

    if (asNew || selectedCatalogProductId === 'custom') {
      const newProd: Product = {
        ...currentBlueprintProduct,
        id: Date.now()
      };
      onSaveProduct(newProd);
      handleSaveBlueprint(newProd.id, currentBlueprintSpecs);
      setSelectedCatalogProductId(newProd.id);
    } else {
      const found = products.find(p => p.id === selectedCatalogProductId);
      if (found) {
        const updated: Product = {
          ...found,
          size: `${calcDiameter} inch`,
          gauge: calcGauge,
          color: calcColor,
          weight: formatWeightKg(totalEstimatedWeightKg),
          price: found.price || estimatedWholesalePrice,
          blueprintSpecs: currentBlueprintSpecs
        };
        onSaveProduct(updated);
        handleSaveBlueprint(found.id, currentBlueprintSpecs);
      }
    }
    setDesignerSaveSuccess(true);
    setTimeout(() => setDesignerSaveSuccess(false), 2200);
  };

  const handleExportDesignerPDF = async () => {
    try {
      setIsExportingPdf(true);
      await exportRodBlueprintPDF({
        product: currentBlueprintProduct,
        specs: currentBlueprintSpecs,
        companyName,
        svgElement: designerSvgRef.current
      });
      setPdfSuccess(true);
      setTimeout(() => setPdfSuccess(false), 2500);
    } catch (err) {
      console.error('Failed to export blueprint PDF', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  // Filtered + Sorted Exports Archive
  const filteredExports = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    const list = exportedItems.filter(item => {
      const matchFormat = exportFilterFormat === 'all' || item.format.toLowerCase() === exportFilterFormat.toLowerCase();
      const matchCategory = exportFilterCategory === 'all' || item.category.toLowerCase() === exportFilterCategory.toLowerCase();

      if (exportDateRange !== 'all') {
        const itemTime = new Date(item.createdAt).getTime();
        if (exportDateRange === 'today') {
          if (!item.createdAt.startsWith(todayStr) && new Date(item.createdAt).toDateString() !== now.toDateString()) {
            return false;
          }
        } else if (exportDateRange === '7d') {
          if (now.getTime() - itemTime > 7 * 86400000) return false;
        } else if (exportDateRange === '30d') {
          if (now.getTime() - itemTime > 30 * 86400000) return false;
        }
      }

      const matchSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        (item.customerName && item.customerName.toLowerCase().includes(q)) ||
        (item.description && item.description.toLowerCase().includes(q));
      return matchFormat && matchCategory && matchSearch;
    });

    list.sort((a, b) => {
      if (exportSort === 'oldest') return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (exportSort === 'amount_desc') return (b.totalAmount || 0) - (a.totalAmount || 0);
      if (exportSort === 'title') return a.title.localeCompare(b.title);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return list;
  }, [exportedItems, exportFilterFormat, exportFilterCategory, exportDateRange, exportSearch, exportSort]);

  const exportVaultMetrics = useMemo(() => {
    const jpgCount = exportedItems.filter(i => i.format === 'jpg').length;
    const pdfCount = exportedItems.filter(i => i.format === 'pdf').length;
    const csvCount = exportedItems.filter(i => i.format === 'csv').length;
    const jsonCount = exportedItems.filter(i => i.format === 'json').length;
    const totalKb = exportedItems.reduce((sum, it) => sum + parseFileSizeKb(it), 0);
    const totalValue = exportedItems.reduce((sum, it) => sum + (it.totalAmount || 0), 0);
    return {
      jpgCount,
      pdfCount,
      csvCount,
      jsonCount,
      storageLabel: formatVaultStorage(totalKb),
      totalValue
    };
  }, [exportedItems]);

  // Hydrate missing high-res / CSV / PDF / JSON dataUrl from IndexedDB on preview open
  const handleOpenPreview = async (item: ExportedItem) => {
    setPreviewCsvSearch('');
    setPreviewCopied(false);
    setPreviewItem(item);

    if (!item.dataUrl) {
      setIsHydratingPreview(true);
      try {
        const fullExports = await getAllExportsFromIndexedDb();
        const found = fullExports.find(i => i.id === item.id);
        if (found?.dataUrl) {
          const hydrated = { ...item, dataUrl: found.dataUrl };
          setPreviewItem(prev => (prev && prev.id === item.id ? hydrated : prev));
          setExportedItems(prev => prev.map(x => (x.id === item.id ? hydrated : x)));
          setImageErrors(prev => {
            const copy = { ...prev };
            delete copy[item.id];
            return copy;
          });
        }
      } catch (err) {
        console.warn('IndexedDB hydration failed:', err);
      } finally {
        setIsHydratingPreview(false);
      }
    }
  };

  // Instant Studio Export Actions from Exports & Archive
  const handleQuickCatalogPdf = () => {
    const headers = ['Rod Model', 'Category', 'Size', 'Gauge', 'Weight', 'Finish', 'Rate (Rs)'];
    const rows = products.map(p => [
      p.name,
      p.cat || 'Rod',
      p.size || '18 inch',
      p.gauge || '16 Gauge',
      p.weight || '0.85 kg',
      p.color || 'Raw',
      fmt(p.price)
    ]);
    exportTablePDF(
      'Fan Rod Master Catalog & Rate Sheet',
      headers,
      rows,
      `Falcon_Catalog_Rates_${new Date().toISOString().split('T')[0]}`,
      'landscape',
      companyName,
      'Fan Accessories · Gujrat',
      `Total Models: ${products.length}`
    );
    setQuickExportFeedback('pdf');
    setTimeout(() => setQuickExportFeedback(null), 2200);
  };

  const handleQuickCatalogCsv = () => {
    const headers = ['ID', 'Rod Model', 'Category', 'Size', 'Gauge', 'Weight', 'Finish', 'Wholesale Rate (Rs)', 'BOM Materials'];
    const rows = products.map(p => [
      p.id,
      p.name,
      p.cat || 'Rod',
      p.size || '18 inch',
      p.gauge || '16 Gauge',
      p.weight || '0.85 kg',
      p.color || 'Raw',
      p.price,
      (p.recipe || []).map(r => `${r.material} (${r.weightPerUnit ? `${r.weightPerUnit}kg` : `${r.itemsPerUnit || 1}pcs`})`).join(' + ') || 'Standard M.S. Pipe'
    ]);
    downloadCSV(
      `Falcon_Catalog_BOM_${new Date().toISOString().split('T')[0]}`,
      headers,
      rows,
      `Total Showcase Models: ${products.length}`
    );
    setQuickExportFeedback('csv');
    setTimeout(() => setQuickExportFeedback(null), 2200);
  };

  const handleQuickCatalogJson = () => {
    downloadJSON(
      {
        exportedAt: new Date().toISOString(),
        companyName,
        productCount: products.length,
        customBlueprints,
        products
      },
      `Falcon_Catalog_Snapshot_${new Date().toISOString().split('T')[0]}.json`
    );
    setQuickExportFeedback('json');
    setTimeout(() => setQuickExportFeedback(null), 2200);
  };

  const handleExportVaultManifestCsv = () => {
    const headers = ['Title', 'Format', 'Category', 'File Name', 'Size', 'Rows', 'Total Amount (Rs)', 'Customer', 'Created At'];
    const rows = filteredExports.map(item => [
      item.title,
      item.format.toUpperCase(),
      item.category,
      item.fileName,
      item.fileSize || `${Math.round(parseFileSizeKb(item))} KB`,
      item.recordCount ?? '',
      item.totalAmount ?? '',
      item.customerName || '',
      new Date(item.createdAt).toLocaleString()
    ]);
    downloadCSV(
      `Export_Archive_Manifest_${new Date().toISOString().split('T')[0]}`,
      headers,
      rows,
      `Archived Documents Listed: ${filteredExports.length} | Storage Footprint: ${exportVaultMetrics.storageLabel}`
    );
    setQuickExportFeedback('manifest');
    setTimeout(() => setQuickExportFeedback(null), 2200);
  };

  const toggleSelectExport = (id: string) => {
    setSelectedExportIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectAllFilteredExports = () => {
    const visibleIds = filteredExports.map(i => i.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedExportIds.includes(id));
    if (allSelected) {
      setSelectedExportIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedExportIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleBatchDownloadSelected = async () => {
    if (selectedExportIds.length === 0) return;
    setBulkActionBusy(true);
    try {
      const targets = exportedItems.filter(i => selectedExportIds.includes(i.id));
      for (const item of targets) {
        await handleDownloadItem(item);
      }
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleBatchDeleteConfirmed = () => {
    selectedExportIds.forEach(id => {
      deleteExportedItem(id);
      if (previewItem?.id === id) setPreviewItem(null);
    });
    setSelectedExportIds([]);
    setShowBulkDeleteConfirm(false);
  };

  const handleExportCustomBlueprintJPG = async () => {
    try {
      setIsExportingBlueprint(true);
      await exportBlueprintJPG({
        diameter: calcDiameter,
        spokes: calcDiameter >= 24 ? 16 : 12,
        gauge: calcGauge,
        color: calcColor,
        hasMono: calcHasMono,
        weightKg: totalEstimatedWeightKg,
        price: estimatedWholesalePrice,
        companyName
      });
      setBlueprintSuccess(true);
      setTimeout(() => setBlueprintSuccess(false), 2500);
    } catch (err) {
      console.error('Error generating blueprint JPG', err);
    } finally {
      setIsExportingBlueprint(false);
    }
  };

  const handleExportProductBlueprintJPG = async (prod: Product) => {
    try {
      setIsExportingBlueprint(true);
      const cardEng = resolveCardEngineering(prod);
      await exportBlueprintJPG({
        diameter: cardEng.sizeVal,
        spokes: cardEng.sizeVal >= 24 ? 16 : cardEng.sizeVal >= 18 ? 12 : 8,
        pipeDiameter: cardEng.effectiveSpec.diameterInches || (prod.cat?.toLowerCase().includes('pedestal') ? '1"' : '3/4"'),
        gauge: cardEng.activeGauge,
        color: cardEng.activeColor,
        hasMono: cardEng.effectiveSpec.hasSafetySlit ?? true,
        weightKg: cardEng.unitWeightKg,
        price: prod.price,
        companyName
      });
      setBlueprintSuccess(true);
      setTimeout(() => setBlueprintSuccess(false), 2500);
    } catch (err) {
      console.error('Error generating product blueprint JPG', err);
    } finally {
      setIsExportingBlueprint(false);
    }
  };

  const openProductViewer = (prod: Product, initialMode?: '3d' | 'blueprint' | 'photo') => {
    const cardEng = resolveCardEngineering(prod);
    const qty = selectedQtys[prod.id] || 1;
    setSelectedProduct(prod);
    setViewerMediaMode(initialMode ?? (prod.imageUrl ? 'photo' : 'blueprint'));
    setViewerOrderUnit('pcs');
    setViewerTargetKgInput((qty * cardEng.unitWeightKg).toFixed(2));
  };

  const handleDeleteConfirmed = () => {
    if (itemToDelete) {
      deleteExportedItem(itemToDelete.id);
      setSelectedExportIds(prev => prev.filter(id => id !== itemToDelete.id));
      if (previewItem?.id === itemToDelete.id) setPreviewItem(null);
      setItemToDelete(null);
    }
  };

  const handleClearAllConfirmed = () => {
    clearAllExportedItems();
    setSelectedExportIds([]);
    setPreviewItem(null);
    setShowClearAllConfirm(false);
  };

  const handleDownloadItem = async (item: ExportedItem) => {
    try {
      setDownloadFeedbackId(item.id);
      triggerHaptic('success');
      let dataUrl = item.dataUrl;
      if (!dataUrl) {
        const fullExports = await getAllExportsFromIndexedDb();
        const found = fullExports.find(i => i.id === item.id);
        if (found?.dataUrl) dataUrl = found.dataUrl;
      }

      await triggerUniversalDownload({
        fileName: item.fileName,
        content:
          dataUrl ||
          `${companyName} Export Archive\nDocument: ${item.title}\nFormat: ${item.format.toUpperCase()}\nCreated: ${item.createdAt}\n${item.description || ''}`,
        dataUrl,
        format: item.format,
        title: item.title
      });
      setTimeout(() => setDownloadFeedbackId(null), 2500);
    } catch (err) {
      console.warn('Download error:', err);
      setDownloadFeedbackId(null);
    }
  };

  const handleShareItem = async (item: ExportedItem) => {
    try {
      setSharingFeedbackId(item.id);
      triggerHaptic('click');
      let dataUrl = item.dataUrl;
      if (!dataUrl) {
        const fullExports = await getAllExportsFromIndexedDb();
        const found = fullExports.find(i => i.id === item.id);
        if (found?.dataUrl) dataUrl = found.dataUrl;
      }

      const resolvedMime =
        item.format === 'jpg'
          ? 'image/jpeg'
          : item.format === 'pdf'
          ? 'application/pdf'
          : item.format === 'json'
          ? 'application/json'
          : 'text/csv';

      await shareExportFile({
        fileName: item.fileName,
        dataUrl,
        format: item.format,
        title: item.title,
        mimeType: resolvedMime
      });
      setTimeout(() => setSharingFeedbackId(null), 2500);
    } catch (err) {
      console.warn('Share error:', err);
      setSharingFeedbackId(null);
    }
  };

  // Catalog Filters & Sorting
  const categories = useMemo(
    () => ['All', ...Array.from(new Set(products.map(p => p.cat).filter(Boolean)))],
    [products]
  );

  const sizeOptionsForGallery = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      if (selectedCat !== 'All' && p.cat !== selectedCat) continue;
      const dim = normalizeSizeDimension(p.size);
      if (!dim) continue;
      counts.set(dim, (counts.get(dim) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => extractLengthNumber(a) - extractLengthNumber(b))
      .map(([label, count]) => ({ label, count }));
  }, [products, selectedCat]);

  const gaugeOptionsForGallery = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      if (selectedCat !== 'All' && p.cat !== selectedCat) continue;
      const spec = customBlueprints[p.id] || p.blueprintSpecs;
      const g = (spec?.gauge || p.gauge || '16 Gauge').trim();
      counts.set(g, (counts.get(g) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => (parseInt(a, 10) || 99) - (parseInt(b, 10) || 99))
      .map(([label, count]) => ({ label, count }));
  }, [products, selectedCat, customBlueprints]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter(p => {
      if (selectedCat !== 'All' && p.cat !== selectedCat) return false;

      const cardEng = resolveCardEngineering(p);
      const unitKg = cardEng.unitWeightKg;
      const effectiveGauge = cardEng.activeGauge.trim();

      if (sizeFilter !== 'all') {
        const pDim = normalizeSizeDimension(p.size);
        if (pDim !== sizeFilter) return false;
      }

      if (gaugeFilter !== 'all' && effectiveGauge !== gaugeFilter) return false;

      if (weightBandFilter === 'light' && unitKg > 0.5) return false;
      if (weightBandFilter === 'medium' && (unitKg <= 0.5 || unitKg > 1.0)) return false;
      if (weightBandFilter === 'heavy' && unitKg <= 1.0) return false;

      const rawColor = isRawFinish(p.color);
      if (finishFilter === 'raw' && !rawColor) return false;
      if (finishFilter === 'painted' && rawColor) return false;

      if (q) {
        const bomText = (p.recipe || []).map(r => r.material).join(' ').toLowerCase();
        const hay = `${p.name} ${p.cat || ''} ${p.size || ''} ${p.color || ''} ${effectiveGauge} ${formatWeightKg(unitKg)} ${p.weight || ''} ${bomText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const getProductKg = (prod: Product) => resolveCardEngineering(prod).unitWeightKg;

    list.sort((a, b) => {
      switch (sortBy) {
        case 'price_asc':
          return (a.price || 0) - (b.price || 0);
        case 'price_desc':
          return (b.price || 0) - (a.price || 0);
        case 'weight_asc':
          return getProductKg(a) - getProductKg(b);
        case 'weight_desc':
          return getProductKg(b) - getProductKg(a);
        case 'rate_per_kg_asc': {
          const rA = (a.price || 0) / Math.max(0.01, getProductKg(a));
          const rB = (b.price || 0) / Math.max(0.01, getProductKg(b));
          return rA - rB;
        }
        case 'length_asc':
          return extractLengthNumber(a.size) - extractLengthNumber(b.size);
        case 'length_desc':
          return extractLengthNumber(b.size) - extractLengthNumber(a.size);
        case 'name':
        default:
          return a.name.localeCompare(b.name);
      }
    });
    return list;
  }, [
    products,
    selectedCat,
    sizeFilter,
    gaugeFilter,
    weightBandFilter,
    finishFilter,
    searchQuery,
    sortBy,
    customBlueprints,
    selectedSizes,
    selectedGauges,
    selectedWeightsKg
  ]);

  const handleAddWithFeedback = (product: Product) => {
    const cardEng = resolveCardEngineering(product);
    const chosenQty = selectedQtys[product.id] || 1;
    onAddToCart(
      {
        ...product,
        gauge: cardEng.activeGauge,
        weight: formatWeightKg(cardEng.unitWeightKg),
        blueprintSpecs: cardEng.effectiveSpec
      },
      cardEng.activeColor,
      cardEng.chosenSize,
      chosenQty
    );
    setCartFeedback(product.id);
    setTimeout(() => setCartFeedback(null), 1600);
  };

  const toggleCompareProduct = (id: number) => {
    setCompareIds(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const comparedProducts = useMemo(
    () => products.filter(p => compareIds.includes(p.id)),
    [products, compareIds]
  );

  // Print spec sheet for EITHER the inspected catalog product OR the active CAD Designer model
  const handlePrintSpecSheet = (targetProduct?: Product) => {
    const p = targetProduct || currentBlueprintProduct;
    const cardEng = targetProduct ? resolveCardEngineering(targetProduct) : null;
    const spec = (cardEng ? cardEng.effectiveSpec : currentBlueprintSpecs) || undefined;
    const unitKg = cardEng ? cardEng.unitWeightKg : totalEstimatedWeightKg;
    const ratePerKg = unitKg > 0 ? Math.round((p.price || 0) / unitKg) : 0;
    const clampDesc = !spec
      ? 'Dual Clamps (Top + Bottom)'
      : spec.hasTopClamp && spec.hasBottomClamp
      ? `Dual ${formatClampTypeLabel(spec.clampStyle)} Clamps (${spec.clampSize || '3/4"'} · ${spec.clampGauge || '16G'})`
      : !spec.hasTopClamp && !spec.hasBottomClamp
      ? 'Bare Pipe (Without Clamps)'
      : spec.hasTopClamp
      ? `Top ${formatClampTypeLabel(spec.clampStyle)} Clamp Only`
      : `Bottom ${formatClampTypeLabel(spec.clampStyle)} Coupler Only`;
    const bomRowsHtml =
      p.recipe && p.recipe.length > 0
        ? p.recipe
            .map(
              r =>
                `<tr><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${r.material}</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:bold;">${
                  r.weightPerUnit ? `${r.weightPerUnit} kg` : `${r.itemsPerUnit || 1} pcs`
                }</td></tr>`
            )
            .join('')
        : `<tr><td style="padding:6px 8px;">M.S. Steel Pipe (${spec?.gauge || p.gauge || '16 Gauge'})</td><td style="padding:6px 8px;text-align:right;font-weight:bold;">${formatWeightKg(unitKg)}</td></tr>`;

    const html = `
      <div style="font-family: Arial, sans-serif; padding: 24px; color: #0f172a; max-width: 800px; margin: 0 auto;">
        <div style="border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px;">
          <h1 style="margin: 0; font-size: 22px; font-weight: bold;">${companyName}</h1>
          <p style="margin: 4px 0 0 0; color: #64748b; font-size: 13px;">Fan Rod Technical Specification & Engineering Spec Sheet</p>
          <h2 style="margin: 12px 0 0 0; font-size: 17px; color: #b45309;">${p.name}</h2>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; font-size: 13px;">
          <div style="background: #f8fafc; padding: 12px 14px; border-radius: 8px; border: 1px solid #e2e8f0;">
            <p style="margin: 0 0 6px 0;"><strong>Category:</strong> ${p.cat}</p>
            <p style="margin: 0 0 6px 0;"><strong>Dimensions:</strong> ${spec ? `${spec.lengthInches}" × Ø${spec.diameterInches || '3/4"'}` : p.size || '18 inch'}</p>
            <p style="margin: 0 0 6px 0;"><strong>Pipe Gauge:</strong> ${spec?.gauge || p.gauge || '16 Gauge'}</p>
            <p style="margin: 0;"><strong>Surface Finish:</strong> ${spec?.finishColor || p.color || 'Raw'}</p>
          </div>
          <div style="background: #f8fafc; padding: 12px 14px; border-radius: 8px; border: 1px solid #e2e8f0;">
            <p style="margin: 0 0 6px 0;"><strong>Clamps:</strong> ${clampDesc}</p>
            <p style="margin: 0 0 6px 0;"><strong>Bore Hole:</strong> Ø ${spec?.holeSizeMm || 8} mm</p>
            <p style="margin: 0 0 6px 0;"><strong>Unit Weight:</strong> ${formatWeightKg(unitKg)} (${Math.round(unitKg * 1000)} g)</p>
            <p style="margin: 0;"><strong>Wholesale Rate:</strong> ${fmt(p.price)} / pc (~${fmt(ratePerKg)} / kg)</p>
          </div>
        </div>

        <h3 style="margin: 16px 0 8px 0; font-size: 14px; text-transform: uppercase; color: #334155;">Bill of Materials (Per Unit)</h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 12px; border: 1px solid #e2e8f0;">
          <thead>
            <tr style="background: #f1f5f9;">
              <th style="padding: 8px; text-align: left; border-bottom: 1px solid #cbd5e1;">Material / Component</th>
              <th style="padding: 8px; text-align: right; border-bottom: 1px solid #cbd5e1;">Consumption</th>
            </tr>
          </thead>
          <tbody>${bomRowsHtml}</tbody>
        </table>

        <div style="border: 1px dashed #cbd5e1; padding: 12px; text-align: center; border-radius: 8px; margin-top: 18px;">
          <p style="margin: 0; font-size: 11px; color: #64748b;">
            ${companyName} · Printed ${new Date().toLocaleDateString()} · Gujrat Industrial Estate
          </p>
        </div>
      </div>
    `;
    triggerDirectPrint({
      html,
      title: `${p.name} Spec Sheet`
    });
  };

  const handlePrintCatalogLookbook = () => {
    const rows = filteredProducts
      .map((p, idx) => {
        const spec = customBlueprints[p.id] || p.blueprintSpecs;
        const unitKg = resolveProductWeightKg(p, spec, spec?.lengthInches || extractLengthNumber(p.size));
        const ratePerKg = unitKg > 0 ? Math.round((p.price || 0) / unitKg) : 0;
        return `
          <tr>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${idx + 1}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;font-weight:bold;">${p.name}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${p.cat || '—'}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${spec ? `${spec.lengthInches}"` : p.size || '—'}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${spec?.gauge || p.gauge || '16G'}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${formatWeightKg(unitKg)}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${isRawFinish(p.color) ? 'Raw / Unpainted' : p.color}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:bold;">${fmt(p.price)} <span style="color:#64748b;font-weight:normal;">(${fmt(ratePerKg)}/kg)</span></td>
          </tr>`;
      })
      .join('');

    const html = `
      <div style="font-family: Arial, sans-serif; padding: 24px; color: #0f172a;">
        <div style="border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; display:flex; justify-content:space-between; align-items:flex-end;">
          <div>
            <h1 style="margin:0;font-size:20px;">${companyName} — Product Catalog & Wholesale Rate Sheet</h1>
            <p style="margin:4px 0 0 0;font-size:12px;color:#64748b;">Category: ${selectedCat} · Models: ${filteredProducts.length}</p>
          </div>
          <span style="font-size:11px;color:#64748b;">Generated ${new Date().toLocaleDateString()}</span>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">#</th>
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">Rod Model</th>
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">Category</th>
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">Length</th>
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">Gauge</th>
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">Weight (kg)</th>
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">Finish</th>
              <th style="padding:8px;text-align:right;border-bottom:1px solid #cbd5e1;">Rate (pc / kg)</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
    triggerDirectPrint({ html, title: `${companyName} Wholesale Catalog` });
  };

  // KPI metrics
  const galleryMetrics = useMemo(() => {
    const customSpecCount = products.filter(p => Boolean(customBlueprints[p.id] || p.blueprintSpecs)).length;
    const avgRate =
      products.length > 0 ? Math.round(products.reduce((s, p) => s + (p.price || 0), 0) / products.length) : 0;
    const minRate = products.length > 0 ? Math.min(...products.map(p => p.price || 0)) : 0;
    const maxRate = products.length > 0 ? Math.max(...products.map(p => p.price || 0)) : 0;
    const totalUnitKg = products.reduce((s, p) => {
      const spec = customBlueprints[p.id] || p.blueprintSpecs;
      return s + resolveProductWeightKg(p, spec, spec?.lengthInches || extractLengthNumber(p.size));
    }, 0);
    const avgWeightKg = products.length > 0 ? Math.round((totalUnitKg / products.length) * 100) / 100 : 0.85;
    const avgRatePerKg = totalUnitKg > 0 ? Math.round(products.reduce((s, p) => s + (p.price || 0), 0) / totalUnitKg) : 0;
    return { customSpecCount, avgRate, minRate, maxRate, avgWeightKg, avgRatePerKg };
  }, [products, customBlueprints]);

  return (
    <div className="space-y-5 max-w-7xl max-w-full overflow-x-hidden break-words mx-auto font-mono text-[var(--text)]">
      {/* Executive Header & View Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[var(--steel-line)] pb-4 font-sans">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="bg-[var(--panel-raised)] rounded-xl p-1.5 px-2.5 border border-[var(--steel-line)] shrink-0 hidden sm:flex items-center justify-center">
            <img
              src="/falcon-theme-rod-logo.svg"
              alt={companyName}
              className="h-10 w-auto object-contain select-none"
            />
          </div>
          <div>
            <div className="flex items-center gap-2 text-[var(--yellow)] font-mono text-xs font-semibold uppercase tracking-wider mb-0.5">
              <Images size={15} />
              <span>Technical Product Gallery & Blueprint Showcase</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-serif font-black tracking-tight text-[var(--text)]">
              {t('gallery_title') === 'gallery_title' ? 'Fan Rod Blueprint Gallery & Visual Catalog' : t('gallery_title')}
            </h2>
            <p className="text-xs text-[var(--text-dim)] font-mono mt-0.5">
              Interactive CAD engineering drawings, variant ordering, side-by-side comparison & export vault.
            </p>
          </div>
        </div>

        {/* Navigation Tabs + POS Shortcut */}
        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <div className="flex flex-wrap items-center bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-1 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'catalog'
                  ? 'bg-[var(--yellow)] text-black shadow-sm'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <Package size={14} />
              <span>Visual Catalog</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('custom_designer')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'custom_designer'
                  ? 'bg-[var(--yellow)] text-black shadow-sm'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <Compass size={14} />
              <span>CAD Designer</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const currentProd: Product =
                  typeof selectedCatalogProductId === 'number'
                    ? products.find(p => p.id === selectedCatalogProductId) || filteredProducts[0] || products[0]
                    : currentBlueprintProduct;
                setBlueprintStudioProduct(currentProd);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition border border-[var(--steel-line)] bg-[var(--panel)] text-[var(--text)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] whitespace-nowrap shrink-0 cursor-pointer"
              title="Open fullscreen CAD Studio modal"
            >
              <Wrench size={13} />
              <span>Blueprint Studio</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('exports')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'exports'
                  ? 'bg-[var(--yellow)] text-black shadow-sm'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <ImageIcon size={14} />
              <span>Export Archive ({exportedItems.length})</span>
            </button>
          </div>

          {onNavigateToPos && (
            <button
              type="button"
              onClick={onNavigateToPos}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-mono font-bold text-[var(--text)] transition whitespace-nowrap shrink-0 cursor-pointer"
              title="Switch to POS Catalog & Cart Billing"
            >
              <ShoppingCart size={14} className="text-[var(--yellow)]" />
              <span>POS Cart</span>
              <ArrowRight size={12} />
            </button>
          )}
        </div>
      </div>

      {/* 4-Column Gallery Overview Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">Showcase Models</div>
          <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-bold text-[var(--text)]">{products.length} Rods</span>
            <span className="text-[11px] text-[var(--text-dim)]">{Math.max(1, categories.length - 1)} Categories</span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">Engineered CAD Specs</div>
          <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-bold text-[var(--yellow)]">{galleryMetrics.customSpecCount} Linked</span>
            <span className="text-[11px] text-[var(--text-dim)]">Custom tolerances</span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">Wholesale Rate &amp; Weight Band</div>
          <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-bold text-[var(--green)]">{fmt(galleryMetrics.avgRatePerKg)}/kg</span>
            <span className="text-[11px] text-[var(--text-dim)]">
              Avg {formatWeightKg(galleryMetrics.avgWeightKg)} · {fmt(galleryMetrics.avgRate)}/pc
            </span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">Saved Export Vault</div>
          <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-bold text-[var(--text)]">{exportedItems.length} Files</span>
            <span className="text-[11px] text-[var(--text-dim)]">
              {exportedItems.filter(i => i.format === 'jpg').length} JPG · {exportedItems.filter(i => i.format === 'pdf').length} PDF
            </span>
          </div>
        </div>
      </div>

      {/* TAB 1: VISUAL FINISHED CATALOG */}
      {activeTab === 'catalog' && (
        <div className="space-y-4">
          {/* Search, Category, Size Chips, Finish & Sort Controls */}
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {categories.map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCat(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                      selectedCat === cat
                        ? 'bg-[var(--yellow)] text-black font-bold'
                        : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handlePrintCatalogLookbook}
                disabled={filteredProducts.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-mono font-semibold text-[var(--text)] transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                title="Print filtered visual rate catalog"
              >
                <Printer size={13} />
                <span>Print Catalog ({filteredProducts.length})</span>
              </button>
            </div>

            {/* Dimension / Size Quick Filter Chips */}
            {sizeOptionsForGallery.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                <span className="text-[11px] text-[var(--text-dim)] flex items-center gap-1 mr-1 whitespace-nowrap shrink-0">
                  <Ruler size={12} />
                  <span>Size:</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSizeFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    sizeFilter === 'all'
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  All Sizes
                </button>
                {sizeOptionsForGallery.map(opt => {
                  const isActive = sizeFilter === opt.label;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setSizeFilter(prev => (prev === opt.label ? 'all' : opt.label))}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-[var(--yellow)] text-black font-bold'
                          : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="tabular-nums text-[10px] opacity-75">({opt.count})</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Gauge & Pipe Weight (kg) Filter Chips */}
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[11px] text-[var(--text-dim)] flex items-center gap-1 mr-1 whitespace-nowrap shrink-0">
                <Scale size={12} />
                <span>Gauge &amp; kg:</span>
              </span>
              <button
                type="button"
                onClick={() => setGaugeFilter('all')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  gaugeFilter === 'all'
                    ? 'bg-[var(--yellow)] text-black font-bold'
                    : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                All Gauges
              </button>
              {gaugeOptionsForGallery.map(opt => {
                const isActive = gaugeFilter === opt.label;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setGaugeFilter(prev => (prev === opt.label ? 'all' : opt.label))}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-[var(--yellow)] text-black font-bold'
                        : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="tabular-nums text-[10px] opacity-75">({opt.count})</span>
                  </button>
                );
              })}

              <span className="h-4 w-px bg-[var(--steel-line)] mx-1 hidden sm:inline-block" />

              {[
                { id: 'all' as GalleryWeightBand, label: 'All Weights (kg)' },
                { id: 'light' as GalleryWeightBand, label: '≤ 0.50 kg' },
                { id: 'medium' as GalleryWeightBand, label: '0.51–1.00 kg' },
                { id: 'heavy' as GalleryWeightBand, label: '> 1.00 kg' }
              ].map(wb => (
                <button
                  key={wb.id}
                  type="button"
                  onClick={() => setWeightBandFilter(prev => (prev === wb.id && wb.id !== 'all' ? 'all' : wb.id))}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    weightBandFilter === wb.id
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {wb.label}
                </button>
              ))}
            </div>

            {/* Search + Finish + Sort Row */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <div className="relative sm:col-span-6">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search fan rods by name, size (18 inch), weight (kg), gauge, finish..."
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg pl-9 pr-8 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--text-dim)] focus:outline-none focus:border-[var(--yellow)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="sm:col-span-3">
                <select
                  value={finishFilter}
                  onChange={e => setFinishFilter(e.target.value as GalleryFinishFilter)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                >
                  <option value="all">All Finishes</option>
                  <option value="painted">Painted / Coated</option>
                  <option value="raw">Raw / Unpainted</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <select
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value as GallerySortKey)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                >
                  <option value="name">Sort: Name (A–Z)</option>
                  <option value="price_asc">Sort: Price / pc (Low → High)</option>
                  <option value="price_desc">Sort: Price / pc (High → Low)</option>
                  <option value="weight_asc">Sort: Weight (Light → Heavy kg)</option>
                  <option value="weight_desc">Sort: Weight (Heavy → Light kg)</option>
                  <option value="rate_per_kg_asc">Sort: Rate per kg (Low → High)</option>
                  <option value="length_asc">Sort: Length (Short → Long)</option>
                  <option value="length_desc">Sort: Length (Long → Short)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Side-by-Side Comparison Matrix when >= 1 selected (expandable matrix when >= 2) */}
          {comparedProducts.length > 0 && (
            <div className="bg-[var(--panel)] border border-[var(--yellow)]/50 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitCompare size={16} className="text-[var(--yellow)]" />
                  <span className="font-serif font-bold text-sm text-[var(--text)]">
                    Side-by-Side Rod Comparison ({comparedProducts.length}/3 selected)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCompareIds([])}
                  className="text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  Clear Comparison
                </button>
              </div>

              {comparedProducts.length < 2 ? (
                <p className="text-xs text-[var(--text-dim)]">
                  Select at least 1 more rod card using the Compare toggle to inspect engineering specifications side-by-side.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--steel-line)] text-[var(--text-dim)]">
                        <th className="py-2 pr-3">Specification</th>
                        {comparedProducts.map(cp => (
                          <th key={cp.id} className="py-2 px-3 text-[var(--text)] font-serif font-bold">
                            {cp.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--steel-line)]/50 tabular-nums">
                      <tr>
                        <td className="py-2 pr-3 text-[var(--text-dim)]">Category</td>
                        {comparedProducts.map(cp => (
                          <td key={cp.id} className="py-2 px-3">{cp.cat}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-[var(--text-dim)]">Length / Dimension</td>
                        {comparedProducts.map(cp => {
                          const spec = customBlueprints[cp.id] || cp.blueprintSpecs;
                          return (
                            <td key={cp.id} className="py-2 px-3 font-semibold">
                              {spec ? `${spec.lengthInches}" × Ø${spec.diameterInches || '3/4"'}` : cp.size || '18 inch'}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-[var(--text-dim)]">Pipe Gauge &amp; Weight (kg)</td>
                        {comparedProducts.map(cp => {
                          const spec = customBlueprints[cp.id] || cp.blueprintSpecs;
                          const cpKg = resolveProductWeightKg(cp, spec, spec?.lengthInches || extractLengthNumber(cp.size));
                          return (
                            <td key={cp.id} className="py-2 px-3 font-semibold">
                              {spec?.gauge || cp.gauge || '16 Gauge'} · {formatWeightKg(cpKg)}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-[var(--text-dim)]">Finish &amp; Clamps</td>
                        {comparedProducts.map(cp => {
                          const spec = customBlueprints[cp.id] || cp.blueprintSpecs;
                          const clampTxt = !spec || (spec.hasTopClamp && spec.hasBottomClamp) ? 'Dual Clamps' : 'Custom / Bare';
                          return (
                            <td key={cp.id} className="py-2 px-3">
                              {cp.color || 'Raw'} · {clampTxt}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-[var(--text-dim)]">Wholesale Rate (pc / kg)</td>
                        {comparedProducts.map(cp => {
                          const spec = customBlueprints[cp.id] || cp.blueprintSpecs;
                          const cpKg = resolveProductWeightKg(cp, spec, spec?.lengthInches || extractLengthNumber(cp.size));
                          const rateKg = cpKg > 0 ? Math.round((cp.price || 0) / cpKg) : 0;
                          return (
                            <td key={cp.id} className="py-2 px-3 font-bold text-[var(--green)]">
                              {fmt(cp.price)} / pc <span className="text-[var(--yellow)] font-normal">({fmt(rateKg)}/kg)</span>
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Product Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProducts.map(product => {
              const cardEng = resolveCardEngineering(product);
              const {
                savedSpec,
                effectiveSpec,
                chosenSize,
                sizeVal,
                activeColor,
                activeGauge,
                unitWeightKg,
                autoComputedKg,
                hasManualOverride,
                hasUnsavedChanges
              } = cardEng;
              const unitWeightLabel = formatWeightKg(unitWeightKg);
              const ratePerKg = unitWeightKg > 0 ? Math.round((product.price || 0) / unitWeightKg) : 0;
              const activeQty = selectedQtys[product.id] || 1;
              const totalOrderKg = Math.round(activeQty * unitWeightKg * 100) / 100;
              const isAdded = cartFeedback === product.id;
              const isSpecSaved = savedSpecFeedbackId === product.id;
              const isCompared = compareIds.includes(product.id);
              const isExpanded = !!expandedCardIds[product.id];
              const cardDiaLabel = effectiveSpec.diameterInches || effectiveSpec.clampSize || '3/4"';
              const cardDiaMm = formatDiameterMm(cardDiaLabel);
              const cardWallMm = getGaugeWallMm(activeGauge);
              const cardIdMm = Math.max(1, Math.round((parseFloat(cardDiaMm) - 2 * cardWallMm) * 10) / 10);
              const cardWeightBreakdown = computeRodSpecsWeightKg({
                rodType: effectiveSpec.rodType,
                lengthInches: sizeVal,
                diameterInches: cardDiaLabel,
                clampSize: effectiveSpec.clampSize,
                gauge: activeGauge,
                clampGauge: effectiveSpec.clampGauge,
                hasTopClamp: effectiveSpec.hasTopClamp,
                hasBottomClamp: effectiveSpec.hasBottomClamp,
                hasSafetySlit: effectiveSpec.hasSafetySlit
              });

              return (
                <div
                  key={product.id}
                  className={`product-gallery-card bg-[var(--panel)] border rounded-2xl p-4 flex flex-col justify-between group ${
                    isCompared ? 'border-[var(--yellow)]' : 'border-[var(--steel-line)] hover:border-[var(--yellow)]/60'
                  }`}
                >
                  <div>
                    <FanRodWireframe
                      sizeInches={sizeVal}
                      colorName={activeColor}
                      wireGauge={activeGauge}
                      weightKg={unitWeightKg}
                      imageUrl={product.imageUrl}
                      specs={effectiveSpec}
                    />

                    {/* Metadata */}
                    <div className="mt-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--yellow)] truncate tabular-nums">
                            {product.cat}
                            {savedSpec ? ' · Custom CAD' : ''}
                            {` · ${activeGauge} · ${unitWeightLabel}`}
                          </div>
                          <h3 className="font-serif font-bold text-sm sm:text-base text-[var(--text)] group-hover:text-[var(--yellow)] transition-colors line-clamp-1">
                            {product.name}
                          </h3>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <span className="font-bold text-sm sm:text-base text-[var(--green)]">
                            {fmt(product.price)}
                          </span>
                          <span className="block text-[10px] text-[var(--text-dim)]">
                            / pc · <span className="text-[var(--yellow)] font-semibold">{fmt(ratePerKg)}/kg</span>
                          </span>
                        </div>
                      </div>

                      {/* Click-to-Expand Engineering Specs & Component Metrics Card Section */}
                      <div className="border-y border-[var(--steel-line)]">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedCardIds(prev => ({ ...prev, [product.id]: !prev[product.id] }))
                          }
                          className="w-full py-2 text-left cursor-pointer hover:bg-[var(--panel-raised)]/40 transition-colors rounded focus:outline-none"
                          title={isExpanded ? 'Collapse engineering specifications' : 'Expand full engineering specifications and component metrics'}
                        >
                          <div className="grid grid-cols-3 gap-2 text-center text-[11px] tabular-nums">
                            <div>
                              <span className="text-[10px] text-[var(--text-dim)] block">Length</span>
                              <span className="font-bold text-[var(--text)]">{sizeVal}&quot;</span>
                            </div>
                            <div>
                              <span className="text-[10px] text-[var(--text-dim)] block">Gauge · Clamps</span>
                              <span className="font-bold text-[var(--text)]">
                                {activeGauge.replace(' Gauge', 'G')} ·{' '}
                                {effectiveSpec.hasTopClamp && effectiveSpec.hasBottomClamp
                                  ? 'Dual'
                                  : !effectiveSpec.hasTopClamp && !effectiveSpec.hasBottomClamp
                                  ? 'Bare'
                                  : effectiveSpec.hasTopClamp
                                  ? 'Top'
                                  : 'Bottom'}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-[var(--text-dim)] block">Weight (kg)</span>
                              <span className="font-bold text-[var(--yellow)]">{unitWeightLabel}</span>
                              {activeQty > 1 && (
                                <span className="block text-[9px] text-[var(--text-dim)]">
                                  Batch: {totalOrderKg.toFixed(2)} kg
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="mt-1.5 flex items-center justify-center gap-1 text-[10px] font-mono text-[var(--text-dim)] hover:text-[var(--yellow)]">
                            <span>{isExpanded ? 'Hide Engineering Specs' : 'Engineering Specs & Metrics'}</span>
                            {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="pb-2.5 pt-2 border-t border-[var(--steel-line)]/70 space-y-1.5 font-mono text-[10px] tabular-nums">
                            <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                              <div>
                                <span className="block text-[9px] text-[var(--text-dim)]">Pipe OD / ID / Wall</span>
                                <span className="font-semibold text-[var(--text)]">
                                  Ø{cardDiaLabel} ({cardDiaMm}mm) · ID {cardIdMm}mm · {cardWallMm.toFixed(2)}mm
                                </span>
                              </div>
                              <div>
                                <span className="block text-[9px] text-[var(--text-dim)]">Metric Length &amp; Price/kg</span>
                                <span className="font-semibold text-[var(--text)]">
                                  {Math.round(sizeVal * 25.4)}mm · {fmt(ratePerKg)}/kg
                                </span>
                              </div>
                              <div>
                                <span className="block text-[9px] text-[var(--text-dim)]">Weight Breakdown</span>
                                <span className="font-semibold text-[var(--yellow)]">
                                  Pipe {cardWeightBreakdown.pipeWeightKg.toFixed(2)} + Clamp{' '}
                                  {cardWeightBreakdown.fittingsWeightKg.toFixed(2)} kg
                                </span>
                              </div>
                              <div>
                                <span className="block text-[9px] text-[var(--text-dim)]">Clamp Assembly</span>
                                <span className="font-semibold text-sky-400">
                                  {formatClampTypeLabel(effectiveSpec.clampStyle)} ({effectiveSpec.clampGauge || activeGauge})
                                </span>
                              </div>
                              <div>
                                <span className="block text-[9px] text-[var(--text-dim)]">Drilled Bores &amp; Pin</span>
                                <span className="text-[var(--text)]">
                                  Ø{effectiveSpec.holeSizeMm || 8}mm · Top {effectiveSpec.topHoleCount ?? 1} / Bot{' '}
                                  {effectiveSpec.bottomHoleCount ?? 2}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[9px] text-[var(--text-dim)]">Ends &amp; Routing</span>
                                <span className="text-[var(--text)] capitalize">
                                  {effectiveSpec.threadType && effectiveSpec.threadType !== 'without_thread'
                                    ? effectiveSpec.threadType.replace(/_/g, ' ')
                                    : 'Plain Ends'}
                                  {effectiveSpec.hasSafetySlit ? ' · Slit' : ''}
                                  {effectiveSpec.hasWireConduit !== false ? ' · Conduit' : ''}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Variant & Batch Quantity Selectors */}
                      <div className="grid grid-cols-3 gap-1.5 pt-0.5 text-[11px]">
                        <div>
                          <label className="block text-[9px] uppercase text-[var(--text-dim)] mb-0.5">Finish</label>
                          <select
                            value={activeColor}
                            onChange={e => setSelectedColors(prev => ({ ...prev, [product.id]: e.target.value }))}
                            className="w-full px-1.5 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none truncate"
                          >
                            {CATALOG_COLOR_CHOICES.map(clr => (
                              <option key={clr} value={clr}>
                                {isRawFinish(clr) ? 'Raw' : clr}
                              </option>
                            ))}
                            {!CATALOG_COLOR_CHOICES.includes(activeColor) && (
                              <option value={activeColor}>{activeColor}</option>
                            )}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[9px] uppercase text-[var(--text-dim)] mb-0.5">Size (in)</label>
                          {customSizeEditingId === product.id ? (
                            <div className="flex items-center gap-0.5 rounded bg-[var(--panel-raised)] border border-[var(--yellow)] px-1 py-0.5">
                              <input
                                type="number"
                                min={0.5}
                                max={240}
                                step="any"
                                autoFocus
                                placeholder="in"
                                value={customSizeDraft}
                                onChange={e => setCustomSizeDraft(e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleApplyCustomCardSize(product.id);
                                  } else if (e.key === 'Escape') {
                                    setCustomSizeEditingId(null);
                                    setCustomSizeDraft('');
                                  }
                                }}
                                className="w-full min-w-0 bg-transparent text-[10px] font-bold text-[var(--yellow)] tabular-nums focus:outline-none"
                                title="Enter custom length in inches"
                              />
                              <button
                                type="button"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => handleApplyCustomCardSize(product.id)}
                                className="p-0.5 rounded bg-[var(--yellow)] text-black hover:opacity-90 cursor-pointer shrink-0"
                                title="Apply custom inches"
                              >
                                <Check size={10} />
                              </button>
                              <button
                                type="button"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => {
                                  setCustomSizeEditingId(null);
                                  setCustomSizeDraft('');
                                }}
                                className="p-0.5 rounded text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer shrink-0"
                                title="Cancel custom size"
                              >
                                <X size={10} />
                              </button>
                            </div>
                          ) : (
                            <select
                              value={chosenSize}
                              onChange={e => {
                                const nextSize = e.target.value;
                                if (nextSize === '__custom__') {
                                  setCustomSizeDraft(String(sizeVal));
                                  setCustomSizeEditingId(product.id);
                                  return;
                                }
                                setSelectedSizes(prev => ({ ...prev, [product.id]: nextSize }));
                                setSelectedWeightsKg(prev => {
                                  if (!(product.id in prev)) return prev;
                                  const copy = { ...prev };
                                  delete copy[product.id];
                                  return copy;
                                });
                              }}
                              className="w-full px-1.5 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                            >
                              {CATALOG_SIZE_CHOICES.map(sz => (
                                <option key={sz} value={sz}>
                                  {sz}
                                </option>
                              ))}
                              {!CATALOG_SIZE_CHOICES.includes(chosenSize) && (
                                <option value={chosenSize}>{chosenSize}</option>
                              )}
                              <option value="__custom__">+ Custom (in)...</option>
                            </select>
                          )}
                        </div>

                        <div>
                          <label className="block text-[9px] uppercase text-[var(--text-dim)] mb-0.5">Qty (pcs / kg)</label>
                          <select
                            value={activeQty}
                            onChange={e => setSelectedQtys(prev => ({ ...prev, [product.id]: parseInt(e.target.value, 10) || 1 }))}
                            className="w-full px-1.5 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] text-[var(--text)] font-bold tabular-nums focus:border-[var(--yellow)] focus:outline-none"
                          >
                            {[1, 5, 10, 25, 50, 100].map(q => (
                              <option key={q} value={q}>
                                {q} pcs ({(q * unitWeightKg).toFixed(1)} kg)
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Inline Pipe Gauge & Weight (kg) Calibration Bar */}
                      <div className="grid grid-cols-12 gap-1.5 items-end pt-0.5 text-[11px]">
                        <div className="col-span-5">
                          <label className="block text-[9px] uppercase text-[var(--text-dim)] mb-0.5">Gauge</label>
                          <select
                            value={activeGauge}
                            onChange={e => {
                              const nextGauge = e.target.value;
                              setSelectedGauges(prev => ({ ...prev, [product.id]: nextGauge }));
                              setSelectedWeightsKg(prev => {
                                if (!(product.id in prev)) return prev;
                                const copy = { ...prev };
                                delete copy[product.id];
                                return copy;
                              });
                            }}
                            className="w-full px-1.5 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                          >
                            {CATALOG_GAUGE_CHOICES.map(g => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                            {!CATALOG_GAUGE_CHOICES.includes(activeGauge) && (
                              <option value={activeGauge}>{activeGauge}</option>
                            )}
                          </select>
                        </div>

                        <div className={hasUnsavedChanges || isSpecSaved ? 'col-span-4' : 'col-span-7'}>
                          <div className="flex items-center justify-between mb-0.5">
                            <label className="text-[9px] uppercase text-[var(--text-dim)]">Wt (kg)</label>
                            {hasManualOverride && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedWeightsKg(prev => {
                                    const copy = { ...prev };
                                    delete copy[product.id];
                                    return copy;
                                  });
                                }}
                                className="text-[9px] text-sky-400 hover:underline cursor-pointer"
                                title={`Reset to ${autoComputedKg.toFixed(2)} kg`}
                              >
                                Auto
                              </button>
                            )}
                          </div>
                          <div className="flex items-center rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] focus-within:border-[var(--yellow)] px-1.5 py-0.5">
                            <input
                              type="number"
                              min={0.05}
                              step={0.01}
                              value={unitWeightKg}
                              onChange={e => {
                                const val = parseFloat(e.target.value);
                                if (Number.isFinite(val) && val > 0) {
                                  setSelectedWeightsKg(prev => ({
                                    ...prev,
                                    [product.id]: Math.round(val * 100) / 100
                                  }));
                                }
                              }}
                              className="w-full bg-transparent text-[10px] font-bold text-[var(--yellow)] tabular-nums focus:outline-none text-right"
                              title="Adjust net weight in kg per piece"
                            />
                            <span className="text-[9px] text-[var(--text-dim)] ml-0.5">kg</span>
                          </div>
                        </div>

                        {(hasUnsavedChanges || isSpecSaved) && (
                          <div className="col-span-3">
                            <button
                              type="button"
                              onClick={() => handleSaveCardWeightGauge(product)}
                              className={`w-full py-1 px-1.5 rounded text-[10px] font-bold flex items-center justify-center gap-0.5 transition cursor-pointer ${
                                isSpecSaved
                                  ? 'bg-[var(--green)] text-white'
                                  : 'bg-amber-500/20 border border-amber-500/40 text-[var(--yellow)] hover:bg-[var(--yellow)] hover:text-black'
                              }`}
                              title="Save adjusted gauge and kg weight to product & CAD blueprint"
                            >
                              {isSpecSaved ? <Check size={11} /> : <Save size={11} />}
                              <span>{isSpecSaved ? 'Saved' : 'Save'}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Card Action Bar */}
                  <div className="mt-3.5 pt-3 border-t border-[var(--steel-line)] space-y-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setBlueprintStudioProduct(product)}
                        className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
                        title="Open interactive Blueprint Studio modal"
                      >
                        <Wrench size={12} className="text-[var(--yellow)]" />
                        <span>Studio</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          handleLoadProductIntoDesigner(product.id);
                          setActiveTab('custom_designer');
                        }}
                        className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
                        title="Edit full engineering parameters in CAD Designer"
                      >
                        <Compass size={12} />
                        <span>CAD Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleCompareProduct(product.id)}
                        className={`p-1.5 rounded-lg border transition cursor-pointer ${
                          isCompared
                            ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                            : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                        title={isCompared ? 'Remove from comparison' : 'Compare specifications'}
                      >
                        <GitCompare size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => openProductViewer(product, '3d')}
                        className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/40 hover:bg-sky-500 hover:text-black text-[11px] font-bold text-sky-400 transition cursor-pointer whitespace-nowrap shrink-0"
                        title="Open interactive 3D model viewer for this product"
                      >
                        <Box size={12} />
                        <span>3D</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openProductViewer(product)}
                        className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer"
                        title="View product image, kg weight, gauge & BOM specification"
                      >
                        <Eye size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setCatalogDeleteTarget(product)}
                        className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--red)] hover:border-[var(--red)] transition cursor-pointer"
                        title="Delete ready blueprint, product photo, or rod model"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('click');
                          const clampLabel = `${formatClampTypeLabel(effectiveSpec.clampStyle)} (${effectiveSpec.clampGauge || activeGauge})`;
                          const threadLabel =
                            effectiveSpec.threadType && effectiveSpec.threadType !== 'without_thread'
                              ? effectiveSpec.threadType.replace(/_/g, ' ')
                              : 'Plain Ends';
                          const baseParams: Parameters<typeof formatProductSpecSmsMessage>[0] = {
                            product,
                            companyName,
                            lengthInches: sizeVal,
                            diameterLabel: cardDiaLabel,
                            diameterMm: cardDiaMm,
                            wallMm: cardWallMm,
                            gauge: activeGauge,
                            colorName: activeColor,
                            unitWeightKg,
                            ratePerKg,
                            clampLabel,
                            threadLabel
                          };
                          const initialMessage = formatProductSpecSmsMessage(baseParams);
                          setProductSmsModal({
                            productId: product.id,
                            baseParams,
                            selectedPresetId: 'live_stock',
                            customerTypeFilter: 'All Customers',
                            availabilityTemplate: '',
                            newPresetLabel: '',
                            phone: '',
                            message: initialMessage,
                            copied: false,
                            settingsOpen: false,
                            editingPresetId: null,
                            draftLabel: '',
                            draftCustomerType: 'Factory / Wholesale',
                            draftStockLine: '',
                            draftCustomBody: ''
                          });
                        }}
                        className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold transition active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                          smsFeedbackId === product.id
                            ? 'bg-sky-500 border-sky-400 text-black'
                            : 'bg-sky-500/15 border-sky-500/45 text-sky-400 hover:bg-sky-500 hover:text-black'
                        }`}
                        title="Customize availability template and dispatch specs via cellular SMS"
                      >
                        {smsFeedbackId === product.id ? <Check size={14} strokeWidth={2.5} /> : <MessageSquare size={14} />}
                        <span>{smsFeedbackId === product.id ? 'SMS Opened' : 'Send via SMS'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddWithFeedback(product)}
                        className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold transition active:scale-[0.98] cursor-pointer tabular-nums truncate ${
                          isAdded ? 'bg-[var(--green)] text-white' : 'bg-[var(--yellow)] text-black hover:opacity-90'
                        }`}
                      >
                        {isAdded ? <Check size={14} /> : <ShoppingCart size={14} />}
                        <span className="truncate">
                          {isAdded
                            ? `Added ${activeQty} pcs`
                            : `Add ${activeQty > 1 ? `${activeQty} pcs ` : ''}· ${fmt(product.price * activeQty)}`}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {filteredProducts.length === 0 && (
            <div className="text-center py-12 border border-dashed border-[var(--steel-line)] rounded-2xl p-6 bg-[var(--panel)] space-y-2.5">
              <Images size={34} className="mx-auto text-[var(--text-dim)] opacity-60" />
              <p className="text-sm font-semibold text-[var(--text)]">No Fan Rods Match Filters</p>
              <p className="text-xs text-[var(--text-dim)]">
                Reset active category, size, gauge, weight, finish, or search criteria to inspect all showcase models.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCat('All');
                  setSizeFilter('all');
                  setGaugeFilter('all');
                  setWeightBandFilter('all');
                  setFinishFilter('all');
                  setSearchQuery('');
                }}
                className="px-4 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer"
              >
                Reset Catalog Filters
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CAD BLUEPRINT DESIGNER & ENGINEERING WORKSHOP */}
      {activeTab === 'custom_designer' && (
        <div className="space-y-4">
          {/* Top Control Bar */}
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-4 flex flex-col gap-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 flex items-center justify-center text-[var(--yellow)] shrink-0">
                  <SlidersHorizontal size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-serif font-black text-base sm:text-lg text-[var(--text)] tracking-tight">
                    CAD Blueprint Designer & Specification Workshop
                  </h3>
                  <p className="text-xs text-[var(--text-dim)] tabular-nums truncate">
                    {calcRodType === 'pedestal' ? 'Pedestal Fan Extension Rod' : 'Ceiling Fan Down-Rod'} ·{' '}
                    {calcDiameter}&quot; ({Math.round(calcDiameter * 25.4)} mm) · Ø{calcClampSize} · {calcGauge} ·{' '}
                    <span className="text-[var(--yellow)] font-semibold">
                      {formatWeightKg(totalEstimatedWeightKg)}
                    </span>{' '}
                    ({fmt(Math.round(estimatedWholesalePrice / Math.max(0.01, totalEstimatedWeightKg)))}/kg)
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 text-xs">
                  <span className="text-[var(--text-dim)] text-[11px] whitespace-nowrap">Load Model:</span>
                  <select
                    value={selectedCatalogProductId}
                    onChange={e => {
                      const val = e.target.value === 'custom' ? 'custom' : parseInt(e.target.value, 10);
                      handleLoadProductIntoDesigner(val);
                    }}
                    className="bg-transparent text-[var(--yellow)] font-bold focus:outline-none cursor-pointer max-w-[180px] truncate"
                  >
                    <option value="custom" className="bg-[var(--panel)] text-[var(--text)]">
                      New Custom Specification
                    </option>
                    {products.map(p => (
                      <option key={p.id} value={p.id} className="bg-[var(--panel)] text-[var(--text)]">
                        {p.name} ({p.size || '18"'})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setBlueprintStudioProduct(currentBlueprintProduct)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-bold text-xs transition cursor-pointer whitespace-nowrap"
                >
                  <Maximize2 size={13} className="text-[var(--yellow)]" />
                  <span>Fullscreen Studio</span>
                </button>

                {typeof selectedCatalogProductId === 'number' && (() => {
                  const loadedProd = products.find(p => p.id === selectedCatalogProductId);
                  if (!loadedProd) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => setCatalogDeleteTarget(loadedProd)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--red)]/10 border border-[var(--red)]/30 hover:bg-[var(--red)] hover:text-white text-[var(--red)] font-bold text-xs transition cursor-pointer whitespace-nowrap"
                      title="Delete loaded blueprint, attached photo, or rod model"
                    >
                      <Trash2 size={13} />
                      <span>Delete</span>
                    </button>
                  );
                })()}
              </div>
            </div>

            {/* Quick Factory Engineering Presets */}
            <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-[var(--steel-line)]/60">
              <span className="text-[11px] text-[var(--text-dim)] mr-1 whitespace-nowrap">Quick Specs:</span>
              {[
                { label: '18" Std Ceiling (16G)', rodType: 'ceiling' as const, lengthInches: 18, od: '3/4"', gauge: '16 Gauge', clampGauge: '16 Gauge', topClamp: true, bottomClamp: true, loadKg: 35 },
                { label: '24" Heavy Ceiling (14G)', rodType: 'ceiling' as const, lengthInches: 24, od: '3/4"', gauge: '14 Gauge', clampGauge: '14 Gauge', topClamp: true, bottomClamp: true, loadKg: 50 },
                { label: '36" Hall Industrial', rodType: 'ceiling' as const, lengthInches: 36, od: '1"', gauge: '14 Gauge', clampGauge: '14 Gauge', topClamp: true, bottomClamp: true, loadKg: 50 },
                { label: '48" Warehouse Long', rodType: 'ceiling' as const, lengthInches: 48, od: '1"', gauge: '14 Gauge', clampGauge: '12 Gauge', topClamp: true, bottomClamp: true, loadKg: 75 },
                { label: '20" Pedestal Column', rodType: 'pedestal' as const, lengthInches: 20, od: '1"', gauge: '16 Gauge', clampGauge: '16 Gauge', topClamp: false, bottomClamp: true, loadKg: 35 }
              ].map(preset => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyEngineeringPreset(preset)}
                  className="px-2.5 py-1 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] transition whitespace-nowrap cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* 2-Column CAD Workshop */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-4 sm:p-5">
            {/* LEFT COLUMN: 6 Engineering Tabs */}
            <div className="lg:col-span-7 flex flex-col space-y-4">
              <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-bold">
                {[
                  { id: 'dimensions', label: '1. Dimensions', icon: Ruler },
                  { id: 'clamps', label: '2. Clamps', icon: Wrench },
                  { id: 'holes', label: '3. Holes & Slits', icon: Sliders },
                  { id: 'threads', label: '4. Threads', icon: Settings2 },
                  { id: 'cotter_pin', label: '5. Cotter Pin', icon: Shield },
                  { id: 'finish_qa', label: '6. Finish & QA', icon: Sparkles }
                ].map(tabItem => {
                  const Icon = tabItem.icon;
                  const isSel = designerTab === tabItem.id;
                  return (
                    <button
                      key={tabItem.id}
                      type="button"
                      onClick={() => setDesignerTab(tabItem.id as any)}
                      className={`flex-1 min-w-[100px] sm:min-w-0 flex items-center justify-center gap-1 py-2 px-2 rounded-lg transition text-[11px] whitespace-nowrap cursor-pointer ${
                        isSel
                          ? 'bg-[var(--yellow)] text-black font-extrabold'
                          : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon size={12} />
                      <span>{tabItem.label}</span>
                    </button>
                  );
                })}
              </div>

              {designerTab === 'dimensions' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                    <label className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">Application Type</label>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setCalcRodType('ceiling');
                          setCalcClampSize('3/4"');
                          setCalcHasMono(true);
                          setCalcCanopyRings(true);
                        }}
                        className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition cursor-pointer ${
                          calcRodType === 'ceiling'
                            ? 'bg-[var(--yellow)]/15 border-[var(--yellow)] text-[var(--text)] font-bold'
                            : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        <div>
                          <span className="block font-bold">Ceiling Fan Down-Rod</span>
                          <span className="text-[10px] text-[var(--text-dim)]">Standard suspended ceiling rod</span>
                        </div>
                        {calcRodType === 'ceiling' && <Check size={14} className="text-[var(--yellow)]" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setCalcRodType('pedestal');
                          setCalcClampSize('1"');
                          setCalcHasMono(false);
                          setCalcCanopyRings(false);
                        }}
                        className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition cursor-pointer ${
                          calcRodType === 'pedestal'
                            ? 'bg-[var(--yellow)]/15 border-[var(--yellow)] text-[var(--text)] font-bold'
                            : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        <div>
                          <span className="block font-bold">Pedestal Extension Rod</span>
                          <span className="text-[10px] text-[var(--text-dim)]">Telescopic / bracket column tube</span>
                        </div>
                        {calcRodType === 'pedestal' && <Check size={14} className="text-[var(--yellow)]" />}
                      </button>
                    </div>
                  </div>

                  {/* Length */}
                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                      <div>
                        <span className="font-bold uppercase text-[var(--text)] block">Pipe Length (1&quot; to 240&quot;)</span>
                        <span className="text-[11px] text-[var(--text-dim)] tabular-nums">
                          {(calcDiameter / 12).toFixed(1)} ft · {Math.round(calcDiameter * 25.4)} mm
                        </span>
                      </div>

                      <div className="flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] px-2.5 py-1">
                        <input
                          type="number"
                          min="1"
                          max="240"
                          step="1"
                          value={calcDiameter}
                          onChange={e => {
                            const val = parseInt(e.target.value, 10);
                            if (!isNaN(val)) setCalcDiameter(Math.max(1, Math.min(240, val)));
                          }}
                          className="w-14 bg-transparent text-right font-bold tabular-nums text-[var(--yellow)] text-sm focus:outline-none"
                        />
                        <span className="text-[var(--yellow)] font-bold text-sm ml-0.5">&quot;</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {[-12, -1].map(delta => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() => setCalcDiameter(prev => Math.max(1, prev + delta))}
                          className="px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] text-xs font-bold cursor-pointer"
                        >
                          {delta}&quot;
                        </button>
                      ))}
                      <input
                        type="range"
                        min="1"
                        max="240"
                        step="1"
                        value={calcDiameter}
                        onChange={e => setCalcDiameter(parseInt(e.target.value, 10) || 1)}
                        className="flex-1 accent-[var(--yellow)] cursor-pointer h-2"
                      />
                      {[1, 12].map(delta => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() => setCalcDiameter(prev => Math.min(240, prev + delta))}
                          className="px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] text-xs font-bold cursor-pointer"
                        >
                          +{delta}&quot;
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {[6, 12, 18, 20, 24, 30, 36, 48, 60, 72, 96, 120].map(l => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => setCalcDiameter(l)}
                          className={`px-2 py-1 rounded text-xs tabular-nums transition cursor-pointer ${
                            calcDiameter === l
                              ? 'bg-[var(--yellow)] text-black font-bold'
                              : 'bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          {l}&quot;
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Outer Diameter */}
                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                      <label className="font-bold uppercase text-[var(--text)]">Pipe Outer Diameter (OD)</label>
                      <span className="font-bold text-[var(--yellow)] tabular-nums">
                        Ø {calcClampSize} ({formatDiameterMm(calcClampSize)} mm)
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs">
                      {STANDARD_DIAMETER_OPTIONS.map(dia => (
                        <button
                          key={dia}
                          type="button"
                          onClick={() => setCalcClampSize(dia)}
                          className={`p-2 rounded-xl border text-center transition cursor-pointer ${
                            calcClampSize === dia
                              ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          <span className="block font-bold">Ø {dia}</span>
                          <span className="text-[10px] opacity-80 tabular-nums">{formatDiameterMm(dia)} mm</span>
                        </button>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-[var(--steel-line)] flex items-center gap-2 text-xs">
                      <span className="text-[var(--text-dim)] shrink-0">Custom OD:</span>
                      <input
                        type="text"
                        placeholder='e.g. 1-3/4", 22mm'
                        value={customDiameterInput}
                        onChange={e => setCustomDiameterInput(e.target.value)}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (customDiameterInput.trim()) {
                            const clean = customDiameterInput.trim().endsWith('"')
                              ? customDiameterInput.trim()
                              : `${customDiameterInput.trim()}"`;
                            setCalcClampSize(clean);
                            setCustomDiameterInput('');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold cursor-pointer whitespace-nowrap"
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  {/* Gauge, Weight (kg) Calibration & End Cut */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                      <label className="font-bold uppercase text-[var(--text)] block">Pipe Steel Gauge</label>
                      <select
                        value={calcGauge}
                        onChange={e => {
                          setCalcGauge(e.target.value);
                          setCalcWeightKgOverride(null);
                        }}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                      >
                        <option value="14 Gauge">14 Gauge (2.0 mm Heavy)</option>
                        <option value="16 Gauge">16 Gauge (1.6 mm Commercial)</option>
                        <option value="18 Gauge">18 Gauge (1.2 mm Light)</option>
                        <option value="20 Gauge">20 Gauge (0.9 mm Extra Light)</option>
                        <option value="22 Gauge">22 Gauge (0.7 mm Thinwall)</option>
                      </select>
                      <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                        Est. Pipe ID: {Math.max(2, Math.round((parseFloat(formatDiameterMm(calcClampSize)) - 2 * wallMmVal) * 10) / 10)} mm
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <label className="font-bold uppercase text-[var(--text)] block">Net Wt (kg / pc)</label>
                        {calcWeightKgOverride !== null && (
                          <button
                            type="button"
                            onClick={() => setCalcWeightKgOverride(null)}
                            className="flex items-center gap-0.5 text-[10px] text-sky-400 hover:underline cursor-pointer"
                            title={`Reset to Auto CAD (${autoEstimatedWeightKg.toFixed(2)} kg)`}
                          >
                            <RotateCcw size={10} />
                            <span>Auto</span>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] focus-within:border-[var(--yellow)] px-2.5 py-1.5">
                        <input
                          type="number"
                          min={0.05}
                          step={0.01}
                          value={totalEstimatedWeightKg}
                          onChange={e => {
                            const val = parseFloat(e.target.value);
                            if (Number.isFinite(val) && val > 0) {
                              setCalcWeightKgOverride(Math.round(val * 100) / 100);
                            }
                          }}
                          className="w-full bg-transparent text-right font-bold text-[var(--yellow)] tabular-nums focus:outline-none"
                        />
                        <span className="text-[11px] font-bold text-[var(--text-dim)] ml-1">kg</span>
                      </div>
                      <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                        Auto: {autoEstimatedWeightKg.toFixed(2)} kg · ~{(1 / Math.max(0.05, totalEstimatedWeightKg)).toFixed(1)} pcs/kg
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                      <label className="font-bold uppercase text-[var(--text)] block">Pipe End Cut</label>
                      <select
                        value={calcPipeEndCut}
                        onChange={e => setCalcPipeEndCut(e.target.value as any)}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                      >
                        <option value="square_deburred">Square Cut & Deburred</option>
                        <option value="chamfer_45">45° Chamfer</option>
                        <option value="beveled">30° Weld Bevel Cut</option>
                        <option value="slotted">Axial Safety Slotted End</option>
                      </select>
                      <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                        Tolerance: ±{calcToleranceMm.toFixed(2)} mm
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {designerTab === 'clamps' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      { label: 'Dual Clamps (Top + Bottom)', desc: 'Ceiling shackle + motor coupler', top: true, bottom: true },
                      { label: 'Without Clamps (Bare Pipe)', desc: 'Hollow plain tube ends', top: false, bottom: false },
                      { label: 'Top Clamp Only', desc: 'Ceiling shackle only', top: true, bottom: false },
                      { label: 'Bottom Clamp Only', desc: 'Motor coupler only', top: false, bottom: true }
                    ].map(opt => {
                      const isSel = calcHasTopClamp === opt.top && calcHasBottomClamp === opt.bottom;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => {
                            setCalcHasTopClamp(opt.top);
                            setCalcHasBottomClamp(opt.bottom);
                          }}
                          className={`p-3 rounded-xl border text-left flex items-center justify-between transition cursor-pointer ${
                            isSel
                              ? 'bg-[var(--yellow)]/15 border-[var(--yellow)] text-[var(--text)] font-bold'
                              : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)]'
                          }`}
                        >
                          <div>
                            <span className="block">{opt.label}</span>
                            <span className="text-[10px] opacity-75 font-normal">{opt.desc}</span>
                          </div>
                          {isSel && <Check size={14} className="text-[var(--yellow)]" />}
                        </button>
                      );
                    })}
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-bold uppercase text-[var(--text)] block">Clamp Type (3 Factory Styles)</label>
                      <span className="text-[10px] font-mono text-[var(--yellow)] font-bold">
                        {formatClampTypeLabel(calcClampStyle)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'welded_local', label: 'Welded Local', desc: 'Welded collar sleeve' },
                          { id: 'non_welded', label: 'Non Welded', desc: 'Y-shackle + rubber bobbin' },
                          { id: 'special_type', label: 'Special Type', desc: 'Reinforced custom flange' }
                        ] as const
                      ).map(ct => {
                        const active = calcClampStyle === ct.id;
                        return (
                          <button
                            key={ct.id}
                            type="button"
                            onClick={() => setCalcClampStyle(ct.id)}
                            className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                              active
                                ? 'bg-[var(--yellow)]/15 border-[var(--yellow)] text-[var(--text)] font-bold'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                            }`}
                          >
                            <span className="block text-[11px]">{ct.label}</span>
                            <span className="text-[9.5px] opacity-75 font-normal">{ct.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 text-xs">

                    <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                      <label className="font-bold uppercase text-[var(--text)] block">Clamp Stamping Gauge</label>
                      <select
                        value={calcClampGauge}
                        onChange={e => setCalcClampGauge(e.target.value)}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                      >
                        <option value="12 Gauge">12 Gauge (2.6 mm Heavy)</option>
                        <option value="14 Gauge">14 Gauge (2.0 mm Std Heavy)</option>
                        <option value="16 Gauge">16 Gauge (1.6 mm Commercial)</option>
                        <option value="18 Gauge">18 Gauge (1.2 mm Light)</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2 text-xs">
                    <span className="font-bold uppercase text-[var(--text)] block">Fastener Bolt & Ear Spacing</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <span className="text-[10px] text-[var(--text-dim)] block mb-1">Bolt Size</span>
                        <div className="flex gap-1">
                          {(['M6', 'M8', 'M10'] as const).map(b => (
                            <button
                              key={b}
                              type="button"
                              onClick={() => setCalcClampBoltSize(b)}
                              className={`flex-1 py-1.5 rounded-lg border font-bold cursor-pointer ${
                                calcClampBoltSize === b
                                  ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                  : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                              }`}
                            >
                              {b}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <span className="text-[10px] text-[var(--text-dim)] block mb-1">Ear Width</span>
                        <div className="flex gap-1">
                          {[18, 22, 25, 30].map(w => (
                            <button
                              key={w}
                              type="button"
                              onClick={() => setCalcClampEarWidthMm(w)}
                              className={`flex-1 py-1.5 rounded-lg border font-bold cursor-pointer ${
                                calcClampEarWidthMm === w
                                  ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                  : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                              }`}
                            >
                              {w}mm
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {designerTab === 'holes' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                    <label className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">
                      Fastener Through-Hole Diameter
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      {[6, 8, 10, 12].map(size => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setCalcHoleSizeMm(size)}
                          className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                            calcHoleSizeMm === size
                              ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          <span className="block text-sm font-bold">Ø {size} mm</span>
                          <span className="text-[9px] opacity-80">
                            {size === 6 ? 'M6' : size === 8 ? 'Std M8' : size === 10 ? 'M10' : '12mm'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                      <div className="flex items-center justify-between tabular-nums">
                        <span className="font-bold text-[var(--text)] uppercase">Top Holes</span>
                        <span className="text-[var(--yellow)] font-bold">
                          {calcTopHoleCount} · {calcTopHoleOffsetMm}mm
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {[0, 1, 2].map(cnt => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setCalcTopHoleCount(cnt)}
                            className={`py-1.5 rounded-lg border font-bold cursor-pointer ${
                              calcTopHoleCount === cnt
                                ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                            }`}
                          >
                            {cnt === 0 ? 'None' : `${cnt} Hole`}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-4 gap-1 pt-1">
                        {[10, 15, 20, 25].map(off => (
                          <button
                            key={off}
                            type="button"
                            onClick={() => setCalcTopHoleOffsetMm(off)}
                            className={`py-1 rounded border text-[10px] font-bold cursor-pointer ${
                              calcTopHoleOffsetMm === off
                                ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                            }`}
                          >
                            {off}mm
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                      <div className="flex items-center justify-between tabular-nums">
                        <span className="font-bold text-[var(--text)] uppercase">Bottom Holes</span>
                        <span className="text-[var(--yellow)] font-bold">
                          {calcBottomHoleCount} · {calcBottomHoleOffsetMm}mm
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {[0, 1, 2].map(cnt => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setCalcBottomHoleCount(cnt)}
                            className={`py-1.5 rounded-lg border font-bold cursor-pointer ${
                              calcBottomHoleCount === cnt
                                ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                            }`}
                          >
                            {cnt === 0 ? 'None' : `${cnt} Hole`}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-4 gap-1 pt-1">
                        {[15, 20, 30, 40].map(off => (
                          <button
                            key={off}
                            type="button"
                            onClick={() => setCalcBottomHoleOffsetMm(off)}
                            className={`py-1 rounded border text-[10px] font-bold cursor-pointer ${
                              calcBottomHoleOffsetMm === off
                                ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                            }`}
                          >
                            {off}mm
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3 text-xs">
                    <label className="flex items-center justify-between cursor-pointer">
                      <div>
                        <span className="font-bold text-[var(--text)] block">Safety Cotter Pin Slit</span>
                        <span className="text-[11px] text-[var(--text-dim)]">
                          Slot cut {calcSlitWidthMm}mm × {calcSlitLengthMm}mm
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={calcHasMono}
                        onChange={e => setCalcHasMono(e.target.checked)}
                        className="w-4 h-4 accent-[var(--yellow)] cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between cursor-pointer pt-2 border-t border-[var(--steel-line)]">
                      <div>
                        <span className="font-bold text-[var(--text)] block">Internal Wiring Conduit</span>
                        <span className="text-[11px] text-[var(--text-dim)]">Hollow bore for up to {calcMaxWiringCables} cables</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={calcHasWireConduit}
                        onChange={e => setCalcHasWireConduit(e.target.checked)}
                        className="w-4 h-4 accent-[var(--yellow)] cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              )}

              {designerTab === 'threads' && (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3 text-xs">
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">
                    Lathe Threading Operations
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'without_thread', label: 'Without Thread', desc: 'Plain through-bolt bore' },
                      { id: 'both_ends', label: 'Both Ends Threaded', desc: 'Top + bottom motor coupler' },
                      { id: 'top_only', label: 'Top End Threaded', desc: 'Ceiling collar end only' },
                      { id: 'bottom_only', label: 'Bottom End Threaded', desc: 'Motor spindle end only' }
                    ].map(th => {
                      const isSel = calcThreadType === th.id;
                      return (
                        <button
                          key={th.id}
                          type="button"
                          onClick={() => setCalcThreadType(th.id as any)}
                          className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition cursor-pointer ${
                            isSel
                              ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          <div>
                            <span className="block font-bold">{th.label}</span>
                            <span className="text-[10px] opacity-80 font-normal">{th.desc}</span>
                          </div>
                          {isSel && <Check size={14} />}
                        </button>
                      );
                    })}
                  </div>

                  {calcThreadType !== 'without_thread' && (
                    <div className="pt-2 border-t border-[var(--steel-line)] flex items-center justify-between">
                      <span className="text-[11px] text-[var(--text-dim)]">Thread Pitch Standard:</span>
                      <div className="flex gap-1.5">
                        {(['BSPT', 'Metric'] as const).map(std => (
                          <button
                            key={std}
                            type="button"
                            onClick={() => setCalcThreadStandard(std)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                              calcThreadStandard === std
                                ? 'bg-[var(--yellow)] text-black'
                                : 'bg-[var(--panel)] text-[var(--text-dim)] border border-[var(--steel-line)]'
                            }`}
                          >
                            {std === 'BSPT' ? 'BSPT (14 TPI)' : 'Metric (M25×1.5)'}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {designerTab === 'cotter_pin' && (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3 text-xs">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <span className="font-bold text-[var(--text)] block">Include Safety Cotter / Garter Pin</span>
                      <span className="text-[11px] text-[var(--text-dim)]">Prevents bolt loosening under rotation</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={calcHasGarterPin}
                      onChange={e => setCalcHasGarterPin(e.target.checked)}
                      className="w-4 h-4 accent-[var(--yellow)] cursor-pointer"
                    />
                  </label>

                  {calcHasGarterPin && (
                    <div className="space-y-3 pt-2 border-t border-[var(--steel-line)]">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {[
                          { id: 'split_cotter', label: 'Split Cotter Pin' },
                          { id: 'hairpin_r_clip', label: 'R-Clip Hairpin' },
                          { id: 'through_bolt_locknut', label: 'Bolt & Locknut' }
                        ].map(pt => (
                          <button
                            key={pt.id}
                            type="button"
                            onClick={() => setCalcGarterPinType(pt.id as any)}
                            className={`p-2 rounded-xl border text-center font-bold cursor-pointer ${
                              calcGarterPinType === pt.id
                                ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                            }`}
                          >
                            {pt.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <span className="text-[10px] text-[var(--text-dim)] block mb-1">Pin Ø (mm)</span>
                          <div className="grid grid-cols-4 gap-1">
                            {[2.5, 3.2, 4.0, 5.0].map(dia => (
                              <button
                                key={dia}
                                type="button"
                                onClick={() => setCalcGarterPinDiameterMm(dia)}
                                className={`py-1 rounded border font-bold cursor-pointer ${
                                  calcGarterPinDiameterMm === dia
                                    ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                    : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                                }`}
                              >
                                {dia}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <span className="text-[10px] text-[var(--text-dim)] block mb-1">Pin Length (mm)</span>
                          <div className="grid grid-cols-4 gap-1">
                            {[35, 45, 55, 65].map(len => (
                              <button
                                key={len}
                                type="button"
                                onClick={() => setCalcGarterPinLengthMm(len)}
                                className={`py-1 rounded border font-bold cursor-pointer ${
                                  calcGarterPinLengthMm === len
                                    ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                    : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                                }`}
                              >
                                {len}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: 'zinc_plated_steel', label: 'Zinc Plated Steel' },
                          { id: 'stainless_steel', label: 'Stainless 304' },
                          { id: 'brass', label: 'Brass Alloy' }
                        ].map(mat => (
                          <button
                            key={mat.id}
                            type="button"
                            onClick={() => setCalcGarterPinMaterial(mat.id as any)}
                            className={`py-1.5 px-2 rounded-lg border font-bold text-[11px] cursor-pointer ${
                              calcGarterPinMaterial === mat.id
                                ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                            }`}
                          >
                            {mat.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {designerTab === 'finish_qa' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                    <label className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">
                      Powder Coating & Surface Finish
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { name: 'Matt Black', colorHex: '#18181b' },
                        { name: 'Pure White', colorHex: '#f8fafc' },
                        { name: 'Smoke Grey', colorHex: '#64748b' },
                        { name: 'Silver', colorHex: '#cbd5e1' },
                        { name: 'Golden', colorHex: '#ca8a04' },
                        { name: 'Antique Brass', colorHex: '#b45309' },
                        { name: 'Off-White', colorHex: '#fef3c7' },
                        { name: 'None (Without Colour / Raw)', colorHex: '#475569' }
                      ].map(c => (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => setCalcColor(c.name)}
                          className={`p-2 rounded-xl border flex items-center gap-2 transition cursor-pointer ${
                            calcColor === c.name
                              ? 'bg-[var(--yellow)]/15 border-[var(--yellow)] text-[var(--text)] font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                          }`}
                        >
                          <span className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0" style={{ backgroundColor: c.colorHex }} />
                          <span className="truncate">{isRawFinish(c.name) ? 'Raw Steel' : c.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                      <span className="text-[10px] text-[var(--text-dim)] uppercase font-bold block">Revision</span>
                      <select
                        value={calcCadRevision}
                        onChange={e => setCalcCadRevision(e.target.value)}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-[var(--text)]"
                      >
                        <option value="Rev A">Rev A (Initial)</option>
                        <option value="Rev B">Rev B (Reinforced)</option>
                        <option value="Rev C">Rev C (Industrial)</option>
                      </select>
                    </div>

                    <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                      <span className="text-[10px] text-[var(--text-dim)] uppercase font-bold block">Load Rating</span>
                      <select
                        value={calcLoadRatingKg}
                        onChange={e => setCalcLoadRatingKg(parseInt(e.target.value, 10))}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-[var(--text)]"
                      >
                        <option value="25">25 kg (Light)</option>
                        <option value="35">35 kg (Standard 56&quot;)</option>
                        <option value="50">50 kg (Commercial)</option>
                        <option value="75">75 kg (Industrial)</option>
                      </select>
                    </div>

                    <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                      <span className="text-[10px] text-[var(--text-dim)] uppercase font-bold block">Engineer Sign-Off</span>
                      <input
                        type="text"
                        value={calcEngineerSignOff}
                        onChange={e => setCalcEngineerSignOff(e.target.value)}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-[var(--text)] text-xs focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                    <span className="text-[10px] text-[var(--text-dim)] uppercase font-bold block">Fabrication Notes</span>
                    <input
                      type="text"
                      value={calcNotes}
                      onChange={e => setCalcNotes(e.target.value)}
                      className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-1.5 text-[var(--text)] text-xs focus:outline-none focus:border-[var(--yellow)]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: Live CAD Vector Canvas & Batch Run BOM */}
            <div className="lg:col-span-5 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between gap-1 p-1 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs">
                {[
                  { id: 'assembly', label: 'Assembly' },
                  { id: 'rod', label: 'Tube' },
                  { id: 'clamps', label: 'Clamps' },
                  { id: 'garter_pin', label: 'Cotter Pin' },
                  { id: 'exploded', label: 'Exploded' },
                  { id: '3d', label: '3D Model' }
                ].map(v => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setDesignerCadViewMode(v.id as any)}
                    className={`flex-1 py-1.5 px-1.5 rounded-lg text-center font-bold text-[10px] transition whitespace-nowrap cursor-pointer ${
                      designerCadViewMode === v.id
                        ? 'bg-[var(--yellow)] text-black'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>

              <div className="rounded-xl overflow-hidden border border-[var(--steel-line)] bg-[#060c18] p-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2 mb-1.5 px-1 text-[10px] text-slate-300 tabular-nums">
                  <span>
                    OD Ø{calcClampSize} ({formatDiameterMm(calcClampSize)}mm) · ID Ø
                    {Math.max(1, Math.round((parseFloat(formatDiameterMm(calcClampSize)) - 2 * wallMmVal) * 10) / 10)}mm · L {calcDiameter}&quot;
                  </span>
                  <span className="font-bold text-amber-300">Net {totalEstimatedWeightKg} kg</span>
                </div>

                {designerCadViewMode === '3d' ? (
                  <Rod3DViewer
                    specs={currentBlueprintSpecs}
                    unitWeightKg={totalEstimatedWeightKg}
                    productName={currentBlueprintProduct.name}
                    heightClassName="h-72 sm:h-80"
                    compact={true}
                  />
                ) : (
                  <RodBlueprintSvgOverlay
                    specs={currentBlueprintSpecs}
                    interactive={true}
                    viewMode={designerCadViewMode}
                    svgRef={designerSvgRef}
                    className="w-full h-72 sm:h-80"
                  />
                )}
              </div>

              {/* BOM & Batch Estimator */}
              <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-bold text-xs uppercase text-[var(--yellow)] flex items-center gap-1.5">
                    <Scale size={14} />
                    <span>BOM & Production Run Estimator</span>
                  </h4>
                  <select
                    value={designerBatchQty}
                    onChange={e => setDesignerBatchQty(parseInt(e.target.value, 10) || 1)}
                    className="px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--steel-line)] text-[11px] font-bold text-[var(--text)] tabular-nums"
                  >
                    {[1, 25, 50, 100, 250, 500, 1000].map(q => (
                      <option key={q} value={q}>
                        Run: {q} pcs
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs tabular-nums">
                  <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] block">Steel Pipe</span>
                    <span className="font-bold text-[var(--text)]">
                      {(effectivePipeWeightForRun * designerBatchQty).toFixed(1)} kg
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] block">Fittings</span>
                    <span className="font-bold text-[var(--text)]">
                      {(estimatedFittingsWeightKg * designerBatchQty).toFixed(1)} kg
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <div className="flex items-center justify-center gap-1">
                      <span className="text-[10px] text-[var(--text-dim)]">Unit Wt (kg)</span>
                      {calcWeightKgOverride !== null && (
                        <button
                          type="button"
                          onClick={() => setCalcWeightKgOverride(null)}
                          className="text-[9px] text-sky-400 hover:underline cursor-pointer"
                        >
                          Auto
                        </button>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center justify-center gap-0.5">
                      <input
                        type="number"
                        min={0.05}
                        step={0.01}
                        value={totalEstimatedWeightKg}
                        onChange={e => {
                          const val = parseFloat(e.target.value);
                          if (Number.isFinite(val) && val > 0) {
                            setCalcWeightKgOverride(Math.round(val * 100) / 100);
                          }
                        }}
                        className="w-14 bg-transparent border-b border-[var(--steel-line)] focus:border-[var(--yellow)] text-center font-bold text-[var(--yellow)] tabular-nums focus:outline-none"
                      />
                      <span className="font-bold text-[var(--yellow)]">kg</span>
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] block">Run Value</span>
                    <span className="font-bold text-[var(--green)]">
                      {fmt(estimatedWholesalePrice * designerBatchQty)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onAddToCart(currentBlueprintProduct, calcColor, `${calcDiameter} inch`, designerBatchQty);
                      setCustomCartAdded(true);
                      setTimeout(() => setCustomCartAdded(false), 2200);
                    }}
                    className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold text-xs transition cursor-pointer ${
                      customCartAdded ? 'bg-[var(--green)] text-white' : 'bg-[var(--yellow)] text-black hover:opacity-90'
                    }`}
                  >
                    {customCartAdded ? <Check size={14} /> : <ShoppingCart size={14} />}
                    <span>
                      {customCartAdded
                        ? `Added ${designerBatchQty} pcs to POS Cart`
                        : `Send ${designerBatchQty} pcs to POS Cart (Rs ${fmt(estimatedWholesalePrice)}/pc)`}
                    </span>
                  </button>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveBlueprintToCatalog(false)}
                      className="flex-1 min-w-[140px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--green)] text-[var(--green)] font-bold text-xs transition cursor-pointer whitespace-nowrap"
                    >
                      {designerSaveSuccess ? <CheckCircle2 size={13} /> : <Save size={13} />}
                      <span>{designerSaveSuccess ? 'Saved to Catalog' : 'Save Blueprint'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSaveBlueprintToCatalog(true)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] font-bold text-xs transition cursor-pointer whitespace-nowrap"
                    >
                      <Plus size={13} />
                      <span>Save as New Rod</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={handleExportDesignerPDF}
                      disabled={isExportingPdf}
                      className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-bold text-[11px] transition disabled:opacity-50 cursor-pointer"
                    >
                      {isExportingPdf ? <Loader2 size={12} className="animate-spin" /> : pdfSuccess ? <CheckCircle2 size={12} className="text-[var(--green)]" /> : <FileDown size={12} />}
                      <span>CAD PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportCustomBlueprintJPG}
                      disabled={isExportingBlueprint}
                      className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-bold text-[11px] transition disabled:opacity-50 cursor-pointer"
                    >
                      {isExportingBlueprint ? <Loader2 size={12} className="animate-spin" /> : <ImageIcon size={12} />}
                      <span>CAD JPG</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePrintSpecSheet(currentBlueprintProduct)}
                      className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-bold text-[11px] transition cursor-pointer"
                    >
                      <Printer size={12} />
                      <span>Print</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EXPORT GALLERY & ARCHIVE VAULT */}
      {activeTab === 'exports' && (
        <div className="space-y-5">
          {/* Vault Telemetry & Format Breakdown */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">Vault Storage</span>
                <span className="text-lg sm:text-xl font-black tabular-nums text-[var(--text)]">
                  {exportedItems.length} Files
                </span>
                <span className="text-[11px] font-mono text-[var(--text-dim)] block tabular-nums">
                  {exportVaultMetrics.storageLabel} archived
                </span>
              </div>
              <Database size={18} className="text-[var(--yellow)] shrink-0" />
            </div>

            <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">JPG Graphics</span>
                <span className="text-lg sm:text-xl font-black tabular-nums text-[var(--yellow)]">
                  {exportVaultMetrics.jpgCount} Images
                </span>
                <span className="text-[11px] font-mono text-[var(--text-dim)] block tabular-nums">
                  Invoices & CAD Blueprints
                </span>
              </div>
              <ImageIcon size={18} className="text-[var(--yellow)] shrink-0" />
            </div>

            <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">Docs & Data</span>
                <span className="text-lg sm:text-xl font-black tabular-nums text-[var(--text)]">
                  {exportVaultMetrics.pdfCount + exportVaultMetrics.csvCount + exportVaultMetrics.jsonCount} Files
                </span>
                <span className="text-[11px] font-mono text-[var(--text-dim)] block tabular-nums">
                  {exportVaultMetrics.pdfCount} PDF · {exportVaultMetrics.csvCount} CSV · {exportVaultMetrics.jsonCount} JSON
                </span>
              </div>
              <FileText size={18} className="text-[var(--red)] shrink-0" />
            </div>

            <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">Archived Value</span>
                <span className="text-lg sm:text-xl font-black tabular-nums text-[var(--green)]">
                  Rs {fmt(exportVaultMetrics.totalValue)}
                </span>
                <span className="text-[11px] font-mono text-[var(--text-dim)] block">
                  Invoiced & receipt records
                </span>
              </div>
              <FileSpreadsheet size={18} className="text-[var(--green)] shrink-0" />
            </div>
          </div>

          {/* Instant Studio Export Generator Bar */}
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-serif font-bold text-sm text-[var(--text)]">Instant Export Studio</h3>
              <p className="text-[11px] font-mono text-[var(--text-dim)]">
                Generate fresh rate sheets, BOM spreadsheets, JSON snapshots, or vault manifests directly into your archive.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono">
              <button
                type="button"
                onClick={handleQuickCatalogPdf}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--red)] text-xs font-bold text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {quickExportFeedback === 'pdf' ? <Check size={13} className="text-[var(--green)]" /> : <FileText size={13} className="text-[var(--red)]" />}
                <span>{quickExportFeedback === 'pdf' ? 'PDF Saved' : 'Catalog Rate PDF'}</span>
              </button>

              <button
                type="button"
                onClick={handleQuickCatalogCsv}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--green)] text-xs font-bold text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {quickExportFeedback === 'csv' ? <Check size={13} className="text-[var(--green)]" /> : <FileSpreadsheet size={13} className="text-[var(--green)]" />}
                <span>{quickExportFeedback === 'csv' ? 'CSV Saved' : 'Catalog BOM CSV'}</span>
              </button>

              <button
                type="button"
                onClick={handleQuickCatalogJson}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {quickExportFeedback === 'json' ? <Check size={13} className="text-[var(--green)]" /> : <Database size={13} className="text-[var(--yellow)]" />}
                <span>{quickExportFeedback === 'json' ? 'JSON Saved' : 'Catalog JSON'}</span>
              </button>

              <button
                type="button"
                disabled={isGeneratingSampleJpg}
                onClick={handleGenerateSampleJpg}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black hover:opacity-90 text-xs font-bold transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isGeneratingSampleJpg ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
                <span>Sample Invoice JPG</span>
              </button>

              {filteredExports.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportVaultManifestCsv}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
                  title="Download CSV index of currently filtered exports"
                >
                  {quickExportFeedback === 'manifest' ? <Check size={13} className="text-[var(--green)]" /> : <Download size={13} />}
                  <span>{quickExportFeedback === 'manifest' ? 'Manifest Saved' : 'Export Index CSV'}</span>
                </button>
              )}

              {onOpenTaxReportModal && (
                <button
                  type="button"
                  onClick={onOpenTaxReportModal}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/45 hover:bg-amber-500 hover:text-black text-xs font-bold text-amber-700 dark:text-amber-300 transition cursor-pointer whitespace-nowrap shrink-0"
                  title="Generate Monthly Tax & GST Accounting Summary Report (CSV, PDF, JPG)"
                >
                  <Calculator size={13} />
                  <span>Monthly Tax / GST</span>
                </button>
              )}
            </div>
          </div>

          {/* Search, View Mode, Format, Date Range & Category Filter Bar */}
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-4 space-y-3 font-sans">
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-0 w-full sm:min-w-[220px]">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="text"
                  value={exportSearch}
                  onChange={e => setExportSearch(e.target.value)}
                  placeholder="Search exported files by title, filename, customer, description..."
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl pl-9 pr-8 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-dim)] focus:outline-none focus:border-[var(--yellow)] font-mono"
                />
                {exportSearch && (
                  <button
                    type="button"
                    onClick={() => setExportSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap font-mono">
                <select
                  value={exportSort}
                  onChange={e => setExportSort(e.target.value as ExportSortKey)}
                  className="px-2.5 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                >
                  <option value="newest">Sort: Newest First</option>
                  <option value="oldest">Sort: Oldest First</option>
                  <option value="amount_desc">Sort: Highest Amount</option>
                  <option value="title">Sort: Title (A–Z)</option>
                </select>

                {/* View Switcher: Gallery Grid vs Compact Table */}
                <div className="flex items-center bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-0.5">
                  <button
                    type="button"
                    onClick={() => setExportViewMode('grid')}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      exportViewMode === 'grid' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                    title="Gallery Cards View"
                  >
                    <LayoutGrid size={13} />
                    <span>Cards</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportViewMode('table')}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      exportViewMode === 'table' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                    title="Compact Vault Table"
                  >
                    <Table2 size={13} />
                    <span>Table</span>
                  </button>
                </div>

                {filteredExports.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllFilteredExports}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {filteredExports.length > 0 && filteredExports.every(i => selectedExportIds.includes(i.id)) ? (
                      <CheckSquare size={13} className="text-[var(--yellow)]" />
                    ) : (
                      <Square size={13} />
                    )}
                    <span>
                      {filteredExports.every(i => selectedExportIds.includes(i.id)) ? 'Unselect All' : 'Select All'}
                    </span>
                  </button>
                )}

                {exportedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowClearAllConfirm(true)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--red)]/10 border border-[var(--red)]/30 text-[var(--red)] hover:bg-[var(--red)]/20 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trash2 size={13} />
                    <span>Clear Vault</span>
                  </button>
                )}
              </div>
            </div>

            {/* Format, Date Range & Category Filter Rows */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--steel-line)]/50 text-xs font-mono">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-[var(--text-dim)] mr-1 flex items-center gap-1">
                  <Filter size={12} /> Format:
                </span>
                {(['all', 'jpg', 'pdf', 'csv', 'json'] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setExportFilterFormat(f)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase transition cursor-pointer whitespace-nowrap shrink-0 ${
                      exportFilterFormat === f
                        ? 'bg-[var(--yellow)] text-black'
                        : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {f === 'all' ? 'All' : f.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-[var(--text-dim)] mr-1 flex items-center gap-1">
                  <Calendar size={12} /> Window:
                </span>
                {(
                  [
                    { id: 'all', label: 'All Time' },
                    { id: 'today', label: 'Today' },
                    { id: '7d', label: '7 Days' },
                    { id: '30d', label: '30 Days' }
                  ] as const
                ).map(d => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setExportDateRange(d.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] transition cursor-pointer whitespace-nowrap shrink-0 ${
                      exportDateRange === d.id
                        ? 'bg-[var(--yellow)] text-black font-bold'
                        : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-[var(--text-dim)] mr-1">Category:</span>
                {(['all', 'invoice', 'report', 'blueprint', 'receipt', 'backup'] as const).map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setExportFilterCategory(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] transition cursor-pointer whitespace-nowrap shrink-0 ${
                      exportFilterCategory === cat
                        ? 'bg-[var(--yellow)] text-black font-bold'
                        : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {cat === 'all'
                      ? 'All'
                      : cat === 'invoice'
                      ? 'Invoices'
                      : cat === 'report'
                      ? 'Reports'
                      : cat === 'blueprint'
                      ? 'Blueprints'
                      : cat === 'receipt'
                      ? 'Receipts'
                      : 'Backups'}
                  </button>
                ))}
              </div>
            </div>

            {/* Bulk Action Selection Ribbon */}
            {selectedExportIds.length > 0 && (
              <div className="pt-3 border-t border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 font-mono">
                <div className="text-xs font-bold text-[var(--text)] tabular-nums">
                  {selectedExportIds.length} export{selectedExportIds.length === 1 ? '' : 's'} selected
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={handleBatchDownloadSelected}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold hover:opacity-90 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {bulkActionBusy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                    <span>Batch Download ({selectedExportIds.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBulkDeleteConfirm(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--red)]/10 border border-[var(--red)]/30 text-[var(--red)] hover:bg-[var(--red)]/20 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trash2 size={13} />
                    <span>Delete Selected</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedExportIds([])}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Clear Selection
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Export Archive Grid / Table */}
          {filteredExports.length === 0 ? (
            <div className="text-center py-14 border-2 border-dashed border-[var(--steel-line)] rounded-2xl p-8 bg-[var(--panel)]">
              <div className="w-14 h-14 rounded-2xl bg-[var(--panel-raised)] border border-[var(--steel-line)] mx-auto flex items-center justify-center text-[var(--text-dim)] mb-3">
                <ImageIcon size={28} />
              </div>
              <h3 className="font-serif font-bold text-lg text-[var(--text)]">No Exported Files Found</h3>
              <p className="text-xs text-[var(--text-dim)] max-w-md mx-auto mt-1.5">
                {exportedItems.length === 0
                  ? 'Exported invoices, reports, blueprints, CSV spreadsheets, and JSON backups appear here for preview, sharing, and re-download.'
                  : 'No archived exports match your active format, date range, or category filters.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2 font-mono">
                {exportedItems.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setExportFilterFormat('all');
                      setExportFilterCategory('all');
                      setExportDateRange('all');
                      setExportSearch('');
                    }}
                    className="px-4 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer"
                  >
                    Reset Archive Filters
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleQuickCatalogPdf}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] font-bold text-xs cursor-pointer"
                    >
                      <FileText size={14} className="text-[var(--red)]" />
                      <span>Export Catalog PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={isGeneratingSampleJpg}
                      onClick={handleGenerateSampleJpg}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {isGeneratingSampleJpg ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />}
                      <span>Generate Sample Invoice JPG</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : exportViewMode === 'table' ? (
            <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl overflow-hidden ledger-card-shell p-2 sm:p-0">
              <div className="overflow-x-auto max-w-full">
                <table className="w-full text-left border-collapse text-xs font-mono sm:min-w-[760px] ledger-responsive-table">
                  <thead className="bg-[var(--panel-raised)] border-b border-[var(--steel-line)] text-[11px] uppercase text-[var(--text-dim)]">
                    <tr>
                      <th className="py-3 px-3 w-10">
                        <button
                          type="button"
                          onClick={toggleSelectAllFilteredExports}
                          className="text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                          title="Select all visible"
                        >
                          {filteredExports.every(i => selectedExportIds.includes(i.id)) ? (
                            <CheckSquare size={14} className="text-[var(--yellow)]" />
                          ) : (
                            <Square size={14} />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-3">Document & Filename</th>
                      <th className="py-3 px-3">Format</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3 text-right">Size / Rows</th>
                      <th className="py-3 px-3 text-right">Amount</th>
                      <th className="py-3 px-3">Created</th>
                      <th className="py-3 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--steel-line)]/60 tabular-nums">
                    {filteredExports.map(item => {
                      const isSelected = selectedExportIds.includes(item.id);
                      return (
                        <tr
                          key={item.id}
                          className={`hover:bg-[var(--panel-raised)]/60 transition ${
                            isSelected ? 'bg-[var(--yellow)]/5' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3" data-label="Select" data-card-role="checkbox">
                            <button
                              type="button"
                              onClick={() => toggleSelectExport(item.id)}
                              className="text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                            >
                              {isSelected ? <CheckSquare size={14} className="text-[var(--yellow)]" /> : <Square size={14} />}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 sm:max-w-[260px]" data-label="Document & Filename" data-card-role="primary">
                            <button
                              type="button"
                              onClick={() => handleOpenPreview(item)}
                              className="text-left hover:text-[var(--yellow)] transition cursor-pointer block w-full min-w-0"
                            >
                              <div className="font-serif font-bold text-[var(--text)] truncate">{item.title}</div>
                              <div className="text-[11px] text-[var(--text-dim)] truncate">{item.fileName}</div>
                            </button>
                          </td>
                          <td className="py-2.5 px-3 uppercase font-bold text-[var(--yellow)]" data-label="Format" data-card-role="metric">
                            <span>{item.format}</span>
                          </td>
                          <td className="py-2.5 px-3 capitalize text-[var(--text)]" data-label="Category" data-card-role="metric">
                            <span>{item.category}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right text-[var(--text-dim)]" data-label="Size / Rows" data-card-role="metric">
                            <span>
                              {item.fileSize || `${Math.round(parseFileSizeKb(item))} KB`}
                              {item.recordCount !== undefined ? ` · ${item.recordCount} rows` : ''}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-[var(--green)] tabular-nums whitespace-nowrap" data-label="Amount" data-card-role="metric">
                            <span>{item.totalAmount !== undefined ? `Rs ${fmt(item.totalAmount)}` : '—'}</span>
                          </td>
                          <td className="py-2.5 px-3 text-[var(--text-dim)] whitespace-nowrap tabular-nums" data-label="Created" data-card-role="metric">
                            <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap" data-label="Actions" data-card-role="actions">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenPreview(item)}
                                className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] cursor-pointer"
                                title="Preview"
                              >
                                <Eye size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleShareItem(item)}
                                className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--green)] text-[var(--text)] cursor-pointer"
                                title="Share"
                              >
                                {sharingFeedbackId === item.id ? <Check size={13} className="text-[var(--green)]" /> : <Share2 size={13} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadItem(item)}
                                className="p-1.5 rounded-lg bg-[var(--yellow)] text-black cursor-pointer"
                                title="Download"
                              >
                                {downloadFeedbackId === item.id ? <Check size={13} /> : <Download size={13} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => setItemToDelete(item)}
                                className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--red)] text-[var(--text-dim)] hover:text-[var(--red)] cursor-pointer"
                                title="Delete"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 font-sans">
              {filteredExports.map(item => {
                const isJpg = item.format === 'jpg';
                const isPdf = item.format === 'pdf';
                const isJson = item.format === 'json';
                const isSelected = selectedExportIds.includes(item.id);

                return (
                  <div
                    key={item.id}
                    className={`bg-[var(--panel)] border rounded-2xl overflow-hidden transition group flex flex-col justify-between ${
                      isSelected ? 'border-[var(--yellow)]' : 'border-[var(--steel-line)] hover:border-[var(--yellow)]/60'
                    }`}
                  >
                    <div>
                      <div
                        onClick={() => handleOpenPreview(item)}
                        className="relative h-48 w-full bg-[#070b12] border-b border-[var(--steel-line)] overflow-hidden cursor-pointer flex items-center justify-center p-2.5"
                      >
                        {isJpg ? (
                          item.dataUrl && !imageErrors[item.id] ? (
                            <img
                              src={item.dataUrl}
                              alt={item.title}
                              onError={() => setImageErrors(prev => ({ ...prev, [item.id]: true }))}
                              className="max-h-full max-w-full object-contain rounded transition duration-300 group-hover:scale-[1.02]"
                              loading="lazy"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-1.5 text-center text-amber-300">
                              <ImageIcon size={28} />
                              <span className="font-mono text-[11px] font-bold uppercase">
                                {item.dataUrl ? 'High-Res JPG' : 'Click to Load Preview'}
                              </span>
                            </div>
                          )
                        ) : isPdf ? (
                          <div className="flex flex-col items-center justify-center gap-1.5 text-rose-400">
                            <FileText size={30} />
                            <span className="font-mono text-[11px] font-bold uppercase">PDF Document</span>
                          </div>
                        ) : isJson ? (
                          <div className="flex flex-col items-center justify-center gap-1.5 text-sky-400">
                            <Database size={30} />
                            <span className="font-mono text-[11px] font-bold uppercase">JSON Snapshot</span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-1.5 text-emerald-400">
                            <FileSpreadsheet size={30} />
                            <span className="font-mono text-[11px] font-bold uppercase">CSV Data Sheet</span>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            toggleSelectExport(item.id);
                          }}
                          className="absolute top-2.5 left-2.5 p-1 rounded bg-black/75 text-white hover:text-amber-300 cursor-pointer"
                          title={isSelected ? 'Deselect file' : 'Select for batch action'}
                        >
                          {isSelected ? <CheckSquare size={14} className="text-amber-300" /> : <Square size={14} />}
                        </button>

                        <span className="absolute top-2.5 right-2.5 font-mono text-[10px] font-bold uppercase text-slate-200 bg-black/70 px-2 py-0.5 rounded">
                          {item.format.toUpperCase()}
                        </span>
                      </div>

                      {/* Clean Unboxed Metadata */}
                      <div className="p-4 space-y-1.5 font-mono">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--yellow)] font-semibold tabular-nums">
                          {item.category}
                          {item.fileSize ? ` · ${item.fileSize}` : ''}
                          {item.recordCount !== undefined ? ` · ${item.recordCount} rows` : ''}
                        </div>
                        <h4 className="font-serif font-bold text-sm text-[var(--text)] line-clamp-1" title={item.title}>
                          {item.title}
                        </h4>
                        <p className="text-[11px] text-[var(--text-dim)] truncate" title={item.fileName}>
                          {item.fileName}
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-dim)] pt-1 tabular-nums">
                          <span className="flex items-center gap-1">
                            <Clock size={11} />
                            {new Date(item.createdAt).toLocaleDateString()}
                          </span>
                          {item.totalAmount !== undefined && (
                            <span className="text-[var(--green)] font-bold">Rs {fmt(item.totalAmount)}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="p-3 bg-[var(--panel-raised)] border-t border-[var(--steel-line)] flex items-center justify-between gap-1.5 font-mono text-xs">
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(item)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Eye size={13} />
                        <span>Preview</span>
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleShareItem(item)}
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                            sharingFeedbackId === item.id
                              ? 'bg-[var(--green)] text-white'
                              : 'bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--green)]'
                          }`}
                        >
                          {sharingFeedbackId === item.id ? <Check size={12} /> : <Share2 size={12} />}
                          <span>{sharingFeedbackId === item.id ? 'Shared' : 'Share'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownloadItem(item)}
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                            downloadFeedbackId === item.id
                              ? 'bg-[var(--green)] text-white'
                              : 'bg-[var(--yellow)] text-black hover:opacity-90'
                          }`}
                        >
                          {downloadFeedbackId === item.id ? <Check size={12} /> : <Download size={12} />}
                          <span>{downloadFeedbackId === item.id ? 'Saved' : 'Save'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setItemToDelete(item)}
                          className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--red)] hover:border-[var(--red)] transition cursor-pointer shrink-0"
                          title="Delete export"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Product Image / Blueprint Detail Inspection Modal */}
      {selectedProduct && (() => {
        const viewerEng = resolveCardEngineering(selectedProduct);
        const detailSpec = viewerEng.effectiveSpec;
        const activeSizeStr = viewerEng.chosenSize;
        const detailLengthIn = viewerEng.sizeVal;
        const detailColor = viewerEng.activeColor;
        const detailGauge = viewerEng.activeGauge;
        const detailUnitKg = viewerEng.unitWeightKg;
        const detailAutoKg = viewerEng.autoComputedKg;
        const detailUnitLabel = formatWeightKg(detailUnitKg);
        const detailRatePerKg = detailUnitKg > 0 ? Math.round((selectedProduct.price || 0) / detailUnitKg) : 0;
        const detailWeightBreakdown = computeRodSpecsWeightKg({
          rodType: detailSpec.rodType,
          lengthInches: detailLengthIn,
          diameterInches: detailSpec.diameterInches || detailSpec.clampSize,
          clampSize: detailSpec.clampSize,
          gauge: detailGauge,
          clampGauge: detailSpec.clampGauge,
          hasTopClamp: detailSpec.hasTopClamp,
          hasBottomClamp: detailSpec.hasBottomClamp,
          hasSafetySlit: detailSpec.hasSafetySlit
        });
        const modalActiveQty = selectedQtys[selectedProduct.id] || 1;
        const modalBatchKg = Math.round(modalActiveQty * detailUnitKg * 100) / 100;
        const hasRealPhoto = Boolean((selectedProduct.imageUrl || '').trim());
        const isViewerSpecSaved = savedSpecFeedbackId === selectedProduct.id;

        return (
          <div
            onClick={() => setSelectedProduct(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="w-full max-w-2xl max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] my-auto"
            >
              <div className="p-4 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 flex items-center justify-center text-[var(--yellow)] shrink-0">
                    <FileText size={16} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-serif font-bold text-base text-[var(--text)] truncate">{selectedProduct.name}</h3>
                    <span className="text-[10px] font-mono text-[var(--yellow)] uppercase tabular-nums block truncate">
                      {selectedProduct.cat} · {detailGauge} · {detailUnitLabel} · Technical Viewer
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="flex items-center bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-0.5 text-[10px] font-mono">
                    <button
                      type="button"
                      onClick={() => setViewerMediaMode('3d')}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded font-bold transition cursor-pointer ${
                        viewerMediaMode === '3d'
                          ? 'bg-sky-500 text-black'
                          : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Box size={11} />
                      <span>3D Model</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewerMediaMode('blueprint')}
                      className={`px-2 py-1 rounded font-bold transition cursor-pointer ${
                        viewerMediaMode === 'blueprint'
                          ? 'bg-[var(--yellow)] text-black'
                          : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      CAD 2D
                    </button>
                    {hasRealPhoto && (
                      <button
                        type="button"
                        onClick={() => setViewerMediaMode('photo')}
                        className={`px-2 py-1 rounded font-bold transition cursor-pointer ${
                          viewerMediaMode === 'photo'
                            ? 'bg-[var(--yellow)] text-black'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        Photo
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedProduct(null)}
                    className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              <div className="p-5 flex-1 min-h-0 overflow-y-auto overscroll-y-contain space-y-4">
                {viewerMediaMode === '3d' ? (
                  <Rod3DViewer
                    specs={detailSpec}
                    unitWeightKg={detailUnitKg}
                    productName={selectedProduct.name}
                    heightClassName="h-80 sm:h-96"
                  />
                ) : (
                  <FanRodWireframe
                    sizeInches={detailLengthIn}
                    colorName={detailColor}
                    wireGauge={detailGauge}
                    weightKg={detailUnitKg}
                    imageUrl={selectedProduct.imageUrl}
                    showPhoto={hasRealPhoto && viewerMediaMode === 'photo'}
                    specs={detailSpec}
                    isInspecting={true}
                  />
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                  <div className="bg-[var(--panel-raised)] p-2.5 rounded-lg border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] uppercase block">Length &amp; OD</span>
                    <span className="font-bold text-[var(--text)]">
                      {activeSizeStr} · Ø{detailSpec.diameterInches || (selectedProduct.cat?.toLowerCase().includes('pedestal') ? '1"' : '3/4"')}
                    </span>
                  </div>
                  <div className="bg-[var(--panel-raised)] p-2.5 rounded-lg border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] uppercase block">Gauge &amp; Weight (kg)</span>
                    <span className="font-bold text-[var(--yellow)] block">
                      {detailGauge} · {detailUnitLabel}
                    </span>
                    <span className="text-[10px] text-[var(--text-dim)]">
                      ({Math.round(detailUnitKg * 1000)} g / pc)
                    </span>
                  </div>
                  <div className="bg-[var(--panel-raised)] p-2.5 rounded-lg border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] uppercase block">Surface Finish</span>
                    <span className="font-bold text-[var(--text)]">
                      {isRawFinish(detailColor) ? 'Raw / Unpainted' : detailColor}
                    </span>
                  </div>
                  <div className="bg-[var(--panel-raised)] p-2.5 rounded-lg border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] uppercase block">Wholesale Rate</span>
                    <span className="font-bold text-[var(--green)] block">{fmt(selectedProduct.price)} / pc</span>
                    <span className="text-[10px] text-[var(--yellow)] font-semibold">~{fmt(detailRatePerKg)} / kg</span>
                  </div>
                </div>

                {/* Live Pipe Gauge & Unit Weight (kg) Calibration Bar */}
                <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3.5 space-y-2.5 text-xs tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-serif font-bold text-xs uppercase text-[var(--yellow)]">
                      <Sliders size={14} />
                      <span>Adjust Pipe Gauge &amp; Net Weight (kg)</span>
                    </div>
                    {viewerEng.hasManualOverride && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedWeightsKg(prev => {
                            const copy = { ...prev };
                            delete copy[selectedProduct.id];
                            return copy;
                          });
                        }}
                        className="flex items-center gap-1 text-[11px] text-sky-400 hover:underline cursor-pointer"
                      >
                        <RotateCcw size={11} />
                        <span>Reset Auto ({detailAutoKg.toFixed(2)} kg)</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <div className="sm:col-span-5">
                      <label className="text-[10px] uppercase text-[var(--text-dim)] block mb-1">Pipe Gauge</label>
                      <select
                        value={detailGauge}
                        onChange={e => {
                          const nextGauge = e.target.value;
                          setSelectedGauges(prev => ({ ...prev, [selectedProduct.id]: nextGauge }));
                          setSelectedWeightsKg(prev => {
                            if (!(selectedProduct.id in prev)) return prev;
                            const copy = { ...prev };
                            delete copy[selectedProduct.id];
                            return copy;
                          });
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-bold text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                      >
                        {CATALOG_GAUGE_CHOICES.map(g => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                        {!CATALOG_GAUGE_CHOICES.includes(detailGauge) && (
                          <option value={detailGauge}>{detailGauge}</option>
                        )}
                      </select>
                    </div>

                    <div className="sm:col-span-4">
                      <label className="text-[10px] uppercase text-[var(--text-dim)] block mb-1">Net Weight / pc (kg)</label>
                      <div className="flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] focus-within:border-[var(--yellow)] px-2.5 py-1.5">
                        <input
                          type="number"
                          min={0.05}
                          step={0.01}
                          value={detailUnitKg}
                          onChange={e => {
                            const val = parseFloat(e.target.value);
                            if (Number.isFinite(val) && val > 0) {
                              const rounded = Math.round(val * 100) / 100;
                              setSelectedWeightsKg(prev => ({ ...prev, [selectedProduct.id]: rounded }));
                              if (viewerOrderUnit === 'kg') {
                                setViewerTargetKgInput((modalActiveQty * rounded).toFixed(2));
                              }
                            }
                          }}
                          className="w-full bg-transparent text-right font-bold text-[var(--yellow)] focus:outline-none"
                        />
                        <span className="text-[11px] font-bold text-[var(--text-dim)] ml-1">kg</span>
                      </div>
                    </div>

                    <div className="sm:col-span-3">
                      <button
                        type="button"
                        onClick={() => handleSaveCardWeightGauge(selectedProduct)}
                        className={`w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                          isViewerSpecSaved
                            ? 'bg-[var(--green)] text-white'
                            : 'bg-[var(--yellow)] text-black hover:opacity-90'
                        }`}
                      >
                        {isViewerSpecSaved ? <Check size={13} /> : <Save size={13} />}
                        <span>{isViewerSpecSaved ? 'Saved!' : 'Save Spec'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Pipe & Selling Weight Calculator (pcs <-> kg) */}
                <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3.5 space-y-3 text-xs tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-serif font-bold text-xs uppercase text-[var(--yellow)]">
                      <Scale size={14} />
                      <span>Order Quantity &amp; Weight Converter (pcs ↔ kg)</span>
                    </div>
                    <div className="flex items-center bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-0.5 text-[10px] font-mono">
                      <button
                        type="button"
                        onClick={() => setViewerOrderUnit('pcs')}
                        className={`px-2.5 py-1 rounded font-bold transition cursor-pointer ${
                          viewerOrderUnit === 'pcs'
                            ? 'bg-[var(--yellow)] text-black'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        By Pieces (pcs)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setViewerOrderUnit('kg');
                          setViewerTargetKgInput((modalActiveQty * detailUnitKg).toFixed(2));
                        }}
                        className={`px-2.5 py-1 rounded font-bold transition cursor-pointer ${
                          viewerOrderUnit === 'kg'
                            ? 'bg-[var(--yellow)] text-black'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        By Weight (kg)
                      </button>
                    </div>
                  </div>

                  {viewerOrderUnit === 'pcs' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[1, 10, 25, 50, 100, 250].map(q => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => {
                              setSelectedQtys(prev => ({ ...prev, [selectedProduct.id]: q }));
                              setViewerTargetKgInput((q * detailUnitKg).toFixed(2));
                            }}
                            className={`px-2 py-1 rounded-md border text-[11px] font-bold transition cursor-pointer ${
                              modalActiveQty === q
                                ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                            }`}
                          >
                            {q} pcs ({(q * detailUnitKg).toFixed(1)} kg)
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <span className="text-[10px] text-[var(--text-dim)] uppercase">Custom pcs:</span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={modalActiveQty}
                          onChange={e => {
                            const q = Math.max(1, parseInt(e.target.value, 10) || 1);
                            setSelectedQtys(prev => ({ ...prev, [selectedProduct.id]: q }));
                            setViewerTargetKgInput((q * detailUnitKg).toFixed(2));
                          }}
                          className="w-20 px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-right font-bold text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[5, 10, 25, 50, 100].map(kgPreset => {
                          const pcsEst = Math.max(1, Math.round(kgPreset / Math.max(0.01, detailUnitKg)));
                          return (
                            <button
                              key={kgPreset}
                              type="button"
                              onClick={() => {
                                setViewerTargetKgInput(String(kgPreset));
                                setSelectedQtys(prev => ({ ...prev, [selectedProduct.id]: pcsEst }));
                              }}
                              className={`px-2 py-1 rounded-md border text-[11px] font-bold transition cursor-pointer ${
                                Math.abs(parseFloat(viewerTargetKgInput || '0') - kgPreset) < 0.05
                                  ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                  : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                              }`}
                            >
                              {kgPreset} kg (~{pcsEst} pcs)
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <span className="text-[10px] text-[var(--text-dim)] uppercase">Target kg:</span>
                        <input
                          type="number"
                          min={0.1}
                          step={0.5}
                          value={viewerTargetKgInput}
                          onChange={e => {
                            const raw = e.target.value;
                            setViewerTargetKgInput(raw);
                            const kgVal = parseFloat(raw);
                            if (Number.isFinite(kgVal) && kgVal > 0) {
                              const pcs = Math.max(1, Math.round(kgVal / Math.max(0.01, detailUnitKg)));
                              setSelectedQtys(prev => ({ ...prev, [selectedProduct.id]: pcs }));
                            }
                          }}
                          className="w-24 px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-right font-bold text-[var(--yellow)] focus:border-[var(--yellow)] focus:outline-none"
                        />
                        <span className="text-[11px] font-bold text-[var(--text-dim)]">kg</span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--steel-line)]/60 text-center">
                    <div>
                      <span className="text-[10px] text-[var(--text-dim)] block">Order Qty</span>
                      <span className="font-bold text-[var(--text)]">{modalActiveQty} pcs</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[var(--text-dim)] block">Total Net Weight</span>
                      <span className="font-bold text-[var(--yellow)]">{modalBatchKg.toFixed(2)} kg</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[var(--text-dim)] block">Order Total</span>
                      <span className="font-bold text-[var(--green)]">
                        {fmt(selectedProduct.price * modalActiveQty)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-4">
                  <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                    <h4 className="font-serif font-bold text-xs uppercase text-[var(--yellow)] flex items-center gap-1.5">
                      <Layers size={14} />
                      <span>Bill of Materials (Per Unit &amp; Batch kg)</span>
                    </h4>
                    <span className="text-[10px] font-mono text-[var(--text-dim)] tabular-nums">
                      Est. Pipe {detailWeightBreakdown.pipeWeightKg.toFixed(2)} kg · Fittings {detailWeightBreakdown.fittingsWeightKg.toFixed(2)} kg
                    </span>
                  </div>

                  {selectedProduct.recipe && selectedProduct.recipe.length > 0 ? (
                    <div className="divide-y divide-[var(--steel-line)]/50 text-xs tabular-nums">
                      {selectedProduct.recipe.map((r: RecipeItem, idx: number) => (
                        <div key={idx} className="flex items-center justify-between py-1.5 gap-2">
                          <span className="text-[var(--text)]">{r.material}</span>
                          <span className="font-bold text-[var(--yellow)]">
                            {r.weightPerUnit
                              ? `${r.weightPerUnit} kg / pc${
                                  modalActiveQty > 1 ? ` · ${(r.weightPerUnit * modalActiveQty).toFixed(2)} kg batch` : ''
                                }`
                              : `${r.itemsPerUnit} pcs / unit`}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-dim)]">
                      Standard fabrication specification: Prime M.S. Steel Pipe ({detailGauge}, ~{detailWeightBreakdown.pipeWeightKg.toFixed(2)} kg), pre-drilled cotter holes &amp; clamp fitting (Total {detailUnitLabel}/pc).
                    </p>
                  )}
                </div>
              </div>

              <div className="p-4 bg-[var(--panel-raised)] border-t border-[var(--steel-line)] flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCatalogDeleteTarget(selectedProduct)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--red)]/10 border border-[var(--red)]/30 hover:bg-[var(--red)] hover:text-white text-[var(--red)] text-xs font-bold transition cursor-pointer"
                    title="Delete ready blueprint, product photo, or rod model"
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportProductBlueprintJPG(selectedProduct)}
                    disabled={isExportingBlueprint}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    {isExportingBlueprint ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : blueprintSuccess ? (
                      <CheckCircle2 size={14} className="text-[var(--green)]" />
                    ) : (
                      <ImageIcon size={14} />
                    )}
                    <span>{blueprintSuccess ? 'Saved to Archive' : 'Export JPG'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePrintSpecSheet(selectedProduct)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
                  >
                    <Printer size={14} />
                    <span>Print Spec Sheet</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(null)}
                    className="px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleAddWithFeedback(selectedProduct);
                      setSelectedProduct(null);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer tabular-nums"
                  >
                    <ShoppingCart size={14} />
                    <span>
                      Add {modalActiveQty} pcs ({modalBatchKg.toFixed(2)} kg) · {fmt(selectedProduct.price * modalActiveQty)}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Export File High-Resolution Multi-Format Preview Modal */}
      {previewItem && (
        <div
          onClick={() => setPreviewItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-4xl max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] my-auto"
          >
            <div className="p-4 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <h3 className="font-serif font-bold text-base text-[var(--text)] line-clamp-1">
                  [{previewItem.format.toUpperCase()}] {previewItem.title}
                </h3>
                <p className="font-mono text-[11px] text-[var(--text-dim)] truncate tabular-nums">
                  {previewItem.fileName} · {new Date(previewItem.createdAt).toLocaleString()}
                  {previewItem.fileSize ? ` · ${previewItem.fileSize}` : ''}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {(() => {
              const decodedText =
                previewItem.format === 'csv' || previewItem.format === 'json'
                  ? decodeArchiveText(previewItem.dataUrl)
                  : '';
              const csvData = previewItem.format === 'csv' && decodedText ? parseCsvPreviewData(decodedText) : null;
              const filteredCsvRows =
                csvData && previewCsvSearch.trim()
                  ? csvData.rows.filter(r =>
                      r.some(c => c.toLowerCase().includes(previewCsvSearch.trim().toLowerCase()))
                    )
                  : csvData?.rows || [];

              return (
                <>
                  <div className="p-4 overflow-y-auto flex-1 max-h-[70vh] flex flex-col items-center justify-center bg-[#070b12]">
                    {isHydratingPreview ? (
                      <div className="py-12 flex flex-col items-center gap-2 text-slate-300 font-mono text-xs">
                        <Loader2 size={24} className="animate-spin text-amber-400" />
                        <span>Loading full document from IndexedDB vault...</span>
                      </div>
                    ) : previewItem.format === 'jpg' && previewItem.dataUrl && !imageErrors[previewItem.id] ? (
                      <img
                        src={previewItem.dataUrl}
                        alt={previewItem.title}
                        onError={() => setImageErrors(prev => ({ ...prev, [previewItem.id]: true }))}
                        className="max-w-full max-h-[65vh] object-contain rounded-lg shadow-2xl border border-white/10"
                      />
                    ) : previewItem.format === 'pdf' && previewItem.dataUrl ? (
                      <object
                        data={previewItem.dataUrl}
                        type="application/pdf"
                        className="w-full h-[62vh] rounded-lg bg-white border border-slate-700"
                      >
                        <div className="p-8 text-center space-y-3 text-slate-200">
                          <FileText size={32} className="mx-auto text-rose-400" />
                          <h4 className="font-serif font-bold text-base">{previewItem.title}</h4>
                          <p className="text-xs text-slate-400 max-w-md mx-auto">
                            {previewItem.description || 'PDF embedded view unavailable in this browser container. Use Download PDF or Print below.'}
                          </p>
                        </div>
                      </object>
                    ) : previewItem.format === 'csv' && csvData && csvData.headers.length > 0 ? (
                      <div className="w-full flex flex-col gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-xl p-2.5">
                          <div className="relative flex-1 min-w-[180px]">
                            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              value={previewCsvSearch}
                              onChange={e => setPreviewCsvSearch(e.target.value)}
                              placeholder="Filter spreadsheet rows..."
                              className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400 font-mono"
                            />
                          </div>
                          <span className="text-[11px] font-mono text-emerald-300 tabular-nums">
                            {filteredCsvRows.length} rows · {csvData.headers.length} cols
                          </span>
                        </div>

                        <div className="w-full max-h-[52vh] overflow-auto border border-slate-800 rounded-xl bg-slate-950">
                          <table className="w-full text-left text-xs font-mono border-collapse">
                            <thead className="sticky top-0 bg-slate-900 text-amber-300 border-b border-slate-700">
                              <tr>
                                <th className="py-2 px-2.5 border-r border-slate-800 text-slate-400 w-10">#</th>
                                {csvData.headers.map((h, i) => (
                                  <th key={i} className="py-2 px-3 border-r border-slate-800 whitespace-nowrap font-bold">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70 tabular-nums">
                              {filteredCsvRows.map((row, rIdx) => (
                                <tr key={rIdx} className="hover:bg-slate-900/60">
                                  <td className="py-1.5 px-2.5 border-r border-slate-800/70 text-slate-500">{rIdx + 1}</td>
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="py-1.5 px-3 border-r border-slate-800/70 text-slate-200 whitespace-nowrap">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {csvData.footer && (
                          <div className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/30 text-emerald-300 font-mono text-xs">
                            {csvData.footer}
                          </div>
                        )}
                      </div>
                    ) : previewItem.format === 'json' && decodedText ? (
                      <pre className="w-full max-h-[60vh] overflow-auto p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-sky-200 whitespace-pre-wrap break-all">
                        {decodedText}
                      </pre>
                    ) : (
                      <div className="p-8 text-center space-y-4 max-w-md text-slate-200">
                        <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center bg-white/5 border border-white/10">
                          {previewItem.format === 'pdf' ? (
                            <FileText size={32} className="text-rose-400" />
                          ) : previewItem.format === 'csv' ? (
                            <FileSpreadsheet size={32} className="text-emerald-400" />
                          ) : previewItem.format === 'json' ? (
                            <Database size={32} className="text-sky-400" />
                          ) : (
                            <ImageIcon size={32} className="text-amber-400" />
                          )}
                        </div>
                        <div>
                          <h4 className="font-serif font-bold text-lg">{previewItem.title}</h4>
                          <p className="text-xs text-slate-400 mt-1">{previewItem.description || 'Export document archived'}</p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-4 bg-[var(--panel-raised)] border-t border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 font-mono">
                    <button
                      type="button"
                      onClick={() => setItemToDelete(previewItem)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--red)]/10 border border-[var(--red)]/30 text-[var(--red)] text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Trash2 size={14} />
                      <span>Delete</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      {(previewItem.format === 'csv' || previewItem.format === 'json') && decodedText && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(decodedText);
                              setPreviewCopied(true);
                              setTimeout(() => setPreviewCopied(false), 2000);
                            } catch {}
                          }}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {previewCopied ? <Check size={14} className="text-[var(--green)]" /> : <Copy size={14} />}
                          <span>{previewCopied ? 'Copied' : `Copy ${previewItem.format.toUpperCase()}`}</span>
                        </button>
                      )}

                      {previewItem.format === 'jpg' && previewItem.dataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            triggerDirectPrint({
                              html: `<div style="text-align:center;padding:16px;"><img src="${previewItem.dataUrl}" style="max-width:100%;height:auto;" /></div>`,
                              title: previewItem.title
                            })
                          }
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Printer size={14} />
                          <span>Print Image</span>
                        </button>
                      )}

                      {previewItem.format === 'csv' && csvData && csvData.headers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const th = csvData.headers.map(h => `<th style="padding:7px 8px;border:1px solid #cbd5e1;background:#f1f5f9;text-align:left;">${escapeHtmlText(h)}</th>`).join('');
                            const tb = filteredCsvRows
                              .map(r => `<tr>${r.map(c => `<td style="padding:6px 8px;border:1px solid #e2e8f0;">${escapeHtmlText(c)}</td>`).join('')}</tr>`)
                              .join('');
                            triggerDirectPrint({
                              html: `<div style="font-family:Arial,sans-serif;padding:20px;"><h2 style="margin:0 0 8px 0;">${escapeHtmlText(previewItem.title)}</h2><table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`,
                              title: previewItem.title
                            });
                          }}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Printer size={14} />
                          <span>Print Table</span>
                        </button>
                      )}

                      {previewItem.format === 'pdf' && previewItem.dataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            triggerDirectPrint({
                              html: `<div style="text-align:center;padding:8px;"><iframe src="${previewItem.dataUrl}" style="width:100%;height:92vh;border:0;"></iframe></div>`,
                              title: previewItem.title
                            })
                          }
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Printer size={14} />
                          <span>Print PDF</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleShareItem(previewItem)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] hover:border-[var(--green)] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Share2 size={14} />
                        <span>{sharingFeedbackId === previewItem.id ? 'Shared' : 'Share'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadItem(previewItem)}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {downloadFeedbackId === previewItem.id ? <Check size={14} /> : <Download size={14} />}
                        <span>Download {previewItem.format.toUpperCase()}</span>
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {itemToDelete && (
        <div
          onClick={() => setItemToDelete(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 font-sans overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-3 text-[var(--red)]">
              <AlertTriangle size={20} />
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)]">Delete Exported File?</h3>
                <p className="text-xs text-[var(--text-dim)] font-mono">Removes the archive entry from local storage.</p>
              </div>
            </div>
            <div className="p-3 bg-[var(--panel-raised)] rounded-xl border border-[var(--steel-line)] text-xs font-mono">
              <p className="font-bold text-[var(--text)] line-clamp-1">{itemToDelete.title}</p>
              <p className="text-[var(--text-dim)] text-[11px] truncate">{itemToDelete.fileName}</p>
            </div>
            <div className="flex items-center justify-end gap-2 font-mono text-xs">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                className="px-4 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirmed}
                className="px-4 py-2 rounded-xl bg-[var(--red)] text-white font-bold cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Selected Confirmation Modal */}
      {showBulkDeleteConfirm && (
        <div
          onClick={() => setShowBulkDeleteConfirm(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 font-sans overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-3 text-[var(--red)]">
              <Trash2 size={20} />
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  Delete {selectedExportIds.length} Selected File{selectedExportIds.length === 1 ? '' : 's'}?
                </h3>
                <p className="text-xs text-[var(--text-dim)] font-mono">
                  Removes the selected export archive entries from local storage and IndexedDB.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 font-mono text-xs">
              <button
                type="button"
                onClick={() => setShowBulkDeleteConfirm(false)}
                className="px-4 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBatchDeleteConfirmed}
                className="px-4 py-2 rounded-xl bg-[var(--red)] text-white font-bold cursor-pointer"
              >
                Delete Selected ({selectedExportIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All Confirmation Modal */}
      {showClearAllConfirm && (
        <div
          onClick={() => setShowClearAllConfirm(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 font-sans overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-3 text-[var(--red)]">
              <Trash2 size={20} />
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)]">Clear All Exported Files?</h3>
                <p className="text-xs text-[var(--text-dim)] font-mono">
                  Removes all {exportedItems.length} files from the gallery archive.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 font-mono text-xs">
              <button
                type="button"
                onClick={() => setShowClearAllConfirm(false)}
                className="px-4 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearAllConfirmed}
                className="px-4 py-2 rounded-xl bg-[var(--red)] text-white font-bold cursor-pointer"
              >
                Clear All Files
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Catalog Ready Blueprint / Image / Product Delete Confirmation Modal */}
      {catalogDeleteTarget && (() => {
        const hasPhoto = Boolean((catalogDeleteTarget.imageUrl || '').trim());
        const hasBlueprint = Boolean(customBlueprints[catalogDeleteTarget.id] || catalogDeleteTarget.blueprintSpecs);
        return (
          <div
            onClick={() => setCatalogDeleteTarget(null)}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 font-sans overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center gap-3 text-[var(--red)]">
                <Trash2 size={20} />
                <div>
                  <h3 className="font-serif font-bold text-base text-[var(--text)]">
                    Delete Ready Blueprint / Image?
                  </h3>
                  <p className="text-xs text-[var(--text-dim)] font-mono">
                    Choose what to remove for this rod model.
                  </p>
                </div>
              </div>

              <div className="p-3 bg-[var(--panel-raised)] rounded-xl border border-[var(--steel-line)] text-xs font-mono space-y-1">
                <p className="font-bold text-[var(--text)] line-clamp-1">{catalogDeleteTarget.name}</p>
                <p className="text-[var(--text-dim)] text-[11px] tabular-nums">
                  {catalogDeleteTarget.size || '18 inch'} · {catalogDeleteTarget.gauge || '16 Gauge'} ·{' '}
                  {formatWeightKg(resolveProductWeightKg(catalogDeleteTarget, customBlueprints[catalogDeleteTarget.id]))}
                </p>
              </div>

              <div className="space-y-2 font-mono text-xs">
                {hasPhoto && onSaveProduct && (
                  <button
                    type="button"
                    onClick={() => handleRemoveProductPhoto(catalogDeleteTarget)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-amber-400 text-[var(--text)] font-bold cursor-pointer"
                  >
                    <span>Remove Attached Product Photo Only</span>
                    <ImageIcon size={14} className="text-amber-400" />
                  </button>
                )}

                {hasBlueprint && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomBlueprint(catalogDeleteTarget)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500 hover:text-black text-[var(--yellow)] font-bold cursor-pointer"
                  >
                    <span>Delete Custom CAD Blueprint Specs</span>
                    <Compass size={14} />
                  </button>
                )}

                {onDeleteProduct && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCatalogProduct(catalogDeleteTarget)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--red)] text-white font-bold cursor-pointer hover:opacity-90"
                  >
                    <span>Delete Entire Rod Model (Recycle Bin)</span>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>

              <div className="flex justify-end pt-1 font-mono text-xs">
                <button
                  type="button"
                  onClick={() => setCatalogDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Interactive Rod Design Blueprint Studio Modal */}
      {blueprintStudioProduct && (
        <DesignBlueprintStudio
          product={blueprintStudioProduct}
          language={language}
          companyName={companyName}
          isOpen={Boolean(blueprintStudioProduct)}
          hasSavedBlueprint={Boolean(customBlueprints[blueprintStudioProduct.id] || blueprintStudioProduct.blueprintSpecs)}
          onDeleteBlueprint={prod => setCatalogDeleteTarget(prod)}
          onClose={() => setBlueprintStudioProduct(null)}
          onSaveBlueprint={handleSaveBlueprint}
          onAddToCart={onAddToCart}
        />
      )}

      {/* Product Gallery SMS Quick Action & Stock Template Customization Modal */}
      {productSmsModal && (() => {
        const allPresets = [...DEFAULT_PRODUCT_SMS_PRESETS, ...customSmsPresets];
        const customerTypesInUse = Array.from(
          new Set([
            ...SMS_CUSTOMER_TYPES,
            ...customSmsPresets.map(p => (p.customerType || '').trim()).filter(Boolean)
          ])
        );
        const visiblePresets = allPresets.filter(p => {
          if (productSmsModal.customerTypeFilter === 'All Customers') return true;
          const pType = (p.customerType || 'All Customers').trim();
          return pType === 'All Customers' || pType === productSmsModal.customerTypeFilter;
        });

        const persistSmsPresets = (updated: ProductSmsAvailabilityPreset[]) => {
          setCustomSmsPresets(updated);
          try {
            localStorage.setItem('falcon_product_sms_presets', JSON.stringify(updated));
          } catch {
            // Ignore storage error
          }
        };

        const handleSaveTemplateFromSettings = (e: React.FormEvent) => {
          e.preventDefault();
          const cleanLabel = productSmsModal.draftLabel.trim();
          const cleanStock = productSmsModal.draftStockLine.trim();
          const cleanBody = productSmsModal.draftCustomBody.trim();
          if (!cleanLabel || (!cleanStock && !cleanBody)) return;

          const cleanCustomerType = productSmsModal.draftCustomerType.trim() || 'All Customers';
          let savedPreset: ProductSmsAvailabilityPreset;
          let nextList: ProductSmsAvailabilityPreset[];

          if (productSmsModal.editingPresetId) {
            savedPreset = {
              id: productSmsModal.editingPresetId,
              label: cleanLabel,
              customerType: cleanCustomerType,
              template: cleanStock,
              customBody: cleanBody || undefined,
              isCustom: true
            };
            nextList = customSmsPresets.map(p =>
              p.id === productSmsModal.editingPresetId ? savedPreset : p
            );
          } else {
            savedPreset = {
              id: `custom_${Date.now()}`,
              label: cleanLabel,
              customerType: cleanCustomerType,
              template: cleanStock,
              customBody: cleanBody || undefined,
              isCustom: true
            };
            nextList = [...customSmsPresets, savedPreset];
          }

          persistSmsPresets(nextList);
          const rendered = renderProductSmsPresetMessage(savedPreset, productSmsModal.baseParams);
          setProductSmsModal(prev =>
            prev
              ? {
                  ...prev,
                  selectedPresetId: savedPreset.id,
                  availabilityTemplate: savedPreset.template,
                  message: rendered,
                  editingPresetId: null,
                  draftLabel: '',
                  draftStockLine: '',
                  draftCustomBody: '',
                  settingsOpen: false,
                  copied: false
                }
              : null
          );
        };

        return (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-3 sm:p-4 overflow-y-auto">
            <div className="w-full max-w-md bg-[var(--panel)] border border-sky-500/45 rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3.5 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-sky-500/15 border border-sky-500/35 text-sky-400 shrink-0">
                    {productSmsModal.settingsOpen ? <Settings size={18} /> : <MessageSquare size={18} />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-serif font-bold text-base text-[var(--text)] truncate">
                      {productSmsModal.settingsOpen ? 'SMS Template Settings' : 'Send Spec & Stock SMS'}
                    </h3>
                    <p className="text-[11px] text-[var(--text-dim)] truncate">
                      {productSmsModal.settingsOpen
                        ? 'Create & edit custom templates by customer type'
                        : `${productSmsModal.baseParams.product.name} · ${productSmsModal.baseParams.lengthInches}" · ${productSmsModal.baseParams.gauge}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setProductSmsModal(prev =>
                        prev
                          ? {
                              ...prev,
                              settingsOpen: !prev.settingsOpen,
                              editingPresetId: null
                            }
                          : null
                      )
                    }
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                      productSmsModal.settingsOpen
                        ? 'bg-sky-500 border-sky-400 text-black'
                        : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-sky-400 hover:border-sky-400/60'
                    }`}
                    title={
                      productSmsModal.settingsOpen
                        ? 'Back to SMS dispatch view'
                        : 'Manage & create custom SMS templates for different customer types'
                    }
                    aria-label="SMS template settings"
                  >
                    {productSmsModal.settingsOpen ? <ArrowLeft size={13} /> : <Settings size={13} />}
                    <span>{productSmsModal.settingsOpen ? 'Back' : 'Templates'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductSmsModal(null)}
                    className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer shrink-0"
                    aria-label="Close product SMS modal"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {productSmsModal.settingsOpen ? (
                <div className="space-y-3.5">
                  {/* Saved Custom Templates List */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[var(--text-dim)]">
                        Saved Custom Templates ({customSmsPresets.length})
                      </span>
                      <span className="text-[10px] font-mono text-sky-400">
                        Persisted across catalog
                      </span>
                    </div>

                    {customSmsPresets.length === 0 ? (
                      <div className="p-3 rounded-xl border border-dashed border-[var(--steel-line)] text-center text-[11px] text-[var(--text-dim)]">
                        No custom templates yet. Create templates below for Wholesale Factories, Dealers, VIPs, or Retail Shops.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                        {customSmsPresets.map(tpl => (
                          <div
                            key={tpl.id}
                            className={`p-2.5 rounded-xl border flex items-start justify-between gap-2 transition ${
                              productSmsModal.editingPresetId === tpl.id
                                ? 'bg-sky-500/10 border-sky-400'
                                : 'bg-[var(--panel-raised)] border-[var(--steel-line)]'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-[var(--text)] truncate">
                                  {tpl.label}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[9px] font-mono font-bold text-[var(--yellow)]">
                                  {tpl.customerType || 'All Customers'}
                                </span>
                              </div>
                              <p className="text-[10.5px] text-[var(--text-dim)] font-mono line-clamp-2">
                                {tpl.customBody || tpl.template}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextMsg = renderProductSmsPresetMessage(
                                    tpl,
                                    productSmsModal.baseParams
                                  );
                                  setProductSmsModal(prev =>
                                    prev
                                      ? {
                                          ...prev,
                                          selectedPresetId: tpl.id,
                                          customerTypeFilter: tpl.customerType || 'All Customers',
                                          availabilityTemplate: tpl.template,
                                          message: nextMsg,
                                          settingsOpen: false,
                                          copied: false
                                        }
                                      : null
                                  );
                                }}
                                className="px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-400 hover:bg-sky-500 hover:text-black text-[10px] font-bold cursor-pointer"
                                title="Use this template now"
                              >
                                Use
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setProductSmsModal(prev =>
                                    prev
                                      ? {
                                          ...prev,
                                          editingPresetId: tpl.id,
                                          draftLabel: tpl.label,
                                          draftCustomerType: tpl.customerType || 'Factory / Wholesale',
                                          draftStockLine: tpl.template,
                                          draftCustomBody: tpl.customBody || ''
                                        }
                                      : null
                                  )
                                }
                                className="p-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                                title="Edit template"
                                aria-label={`Edit ${tpl.label}`}
                              >
                                <Edit2 size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = customSmsPresets.filter(p => p.id !== tpl.id);
                                  persistSmsPresets(updated);
                                  setProductSmsModal(prev => {
                                    if (!prev) return null;
                                    const wasEditing = prev.editingPresetId === tpl.id;
                                    const wasSelected = prev.selectedPresetId === tpl.id;
                                    return {
                                      ...prev,
                                      ...(wasEditing
                                        ? {
                                            editingPresetId: null,
                                            draftLabel: '',
                                            draftStockLine: '',
                                            draftCustomBody: ''
                                          }
                                        : {}),
                                      ...(wasSelected
                                        ? {
                                            selectedPresetId: 'live_stock',
                                            availabilityTemplate: '',
                                            message: formatProductSpecSmsMessage(prev.baseParams)
                                          }
                                        : {})
                                    };
                                  });
                                }}
                                className="p-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                                title="Delete template"
                                aria-label={`Delete ${tpl.label}`}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Create / Edit Template Form */}
                  <form
                    onSubmit={handleSaveTemplateFromSettings}
                    className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[var(--text)]">
                        {productSmsModal.editingPresetId ? 'Edit Custom Template' : 'Create New Customer Template'}
                      </span>
                      {productSmsModal.editingPresetId && (
                        <button
                          type="button"
                          onClick={() =>
                            setProductSmsModal(prev =>
                              prev
                                ? {
                                    ...prev,
                                    editingPresetId: null,
                                    draftLabel: '',
                                    draftStockLine: '',
                                    draftCustomBody: ''
                                  }
                                : null
                            )
                          }
                          className="text-[10px] text-[var(--text-dim)] hover:text-[var(--text)] underline cursor-pointer"
                        >
                          Cancel Edit
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-[var(--text-dim)] mb-0.5">
                          Template Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={productSmsModal.draftLabel}
                          onChange={e =>
                            setProductSmsModal(prev =>
                              prev ? { ...prev, draftLabel: e.target.value } : null
                            )
                          }
                          placeholder="e.g. Wholesale Lot Quote"
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-sky-400"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-[var(--text-dim)] mb-0.5">
                          Customer Type
                        </label>
                        <select
                          value={productSmsModal.draftCustomerType}
                          onChange={e =>
                            setProductSmsModal(prev =>
                              prev ? { ...prev, draftCustomerType: e.target.value } : null
                            )
                          }
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-sky-400 cursor-pointer"
                        >
                          {SMS_CUSTOMER_TYPES.map(ct => (
                            <option key={ct} value={ct}>
                              {ct}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-[var(--text-dim)] mb-0.5">
                        Stock Availability Line
                      </label>
                      <input
                        type="text"
                        value={productSmsModal.draftStockLine}
                        onChange={e =>
                          setProductSmsModal(prev =>
                            prev ? { ...prev, draftStockLine: e.target.value } : null
                          )
                        }
                        placeholder="e.g. Ready for Dispatch (Min 50 pcs factory lot)"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-sky-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[10px] font-semibold text-[var(--text-dim)]">
                          Full Custom Message Body (Optional)
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setProductSmsModal(prev =>
                              prev
                                ? {
                                    ...prev,
                                    draftCustomBody: [
                                      '{brand} - WHOLESALE OFFER',
                                      'Model: {product} ({size})',
                                      'Spec: {gauge} · {finish} · {weight}/pc',
                                      'Rate: {price}/pc ({ratePerKg})',
                                      'Availability: {stock}'
                                    ].join('\n')
                                  }
                                : null
                            )
                          }
                          className="text-[10px] font-mono text-sky-400 hover:underline cursor-pointer"
                        >
                          Insert Sample Layout
                        </button>
                      </div>
                      <textarea
                        rows={4}
                        value={productSmsModal.draftCustomBody}
                        onChange={e =>
                          setProductSmsModal(prev =>
                            prev ? { ...prev, draftCustomBody: e.target.value } : null
                          )
                        }
                        placeholder="Leave empty to use standard spec format with Stock Availability Line above, OR craft a custom message using placeholders below."
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-2 text-[11px] font-mono text-[var(--text)] focus:outline-none focus:border-sky-400 resize-y"
                      />
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {['{product}', '{size}', '{gauge}', '{finish}', '{weight}', '{price}', '{stock}'].map(tok => (
                          <button
                            key={tok}
                            type="button"
                            onClick={() =>
                              setProductSmsModal(prev =>
                                prev
                                  ? {
                                      ...prev,
                                      draftCustomBody: prev.draftCustomBody
                                        ? `${prev.draftCustomBody}${prev.draftCustomBody.endsWith(' ') || prev.draftCustomBody.endsWith('\n') ? '' : ' '}${tok}`
                                        : tok
                                    }
                                  : null
                              )
                            }
                            className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-sky-400 text-[9.5px] font-mono text-sky-400 cursor-pointer"
                            title={`Insert ${tok}`}
                          >
                            +{tok}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={
                        !productSmsModal.draftLabel.trim() ||
                        (!productSmsModal.draftStockLine.trim() && !productSmsModal.draftCustomBody.trim())
                      }
                      className="w-full py-2 px-3 rounded-xl bg-[var(--yellow)] hover:opacity-90 disabled:opacity-45 text-black font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <Save size={13} />
                      <span>
                        {productSmsModal.editingPresetId ? 'Update & Apply Template' : 'Save & Apply Template'}
                      </span>
                    </button>
                  </form>
                </div>
              ) : (
                <>
                  {/* Customer Type Filter + Preset Stock Availability Templates */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold text-[var(--text-dim)]">
                        Customer Type &amp; Preset
                      </label>
                      <select
                        value={productSmsModal.customerTypeFilter}
                        onChange={e =>
                          setProductSmsModal(prev =>
                            prev ? { ...prev, customerTypeFilter: e.target.value } : null
                          )
                        }
                        aria-label="Filter SMS presets by customer type"
                        className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-0.5 text-[10px] font-mono text-sky-400 focus:outline-none focus:border-sky-400 cursor-pointer"
                      >
                        {customerTypesInUse.map(ct => (
                          <option key={ct} value={ct}>
                            {ct}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {visiblePresets.map(preset => {
                        const isActive = productSmsModal.selectedPresetId === preset.id;
                        return (
                          <div key={preset.id} className="inline-flex items-center">
                            <button
                              type="button"
                              onClick={() => {
                                const nextMessage = renderProductSmsPresetMessage(
                                  preset,
                                  productSmsModal.baseParams
                                );
                                setProductSmsModal(prev =>
                                  prev
                                    ? {
                                        ...prev,
                                        selectedPresetId: preset.id,
                                        availabilityTemplate: preset.template,
                                        message: nextMessage,
                                        copied: false
                                      }
                                    : null
                                );
                              }}
                              className={`px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer border ${
                                preset.isCustom ? 'rounded-l-lg border-r-0' : 'rounded-lg'
                              } ${
                                isActive
                                  ? 'bg-sky-500 border-sky-400 text-black font-bold'
                                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text)] hover:border-sky-400/70'
                              }`}
                              title={preset.customerType ? `Customer Type: ${preset.customerType}` : undefined}
                            >
                              <span>{preset.label}</span>
                              {preset.isCustom && preset.customerType && preset.customerType !== 'All Customers' && (
                                <span className={`ml-1 text-[9px] font-mono ${isActive ? 'text-black/75' : 'text-[var(--yellow)]'}`}>
                                  · {preset.customerType.split('/')[0].trim()}
                                </span>
                              )}
                            </button>
                            {preset.isCustom && (
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = customSmsPresets.filter(p => p.id !== preset.id);
                                  persistSmsPresets(updated);
                                  if (productSmsModal.selectedPresetId === preset.id) {
                                    const resetMsg = formatProductSpecSmsMessage(productSmsModal.baseParams);
                                    setProductSmsModal(prev =>
                                      prev
                                        ? {
                                            ...prev,
                                            selectedPresetId: 'live_stock',
                                            availabilityTemplate: '',
                                            message: resetMsg
                                          }
                                        : null
                                    );
                                  }
                                }}
                                className={`px-1.5 py-1 rounded-r-lg border text-[10px] cursor-pointer transition ${
                                  isActive
                                    ? 'bg-sky-500 border-sky-400 text-black hover:bg-sky-600'
                                    : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-400'
                                }`}
                                title="Delete custom preset"
                                aria-label={`Delete preset ${preset.label}`}
                              >
                                <X size={10} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Stock Availability Line + Quick Save Preset */}
                  <div className="p-2.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                    <label className="block text-[11px] font-semibold text-[var(--text-dim)]">
                      Personalize Stock Availability Line
                    </label>
                    <input
                      type="text"
                      value={productSmsModal.availabilityTemplate}
                      onChange={e => {
                        const val = e.target.value;
                        const nextMsg = formatProductSpecSmsMessage({
                          ...productSmsModal.baseParams,
                          availabilityTemplate: val
                        });
                        setProductSmsModal(prev =>
                          prev
                            ? {
                                ...prev,
                                selectedPresetId: 'custom_inline',
                                availabilityTemplate: val,
                                message: nextMsg,
                                copied: false
                              }
                            : null
                        );
                      }}
                      placeholder="e.g. Ready in 200 pcs — Dispatch by 4 PM today"
                      className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-sky-400"
                    />
                    {productSmsModal.availabilityTemplate.trim() && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={productSmsModal.newPresetLabel}
                          onChange={e =>
                            setProductSmsModal(prev =>
                              prev ? { ...prev, newPresetLabel: e.target.value } : null
                            )
                          }
                          placeholder="Preset name (e.g. Evening Dispatch)"
                          className="flex-1 min-w-0 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1 text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const tpl = productSmsModal.availabilityTemplate.trim();
                            if (!tpl) return;
                            const label = productSmsModal.newPresetLabel.trim() || tpl.slice(0, 18);
                            const newPreset: ProductSmsAvailabilityPreset = {
                              id: `custom_${Date.now()}`,
                              label,
                              customerType: productSmsModal.customerTypeFilter || 'All Customers',
                              template: tpl,
                              isCustom: true
                            };
                            const updated = [...customSmsPresets, newPreset];
                            persistSmsPresets(updated);
                            setProductSmsModal(prev =>
                              prev
                                ? {
                                    ...prev,
                                    selectedPresetId: newPreset.id,
                                    newPresetLabel: ''
                                  }
                                : null
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[var(--yellow)]/20 border border-[var(--yellow)]/50 hover:bg-[var(--yellow)] hover:text-black text-[var(--yellow)] text-[11px] font-bold flex items-center gap-1 transition cursor-pointer shrink-0"
                        >
                          <Plus size={11} />
                          <span>Save Preset</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Optional Recipient SIM Number */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-[var(--text-dim)]">
                      Recipient Mobile Number (Optional)
                    </label>
                    <div className="relative">
                      <Phone size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                      <input
                        type="tel"
                        value={productSmsModal.phone}
                        onChange={e =>
                          setProductSmsModal(prev => (prev ? { ...prev, phone: e.target.value } : null))
                        }
                        placeholder="e.g. 0300-1234567 (leave blank to pick in SMS app)"
                        className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg pl-8 pr-3 py-1.5 text-xs font-mono text-[var(--text)] focus:outline-none focus:border-sky-400"
                      />
                    </div>
                  </div>

                  {/* Editable SMS Preview */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label className="font-semibold text-[var(--text-dim)]">SMS Text Preview</label>
                      <span className="font-mono text-[10px] text-sky-400 tabular-nums">
                        {productSmsModal.message.length} chars · {Math.max(1, Math.ceil(productSmsModal.message.length / 160))} SMS
                      </span>
                    </div>
                    <textarea
                      rows={7}
                      value={productSmsModal.message}
                      onChange={e =>
                        setProductSmsModal(prev =>
                          prev ? { ...prev, message: e.target.value, copied: false } : null
                        )
                      }
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3 text-xs font-mono text-[var(--text)] leading-relaxed focus:outline-none focus:border-sky-400 resize-y"
                    />
                  </div>

                  {/* Dispatch Actions */}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(productSmsModal.message);
                          setProductSmsModal(prev => (prev ? { ...prev, copied: true } : null));
                          setTimeout(() => {
                            setProductSmsModal(prev => (prev ? { ...prev, copied: false } : null));
                          }, 2000);
                        } catch {
                          // Ignore clipboard error
                        }
                      }}
                      className="px-3 py-2.5 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] flex items-center gap-1.5 transition cursor-pointer shrink-0"
                    >
                      {productSmsModal.copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                      <span>{productSmsModal.copied ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const targetProductId = productSmsModal.productId;
                        const digits = formatWhatsAppPhone(productSmsModal.phone);
                        const smsTarget = formatSmsRecipient(digits, productSmsModal.phone);
                        await shareCustomTextViaSms({
                          message: productSmsModal.message,
                          smsTarget
                        });
                        setSmsFeedbackId(targetProductId);
                        setTimeout(() => {
                          setSmsFeedbackId(prev => (prev === targetProductId ? null : prev));
                        }, 2200);
                        setProductSmsModal(null);
                      }}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-black font-bold text-xs flex items-center justify-center gap-1.5 shadow transition active:scale-95 cursor-pointer"
                    >
                      <Send size={13} />
                      <span>Send via Cellular SMS</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default GalleryView;
