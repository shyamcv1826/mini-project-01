import {
  getPhoneRuleForCountry,
  normalizePhoneInput,
  sanitizePhoneDigits,
  validatePhone,
} from './validation.ts';

export interface CountryOption {
  iso: string;
  name: string;
  dialCode: string;
  flag: string;
}

export const COUNTRY_CODES: CountryOption[] = [
  { iso: 'IN', name: 'India', dialCode: '+91', flag: '🇮🇳' },
  { iso: 'US', name: 'United States', dialCode: '+1', flag: '🇺🇸' },
  { iso: 'CA', name: 'Canada', dialCode: '+1', flag: '🇨🇦' },
  { iso: 'GB', name: 'United Kingdom', dialCode: '+44', flag: '🇬🇧' },
  { iso: 'AU', name: 'Australia', dialCode: '+61', flag: '🇦🇺' },
  { iso: 'SG', name: 'Singapore', dialCode: '+65', flag: '🇸🇬' },
  { iso: 'AE', name: 'United Arab Emirates', dialCode: '+971', flag: '🇦🇪' },
  { iso: 'DE', name: 'Germany', dialCode: '+49', flag: '🇩🇪' },
  { iso: 'FR', name: 'France', dialCode: '+33', flag: '🇫🇷' },
  { iso: 'JP', name: 'Japan', dialCode: '+81', flag: '🇯🇵' },
  { iso: 'NZ', name: 'New Zealand', dialCode: '+64', flag: '🇳🇿' },
  { iso: 'MY', name: 'Malaysia', dialCode: '+60', flag: '🇲🇾' },
  { iso: 'PH', name: 'Philippines', dialCode: '+63', flag: '🇵🇭' },
  { iso: 'ZA', name: 'South Africa', dialCode: '+27', flag: '🇿🇦' },
];

const TIMEZONE_TO_ISO: Record<string, string> = {
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Singapore': 'SG',
  'Asia/Dubai': 'AE',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Manila': 'PH',
  'Asia/Tokyo': 'JP',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Pacific/Auckland': 'NZ',
  'Africa/Johannesburg': 'ZA',
};

export function detectDefaultCountryCode(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) {
      if (TIMEZONE_TO_ISO[tz]) {
        const match = COUNTRY_CODES.find((c) => c.iso === TIMEZONE_TO_ISO[tz]);
        if (match) return match.dialCode;
      }
      if (tz.startsWith('America/')) {
        return tz.includes('Toronto') || tz.includes('Vancouver') ? '+1' : '+1';
      }
    }
    const lang = navigator.language || '';
    const region = lang.split('-')[1]?.toUpperCase();
    if (region) {
      const match = COUNTRY_CODES.find((c) => c.iso === region);
      if (match) return match.dialCode;
    }
  } catch {
    // Fallback to +91
  }
  return '+91';
}

export function sanitizeTenDigits(raw: string, countryCode = '+91'): string {
  return sanitizePhoneDigits(raw, countryCode);
}

export function isValidTenDigitPhone(digits: string, countryCode = '+91'): boolean {
  return validatePhone(digits, countryCode).valid;
}

export { getPhoneRuleForCountry, normalizePhoneInput, sanitizePhoneDigits, validatePhone };

