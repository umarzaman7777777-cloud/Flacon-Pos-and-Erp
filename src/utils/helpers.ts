import jsPDF from 'jspdf';
import { FALCON_LOGO_WHITE_BG_PNG, drawJsPdfFalconLogo } from './logoData';
import { recordExport, exportTableJPG } from './exportManager';
import { ExportDocumentConfig, Product, RodBlueprintSpecs } from '../types';
import {
  getSavedExportConfig,
  hexToRgb,
  DEFAULT_SIGNATURE_PLACEMENT,
  DEFAULT_STAMP_PLACEMENT
} from './exportSettingsHelper';
import { triggerUniversalDownload } from './universalDownloader';
import { drawQrOnJsPdf, getAppBaseOrigin } from './qrCodeHelper';
import {
  getSavedSignatureAssets,
  getPdfReadySignatureAsset,
  drawJsPdfImageContained
} from './signatureStore';

export { exportTableJPG };

export function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n)) return 'Rs 0';
  return 'Rs ' + Math.round(n).toLocaleString('en-PK');
}

export function fmtUnitCost(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n) || !isFinite(n)) return 'Rs 0.00';
  return (
    'Rs ' +
    n.toLocaleString('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })
  );
}

export function escHtml(s: string | number | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isoToDMY(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso).trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
}

export function dmyToISO(dmy: string | null | undefined): string {
  if (!dmy) return '';
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(dmy).trim());
  if (!m) return '';
  const pad = (n: string | number) => String(n).padStart(2, '0');
  return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
}

export function formatTime12(t: string | null | undefined): string {
  if (!t) return '';
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t).trim());
  if (!m) return String(t);
  let h = parseInt(m[1], 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h %= 12;
  if (h === 0) h = 12;
  return `${h}:${m[2]} ${ampm}`;
}

export function parseDMY(str: string | null | undefined): Date | null {
  if (!str) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(str).trim());
  if (m) {
    return new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10));
  }
  const iso = new Date(str + 'T00:00:00');
  return isNaN(iso.getTime()) ? null : iso;
}

const EN_ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function enTwoDigits(n: number): string {
  return n < 20 ? EN_ONES[n] : EN_TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + EN_ONES[n % 10] : '');
}

function enThreeDigits(n: number): string {
  return n < 100 ? enTwoDigits(n) : EN_ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + enTwoDigits(n % 100) : '');
}

export function amountInWordsEnglish(amount: number): string {
  let num = Math.round(Math.abs(amount || 0));
  if (num === 0) return 'Rupees Zero Only';
  const crore = Math.floor(num / 1e7);
  num %= 1e7;
  const lakh = Math.floor(num / 1e5);
  num %= 1e5;
  const thousand = Math.floor(num / 1e3);
  const rest = num % 1e3;
  const parts: string[] = [];
  if (crore) parts.push(enThreeDigits(crore) + ' Crore');
  if (lakh) parts.push(enThreeDigits(lakh) + ' Lakh');
  if (thousand) parts.push(enThreeDigits(thousand) + ' Thousand');
  if (rest) parts.push(enThreeDigits(rest));
  return 'Rupees ' + parts.join(' ') + ' Only';
}

/**
 * Standard Fan & Tube Outer Diameter Options (from 1/8" upwards)
 */
export const STANDARD_DIAMETER_OPTIONS: string[] = [
  '1/8"',
  '1/4"',
  '3/8"',
  '1/2"',
  '5/8"',
  '3/4"',
  '7/8"',
  '1"',
  '1-1/8"',
  '1-1/4"',
  '1-3/8"',
  '1-1/2"',
  '1-3/4"',
  '2"',
  '2-1/4"',
  '2-1/2"',
  '3"'
];

/**
 * Converts imperial fractional or decimal diameter strings into numeric inches.
 * e.g., '1/8"' -> 0.125, '1-1/4"' -> 1.25, '3/4"' -> 0.75, '2"' -> 2.0
 */
