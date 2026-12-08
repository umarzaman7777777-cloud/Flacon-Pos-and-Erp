import { jsPDF } from 'jspdf';
import { Transaction } from '../types';
import { escHtml } from './helpers';
import { triggerUniversalDownload } from './universalDownloader';
import { triggerDirectPrint } from './printPortal';
import { parseTransactionItems } from './transactionPdf';
import {
  drawQrOnJsPdf,
  generateQrSvg,
  getAppBaseOrigin
} from './qrCodeHelper';

export type BatchLabelFormat = 'sticker_4x3' | 'thermal_80mm' | 'thermal_58mm';
export type BatchQrPayloadMode = 'lookup_url' | 'compact_code';

export interface ResolvedBatchLabelMeta {
  orderId: string;
  batchId: string;
  trackingNumber: string;
  lookupUrl: string;
  compactCode: string;
  totalPieces: number;
  itemsCount: number;
}

export function resolveOrderBatchAndTracking(txn: Transaction): ResolvedBatchLabelMeta {
  const cleanDate = (txn.date || '').replace(/[^0-9]/g, '').slice(2, 8) || '261025';
  const cleanId = (txn.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0001';
  const batchId = txn.batchId || `BAT-${cleanDate}-${cleanId}`;
  const trackingPrefix =
    (txn.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'ORD';
  const trackingNumber =
    txn.trackingNumber || `TRK-${trackingPrefix}-${txn.gateSequence ? 'G' + txn.gateSequence : 'LOG'}`;

  const parsedItems = parseTransactionItems(txn);
  const totalPieces =
    txn.itemCount ||
    parsedItems.reduce((sum, item) => sum + (Number(item.qty) || 0), 0) ||
    1;

  const lookupUrl = `${getAppBaseOrigin()}/?view=transactions&orderId=${encodeURIComponent(
    txn.id
  )}&batchId=${encodeURIComponent(batchId)}&tracking=${encodeURIComponent(trackingNumber)}`;

  const compactCode = `BATCH:${batchId}|TRK:${trackingNumber}|ORD:${txn.id}`;

  return {
    orderId: txn.id,
    batchId,
    trackingNumber,
    lookupUrl,
    compactCode,
    totalPieces,
    itemsCount: parsedItems.length
  };
}

export function buildBatchLabelEscPos(params: {
  txn: Transaction;
  meta: ResolvedBatchLabelMeta;
  companyName: string;
  qrPayload: string;
}): string {
  const { txn, meta, companyName, qrPayload } = params;
  const line = '--------------------------------';
  const items = parseTransactionItems(txn)
    .map(i => ` - ${i.qty}x ${i.name}${i.size ? ` (${i.size})` : ''}`)
    .join('\n');

  return [
    companyName.toUpperCase(),
    'BATCH & STOCK TRACKING LABEL',
    line,
    `BATCH ID   : ${meta.batchId}`,
    `TRACKING # : ${meta.trackingNumber}`,
    `ORDER #    : ${txn.id}`,
    `DATE       : ${txn.date}`,
    `CUSTOMER   : ${txn.factory || 'Walk-in Customer'}`,
    txn.gateSequenceNo ? `GATE PASS  : ${txn.gateSequenceNo}` : '',
    line,
    `ITEMS (${meta.totalPieces} pcs):`,
    items,
    line,
    `QR LOOKUP: ${qrPayload}`,
    line
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildBatchLabelHtml(params: {
  txn: Transaction;
  meta: ResolvedBatchLabelMeta;
  companyName: string;
  qrPayload: string;
  labelFormat?: BatchLabelFormat;
}): string {
  const {
    txn,
    meta,
    companyName,
    qrPayload,
    labelFormat = 'sticker_4x3'
  } = params;

  const is58 = labelFormat === 'thermal_58mm';
  const is80 = labelFormat === 'thermal_80mm';
  const widthCss = is58 ? '54mm' : is80 ? '74mm' : '102mm';
  const qrSize = is58 ? 96 : is80 ? 112 : 128;
  const qrSvg = generateQrSvg(qrPayload, qrSize, 2);

  const parsedItems = parseTransactionItems(txn);
  const itemRowsHtml = parsedItems
    .slice(0, 6)
    .map(
      item => `
      <div class="label-item-row">
        <span class="label-item-name">${escHtml(item.name)}${item.size ? ` (${escHtml(item.size)})` : ''}</span>
        <span class="label-item-qty">${item.qty} pcs</span>
      </div>`
    )
    .join('');

  const extraItemsCount = parsedItems.length > 6 ? parsedItems.length - 6 : 0;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Batch Label — ${escHtml(meta.batchId)}</title>
  <style>
    @page { margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 12px;
      background: #ffffff;
      color: #0f172a;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      display: flex;
      justify-content: center;
    }
    .batch-label-card {
      width: ${widthCss};
      border: 2px solid #0f172a;
      border-radius: 6px;
      padding: ${is58 ? '8px' : '12px'};
      background: #ffffff;
      color: #0f172a;
    }
    .label-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 6px;
      margin-bottom: 8px;
      gap: 6px;
    }
    .company-name {
      font-size: ${is58 ? '10px' : '12px'};
      font-weight: 900;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .label-type {
      font-size: 9px;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
    }
    .order-tag {
      font-size: ${is58 ? '10px' : '11px'};
      font-weight: 800;
      border: 1.5px solid #0f172a;
      padding: 2px 6px;
      border-radius: 4px;
      white-space: nowrap;
    }
    .main-grid {
      display: ${is58 ? 'block' : 'flex'};
      align-items: flex-start;
      gap: 10px;
    }
    .qr-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 4px;
      background: #ffffff;
      margin-bottom: ${is58 ? '8px' : '0'};
      flex-shrink: 0;
    }
    .qr-caption {
      font-size: 8px;
      font-weight: 700;
      color: #334155;
      margin-top: 3px;
      text-align: center;
      text-transform: uppercase;
    }
    .meta-col {
      flex: 1;
      min-width: 0;
    }
    .code-block {
      margin-bottom: 6px;
    }
    .code-label {
      font-size: 8.5px;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
    }
    .code-value {
      font-size: ${is58 ? '11px' : '13px'};
      font-weight: 900;
      letter-spacing: 0.03em;
      word-break: break-all;
      color: #0f172a;
    }
    .detail-line {
      font-size: 10px;
      color: #1e293b;
      margin-bottom: 3px;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .items-box {
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px dashed #64748b;
    }
    .label-item-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      font-size: 9.5px;
      padding: 1.5px 0;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .label-item-name {
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .label-item-qty {
      font-family: ui-monospace, monospace;
      font-weight: 800;
      white-space: nowrap;
    }
    .footer-note {
      margin-top: 8px;
      padding-top: 5px;
      border-top: 1px solid #cbd5e1;
      font-size: 8.5px;
      color: #475569;
      display: flex;
      justify-content: space-between;
      gap: 6px;
    }
  </style>
</head>
<body>
  <div class="batch-label-card">
    <div class="label-head">
      <div>
        <div class="company-name">${escHtml(companyName)}</div>
        <div class="label-type">Stock & Dispatch Batch Label</div>
      </div>
      <div class="order-tag">ORD #${escHtml(txn.id)}</div>
    </div>

    <div class="main-grid">
      <div class="qr-box">
        ${qrSvg}
        <div class="qr-caption">Scan Stock Lookup</div>
      </div>

      <div class="meta-col">
        <div class="code-block">
          <div class="code-label">Batch ID</div>
          <div class="code-value">${escHtml(meta.batchId)}</div>
        </div>
        <div class="code-block">
          <div class="code-label">Tracking Number</div>
          <div class="code-value">${escHtml(meta.trackingNumber)}</div>
        </div>
        <div class="detail-line"><strong>Party:</strong> ${escHtml(txn.factory || 'Walk-in Customer')}</div>
        <div class="detail-line"><strong>Date:</strong> ${escHtml(txn.date)}${txn.gateSequenceNo ? ` · <strong>Gate:</strong> ${escHtml(txn.gateSequenceNo)}` : ''}</div>
        <div class="detail-line"><strong>Total Units:</strong> ${meta.totalPieces.toLocaleString()} pcs (${meta.itemsCount} line${meta.itemsCount === 1 ? '' : 's'})</div>
      </div>
    </div>

    <div class="items-box">
      ${itemRowsHtml}
      ${extraItemsCount > 0 ? `<div class="label-item-row"><span>+${extraItemsCount} more item(s)</span><span>See order dossier</span></div>` : ''}
    </div>

    <div class="footer-note">
      <span>Batch: ${escHtml(meta.batchId)}</span>
      <span>Trk: ${escHtml(meta.trackingNumber)}</span>
    </div>
  </div>
</body>
</html>`;
}

export function printBatchLabelDirect(params: {
  txn: Transaction;
  companyName: string;
  labelFormat?: BatchLabelFormat;
  payloadMode?: BatchQrPayloadMode;
}): void {
  const {
    txn,
    companyName,
    labelFormat = 'sticker_4x3',
    payloadMode = 'lookup_url'
  } = params;

  const meta = resolveOrderBatchAndTracking(txn);
  const qrPayload = payloadMode === 'compact_code' ? meta.compactCode : meta.lookupUrl;
  const html = buildBatchLabelHtml({
    txn,
    meta,
    companyName,
    qrPayload,
    labelFormat
  });
  const escPosText = buildBatchLabelEscPos({
    txn,
    meta,
    companyName,
    qrPayload
  });

  const paperSize = labelFormat === 'thermal_58mm' ? '58mm' : '80mm';

  triggerDirectPrint({
    html,
    title: `Batch Label — ${meta.batchId} (${meta.trackingNumber})`,
    paperSize,
    escPosText,
    transactionId: txn.id,
    customerName: txn.factory || 'Walk-in Customer',
    amount: txn.total
  });
}

export async function downloadBatchLabelPdf(params: {
  txn: Transaction;
  companyName: string;
  payloadMode?: BatchQrPayloadMode;
}): Promise<void> {
  const { txn, companyName, payloadMode = 'lookup_url' } = params;
  const meta = resolveOrderBatchAndTracking(txn);
  const qrPayload = payloadMode === 'compact_code' ? meta.compactCode : meta.lookupUrl;

  // Compact industrial A6 landscape sticker format (105mm x 74mm)
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [105, 74]
  });

  // Outer border
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(3, 3, 99, 68);

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(companyName.toUpperCase(), 6, 8.5, { maxWidth: 68 });

  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text('BATCH & STOCK LOOKUP LABEL', 6, 12);

  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`ORD #${txn.id}`, 99, 9.5, { align: 'right' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.line(6, 14, 99, 14);

  // QR code block on the left
  drawQrOnJsPdf(doc, qrPayload, 6, 16.5, 32, 2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(71, 85, 105);
  doc.text('SCAN FOR STOCK LOOKUP', 22, 51, { align: 'center' });

  // Batch & Tracking metadata on the right
  let y = 19.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  doc.text('PRODUCTION BATCH ID', 41, y);
  y += 4;
  doc.setFont('courier', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(meta.batchId, 41, y, { maxWidth: 57 });

  y += 5.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  doc.text('LOGISTICS TRACKING NUMBER', 41, y);
  y += 4;
  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(meta.trackingNumber, 41, y, { maxWidth: 57 });

  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`Customer: ${txn.factory || 'Walk-in Customer'}`, 41, y, { maxWidth: 57 });
  y += 3.8;
  doc.text(
    `Date: ${txn.date}${txn.gateSequenceNo ? `  |  Gate: ${txn.gateSequenceNo}` : ''}`,
    41,
    y,
    { maxWidth: 57 }
  );
  y += 3.8;
  doc.setFont('helvetica', 'bold');
  doc.text(`Stock Units: ${meta.totalPieces} pcs (${meta.itemsCount} items)`, 41, y);

  // Items strip at bottom
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(6, 53.5, 99, 53.5);

  const itemsText = parseTransactionItems(txn)
    .slice(0, 3)
    .map(it => `${it.qty}x ${it.name}${it.size ? ` (${it.size})` : ''}`)
    .join('  •  ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(51, 65, 85);
  doc.text(itemsText || txn.itemsSummary || 'Production Stock', 6, 57.5, { maxWidth: 92 });

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  doc.text(meta.lookupUrl, 6, 67.5, { maxWidth: 92 });

  const safeBatch = meta.batchId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const blob = doc.output('blob');
  await triggerUniversalDownload({
    fileName: `Batch_Label_${safeBatch}_Order_${txn.id}.pdf`,
    content: blob,
    mimeType: 'application/pdf',
    format: 'pdf',
    title: `Batch Label — ${meta.batchId}`
  });
}
