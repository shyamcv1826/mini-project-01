export const MEDICINE_IMAGE_BY_FORM: Record<string, string> = {
  tablet: '/images/medicines/tablet.jpg',
  capsule: '/images/medicines/capsule.jpg',
  syrup: '/images/medicines/syrup.jpg',
  inhaler: '/images/medicines/inhaler.jpg',
  drops: '/images/medicines/drops.jpg',
};

export const PILL_IMAGES = [
  { label: 'Tablets', form: 'Tablet', url: '/images/medicines/tablet.jpg' },
  { label: 'Capsules', form: 'Capsule', url: '/images/medicines/capsule.jpg' },
  { label: 'Syrup', form: 'Syrup', url: '/images/medicines/syrup.jpg' },
  { label: 'Inhaler', form: 'Inhaler', url: '/images/medicines/inhaler.jpg' },
  { label: 'Drops', form: 'Drops', url: '/images/medicines/drops.jpg' },
] as const;

const LEGACY_ASSET_MAP: Record<string, string> = {
  '/src/assets/images/med_tablets_blister_1797681228667.jpg': '/images/medicines/tablet.jpg',
  '/src/assets/images/med_capsules_teal_1797681229172.jpg': '/images/medicines/capsule.jpg',
  '/src/assets/images/med_syrup_bottle_1797681227045.jpg': '/images/medicines/syrup.jpg',
  '/src/assets/images/med_inhaler_device_1797681228313.jpg': '/images/medicines/inhaler.jpg',
  '/src/assets/images/med_drops_vial_1797681229056.jpg': '/images/medicines/drops.jpg',
};

export function getLocalMedicineImageForForm(dosageForm?: string | null): string {
  const form = (dosageForm || 'tablet').toLowerCase();
  if (form.includes('syrup') || form.includes('liquid') || form.includes('suspension') || form.includes('solution')) {
    return MEDICINE_IMAGE_BY_FORM.syrup;
  }
  if (form.includes('inhaler') || form.includes('rotacap') || form.includes('spray') || form.includes('nebulizer')) {
    return MEDICINE_IMAGE_BY_FORM.inhaler;
  }
  if (form.includes('drop') || form.includes('ophthalmic') || form.includes('eye') || form.includes('ear') || form.includes('nasal')) {
    return MEDICINE_IMAGE_BY_FORM.drops;
  }
  if (form.includes('capsule') || form.includes('softgel')) {
    return MEDICINE_IMAGE_BY_FORM.capsule;
  }
  return MEDICINE_IMAGE_BY_FORM.tablet;
}

/**
 * Resolves any medicine/reminder image URL to a reliable local asset or data URI.
 * Legacy `/src/assets/images/...` paths and empty/broken external URLs are mapped
 * straight to `/images/medicines/*.jpg` so photos render identically in dev and production.
 */
export function resolveMedicineImage(src?: string | null, dosageForm?: string | null): string {
  const fallback = getLocalMedicineImageForForm(dosageForm);
  if (!src || typeof src !== 'string') return fallback;
  const trimmed = src.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (LEGACY_ASSET_MAP[trimmed]) return LEGACY_ASSET_MAP[trimmed];
  if (trimmed.startsWith('/images/medicines/')) return trimmed;
  if (trimmed.startsWith('/assets/')) return trimmed;
  if (trimmed.startsWith('/images/')) return trimmed;
  // External hotlink-restricted or unknown paths fall back to verified local assets
  return fallback;
}

/**
 * Checks whether a submitted reminder image URL is a trusted local asset path.
 */
export function isAllowedMedicineImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('/images/medicines/') ||
    trimmed.startsWith('/src/assets/images/') ||
    trimmed.startsWith('/assets/')
  );
}
