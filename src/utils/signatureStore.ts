export interface SignatureAssets {
  signatureUrl?: string;
  stampUrl?: string;
}

const SIGNATURE_STORAGE_KEY = 'falcon_erp_signature_assets_v1';
const SIGNATURE_EVENT_NAME = 'falcon-signature-assets-updated';
const APP_STATE_STORAGE_KEYS = ['falcon_rod_erp_state_v1', 'falcon_erp_state_v1'];
const IDB_NAME = 'falcon_erp_media_vault_v1';
const IDB_STORE = 'signature_assets';
const IDB_RECORD_KEY = 'current_assets';

let memorySignatureCache: SignatureAssets = {};
const pdfRasterPngCache = new Map<string, string>();
let idbHydrationStarted = false;

function cleanAssetString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readFromLocalStorageSync(): SignatureAssets {
  if (typeof window === 'undefined') return {};
  let signatureUrl: string | undefined;
  let stampUrl: string | undefined;

  try {
    const raw = localStorage.getItem(SIGNATURE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      signatureUrl = cleanAssetString(parsed?.signatureUrl);
      stampUrl = cleanAssetString(parsed?.stampUrl);
    }
  } catch {
    // Ignore parse error and check ERP state fallback
  }

  if (!signatureUrl || !stampUrl) {
    for (const key of APP_STATE_STORAGE_KEYS) {
      try {
        const appRaw = localStorage.getItem(key);
        if (!appRaw) continue;
        const appParsed = JSON.parse(appRaw);
        if (!signatureUrl) {
          signatureUrl = cleanAssetString(appParsed?.signatureUrl);
        }
        if (!stampUrl) {
          stampUrl = cleanAssetString(appParsed?.stampUrl) || cleanAssetString(appParsed?.sigStampImg);
        }
        if (signatureUrl && stampUrl) break;
      } catch {
        // Ignore fallback parse error
      }
    }
  }

  return { signatureUrl, stampUrl };
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistToIndexedDbVault(assets: SignatureAssets): Promise<void> {
  const db = await openVaultDb();
  if (!db) return;
  try {
    await new Promise<void>(resolve => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(assets, IDB_RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB write failures
  } finally {
    db.close();
  }
}

async function readFromIndexedDbVault(): Promise<SignatureAssets | null> {
  const db = await openVaultDb();
  if (!db) return null;
  try {
    return await new Promise<SignatureAssets | null>(resolve => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (val && typeof val === 'object') {
          resolve({
            signatureUrl: cleanAssetString(val.signatureUrl),
            stampUrl: cleanAssetString(val.stampUrl)
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

/**
 * Pre-rasterizes WebP/SVG/remote URLs into PNG data URIs so jsPDF always renders them cleanly.
 */
function warmPdfRasterCacheForUrl(url: string | undefined): void {
  if (!url || typeof window === 'undefined' || typeof document === 'undefined') return;
  if (resolveJsPdfImageFormat(url) || pdfRasterPngCache.has(url)) return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const w = img.naturalWidth || 300;
      const h = img.naturalHeight || 140;
      const scale = Math.min(1, 480 / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngData = canvas.toDataURL('image/png');
      if (pngData.startsWith('data:image/png')) {
        pdfRasterPngCache.set(url, pngData);
      }
    } catch {
      // Ignore cross-origin rasterization failure
    }
  };
  img.src = url;
}

export function hydrateSignatureVaultFromDb(): void {
  if (idbHydrationStarted || typeof window === 'undefined') return;
  idbHydrationStarted = true;
  readFromIndexedDbVault()
    .then(idbAssets => {
      if (!idbAssets) return;
      const localNow = readFromLocalStorageSync();
      const mergedSig = memorySignatureCache.signatureUrl || localNow.signatureUrl || idbAssets.signatureUrl;
      const mergedStamp = memorySignatureCache.stampUrl || localNow.stampUrl || idbAssets.stampUrl;
      if (mergedSig !== memorySignatureCache.signatureUrl || mergedStamp !== memorySignatureCache.stampUrl) {
        memorySignatureCache = { signatureUrl: mergedSig, stampUrl: mergedStamp };
        warmPdfRasterCacheForUrl(mergedSig);
        warmPdfRasterCacheForUrl(mergedStamp);
        window.dispatchEvent(new CustomEvent(SIGNATURE_EVENT_NAME, { detail: memorySignatureCache }));
      }
    })
    .catch(() => {});
}

/**
 * Retrieves saved digital signature and official rubber stamp data URLs.
 * Reads in-memory cache, dedicated signature localStorage, ERP state vaults (including legacy sigStampImg),
 * and kicks off IndexedDB hydration if localStorage quota stripped them.
 */
export function getSavedSignatureAssets(): SignatureAssets {
  if (typeof window === 'undefined') return {};
  hydrateSignatureVaultFromDb();

  const lsAssets = readFromLocalStorageSync();
  const signatureUrl = memorySignatureCache.signatureUrl || lsAssets.signatureUrl;
  const stampUrl = memorySignatureCache.stampUrl || lsAssets.stampUrl;

  if (signatureUrl) memorySignatureCache.signatureUrl = signatureUrl;
  if (stampUrl) memorySignatureCache.stampUrl = stampUrl;

  warmPdfRasterCacheForUrl(signatureUrl);
  warmPdfRasterCacheForUrl(stampUrl);

  return { signatureUrl, stampUrl };
}

/**
 * Persists digital signature and official stamp URLs into memory cache, localStorage, IndexedDB,
 * and broadcasts live updates.
 */
export function saveSignatureAssets(
  signatureUrl: string | undefined,
  stampUrl: string | undefined
): SignatureAssets {
  const normalized: SignatureAssets = {
    signatureUrl: cleanAssetString(signatureUrl),
    stampUrl: cleanAssetString(stampUrl)
  };

  memorySignatureCache = { ...normalized };
  warmPdfRasterCacheForUrl(normalized.signatureUrl);
  warmPdfRasterCacheForUrl(normalized.stampUrl);

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SIGNATURE_STORAGE_KEY, JSON.stringify(normalized));
    } catch (err) {
      console.warn('Could not save signature assets to localStorage:', err);
    }

    persistToIndexedDbVault(normalized).catch(() => {});
    window.dispatchEvent(new CustomEvent(SIGNATURE_EVENT_NAME, { detail: normalized }));
  }

  return normalized;
}

export function subscribeToSignatureAssets(callback: (assets: SignatureAssets) => void): () => void {
  const handler = (e: Event) => {
    const custom = e as CustomEvent<SignatureAssets>;
    callback(custom.detail || getSavedSignatureAssets());
  };

  if (typeof window !== 'undefined') {
    hydrateSignatureVaultFromDb();
    window.addEventListener(SIGNATURE_EVENT_NAME, handler);
    window.addEventListener('storage', handler);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(SIGNATURE_EVENT_NAME, handler);
      window.removeEventListener('storage', handler);
    }
  };
}

/**
 * Resolves jsPDF-compatible format string ('PNG' | 'JPEG') for a data URI.
 */
export function resolveJsPdfImageFormat(src: string): 'PNG' | 'JPEG' | null {
  if (!src || typeof src !== 'string') return null;
  const lower = src.slice(0, 64).toLowerCase();
  if (lower.startsWith('data:image/jpeg') || lower.startsWith('data:image/jpg')) return 'JPEG';
  if (lower.startsWith('data:image/png')) return 'PNG';
  return null;
}

/**
 * Returns a jsPDF-ready { src, format } pair, pulling from the pre-rasterized PNG cache
 * if the stored signature or stamp asset was originally WebP, SVG, or URL-based.
 */
export function getPdfReadySignatureAsset(
  rawUrl: string | undefined
): { src: string; fmt: 'PNG' | 'JPEG' } | null {
  if (!rawUrl) return null;
  const directFmt = resolveJsPdfImageFormat(rawUrl);
  if (directFmt) return { src: rawUrl, fmt: directFmt };
  const cachedPng = pdfRasterPngCache.get(rawUrl);
  if (cachedPng) return { src: cachedPng, fmt: 'PNG' };
  warmPdfRasterCacheForUrl(rawUrl);
  return null;
}

/**
 * Ensures non-PNG/JPEG assets (e.g. WebP, SVG, external URLs) are rasterized into
 * the synchronous jsPDF cache before generating a PDF document.
 */
export async function ensurePdfReadySignatureAsset(
  rawUrl: string | undefined
): Promise<{ src: string; fmt: 'PNG' | 'JPEG' } | null> {
  if (!rawUrl) return null;
  const syncReady = getPdfReadySignatureAsset(rawUrl);
  if (syncReady) return syncReady;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || 300;
        const h = img.naturalHeight || 140;
        const scale = Math.min(1, 480 / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngData = canvas.toDataURL('image/png');
        if (pngData.startsWith('data:image/png')) {
          pdfRasterPngCache.set(rawUrl, pngData);
          resolve({ src: pngData, fmt: 'PNG' });
          return;
        }
      } catch {
        // Ignore cross-origin rasterization error
      }
      resolve(null);
    };
    img.onerror = () => resolve(null);
    img.src = rawUrl;
  });
}

export async function warmPdfSignatureAssetsForExport(): Promise<void> {
  const assets = getSavedSignatureAssets();
  await Promise.all([
    ensurePdfReadySignatureAsset(assets.signatureUrl),
    ensurePdfReadySignatureAsset(assets.stampUrl)
  ]);
}

function makeLightBackgroundTransparent(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const minC = Math.min(r, g, b);
      const maxC = Math.max(r, g, b);
      // Remove near-white neutral paper tones while feathering edges smoothly
      if (minC > 224 && maxC - minC < 28) {
        data[i + 3] = 0;
      } else if (minC > 195 && maxC - minC < 32) {
        const fade = Math.max(0, Math.min(1, (224 - minC) / 29));
        data[i + 3] = Math.round(a * fade);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore pixel processing failures on tainted canvases
  }
}

/**
 * Compresses and normalizes an uploaded signature/stamp image file to a crisp
 * transparent PNG (max 420px) so it embeds cleanly in jsPDF, Canvas JPG, and Print views
 * without overflowing localStorage or Firestore size limits.
 */
export function normalizeSignatureImageFile(
  file: File,
  maxDimension: number = 420,
  options?: { removeWhiteBg?: boolean }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = ev => {
      const rawDataUrl = ev.target?.result as string;
      if (!rawDataUrl) {
        reject(new Error('Empty image data'));
        return;
      }

      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
      img.onload = () => {
        try {
          const origW = img.naturalWidth || img.width || 300;
          const origH = img.naturalHeight || img.height || 140;
          const scale = Math.min(1, maxDimension / Math.max(origW, origH));
          const targetW = Math.max(1, Math.round(origW * scale));
          const targetH = Math.max(1, Math.round(origH * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          if (options?.removeWhiteBg) {
            makeLightBackgroundTransparent(ctx, targetW, targetH);
          }
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Draws an image onto Canvas while preserving its natural aspect ratio inside a target box.
 */
export function drawImageContained(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  align: 'left' | 'center' | 'right' = 'center'
) {
  const natW = img.naturalWidth || img.width || boxW;
  const natH = img.naturalHeight || img.height || boxH;
  if (natW <= 0 || natH <= 0) return;

  const scale = Math.min(boxW / natW, boxH / natH);
  const drawW = natW * scale;
  const drawH = natH * scale;
  const drawY = boxY + (boxH - drawH) / 2;
  const drawX =
    align === 'left'
      ? boxX
      : align === 'right'
      ? boxX + boxW - drawW
      : boxX + (boxW - drawW) / 2;

  ctx.drawImage(img, drawX, drawY, drawW, drawH);
}

/**
 * Draws an image onto a jsPDF document while preserving natural aspect ratio inside a target box.
 */
export function drawJsPdfImageContained(
  doc: any,
  src: string,
  fmt: 'PNG' | 'JPEG',
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
) {
  if (!src || boxW <= 0 || boxH <= 0) return;
  try {
    const props = typeof doc.getImageProperties === 'function' ? doc.getImageProperties(src) : null;
    const natW = props?.width || boxW;
    const natH = props?.height || boxH;
    const scale = Math.min(boxW / Math.max(1, natW), boxH / Math.max(1, natH));
    const drawW = natW * scale;
    const drawH = natH * scale;
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH) / 2;
    doc.addImage(src, fmt, drawX, drawY, drawW, drawH, undefined, 'FAST');
  } catch {
    try {
      doc.addImage(src, fmt, boxX, boxY, boxW, boxH, undefined, 'FAST');
    } catch {
      // Ignore invalid image encoding
    }
  }
}

if (typeof window !== 'undefined') {
  hydrateSignatureVaultFromDb();
}
