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
  Database
} from 'lucide-react';
import { Product, AppLanguage, RecipeItem, ExportedItem, RodBlueprintSpecs } from '../types';
import { DesignBlueprintStudio, RodBlueprintSvgOverlay } from './DesignBlueprintStudio';
import { TRANSLATIONS } from '../utils/i18n';
import {
  fmt,
  parseDiameterToInches,
  formatDiameterMm,
  STANDARD_DIAMETER_OPTIONS,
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

interface GalleryViewProps {
  products: Product[];
  language: AppLanguage;
  companyName: string;
  initialTab?: 'catalog' | 'custom_designer' | 'exports';
  onAddToCart: (product: Product, color?: string, size?: string, initialQty?: number) => void;
  onNavigateToPos?: () => void;
  onSaveProduct?: (product: Product) => void;
}

type GallerySortKey = 'name' | 'price_asc' | 'price_desc' | 'length_asc' | 'length_desc';
type GalleryFinishFilter = 'all' | 'painted' | 'raw';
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
  const holeSizeMm = specs?.holeSizeMm ?? 8;
  const topHoleCount = specs ? specs.topHoleCount : 1;
  const bottomHoleCount = specs ? specs.bottomHoleCount : 2;
  const hasSafetySlit = specs ? specs.hasSafetySlit : true;
  const hasWireConduit = specs ? specs.hasWireConduit : true;
  const canopyRings = specs ? specs.canopyRings : true;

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
      className={`relative flex items-center justify-center p-3 rounded-xl bg-gradient-to-b from-[#0b1320] to-[#040810] border border-[#1e293b] select-none ${
        isInspecting ? 'h-64 sm:h-76' : 'h-48'
      }`}
    >
      <div className="absolute inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:12px_12px] opacity-40 rounded-xl" />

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
            <rect x={startX - 14} y={centerY - 16} width="16" height="32" rx="3" fill="#1e293b" stroke="#f59e0b" strokeWidth="2" />
            <rect x={startX - 16} y={centerY - 22} width="5" height="8" rx="1" fill="#475569" stroke="#f59e0b" strokeWidth="1" />
            <rect x={startX - 16} y={centerY + 14} width="5" height="8" rx="1" fill="#475569" stroke="#f59e0b" strokeWidth="1" />
            <line x1={startX - 13.5} y1={centerY - 24} x2={startX - 13.5} y2={centerY + 24} stroke="#94a3b8" strokeWidth="1.5" />
            {topHoleCount > 0 && (
              <circle cx={startX - 6} cy={centerY} r={holeRadius} fill="#0b1320" stroke="#f59e0b" strokeWidth="1.4" />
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
            <rect x={startX + pipeWidth - 2} y={centerY - 16} width="18" height="32" rx="3" fill="#1e293b" stroke="#f59e0b" strokeWidth="2" />
            <rect x={startX + pipeWidth + 11} y={centerY - 22} width="5" height="8" rx="1" fill="#475569" stroke="#f59e0b" strokeWidth="1" />
            <rect x={startX + pipeWidth + 11} y={centerY + 14} width="5" height="8" rx="1" fill="#475569" stroke="#f59e0b" strokeWidth="1" />
            <line x1={startX + pipeWidth + 13.5} y1={centerY - 24} x2={startX + pipeWidth + 13.5} y2={centerY + 24} stroke="#94a3b8" strokeWidth="1.5" />
            {bottomHoleCount >= 1 && (
              <circle cx={startX + pipeWidth + 6} cy={bottomHoleCount === 2 ? centerY - 5 : centerY} r={holeRadius} fill="#0b1320" stroke="#f59e0b" strokeWidth="1.4" />
            )}
            {bottomHoleCount === 2 && (
              <circle cx={startX + pipeWidth + 6} cy={centerY + 5} r={holeRadius} fill="#0b1320" stroke="#f59e0b" strokeWidth="1.4" />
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
            <text x="140" y="28" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
              TUBE: {wireGauge} · CLAMP: {clampSize} ({clampGauge}) · HOLE Ø{holeSizeMm}mm
            </text>
          </>
        )}
      </svg>

      {/* Clean Corner Technical Callouts (No decorative status dots or pill spam) */}
      <div className="absolute top-2 left-2.5 font-mono text-[10px] text-slate-300 tabular-nums">
        {sizeInches}&quot; · Ø{diameterInches}
      </div>
      <div className="absolute top-2 right-2.5 font-mono text-[10px] text-sky-300 font-semibold">
        {threadType === 'without_thread' ? 'Unthreaded' : `Threaded (${threadStandard})`}
      </div>
      <div className="absolute bottom-2 left-2.5 font-mono text-[10px] text-slate-300">
        {hasTopClamp && hasBottomClamp
          ? 'Dual Clamps'
          : !hasTopClamp && !hasBottomClamp
          ? 'Bare Pipe'
          : hasTopClamp
          ? 'Top Clamp Only'
          : 'Bottom Coupler Only'}
      </div>
      <div className="absolute bottom-2 right-2.5 font-mono text-[10px] text-amber-300 font-semibold">
        {wireGauge}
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
  onSaveProduct
}) => {
  const [selectedCat, setSelectedCat] = useState<string>('All');
  const [sizeFilter, setSizeFilter] = useState<string>('all');
  const [finishFilter, setFinishFilter] = useState<GalleryFinishFilter>('all');
  const [sortBy, setSortBy] = useState<GallerySortKey>('name');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cartFeedback, setCartFeedback] = useState<number | null>(null);
  const [selectedColors, setSelectedColors] = useState<Record<number, string>>({});
  const [selectedSizes, setSelectedSizes] = useState<Record<number, string>>({});
  const [selectedQtys, setSelectedQtys] = useState<Record<number, number>>({});
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [activeTab, setActiveTab] = useState<'catalog' | 'custom_designer' | 'exports'>(initialTab);
  const [customCartAdded, setCustomCartAdded] = useState(false);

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

  const handleSaveBlueprint = (productId: number, updatedSpecs: RodBlueprintSpecs) => {
    setCustomBlueprints(prev => {
      const updated = { ...prev, [productId]: updatedSpecs };
      try {
        localStorage.setItem('falcon_rod_blueprints', JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save rod blueprint', e);
      }
      return updated;
    });

    if (onSaveProduct) {
      const found = products.find(p => p.id === productId);
      if (found) {
        onSaveProduct({
          ...found,
          blueprintSpecs: updatedSpecs
        });
      }
    }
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
  const [designerCadViewMode, setDesignerCadViewMode] = useState<'assembly' | 'rod' | 'clamps' | 'garter_pin' | 'exploded'>('assembly');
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
  const [calcClampStyle, setCalcClampStyle] = useState<'standard' | 'heavy_duty' | 'ring_collar' | 'welded_flange' | 'telescopic_sleeve'>('standard');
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
    notes: calcNotes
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
    setCalcLoadRatingKg(preset.loadKg);
    setCalcCanopyRings(preset.rodType === 'ceiling');
    setCalcHasMono(preset.rodType === 'ceiling');
  };

  const handleLoadProductIntoDesigner = (prodId: number | 'custom') => {
    setSelectedCatalogProductId(prodId);
    if (prodId === 'custom') return;
    const found = products.find(p => p.id === prodId);
    if (!found) return;

    const specs = customBlueprints[found.id] || found.blueprintSpecs;
    const sizeNum = extractLengthNumber(found.size);
    setCalcDiameter(specs?.lengthInches || sizeNum);
    setCalcColor(found.color || specs?.finishColor || 'Matt Black');
    setCalcGauge(found.gauge || specs?.gauge || '16 Gauge');
    if (specs) {
      setCalcRodType(specs.rodType || 'ceiling');
      setCalcClampSize(specs.clampSize || specs.diameterInches || '3/4"');
      setCalcClampGauge(specs.clampGauge || '16 Gauge');
      setCalcHasTopClamp(specs.hasTopClamp ?? true);
      setCalcHasBottomClamp(specs.hasBottomClamp ?? true);
      setCalcClampStyle(specs.clampStyle || 'standard');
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
    }
  };

  // Physical engineering calculations for custom fan rod designer
  const diaInchesVal = parseDiameterToInches(calcClampSize);
  const diaMmVal = diaInchesVal * 25.4;
  const wallMmVal = calcGauge === '14 Gauge' ? 2.0 : calcGauge === '16 Gauge' ? 1.6 : calcGauge === '18 Gauge' ? 1.2 : 0.9;
  const pipeWeightPerInchKg = Math.PI * Math.max(1, diaMmVal - wallMmVal) * wallMmVal * 25.4 * 0.00000785;
  const estimatedPipeWeightKg = Math.round(calcDiameter * pipeWeightPerInchKg * 100) / 100;

  const clampUnitWeight =
    (calcClampGauge === '14 Gauge' ? 0.045 : calcClampGauge === '16 Gauge' ? 0.035 : 0.025) *
    Math.max(0.65, diaInchesVal / 0.75);
  const clampCount = (calcHasTopClamp ? 1 : 0) + (calcHasBottomClamp ? 1 : 0);
  const estimatedFittingsWeightKg = Math.round((clampCount * clampUnitWeight + (calcHasMono ? 0.02 : 0)) * 100) / 100;
  const totalEstimatedWeightKg = Math.round((estimatedPipeWeightKg + estimatedFittingsWeightKg) * 100) / 100;

  const threadCost = calcThreadType === 'both_ends' ? 65 : calcThreadType !== 'without_thread' ? 35 : 0;
  const clampBaseCost = clampCount * Math.round(18 + diaInchesVal * 16);
  const estimatedWholesalePrice = Math.round(estimatedPipeWeightKg * 290 + clampBaseCost + threadCost + 25);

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
    weight: `${totalEstimatedWeightKg} kg`,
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
          weight: `${totalEstimatedWeightKg} kg`,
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
      const spec = customBlueprints[prod.id] || prod.blueprintSpecs;
      const sizeVal = spec?.lengthInches || extractLengthNumber(selectedSizes[prod.id] || prod.size);
      const weightVal = parseFloat((prod.weight || '0.85').replace(/[^\d.]/g, '')) || 0.85;
      await exportBlueprintJPG({
        diameter: sizeVal,
        spokes: sizeVal >= 24 ? 16 : sizeVal >= 18 ? 12 : 8,
        gauge: spec?.gauge || prod.gauge || '16 Gauge',
        color: selectedColors[prod.id] || spec?.finishColor || prod.color || 'Matt Black',
        hasMono: spec?.hasSafetySlit ?? true,
        weightKg: weightVal,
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

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter(p => {
      if (selectedCat !== 'All' && p.cat !== selectedCat) return false;

      if (sizeFilter !== 'all') {
        const pDim = normalizeSizeDimension(p.size);
        if (pDim !== sizeFilter) return false;
      }

      const rawColor = isRawFinish(p.color);
      if (finishFilter === 'raw' && !rawColor) return false;
      if (finishFilter === 'painted' && rawColor) return false;

      if (q) {
        const bomText = (p.recipe || []).map(r => r.material).join(' ').toLowerCase();
        const hay = `${p.name} ${p.cat || ''} ${p.size || ''} ${p.color || ''} ${p.gauge || ''} ${p.weight || ''} ${bomText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'price_asc':
          return (a.price || 0) - (b.price || 0);
        case 'price_desc':
          return (b.price || 0) - (a.price || 0);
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
  }, [products, selectedCat, sizeFilter, finishFilter, searchQuery, sortBy]);

  const handleAddWithFeedback = (product: Product) => {
    const chosenColor = selectedColors[product.id] || product.color;
    const chosenSize = selectedSizes[product.id] || product.size;
    const chosenQty = selectedQtys[product.id] || 1;
    onAddToCart(product, chosenColor, chosenSize, chosenQty);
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
    const spec = (targetProduct ? customBlueprints[targetProduct.id] || targetProduct.blueprintSpecs : currentBlueprintSpecs) || undefined;
    const clampDesc = !spec
      ? 'Dual Clamps (Top + Bottom)'
      : spec.hasTopClamp && spec.hasBottomClamp
      ? `Dual Clamps (${spec.clampSize || '3/4"'} · ${spec.clampGauge || '16G'})`
      : !spec.hasTopClamp && !spec.hasBottomClamp
      ? 'Bare Pipe (Without Clamps)'
      : spec.hasTopClamp
      ? 'Top Ceiling Shackle Clamp Only'
      : 'Bottom Motor Coupler Only';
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
        : `<tr><td style="padding:6px 8px;">M.S. Steel Pipe (${spec?.gauge || p.gauge || '16 Gauge'})</td><td style="padding:6px 8px;text-align:right;font-weight:bold;">${p.weight || '0.85 kg'}</td></tr>`;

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
            <p style="margin: 0 0 6px 0;"><strong>Unit Weight:</strong> ${p.weight || '0.85 kg'}</p>
            <p style="margin: 0;"><strong>Wholesale Rate:</strong> Rs ${fmt(p.price)}</p>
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
        return `
          <tr>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${idx + 1}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;font-weight:bold;">${p.name}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${p.cat || '—'}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${spec ? `${spec.lengthInches}"` : p.size || '—'}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${spec?.gauge || p.gauge || '16G'}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${p.weight || '—'}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;">${isRawFinish(p.color) ? 'Raw / Unpainted' : p.color}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:bold;">Rs ${fmt(p.price)}</td>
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
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">Weight</th>
              <th style="padding:8px;text-align:left;border-bottom:1px solid #cbd5e1;">Finish</th>
              <th style="padding:8px;text-align:right;border-bottom:1px solid #cbd5e1;">Rate</th>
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
    return { customSpecCount, avgRate, minRate, maxRate };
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
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">Wholesale Rate Band</div>
          <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-bold text-[var(--green)]">Rs {fmt(galleryMetrics.avgRate)}</span>
            <span className="text-[11px] text-[var(--text-dim)]">
              {fmt(galleryMetrics.minRate)} – {fmt(galleryMetrics.maxRate)}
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

            {/* Search + Finish + Sort Row */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <div className="relative sm:col-span-6">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search fan rods by name, size (18 inch), finish, gauge, material..."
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
                  <option value="price_asc">Sort: Price (Low → High)</option>
                  <option value="price_desc">Sort: Price (High → Low)</option>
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
                        <td className="py-2 pr-3 text-[var(--text-dim)]">Pipe Gauge & Weight</td>
                        {comparedProducts.map(cp => {
                          const spec = customBlueprints[cp.id] || cp.blueprintSpecs;
                          return (
                            <td key={cp.id} className="py-2 px-3">
                              {spec?.gauge || cp.gauge || '16 Gauge'} · {cp.weight || '0.85 kg'}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-[var(--text-dim)]">Finish & Clamps</td>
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
                        <td className="py-2 pr-3 text-[var(--text-dim)]">Wholesale Rate</td>
                        {comparedProducts.map(cp => (
                          <td key={cp.id} className="py-2 px-3 font-bold text-[var(--green)]">
                            Rs {fmt(cp.price)} / pc
                          </td>
                        ))}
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
              const customSpec = customBlueprints[product.id] || product.blueprintSpecs;
              const chosenSize = selectedSizes[product.id] || product.size || '18 inch';
              const sizeVal = customSpec?.lengthInches || extractLengthNumber(chosenSize);
              const activeColor = selectedColors[product.id] || customSpec?.finishColor || product.color || 'Matt Black';
              const activeQty = selectedQtys[product.id] || 1;
              const isAdded = cartFeedback === product.id;
              const isCompared = compareIds.includes(product.id);

              return (
                <div
                  key={product.id}
                  className={`bg-[var(--panel)] border rounded-2xl p-4 flex flex-col justify-between group transition-all duration-150 ${
                    isCompared ? 'border-[var(--yellow)]' : 'border-[var(--steel-line)] hover:border-[var(--yellow)]/60'
                  }`}
                >
                  <div>
                    <FanRodWireframe
                      sizeInches={sizeVal}
                      colorName={activeColor}
                      wireGauge={customSpec?.gauge || product.gauge || '16 Gauge'}
                      specs={customSpec ? { ...customSpec, lengthInches: sizeVal, finishColor: activeColor } : undefined}
                    />

                    {/* Metadata */}
                    <div className="mt-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--yellow)] truncate">
                            {product.cat}
                            {customSpec ? ' · Custom CAD' : ''}
                            {product.gauge ? ` · ${product.gauge}` : ''}
                          </div>
                          <h3 className="font-serif font-bold text-sm sm:text-base text-[var(--text)] group-hover:text-[var(--yellow)] transition-colors line-clamp-1">
                            {product.name}
                          </h3>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <span className="font-bold text-sm sm:text-base text-[var(--green)]">
                            Rs {fmt(product.price)}
                          </span>
                          <span className="block text-[10px] text-[var(--text-dim)]">per piece</span>
                        </div>
                      </div>

                      {/* Engineering Specs Grid */}
                      <div className="grid grid-cols-3 gap-2 py-2 border-y border-[var(--steel-line)] text-center text-[11px] tabular-nums">
                        <div>
                          <span className="text-[10px] text-[var(--text-dim)] block">Length</span>
                          <span className="font-bold text-[var(--text)]">{sizeVal}&quot;</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[var(--text-dim)] block">Clamps</span>
                          <span className="font-bold text-[var(--text)]">
                            {!customSpec || (customSpec.hasTopClamp && customSpec.hasBottomClamp)
                              ? 'Dual'
                              : !customSpec.hasTopClamp && !customSpec.hasBottomClamp
                              ? 'Bare Pipe'
                              : customSpec.hasTopClamp
                              ? 'Top Only'
                              : 'Bottom Only'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[var(--text-dim)] block">Weight</span>
                          <span className="font-bold text-[var(--text)]">{product.weight || '0.85 kg'}</span>
                        </div>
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
                          <label className="block text-[9px] uppercase text-[var(--text-dim)] mb-0.5">Size</label>
                          <select
                            value={chosenSize}
                            onChange={e => setSelectedSizes(prev => ({ ...prev, [product.id]: e.target.value }))}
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
                          </select>
                        </div>

                        <div>
                          <label className="block text-[9px] uppercase text-[var(--text-dim)] mb-0.5">Order Qty</label>
                          <select
                            value={activeQty}
                            onChange={e => setSelectedQtys(prev => ({ ...prev, [product.id]: parseInt(e.target.value, 10) || 1 }))}
                            className="w-full px-1.5 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] text-[var(--text)] font-bold tabular-nums focus:border-[var(--yellow)] focus:outline-none"
                          >
                            {[1, 5, 10, 25, 50, 100].map(q => (
                              <option key={q} value={q}>
                                {q} pcs
                              </option>
                            ))}
                          </select>
                        </div>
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
                        onClick={() => setSelectedProduct(product)}
                        className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer"
                        title="View full specification & BOM modal"
                      >
                        <Eye size={13} />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAddWithFeedback(product)}
                      className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition active:scale-[0.98] cursor-pointer ${
                        isAdded ? 'bg-[var(--green)] text-white' : 'bg-[var(--yellow)] text-black hover:opacity-90'
                      }`}
                    >
                      {isAdded ? <Check size={14} /> : <ShoppingCart size={14} />}
                      <span>
                        {isAdded
                          ? `Added ${activeQty} pcs to POS`
                          : `Add ${activeQty > 1 ? `${activeQty} pcs ` : ''}to Order (${fmt(product.price * activeQty)})`}
                      </span>
                    </button>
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
                Reset active category, size, finish, or search criteria to inspect all showcase models.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCat('All');
                  setSizeFilter('all');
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
                    {calcDiameter}&quot; ({Math.round(calcDiameter * 25.4)} mm) · Ø{calcClampSize} · {calcGauge}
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

                  {/* Gauge & End Cut */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                      <label className="font-bold uppercase text-[var(--text)] block">Pipe Steel Gauge</label>
                      <select
                        value={calcGauge}
                        onChange={e => setCalcGauge(e.target.value)}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                      >
                        <option value="14 Gauge">14 Gauge (2.0 mm Heavy)</option>
                        <option value="16 Gauge">16 Gauge (1.6 mm Commercial)</option>
                        <option value="18 Gauge">18 Gauge (1.2 mm Light)</option>
                        <option value="20 Gauge">20 Gauge (0.9 mm Extra Light)</option>
                      </select>
                      <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                        Est. Pipe ID: {Math.max(2, Math.round((parseFloat(formatDiameterMm(calcClampSize)) - 2 * wallMmVal) * 10) / 10)} mm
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                      <label className="font-bold uppercase text-[var(--text)] block">Clamp Style</label>
                      <select
                        value={calcClampStyle}
                        onChange={e => setCalcClampStyle(e.target.value as any)}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                      >
                        <option value="standard">Standard Stamped Steel</option>
                        <option value="heavy_duty">Forged Heavy-Duty Cast</option>
                        <option value="ring_collar">Split Ring Locking Collar</option>
                        <option value="welded_flange">Welded Base Flange</option>
                        <option value="telescopic_sleeve">Telescopic Sleeve (Pedestal)</option>
                      </select>
                    </div>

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
                  { id: 'exploded', label: 'Exploded' }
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

                <RodBlueprintSvgOverlay
                  specs={currentBlueprintSpecs}
                  interactive={true}
                  viewMode={designerCadViewMode}
                  svgRef={designerSvgRef}
                  className="w-full h-72 sm:h-80"
                />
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
                      {(estimatedPipeWeightKg * designerBatchQty).toFixed(1)} kg
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] block">Fittings</span>
                    <span className="font-bold text-[var(--text)]">
                      {(estimatedFittingsWeightKg * designerBatchQty).toFixed(1)} kg
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] block">Unit Weight</span>
                    <span className="font-bold text-[var(--yellow)]">{totalEstimatedWeightKg} kg</span>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <span className="text-[10px] text-[var(--text-dim)] block">Run Value</span>
                    <span className="font-bold text-[var(--green)]">
                      Rs {fmt(estimatedWholesalePrice * designerBatchQty)}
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

      {/* Blueprint Detail Inspection Modal */}
      {selectedProduct && (
        <div
          onClick={() => setSelectedProduct(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-2xl max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] my-auto"
          >
            <div className="p-4 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 flex items-center justify-center text-[var(--yellow)]">
                  <FileText size={16} />
                </div>
                <div>
                  <h3 className="font-serif font-bold text-base text-[var(--text)]">{selectedProduct.name}</h3>
                  <span className="text-[10px] font-mono text-[var(--yellow)] uppercase">
                    {selectedProduct.cat} · Technical Specification
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 flex-1 min-h-0 overflow-y-auto overscroll-y-contain space-y-5">
              {(() => {
                const detailSpec = customBlueprints[selectedProduct.id] || selectedProduct.blueprintSpecs;
                return (
                  <FanRodWireframe
                    sizeInches={detailSpec?.lengthInches || extractLengthNumber(selectedSizes[selectedProduct.id] || selectedProduct.size)}
                    colorName={selectedColors[selectedProduct.id] || detailSpec?.finishColor || selectedProduct.color || 'Matt Black'}
                    wireGauge={detailSpec?.gauge || selectedProduct.gauge || '16 Gauge'}
                    specs={detailSpec}
                    isInspecting={true}
                  />
                );
              })()}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                <div className="bg-[var(--panel-raised)] p-2.5 rounded-lg border border-[var(--steel-line)]">
                  <span className="text-[10px] text-[var(--text-dim)] uppercase block">Length</span>
                  <span className="font-bold text-[var(--text)]">{selectedSizes[selectedProduct.id] || selectedProduct.size || '18 inch'}</span>
                </div>
                <div className="bg-[var(--panel-raised)] p-2.5 rounded-lg border border-[var(--steel-line)]">
                  <span className="text-[10px] text-[var(--text-dim)] uppercase block">Weight / Gauge</span>
                  <span className="font-bold text-[var(--text)]">
                    {selectedProduct.weight || '0.85 kg'} · {selectedProduct.gauge || '16G'}
                  </span>
                </div>
                <div className="bg-[var(--panel-raised)] p-2.5 rounded-lg border border-[var(--steel-line)]">
                  <span className="text-[10px] text-[var(--text-dim)] uppercase block">Surface Finish</span>
                  <span className="font-bold text-[var(--text)]">
                    {selectedColors[selectedProduct.id] || selectedProduct.color || 'Raw'}
                  </span>
                </div>
                <div className="bg-[var(--panel-raised)] p-2.5 rounded-lg border border-[var(--steel-line)]">
                  <span className="text-[10px] text-[var(--text-dim)] uppercase block">Wholesale Rate</span>
                  <span className="font-bold text-[var(--green)]">Rs {fmt(selectedProduct.price)}</span>
                </div>
              </div>

              <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-4">
                <h4 className="font-serif font-bold text-xs uppercase text-[var(--yellow)] mb-2.5 flex items-center gap-1.5">
                  <Layers size={14} />
                  <span>Bill of Materials (Per Unit)</span>
                </h4>

                {selectedProduct.recipe && selectedProduct.recipe.length > 0 ? (
                  <div className="divide-y divide-[var(--steel-line)]/50 text-xs tabular-nums">
                    {selectedProduct.recipe.map((r: RecipeItem, idx: number) => (
                      <div key={idx} className="flex items-center justify-between py-1.5">
                        <span className="text-[var(--text)]">{r.material}</span>
                        <span className="font-bold text-[var(--yellow)]">
                          {r.weightPerUnit ? `${r.weightPerUnit} kg` : `${r.itemsPerUnit} pcs`}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-dim)]">
                    Standard fabrication specification: Prime M.S. Steel Pipe ({selectedProduct.gauge || '16 Gauge'}), pre-drilled cotter holes & clamp fitting.
                  </p>
                )}
              </div>
            </div>

            <div className="p-4 bg-[var(--panel-raised)] border-t border-[var(--steel-line)] flex items-center justify-between gap-2 flex-wrap shrink-0">
              <div className="flex flex-wrap items-center gap-2">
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
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer"
                >
                  <ShoppingCart size={14} />
                  <span>Add to POS Order</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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

      {/* Interactive Rod Design Blueprint Studio Modal */}
      {blueprintStudioProduct && (
        <DesignBlueprintStudio
          product={blueprintStudioProduct}
          language={language}
          companyName={companyName}
          isOpen={Boolean(blueprintStudioProduct)}
          onClose={() => setBlueprintStudioProduct(null)}
          onSaveBlueprint={handleSaveBlueprint}
          onAddToCart={onAddToCart}
        />
      )}
    </div>
  );
};

export default GalleryView;
