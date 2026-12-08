import { jsPDF } from 'jspdf';
import { Transaction, CustomerPayment, PrintPageSetup, ExportDocumentConfig } from '../types';
import { fmt, escHtml, amountInWordsEnglish, amountInWordsUrdu } from './helpers';
import { FALCON_LOGO_WHITE_BG_PNG, drawJsPdfFalconLogo } from './logoData';
import { recordExport } from './exportManager';
import { getSavedExportConfig, hexToRgb } from './exportSettingsHelper';
import { triggerUniversalDownload } from './universalDownloader';
import {
  calculatePrintPageStyles,
  getEffectivePageSetup,
  PAPER_SIZE_SPECS
} from './printSetupHelper';
import { triggerDirectPrint } from './printPortal';
import { getPrinterSettings } from './printerManager';
import { recordPrintLog } from './printLogManager';
import {
  buildOrderDetailsUrl,
  generateQrSvg,
  drawQrOnJsPdf,
  renderUrduTextPngForPdf
} from './qrCodeHelper';
import {
  getSavedSignatureAssets,
  getPdfReadySignatureAsset,
  drawJsPdfImageContained
} from './signatureStore';

export { buildOrderDetailsUrl };

export interface ParsedItemRow {
  name: string;
  qty: number;
  rate: number;
  total: number;
  size?: string;
  color?: string;
  batchId?: string;
  trackingNumber?: string;
}

export function parseTransactionItems(txn: Transaction): ParsedItemRow[] {
  const parts = txn.itemsSummary ? txn.itemsSummary.split(/\s*\+\s*|\n|;/).filter(Boolean) : [];
  const countParts = txn.itemCounts ? txn.itemCounts.split(/[,;]/).map(s => {
    const n = parseFloat(s.trim());
    return isNaN(n) ? undefined : n;
  }) : [];
  const rateParts = txn.itemRates ? txn.itemRates.split(/[,;]/).map(s => {
    const n = parseFloat(s.trim());
    return isNaN(n) ? undefined : n;
  }) : [];
  const sizeParts = txn.sizes ? txn.sizes.split(/[,;]/).map(s => s.trim()) : [];
  const colorParts = txn.colors ? txn.colors.split(/[,;]/).map(s => s.trim()) : [];
  const batchParts = txn.itemBatches ? txn.itemBatches.split(/[,;]/).map(s => s.trim()) : [];
  const trackingParts = txn.itemTrackingNumbers ? txn.itemTrackingNumbers.split(/[,;]/).map(s => s.trim()) : [];

  const sanitizeName = (rawName: string) => {
    return rawName
      .replace(/Exhaust Fan Guard/gi, 'Exhaust Fan Mounting Rod')
      .replace(/Universal Fan Guard/gi, 'Universal Fan Down Rod')
      .replace(/Painted Fan Guards/gi, 'Painted Fan Rods')
      .replace(/Fan Guards/gi, 'Fan Rods')
      .replace(/Fan Guard/gi, 'Fan Rod')
      .replace(/fan guards/gi, 'fan rods')
      .replace(/fan guard/gi, 'fan rod')
      .replace(/American-Kingri-Tikka-Tala/gi, 'Ceiling-Fan-Rod-24-Heavy')
      .replace(/American-Plain-Tikka-Tala/gi, 'Ceiling-Fan-Rod-18-Deluxe')
      .replace(/Tikka-Tala/gi, 'Tubular-Rod')
      .replace(/Tikka/gi, 'Rod')
      .replace(/Patri/gi, 'M.S. Pipe')
      .replace(/Steel Taar/gi, 'M.S. Steel Pipe');
  };

  if (parts.length === 0) {
    return [{
      name: 'Ceiling Fan Down Rods',
      qty: txn.itemCount || 1,
      rate: txn.total / (txn.itemCount || 1),
      total: txn.total,
      size: txn.sizes && txn.sizes !== '-' ? txn.sizes : undefined,
      color: txn.colors && txn.colors !== '-' ? txn.colors : undefined,
      batchId: batchParts[0] || txn.batchId,
      trackingNumber: trackingParts[0] || txn.trackingNumber
    }];
  }

  return parts.map((part, index) => {
    let name = sanitizeName(part.trim());
    let qty = 1;

    // Check pattern like "50x Product-Name" or "50 x Product"
    const match = name.match(/^(\d+)\s*x\s*(.+)$/i);
    if (match) {
      qty = parseInt(match[1], 10);
      name = sanitizeName(match[2].trim());
    } else if (countParts[index] !== undefined) {
      qty = countParts[index]!;
    } else if (parts.length === 1 && txn.itemCount) {
      qty = txn.itemCount;
    }

    let rate = rateParts[index];
    if (rate === undefined || isNaN(rate)) {
      if (parts.length === 1) {
        rate = Math.round(txn.total / Math.max(1, qty));
      } else {
        rate = Math.round(txn.total / Math.max(1, txn.itemCount || (qty * parts.length)));
      }
    }

    const rawSize = sizeParts[index] || (parts.length === 1 ? txn.sizes : undefined);
    const cleanSize = rawSize && rawSize !== '-' && rawSize !== '—' ? rawSize : undefined;

    const rawColor = colorParts[index] || (parts.length === 1 ? txn.colors : undefined);
    const cleanColor = rawColor && rawColor !== '-' && rawColor !== '—' ? rawColor : undefined;

    const total = qty * rate;
    return {
      name,
      qty,
      rate,
      total,
      size: cleanSize,
      color: cleanColor,
      batchId: batchParts[index] || (parts.length === 1 ? txn.batchId : undefined),
      trackingNumber: trackingParts[index] || (parts.length === 1 ? txn.trackingNumber : undefined)
    };
  });
}

export interface ExportTransactionPdfOptions {
  transaction: Transaction;
  customerPayments: CustomerPayment[];
  companyName: string;
  companyTagline?: string;
  signatureUrl?: string;
  stampUrl?: string;
  pageSetup?: Partial<PrintPageSetup>;
  customExportConfig?: Partial<ExportDocumentConfig>;
  autoPrint?: boolean;
}

/**
 * Exports a single transaction directly to a PDF file using jsPDF.
 * Supports responsive paper formats (A4/A5/B5/Letter/Legal/Landscape), multi-page
 * item pagination, crisp vector QR verification, Urdu Nastaliq script rendering,
 * and saved digital signature + official rubber stamp assets.
 */
