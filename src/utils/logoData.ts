// Singular Brand Logo Source of Truth: /falcon-theme-rod-logo.svg (Exact Business Overview Logo)
export const FALCON_LOGO_SVG = "/falcon-theme-rod-logo.svg";
export const FALCON_LOGO_PNG = "/falcon-theme-rod-logo.svg";
export const FALCON_LOGO_WHITE_BG_PNG = "/falcon-theme-rod-logo.svg";
export const FALCON_LOGO_EXACT_PNG = "/falcon-theme-rod-logo.svg";

let cachedLogoPngDataUrl: string | null = null;
let warmPromise: Promise<string | null> | null = null;

/**
 * Rasterizes the brand logo PNG/SVG into an in-memory PNG data URL so synchronous
 * jsPDF document exporters can embed the actual Falcon logo without failing on SVG paths.
 */
export function warmFalconLogoPdfDataUrl(): Promise<string | null> {
  if (cachedLogoPngDataUrl) return Promise.resolve(cachedLogoPngDataUrl);
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (warmPromise) return warmPromise;

  const loadViaImage = (src: string) =>
    new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const w = img.naturalWidth || 256;
          const h = img.naturalHeight || 256;
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/png');
          resolve(dataUrl.startsWith('data:image/png') ? dataUrl : null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });

  warmPromise = (async () => {
    const candidates = ['/falcon-logo-transparent.png', '/falcon-theme-rod-logo.svg', '/falcon-logo.png'];
    for (const src of candidates) {
      const pngDataUrl = await loadViaImage(src);
      if (pngDataUrl) {
        cachedLogoPngDataUrl = pngDataUrl;
        return pngDataUrl;
      }
    }
    return null;
  })();

  return warmPromise;
}

export function getFalconLogoPdfDataUrl(): string | null {
  if (!cachedLogoPngDataUrl && typeof window !== 'undefined') {
    warmFalconLogoPdfDataUrl().catch(() => {});
  }
  return cachedLogoPngDataUrl;
}

/**
 * Draws the Falcon Rod logo into a jsPDF document inside the target box.
 * Uses cached transparent PNG data URI if preloaded, and draws a crisp vector Falcon emblem
 * fallback if called before async asset preload finishes so the logo slot is never blank.
 */
export function drawJsPdfFalconLogo(
  doc: any,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): boolean {
  const pngUrl = getFalconLogoPdfDataUrl();
  if (pngUrl) {
    try {
      const props = typeof doc.getImageProperties === 'function' ? doc.getImageProperties(pngUrl) : null;
      const natW = props?.width || 512;
      const natH = props?.height || 512;
      const scale = Math.min(boxW / Math.max(1, natW), boxH / Math.max(1, natH));
      const drawW = natW * scale;
      const drawH = natH * scale;
      const drawX = boxX + (boxW - drawW) / 2;
      const drawY = boxY + (boxH - drawH) / 2;
      doc.addImage(pngUrl, 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST');
      return true;
    } catch {
      // Fall through to crisp vector mark
    }
  }

  try {
    doc.setFillColor(245, 183, 0);
    doc.triangle(boxX + boxW * 0.12, boxY + boxH * 0.14, boxX + boxW * 0.78, boxY + boxH * 0.48, boxX + boxW * 0.34, boxY + boxH * 0.62, 'F');
    doc.triangle(boxX + boxW * 0.22, boxY + boxH * 0.38, boxX + boxW * 0.88, boxY + boxH * 0.54, boxX + boxW * 0.44, boxY + boxH * 0.78, 'F');
    doc.setFillColor(203, 213, 225);
    doc.roundedRect(boxX + boxW * 0.16, boxY + boxH * 0.82, boxW * 0.72, boxH * 0.11, 0.8, 0.8, 'F');
    return true;
  } catch {
    return false;
  }
}

if (typeof window !== 'undefined') {
  warmFalconLogoPdfDataUrl().catch(() => {});
}

export default FALCON_LOGO_SVG;
