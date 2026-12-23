import {
  EMAIL_MUST_START_WITH_LETTER_ERROR,
  EMAIL_STARTS_WITH_LETTER_REGEX,
  GMAIL_STARTS_WITH_LETTER_REGEX,
  validateEmailStartsWithLetter,
} from '../../shared/validation.ts';

export {
  EMAIL_MUST_START_WITH_LETTER_ERROR,
  EMAIL_STARTS_WITH_LETTER_REGEX,
  GMAIL_STARTS_WITH_LETTER_REGEX,
  validateEmailStartsWithLetter,
};

export interface PasswordPolicyResult {
  valid: boolean;
  error?: string;
  checks: {
    minLength: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    special: boolean;
  };
}

export function validatePasswordPolicy(password: string): PasswordPolicyResult {
  const value = typeof password === 'string' ? password : '';
  const checks = {
    minLength: value.length >= 8,
    uppercase: /[A-Z]/.test(value),
    lowercase: /[a-z]/.test(value),
    number: /[0-9]/.test(value),
    special: /[^A-Za-z0-9\s]/.test(value),
  };

  if (!checks.minLength) {
    return { valid: false, error: 'Password must be at least 8 characters long.', checks };
  }
  if (!checks.uppercase) {
    return { valid: false, error: 'Password must include at least one uppercase letter.', checks };
  }
  if (!checks.lowercase) {
    return { valid: false, error: 'Password must include at least one lowercase letter.', checks };
  }
  if (!checks.number) {
    return { valid: false, error: 'Password must include at least one number.', checks };
  }
  if (!checks.special) {
    return { valid: false, error: 'Password must include at least one special character (e.g. @, #, !, $).', checks };
  }

  return { valid: true, checks };
}

export function getViolatedPasswordRules(password: string): string[] {
  const { checks } = validatePasswordPolicy(password);
  const violations: string[] = [];
  if (!checks.minLength) violations.push('at least 8 characters');
  if (!checks.uppercase) violations.push('an uppercase letter (A–Z)');
  if (!checks.lowercase) violations.push('a lowercase letter (a–z)');
  if (!checks.number) violations.push('a number (0–9)');
  if (!checks.special) violations.push('a special character (e.g. @, #, !, $)');
  return violations;
}

export function formatPasswordViolationsError(password: string): string | null {
  const violations = getViolatedPasswordRules(password);
  if (violations.length === 0) return null;
  return `Password needs ${violations.join(', ')}.`;
}

export function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export const EMAIL_UPPERCASE_ERROR = 'Gmail/email addresses must be in lowercase (no capital letters).';

export interface EmailValidationResult {
  valid: boolean;
  normalized: string;
  code?: 'INVALID_EMAIL_CASE' | 'INVALID_EMAIL_FORMAT' | 'INVALID_EMAIL_START';
  error?: string;
}

export function validateEmail(email: string): EmailValidationResult {
  const raw = typeof email === 'string' ? email : String(email || '');
  const trimmed = raw.trim();
  const normalized = trimmed.toLowerCase();

  if (!trimmed) {
    return { valid: false, normalized, code: 'INVALID_EMAIL_FORMAT', error: 'Email address is required.' };
  }
  if (/[A-Z]/.test(trimmed)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_CASE',
      error: EMAIL_UPPERCASE_ERROR,
    };
  }
  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Email address cannot contain spaces.',
    };
  }
  if (trimmed.length > 254) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Email address is too long.',
    };
  }

  const parts = trimmed.split('@');
  if (parts.length !== 2) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Please enter a valid email address.',
    };
  }

  const [local, domain] = parts;
  if (!local || !domain) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Please enter a valid email address.',
    };
  }

  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Email cannot start/end with a dot or contain consecutive dots (..).',
    };
  }

  // Must start with an ASCII alphabet letter (a-z or A-Z)
  if (!/^[a-zA-Z]/.test(trimmed)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_START',
      error: EMAIL_MUST_START_WITH_LETTER_ERROR,
    };
  }

  const isGmailDomain = domain === 'gmail.com' || domain === 'googlemail.com';
  if (isGmailDomain) {
    if (domain === 'gmail.com' && !GMAIL_STARTS_WITH_LETTER_REGEX.test(normalized)) {
      return {
        valid: false,
        normalized,
        code: 'INVALID_EMAIL_FORMAT',
        error: 'Gmail addresses must start with a letter and may only contain lowercase letters, numbers, and single dots.',
      };
    }
    if (local.length < 6 || local.length > 30) {
      return {
        valid: false,
        normalized,
        code: 'INVALID_EMAIL_FORMAT',
        error: 'Gmail usernames must be 6–30 characters long.',
      };
    }
    if (!/^[a-z0-9.]+$/.test(local)) {
      return {
        valid: false,
        normalized,
        code: 'INVALID_EMAIL_FORMAT',
        error: 'Gmail addresses may only contain lowercase letters, numbers, and single dots.',
      };
    }
    return { valid: true, normalized };
  }

  // Non-Gmail domain: still strictly lowercase, no consecutive/edge dots, valid domain labels
  const localOk = local.length >= 1 && local.length <= 64 && /^[a-z0-9][a-z0-9._%+-]*[a-z0-9]$|^[a-z0-9]$/.test(local);
  const domainOk = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain);
  if (!localOk || !domainOk || domain.includes('..')) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Please enter a valid email address.',
    };
  }

  return { valid: true, normalized };
}