export function parseDiameterToInches(diaStr: string | null | undefined): number {
  if (!diaStr) return 0.75;
  const clean = diaStr.replace(/"/g, '').trim();
  if (clean.includes('-')) {
    const [whole, frac] = clean.split('-');
    if (frac && frac.includes('/')) {
      const [num, den] = frac.split('/').map(Number);
      return Number(whole) + (den ? num / den : 0);
    }
    return parseFloat(whole) || 0.75;
  }
  if (clean.includes('/')) {
    const [num, den] = clean.split('/').map(Number);
    return den ? num / den : 0.75;
  }
  return parseFloat(clean) || 0.75;
}

/**
 * Formats imperial diameter string into exact millimeters.
 * e.g. '1/8"' -> '3.18', '3/4"' -> '19.05', '1"' -> '25.40'
 */
export function formatDiameterMm(diaStr: string | null | undefined): string {
  const inches = parseDiameterToInches(diaStr);
  return (inches * 25.4).toFixed(2);
}

/**
 * Parses a product weight string ('0.85 kg', '450 g', '1.2kg') into numeric kilograms.
 */
export function parseWeightSpecKg(rawWeight?: string | null): number | null {
  const trimmed = (rawWeight || '').trim().toLowerCase();
  if (!trimmed) return null;
  const match = trimmed.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  return trimmed.includes('g') && !trimmed.includes('kg') ? num / 1000 : num;
}

export function formatWeightKg(weightKg: number, decimals = 2): string {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return '0.00 kg';
  return `${weightKg.toFixed(decimals)} kg`;
}

export function getGaugeWallMm(gauge?: string | null): number {
  const g = (gauge || '').toLowerCase();
  if (g.includes('12')) return 2.6;
  if (g.includes('14')) return 2.0;
  if (g.includes('16')) return 1.6;
  if (g.includes('18')) return 1.2;
  if (g.includes('20')) return 0.9;
  if (g.includes('22')) return 0.7;
  return 1.6;
}

/**
 * Computes physical M.S. steel pipe + clamps/fittings weight in kg from CAD dimensions & gauge.
 */
export function computeRodSpecsWeightKg(specs: {
  lengthInches?: number;
  diameterInches?: string;
  clampSize?: string;
  gauge?: string;
  clampGauge?: string;
  hasTopClamp?: boolean;
  hasBottomClamp?: boolean;
  hasSafetySlit?: boolean;
  rodType?: string;
}): { pipeWeightKg: number; fittingsWeightKg: number; totalWeightKg: number } {
  const lengthIn = Math.max(1, Number(specs.lengthInches) || 18);
  const odStr = specs.diameterInches || specs.clampSize || (specs.rodType === 'pedestal' ? '1"' : '3/4"');
  const diaInches = parseDiameterToInches(odStr);
  const diaMm = diaInches * 25.4;
  const wallMm = getGaugeWallMm(specs.gauge);
  // M.S. Steel density = 7.85 g/cm^3 -> 0.00000785 kg/mm^3
  const pipeWeightPerInchKg = Math.PI * Math.max(1, diaMm - wallMm) * wallMm * 25.4 * 0.00000785;
  const pipeWeightKg = Math.round(lengthIn * pipeWeightPerInchKg * 100) / 100;

  const clampGaugeLower = (specs.clampGauge || specs.gauge || '16').toLowerCase();
  const baseClampWt = clampGaugeLower.includes('12')
    ? 0.055
    : clampGaugeLower.includes('14')
    ? 0.045
    : clampGaugeLower.includes('18')
    ? 0.025
    : 0.035;
  const clampUnitWeight = baseClampWt * Math.max(0.65, diaInches / 0.75);
  const clampCount = (specs.hasTopClamp !== false ? 1 : 0) + (specs.hasBottomClamp !== false ? 1 : 0);
  const fittingsWeightKg =
    Math.round((clampCount * clampUnitWeight + (specs.hasSafetySlit !== false ? 0.02 : 0)) * 100) / 100;

  return {
    pipeWeightKg,
    fittingsWeightKg,
    totalWeightKg: Math.round((pipeWeightKg + fittingsWeightKg) * 100) / 100
  };
}

/**
 * Resolves the effective unit weight (kg) for a product card / blueprint viewer.
 * Respects explicit product.weight, recipe weights, custom CAD specs, and dynamic size overrides.
 */
export function resolveProductWeightKg(
  product: Pick<Product, 'size' | 'weight' | 'gauge' | 'cat' | 'recipe' | 'blueprintSpecs'>,
  overrideSpecs?: Partial<RodBlueprintSpecs> | null,
  overrideSizeInches?: number
): number {
  const baseSizeMatch = (product.size || '').match(/(\d+(?:\.\d+)?)/);
  const baseLength = baseSizeMatch ? parseFloat(baseSizeMatch[1]) : 18;
  const spec = overrideSpecs || product.blueprintSpecs;
  const targetLength = overrideSizeInches ?? spec?.lengthInches ?? baseLength;

  if (spec?.weightKgOverride !== undefined && Number(spec.weightKgOverride) > 0) {
    const manualKg = Number(spec.weightKgOverride);
    const specBaseLen = spec.lengthInches || baseLength;
    if (overrideSizeInches !== undefined && specBaseLen > 0 && Math.abs(overrideSizeInches - specBaseLen) > 0.01) {
      return Math.max(0.05, Math.round((manualKg * (overrideSizeInches / specBaseLen)) * 100) / 100);
    }
    return Math.round(manualKg * 100) / 100;
  }

  if (spec && (overrideSpecs || overrideSizeInches !== undefined)) {
    const computed = computeRodSpecsWeightKg({
      rodType: spec.rodType,
      lengthInches: targetLength,
      diameterInches: spec.diameterInches || spec.clampSize,
      clampSize: spec.clampSize,
      gauge: spec.gauge || product.gauge,
      clampGauge: spec.clampGauge,
      hasTopClamp: spec.hasTopClamp,
      hasBottomClamp: spec.hasBottomClamp,
      hasSafetySlit: spec.hasSafetySlit
    }).totalWeightKg;
    if (computed > 0) return computed;
  }

  const parsedWeight = parseWeightSpecKg(product.weight);
  if (parsedWeight && parsedWeight > 0) {
    if (overrideSizeInches !== undefined && baseLength > 0 && Math.abs(overrideSizeInches - baseLength) > 0.01) {
      return Math.max(0.05, Math.round((parsedWeight * (overrideSizeInches / baseLength)) * 100) / 100);
    }
    return Math.round(parsedWeight * 100) / 100;
  }

  const recipeKg = (product.recipe || []).reduce((sum, r) => sum + (Number(r.weightPerUnit) || 0), 0);
  if (recipeKg > 0) {
    if (overrideSizeInches !== undefined && baseLength > 0 && Math.abs(overrideSizeInches - baseLength) > 0.01) {
      return Math.max(0.05, Math.round((recipeKg * (overrideSizeInches / baseLength)) * 100) / 100);
    }
    return Math.round(recipeKg * 100) / 100;
  }

  const isPedestal = (product.cat || '').toLowerCase().includes('pedestal');
  return computeRodSpecsWeightKg({
    rodType: isPedestal ? 'pedestal' : 'ceiling',
    lengthInches: targetLength,
    diameterInches: isPedestal ? '1"' : '3/4"',
    gauge: product.gauge || '16 Gauge',
    hasTopClamp: true,
    hasBottomClamp: true,
    hasSafetySlit: !isPedestal
  }).totalWeightKg;
}

export type CanonicalClampType = 'welded_local' | 'non_welded' | 'special_type';

export function normalizeClampType(clampStyle?: string | null): CanonicalClampType {
  switch ((clampStyle || '').toLowerCase()) {
    case 'non_welded':
    case 'ring_collar':
      return 'non_welded';
    case 'special_type':
    case 'heavy_duty':
    case 'telescopic_sleeve':
      return 'special_type';
    case 'welded_local':
    case 'welded_flange':
    case 'standard':
    default:
      return 'welded_local';
  }
}

export function formatClampTypeLabel(clampStyle?: string | null): string {
  const normalized = normalizeClampType(clampStyle);
  if (normalized === 'non_welded') return 'Non Welded';
  if (normalized === 'special_type') return 'Special Type';
  return 'Welded Local';
}

const UR_UPTO_99 = [
  '', 'ایک', 'دو', 'تین', 'چار', 'پانچ', 'چھ', 'سات', 'آٹھ', 'نو', 'دس',
  'گیارہ', 'بارہ', 'تیرہ', 'چودہ', 'پندرہ', 'سولہ', 'سترہ', 'اٹھارہ', 'انیس', 'بیس',
  'اکیس', 'بائیس', 'تئیس', 'چوبیس', 'پچیس', 'چھبیس', 'ستائیس', 'اٹھاہیس', 'انتیس', 'تیس',
  'اکتیس', 'بتیس', 'تینتیس', 'چونتیس', 'پینتیس', 'چھتیس', 'سینتیس', 'اڑتیس', 'انتالیس', 'چالیس',
  'اکتالیس', 'بیالیس', 'تینتالیس', 'چوالیس', 'پینتالیس', 'چھیالیس', 'سینتالیس', 'اڑتالیس', 'انچاس', 'پچاس',
  'اکاون', 'باون', 'تریپن', 'چون', 'پچپن', 'چھپن', 'ستاون', 'اٹھاون', 'انسٹھ', 'ساٹھ',
  'اکسٹھ', 'باسٹھ', 'تریسٹھ', 'چونسٹھ', 'پینسٹھ', 'چھیاسٹھ', 'سڑسٹھ', 'اڑسٹھ', 'انہتر', 'ستر',
  'اکہتر', 'بہتر', 'تہتر', 'چوہتر', 'پچہتر', 'چھہتر', 'ستتر', 'اٹھہتر', 'اناسی', 'اسی',
  'اکیاسی', 'بیاسی', 'تراسی', 'چوراسی', 'پچاسی', 'چھیاسی', 'ستاسی', 'اٹھاسی', 'نواسی', 'نوے',
  'اکانوے', 'بانوے', 'ترانوے', 'چورانوے', 'پچانوے', 'چھیانوے', 'ستانوے', 'اٹھانوے', 'ننانوے'
];

function urThreeDigits(n: number): string {
  if (n < 100) return UR_UPTO_99[n];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  return UR_UPTO_99[h] + ' سو' + (rem ? ' ' + UR_UPTO_99[rem] : '');
}

export function amountInWordsUrdu(amount: number): string {
  let num = Math.round(Math.abs(amount || 0));
  if (num === 0) return 'روپے صفر فقط';
  const crore = Math.floor(num / 1e7);
  num %= 1e7;
  const lakh = Math.floor(num / 1e5);
  num %= 1e5;
  const thousand = Math.floor(num / 1e3);
  const rest = num % 1e3;
  const parts: string[] = [];
  if (crore) parts.push(urThreeDigits(crore) + ' کروڑ');
  if (lakh) parts.push(urThreeDigits(lakh) + ' لاکھ');
  if (thousand) parts.push(urThreeDigits(thousand) + ' ہزار');
  if (rest) parts.push(urThreeDigits(rest));
  return 'روپے ' + parts.join(' ') + ' فقط';
}

export function csvEscape(val: any): string {
  const s = val === null || val === undefined ? '' : String(val);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][], footer?: string) {
  const lines = [headers.map(csvEscape).join(',')];
  rows.forEach(r => lines.push(r.map(csvEscape).join(',')));
  if (footer) lines.push(footer);
  const csvContent = '\ufeff' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const cleanName = filename.endsWith('.csv') ? filename : filename + '.csv';
  let dataUrl: string;
  try {
    dataUrl = `data:text/csv;charset=utf-8;base64,${btoa(unescape(encodeURIComponent(csvContent)))}`;
  } catch (_) {
    dataUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(csvContent)}`;
  }

  triggerUniversalDownload({
    fileName: cleanName,
    content: blob,
    dataUrl,
    mimeType: 'text/csv',
    format: 'csv',
    rawContent: csvContent,
    title: cleanName,
    tableData: {
      title: filename.replace(/_/g, ' '),
      headers,
      rows,
      footer
    }
  });

  recordExport({
    title: `${cleanName.replace(/\.csv$/, '').replace(/_/g, ' ')}`,
    category: 'report',
    format: 'csv',
    fileName: cleanName,
    fileSize: `${Math.round(csvContent.length / 1024) || 1} KB`,
    dataUrl,
    description: `Exported spreadsheet CSV containing ${rows.length} rows and ${headers.length} columns.`,
    recordCount: rows.length
  });
}

export function exportTablePDF(
  title: string,
  headers: string[],
  rows: (string | number)[][],
  filename: string,
  orientation: 'portrait' | 'landscape' = 'landscape',
  companyName: string = 'Falcon Rod Maker',
  subtitle: string = 'Fan Accessories · Gujrat',
  balanceFooterText?: string,
  customConfig?: Partial<ExportDocumentConfig>
) {
  const globalCfg = getSavedExportConfig();
  const cfg: ExportDocumentConfig = {
    ...globalCfg,
    ...customConfig,
    companyName: customConfig?.companyName || companyName || globalCfg.companyName || 'Falcon Rod Maker',
    subtitle: customConfig?.subtitle || subtitle || globalCfg.subtitle || 'Fan Accessories · Gujrat',
    customNote: customConfig?.customNote !== undefined ? customConfig.customNote : balanceFooterText
  };

  const effectiveOrientation = cfg.orientation || orientation || 'landscape';
  let effectiveFormat: string | [number, number] = 'a4';
  if (cfg.paperSize === 'letter') effectiveFormat = 'letter';
  else if (cfg.paperSize === 'legal') effectiveFormat = 'legal';
  else if (cfg.paperSize === 'a5') effectiveFormat = 'a5';
  else if (cfg.paperSize === 'b5') effectiveFormat = 'b5';
  else if (cfg.paperSize === '80mm') effectiveFormat = [80, 220];
  else if (cfg.paperSize === '58mm') effectiveFormat = [58, 180];

  const doc = new jsPDF({
    orientation: effectiveOrientation,
    unit: 'mm',
    format: effectiveFormat
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const isThermal = cfg.paperSize === '80mm' || cfg.paperSize === '58mm';
  const margin = isThermal ? 4 : 12;
  const contentWidth = pageWidth - margin * 2;

  const font = cfg.fontFamily === 'times' ? 'times' : cfg.fontFamily === 'courier' ? 'courier' : 'helvetica';

  const [hBgR, hBgG, hBgB] = hexToRgb(cfg.headerBgColor || '#1c1f22');
  const [hTxtR, hTxtG, hTxtB] = hexToRgb(cfg.headerTextColor || '#f5b700');
  const [hSubR, hSubG, hSubB] = hexToRgb(cfg.headerSubtitleColor || '#cbd5e1');
  const [tblBgR, tblBgG, tblBgB] = hexToRgb(cfg.tableHeaderBgColor || '#2d3748');
  const [tblTxtR, tblTxtG, tblTxtB] = hexToRgb(cfg.tableHeaderTextColor || '#f8fafc');
  const [accR, accG, accB] = hexToRgb(cfg.accentColor || '#f5b700');

  const renderHeader = (isFirstPage: boolean) => {
    let headerHeight = isThermal ? 24 : 30;
    let currentY = 0;

    // Optional Accent / Hazard Bar
    if (cfg.showAccentBar && isFirstPage) {
      doc.setFillColor(accR, accG, accB);
      doc.rect(0, 0, pageWidth, isThermal ? 2.5 : 3.5, 'F');
      currentY = isThermal ? 2.5 : 3.5;
    }

    // Header container
    doc.setFillColor(hBgR, hBgG, hBgB);
    doc.rect(0, currentY, pageWidth, headerHeight, 'F');

    // Logo image
    let textStartX = margin;
    if (cfg.showLogo && isFirstPage) {
      const logoW = isThermal ? 13 : 18;
      const logoH = isThermal ? 13 : 18;
      if (drawJsPdfFalconLogo(doc, margin, currentY + 5, logoW, logoH)) {
        textStartX = margin + logoW + 4;
      }
    }

    // Title / Company
    doc.setFont(font, 'bold');
    doc.setFontSize(isThermal ? 10 : 14);
    doc.setTextColor(hTxtR, hTxtG, hTxtB);
    doc.text(cfg.companyName || 'Falcon Rod Maker', textStartX, currentY + (isThermal ? 9 : 11));

    // Subtitle
    doc.setFont(font, 'normal');
    doc.setFontSize(isThermal ? 7 : 8.5);
    doc.setTextColor(hSubR, hSubG, hSubB);
    doc.text(cfg.subtitle || 'Fan Accessories · Gujrat', textStartX, currentY + (isThermal ? 14 : 17));

    // Document Title & Date
    const dateStr = cfg.showDate ? `Date: ${new Date().toLocaleDateString('en-GB')}` : '';
    const infoText = `Title: ${title}${dateStr ? '   |   ' + dateStr : ''}`;
    doc.setFontSize(isThermal ? 6.5 : 8);
    doc.text(infoText, textStartX, currentY + (isThermal ? 19 : 23));

    return currentY + headerHeight + (isThermal ? 4 : 8);
  };

  // Helper for column weight & min width in mm
  const getColSpecs = (h: string) => {
    const s = String(h).toLowerCase();
    if (s.includes('desc') || s.includes('item') || s.includes('material') || s.includes('note') || s.includes('product')) {
      return { weight: isThermal ? 2.0 : 2.8, min: isThermal ? 16 : 38 };
    }
    if (s.includes('balance') || s.includes('due') || s.includes('paid') || s.includes('debit') || s.includes('credit') || s.includes('amount') || s.includes('wages') || s.includes('total')) {
      return { weight: isThermal ? 1.1 : 1.35, min: isThermal ? 11 : 22 };
    }
    if (s.includes('bank') || s.includes('account') || s.includes('a/c')) {
      return { weight: 1.25, min: isThermal ? 12 : 23 };
    }
    if (s.includes('date')) {
      return { weight: 0.9, min: isThermal ? 9 : 17 };
    }
    if (s.includes('time')) {
      return { weight: 0.7, min: isThermal ? 8 : 13 };
    }
    if (s.includes('method') || s.includes('status') || s.includes('gate') || s.includes('ref') || s.includes('cheque') || s.includes('tax')) {
      return { weight: 0.95, min: isThermal ? 9 : 18 };
    }
    return { weight: 1.1, min: isThermal ? 10 : 20 };
  };

  const colSpecs = headers.map(h => getColSpecs(h));
  const totalWeight = colSpecs.reduce((sum, c) => sum + c.weight, 0);
  const rawWidths = colSpecs.map(c => (c.weight / Math.max(0.1, totalWeight)) * contentWidth);
  const clampedWidths = rawWidths.map((w, i) => Math.max(w, colSpecs[i].min));
  const sumClamped = clampedWidths.reduce((a, b) => a + b, 0);
  const colScale = contentWidth / Math.max(1, sumClamped);
  const colWidths = clampedWidths.map(w => w * colScale);

  const colX: number[] = [];
  let curColX = margin;
  for (let i = 0; i < colWidths.length; i++) {
    colX.push(curColX);
    curColX += colWidths[i];
  }

  const isColRightAligned = (headerStr: string) => {
    const s = String(headerStr).toLowerCase();
    return s.includes('debit') || s.includes('credit') || s.includes('balance') || s.includes('amount') || s.includes('wages') || s.includes('total') || s.includes('rate') || s.includes('tax');
  };

  const drawPdfCell = (text: string, colIdx: number, yPos: number) => {
    const w = colWidths[colIdx];
    const x = colX[colIdx];
    const pad = isThermal ? 1 : 2;
    const maxW = Math.max(4, w - pad * 2);
    let str = String(text ?? '').replace(/\n/g, ' ').trim();
    while (str.length > 1 && doc.getTextWidth(str) > maxW) {
      str = str.slice(0, -1);
    }
    if (str.length < String(text ?? '').trim().length && str.length > 2) {
      str = str.slice(0, -1) + '…';
    }

    const isRight = isColRightAligned(headers[colIdx] || '');
    if (isRight) {
      const textW = doc.getTextWidth(str);
      doc.text(str, x + w - pad - textW, yPos);
    } else {
      doc.text(str, x + pad, yPos);
    }
  };

  let y = renderHeader(true);
  const rowHeight = isThermal ? 5.5 : 6.8;

  // Table header renderer
  const renderTableHeader = () => {
    doc.setFillColor(tblBgR, tblBgG, tblBgB);
    doc.rect(margin, y - 5, contentWidth, isThermal ? 6.5 : 7.5, 'F');
    doc.setTextColor(tblTxtR, tblTxtG, tblTxtB);
    doc.setFont(font, 'bold');
    doc.setFontSize(isThermal ? 6.5 : 8);

    headers.forEach((h, i) => {
      drawPdfCell(String(h).toUpperCase(), i, y);
    });
    y += isThermal ? 5 : 6;
  };

  renderTableHeader();

  // Rows renderer with multi-page handling
  doc.setFont(font, 'normal');
  doc.setFontSize(isThermal ? 6.5 : 7.5);

  const savedAssets = getSavedSignatureAssets();
  const showFooterQr = cfg.showQrCode !== false;
  const includeOfficialSig = cfg.showOfficialSignature !== false && Boolean(savedAssets.signatureUrl);
  const includeOfficialStamp = cfg.showOfficialStamp !== false && Boolean(savedAssets.stampUrl);
  const showFooterSig = Boolean(cfg.showSignatureLine || includeOfficialSig || includeOfficialStamp);
  const reservedBottom = (showFooterSig || showFooterQr) ? (isThermal ? 28 : 34) : 15;

  rows.forEach((row, rowIndex) => {
    // Check page overflow
    if (y + rowHeight > pageHeight - reservedBottom) {
      doc.addPage(effectiveFormat, effectiveOrientation);
      y = renderHeader(false);
      renderTableHeader();
      doc.setFont(font, 'normal');
      doc.setFontSize(isThermal ? 6.5 : 7.5);
    }

    if (cfg.showStripedRows && rowIndex % 2 === 1) {
      doc.setFillColor(245, 245, 247);
      doc.rect(margin, y - 4, contentWidth, rowHeight, 'F');
    }

    if (cfg.showBorders) {
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y - 4, contentWidth, rowHeight);
    }

    doc.setTextColor(30, 41, 59);
    row.forEach((cell, i) => {
      drawPdfCell(String(cell ?? ''), i, y);
    });
    y += rowHeight;
  });

  // Balance / Custom Note Footer (multi-line wrapped so nothing clips right)
  const noteToRender = cfg.customNote || balanceFooterText;
  if (noteToRender) {
    doc.setFont(font, 'bold');
    doc.setFontSize(isThermal ? 7.2 : 8.8);
    const wrappedNoteLines: string[] = doc.splitTextToSize(noteToRender, contentWidth - 6);
    const noteLineMm = isThermal ? 3.8 : 4.6;
    const noteBoxHeight = Math.max(8, wrappedNoteLines.length * noteLineMm + 4);

    if (y + noteBoxHeight + 8 > pageHeight - 12) {
      doc.addPage(effectiveFormat, effectiveOrientation);
      y = 15;
    }
    y += isThermal ? 4 : 6;
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y - 4.5, contentWidth, noteBoxHeight, 'F');
    doc.setTextColor(hBgR, hBgG, hBgB);
    doc.text(wrappedNoteLines, margin + 3, y);
    y += noteBoxHeight;
  }

  // Optional Verification QR & Authorized Signature + Official Stamp
  if (showFooterSig || showFooterQr) {
    const footerStageH = isThermal ? 20 : 24;
    const neededFooterMm = footerStageH + 6;
    if (y + neededFooterMm > pageHeight - 10) {
      doc.addPage(effectiveFormat, effectiveOrientation);
      y = 15;
    }
    y += 4;

    if (showFooterQr) {
      const qrMm = isThermal ? 12 : 16;
      drawQrOnJsPdf(doc, getAppBaseOrigin(), margin, y + 1.5, qrMm, 2);
      if (!isThermal) {
        doc.setFont(font, 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(71, 85, 105);
        doc.text('VERIFIED LEDGER EXPORT', margin + qrMm + 2.5, y + 7.5);
        doc.setFont(font, 'normal');
        doc.setFontSize(6);
        doc.setTextColor(100, 116, 139);
        doc.text(title.slice(0, 36), margin + qrMm + 2.5, y + 12);
      }
    }

    if (showFooterSig) {
      const sigW = isThermal ? Math.min(30, contentWidth * 0.56) : Math.min(contentWidth * 0.44, contentWidth - (showFooterQr ? 68 : 10));
      const sigX = pageWidth - margin - sigW;
      const lineY = y + footerStageH * 0.72;
      const certLabel = (cfg.certificationLabel || 'Authorized Signature & Official Stamp').trim();

      if (cfg.showSignatureLine !== false) {
        doc.setDrawColor(148, 163, 184);
        doc.line(sigX, lineY, pageWidth - margin, lineY);
      }
      if (certLabel) {
        doc.setFont(font, 'normal');
        doc.setFontSize(isThermal ? 5.5 : 6.8);
        doc.setTextColor(100, 116, 139);
        doc.text(certLabel, sigX + sigW / 2, lineY + 3.8, { align: 'center' });
      }

      const sigP = cfg.signaturePlacement || DEFAULT_SIGNATURE_PLACEMENT;
      const stampP = cfg.stampPlacement || DEFAULT_STAMP_PLACEMENT;

      if (cfg.showOfficialSignature !== false) {
        const sigReady = getPdfReadySignatureAsset(savedAssets.signatureUrl);
        if (sigReady) {
          drawJsPdfImageContained(
            doc,
            sigReady.src,
            sigReady.fmt,
            margin + (sigP.xPct / 100) * contentWidth,
            y + (sigP.yPct / 100) * footerStageH,
            (sigP.wPct / 100) * contentWidth,
            (sigP.hPct / 100) * footerStageH
          );
        }
      }

      if (cfg.showOfficialStamp !== false) {
        const stampReady = getPdfReadySignatureAsset(savedAssets.stampUrl);
        if (stampReady) {
          drawJsPdfImageContained(
            doc,
            stampReady.src,
            stampReady.fmt,
            margin + (stampP.xPct / 100) * contentWidth,
            y + (stampP.yPct / 100) * footerStageH,
            (stampP.wPct / 100) * contentWidth,
            (stampP.hPct / 100) * footerStageH
          );
        }
      }
    }
  }

  const cleanPdfName = filename.endsWith('.pdf') ? filename : filename + '.pdf';
  const pdfBlob = doc.output('blob');
  const pdfDataUrl = doc.output('datauristring');

  triggerUniversalDownload({
    fileName: cleanPdfName,
    content: pdfBlob,
    dataUrl: pdfDataUrl,
    mimeType: 'application/pdf',
    format: 'pdf',
    title: `${title} Report`,
    tableData: {
      title,
      headers,
      rows,
      orientation: effectiveOrientation,
      companyName: cfg.companyName,
      subtitle: cfg.subtitle,
      customNote: noteToRender,
      paperSize: cfg.paperSize
    }
  });

  recordExport({
    title: `${title} Report (PDF)`,
    category: 'report',
    format: 'pdf',
    fileName: cleanPdfName,
    fileSize: `~${Math.max(60, Math.round(rows.length * 2.5))} KB`,
    dataUrl: pdfDataUrl,
    description: `Exported customized PDF document for ${title} (${rows.length} records, ${cfg.paperSize.toUpperCase()} ${effectiveOrientation}).`,
    recordCount: rows.length
  });

  return {
    blob: pdfBlob,
    dataUrl: pdfDataUrl,
    fileName: cleanPdfName
  };
}


export function downloadJSON(data: any, filename: string) {
  const jsonStr = JSON.stringify(data, null, 2);
  const cleanJsonName = filename.endsWith('.json') ? filename : `${filename}.json`;
  const blob = new Blob([jsonStr], { type: 'application/json' });
  let dataUrl: string;
  try {
    dataUrl = `data:application/json;charset=utf-8;base64,${btoa(unescape(encodeURIComponent(jsonStr)))}`;
  } catch (_) {
    dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
  }

  triggerUniversalDownload({
    fileName: cleanJsonName,
    content: blob,
    dataUrl,
    mimeType: 'application/json',
    format: 'json',
    rawContent: jsonStr,
    title: cleanJsonName
  });

  const kb = Math.max(1, Math.round(jsonStr.length / 1024));
  recordExport({
    title: `${cleanJsonName.replace(/\.json$/i, '').replace(/_/g, ' ')}`,
    category: 'backup',
    format: 'json',
    fileName: cleanJsonName,
    fileSize: kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`,
    dataUrl,
    description: `JSON data snapshot (${kb} KB).`
  });
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
