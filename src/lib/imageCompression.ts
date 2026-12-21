export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  wasCompressed: boolean;
}

const DEFAULT_MAX_DIMENSION = 1280;
const DEFAULT_MAX_BYTES = 420 * 1024; // ~420 KB binary target for fast uploads

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.round((base64.length * 3) / 4);
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    img.src = dataUrl;
  });
}

export async function compressImageForScan(
  file: File,
  options?: { maxDimension?: number; maxBytes?: number; minQuality?: number },
): Promise<CompressedImageResult> {
  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  const minQuality = options?.minQuality ?? 0.45;

  const originalDataUrl = await readFileAsDataUrl(file);
  const originalBytes = file.size || estimateBase64Bytes(originalDataUrl);

  // If already small JPEG/WebP, still check dimensions so vision scanning is fast
  const img = await loadImage(originalDataUrl);
  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;

  if (targetW > maxDimension || targetH > maxDimension) {
    const scale = maxDimension / Math.max(targetW, targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      dataUrl: originalDataUrl,
      mimeType: file.type || 'image/jpeg',
      originalBytes,
      compressedBytes: originalBytes,
      width: img.naturalWidth,
      height: img.naturalHeight,
      wasCompressed: false,
    };
  }

  // White background for PNG/transparent prescription or strip photos
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let quality = originalBytes > maxBytes ? 0.78 : 0.86;
  let bestUrl = canvas.toDataURL('image/jpeg', quality);
  let bestBytes = estimateBase64Bytes(bestUrl);

  while (bestBytes > maxBytes && quality > minQuality) {
    quality = Math.max(minQuality, quality - 0.12);
    bestUrl = canvas.toDataURL('image/jpeg', quality);
    bestBytes = estimateBase64Bytes(bestUrl);
  }

  // If still oversized, scale down once more
  if (bestBytes > maxBytes && Math.max(targetW, targetH) > 840) {
    const scale = 840 / Math.max(targetW, targetH);
    canvas.width = Math.max(1, Math.round(targetW * scale));
    canvas.height = Math.max(1, Math.round(targetH * scale));
    const ctx2 = canvas.getContext('2d');
    if (ctx2) {
      ctx2.fillStyle = '#ffffff';
      ctx2.fillRect(0, 0, canvas.width, canvas.height);
      ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
      bestUrl = canvas.toDataURL('image/jpeg', 0.68);
      bestBytes = estimateBase64Bytes(bestUrl);
      targetW = canvas.width;
      targetH = canvas.height;
    }
  }

  return {
    dataUrl: bestUrl,
    mimeType: 'image/jpeg',
    originalBytes,
    compressedBytes: bestBytes,
    width: targetW,
    height: targetH,
    wasCompressed: bestBytes < originalBytes || originalDataUrl.length !== bestUrl.length,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function fetchWithTimeoutAndRetry(
  input: RequestInfo | URL,
  init: RequestInit,
  options?: { timeoutMs?: number; retries?: number },
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? 25000;
  const retries = options?.retries ?? 1;
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(input, { ...init, signal: controller.signal });
      window.clearTimeout(timer);
      return response;
    } catch (err) {
      window.clearTimeout(timer);
      lastError = err;
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const isNetwork =
        err instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(err.message);
      if (attempt < retries && (isAbort || isNetwork)) {
        await new Promise((r) => window.setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      if (isAbort || isNetwork) {
        throw new Error(
          'Upload timed out or failed to reach the server. Please crop or compress the photo under 500 KB (or take a closer, clearer shot) and try again.',
        );
      }
      throw err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Photo upload failed. Please try a smaller compressed photo under 500 KB.');
}