export interface LoginIdentifierResult {
  valid: boolean;
  kind: 'email' | 'phone' | 'username' | 'invalid';
  normalized: string;
  phoneE164?: string;
  phoneDigits?: string;
  code?: 'INVALID_EMAIL_CASE' | 'INVALID_IDENTIFIER' | 'INVALID_EMAIL_START';
  error?: string;
}

export function validateLoginIdentifier(rawIdentifier: string): LoginIdentifierResult {
  const trimmed = String(rawIdentifier || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      kind: 'invalid',
      normalized: '',
      code: 'INVALID_IDENTIFIER',
      error: 'Please enter your email, 10-digit mobile number, or username.',
    };
  }

  // Email path: normalize whitespace & case, then enforce shared letter-start regex
  if (trimmed.includes('@')) {
    const emailCheck = validateEmailStartsWithLetter(trimmed);
    if (!emailCheck.valid) {
      return {
        valid: false,
        kind: 'invalid',
        normalized: emailCheck.normalized,
        code: emailCheck.code === 'INVALID_EMAIL_START' ? 'INVALID_EMAIL_START' : 'INVALID_IDENTIFIER',
        error: emailCheck.error,
      };
    }
    return { valid: true, kind: 'email', normalized: emailCheck.normalized };
  }

  // Indian mobile path (only digits / formatting / optional +91 or 91 prefix)
  if (/^[+\d\s\-().]+$/.test(trimmed)) {
    const parsed = normalizePhoneInput(trimmed, '+91');
    const digits = parsed.digits;
    if (/^[6-9]\d{9}$/.test(digits)) {
      return {
        valid: true,
        kind: 'phone',
        normalized: `${parsed.countryCode}${digits}`,
        phoneE164: `${parsed.countryCode}${digits}`,
        phoneDigits: digits,
      };
    }
    return {
      valid: false,
      kind: 'invalid',
      normalized: digits,
      code: 'INVALID_IDENTIFIER',
      error: 'Please enter a valid 10-digit Indian mobile number starting with 6–9.',
    };
  }

  // Username path (starts with a letter)
  if (/^[A-Za-z][A-Za-z0-9._-]{2,29}$/.test(trimmed)) {
    return { valid: true, kind: 'username', normalized: trimmed.toLowerCase() };
  }

  return {
    valid: false,
    kind: 'invalid',
    normalized: trimmed,
    code: 'INVALID_IDENTIFIER',
    error: 'Enter a valid lowercase email, 10-digit Indian mobile number, or username.',
  };
}

export function normalizeUsername(username: string): string {
  return String(username || '').trim();
}

export function validateUsername(username: string): {
  valid: boolean;
  normalized: string;
  lower: string;
  error?: string;
} {
  const normalized = normalizeUsername(username);
  const lower = normalized.toLowerCase();
  if (!normalized) {
    return { valid: false, normalized, lower, error: 'Username is required.' };
  }
  if (!/^[A-Za-z]/.test(normalized)) {
    return { valid: false, normalized, lower, error: 'Username must start with a letter (A-Z).' };
  }
  if (normalized.length < 3 || normalized.length > 30) {
    return { valid: false, normalized, lower, error: 'Username must be between 3 and 30 characters.' };
  }
  if (!/^[A-Za-z][A-Za-z0-9._-]{2,29}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      lower,
      error: 'Username can only contain letters, numbers, dots, underscores, or hyphens.',
    };
  }
  return { valid: true, normalized, lower };
}

