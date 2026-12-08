import QRCode from 'qrcode';
import type { jsPDF } from 'jspdf';
import { escHtml } from './helpers';

export const DEFAULT_APP_ORIGIN = 'https://ais-pre-p53pmuelxoj7h66hddu325-198776278872.asia-east1.run.app';

export function getAppBaseOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return window.location.origin;
  }
  return DEFAULT_APP_ORIGIN;
}

export function buildOrderDetailsUrl(transactionId: string): string {
  return `${getAppBaseOrigin()}/?view=transactions&orderId=${encodeURIComponent(transactionId)}`;
}

export function getQrVectorData(
  payload: string,
  quietZone: number = 2
): { viewBox: string; totalSize: number; pathD: string } | null {
  try {
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const totalSize = count + quietZone * 2;
    const paths: string[] = [];

    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (qr.modules.get(r, c)) {
          const x = c + quietZone;
          const y = r + quietZone;
          paths.push(`M${x},${y}h1v1h-1z`);
        }
      }
    }

    return {
      viewBox: `0 0 ${totalSize} ${totalSize}`,
      totalSize,
      pathD: paths.join('')
    };
  } catch (err) {
    console.error('Failed to generate QR vector data:', err);
    return null;
  }
}

export function generateQrSvg(payload: string, sizePx: number = 96, quietZone: number = 2): string {
  const vec = getQrVectorData(payload, quietZone);
  if (!vec) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vec.viewBox}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="${escHtml(payload)}"><rect width="${vec.totalSize}" height="${vec.totalSize}" fill="#ffffff"/><path d="${vec.pathD}" fill="#000000"/></svg>`;
}

export function drawQrOnCanvas(
  ctx: CanvasRenderingContext2D,
  payload: string,
  x: number,
  y: number,
  sizePx: number,
  quietZone: number = 2
): boolean {
  try {
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const totalModules = count + quietZone * 2;
    const moduleSize = sizePx / totalModules;

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, sizePx, sizePx);

    ctx.fillStyle = '#000000';
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (qr.modules.get(r, c)) {
          const rx = x + (c + quietZone) * moduleSize;
          const ry = y + (r + quietZone) * moduleSize;
          ctx.fillRect(
            Math.floor(rx),
            Math.floor(ry),
            Math.ceil(moduleSize),
            Math.ceil(moduleSize)
          );
        }
      }
    }
    ctx.restore();
    return true;
  } catch (err) {
    console.error('Failed to draw QR on canvas:', err);
    return false;
  }
}

export function drawQrOnJsPdf(
  doc: jsPDF,
  payload: string,
  xMm: number,
  yMm: number,
  sizeMm: number,
  quietZone: number = 2
): boolean {
  try {
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const totalModules = count + quietZone * 2;
    const modMm = sizeMm / totalModules;

    doc.setFillColor(255, 255, 255);
    doc.rect(xMm, yMm, sizeMm, sizeMm, 'F');
    doc.setDrawColor(205, 210, 215);
    doc.setLineWidth(0.2);
    doc.rect(xMm, yMm, sizeMm, sizeMm, 'S');

    doc.setFillColor(15, 23, 42);
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (qr.modules.get(r, c)) {
          doc.rect(
            xMm + (c + quietZone) * modMm,
            yMm + (r + quietZone) * modMm,
            modMm + 0.03,
            modMm + 0.03,
            'F'
          );
        }
      }
    }
    return true;
  } catch (err) {
    console.error('Failed to draw QR on jsPDF:', err);
    return false;
  }
}

/**
 * Renders RTL Urdu text into a crisp transparent PNG data URL so jsPDF
 * displays genuine Urdu script instead of scrambled standard-font glyphs.
 */
export function renderUrduTextPngForPdf(
  text: string,
  maxWidthMm: number = 85,
  fontSizePx: number = 26
): { dataUrl: string; widthMm: number; heightMm: number } | null {
  if (typeof document === 'undefined' || !text) return null;
  try {
    const scale = 2;
    const pxPerMm = 3.78 * scale;
    const canvasWidth = Math.max(160, Math.round(maxWidthMm * pxPerMm));
    const canvasHeight = Math.round(fontSizePx * 1.9 * scale);

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    ctx.fillStyle = '#1e293b';
    ctx.font = `bold ${fontSizePx * scale}px "Noto Nastaliq Urdu", "Noto Sans Arabic", Tahoma, Arial, sans-serif`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvasWidth - 4, canvasHeight / 2, canvasWidth - 8);

    return {
      dataUrl: canvas.toDataURL('image/png'),
      widthMm: maxWidthMm,
      heightMm: canvasHeight / pxPerMm
    };
  } catch {
    return null;
  }
}
