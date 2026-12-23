const GENERIC_FALLBACK_PATHS = new Set([
  '/images/medicines/tablet.jpg',
  '/images/medicines/capsule.jpg',
  '/images/medicines/syrup.jpg',
  '/images/medicines/inhaler.jpg',
  '/images/medicines/drops.jpg',
  '/src/assets/images/med_tablets_blister_1797681228667.jpg',
  '/src/assets/images/med_capsules_teal_1797681229172.jpg',
  '/src/assets/images/med_syrup_bottle_1797681227045.jpg',
  '/src/assets/images/med_inhaler_device_1797681228313.jpg',
  '/src/assets/images/med_drops_vial_1797681229056.jpg',
]);

export const MEDICINE_IMAGE_BY_FORM: Record<string, string> = {
  tablet: '',
  capsule: '',
  syrup: '',
  inhaler: '',
  drops: '',
};

export const PILL_IMAGES: ReadonlyArray<{ label: string; form: string; url: string }> = [];

/**
 * Returns the exact medicine-specific asset URL or uploaded image data URI.
 * Never substitutes a generic shared stock photo used by other medicines —
 * returns empty string when no unique image exists so MedicineImage renders a
 * clean neutral placeholder displaying the medicine icon and name.
 */
export function getLocalMedicineImageForForm(_dosageForm?: string | null): string {
  return '';
}

export function resolveMedicineImage(src?: string | null, _dosageForm?: string | null): string {
  if (!src || typeof src !== 'string') return '';
  const trimmed = src.trim();
  if (!trimmed) return '';
  if (GENERIC_FALLBACK_PATHS.has(trimmed)) return '';
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (trimmed.startsWith('/images/medicines/')) return trimmed;
  if (trimmed.startsWith('/assets/')) return trimmed;
  if (trimmed.startsWith('/images/')) return trimmed;
  return '';
}

/**
 * Checks whether a submitted medicine image URL is a trusted local asset path.
 */
export function isAllowedMedicineImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || GENERIC_FALLBACK_PATHS.has(trimmed)) return false;
  return (
    trimmed.startsWith('/images/medicines/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/images/')
  );
}
