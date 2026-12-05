import { jsPDF } from 'jspdf';
import { Transaction, CustomerPayment, PrintPageSetup, ExportDocumentConfig } from '../types';
import { fmt, escHtml, amountInWordsEnglish, amountInWordsUrdu } from './helpers';
import { FALCON_LOGO_WHITE_BG_PNG } from './logoData';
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
 */
export function exportSingleTransactionPDF({
  transaction,
  customerPayments,
  companyName = 'Falcon Rod Maker',
  companyTagline = 'Industrial Fan Accessories & Workshop ERP · Gujrat, Pakistan',
  pageSetup,
  customExportConfig
}: ExportTransactionPdfOptions) {
  const globalExportCfg = getSavedExportConfig();
  const exportCfg: ExportDocumentConfig = {
    ...globalExportCfg,
    ...customExportConfig
  };

  const effectiveSetup = { ...getEffectivePageSetup(), ...pageSetup };
  const effectiveOrientation = (exportCfg.orientation || effectiveSetup.orientation) === 'landscape' ? 'landscape' : 'portrait';
  
  let effectiveFormat: string | [number, number] = 'a4';
  const paper = (exportCfg.paperSize || effectiveSetup.paperSize) as string;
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
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const font = exportCfg.fontFamily === 'times' ? 'times' : exportCfg.fontFamily === 'courier' ? 'courier' : 'helvetica';
  const [hBgR, hBgG, hBgB] = hexToRgb(exportCfg.headerBgColor || '#1c1f22');
  const [hTxtR, hTxtG, hTxtB] = hexToRgb(exportCfg.headerTextColor || '#f5b700');
  const [hSubR, hSubG, hSubB] = hexToRgb(exportCfg.headerSubtitleColor || '#cbd5e1');
  const [accR, accG, accB] = hexToRgb(exportCfg.accentColor || '#f5b700');

  const relevantPayments = customerPayments.filter(p => p.txnId === transaction.id);
  const paymentsSum = relevantPayments.reduce((s, p) => s + p.amount, 0);
  const totalPaid = transaction.paid ? Math.max(paymentsSum, transaction.total) : Math.min(paymentsSum, transaction.total);
  const dueAmount = Math.max(0, transaction.total - totalPaid);
  const isPaid = dueAmount <= 0;
  const isPartial = totalPaid > 0 && dueAmount > 0;
  const statusLabel = isPaid ? 'PAID / COMPLETED' : isPartial ? 'PARTIAL PAYMENT' : 'UNPAID / ON CREDIT';

  const items = parseTransactionItems(transaction);

  // 1. Top Industrial Accent Band (Hazard Bar)
  if (exportCfg.showAccentBar !== false) {
    doc.setFillColor(accR, accG, accB);
    doc.rect(0, 0, pageWidth, 5, 'F');
    doc.setFillColor(hBgR, hBgG, hBgB);
    for (let x = 0; x < pageWidth; x += 12) {
      doc.triangle(x, 0, x + 6, 0, x + 3, 5, 'F');
    }
  }

  // 2. Main Header Block
  doc.setFillColor(hBgR, hBgG, hBgB);
  doc.rect(margin, 10, contentWidth, 26, 'F');

  // Embed authentic logo image in header
  if (exportCfg.showLogo !== false) {
    try {
      doc.addImage(FALCON_LOGO_WHITE_BG_PNG, 'PNG', margin + 3, 12, 21, 21);
    } catch (_) {}
  }

  doc.setTextColor(hTxtR, hTxtG, hTxtB);
  doc.setFontSize(15);
  doc.setFont(font, 'bold');
  doc.text((companyName || exportCfg.companyName || 'FALCON ROD MAKER').toUpperCase(), margin + 29, 19);

  doc.setTextColor(hSubR, hSubG, hSubB);
  doc.setFontSize(8.5);
  doc.setFont(font, 'normal');
  doc.text(companyTagline || exportCfg.subtitle || 'Industrial Fan Accessories & Workshop ERP · Gujrat, Pakistan', margin + 29, 25);
  doc.text('Authorized Workshop POS & Goods Dispatch Ledger', margin + 29, 30);

  // Invoice Number Badge in Header
  doc.setFillColor(44, 49, 54);
  doc.roundedRect(pageWidth - margin - 52, 14, 46, 18, 2, 2, 'F');
  doc.setTextColor(245, 183, 0);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(`INVOICE #${transaction.id}`, pageWidth - margin - 49, 21);
  doc.setTextColor(233, 231, 226);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(`DATE: ${transaction.date}`, pageWidth - margin - 49, 28);

  // 3. Metadata Grid
  let y = 43;
  doc.setFillColor(245, 245, 247);
  doc.roundedRect(margin, y, contentWidth, 25, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(margin, y, contentWidth, 25, 2, 2, 'S');

  // Customer column
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 120);
  doc.setFont('helvetica', 'bold');
  doc.text('BILLED CUSTOMER / FACTORY:', margin + 4, y + 6);
  doc.setFontSize(10);
  doc.setTextColor(34, 38, 42);
  doc.text(transaction.factory || 'Walk-in Counter Customer', margin + 4, y + 13);

  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 120);
  doc.text(`Time: ${transaction.time || '--:--'}  |  Order Status: ${transaction.confirmed ? 'Confirmed' : 'Pending'}`, margin + 4, y + 20);

  // Status column
  const statusX = pageWidth - margin - 60;
  doc.setFontSize(7.5);
  doc.text('PAYMENT STATUS:', statusX, y + 6);

  if (isPaid) {
    doc.setFillColor(76, 154, 90); // Green
    doc.setTextColor(255, 255, 255);
  } else if (isPartial) {
    doc.setFillColor(245, 183, 0); // Yellow/Amber
    doc.setTextColor(28, 31, 34);
  } else {
    doc.setFillColor(209, 67, 67); // Red
    doc.setTextColor(255, 255, 255);
  }
  doc.roundedRect(statusX, y + 8, 54, 8, 1.5, 1.5, 'F');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.text(statusLabel, statusX + 4, y + 13.5);

  doc.setTextColor(107, 114, 120);
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Payment Method: ${transaction.method || 'Standard Account'}`, statusX, y + 21);

  // 4. Line Items Table Header
  y = 75;
  doc.setFillColor(44, 49, 54);
  doc.rect(margin, y, contentWidth, 8, 'F');
  doc.setTextColor(245, 183, 0);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');

  const colX = {
    num: margin + 4,
    name: margin + 14,
    size: margin + 85,
    color: margin + 105,
    qty: margin + 125,
    rate: margin + 143,
    total: margin + 163
  };

  doc.text('#', colX.num, y + 5.5);
  doc.text('PRODUCT SPECIFICATION', colX.name, y + 5.5);
  doc.text('SIZE', colX.size, y + 5.5);
  doc.text('COLOR', colX.color, y + 5.5);
  doc.text('QTY', colX.qty, y + 5.5);
  doc.text('RATE (RS)', colX.rate, y + 5.5);
  doc.text('TOTAL (RS)', colX.total, y + 5.5);

  // 5. Line Items Rows
  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(34, 38, 42);

  items.forEach((item, index) => {
    if (index % 2 === 1) {
      doc.setFillColor(248, 249, 250);
      doc.rect(margin, y, contentWidth, 7, 'F');
    }
    doc.setDrawColor(230, 233, 236);
    doc.line(margin, y + 7, margin + contentWidth, y + 7);

    doc.text(String(index + 1), colX.num, y + 5);
    doc.text(String(item.name).slice(0, 36), colX.name, y + 5);
    doc.text(String(item.size || '-').slice(0, 10), colX.size, y + 5);
    doc.text(String(item.color || '-').slice(0, 10), colX.color, y + 5);
    doc.text(String(item.qty), colX.qty, y + 5);
    doc.text(fmt(item.rate), colX.rate, y + 5);
    doc.setFont('helvetica', 'bold');
    doc.text(fmt(item.total), colX.total, y + 5);
    doc.setFont('helvetica', 'normal');

    y += 7.5;
  });

  // 6. Summary & Financial Totals Box
  y += 4;
  const summaryWidth = 75;
  const summaryX = pageWidth - margin - summaryWidth;

  doc.setFillColor(245, 245, 247);
  doc.roundedRect(summaryX, y, summaryWidth, 34, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(summaryX, y, summaryWidth, 34, 2, 2, 'S');

  doc.setFontSize(8);
  doc.setTextColor(107, 114, 120);
  doc.text('Order Gross Total:', summaryX + 4, y + 7);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(34, 38, 42);
  doc.text(fmt(transaction.total), summaryX + summaryWidth - 4, y + 7, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(107, 114, 120);
  doc.text('Amount Received:', summaryX + 4, y + 15);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(76, 154, 90);
  doc.text(fmt(totalPaid), summaryX + summaryWidth - 4, y + 15, { align: 'right' });

  doc.setDrawColor(200, 203, 207);
  doc.line(summaryX + 4, y + 19, summaryX + summaryWidth - 4, y + 19);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(dueAmount > 0 ? 209 : 76, dueAmount > 0 ? 67 : 154, dueAmount > 0 ? 67 : 90);
  doc.setFontSize(9);
  doc.text('Balance Due:', summaryX + 4, y + 27);
  doc.text(fmt(dueAmount), summaryX + summaryWidth - 4, y + 27, { align: 'right' });

  // Amount in words (Left side of summary)
  const wordsWidth = summaryX - margin - 6;
  doc.setFillColor(252, 252, 253);
  doc.roundedRect(margin, y, wordsWidth, 34, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(margin, y, wordsWidth, 34, 2, 2, 'S');

  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 120);
  doc.setFont('helvetica', 'bold');
  doc.text('AMOUNT IN WORDS (ENGLISH):', margin + 4, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(34, 38, 42);
  doc.setFontSize(8);
  const enWords = doc.splitTextToSize(amountInWordsEnglish(transaction.total), wordsWidth - 8);
  doc.text(enWords, margin + 4, y + 13);

  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 120);
  doc.setFont('helvetica', 'bold');
  doc.text('AMOUNT IN WORDS (URDU):', margin + 4, y + 23);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(amountInWordsUrdu(transaction.total), margin + 4, y + 29);

  // 7. Payment History Log (if any)
  y += 40;
  if (relevantPayments.length > 0 && y < pageHeight - 55) {
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(34, 38, 42);
    doc.text('RECORDED CUSTOMER PAYMENTS:', margin, y);
    y += 4;

    relevantPayments.slice(0, 3).forEach(p => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(107, 114, 120);
      doc.text(`• ${p.date} (${p.time}) - ${p.method}: ${fmt(p.amount)} [${p.detail || 'Received'}]`, margin + 2, y);
      y += 5;
    });
    y += 2;
  }

  // 8. Signatures and Verification Footer
  const footerY = pageHeight - 38;
  doc.setDrawColor(220, 223, 227);
  doc.line(margin, footerY, margin + contentWidth, footerY);

  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 120);
  doc.setFont('helvetica', 'normal');

  // Signature lines
  const sigWidth = 45;
  doc.line(margin + 6, footerY + 18, margin + 6 + sigWidth, footerY + 18);
  doc.text('Prepared By (Operator)', margin + 10, footerY + 22);

  doc.line(pageWidth / 2 - sigWidth / 2, footerY + 18, pageWidth / 2 + sigWidth / 2, footerY + 18);
  doc.text('Factory Quality & Dispatch', pageWidth / 2 - 20, footerY + 22);

  doc.line(pageWidth - margin - 6 - sigWidth, footerY + 18, pageWidth - margin - 6, footerY + 18);
  doc.text('Customer Receiver Signature', pageWidth - margin - 6 - sigWidth + 4, footerY + 22);

  // Bottom Notice
  doc.setFillColor(28, 31, 34);
  doc.rect(0, pageHeight - 7, pageWidth, 7, 'F');
  doc.setTextColor(245, 183, 0);
  doc.setFontSize(6.5);
  doc.setFont('helvetica', 'bold');
  doc.text('FALCON ROD MAKER · COMPUTER GENERATED DISPATCH INVOICE · GUJRAT, PUNJAB', pageWidth / 2, pageHeight - 2.5, { align: 'center' });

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
    fileSize: '~140 KB',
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
 * Renders the transaction using the exact CSS layout and triggers print / Save as PDF.
 * Leveraging current CSS styles, colors, typography, hazard bar, and print-media rules.
 */
export function printStyledTransactionDocument({
  transaction,
  customerPayments,
  companyName = 'Falcon Rod Maker',
  companyTagline = 'Precision Fan Rod Manufacturing ERP · Gujrat, Pakistan',
  pageSetup,
  autoPrint = false
}: ExportTransactionPdfOptions) {
  const effectiveSetup = { ...getEffectivePageSetup(), ...pageSetup };
  const styles = calculatePrintPageStyles(effectiveSetup);
  const spec = PAPER_SIZE_SPECS[effectiveSetup.paperSize] || PAPER_SIZE_SPECS.a4;
  const isLandscape = styles.effectiveOrientation === 'landscape';
  const copies = Math.max(1, Math.min(3, effectiveSetup.printCopies || 1));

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
  <title>Invoice #${transaction.id} - ${transaction.factory || 'Order'} (${spec.name} ${styles.effectiveOrientation.toUpperCase()})</title>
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
      padding: ${styles.marginCss === '0' ? '4px' : '14px'};
      width: ${styles.bodyWidthCss};
      max-width: 100%;
      font-family: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      color: #1C1F22;
      background: #FFFFFF;
      font-size: ${isLandscape ? '11.5px' : '12px'};
      line-height: 1.4;
      ${effectiveSetup.scale && effectiveSetup.scale !== 100 ? `zoom: ${effectiveSetup.scale / 100};` : ''}
      ${effectiveSetup.colorMode === 'monochrome' ? 'filter: grayscale(100%) contrast(125%);' : ''}
    }
    .hazard-strip {
      height: 6px;
      width: 100%;
      background: repeating-linear-gradient(135deg, #F5B700 0 14px, #1C1F22 14px 28px);
      margin-bottom: 12px;
      border-radius: 2px;
    }
    .header-card {
      background: #1C1F22;
      color: #E9E7E2;
      padding: ${isLandscape ? '14px 20px' : '18px 22px'};
      border-radius: 8px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 14px;
    }
    .brand-title {
      font-family: 'Oswald', sans-serif;
      font-size: ${isLandscape ? '22px' : '24px'};
      font-weight: 700;
      letter-spacing: 1px;
      color: #F5B700;
      margin: 0;
      text-transform: uppercase;
    }
    .brand-sub {
      color: #9AA0A6;
      font-size: 11px;
      margin-top: 3px;
      font-family: 'IBM Plex Mono', monospace;
    }
    .badge-invoice {
      background: #2C3136;
      border: 1px solid #4A5257;
      padding: 8px 16px;
      border-radius: 6px;
      text-align: right;
    }
    .badge-invoice .inv-num {
      font-family: 'IBM Plex Mono', monospace;
      font-size: 16px;
      font-weight: 700;
      color: #F5B700;
    }
    .badge-invoice .inv-date {
      font-size: 10px;
      color: #9AA0A6;
      margin-top: 2px;
      font-family: 'IBM Plex Mono', monospace;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: ${isLandscape ? '1.4fr 1fr 1fr' : '1.5fr 1fr'};
      gap: 12px;
      margin-bottom: 14px;
    }
    .info-card {
      background: #F7F5F0;
      border: 1px solid #DCDFE3;
      padding: ${isLandscape ? '10px 14px' : '12px 16px'};
      border-radius: 6px;
    }
    .info-label {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      color: #6B7278;
      font-family: 'IBM Plex Mono', monospace;
      letter-spacing: 0.5px;
      margin-bottom: 4px;
    }
    .info-val-strong {
      font-size: 14px;
      font-weight: 700;
      color: #22262A;
    }
    .status-pill {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 4px;
      font-family: 'IBM Plex Mono', monospace;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      margin-top: 4px;
    }
    .status-paid {
      background: #E8F5E9;
      color: #2E7D32;
      border: 1px solid #A5D6A7;
    }
    .status-partial {
      background: #FFF8E1;
      color: #F57F17;
      border: 1px solid #FFE082;
    }
    .status-unpaid {
      background: #FFEBEE;
      color: #C62828;
      border: 1px solid #FFCDD2;
    }
    table.items-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 14px;
      font-family: 'IBM Plex Mono', monospace;
      font-size: ${isLandscape ? '11px' : '11.5px'};
    }
    table.items-table th {
      background: #2C3136;
      color: #F5B700;
      text-align: left;
      padding: ${isLandscape ? '7px 10px' : '9px 10px'};
      font-size: 10px;
      text-transform: uppercase;
      border: 1px solid #3A4045;
    }
    table.items-table td {
      padding: ${isLandscape ? '7px 10px' : '9px 10px'};
      border: 1px solid #DCDFE3;
      color: #22262A;
    }
    table.items-table tr:nth-child(even) td {
      background: #FAF9F6;
    }
    .num-col {
      text-align: right;
    }
    .tag-pill {
      display: inline-block;
      padding: 2px 6px;
      background: #ECEFF1;
      border-radius: 3px;
      font-size: 10px;
      color: #455A64;
      margin-left: 4px;
    }
    .bottom-section {
      display: grid;
      grid-template-columns: ${isLandscape ? '1.2fr 1fr' : '1.4fr 1fr'};
      gap: 12px;
      margin-bottom: 16px;
    }
    .totals-table {
      width: 100%;
      border-collapse: collapse;
      font-family: 'IBM Plex Mono', monospace;
      font-size: 12px;
    }
    .totals-table td {
      padding: ${isLandscape ? '5px 8px' : '6px 10px'};
    }
    .totals-table tr.grand-total td {
      border-top: 2px solid #1C1F22;
      font-size: 14px;
      font-weight: 700;
      color: #DFA000;
      padding-top: 8px;
    }
    .urdu-text {
      font-family: 'Noto Nastaliq Urdu', serif;
      font-size: 13px;
      line-height: 1.8;
      direction: rtl;
      color: #22262A;
      margin-top: 4px;
    }
    .signatures-block {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 20px;
      margin-top: ${isLandscape ? '20px' : '36px'};
      text-align: center;
      font-family: 'IBM Plex Mono', monospace;
      font-size: 10px;
      color: #6B7278;
    }
    .sig-line {
      border-top: 1px dashed #9AA0A6;
      padding-top: 6px;
      margin-top: ${isLandscape ? '24px' : '40px'};
      font-weight: 600;
    }
    .footer-bar {
      margin-top: 18px;
      padding: 6px;
      background: #1C1F22;
      color: #F5B700;
      text-align: center;
      font-family: 'IBM Plex Mono', monospace;
      font-size: 10px;
      letter-spacing: 0.5px;
      border-radius: 4px;
    }
    .page-setup-stamp {
      display: flex;
      justify-content: space-between;
      font-size: 8.5px;
      color: #777;
      margin-bottom: 6px;
      font-family: 'IBM Plex Mono', monospace;
    }
    .copy-block-break {
      margin-top: 28px;
      padding-top: 20px;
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
    }
  </style>
</head>
<body>
  ${Array.from({ length: copies }, (_, copyIndex) => `
  <div class="${copyIndex > 0 ? 'copy-block-break' : ''}">
  <!-- Header Page Setup Stamp -->
  <div class="page-setup-stamp">
    <span>FORMAT: ${spec.name.toUpperCase()} · ${styles.effectiveOrientation.toUpperCase()} · MARGINS: ${effectiveSetup.margins.toUpperCase()}${copies > 1 ? ` · COPY ${copyIndex + 1}/${copies}` : ''}</span>
    ${effectiveSetup.includeTimestamp ? `<span>PRINTED: ${new Date().toLocaleDateString('en-GB')} ${new Date().toLocaleTimeString()}</span>` : ''}
    ${effectiveSetup.includePageNumbers ? `<span>PAGE ${copyIndex + 1} OF ${copies}</span>` : ''}
  </div>

  <div class="hazard-strip"></div>

  <!-- Header -->
  <div class="header-card">
    <div style="display: flex; align-items: center; gap: 14px;">
      ${effectiveSetup.includeLogo ? `
      <img src="/falcon-theme-rod-logo.svg" alt="Falcon Logo" style="height: ${isLandscape ? '44px' : '52px'}; width: auto; object-fit: contain;" />
      ` : ''}
      <div>
        <h1 class="brand-title">${companyName}</h1>
        <div class="brand-sub">${companyTagline}</div>
      </div>
    </div>
    <div class="badge-invoice">
      <div class="inv-num">INVOICE #${transaction.id}</div>
      <div class="inv-date">DATE: ${transaction.date}</div>
    </div>
  </div>

  <!-- Meta Information -->
  <div class="meta-grid">
    <div class="info-card">
      <div class="info-label">Customer / Factory Account</div>
      <div class="info-val-strong">${transaction.factory || 'Walk-in Cash Customer'}</div>
      <div style="color: #6B7278; margin-top: 4px; font-size: 11px;">
        Account Type: Industrial Buyer · Gujrat Division
      </div>
    </div>
    <div class="info-card">
      <div class="info-label">Payment Status</div>
      <div>
        <span class="status-pill ${
          isPaid ? 'status-paid' : isPartial ? 'status-partial' : 'status-unpaid'
        }">
          ${statusLabel}
        </span>
      </div>
      <div style="color: #6B7278; margin-top: 6px; font-size: 10px; font-family: 'IBM Plex Mono', monospace;">
        Method: ${transaction.method || 'CASH'}
      </div>
    </div>
    ${isLandscape ? `
    <div class="info-card">
      <div class="info-label">Order Items Overview</div>
      <div class="info-val-strong">${items.length} Product Line(s)</div>
      <div style="color: #6B7278; margin-top: 4px; font-size: 10px; font-family: 'IBM Plex Mono', monospace;">
        Total Quantity: ${items.reduce((s, i) => s + (i.qty || 1), 0)} Pieces
      </div>
    </div>
    ` : ''}
  </div>

  <!-- Items Table -->
  <table class="items-table">
    <thead>
      <tr>
        <th style="width: 35px;">#</th>
        <th>Product Description</th>
        <th>Size</th>
        <th>Color</th>
        <th class="num-col" style="width: 60px;">Qty</th>
        <th class="num-col" style="width: 90px;">Rate (Rs)</th>
        <th class="num-col" style="width: 100px;">Amount (Rs)</th>
      </tr>
    </thead>
    <tbody>
      ${items
        .map(
          (item, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>
            <strong>${item.name}</strong>
            ${item.batchId || item.trackingNumber ? `
              <div style="font-size: 8.5px; color: #DFA000; font-family: 'IBM Plex Mono', monospace; margin-top: 2px;">
                ${item.batchId ? `Batch: ${item.batchId}` : ''} ${item.trackingNumber ? `· Trk: ${item.trackingNumber}` : ''}
              </div>
            ` : ''}
          </td>
          <td>${item.size || '-'}</td>
          <td>${item.color || '-'}</td>
          <td class="num-col"><strong>${item.qty}</strong></td>
          <td class="num-col">${fmt(item.rate)}</td>
          <td class="num-col"><strong>${fmt(item.total)}</strong></td>
        </tr>
      `
        )
        .join('')}
    </tbody>
  </table>

  <!-- Bottom Section: Words & Totals -->
  <div class="bottom-section">
    <div class="info-card">
      <div class="info-label">Amount in Words</div>
      <div style="font-weight: 600; color: #22262A; margin-top: 4px; font-size: 11px;">
        ${enWords}
      </div>
      ${effectiveSetup.includeUrduAmount ? `
      <div class="urdu-text">
        ${urWords}
      </div>
      ` : ''}

      ${
        relevantPayments.length > 0
          ? `
        <div style="margin-top: 10px; border-top: 1px solid #DCDFE3; padding-top: 8px;">
          <div class="info-label">Payment Record</div>
          ${relevantPayments
            .map(
              p => `
            <div style="font-family: 'IBM Plex Mono', monospace; font-size: 10px; color: #4A5257;">
              • ${p.date} (${p.time}) : <strong>${fmt(p.amount)}</strong> via ${p.method}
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
          <td class="num-col"><strong>${fmt(transaction.total)}</strong></td>
        </tr>
        <tr>
          <td style="color: #6B7278;">Total Paid:</td>
          <td class="num-col" style="color: #2E7D32;"><strong>${fmt(totalPaid)}</strong></td>
        </tr>
        <tr class="grand-total">
          <td>Balance Due:</td>
          <td class="num-col" style="color: ${dueAmount > 0 ? '#C62828' : '#2E7D32'};">
            ${fmt(dueAmount)}
          </td>
        </tr>
      </table>
    </div>
  </div>

  <!-- Signatures -->
  ${effectiveSetup.includeSignatures ? `
  <div class="signatures-block">
    <div>
      <div class="sig-line">Prepared By (Counter Terminal)</div>
    </div>
    <div>
      <div class="sig-line">Dispatch Officer & Quality Seal</div>
    </div>
    <div>
      <div class="sig-line">Customer Signature / Receiver</div>
    </div>
  </div>
  ` : ''}

  <!-- Footer Bar -->
  <div class="footer-bar">
    ${effectiveSetup.footerNote || 'FALCON ROD MAKER · POS &amp; ERP SYSTEM · INDUSTRIAL GRADE FAN ACCESSORIES · GUJRAT, PUNJAB'}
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

function buildThermalReceiptPayload(options: ExportTransactionPdfOptions): BuiltThermalReceiptPayload {
  const {
    transaction,
    customerPayments,
    companyName = 'Falcon Rod Maker',
    companyTagline = 'Precision Fan Rod Manufacturing · Gujrat',
    pageSetup
  } = options;

  const effectiveSetup = { ...getEffectivePageSetup(), ...pageSetup };
  const is58mm = effectiveSetup.paperSize === '58mm';
  const rollWidth = is58mm ? '58mm' : '80mm';
  const bodyWidth = is58mm ? '54mm' : '76mm';
  const lineCols = is58mm ? 32 : 42;
  const copies = Math.max(1, Math.min(3, effectiveSetup.printCopies || 1));
  const sep = '-'.repeat(lineCols);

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

  const escPosLines: string[] = [
    companyName.toUpperCase(),
    companyTagline,
    'Small Industrial Estate, Gujrat',
    'Ph: 0300-6268884 | 0321-7299990',
    sep,
    `INV #: ${transaction.id}   DATE: ${transaction.date}`,
    `TIME : ${transaction.time || '00:00'}   TERM: ${transaction.device || 'Counter 1'}`,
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
  escPosLines.push(effectiveSetup.footerNote || 'THANK YOU FOR YOUR BUSINESS!');

  const escPosText = escPosLines.join('\n');

  const receiptCopyHtml = (copyIndex: number) => `
  <div class="receipt-copy ${copyIndex > 0 ? 'page-break-before' : ''}">
    <!-- Thermal Header -->
    <div class="text-center">
      ${effectiveSetup.includeLogo !== false ? `
      <img src="/falcon-theme-rod-logo.svg" alt="Falcon Rod Maker" style="max-height: 46px; max-width: 136px; margin: 0 auto 5px auto; display: block;" />
      ` : ''}
      <div class="title-large">${companyName}</div>
      <div class="sub-title">${companyTagline}</div>
      <div class="sub-title">Small Industrial Estate, Gujrat</div>
      <div class="sub-title">Ph: 0300-6268884 · 0321-7299990</div>
      <div class="badge-bar">
        *** SALE MEMO &amp; DISPATCH RECEIPT ${copies > 1 ? `(${copyIndex + 1}/${copies})` : ''} ***
      </div>
    </div>

    <!-- Meta Info -->
    <table class="meta-table">
      <tr>
        <td class="bold" style="width: 50%;">INV #: ${transaction.id}</td>
        <td class="text-right bold" style="width: 50%;">DATE: ${transaction.date}</td>
      </tr>
      ${effectiveSetup.includeTimestamp !== false ? `
      <tr>
        <td>TIME: ${transaction.time || '00:00'}</td>
        <td class="text-right">TERM: ${transaction.device || 'Counter 1'}</td>
      </tr>
      ` : ''}
      <tr>
        <td colspan="2" class="bold" style="padding-top: 3px;">
          CLIENT: ${transaction.factory || 'Walk-in Cash Order'}
        </td>
      </tr>
      <tr>
        <td colspan="2">
          STATUS: <strong>${isPaid ? 'PAID IN FULL [✓]' : isPartial ? 'PARTIALLY PAID [~]' : 'UNPAID / CREDIT [!]'}</strong>
        </td>
      </tr>
    </table>

    <!-- Items Table Header -->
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
            <td colspan="4" class="item-desc">${idx + 1}. ${it.name}</td>
          </tr>
          <tr>
            <td class="item-sub">
              ${[it.size ? 'Sz: ' + it.size : '', it.color ? 'Clr: ' + it.color : ''].filter(Boolean).join(' | ') || '-'}
            </td>
            <td class="text-center bold">${it.qty}</td>
            <td class="text-right">${fmt(it.rate)}</td>
            <td class="text-right bold">${fmt(it.total)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div class="divider-dash"></div>

    <!-- Summary Totals -->
    <table class="summary-table">
      <tr>
        <td>TOTAL ITEMS / QTY:</td>
        <td class="text-right bold">${items.length} items (${totalQty} pcs)</td>
      </tr>
      <tr>
        <td>SUBTOTAL AMOUNT:</td>
        <td class="text-right bold">${fmt(transaction.total)}</td>
      </tr>
      <tr class="grand-row">
        <td class="bold">NET PAYABLE:</td>
        <td class="text-right bold">${fmt(transaction.total)}</td>
      </tr>
      <tr>
        <td>AMOUNT RECEIVED:</td>
        <td class="text-right bold">${fmt(totalPaid)}</td>
      </tr>
      <tr style="font-size: 11.5px; font-weight: bold;">
        <td>BALANCE DUE:</td>
        <td class="text-right">
          ${dueAmount > 0 ? fmt(dueAmount) + ' (DUE)' : 'Rs 0 (NIL)'}
        </td>
      </tr>
    </table>

    <!-- Amount in Words -->
    <div class="words-box">
      <div><strong>In Words:</strong> ${amountWordsEn}</div>
      ${effectiveSetup.includeUrduAmount !== false ? `
      <div style="direction: rtl; text-align: right; margin-top: 2px;"><strong>حساب:</strong> ${amountWordsUr}</div>
      ` : ''}
    </div>

    ${relevantPayments.length > 0 ? `
    <div class="payments-box">
      <div class="bold" style="margin-bottom: 2px;">PAYMENT RECEIPTS LOG:</div>
      ${relevantPayments.map((p: CustomerPayment) => `
        <div style="display: flex; justify-content: space-between;">
          <span>• ${p.date} (${p.method}):</span>
          <span class="bold">${fmt(p.amount)}</span>
        </div>
        ${p.detail ? `<div style="font-size: 8.5px; padding-left: 8px; color: #333;">Ref: ${p.detail}</div>` : ''}
      `).join('')}
    </div>
    ` : ''}

    <div class="divider-dash"></div>

    ${effectiveSetup.includeSignatures !== false ? `
    <div style="margin-top: 10px; display: flex; justify-content: space-between; font-size: 9px;">
      <div style="border-top: 1px dashed #000; width: 45%; text-align: center; padding-top: 2px;">
        Operator Sign
      </div>
      <div style="border-top: 1px dashed #000; width: 45%; text-align: center; padding-top: 2px;">
        Customer Sign
      </div>
    </div>
    ` : ''}

    <div class="text-center" style="margin-top: 10px;">
      <div class="barcode-mock">*FALCON-${transaction.id}*</div>
      <div class="footer-note">
        THANK YOU FOR YOUR BUSINESS!<br/>
        Goods once sold cannot be returned without verified gate pass.<br/>
        ${effectiveSetup.footerNote || 'FALCON POS &amp; INDUSTRIAL ERP · GUJRAT'}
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
      padding: 6px 4px 18px 4px;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${is58mm ? '10px' : '11px'};
      line-height: 1.25;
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
      font-size: ${is58mm ? '13px' : '15px'};
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 2px;
    }
    .sub-title {
      font-size: 9px;
      font-weight: bold;
      margin-bottom: 2px;
    }
    .badge-bar {
      font-size: ${is58mm ? '9px' : '10px'};
      font-weight: 900;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      padding: 3px 0;
      margin: 4px 0;
    }
    .meta-table, .items-table, .summary-table {
      width: 100%;
      border-collapse: collapse;
      font-variant-numeric: tabular-nums;
    }
    .meta-table {
      margin-bottom: 5px;
      font-size: 10px;
    }
    .meta-table td {
      padding: 1px 0;
      vertical-align: top;
    }
    .divider-dash {
      border-bottom: 1px dashed #000;
      margin: 4px 0;
    }
    .items-table {
      font-size: ${is58mm ? '9.5px' : '10.5px'};
      margin: 4px 0;
    }
    .items-table th {
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 3px 0;
      font-weight: bold;
      font-size: ${is58mm ? '9px' : '10px'};
    }
    .items-table td {
      padding: 2.5px 0;
      vertical-align: top;
    }
    .item-desc {
      font-weight: bold;
      padding-top: 2px;
    }
    .item-sub {
      font-size: 9px;
      color: #222;
      padding-left: 2px;
    }
    .summary-table {
      font-size: 11px;
      margin-top: 4px;
    }
    .summary-table td {
      padding: 2px 0;
    }
    .grand-row {
      font-size: 13px;
      font-weight: 900;
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 4px 0;
    }
    .words-box {
      border: 1px dashed #000;
      padding: 4px;
      margin: 6px 0;
      font-size: 9px;
      line-height: 1.3;
    }
    .payments-box {
      font-size: 9.5px;
      margin-top: 4px;
      border-top: 1px dotted #000;
      padding-top: 4px;
    }
    .barcode-mock {
      letter-spacing: 3px;
      font-size: 11px;
      font-weight: bold;
      margin: 6px 0 2px 0;
    }
    .footer-note {
      font-size: 8.5px;
      margin-top: 8px;
      line-height: 1.25;
    }
    .cut-line {
      margin-top: 12px;
      border-top: 1px dashed #777;
      text-align: center;
      font-size: 8px;
      padding-top: 2px;
    }
    .page-break-before {
      margin-top: 14px;
    }
    .batch-queue-break {
      margin-top: 20px;
      padding-top: 10px;
      border-top: 2px solid #000;
    }
    @media print {
      body {
        width: 100%;
        margin: 0;
        padding: 2mm 1mm 8mm 1mm;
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
    try {
      doc.addImage(FALCON_LOGO_WHITE_BG_PNG, 'PNG', margin + 3, 10.5, 19.5, 19.5);
    } catch (_) {}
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

  // Grand Totals & Amount in Words Footer Box
  y = ensureSpace(32, y);
  const summaryWidth = 76;
  const summaryX = pageWidth - margin - summaryWidth;
  const wordsWidth = summaryX - margin - 5;

  doc.setFillColor(250, 250, 252);
  doc.roundedRect(margin, y, wordsWidth, 26, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(margin, y, wordsWidth, 26, 2, 2, 'S');
  doc.setFontSize(7);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(107, 114, 120);
  doc.text('CONSOLIDATED AMOUNT IN WORDS:', margin + 3.5, y + 5.5);
  doc.setFontSize(7.8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(34, 38, 42);
  const wrappedEn = doc.splitTextToSize(amountInWordsEnglish(grossTotal), wordsWidth - 7);
  doc.text(wrappedEn, margin + 3.5, y + 11);
  doc.setFontSize(7.5);
  doc.text(amountInWordsUrdu(grossTotal), margin + 3.5, y + 21.5);

  doc.setFillColor(245, 245, 247);
  doc.roundedRect(summaryX, y, summaryWidth, 26, 2, 2, 'F');
  doc.setDrawColor(220, 223, 227);
  doc.roundedRect(summaryX, y, summaryWidth, 26, 2, 2, 'S');

  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 120);
  doc.setFont('helvetica', 'normal');
  doc.text(`Total Batch Orders (${matchedTxns.length}):`, summaryX + 3.5, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(34, 38, 42);
  doc.text(`${totalUnits.toLocaleString()} pcs`, summaryX + summaryWidth - 3.5, y + 6, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(107, 114, 120);
  doc.text('Gross Batch Total:', summaryX + 3.5, y + 12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(34, 38, 42);
  doc.text(fmt(grossTotal), summaryX + summaryWidth - 3.5, y + 12, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(107, 114, 120);
  doc.text('Collected / Paid:', summaryX + 3.5, y + 18);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(46, 125, 50);
  doc.text(fmt(totalPaid), summaryX + summaryWidth - 3.5, y + 18, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(balanceDue > 0 ? 198 : 46, balanceDue > 0 ? 40 : 125, balanceDue > 0 ? 40 : 50);
  doc.text('Balance Due:', summaryX + 3.5, y + 23.5);
  doc.text(fmt(balanceDue), summaryX + summaryWidth - 3.5, y + 23.5, { align: 'right' });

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
      <div style="font-weight:600;margin-top:3px;">${amountInWordsEnglish(grossTotal)}</div>
      <div style="direction:rtl;margin-top:3px;">${amountInWordsUrdu(grossTotal)}</div>
    </div>
    <div style="text-align:right;font-variant-numeric:tabular-nums;">
      <div>Gross Total: <strong>${fmt(grossTotal)}</strong></div>
      <div style="color:#2E7D32;">Collected: <strong>${fmt(totalPaid)}</strong></div>
      <div style="color:${balanceDue > 0 ? '#C62828' : '#2E7D32'};font-size:13px;">Balance Due: <strong>${fmt(balanceDue)}</strong></div>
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