export interface CountryPhoneRule {
  dialCode: string;
  label: string;
  minDigits: number;
  maxDigits: number;
  pattern?: RegExp;
  patternError?: string;
}

export const COUNTRY_PHONE_RULES: Record<string, CountryPhoneRule> = {
  '+91': {
    dialCode: '+91',
    label: 'India',
    minDigits: 10,
    maxDigits: 10,
    pattern: /^[6-9]\d{9}$/,
    patternError: 'Indian mobile numbers (+91) must be 10 digits starting with 6, 7, 8, or 9.',
  },
  '+1': {
    dialCode: '+1',
    label: 'US/Canada',
    minDigits: 10,
    maxDigits: 10,
    pattern: /^[2-9]\d{2}[2-9]\d{6}$/,
    patternError: 'US/Canada numbers (+1) must be a valid 10-digit number.',
  },
  '+44': { dialCode: '+44', label: 'UK', minDigits: 10, maxDigits: 10 },
  '+61': { dialCode: '+61', label: 'Australia', minDigits: 9, maxDigits: 9 },
  '+65': { dialCode: '+65', label: 'Singapore', minDigits: 8, maxDigits: 8 },
  '+971': { dialCode: '+971', label: 'UAE', minDigits: 9, maxDigits: 9 },
  '+49': { dialCode: '+49', label: 'Germany', minDigits: 10, maxDigits: 11 },
  '+33': { dialCode: '+33', label: 'France', minDigits: 9, maxDigits: 9 },
  '+81': { dialCode: '+81', label: 'Japan', minDigits: 10, maxDigits: 10 },
  '+64': { dialCode: '+64', label: 'New Zealand', minDigits: 8, maxDigits: 10 },
  '+60': { dialCode: '+60', label: 'Malaysia', minDigits: 9, maxDigits: 10 },
  '+63': { dialCode: '+63', label: 'Philippines', minDigits: 10, maxDigits: 10 },
  '+27': { dialCode: '+27', label: 'South Africa', minDigits: 9, maxDigits: 9 },
};

const KNOWN_DIAL_CODES_SORTED = Object.keys(COUNTRY_PHONE_RULES).sort((a, b) => b.length - a.length);

export function getPhoneRuleForCountry(countryCode = '+91'): CountryPhoneRule {
  const code = String(countryCode || '+91').trim();
  return (
    COUNTRY_PHONE_RULES[code] ?? {
      dialCode: code || '+91',
      label: code || 'International',
      minDigits: 7,
      maxDigits: 15,
    }
  );
}

const BLOCKED_DUMMY_PHONES = new Set([
  '1234567890',
  '0123456789',
  '0987654321',
  '9876543210',
]);

function isSequentialDigits(digits: string): boolean {
  if (digits.length < 8) return false;
  let asc = true;
  let desc = true;
  for (let i = 1; i < digits.length; i++) {
    const prev = digits.charCodeAt(i - 1) - 48;
    const curr = digits.charCodeAt(i) - 48;
    if ((curr - prev + 10) % 10 !== 1) asc = false;
    if ((prev - curr + 10) % 10 !== 1) desc = false;
  }
  return asc || desc;
}

