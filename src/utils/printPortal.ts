/**
 * Universal Direct Print Portal & Executor
 * Resolves all iframe sandbox blocks, mobile popup blocks, and window.open restrictions
 * by directly leveraging an isolated Print Preview iframe, CSS @media print fallback,
 * and optional ESC/POS plain text payload for Bluetooth thermal printers.
 */

import { PrinterPaperSize } from '../types';

export interface BatchPrintItemMeta {
  transactionId: string;
  customerName: string;
  amount: number;
}

export interface PrintPreviewEventDetail {
  html: string;
  title?: string;
  timestamp: number;
  paperSize?: PrinterPaperSize;
  escPosText?: string;
  autoPrint?: boolean;
  transactionId?: string;
  customerName?: string;
  amount?: number;
  batchItems?: BatchPrintItemMeta[];
}

const PRINT_PORTAL_ID = 'falcon-print-portal';
const PRINT_EVENT_NAME = 'falcon:open-print-preview';

/**
 * Ensures the print portal container exists in DOM
 */
function getOrCreatePrintPortal(): HTMLElement {
  let portal = document.getElementById(PRINT_PORTAL_ID);
  if (!portal) {
    portal = document.createElement('div');
    portal.id = PRINT_PORTAL_ID;
    document.body.appendChild(portal);
  }
  return portal;
}

/**
 * Extracts <style> blocks (scoping bare `body` rules to `#falcon-print-portal`) and
 * strips outer <html>/<head>/<body> wrappers so innerHTML never leaks page-wide body rules
 * into the main React application shell during @media print fallback.
 */
function buildScopedPortalHtml(rawHtml: string): string {
  const styles: string[] = [];
  const styleRegex = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let match: RegExpExecArray | null;
  while ((match = styleRegex.exec(rawHtml)) !== null) {
    const scopedCss = match[1]
      .replace(/(^|[},;\s])body(?=\s*[{,:])/gi, '$1#falcon-print-portal');
    styles.push(`<style>${scopedCss}</style>`);
  }

  let bodyHtml = rawHtml;
  const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    bodyHtml = bodyMatch[1];
  } else {
    bodyHtml = rawHtml
      .replace(/<!DOCTYPE[^>]*>/gi, '')
      .replace(/<\/?(html|head)[^>]*>/gi, '');
  }

  // Strip embedded <script> blocks and legacy popup bars inside fallback portal
  bodyHtml = bodyHtml.replace(/<script[\s\S]*?<\/script>/gi, '');

  return `${styles.join('\n')}\n<div class="falcon-print-portal-sheet">${bodyHtml}</div>`;
}

/**
 * Triggers the in-app Print & Thermal Preview Modal (and populates the in-DOM print portal
 * as a zero-popup fallback). When `autoPrint` is true (e.g., Auto-Print on Sale), the preview
 * modal automatically opens the browser print dialog once iframe assets finish loading.
 */
export function triggerDirectPrint(options: {
  html: string;
  title?: string;
  silent?: boolean;
  paperSize?: PrinterPaperSize;
  escPosText?: string;
  autoPrint?: boolean;
  transactionId?: string;
  customerName?: string;
  amount?: number;
  batchItems?: BatchPrintItemMeta[];
}): void {
  if (typeof window === 'undefined') return;

  const {
    html,
    title = 'Document Print',
    paperSize,
    escPosText,
    autoPrint = false,
    transactionId,
    customerName,
    amount,
    batchItems
  } = options;

  // 1. Populate the scoped in-DOM print portal for parent-window fallback printing
  const portal = getOrCreatePrintPortal();
  portal.innerHTML = buildScopedPortalHtml(html);

  // 2. Dispatch in-app Print Preview Event so the interactive modal displays crisp preview
  try {
    const detail: PrintPreviewEventDetail = {
      html,
      title,
      timestamp: Date.now(),
      paperSize,
      escPosText,
      autoPrint,
      transactionId,
      customerName,
      amount,
      batchItems
    };
    window.dispatchEvent(new CustomEvent(PRINT_EVENT_NAME, { detail }));
  } catch (err) {
    console.debug('Print preview event notice:', err);
  }
}

/**
 * Triggers parent-window fallback print safely and cleans up `printing-active` class.
 */
export function triggerFallbackWindowPrint(): void {
  if (typeof window === 'undefined') return;

  document.body.classList.add('printing-active');

  const cleanup = () => {
    document.body.classList.remove('printing-active');
  };

  window.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(cleanup, 15000);

  try {
    window.print();
  } catch (printErr) {
    cleanup();
    console.debug('Browser window.print() fallback notice:', printErr);
  }
}

/**
 * Prints an image document (e.g. Gate Pass dispatch receipt or blueprint JPG)
 */
export function triggerImagePrint(options: {
  imageUrl: string;
  title?: string;
  subtitle?: string;
}): void {
  const { imageUrl, title = 'Gate Pass Document', subtitle = 'Falcon Rod Maker · Official Gate Record' } = options;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; padding: 20px; font-family: monospace; background: #fff; color: #000; text-align: center; }
  </style>
</head>
<body>
  <h2 style="margin: 0 0 4px 0; font-size: 16px; text-transform: uppercase;">${title}</h2>
  <p style="margin: 0 0 16px 0; font-size: 12px; color: #555;">${subtitle}</p>
  <div style="display: flex; justify-content: center; margin-bottom: 16px;">
    <img src="${imageUrl}" style="max-width: 95%; max-height: 82vh; object-fit: contain; border: 1px solid #ccc;" alt="${title}" />
  </div>
  <div style="font-size: 10px; color: #888; border-top: 1px dashed #ccc; padding-top: 8px;">
    Generated by Falcon POS &amp; Workshop ERP · ${new Date().toLocaleDateString('en-GB')}
  </div>
</body>
</html>
  `;

  triggerDirectPrint({ html, title, paperSize: 'a4' });
}

/**
 * Subscribe to print preview events
 */
export function subscribeToPrintPreview(
  cb: (detail: PrintPreviewEventDetail | null) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handler = (e: Event) => {
    const custom = e as CustomEvent<PrintPreviewEventDetail>;
    cb(custom.detail || null);
  };

  window.addEventListener(PRINT_EVENT_NAME, handler);
  return () => {
    window.removeEventListener(PRINT_EVENT_NAME, handler);
  };
}
