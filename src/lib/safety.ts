import type { DashboardTemplate } from '../types.ts';
import { getTodayISO } from './utils.ts';

export const DASHBOARD_TEMPLATE_STORAGE_KEY = 'medibridge_dashboard_template';

export const DASHBOARD_TEMPLATES: Array<{ id: DashboardTemplate; labelKey: 'templateClinical' | 'templateCompact' | 'templateFocus'; desc: string }> = [
  { id: 'clinical', labelKey: 'templateClinical', desc: 'Balanced hero, KPIs, and 2-column care layout' },
  { id: 'compact', labelKey: 'templateCompact', desc: 'Dense single-column schedule with quick actions' },
  { id: 'focus', labelKey: 'templateFocus', desc: 'Refill & expiry safety first alongside next dose' },
];

export function loadSavedTemplate(): DashboardTemplate {
  if (typeof window === 'undefined') return 'clinical';
  try {
    const raw = window.localStorage.getItem(DASHBOARD_TEMPLATE_STORAGE_KEY);
    if (raw === 'clinical' || raw === 'compact' || raw === 'focus') return raw;
  } catch {
    // Ignore storage error
  }
  return 'clinical';
}

export function saveTemplateLocal(tpl: DashboardTemplate): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DASHBOARD_TEMPLATE_STORAGE_KEY, tpl);
  } catch {
    // Ignore storage error
  }
}

export type ExpiryState = 'EXPIRED' | 'EXPIRING_SOON' | 'VALID' | 'NONE';

export interface ExpiryInfo {
  state: ExpiryState;
  daysDiff: number | null;
}

export function getExpiryStatus(expiryDate: string | null | undefined, todayISO: string = getTodayISO()): ExpiryInfo {
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
    return { state: 'NONE', daysDiff: null };
  }
  const [ey, em, ed] = expiryDate.split('-').map(Number);
  const [ty, tm, td] = todayISO.split('-').map(Number);
  const expUtc = Date.UTC(ey, em - 1, ed);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const daysDiff = Math.round((expUtc - todayUtc) / (1000 * 60 * 60 * 24));

  if (daysDiff < 0) return { state: 'EXPIRED', daysDiff };
  if (daysDiff <= 30) return { state: 'EXPIRING_SOON', daysDiff };
  return { state: 'VALID', daysDiff };
}

export type DosageLimitLevel = 'OK' | 'APPROACHING' | 'EXCEEDED' | 'NONE';

export interface DosageLimitStatus {
  consumedUnits: number;
  nextUnits: number;
  limitUnits: number | null;
  level: DosageLimitLevel;
}

export function getDosageLimitStatus(
  takenSlotsCount: number,
  doseCount: number,
  maxDailyDoses: number | null | undefined,
): DosageLimitStatus {
  const consumedUnits = Math.max(0, takenSlotsCount) * Math.max(1, doseCount);
  const nextUnits = consumedUnits + Math.max(1, doseCount);

  if (!maxDailyDoses || maxDailyDoses <= 0) {
    return { consumedUnits, nextUnits, limitUnits: null, level: 'NONE' };
  }

  if (consumedUnits > maxDailyDoses) {
    return { consumedUnits, nextUnits, limitUnits: maxDailyDoses, level: 'EXCEEDED' };
  }
  if (consumedUnits === maxDailyDoses || consumedUnits >= Math.ceil(maxDailyDoses * 0.75)) {
    return { consumedUnits, nextUnits, limitUnits: maxDailyDoses, level: 'APPROACHING' };
  }
  return { consumedUnits, nextUnits, limitUnits: maxDailyDoses, level: 'OK' };
}

export interface ImageClarityResult {
  isClear: boolean;
  reason: 'missing' | 'load_error' | 'low_resolution' | 'bad_aspect' | 'blurry' | 'ok';
  width: number;
  height: number;
}

/**
 * Client-side image clarity check using resolution, aspect ratio, and a lightweight
 * canvas Laplacian variance sharpness estimate for uploaded or local images.
 */