export function normalizePhoneInput(
  rawPhone: string,
  fallbackCountryCode = '+91',
): { countryCode: string; digits: string } {
  const fallback = String(fallbackCountryCode || '+91').trim() || '+91';
  // Strip spaces, hyphens, parentheses, and dots
  const stripped = String(rawPhone || '').replace(/[\s\-().]+/g, '');
  if (!stripped) {
    return { countryCode: fallback, digits: '' };
  }

  let countryCode = fallback;
  let rest = stripped;

  if (rest.startsWith('00')) {
    rest = `+${rest.slice(2)}`;
  }

  if (rest.startsWith('+')) {
    const matchedCode = KNOWN_DIAL_CODES_SORTED.find((code) => rest.startsWith(code));
    if (matchedCode) {
      countryCode = matchedCode;
      rest = rest.slice(matchedCode.length);
    } else {
      const unknownMatch = rest.match(/^(\+\d{1,3})(.+)$/);
      if (unknownMatch) {
        countryCode = unknownMatch[1];
        rest = unknownMatch[2];
      }
    }
  }

  let digits = rest.replace(/\D/g, '');

  // Strip country-code digits when pasted without '+' (only when length exceeds national max so real numbers starting with 91 aren't truncated)
  const rule = getPhoneRuleForCountry(countryCode);
  const codeDigits = countryCode.replace(/\D/g, '');
  if (!stripped.startsWith('+') && codeDigits && digits.length > rule.maxDigits && digits.startsWith(codeDigits)) {
    const candidate = digits.slice(codeDigits.length);
    if (candidate.length >= rule.minDigits && candidate.length <= rule.maxDigits) {
      digits = candidate;
    }
  }

  // Strip a single trunk leading 0 for +91 when pasted as 11 digits (e.g. 06360894861)
  if (countryCode === '+91' && digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  return { countryCode, digits };
}

export function sanitizePhoneDigits(raw: string, countryCode = '+91'): string {
  const rule = getPhoneRuleForCountry(countryCode);
  const normalized = normalizePhoneInput(raw, countryCode);
  return normalized.digits.slice(0, rule.maxDigits);
}

export function validatePhone(
  digitsRaw: string,
  countryCode = '+91',
): { valid: boolean; countryCode: string; digits: string; e164: string; error?: string } {
  const parsed = normalizePhoneInput(digitsRaw, countryCode);
  const code = parsed.countryCode;
  const digits = parsed.digits;
  const rule = getPhoneRuleForCountry(code);
  const e164 = digits ? `${code}${digits}` : '';

  if (digits.length < rule.minDigits || digits.length > rule.maxDigits) {
    const lengthDesc =
      rule.minDigits === rule.maxDigits
        ? `${rule.maxDigits}-digit`
        : `${rule.minDigits}–${rule.maxDigits} digit`;
    return {
      valid: false,
      countryCode: code,
      digits,
      e164,
      error:
        code === '+91'
          ? 'Please enter a valid 10-digit mobile number.'
          : `Please enter a valid ${lengthDesc} phone number for ${rule.label} (${code}).`,
    };
  }

  if (/^(\d)\1+$/.test(digits)) {
    return {
      valid: false,
      countryCode: code,
      digits,
      e164,
      error: 'Repeated-digit placeholder numbers are not allowed.',
    };
  }

  if (BLOCKED_DUMMY_PHONES.has(digits) || isSequentialDigits(digits)) {
    return {
      valid: false,
      countryCode: code,
      digits,
      e164,
      error: 'Dummy or sequential phone numbers are not allowed. Enter a real mobile number.',
    };
  }

  if (rule.pattern && !rule.pattern.test(digits)) {
    return {
      valid: false,
      countryCode: code,
      digits,
      e164,
      error: rule.patternError || `Please enter a valid mobile number for ${rule.label} (${code}).`,
    };
  }

  return { valid: true, countryCode: code, digits, e164 };
}

export function validateFullPhoneString(
  rawPhone: string,
  explicitCountryCode = '+91',
): {
  valid: boolean;
  countryCode: string;
  digits: string;
  e164: string;
  error?: string;
} {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) {
    return { valid: false, countryCode: explicitCountryCode, digits: '', e164: '', error: 'Mobile number is required.' };
  }
  const { countryCode, digits } = normalizePhoneInput(trimmed, explicitCountryCode);
  return validatePhone(digits, countryCode);
}

export const MAX_USER_AGE = 100;

export function validateAge(rawAge: unknown): { valid: boolean; value: number | null; error?: string } {
  if (rawAge === undefined || rawAge === null || rawAge === '') {
    return { valid: true, value: null };
  }
  const num = Number(rawAge);
  if (!Number.isInteger(num) || num < 0 || num > MAX_USER_AGE) {
    return {
      valid: false,
      value: null,
      error: `Age must be a whole number between 0 and ${MAX_USER_AGE}.`,
    };
  }
  return { valid: true, value: num };
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(trimmed)) {
    return `"${trimmed.replace(/"/g, '""')}"`;
  }
  return trimmed;
}
