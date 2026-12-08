/**
 * Client-side product photo compression and camera frame capture helpers.
 * Keeps thumbnails compact (~12–30 KB JPEG data URIs) so localStorage and
 * Firestore document sync limits are never exceeded across full catalogs.
 */

const DEFAULT_MAX_DIM = 420;
const DEFAULT_JPEG_QUALITY = 0.76;

function renderSourceToCompressedJpeg(
  source: HTMLImageElement | HTMLVideoElement,
  naturalW: number,
  naturalH: number,
  maxDimension: number = DEFAULT_MAX_DIM,
  quality: number = DEFAULT_JPEG_QUALITY
): string {
  const safeW = Math.max(1, naturalW);
  const safeH = Math.max(1, naturalH);
  const scale = Math.min(1, maxDimension / Math.max(safeW, safeH));
  const targetW = Math.max(1, Math.round(safeW * scale));
  const targetH = Math.max(1, Math.round(safeH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable');
  }

  // Neutral dark studio backing prevents black/jagged transparency edges on JPEG export
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(source, 0, 0, targetW, targetH);

  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Reads an uploaded or camera-captured image File and compresses it to a
 * compact JPEG data URI scaled within `maxDimension` px.
 */
export function compressProductImageFile(
  file: File,
  maxDimension: number = DEFAULT_MAX_DIM,
  quality: number = DEFAULT_JPEG_QUALITY
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file || (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(file.name))) {
      reject(new Error('Please select a valid image file (JPG, PNG, or WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = ev => {
      const rawDataUrl = ev.target?.result;
      if (typeof rawDataUrl !== 'string' || !rawDataUrl) {
        reject(new Error('Selected image file was empty.'));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('Unable to decode image. Please try another photo format.'));
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || maxDimension;
          const h = img.naturalHeight || img.height || maxDimension;
          resolve(renderSourceToCompressedJpeg(img, w, h, maxDimension, quality));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Failed to process product image.'));
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Captures the current frame from a live HTMLVideoElement webcam stream
 * as a compressed JPEG data URI.
 */
export function captureVideoFrameAsDataUrl(
  video: HTMLVideoElement,
  maxDimension: number = DEFAULT_MAX_DIM,
  quality: number = DEFAULT_JPEG_QUALITY
): string {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('Camera stream is not ready yet. Please wait a moment and try again.');
  }
  return renderSourceToCompressedJpeg(video, vw, vh, maxDimension, quality);
}

/**
 * Estimates the storage footprint (in KB) of a base64 data URI string.
 */
export function estimateDataUrlKb(dataUrl?: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  const base64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  const bytes = dataUrl.startsWith('data:') ? Math.round((base64Len * 3) / 4) : dataUrl.length;
  return Math.max(1, Math.round(bytes / 1024));
}