export function checkImageClarity(src: string | null | undefined): Promise<ImageClarityResult> {
  if (!src) {
    return Promise.resolve({ isClear: false, reason: 'missing', width: 0, height: 0 });
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;

      if (width < 180 || height < 120) {
        resolve({ isClear: false, reason: 'low_resolution', width, height });
        return;
      }
      const ratio = width / height;
      if (ratio < 0.25 || ratio > 4.2) {
        resolve({ isClear: false, reason: 'bad_aspect', width, height });
        return;
      }

      try {
        const sampleW = 64;
        const sampleH = 64;
        const canvas = document.createElement('canvas');
        canvas.width = sampleW;
        canvas.height = sampleH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ isClear: true, reason: 'ok', width, height });
          return;
        }
        ctx.drawImage(img, 0, 0, sampleW, sampleH);
        const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

        // Compute grayscale luminance
        const gray = new Float32Array(sampleW * sampleH);
        for (let i = 0; i < sampleW * sampleH; i++) {
          gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
        }

        // Compute discrete Laplacian variance (blur detector)
        let sum = 0;
        let sumSq = 0;
        let count = 0;
        for (let y = 1; y < sampleH - 1; y++) {
          for (let x = 1; x < sampleW - 1; x++) {
            const idx = y * sampleW + x;
            const lap =
              -4 * gray[idx] + gray[idx - 1] + gray[idx + 1] + gray[idx - sampleW] + gray[idx + sampleW];
            sum += lap;
            sumSq += lap * lap;
            count++;
          }
        }
        const mean = sum / Math.max(1, count);
        const variance = sumSq / Math.max(1, count) - mean * mean;

        if (variance < 18) {
          resolve({ isClear: false, reason: 'blurry', width, height });
          return;
        }
        resolve({ isClear: true, reason: 'ok', width, height });
      } catch {
        // Canvas tainted by CORS or restricted context — fall back to resolution check
        resolve({ isClear: true, reason: 'ok', width, height });
      }
    };

    img.onerror = () => {
      resolve({ isClear: false, reason: 'load_error', width: 0, height: 0 });
    };

    img.src = src;
  });
}

export function getDefaultDosageLimitForMedicine(name: string, strength: string, dosageForm: string): {
  maxDailyDosage: string;
  maxDailyDoses: number;
} {
  const n = `${name} ${strength}`.toLowerCase();
  if (n.includes('dolo') || n.includes('paracetamol') || n.includes('crocin')) {
    return { maxDailyDosage: 'Max 4000 mg/day (do not exceed 4–6 tablets)', maxDailyDoses: 4 };
  }
  if (n.includes('ibuprofen') || n.includes('brufen')) {
    return { maxDailyDosage: 'Max 1200 mg/day OTC (max 3 tablets)', maxDailyDoses: 3 };
  }
  if (n.includes('cetirizine') || n.includes('zyrtec') || n.includes('allegra') || n.includes('fexofenadine')) {
    return { maxDailyDosage: 'Max 1 tablet in 24 hours', maxDailyDoses: 1 };
  }
  if (n.includes('omez') || n.includes('omeprazole') || n.includes('pan-d') || n.includes('pantoprazole')) {
    return { maxDailyDosage: 'Max 1 capsule daily before breakfast', maxDailyDoses: 1 };
  }
  if (dosageForm.toLowerCase().includes('syrup')) {
    return { maxDailyDosage: 'Max 3 measured doses (30 ml) per day', maxDailyDoses: 3 };
  }
  if (dosageForm.toLowerCase().includes('inhaler')) {
    return { maxDailyDosage: 'Max 4–8 puffs per day as prescribed', maxDailyDoses: 4 };
  }
  if (dosageForm.toLowerCase().includes('drop')) {
    return { maxDailyDosage: 'Max 3 applications per day', maxDailyDoses: 3 };
  }
  return { maxDailyDosage: 'Max 2–3 units per day (follow label/doctor)', maxDailyDoses: 3 };
}