export function exportSingleTransactionPDF({
  transaction,
  customerPayments,
  companyName = 'Falcon Rod Maker',
  companyTagline = 'Industrial Fan Accessories & Workshop ERP · Gujrat, Pakistan',
  signatureUrl,
  stampUrl,
  pageSetup,
  customExportConfig
}: ExportTransactionPdfOptions) {
  const globalExportCfg = getSavedExportConfig();
  const exportCfg: ExportDocumentConfig = {
    ...globalExportCfg,
    ...customExportConfig
  };

  const savedAssets = getSavedSignatureAssets();
  const effectiveSignatureUrl = signatureUrl || savedAssets.signatureUrl;
  const effectiveStampUrl = stampUrl || savedAssets.stampUrl;

  const effectiveSetup = { ...getEffectivePageSetup(), ...pageSetup };
  const effectiveOrientation =
    (customExportConfig?.orientation || effectiveSetup.orientation || exportCfg.orientation) === 'landscape'
      ? 'landscape'
      : 'portrait';

  let effectiveFormat: string | [number, number] = 'a4';
  const paper = (customExportConfig?.paperSize || effectiveSetup.paperSize || exportCfg.paperSize) as string;
  if (paper === 'letter') effectiveFormat = 'letter';
  else if (paper === 'legal') effectiveFormat = 'legal';
  else if (paper === 'a5') effectiveFormat = 'a5';
  else if (paper === 'b5') effectiveFormat = 'b5';
  else if (paper === '80mm') effectiveFormat = [80, 220];
  else if (paper === '58mm') effectiveFormat = [58, 180];
  else if (paper === '100mm') effectiveFormat = [100, 150];
  else if (effectiveSetup.paperSize === 'custom' && effectiveSetup.customWidthMm && effectiveSetup.customHeightMm) {
    effectiveFormat = [effectiveSetup.customWidthMm, effectiveSetup.customHeightMm];
  }

  const doc = new jsPDF({
    orientation: effectiveOrientation,
    unit: 'mm',
    format: effectiveFormat
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const isCompactSheet = pageWidth < 165;
  const margin = isCompactSheet ? 9 : 14;
  const contentWidth = pageWidth - margin * 2;

  const font = exportCfg.fontFamily === 'times' ? 'times' : exportCfg.fontFamily === 'courier' ? 'courier' : 'helvetica';
  const [hBgR, hBgG, hBgB] = hexToRgb(exportCfg.headerBgColor || '#1c1f22');
  const [hTxtR, hTxtG, hTxtB] = hexToRgb(exportCfg.headerTextColor || '#f5b700');
  const [hSubR, hSubG, hSubB] = hexToRgb(exportCfg.headerSubtitleColor || '#cbd5e1');
  const [tblBgR, tblBgG, tblBgB] = hexToRgb(exportCfg.tableHeaderBgColor || '#2c3136');
  const [tblTxtR, tblTxtG, tblTxtB] = hexToRgb(exportCfg.tableHeaderTextColor || '#f5b700');
  const [accR, accG, accB] = hexToRgb(exportCfg.accentColor || '#f5b700');

  const showLogo = exportCfg.showLogo !== false && effectiveSetup.includeLogo !== false;
  const showUrdu = effectiveSetup.includeUrduAmount !== false;
  const showSignatures = effectiveSetup.includeSignatures !== false && exportCfg.showSignatureLine !== false;
  const showStamp = exportCfg.showOfficialStamp !== false;
  const showQr = effectiveSetup.includeQrCode !== false && exportCfg.showQrCode !== false;
  const showTimestamp = effectiveSetup.includeTimestamp !== false;
  const showPageNumbers = effectiveSetup.includePageNumbers !== false;
  const showWatermark = Boolean(effectiveSetup.showWatermark);
  const resolvedFooterNote =
    exportCfg.customNote ||
    effectiveSetup.footerNote ||
    'FALCON ROD MAKER · COMPUTER GENERATED DISPATCH INVOICE · GUJRAT, PUNJAB';

  const relevantPayments = customerPayments.filter(p => p.txnId === transaction.id);
  const paymentsSum = relevantPayments.reduce((s, p) => s + p.amount, 0);
  const totalPaid = transaction.paid
    ? Math.max(paymentsSum, transaction.total)
    : Math.min(paymentsSum, transaction.total);
  const dueAmount = Math.max(0, transaction.total - totalPaid);
  const isPaid = dueAmount <= 0;
  const isPartial = totalPaid > 0 && dueAmount > 0;
  const statusLabel = isPaid ? 'PAID / COMPLETED' : isPartial ? 'PARTIAL PAYMENT' : 'UNPAID / CREDIT';

  const items = parseTransactionItems(transaction);
  const orderDetailsUrl = buildOrderDetailsUrl(transaction.id);

  // Proportional responsive columns that cleanly scale on A4, A5, B5, Letter, Legal & Landscape
  const colNumW = isCompactSheet ? 7 : 9;
  const colSizeW = Math.max(14, contentWidth * 0.11);
  const colColorW = Math.max(14, contentWidth * 0.11);
  const colQtyW = Math.max(12, contentWidth * 0.09);
  const colRateW = Math.max(18, contentWidth * 0.13);
  const colTotW = Math.max(21, contentWidth * 0.15);
  const colNameW = Math.max(30, contentWidth - colNumW - colSizeW - colColorW - colQtyW - colRateW - colTotW);

  const colX = {
    num: margin + 2.5,
    name: margin + colNumW + 1,
    size: margin + colNumW + colNameW + 1.5,
    color: margin + colNumW + colNameW + colSizeW + 1.5,
    qtyRight: margin + colNumW + colNameW + colSizeW + colColorW + colQtyW - 2,
    rateRight: margin + colNumW + colNameW + colSizeW + colColorW + colQtyW + colRateW - 2,
    totalRight: margin + contentWidth - 2.5
  };

  let pageNumber = 1;

  const drawPageChrome = (pageNum: number) => {
    if (showWatermark) {
      doc.saveGraphicsState();
      doc.setTextColor(232, 235, 239);
      doc.setFont(font, 'bold');
      doc.setFontSize(isCompactSheet ? 24 : 34);
      doc.text(
        isPaid ? 'FALCON ROD MAKER · PAID' : 'FALCON ROD MAKER · OFFICIAL',
        pageWidth / 2,
        pageHeight * 0.56,
        { align: 'center', angle: 32 }
      );
      doc.restoreGraphicsState();
    }

    if (exportCfg.showAccentBar !== false) {
      doc.setFillColor(accR, accG, accB);
      doc.rect(0, 0, pageWidth, 4.5, 'F');
      doc.setFillColor(hBgR, hBgG, hBgB);
      for (let x = 0; x < pageWidth; x += 12) {
        doc.triangle(x, 0, x + 6, 0, x + 3, 4.5, 'F');
      }
    }

    doc.setFillColor(hBgR, hBgG, hBgB);
    doc.rect(0, pageHeight - 7, pageWidth, 7, 'F');
    doc.setTextColor(hTxtR, hTxtG, hTxtB);
    doc.setFontSize(6.5);
    doc.setFont(font, 'bold');
    const footerStr = showPageNumbers
      ? `${resolvedFooterNote.slice(0, 82)} · PAGE ${pageNum}`
      : resolvedFooterNote.slice(0, 96);
    doc.text(footerStr, pageWidth / 2, pageHeight - 2.5, { align: 'center' });
  };

  const drawTableHeader = (yPos: number) => {
    doc.setFillColor(tblBgR, tblBgG, tblBgB);
    doc.rect(margin, yPos, contentWidth, 7.5, 'F');
    doc.setTextColor(tblTxtR, tblTxtG, tblTxtB);
    doc.setFontSize(isCompactSheet ? 6.8 : 7.8);
    doc.setFont(font, 'bold');

    doc.text('#', colX.num, yPos + 5);
    doc.text('PRODUCT SPECIFICATION', colX.name, yPos + 5);
    doc.text('SIZE', colX.size, yPos + 5);
    doc.text('COLOR', colX.color, yPos + 5);
    doc.text('QTY', colX.qtyRight, yPos + 5, { align: 'right' });
    doc.text('RATE', colX.rateRight, yPos + 5, { align: 'right' });
    doc.text('TOTAL (RS)', colX.totalRight, yPos + 5, { align: 'right' });
    return yPos + 7.5;
  };

  const ensureSpace = (neededMm: number, yRef: number, repeatTableHeader: boolean = false): number => {
    if (yRef + neededMm <= pageHeight - 13) return yRef;
    doc.addPage();
    pageNumber += 1;
    drawPageChrome(pageNumber);
    let nextY = 10;
    if (repeatTableHeader) {
      nextY = drawTableHeader(nextY);
    }
    return nextY;
  };

  drawPageChrome(pageNumber);

  // 2. Main Header Block
  const headerTop = exportCfg.showAccentBar !== false ? 8.5 : 6;
  const headerHeight = isCompactSheet ? 23 : 26;
  doc.setFillColor(hBgR, hBgG, hBgB);
  doc.rect(margin, headerTop, contentWidth, headerHeight, 'F');

  let titleStartX = margin + 4;
  if (showLogo) {
    const logoSize = isCompactSheet ? 17 : 20.5;
    if (drawJsPdfFalconLogo(doc, margin + 3, headerTop + 2.5, logoSize, logoSize)) {
      titleStartX = margin + logoSize + 6;
    }
  }

  const badgeWidth = isCompactSheet ? 40 : 48;
  const badgeX = pageWidth - margin - badgeWidth - 3;
  doc.setFillColor(44, 49, 54);
  doc.roundedRect(badgeX, headerTop + 3.5, badgeWidth, headerHeight - 7, 2, 2, 'F');
  doc.setDrawColor(accR, accG, accB);
  doc.setLineWidth(0.3);
  doc.roundedRect(badgeX, headerTop + 3.5, badgeWidth, headerHeight - 7, 2, 2, 'S');

  doc.setTextColor(hTxtR, hTxtG, hTxtB);
  doc.setFontSize(isCompactSheet ? 8.5 : 10.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`INV #${transaction.id}`.slice(0, 18), badgeX + 3, headerTop + (isCompactSheet ? 9.5 : 10.5));
  doc.setTextColor(233, 231, 226);
  doc.setFontSize(isCompactSheet ? 6.8 : 7.8);
  doc.setFont('helvetica', 'normal');
  doc.text(`DATE: ${transaction.date}`, badgeX + 3, headerTop + (isCompactSheet ? 15.5 : 17));

  const titleMaxW = Math.max(35, badgeX - titleStartX - 4);
  doc.setTextColor(hTxtR, hTxtG, hTxtB);
  doc.setFontSize(isCompactSheet ? 12 : 14.5);
  doc.setFont(font, 'bold');
  const resolvedBrand = (companyName || exportCfg.companyName || 'FALCON ROD MAKER').toUpperCase();
  doc.text(doc.splitTextToSize(resolvedBrand, titleMaxW)[0], titleStartX, headerTop + 9.5);

  doc.setTextColor(hSubR, hSubG, hSubB);
  doc.setFontSize(isCompactSheet ? 7 : 8.2);
  doc.setFont(font, 'normal');
  const subText = companyTagline || exportCfg.subtitle || 'Industrial Fan Accessories & Workshop ERP · Gujrat, Pakistan';
  doc.text(doc.splitTextToSize(subText, titleMaxW)[0], titleStartX, headerTop + 15);
  doc.setFontSize(isCompactSheet ? 6.5 : 7.5);
  doc.text('Authorized Workshop POS & Goods Dispatch Ledger', titleStartX, headerTop + 20);

  // 3. Metadata Grid
  let y = headerTop + headerHeight + 4;
  const metaHeight = isCompactSheet ? 22 : 24;
  doc.setFillColor(245, 246, 248);
  doc.roundedRect(margin, y, contentWidth, metaHeight, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(margin, y, contentWidth, metaHeight, 2, 2, 'S');

  const statusColW = isCompactSheet ? 44 : 56;
  const statusX = pageWidth - margin - statusColW - 3;
  const customerMaxW = Math.max(40, statusX - (margin + 4) - 4);

  doc.setFontSize(7);
  doc.setTextColor(107, 114, 120);
  doc.setFont(font, 'bold');
  doc.text('BILLED CUSTOMER / FACTORY:', margin + 4, y + 5.5);
  doc.setFontSize(isCompactSheet ? 9 : 10);
  doc.setTextColor(34, 38, 42);
  const customerLine = doc.splitTextToSize(transaction.factory || 'Walk-in Counter Customer', customerMaxW)[0];
  doc.text(customerLine, margin + 4, y + 11.5);

  doc.setFontSize(7);
  doc.setFont(font, 'normal');
  doc.setTextColor(107, 114, 120);
  const metaParts = [
    showTimestamp ? `Time: ${transaction.time || '--:--'}` : '',
    `Status: ${transaction.confirmed ? 'Confirmed' : 'Pending'}`,
    transaction.batchId ? `Batch: ${transaction.batchId}` : ''
  ].filter(Boolean);
  doc.text(doc.splitTextToSize(metaParts.join('  |  '), customerMaxW)[0], margin + 4, y + 18.5);

  doc.setFontSize(7);
  doc.setFont(font, 'bold');
  doc.text('PAYMENT STATUS:', statusX, y + 5.5);

  if (isPaid) {
    doc.setFillColor(76, 154, 90);
    doc.setTextColor(255, 255, 255);
  } else if (isPartial) {
    doc.setFillColor(245, 183, 0);
    doc.setTextColor(28, 31, 34);
  } else {
    doc.setFillColor(209, 67, 67);
    doc.setTextColor(255, 255, 255);
  }
  doc.roundedRect(statusX, y + 7.5, statusColW, 7.5, 1.5, 1.5, 'F');
  doc.setFontSize(isCompactSheet ? 6.5 : 7.5);
  doc.text(statusLabel, statusX + statusColW / 2, y + 12.5, { align: 'center' });

  doc.setTextColor(107, 114, 120);
  doc.setFontSize(7);
  doc.setFont(font, 'normal');
  doc.text(`Method: ${transaction.method || 'Cash'}`, statusX, y + 20);

  // 4. Line Items Table Header & Rows with full pagination
  y += metaHeight + 5;
  y = drawTableHeader(y);

  const rowH = isCompactSheet ? 6.6 : 7.4;
  items.forEach((item, index) => {
    y = ensureSpace(rowH, y, true);

    if (exportCfg.showStripedRows !== false && index % 2 === 1) {
      doc.setFillColor(248, 249, 250);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    }
    doc.setDrawColor(230, 233, 236);
    doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

    doc.setFont(font, 'normal');
    doc.setFontSize(isCompactSheet ? 7 : 8);
    doc.setTextColor(34, 38, 42);

    const truncFit = (txt: string, maxMm: number) => {
      let s = String(txt || '').trim();
      while (s.length > 1 && doc.getTextWidth(s) > maxMm) {
        s = s.slice(0, -1);
      }
      return s.length < String(txt || '').trim().length && s.length > 2 ? s.slice(0, -1) + '…' : s;
    };

    const baselineY = y + rowH - 2.3;
    doc.text(String(index + 1), colX.num, baselineY);
    doc.text(truncFit(item.name, colNameW - 3), colX.name, baselineY);
    doc.text(truncFit(item.size || '-', colSizeW - 2.5), colX.size, baselineY);
    doc.text(truncFit(item.color || '-', colColorW - 2.5), colX.color, baselineY);
    doc.text(String(item.qty), colX.qtyRight, baselineY, { align: 'right' });
    doc.text(fmt(item.rate), colX.rateRight, baselineY, { align: 'right' });
    doc.setFont(font, 'bold');
    doc.text(fmt(item.total), colX.totalRight, baselineY, { align: 'right' });

    y += rowH;
  });

  // 6. Summary, Words & QR Block (ensure no page clipping)
  y += 4;
  const summaryBoxH = showUrdu ? 36 : 26;
  y = ensureSpace(summaryBoxH + 6, y, false);

  const summaryWidth = isCompactSheet ? Math.min(62, contentWidth * 0.45) : 74;
  const summaryX = pageWidth - margin - summaryWidth;
  const wordsWidth = summaryX - margin - 5;

  // Amount in words card (Left)
  doc.setFillColor(252, 252, 253);
  doc.roundedRect(margin, y, wordsWidth, summaryBoxH, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(margin, y, wordsWidth, summaryBoxH, 2, 2, 'S');

  doc.setFontSize(7);
  doc.setTextColor(107, 114, 120);
  doc.setFont(font, 'bold');
  doc.text('AMOUNT IN WORDS (ENGLISH):', margin + 3.5, y + 6);
  doc.setFont(font, 'normal');
  doc.setTextColor(34, 38, 42);
  doc.setFontSize(isCompactSheet ? 7 : 7.8);
  const enWords = doc.splitTextToSize(amountInWordsEnglish(transaction.total), wordsWidth - 7);
  doc.text(enWords.slice(0, 2), margin + 3.5, y + 11.5);

  if (showUrdu) {
    doc.setFontSize(6.8);
    doc.setTextColor(107, 114, 120);
    doc.setFont(font, 'bold');
    doc.text('AMOUNT IN WORDS (URDU):', margin + 3.5, y + 21.5);
    const urWordsText = amountInWordsUrdu(transaction.total);
    const urduImg = renderUrduTextPngForPdf(urWordsText, Math.max(40, wordsWidth - 7), 22);
    if (urduImg) {
      try {
        doc.addImage(urduImg.dataUrl, 'PNG', margin + 3.5, y + 23, urduImg.widthMm, Math.min(10.5, urduImg.heightMm));
      } catch {
        doc.setFont(font, 'normal');
        doc.setFontSize(7);
        doc.text(amountInWordsEnglish(transaction.total), margin + 3.5, y + 28);
      }
    }
  }

  // Totals Box (Right)
  doc.setFillColor(245, 245, 247);
  doc.roundedRect(summaryX, y, summaryWidth, summaryBoxH, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(summaryX, y, summaryWidth, summaryBoxH, 2, 2, 'S');

  doc.setFontSize(isCompactSheet ? 7.2 : 8);
  doc.setFont(font, 'normal');
  doc.setTextColor(107, 114, 120);
  doc.text('Order Gross Total:', summaryX + 3.5, y + 7.5);
  doc.setFont(font, 'bold');
  doc.setTextColor(34, 38, 42);
  doc.text(fmt(transaction.total), summaryX + summaryWidth - 3.5, y + 7.5, { align: 'right' });

  doc.setFont(font, 'normal');
  doc.setTextColor(107, 114, 120);
  doc.text('Amount Received:', summaryX + 3.5, y + 15);
  doc.setFont(font, 'bold');
  doc.setTextColor(76, 154, 90);
  doc.text(fmt(totalPaid), summaryX + summaryWidth - 3.5, y + 15, { align: 'right' });

  doc.setDrawColor(200, 203, 207);
  doc.line(summaryX + 3.5, y + 19, summaryX + summaryWidth - 3.5, y + 19);

  doc.setFont(font, 'bold');
  doc.setTextColor(dueAmount > 0 ? 209 : 76, dueAmount > 0 ? 67 : 154, dueAmount > 0 ? 67 : 90);
  doc.setFontSize(isCompactSheet ? 8.2 : 9);
  doc.text('Balance Due:', summaryX + 3.5, y + 26.5);
  doc.text(fmt(dueAmount), summaryX + summaryWidth - 3.5, y + 26.5, { align: 'right' });

  y += summaryBoxH + 5;

  // 7. Payment History Log (if any)
  if (relevantPayments.length > 0) {
    y = ensureSpace(16, y, false);
    doc.setFontSize(7.8);
    doc.setFont(font, 'bold');
    doc.setTextColor(34, 38, 42);
    doc.text('RECORDED CUSTOMER PAYMENTS:', margin, y);
    y += 4;

    relevantPayments.slice(0, 5).forEach(p => {
      y = ensureSpace(5.5, y, false);
      doc.setFont(font, 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(107, 114, 120);
      doc.text(
        `• ${p.date} (${p.time}) - ${p.method}: ${fmt(p.amount)} [${p.detail || 'Received'}]`.slice(0, 95),
        margin + 2,
        y
      );
      y += 4.5;
    });
    y += 2;
  }

  // 8. QR Verification + Authorized Signatures & Official Rubber Stamp Block
  const hasFooterBlock = showQr || showSignatures || (showStamp && Boolean(effectiveStampUrl));
  if (hasFooterBlock) {
    const qrPanelHeight = showQr ? 26 : 0;
    const sigPanelHeight = showSignatures || effectiveStampUrl ? 28 : 0;
    const blockHeight = Math.max(qrPanelHeight, sigPanelHeight) + 4;
    y = ensureSpace(blockHeight + 4, y, false);

    // Anchor cleanly above bottom band if plenty of room remains
    const minAnchorY = pageHeight - 10 - blockHeight;
    if (y < minAnchorY && pageNumber === 1 && minAnchorY - y < 48) {
      y = minAnchorY;
    }

    doc.setDrawColor(220, 223, 227);
    doc.line(margin, y, margin + contentWidth, y);
    y += 3;

    let sigLeftOffset = margin;
    if (showQr) {
      const qrSizeMm = isCompactSheet ? 19 : 22;
      drawQrOnJsPdf(doc, orderDetailsUrl, margin, y, qrSizeMm, 2);

      const qrMetaX = margin + qrSizeMm + 3;
      const qrMetaW = isCompactSheet ? 32 : 44;
      doc.setFont(font, 'bold');
      doc.setFontSize(7);
      doc.setTextColor(34, 38, 42);
      doc.text('SCAN QR TO VERIFY', qrMetaX, y + 4.5);
      doc.setFont(font, 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(107, 114, 120);
      doc.text(`Order #${transaction.id}`, qrMetaX, y + 9);
      const urlLines = doc.splitTextToSize(orderDetailsUrl, qrMetaW);
      doc.setFontSize(5.5);
      doc.text(urlLines.slice(0, 3), qrMetaX, y + 13.5);

      sigLeftOffset = qrMetaX + qrMetaW + 4;
    }

    if (showSignatures || (showStamp && effectiveStampUrl)) {
      const sigAreaWidth = pageWidth - margin - sigLeftOffset;
      const slotCount = showQr ? 2 : 3;
      const slotGap = 5;
      const slotW = (sigAreaWidth - slotGap * (slotCount - 1)) / slotCount;
      const baselineY = y + 21;

      const drawSlot = (slotIdx: number, label: string, drawMedia: 'none' | 'sig' | 'stamp' | 'customerSig') => {
        const sx = sigLeftOffset + slotIdx * (slotW + slotGap);
        if (drawMedia === 'sig') {
          const sigReady = getPdfReadySignatureAsset(effectiveSignatureUrl);
          if (sigReady) {
            drawJsPdfImageContained(doc, sigReady.src, sigReady.fmt, sx + slotW * 0.1, y + 1, slotW * 0.8, 18);
          }
        }
        if (drawMedia === 'customerSig' && transaction.customerSignature) {
          const custSigReady = getPdfReadySignatureAsset(transaction.customerSignature);
          if (custSigReady) {
            drawJsPdfImageContained(doc, custSigReady.src, custSigReady.fmt, sx + slotW * 0.08, y + 1, slotW * 0.84, 18);
          }
        }
        if (drawMedia === 'stamp' && showStamp) {
          const stampReady = getPdfReadySignatureAsset(effectiveStampUrl);
          if (stampReady) {
            const stampW = Math.min(20, slotW * 0.56);
            drawJsPdfImageContained(doc, stampReady.src, stampReady.fmt, sx + (slotW - stampW) / 2, y + 0.5, stampW, 19);
          }
        }
        doc.setDrawColor(148, 163, 184);
        doc.line(sx, baselineY, sx + slotW, baselineY);
        doc.setFont(font, 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(107, 114, 120);
        doc.text(label, sx + slotW / 2, baselineY + 4, { align: 'center' });
      };

      if (slotCount === 2) {
        const hasSig0 = Boolean(effectiveSignatureUrl);
        const hasStamp0 = Boolean(showStamp && effectiveStampUrl);
        if (hasSig0 && hasStamp0) {
          const sx = sigLeftOffset;
          const sigReady = getPdfReadySignatureAsset(effectiveSignatureUrl);
          const stampReady = getPdfReadySignatureAsset(effectiveStampUrl);
          if (sigReady) {
            drawJsPdfImageContained(doc, sigReady.src, sigReady.fmt, sx + 1, y + 2, slotW * 0.56, 16);
          }
          if (stampReady) {
            const stampDim = Math.min(16, slotW * 0.36);
            drawJsPdfImageContained(doc, stampReady.src, stampReady.fmt, sx + slotW - stampDim - 1, y + 1.5, stampDim, stampDim);
          }
          drawSlot(0, 'Authorized Signature & Official Seal', 'none');
        } else {
          drawSlot(
            0,
            'Authorized Signature & Official Seal',
            hasSig0 ? 'sig' : hasStamp0 ? 'stamp' : 'none'
          );
        }
        drawSlot(1, 'Customer Receiver Signature', transaction.customerSignature ? 'customerSig' : 'none');
      } else {
        drawSlot(0, 'Customer Receiver Signature', transaction.customerSignature ? 'customerSig' : 'none');
        drawSlot(1, 'Official Stamp & Seal', 'stamp');
        drawSlot(2, 'Authorized Signatory', 'sig');
      }
    }
  }

  // Save the PDF
  const filename = `Invoice_${transaction.id}_${(transaction.factory || 'Order').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  const pdfBlob = doc.output('blob');
  const pdfDataUrl = doc.output('datauristring');

  triggerUniversalDownload({
    fileName: filename,
    content: pdfBlob,
    dataUrl: pdfDataUrl,
    mimeType: 'application/pdf',
    format: 'pdf',
    title: `Invoice #${transaction.id}`
  });

  recordExport({
    title: `Invoice #${transaction.id} — ${transaction.factory || 'Walk-in'} (PDF)`,
    category: 'invoice',
    format: 'pdf',
    fileName: filename,
    fileSize: `~${Math.max(45, Math.round(pdfBlob.size / 1024))} KB`,
    dataUrl: pdfDataUrl,
    description: `Official PDF invoice for ${transaction.factory || 'Walk-in customer'}. Total: ${fmt(transaction.total)}.`,
    recordCount: items.length,
    totalAmount: transaction.total,
    customerName: transaction.factory || 'Walk-in'
  });

  return {
    blob: pdfBlob,
    dataUrl: pdfDataUrl,
    fileName: filename
  };
}

/**
 * Renders the transaction using crisp industrial layout CSS and triggers print / Save as PDF.
 * Includes QR verification, uploaded digital signature & official stamp, responsive A5/B5 fit,
 * optional diagonal watermark, and strict HTML escaping.
 */
export function printStyledTransactionDocument({
  transaction,
  customerPayments,
  companyName = 'Falcon Rod Maker',
  companyTagline = 'Precision Fan Rod Manufacturing ERP · Gujrat, Pakistan',
  signatureUrl,
  stampUrl,
  pageSetup,
  customExportConfig,
  autoPrint = false
}: ExportTransactionPdfOptions) {
  const effectiveSetup = { ...getEffectivePageSetup(), ...pageSetup };
  const exportCfg = { ...getSavedExportConfig(), ...customExportConfig };
  const styles = calculatePrintPageStyles(effectiveSetup);
  const spec = PAPER_SIZE_SPECS[effectiveSetup.paperSize] || PAPER_SIZE_SPECS.a4;
  const isLandscape = styles.effectiveOrientation === 'landscape';
  const isCompactPaper = spec.widthMm > 0 && spec.widthMm <= 180;
  const copies = Math.max(1, Math.min(3, effectiveSetup.printCopies || 1));

  const savedAssets = getSavedSignatureAssets();
  const effectiveSignatureUrl = signatureUrl || savedAssets.signatureUrl;
  const effectiveStampUrl = stampUrl || savedAssets.stampUrl;

  const includeQr = effectiveSetup.includeQrCode !== false && exportCfg.showQrCode !== false;
  const includeStamp = exportCfg.showOfficialStamp !== false;
  const orderDetailsUrl = buildOrderDetailsUrl(transaction.id);
  const qrSvgHtml = includeQr ? generateQrSvg(orderDetailsUrl, isCompactPaper ? 74 : 88, 2) : '';

  const relevantPayments = customerPayments.filter(p => p.txnId === transaction.id);
  const paymentsSum = relevantPayments.reduce((s, p) => s + p.amount, 0);
  const totalPaid = transaction.paid ? Math.max(paymentsSum, transaction.total) : Math.min(paymentsSum, transaction.total);
  const dueAmount = Math.max(0, transaction.total - totalPaid);
  const isPaid = dueAmount <= 0;
  const isPartial = totalPaid > 0 && dueAmount > 0;
  const statusLabel = isPaid ? 'PAID' : isPartial ? 'PARTIAL' : 'UNPAID';

  const items = parseTransactionItems(transaction);
  const enWords = amountInWordsEnglish(transaction.total);
  const urWords = amountInWordsUrdu(transaction.total);

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Invoice #${escHtml(transaction.id)} - ${escHtml(transaction.factory || 'Order')} (${escHtml(spec.name)} ${styles.effectiveOrientation.toUpperCase()})</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&family=Noto+Nastaliq+Urdu:wght@400;700&family=Oswald:wght@500;600;700&display=swap" rel="stylesheet">
  <style>
    ${styles.pageRuleCss}
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0 auto;
      padding: ${styles.marginCss === '0' ? '4px' : isCompactPaper ? '8px' : '14px'};
      width: ${styles.bodyWidthCss};
      max-width: 100%;
      font-family: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      color: #1C1F22;
      background: #FFFFFF;
      font-size: ${isCompactPaper ? '10.5px' : isLandscape ? '11.5px' : '12px'};
      line-height: 1.4;
      ${effectiveSetup.scale && effectiveSetup.scale !== 100 ? `zoom: ${effectiveSetup.scale / 100};` : ''}
      ${effectiveSetup.colorMode === 'monochrome' ? 'filter: grayscale(100%) contrast(125%);' : ''}
    }
    .copy-sheet {
      position: relative;
      z-index: 1;
    }
    ${effectiveSetup.showWatermark ? `
    .watermark-layer {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 0;
      opacity: 0.065;
      transform: rotate(-28deg);
      font-family: 'Oswald', sans-serif;
      font-size: ${isCompactPaper ? '40px' : '64px'};
      font-weight: 700;
      letter-spacing: 6px;
      text-transform: uppercase;
      color: #1C1F22;
    }` : ''}
    .hazard-strip {
      height: 6px;
      width: 100%;
      background: repeating-linear-gradient(135deg, ${exportCfg.accentColor || '#F5B700'} 0 14px, ${exportCfg.headerBgColor || '#1C1F22'} 14px 28px);
      margin-bottom: 10px;
      border-radius: 2px;
    }
    .header-card {
      background: ${exportCfg.headerBgColor || '#1C1F22'};
      color: #E9E7E2;
      padding: ${isCompactPaper ? '10px 14px' : isLandscape ? '14px 20px' : '16px 20px'};
      border-radius: 8px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 12px;
    }
    .brand-title {
      font-family: 'Oswald', sans-serif;
      font-size: ${isCompactPaper ? '18px' : isLandscape ? '22px' : '24px'};
      font-weight: 700;
      letter-spacing: 0.8px;
      color: ${exportCfg.headerTextColor || '#F5B700'};
      margin: 0;
      text-transform: uppercase;
    }
    .brand-sub {
      color: ${exportCfg.headerSubtitleColor || '#CBD5E1'};
      font-size: ${isCompactPaper ? '9.5px' : '11px'};
      margin-top: 2px;
      font-family: 'IBM Plex Mono', monospace;
    }
    .badge-invoice {
      background: #2C3136;
      border: 1px solid #4A5257;
      padding: ${isCompactPaper ? '6px 10px' : '8px 14px'};
      border-radius: 6px;
      text-align: right;
      flex-shrink: 0;
    }
    .badge-invoice .inv-num {
      font-family: 'IBM Plex Mono', monospace;
      font-size: ${isCompactPaper ? '13px' : '15px'};
      font-weight: 700;
      color: #F5B700;
    }
    .badge-invoice .inv-date {
      font-size: 9.5px;
      color: #CBD5E1;
      margin-top: 2px;
      font-family: 'IBM Plex Mono', monospace;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: ${isLandscape ? '1.4fr 1fr 1fr' : '1.5fr 1fr'};
      gap: 10px;
      margin-bottom: 12px;
    }
    .info-card {
      background: #F7F5F0;
      border: 1px solid #DCDFE3;
      padding: ${isCompactPaper ? '8px 10px' : isLandscape ? '10px 14px' : '11px 14px'};
      border-radius: 6px;
    }
    .info-label {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      color: #6B7278;
      font-family: 'IBM Plex Mono', monospace;
      letter-spacing: 0.5px;
      margin-bottom: 3px;
    }
    .info-val-strong {
      font-size: ${isCompactPaper ? '12.5px' : '14px'};
      font-weight: 700;
      color: #22262A;
      word-break: break-word;
    }
    .status-pill {
      display: inline-block;
      padding: 3px 9px;
      border-radius: 4px;
      font-family: 'IBM Plex Mono', monospace;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      margin-top: 3px;
    }
    .status-paid { background: #E8F5E9; color: #2E7D32; border: 1px solid #A5D6A7; }
    .status-partial { background: #FFF8E1; color: #F57F17; border: 1px solid #FFE082; }
    .status-unpaid { background: #FFEBEE; color: #C62828; border: 1px solid #FFCDD2; }
    table.items-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-family: 'IBM Plex Mono', monospace;
      font-size: ${isCompactPaper ? '9.5px' : isLandscape ? '11px' : '11.5px'};
      table-layout: fixed;
    }
    table.items-table th {
      background: ${exportCfg.tableHeaderBgColor || '#2C3136'};
      color: ${exportCfg.tableHeaderTextColor || '#F5B700'};
      text-align: left;
      padding: ${isCompactPaper ? '6px 6px' : '8px 9px'};
      font-size: ${isCompactPaper ? '8.5px' : '10px'};
      text-transform: uppercase;
      border: 1px solid #3A4045;
    }
    table.items-table td {
      padding: ${isCompactPaper ? '5px 6px' : '7px 9px'};
      border: 1px solid #DCDFE3;
      color: #22262A;
      word-break: break-word;
      vertical-align: top;
    }
    table.items-table tr:nth-child(even) td { background: #FAF9F6; }
    .num-col { text-align: right; font-variant-numeric: tabular-nums; }
    .bottom-section {
      display: grid;
      grid-template-columns: ${isLandscape ? '1.25fr 1fr' : '1.35fr 1fr'};
      gap: 10px;
      margin-bottom: 12px;
    }
    .totals-table {
      width: 100%;
      border-collapse: collapse;
      font-family: 'IBM Plex Mono', monospace;
      font-size: ${isCompactPaper ? '10.5px' : '11.5px'};
    }
    .totals-table td { padding: 4.5px 6px; }
    .totals-table tr.grand-total td {
      border-top: 2px solid #1C1F22;
      font-size: ${isCompactPaper ? '12px' : '13.5px'};
      font-weight: 700;
      padding-top: 7px;
    }
    .urdu-text {
      font-family: 'Noto Nastaliq Urdu', serif;
      font-size: ${isCompactPaper ? '11.5px' : '13px'};
      line-height: 1.85;
      direction: rtl;
      color: #22262A;
      margin-top: 4px;
    }
    .verification-footer-grid {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 14px;
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1px solid #DCDFE3;
    }
    .qr-verify-card {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 10px;
      border: 1px solid #DCDFE3;
      background: #FAF9F6;
      border-radius: 6px;
      flex-shrink: 0;
    }
    .qr-verify-card svg {
      display: block;
      border: 1px solid #e2e8f0;
      border-radius: 3px;
    }
    .signatures-block {
      flex: 1 1 240px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: ${isCompactPaper ? '10px' : '18px'};
      text-align: center;
      font-family: 'IBM Plex Mono', monospace;
      font-size: ${isCompactPaper ? '8.5px' : '9.5px'};
      color: #6B7278;
      align-items: end;
    }
    .sig-slot-media {
      height: ${isCompactPaper ? '36px' : '46px'};
      display: flex;
      align-items: flex-end;
      justify-content: center;
      padding-bottom: 3px;
    }
    .sig-slot-media img {
      max-height: ${isCompactPaper ? '34px' : '44px'};
      max-width: 100%;
      object-fit: contain;
    }
    .sig-line {
      border-top: 1px dashed #9AA0A6;
      padding-top: 5px;
      font-weight: 600;
    }
    .footer-bar {
      margin-top: 12px;
      padding: 6px 10px;
      background: ${exportCfg.headerBgColor || '#1C1F22'};
      color: ${exportCfg.headerTextColor || '#F5B700'};
      text-align: center;
      font-family: 'IBM Plex Mono', monospace;
      font-size: ${isCompactPaper ? '8.5px' : '9.5px'};
      letter-spacing: 0.4px;
      border-radius: 4px;
    }
    .page-setup-stamp {
      display: flex;
      justify-content: space-between;
      font-size: 8px;
      color: #777;
      margin-bottom: 5px;
      font-family: 'IBM Plex Mono', monospace;
    }
    .copy-block-break {
      margin-top: 24px;
      padding-top: 16px;
      border-top: 2px dashed #cbd5e1;
    }
    @media print {
      .copy-block-break {
        margin-top: 0;
        padding-top: 0;
        border-top: none;
        page-break-before: always;
        break-before: page;
      }
      .verification-footer-grid {
        break-inside: avoid;
      }
    }
  </style>
</head>
<body>
  ${effectiveSetup.showWatermark ? `<div class="watermark-layer">${isPaid ? 'FALCON PAID' : 'FALCON OFFICIAL'}</div>` : ''}
  ${Array.from({ length: copies }, (_, copyIndex) => `
  <div class="copy-sheet ${copyIndex > 0 ? 'copy-block-break' : ''}">
    <div class="page-setup-stamp">
      <span>FORMAT: ${escHtml(spec.name.toUpperCase())} · ${styles.effectiveOrientation.toUpperCase()}${copies > 1 ? ` · COPY ${copyIndex + 1}/${copies}` : ''}</span>
      ${effectiveSetup.includeTimestamp !== false ? `<span>PRINTED: ${escHtml(new Date().toLocaleDateString('en-GB'))} ${escHtml(new Date().toLocaleTimeString())}</span>` : ''}
      ${effectiveSetup.includePageNumbers !== false ? `<span>PAGE ${copyIndex + 1} OF ${copies}</span>` : ''}
    </div>

    ${exportCfg.showAccentBar !== false ? '<div class="hazard-strip"></div>' : ''}

    <div class="header-card">
      <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
        ${effectiveSetup.includeLogo !== false && exportCfg.showLogo !== false ? `
        <img src="/falcon-theme-rod-logo.svg" alt="Falcon Logo" style="height: ${isCompactPaper ? '38px' : isLandscape ? '44px' : '50px'}; width: auto; object-fit: contain; flex-shrink: 0;" />
        ` : ''}
        <div style="min-width: 0;">
          <h1 class="brand-title">${escHtml(companyName)}</h1>
          <div class="brand-sub">${escHtml(companyTagline)}</div>
        </div>
      </div>
      <div class="badge-invoice">
        <div class="inv-num">INVOICE #${escHtml(transaction.id)}</div>
        <div class="inv-date">DATE: ${escHtml(transaction.date)}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="info-card">
        <div class="info-label">Customer / Factory Account</div>
        <div class="info-val-strong">${escHtml(transaction.factory || 'Walk-in Cash Customer')}</div>
        <div style="color: #6B7278; margin-top: 3px; font-size: 10.5px;">
          Industrial Buyer · Gujrat Division${transaction.batchId ? ` · Batch: ${escHtml(transaction.batchId)}` : ''}
        </div>
      </div>
      <div class="info-card">
        <div class="info-label">Payment Status</div>
        <div>
          <span class="status-pill ${isPaid ? 'status-paid' : isPartial ? 'status-partial' : 'status-unpaid'}">
            ${statusLabel}
          </span>
        </div>
        <div style="color: #6B7278; margin-top: 5px; font-size: 9.5px; font-family: 'IBM Plex Mono', monospace;">
          Method: ${escHtml(transaction.method || 'CASH')}
        </div>
      </div>
      ${isLandscape ? `
      <div class="info-card">
        <div class="info-label">Order Summary</div>
        <div class="info-val-strong">${items.length} Product Line(s)</div>
        <div style="color: #6B7278; margin-top: 3px; font-size: 9.5px; font-family: 'IBM Plex Mono', monospace;">
          Total Quantity: ${items.reduce((s, i) => s + (i.qty || 1), 0)} Pieces
        </div>
      </div>
      ` : ''}
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width: 30px;">#</th>
          <th style="width: 34%;">Product Description</th>
          <th style="width: 13%;">Size</th>
          <th style="width: 13%;">Color</th>
          <th class="num-col" style="width: 48px;">Qty</th>
          <th class="num-col" style="width: 78px;">Rate</th>
          <th class="num-col" style="width: 88px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${items
          .map(
            (item, i) => `
          <tr>
            <td>${i + 1}</td>
            <td>
              <strong>${escHtml(item.name)}</strong>
              ${item.batchId || item.trackingNumber ? `
                <div style="font-size: 8.5px; color: #B45309; font-family: 'IBM Plex Mono', monospace; margin-top: 2px;">
                  ${item.batchId ? `Batch: ${escHtml(item.batchId)}` : ''} ${item.trackingNumber ? `· Trk: ${escHtml(item.trackingNumber)}` : ''}
                </div>
              ` : ''}
            </td>
            <td>${escHtml(item.size || '-')}</td>
            <td>${escHtml(item.color || '-')}</td>
            <td class="num-col"><strong>${item.qty}</strong></td>
            <td class="num-col">${escHtml(fmt(item.rate))}</td>
            <td class="num-col"><strong>${escHtml(fmt(item.total))}</strong></td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    <div class="bottom-section">
      <div class="info-card">
        <div class="info-label">Amount in Words</div>
        <div style="font-weight: 600; color: #22262A; margin-top: 3px; font-size: 10.5px;">
          ${escHtml(enWords)}
        </div>
        ${effectiveSetup.includeUrduAmount !== false ? `
        <div class="urdu-text">${escHtml(urWords)}</div>
        ` : ''}

        ${
          relevantPayments.length > 0
            ? `
          <div style="margin-top: 8px; border-top: 1px solid #DCDFE3; padding-top: 6px;">
            <div class="info-label">Payment Record</div>
            ${relevantPayments
              .map(
                p => `
              <div style="font-family: 'IBM Plex Mono', monospace; font-size: 9.5px; color: #4A5257;">
                • ${escHtml(p.date)} (${escHtml(p.time)}) : <strong>${escHtml(fmt(p.amount))}</strong> via ${escHtml(p.method)}
              </div>
            `
              )
              .join('')}
          </div>
        `
            : ''
        }
      </div>

      <div class="info-card">
        <table class="totals-table">
          <tr>
            <td style="color: #6B7278;">Subtotal Amount:</td>
            <td class="num-col"><strong>${escHtml(fmt(transaction.total))}</strong></td>
          </tr>
          <tr>
            <td style="color: #6B7278;">Total Paid:</td>
            <td class="num-col" style="color: #2E7D32;"><strong>${escHtml(fmt(totalPaid))}</strong></td>
          </tr>
          <tr class="grand-total">
            <td>Balance Due:</td>
            <td class="num-col" style="color: ${dueAmount > 0 ? '#C62828' : '#2E7D32'};">
              ${escHtml(fmt(dueAmount))}
            </td>
          </tr>
        </table>
      </div>
    </div>

    ${(includeQr || effectiveSetup.includeSignatures !== false || (includeStamp && effectiveStampUrl)) ? `
    <div class="verification-footer-grid">
      ${includeQr && qrSvgHtml ? `
      <div class="qr-verify-card">
        <div>${qrSvgHtml}</div>
        <div style="font-family: 'IBM Plex Mono', monospace; font-size: 9px; color: #334155; max-width: ${isCompactPaper ? '125px' : '165px'};">
          <div style="font-weight: 700; color: #0f172a;">SCAN ORDER QR</div>
          <div style="margin-top: 2px;">TXN #${escHtml(transaction.id)}</div>
          <div style="font-size: 7.5px; color: #64748b; word-break: break-all; margin-top: 2px;">${escHtml(orderDetailsUrl)}</div>
        </div>
      </div>
      ` : ''}

      ${effectiveSetup.includeSignatures !== false ? `
      <div class="signatures-block">
        <div>
          <div class="sig-slot-media">
            ${effectiveSignatureUrl ? `<img src="${escHtml(effectiveSignatureUrl)}" alt="Authorized Signature" />` : ''}
          </div>
          <div class="sig-line">Authorized Signature</div>
        </div>
        <div>
          <div class="sig-slot-media">
            ${includeStamp && effectiveStampUrl ? `<img src="${escHtml(effectiveStampUrl)}" alt="Official Stamp" />` : ''}
          </div>
          <div class="sig-line">Dispatch &amp; Official Seal</div>
        </div>
        <div>
          <div class="sig-slot-media">
            ${transaction.customerSignature ? `<img src="${escHtml(transaction.customerSignature)}" alt="Customer Signature" />` : ''}
          </div>
          <div class="sig-line">Customer / Receiver</div>
        </div>
      </div>
      ` : ''}
    </div>
    ` : ''}

    <div class="footer-bar">
      ${escHtml(exportCfg.customNote || effectiveSetup.footerNote || 'FALCON ROD MAKER · POS & ERP SYSTEM · INDUSTRIAL GRADE FAN ACCESSORIES · GUJRAT, PUNJAB')}
    </div>
  </div>
  `).join('\n')}
</body>
</html>
  `;

  triggerDirectPrint({
    html: htmlContent,
    title: `Invoice #${transaction.id} — ${transaction.factory || 'Order'}`,
    paperSize: effectiveSetup.paperSize,
    autoPrint
  });
}

interface BuiltThermalReceiptPayload {
  copiesHtml: string;
  escPosText: string;
  rollWidth: string;
  bodyWidth: string;
  is58mm: boolean;
  paperSize: '58mm' | '80mm';
  copies: number;
  styleCss: string;
}

export function generateThermalQrSvg(payload: string, sizePx: number = 96): string {
  return generateQrSvg(payload, sizePx, 2);
}

function buildThermalReceiptPayload(options: ExportTransactionPdfOptions): BuiltThermalReceiptPayload {
  const {
    transaction,
    customerPayments,
    companyName = 'Falcon Rod Maker',
    companyTagline = 'Precision Fan Rod Manufacturing · Gujrat',
    signatureUrl,
    stampUrl,
    pageSetup
  } = options;

  const printerConf = getPrinterSettings();
  const baseSetup = getEffectivePageSetup();
  const effectiveSetup = { ...baseSetup, ...pageSetup };
  const savedAssets = getSavedSignatureAssets();
  const effectiveSignatureUrl = signatureUrl || savedAssets.signatureUrl;
  const effectiveStampUrl = stampUrl || savedAssets.stampUrl;

  const includeQrCode =
    pageSetup?.includeQrCode !== undefined
      ? pageSetup.includeQrCode
      : printerConf.includeQrCode !== undefined
      ? printerConf.includeQrCode
      : baseSetup.includeQrCode !== false;
  const orderDetailsUrl = buildOrderDetailsUrl(transaction.id);
  const is58mm = effectiveSetup.paperSize === '58mm';
  const rollWidth = is58mm ? '58mm' : '80mm';
  const bodyWidth = is58mm ? '54mm' : '76mm';
  const lineCols = is58mm ? 32 : 42;
  const copies = Math.max(1, Math.min(3, effectiveSetup.printCopies || 1));
  const sep = '-'.repeat(lineCols);
  const qrSizePx = is58mm ? 72 : 76;
  const qrSvgHtml = includeQrCode ? generateThermalQrSvg(orderDetailsUrl, qrSizePx) : '';

  const relevantPayments = customerPayments.filter((p: CustomerPayment) => p.txnId === transaction.id);
  const paymentsSum = relevantPayments.reduce((s: number, p: CustomerPayment) => s + p.amount, 0);
  const totalPaid = transaction.paid ? Math.max(paymentsSum, transaction.total) : Math.min(paymentsSum, transaction.total);
  const dueAmount = Math.max(0, transaction.total - totalPaid);
  const isPaid = dueAmount <= 0;
  const isPartial = totalPaid > 0 && dueAmount > 0;
  const items = parseTransactionItems(transaction);

  const totalQty = items.reduce((acc: number, i) => acc + (i.qty || 1), 0);
  const amountWordsEn = amountInWordsEnglish(transaction.total);
  const amountWordsUr = amountInWordsUrdu(transaction.total);
  const gatePassCode = transaction.gateSequenceNo || transaction.gatePass?.gatePassNo;

  const escPosLines: string[] = [
    companyName.toUpperCase(),
    companyTagline,
    'Small Industrial Estate, Gujrat',
    'Ph: 0300-6268884 | 0321-7299990',
    sep,
    `INV #: ${transaction.id}   DATE: ${transaction.date}`,
    `TIME : ${transaction.time || '00:00'}   TERM: ${transaction.device || 'Counter 1'}`,
    ...(transaction.batchId ? [`BATCH: ${transaction.batchId}${gatePassCode ? `   GP: ${gatePassCode}` : ''}`] : []),
    `CLIENT: ${transaction.factory || 'Walk-in Cash Order'}`,
    `STATUS: ${isPaid ? 'PAID IN FULL' : isPartial ? 'PARTIAL PAID' : 'UNPAID / CREDIT'}`,
    sep,
    'ITEM                 QTY    RATE     TOTAL',
    sep
  ];

  items.forEach((it, idx) => {
    escPosLines.push(`${idx + 1}. ${it.name}`);
    const qtyStr = String(it.qty).padStart(4, ' ');
    const rateStr = fmt(it.rate).padStart(9, ' ');
    const totStr = fmt(it.total).padStart(10, ' ');
    const specLine = [it.size || '', it.color || ''].filter(Boolean).join('/');
    escPosLines.push(`  ${specLine.slice(0, 12).padEnd(12, ' ')} ${qtyStr} ${rateStr} ${totStr}`);
  });

  escPosLines.push(sep);
  escPosLines.push(`TOTAL ITEMS : ${items.length} (${totalQty} pcs)`);
  escPosLines.push(`NET PAYABLE : ${fmt(transaction.total)}`);
  escPosLines.push(`RECEIVED    : ${fmt(totalPaid)}`);
  escPosLines.push(`BALANCE DUE : ${dueAmount > 0 ? fmt(dueAmount) + ' (DUE)' : 'Rs 0 (NIL)'}`);
  escPosLines.push(sep);
  escPosLines.push(`Words: ${amountWordsEn}`);
  if (includeQrCode) {
    escPosLines.push(sep);
    escPosLines.push(`QR TXN ID   : #${transaction.id}`);
    escPosLines.push(`ORDER LINK  : ${orderDetailsUrl}`);
  }
  escPosLines.push(effectiveSetup.footerNote || 'THANK YOU FOR YOUR BUSINESS!');

  const escPosText = escPosLines.join('\n');

  const receiptCopyHtml = (copyIndex: number) => `
  <div class="receipt-copy ${copyIndex > 0 ? 'page-break-before' : ''}">
    <div class="text-center">
      ${effectiveSetup.includeLogo !== false ? `
      <img src="/falcon-theme-rod-logo.svg" alt="Falcon Rod Maker" style="max-height: 42px; max-width: 128px; margin: 0 auto 4px auto; display: block;" />
      ` : ''}
      <div class="title-large">${escHtml(companyName)}</div>
      <div class="sub-title">${escHtml(companyTagline)}</div>
      <div class="sub-title">Small Industrial Estate, Gujrat</div>
      <div class="sub-title">Ph: 0300-6268884 · 0321-7299990</div>
      <div class="badge-bar">
        *** SALE MEMO &amp; DISPATCH RECEIPT ${copies > 1 ? `(${copyIndex + 1}/${copies})` : ''} ***
      </div>
    </div>

    <table class="meta-table">
      <tr>
        <td class="bold" style="width: 52%;">INV #: ${escHtml(transaction.id)}</td>
        <td class="text-right bold" style="width: 48%;">DATE: ${escHtml(transaction.date)}</td>
      </tr>
      ${effectiveSetup.includeTimestamp !== false ? `
      <tr>
        <td>TIME: ${escHtml(transaction.time || '00:00')}</td>
        <td class="text-right">TERM: ${escHtml(transaction.device || 'Counter 1')}</td>
      </tr>
      ` : ''}
      ${(transaction.batchId || gatePassCode) ? `
      <tr>
        <td>${transaction.batchId ? `BATCH: ${escHtml(transaction.batchId)}` : ''}</td>
        <td class="text-right">${gatePassCode ? `GP: ${escHtml(gatePassCode)}` : ''}</td>
      </tr>
      ` : ''}
      <tr>
        <td colspan="2" class="bold" style="padding-top: 2px;">
          CLIENT: ${escHtml(transaction.factory || 'Walk-in Cash Order')}
        </td>
      </tr>
      <tr>
        <td colspan="2">
          STATUS: <strong>${isPaid ? 'PAID IN FULL [✓]' : isPartial ? 'PARTIALLY PAID [~]' : 'UNPAID / CREDIT [!]'}</strong>
        </td>
      </tr>
    </table>

    <table class="items-table">
      <thead>
        <tr>
          <th class="text-left" style="width: 50%;">ITEM</th>
          <th class="text-center" style="width: 15%;">QTY</th>
          <th class="text-right" style="width: 15%;">RATE</th>
          <th class="text-right" style="width: 20%;">TOTAL</th>
        </tr>
      </thead>
      <tbody>
        ${items.map((it, idx) => `
          <tr>
            <td colspan="4" class="item-desc">${idx + 1}. ${escHtml(it.name)}</td>
          </tr>
          <tr>
            <td class="item-sub">
              ${escHtml([it.size ? 'Sz: ' + it.size : '', it.color ? 'Clr: ' + it.color : ''].filter(Boolean).join(' | ') || '-')}
            </td>
            <td class="text-center bold">${it.qty}</td>
            <td class="text-right">${escHtml(fmt(it.rate))}</td>
            <td class="text-right bold">${escHtml(fmt(it.total))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div class="divider-dash"></div>

    <table class="summary-table">
      <tr>
        <td>TOTAL ITEMS / QTY:</td>
        <td class="text-right bold">${items.length} items (${totalQty} pcs)</td>
      </tr>
      <tr>
        <td>SUBTOTAL AMOUNT:</td>
        <td class="text-right bold">${escHtml(fmt(transaction.total))}</td>
      </tr>
      <tr class="grand-row">
        <td class="bold">NET PAYABLE:</td>
        <td class="text-right bold">${escHtml(fmt(transaction.total))}</td>
      </tr>
      <tr>
        <td>AMOUNT RECEIVED:</td>
        <td class="text-right bold">${escHtml(fmt(totalPaid))}</td>
      </tr>
      <tr style="font-size: 11px; font-weight: bold;">
        <td>BALANCE DUE:</td>
        <td class="text-right">
          ${dueAmount > 0 ? escHtml(fmt(dueAmount)) + ' (DUE)' : 'Rs 0 (NIL)'}
        </td>
      </tr>
    </table>

    <div class="words-box">
      <div><strong>In Words:</strong> ${escHtml(amountWordsEn)}</div>
      ${effectiveSetup.includeUrduAmount !== false ? `
      <div style="direction: rtl; text-align: right; margin-top: 2px;"><strong>حساب:</strong> ${escHtml(amountWordsUr)}</div>
      ` : ''}
    </div>

    ${relevantPayments.length > 0 ? `
    <div class="payments-box">
      <div class="bold" style="margin-bottom: 2px;">PAYMENT RECEIPTS LOG:</div>
      ${relevantPayments.map((p: CustomerPayment) => `
        <div style="display: flex; justify-content: space-between;">
          <span>• ${escHtml(p.date)} (${escHtml(p.method)}):</span>
          <span class="bold">${escHtml(fmt(p.amount))}</span>
        </div>
        ${p.detail ? `<div style="font-size: 8.5px; padding-left: 8px; color: #333;">Ref: ${escHtml(p.detail)}</div>` : ''}
      `).join('')}
    </div>
    ` : ''}

    <div class="divider-dash"></div>

    ${effectiveSetup.includeSignatures !== false ? `
    <div style="margin-top: 6px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 8.5px; gap: 6px;">
      <div style="width: 47%; text-align: center;">
        <div style="height: ${effectiveSignatureUrl || effectiveStampUrl ? '26px' : '8px'}; display: flex; align-items: flex-end; justify-content: center; gap: 3px; padding-bottom: 2px;">
          ${effectiveSignatureUrl ? `<img src="${escHtml(effectiveSignatureUrl)}" alt="Sign" style="max-height: 24px; max-width: 72px; object-fit: contain; filter: grayscale(100%) contrast(150%);" />` : ''}
          ${effectiveStampUrl ? `<img src="${escHtml(effectiveStampUrl)}" alt="Stamp" style="max-height: 24px; max-width: 36px; object-fit: contain; filter: grayscale(100%) contrast(150%);" />` : ''}
        </div>
        <div style="border-top: 1px dashed #000; padding-top: 2px;">Operator &amp; Seal</div>
      </div>
      <div style="width: 47%; text-align: center;">
        <div style="height: ${effectiveSignatureUrl || effectiveStampUrl || transaction.customerSignature ? '26px' : '8px'}; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 2px;">
          ${transaction.customerSignature ? `<img src="${escHtml(transaction.customerSignature)}" alt="Customer Sign" style="max-height: 24px; max-width: 96px; object-fit: contain; filter: grayscale(100%) contrast(150%);" />` : ''}
        </div>
        <div style="border-top: 1px dashed #000; padding-top: 2px;">Customer Sign</div>
      </div>
    </div>
    ` : ''}

    <div class="text-center" style="margin-top: 6px;">
      ${includeQrCode && qrSvgHtml ? `
      <div class="qr-verification-box ${is58mm ? 'qr-stack' : 'qr-row'}">
        <div class="qr-svg-wrap">${qrSvgHtml}</div>
        <div class="qr-meta">
          <div class="qr-caption">TXN ID: #${escHtml(transaction.id)}</div>
          <div class="qr-subcaption">Scan QR for Order Details</div>
          <div class="qr-link-text">${escHtml(orderDetailsUrl)}</div>
        </div>
      </div>
      ` : ''}
      <div class="footer-note">
        THANK YOU FOR YOUR BUSINESS!<br/>
        Goods once sold cannot be returned without verified gate pass.<br/>
        ${escHtml(effectiveSetup.footerNote || 'FALCON POS & INDUSTRIAL ERP · GUJRAT')}
      </div>
    </div>

    <div class="cut-line">
      - - - - - - - - - [ TEAR HERE ] - - - - - - - - -
    </div>
  </div>
  `;

  const styleCss = `
    @page {
      size: ${rollWidth} auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      width: ${bodyWidth};
      max-width: ${rollWidth};
      margin: 0 auto;
      padding: 5px 4px 10px 4px;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${is58mm ? '9.8px' : '10.8px'};
      line-height: 1.24;
      color: #000;
      background: #FFF;
      font-variant-numeric: tabular-nums;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      ${effectiveSetup.scale && effectiveSetup.scale !== 100 ? `zoom: ${effectiveSetup.scale / 100};` : ''}
      ${effectiveSetup.colorMode === 'monochrome' ? 'filter: grayscale(100%) contrast(125%);' : ''}
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .text-left { text-align: left; }
    .bold { font-weight: bold; }
    .title-large {
      font-size: ${is58mm ? '13px' : '14.5px'};
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      margin-bottom: 1px;
    }
    .sub-title {
      font-size: 8.5px;
      font-weight: bold;
      margin-bottom: 1px;
    }
    .badge-bar {
      font-size: ${is58mm ? '8.5px' : '9.5px'};
      font-weight: 900;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      padding: 2.5px 0;
      margin: 4px 0;
    }
    .meta-table, .items-table, .summary-table {
      width: 100%;
      border-collapse: collapse;
      font-variant-numeric: tabular-nums;
    }
    .meta-table {
      margin-bottom: 4px;
      font-size: ${is58mm ? '9.2px' : '10px'};
    }
    .meta-table td {
      padding: 1px 0;
      vertical-align: top;
    }
    .divider-dash {
      border-bottom: 1px dashed #000;
      margin: 3.5px 0;
    }
    .items-table {
      font-size: ${is58mm ? '9.2px' : '10.2px'};
      margin: 3px 0;
    }
    .items-table th {
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 2.5px 0;
      font-weight: bold;
      font-size: ${is58mm ? '8.8px' : '9.5px'};
    }
    .items-table td {
      padding: 2px 0;
      vertical-align: top;
    }
    .item-desc {
      font-weight: bold;
      padding-top: 2px;
    }
    .item-sub {
      font-size: 8.5px;
      color: #222;
      padding-left: 2px;
    }
    .summary-table {
      font-size: ${is58mm ? '10px' : '10.8px'};
      margin-top: 3px;
    }
    .summary-table td { padding: 1.5px 0; }
    .grand-row {
      font-size: ${is58mm ? '11.5px' : '12.5px'};
      font-weight: 900;
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 3px 0;
    }
    .words-box {
      border: 1px dashed #000;
      padding: 3.5px;
      margin: 5px 0;
      font-size: 8.5px;
      line-height: 1.25;
    }
    .payments-box {
      font-size: 9px;
      margin-top: 4px;
      border-top: 1px dotted #000;
      padding-top: 3px;
    }
    .qr-verification-box {
      border: 1px dashed #000;
      padding: 5px;
      margin: 5px auto;
      background: #fff;
    }
    .qr-row {
      display: flex;
      align-items: center;
      gap: 7px;
      text-align: left;
    }
    .qr-stack {
      text-align: center;
    }
    .qr-svg-wrap {
      display: inline-block;
      padding: 1px;
      background: #fff;
      line-height: 0;
      flex-shrink: 0;
    }
    .qr-svg-wrap svg {
      display: block;
      margin: 0 auto;
    }
    .qr-meta {
      min-width: 0;
      flex: 1;
    }
    .qr-caption {
      font-size: ${is58mm ? '9px' : '9.5px'};
      font-weight: bold;
      margin-top: ${is58mm ? '3px' : '0'};
      letter-spacing: 0.3px;
    }
    .qr-subcaption {
      font-size: 8px;
      margin-top: 1px;
      font-weight: bold;
    }
    .qr-link-text {
      font-size: 6.5px;
      color: #222;
      margin-top: 2px;
      word-break: break-all;
      line-height: 1.15;
    }
    .footer-note {
      font-size: 8px;
      margin-top: 5px;
      line-height: 1.25;
    }
    .cut-line {
      margin-top: 7px;
      border-top: 1px dashed #777;
      text-align: center;
      font-size: 7.5px;
      padding-top: 2px;
    }
    .page-break-before {
      margin-top: 12px;
    }
    .batch-queue-break {
      margin-top: 16px;
      padding-top: 8px;
      border-top: 2px solid #000;
    }
    @media print {
      body {
        width: 100%;
        margin: 0;
        padding: 1.5mm 1mm 5mm 1mm;
      }
      .page-break-before,
      .batch-queue-break {
        margin-top: 0;
        padding-top: 0;
        border-top: none;
        page-break-before: always;
        break-before: page;
      }
    }
  `;

  return {
    copiesHtml: Array.from({ length: copies }, (_, idx) => receiptCopyHtml(idx)).join('\n'),
    escPosText,
    rollWidth,
    bodyWidth,
    is58mm,
    paperSize: is58mm ? '58mm' : '80mm',
    copies,
    styleCss
  };
}

/**
 * Generates plain-text ESC/POS receipt content for a single transaction.
 */
export function getThermalEscPosForTransaction(options: ExportTransactionPdfOptions): string {
  return buildThermalReceiptPayload(options).escPosText;
}

/**
 * Triggers a browser print-friendly layout for an individual transaction,
 * specially optimized for 80mm / 58mm thermal receipt roll printers, and builds
 * a matching ESC/POS command payload for direct Bluetooth printing.
 */
export function printThermalReceiptDocument(options: ExportTransactionPdfOptions) {
  const {
    transaction,
    companyName = 'Falcon Rod Maker',
    autoPrint = false
  } = options;

  const built = buildThermalReceiptPayload(options);

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Receipt #${transaction.id} - ${companyName} (${built.rollWidth})</title>
  <style>${built.styleCss}</style>
</head>
<body>
  ${built.copiesHtml}
</body>
</html>
  `;

  const printerConf = getPrinterSettings();
  recordPrintLog({
    transactionId: transaction.id,
    customerName: transaction.factory || 'Walk-in Cash Order',
    amount: transaction.total,
    paperSize: built.paperSize,
    connectionType: printerConf.connectionType,
    printChannel: autoPrint ? 'auto-sale' : 'preview',
    copies: built.copies
  });

  triggerDirectPrint({
    html: htmlContent,
    title: `Receipt #${transaction.id} — ${companyName}`,
    paperSize: built.paperSize,
    escPosText: built.escPosText,
    autoPrint,
    transactionId: transaction.id,
    customerName: transaction.factory || 'Walk-in Cash Order',
    amount: transaction.total
  });
}

export interface BatchThermalPrintOptions {
  transactions: Transaction[];
  customerPayments: CustomerPayment[];
  companyName: string;
  companyTagline?: string;
  pageSetup?: Partial<PrintPageSetup>;
  autoPrint?: boolean;
  skipLogRecording?: boolean;
  continuousFeed?: boolean;
}

export interface BuiltBatchThermalBundle {
  htmlContent: string;
  combinedEscPos: string;
  rollWidth: string;
  paperSize: '58mm' | '80mm';
  copies: number;
  payloads: BuiltThermalReceiptPayload[];
}

export function buildBatchThermalReceiptBundle(options: BatchThermalPrintOptions): BuiltBatchThermalBundle {
  const {
    transactions,
    customerPayments,
    companyName = 'Falcon Rod Maker',
    companyTagline,
    pageSetup,
    continuousFeed = false
  } = options;

  const payloads = transactions.map(txn =>
    buildThermalReceiptPayload({
      transaction: txn,
      customerPayments,
      companyName,
      companyTagline,
      pageSetup
    })
  );

  const primary = payloads[0];
  const combinedHtmlBody = payloads
    .map((p, idx) =>
      idx === 0
        ? p.copiesHtml
        : `<div class="${continuousFeed ? 'batch-queue-continuous' : 'batch-queue-break'}">${p.copiesHtml}</div>`
    )
    .join('\n');

  const combinedEscPos = payloads
    .map((p, idx) => `--- RECEIPT ${idx + 1}/${transactions.length} (#${transactions[idx].id}) ---\n${p.escPosText}`)
    .join('\n\n================================\n\n');

  const continuousStyle = `
    .batch-queue-continuous {
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1.5px dashed #000;
    }
  `;

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Batch Queue (${transactions.length} Receipts) - ${companyName} (${primary.rollWidth})</title>
  <style>${primary.styleCss}${continuousStyle}</style>
</head>
<body>
  ${combinedHtmlBody}
</body>
</html>
  `;

  return {
    htmlContent,
    combinedEscPos,
    rollWidth: primary.rollWidth,
    paperSize: primary.paperSize,
    copies: primary.copies,
    payloads
  };
}

/**
 * Combines multiple selected transactions into a single automated thermal print queue,
 * logs each receipt to PrintLogManager, and dispatches the combined thermal spooler document.
 */
export function printBatchThermalReceipts(options: BatchThermalPrintOptions) {
  const {
    transactions,
    customerPayments,
    companyName = 'Falcon Rod Maker',
    companyTagline,
    pageSetup,
    autoPrint = true,
    skipLogRecording = false,
    continuousFeed = false
  } = options;

  if (!transactions || transactions.length === 0) return;

  if (transactions.length === 1) {
    printThermalReceiptDocument({
      transaction: transactions[0],
      customerPayments,
      companyName,
      companyTagline,
      pageSetup,
      autoPrint
    });
    return;
  }

  const bundle = buildBatchThermalReceiptBundle({
    transactions,
    customerPayments,
    companyName,
    companyTagline,
    pageSetup,
    continuousFeed
  });

  const batchItems = transactions.map(txn => ({
    transactionId: txn.id,
    customerName: txn.factory || 'Walk-in Cash Order',
    amount: txn.total
  }));

  if (!skipLogRecording) {
    const printerConf = getPrinterSettings();
    transactions.forEach((txn, idx) => {
      recordPrintLog({
        transactionId: txn.id,
        customerName: txn.factory || 'Walk-in Cash Order',
        amount: txn.total,
        paperSize: bundle.payloads[idx].paperSize,
        connectionType: printerConf.connectionType,
        printChannel: autoPrint ? 'auto-sale' : 'preview',
        copies: bundle.payloads[idx].copies
      });
    });
  }

  triggerDirectPrint({
    html: bundle.htmlContent,
    title: `Batch Queue · ${transactions.length} Thermal Receipts — ${companyName}`,
    paperSize: bundle.paperSize,
    escPosText: bundle.combinedEscPos,
    autoPrint,
    batchItems
  });
}

export interface ExportBatchTransactionsPdfOptions {
  batchId: string;
  transactions: Transaction[];
  customerPayments?: CustomerPayment[];
  companyName?: string;
  companyTagline?: string;
  pageSetup?: Partial<PrintPageSetup>;
  customExportConfig?: Partial<ExportDocumentConfig>;
  autoPrint?: boolean;
}

export interface ExportBatchTransactionsPdfResult {
  blob: Blob;
  dataUrl: string;
  fileName: string;
  batchId: string;
  orderCount: number;
  totalUnits: number;
  grossTotal: number;
  totalPaid: number;
  balanceDue: number;
}

function resolveBatchKeyForPdf(txn: Transaction): string {
  if (txn.batchId && txn.batchId.trim()) return txn.batchId.trim().toUpperCase();
  const cleanDate = (txn.date || '').replace(/[^0-9]/g, '').slice(2, 8) || '261025';
  const cleanId = (txn.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0001';
  return `BAT-${cleanDate}-${cleanId}`;
}

function transactionMatchesBatchId(txn: Transaction, targetBatchId: string): boolean {
  const normTarget = (targetBatchId || '').trim().toUpperCase();
  if (!normTarget || normTarget === 'ALL') return true;
  if (resolveBatchKeyForPdf(txn) === normTarget) return true;
  if (txn.batchId && txn.batchId.trim().toUpperCase() === normTarget) return true;
  const itemTokens = (txn.itemBatches || '')
    .split(/[,;]/)
    .map(s => s.trim().toUpperCase())
    .filter(Boolean);
  return itemTokens.includes(normTarget);
}

/**
 * Generates a consolidated multi-page PDF report for all transactions associated with a
 * specific `batchId`, including per-order item breakdowns, SKU rollups, and financial totals.
 */
export function exportBatchConsolidatedTransactionsPDF({
  batchId,
  transactions = [],
  customerPayments = [],
  companyName = 'Falcon Rod Maker',
  companyTagline = 'Industrial Fan Accessories & Workshop ERP · Gujrat, Pakistan',
  pageSetup,
  customExportConfig,
  autoPrint = false
}: ExportBatchTransactionsPdfOptions): ExportBatchTransactionsPdfResult | null {
  const normBatchId = (batchId || '').trim().toUpperCase() || 'ALL';
  const matchedTxns = transactions.filter(txn => transactionMatchesBatchId(txn, normBatchId));

  if (matchedTxns.length === 0) {
    return null;
  }

  const globalExportCfg = getSavedExportConfig();
  const exportCfg: ExportDocumentConfig = {
    ...globalExportCfg,
    ...customExportConfig
  };

  const effectiveSetup = { ...getEffectivePageSetup(), ...pageSetup };
  const effectiveOrientation =
    (exportCfg.orientation || effectiveSetup.orientation) === 'landscape' ? 'landscape' : 'portrait';

  let effectiveFormat: string | [number, number] = 'a4';
  const paper = (exportCfg.paperSize || effectiveSetup.paperSize) as string;
  if (paper === 'letter') effectiveFormat = 'letter';
  else if (paper === 'legal') effectiveFormat = 'legal';
  else if (paper === 'a5') effectiveFormat = 'a5';
  else if (paper === 'b5') effectiveFormat = 'b5';
  else if (effectiveSetup.paperSize === 'custom' && effectiveSetup.customWidthMm && effectiveSetup.customHeightMm) {
    effectiveFormat = [effectiveSetup.customWidthMm, effectiveSetup.customHeightMm];
  }

  const doc = new jsPDF({
    orientation: effectiveOrientation,
    unit: 'mm',
    format: effectiveFormat
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 13;
  const contentWidth = pageWidth - margin * 2;

  const font =
    exportCfg.fontFamily === 'times'
      ? 'times'
      : exportCfg.fontFamily === 'courier'
      ? 'courier'
      : 'helvetica';
  const [hBgR, hBgG, hBgB] = hexToRgb(exportCfg.headerBgColor || '#1c1f22');
  const [hTxtR, hTxtG, hTxtB] = hexToRgb(exportCfg.headerTextColor || '#f5b700');
  const [hSubR, hSubG, hSubB] = hexToRgb(exportCfg.headerSubtitleColor || '#cbd5e1');
  const [accR, accG, accB] = hexToRgb(exportCfg.accentColor || '#f5b700');

  let grossTotal = 0;
  let totalPaid = 0;
  let totalUnits = 0;
  let gateVerifiedCount = 0;
  let paidOrderCount = 0;

  const skuRollupMap = new Map<
    string,
    { name: string; size: string; color: string; qty: number; total: number }
  >();

  const enrichedOrders = matchedTxns.map(txn => {
    const relevantPayments = customerPayments.filter(p => p.txnId === txn.id);
    const paymentsSum = relevantPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const txnPaid = txn.paid ? Number(txn.total) || 0 : Math.min(Number(txn.total) || 0, paymentsSum);
    const txnDue = Math.max(0, (Number(txn.total) || 0) - txnPaid);
    const isGateVerified = Boolean(
      txn.gatePassVerified || txn.gatePass?.verified || txn.gateSequenceNo || txn.gatePass
    );
    const items = parseTransactionItems(txn);
    const orderUnits = items.reduce((s, it) => s + (Number(it.qty) || 0), 0) || Number(txn.itemCount) || 0;

    grossTotal += Number(txn.total) || 0;
    totalPaid += txnPaid;
    totalUnits += orderUnits;
    if (isGateVerified) gateVerifiedCount += 1;
    if (txnDue <= 0) paidOrderCount += 1;

    items.forEach(it => {
      const skuKey = `${it.name.toLowerCase()}|${(it.size || '-').toLowerCase()}|${(it.color || '-').toLowerCase()}`;
      const existing = skuRollupMap.get(skuKey);
      if (existing) {
        existing.qty += Number(it.qty) || 0;
        existing.total += Number(it.total) || 0;
      } else {
        skuRollupMap.set(skuKey, {
          name: it.name,
          size: it.size || '-',
          color: it.color || '-',
          qty: Number(it.qty) || 0,
          total: Number(it.total) || 0
        });
      }
    });

    return {
      txn,
      items,
      orderUnits,
      txnPaid,
      txnDue,
      isGateVerified
    };
  });

  const balanceDue = Math.max(0, grossTotal - totalPaid);
  const skuRollups = Array.from(skuRollupMap.values()).sort((a, b) => b.total - a.total);
  const reportDateLabel = new Date().toLocaleDateString('en-GB');

  const drawPageChrome = (pageNum: number) => {
    if (exportCfg.showAccentBar !== false) {
      doc.setFillColor(accR, accG, accB);
      doc.rect(0, 0, pageWidth, 4.5, 'F');
      doc.setFillColor(hBgR, hBgG, hBgB);
      for (let x = 0; x < pageWidth; x += 12) {
        doc.triangle(x, 0, x + 6, 0, x + 3, 4.5, 'F');
      }
    }

    doc.setFillColor(28, 31, 34);
    doc.rect(0, pageHeight - 7, pageWidth, 7, 'F');
    doc.setTextColor(245, 183, 0);
    doc.setFontSize(6.5);
    doc.setFont(font, 'bold');
    doc.text(
      `FALCON ROD MAKER · CONSOLIDATED BATCH REPORT (${normBatchId}) · PAGE ${pageNum}`,
      pageWidth / 2,
      pageHeight - 2.5,
      { align: 'center' }
    );
  };

  let pageNumber = 1;
  drawPageChrome(pageNumber);

  const ensureSpace = (neededMm: number, yRef: number): number => {
    if (yRef + neededMm <= pageHeight - 14) return yRef;
    doc.addPage();
    pageNumber += 1;
    drawPageChrome(pageNumber);
    return 12;
  };

  // Main Header Block
  doc.setFillColor(hBgR, hBgG, hBgB);
  doc.rect(margin, 8.5, contentWidth, 24, 'F');

  if (exportCfg.showLogo !== false) {
    drawJsPdfFalconLogo(doc, margin + 3, 10.5, 19.5, 19.5);
  }

  doc.setTextColor(hTxtR, hTxtG, hTxtB);
  doc.setFontSize(14);
  doc.setFont(font, 'bold');
  doc.text((companyName || exportCfg.companyName || 'FALCON ROD MAKER').toUpperCase(), margin + 26, 17);

  doc.setTextColor(hSubR, hSubG, hSubB);
  doc.setFontSize(8);
  doc.setFont(font, 'normal');
  doc.text(companyTagline || exportCfg.subtitle || 'Industrial Fan Accessories & Workshop ERP · Gujrat', margin + 26, 22.5);
  doc.text('Consolidated Batch Production Transactions & Item Breakdown Report', margin + 26, 27.5);

  const badgeW = 58;
  doc.setFillColor(44, 49, 54);
  doc.roundedRect(pageWidth - margin - badgeW - 3, 11.5, badgeW, 18, 2, 2, 'F');
  doc.setTextColor(245, 183, 0);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(
    normBatchId === 'ALL' ? 'ALL BATCHES REPORT' : `BATCH: ${normBatchId.slice(0, 20)}`,
    pageWidth - margin - badgeW,
    18
  );
  doc.setTextColor(233, 231, 226);
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`GENERATED: ${reportDateLabel}`, pageWidth - margin - badgeW, 24.5);

  // Batch Summary Strip
  let y = 37;
  const colW = (contentWidth - 9) / 4;
  const kpiCards = [
    { label: 'TOTAL ORDERS', val: `${matchedTxns.length} (${paidOrderCount} Paid)` },
    { label: 'TOTAL QUANTITY', val: `${totalUnits.toLocaleString()} pcs (${gateVerifiedCount} GP)` },
    { label: 'GROSS BATCH VALUE', val: fmt(grossTotal) },
    { label: 'COLLECTED / DUE', val: `${fmt(totalPaid)} / ${fmt(balanceDue)}` }
  ];

  kpiCards.forEach((card, idx) => {
    const cx = margin + idx * (colW + 3);
    doc.setFillColor(246, 246, 248);
    doc.roundedRect(cx, y, colW, 15, 1.5, 1.5, 'F');
    doc.setDrawColor(218, 222, 226);
    doc.roundedRect(cx, y, colW, 15, 1.5, 1.5, 'S');
    doc.setFontSize(6.8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(107, 114, 120);
    doc.text(card.label, cx + 3, y + 5.2);
    doc.setFontSize(8.8);
    doc.setTextColor(28, 31, 34);
    doc.text(card.val, cx + 3, y + 11.5);
  });

  y += 20;

  // Per-Order Breakdown Section
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(28, 31, 34);
  doc.text(`ASSOCIATED TRANSACTIONS & LINE-ITEM BREAKDOWNS (${matchedTxns.length})`, margin, y);
  y += 4;

  const colItemX = margin + 4;
  const colSpecX = margin + contentWidth * 0.44;
  const colLotX = margin + contentWidth * 0.62;
  const colQtyX = margin + contentWidth * 0.77;
  const colRateX = margin + contentWidth * 0.87;
  const colTotX = pageWidth - margin - 3;

  enrichedOrders.forEach(order => {
    const { txn, items, txnPaid, txnDue, isGateVerified } = order;
    y = ensureSpace(20, y);

    // Order Subheader Banner
    doc.setFillColor(44, 49, 54);
    doc.rect(margin, y, contentWidth, 7.5, 'F');
    doc.setTextColor(245, 183, 0);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    const orderTitle = `Order #${txn.id}  ·  ${txn.date}  ·  ${txn.factory || 'Walk-in Customer'}`;
    doc.text(orderTitle.slice(0, 62), margin + 3, y + 5);

    doc.setTextColor(235, 237, 240);
    doc.setFontSize(7.5);
    const statusText = `${txnDue <= 0 ? 'PAID' : txnPaid > 0 ? 'PARTIAL' : 'DUE'}${
      isGateVerified ? ` · GP ${txn.gateSequenceNo || 'OK'}` : ''
    }  |  Total: ${fmt(txn.total)}`;
    doc.text(statusText, pageWidth - margin - 3, y + 5, { align: 'right' });
    y += 7.5;

    // Column mini-header
    doc.setFillColor(238, 240, 243);
    doc.rect(margin, y, contentWidth, 5.5, 'F');
    doc.setTextColor(80, 86, 94);
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'bold');
    doc.text('PRODUCT / ITEM', colItemX, y + 3.8);
    doc.text('SIZE / COLOR', colSpecX, y + 3.8);
    doc.text('LINE BATCH / TRK', colLotX, y + 3.8);
    doc.text('QTY', colQtyX, y + 3.8, { align: 'right' });
    doc.text('RATE', colRateX, y + 3.8, { align: 'right' });
    doc.text('AMOUNT', colTotX, y + 3.8, { align: 'right' });
    y += 5.5;

    items.forEach((item, idx) => {
      y = ensureSpace(7, y);
      if (idx % 2 === 1) {
        doc.setFillColor(250, 250, 252);
        doc.rect(margin, y, contentWidth, 6, 'F');
      }
      doc.setDrawColor(232, 234, 237);
      doc.line(margin, y + 6, margin + contentWidth, y + 6);

      doc.setTextColor(34, 38, 42);
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'normal');
      doc.text(`${idx + 1}. ${String(item.name).slice(0, 32)}`, colItemX, y + 4.2);

      const specStr = [item.size, item.color].filter(Boolean).join(' / ') || '-';
      doc.text(specStr.slice(0, 18), colSpecX, y + 4.2);

      const lotStr = item.batchId || txn.batchId || resolveBatchKeyForPdf(txn);
      doc.setTextColor(107, 114, 120);
      doc.text(lotStr.slice(0, 18), colLotX, y + 4.2);

      doc.setTextColor(34, 38, 42);
      doc.text(`${item.qty}`, colQtyX, y + 4.2, { align: 'right' });
      doc.text(fmt(item.rate), colRateX, y + 4.2, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(fmt(item.total), colTotX, y + 4.2, { align: 'right' });
      y += 6;
    });

    y += 3.5;
  });

  // Consolidated Item Breakdown Rollup Section
  if (skuRollups.length > 0) {
    y = ensureSpace(24, y);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(28, 31, 34);
    doc.text(`CONSOLIDATED ITEM BREAKDOWN TOTALS (${skuRollups.length} SPECIFICATIONS)`, margin, y);
    y += 4;

    doc.setFillColor(44, 49, 54);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setTextColor(245, 183, 0);
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    doc.text('#', margin + 3, y + 4.5);
    doc.text('SPECIFICATION', margin + 10, y + 4.5);
    doc.text('SIZE', colSpecX, y + 4.5);
    doc.text('COLOR', colLotX, y + 4.5);
    doc.text('TOTAL PCS', colQtyX, y + 4.5, { align: 'right' });
    doc.text('AVG RATE', colRateX, y + 4.5, { align: 'right' });
    doc.text('TOTAL VALUE', colTotX, y + 4.5, { align: 'right' });
    y += 6.5;

    skuRollups.forEach((sku, idx) => {
      y = ensureSpace(6.5, y);
      if (idx % 2 === 1) {
        doc.setFillColor(248, 249, 250);
        doc.rect(margin, y, contentWidth, 6, 'F');
      }
      doc.setDrawColor(230, 233, 236);
      doc.line(margin, y + 6, margin + contentWidth, y + 6);

      const avgRate = sku.qty > 0 ? sku.total / sku.qty : 0;
      doc.setTextColor(34, 38, 42);
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'normal');
      doc.text(String(idx + 1), margin + 3, y + 4.2);
      doc.text(sku.name.slice(0, 34), margin + 10, y + 4.2);
      doc.text(sku.size.slice(0, 14), colSpecX, y + 4.2);
      doc.text(sku.color.slice(0, 14), colLotX, y + 4.2);
      doc.setFont('helvetica', 'bold');
      doc.text(sku.qty.toLocaleString(), colQtyX, y + 4.2, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.text(fmt(avgRate), colRateX, y + 4.2, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(fmt(sku.total), colTotX, y + 4.2, { align: 'right' });
      y += 6;
    });
    y += 5;
  }

  // Grand Totals, QR Verification & Signature/Stamp Block
  y = ensureSpace(52, y);
  const summaryWidth = 76;
  const summaryX = pageWidth - margin - summaryWidth;
  const wordsWidth = summaryX - margin - 5;

  doc.setFillColor(250, 250, 252);
  doc.roundedRect(margin, y, wordsWidth, 28, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(margin, y, wordsWidth, 28, 2, 2, 'S');
  doc.setFontSize(7);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(107, 114, 120);
  doc.text('CONSOLIDATED AMOUNT IN WORDS:', margin + 3.5, y + 5.5);
  doc.setFontSize(7.6);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(34, 38, 42);
  const wrappedEn = doc.splitTextToSize(amountInWordsEnglish(grossTotal), wordsWidth - 7);
  doc.text(wrappedEn.slice(0, 2), margin + 3.5, y + 10.5);
  const batchUrduImg = renderUrduTextPngForPdf(amountInWordsUrdu(grossTotal), Math.max(40, wordsWidth - 7), 18);
  if (batchUrduImg) {
    try {
      doc.addImage(batchUrduImg.dataUrl, 'PNG', margin + 3.5, y + 18, batchUrduImg.widthMm, Math.min(8.5, batchUrduImg.heightMm));
    } catch (_) {}
  }

  doc.setFillColor(245, 245, 247);
  doc.roundedRect(summaryX, y, summaryWidth, 28, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(summaryX, y, summaryWidth, 28, 2, 2, 'S');

  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 120);
  doc.setFont('helvetica', 'normal');
  doc.text(`Total Batch Orders (${matchedTxns.length}):`, summaryX + 3.5, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(34, 38, 42);
  doc.text(`${totalUnits.toLocaleString()} pcs`, summaryX + summaryWidth - 3.5, y + 6, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(107, 114, 120);
  doc.text('Gross Batch Total:', summaryX + 3.5, y + 12.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(34, 38, 42);
  doc.text(fmt(grossTotal), summaryX + summaryWidth - 3.5, y + 12.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(107, 114, 120);
  doc.text('Collected / Paid:', summaryX + 3.5, y + 18.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(46, 125, 50);
  doc.text(fmt(totalPaid), summaryX + summaryWidth - 3.5, y + 18.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(balanceDue > 0 ? 198 : 46, balanceDue > 0 ? 40 : 125, balanceDue > 0 ? 40 : 50);
  doc.text('Balance Due:', summaryX + 3.5, y + 24.5);
  doc.text(fmt(balanceDue), summaryX + summaryWidth - 3.5, y + 24.5, { align: 'right' });

  y += 31;
  y = ensureSpace(24, y);
  const savedBatchAssets = getSavedSignatureAssets();
  const batchPrimaryOrderId = matchedTxns[0]?.id || normBatchId;
  const batchVerifyUrl = buildOrderDetailsUrl(batchPrimaryOrderId);

  if (exportCfg.showQrCode !== false) {
    drawQrOnJsPdf(doc, batchVerifyUrl, margin, y, 16, 2);
    doc.setFontSize(6.5);
    doc.setTextColor(107, 114, 120);
    doc.setFont('helvetica', 'bold');
    doc.text(`BATCH QR: ${normBatchId}`, margin + 18.5, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.text(`Primary Ref #${batchPrimaryOrderId}`, margin + 18.5, y + 10);
  }

  if (savedBatchAssets.signatureUrl || savedBatchAssets.stampUrl || exportCfg.showSignatureLine !== false) {
    const authRightX = pageWidth - margin;
    if (exportCfg.showOfficialStamp !== false) {
      const stampReady = getPdfReadySignatureAsset(savedBatchAssets.stampUrl);
      if (stampReady) {
        drawJsPdfImageContained(doc, stampReady.src, stampReady.fmt, authRightX - 72, y - 1, 16, 16);
      }
    }
    const sigReady = getPdfReadySignatureAsset(savedBatchAssets.signatureUrl);
    if (sigReady) {
      drawJsPdfImageContained(doc, sigReady.src, sigReady.fmt, authRightX - 50, y, 44, 14);
    }
    doc.setDrawColor(148, 163, 184);
    doc.line(authRightX - 52, y + 15, authRightX, y + 15);
    doc.setFontSize(6.5);
    doc.setTextColor(107, 114, 120);
    doc.text('Authorized Signature & Official Stamp', authRightX - 26, y + 18.5, { align: 'center' });
  }

  const safeBatchSlug = normBatchId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `Batch_Report_${safeBatchSlug}.pdf`;
  const pdfBlob = doc.output('blob');
  const pdfDataUrl = doc.output('datauristring');

  triggerUniversalDownload({
    fileName,
    content: pdfBlob,
    dataUrl: pdfDataUrl,
    mimeType: 'application/pdf',
    format: 'pdf',
    title: `Batch Report — ${normBatchId}`
  });

  recordExport({
    title: `Consolidated Batch Report — ${normBatchId} (PDF)`,
    category: 'report',
    format: 'pdf',
    fileName,
    fileSize: `~${Math.max(85, Math.round(pdfBlob.size / 1024))} KB`,
    dataUrl: pdfDataUrl,
    description: `Consolidated PDF report for batch ${normBatchId} covering ${matchedTxns.length} orders (${totalUnits.toLocaleString()} pcs). Gross Total: ${fmt(grossTotal)}.`,
    recordCount: matchedTxns.length,
    totalAmount: grossTotal
  });

  if (autoPrint) {
    const printStyles = calculatePrintPageStyles(effectiveSetup);
    const printableHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Batch Report ${normBatchId} - ${companyName}</title>
  <style>
    ${printStyles.pageRuleCss}
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0 auto; padding: 14px; width: ${printStyles.bodyWidthCss}; max-width: 100%; font-family: 'IBM Plex Sans', Arial, sans-serif; color: #1C1F22; background: #fff; font-size: 11.5px; }
    .header { background: #1C1F22; color: #E9E7E2; padding: 14px 18px; border-radius: 6px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-top: 4px solid #F5B700; }
    .title { font-size: 18px; font-weight: 700; color: #F5B700; margin: 0; }
    .sub { font-size: 10px; color: #CBD5E1; margin-top: 2px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { background: #F6F6F8; border: 1px solid #DCDFE3; border-radius: 5px; padding: 8px 10px; }
    .kpi-label { font-size: 9px; font-weight: 700; color: #6B7278; text-transform: uppercase; }
    .kpi-val { font-size: 13px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .order-head { background: #2C3136; color: #F5B700; padding: 6px 10px; font-weight: 700; font-size: 11px; display: flex; justify-content: space-between; margin-top: 10px; border-radius: 4px 4px 0 0; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-variant-numeric: tabular-nums; }
    th, td { border: 1px solid #DCDFE3; padding: 5px 8px; text-align: left; font-size: 10.5px; }
    th { background: #EEF0F3; color: #4A5257; font-size: 9.5px; text-transform: uppercase; }
    .num { text-align: right; }
    .totals-box { display: flex; justify-content: space-between; gap: 12px; margin-top: 14px; background: #F6F6F8; border: 1px solid #DCDFE3; border-radius: 6px; padding: 10px 14px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">${escHtml((companyName || 'Falcon Rod Maker').toUpperCase())}</h1>
      <div class="sub">Consolidated Production Batch Report · ${escHtml(companyTagline)}</div>
    </div>
    <div style="text-align:right;">
      <div style="font-weight:700;color:#F5B700;font-size:13px;">BATCH: ${escHtml(normBatchId)}</div>
      <div style="font-size:10px;color:#CBD5E1;">Generated: ${escHtml(reportDateLabel)}</div>
    </div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Orders</div><div class="kpi-val">${matchedTxns.length} (${paidOrderCount} Paid)</div></div>
    <div class="kpi"><div class="kpi-label">Total Units</div><div class="kpi-val">${totalUnits.toLocaleString()} pcs</div></div>
    <div class="kpi"><div class="kpi-label">Gross Batch Total</div><div class="kpi-val">${escHtml(fmt(grossTotal))}</div></div>
    <div class="kpi"><div class="kpi-label">Collected / Due</div><div class="kpi-val">${escHtml(fmt(totalPaid))} / ${escHtml(fmt(balanceDue))}</div></div>
  </div>
  ${enrichedOrders
    .map(
      o => `
    <div class="order-head">
      <span>Order #${escHtml(o.txn.id)} · ${escHtml(o.txn.date)} · ${escHtml(o.txn.factory || 'Walk-in Customer')}</span>
      <span>${o.txnDue <= 0 ? 'PAID' : o.txnPaid > 0 ? 'PARTIAL' : 'DUE'} | ${escHtml(fmt(o.txn.total))}</span>
    </div>
    <table>
      <thead>
        <tr>
          <th>Item / Product</th>
          <th>Size / Color</th>
          <th>Line Batch</th>
          <th class="num">Qty</th>
          <th class="num">Rate</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${o.items
          .map(
            it => `
          <tr>
            <td><strong>${escHtml(it.name)}</strong></td>
            <td>${escHtml([it.size, it.color].filter(Boolean).join(' / ') || '-')}</td>
            <td>${escHtml(it.batchId || o.txn.batchId || resolveBatchKeyForPdf(o.txn))}</td>
            <td class="num">${it.qty}</td>
            <td class="num">${escHtml(fmt(it.rate))}</td>
            <td class="num"><strong>${escHtml(fmt(it.total))}</strong></td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `
    )
    .join('')}
  ${
    skuRollups.length > 0
      ? `
    <h3 style="margin:14px 0 6px 0;font-size:12px;text-transform:uppercase;">Consolidated Item Breakdown Totals</h3>
    <table>
      <thead>
        <tr>
          <th>Specification</th>
          <th>Size</th>
          <th>Color</th>
          <th class="num">Total Pcs</th>
          <th class="num">Avg Rate</th>
          <th class="num">Total Value</th>
        </tr>
      </thead>
      <tbody>
        ${skuRollups
          .map(
            s => `
          <tr>
            <td><strong>${escHtml(s.name)}</strong></td>
            <td>${escHtml(s.size)}</td>
            <td>${escHtml(s.color)}</td>
            <td class="num"><strong>${s.qty.toLocaleString()}</strong></td>
            <td class="num">${escHtml(fmt(s.qty > 0 ? s.total / s.qty : 0))}</td>
            <td class="num"><strong>${escHtml(fmt(s.total))}</strong></td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `
      : ''
  }
  <div class="totals-box">
    <div>
      <div style="font-size:9px;font-weight:700;color:#6B7278;">AMOUNT IN WORDS</div>
      <div style="font-weight:600;margin-top:3px;">${escHtml(amountInWordsEnglish(grossTotal))}</div>
      <div style="direction:rtl;margin-top:3px;">${escHtml(amountInWordsUrdu(grossTotal))}</div>
    </div>
    <div style="text-align:right;font-variant-numeric:tabular-nums;">
      <div>Gross Total: <strong>${escHtml(fmt(grossTotal))}</strong></div>
      <div style="color:#2E7D32;">Collected: <strong>${escHtml(fmt(totalPaid))}</strong></div>
      <div style="color:${balanceDue > 0 ? '#C62828' : '#2E7D32'};font-size:13px;">Balance Due: <strong>${escHtml(fmt(balanceDue))}</strong></div>
    </div>
  </div>
  <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:14px;padding-top:10px;border-top:1px solid #DCDFE3;">
    <div>${exportCfg.showQrCode !== false ? generateQrSvg(batchVerifyUrl, 64, 2) : ''}</div>
    <div style="text-align:center;min-width:190px;">
      <div style="height:40px;display:flex;align-items:flex-end;justify-content:center;gap:8px;padding-bottom:3px;">
        ${savedBatchAssets.signatureUrl ? `<img src="${escHtml(savedBatchAssets.signatureUrl)}" alt="Signature" style="max-height:38px;object-fit:contain;" />` : ''}
        ${savedBatchAssets.stampUrl ? `<img src="${escHtml(savedBatchAssets.stampUrl)}" alt="Stamp" style="max-height:38px;object-fit:contain;" />` : ''}
      </div>
      <div style="border-top:1px dashed #9AA0A6;padding-top:4px;font-size:10px;color:#6B7278;">Authorized Signature &amp; Official Seal</div>
    </div>
  </div>
</body>
</html>
    `;

    triggerDirectPrint({
      html: printableHtml,
      title: `Batch Report — ${normBatchId}`,
      paperSize: effectiveSetup.paperSize,
      autoPrint: true
    });
  }

  return {
    blob: pdfBlob,
    dataUrl: pdfDataUrl,
    fileName,
    batchId: normBatchId,
    orderCount: matchedTxns.length,
    totalUnits,
    grossTotal,
    totalPaid,
    balanceDue
  };
}

