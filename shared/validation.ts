import { z } from 'zod';

/**
 * Shared email validation regexes (single source of truth for React UI & Express backend).
 * All emails must start with an ASCII alphabet letter (a-z or A-Z).
 */
export const EMAIL_STARTS_WITH_LETTER_REGEX =
  /^[a-zA-Z][a-zA-Z0-9._%+-]*@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export const GMAIL_STARTS_WITH_LETTER_REGEX =
  /^[a-zA-Z][a-zA-Z0-9.]*@gmail\.com$/;

export const EMAIL_MUST_START_WITH_LETTER_ERROR =
  'Email must start with a letter (a–z) and cannot begin with a number.';

export type EmailRuleCode =
  | 'INVALID_EMAIL_START'
  | 'INVALID_EMAIL_FORMAT'
  | 'INVALID_EMAIL_CASE';

export function normalizeEmailAddress(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isGmailDomain(normalizedEmail: string): boolean {
  const atIdx = normalizedEmail.lastIndexOf('@');
  if (atIdx === -1) return false;
  const domain = normalizedEmail.slice(atIdx + 1);
  return domain === 'gmail.com' || domain === 'googlemail.com';
}

export interface SharedEmailCheck {
  valid: boolean;
  normalized: string;
  code?: EmailRuleCode;
  error?: string;
}

/**
 * Validates an email after trimming whitespace and lowercasing.
 * Rejects any email starting with a digit (0-9) or special character.
 */
export function validateEmailStartsWithLetter(raw: unknown): SharedEmailCheck {
  const normalized = normalizeEmailAddress(raw);

  if (!normalized) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Email address is required.',
    };
  }

  if (/\s/.test(normalized)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Email address cannot contain spaces.',
    };
  }

  if (normalized.length > 254) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Email address is too long.',
    };
  }

  // Explicitly catch emails beginning with digits (0-9) or symbols
  if (!/^[a-zA-Z]/.test(normalized)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_START',
      error: EMAIL_MUST_START_WITH_LETTER_ERROR,
    };
  }

  const atParts = normalized.split('@');
  if (atParts.length !== 2) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Please enter a valid email address.',
    };
  }

  const [local = '', domain = ''] = atParts;
  if (!local || !domain || local.startsWith('.') || local.endsWith('.') || local.includes('..') || domain.includes('..')) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Please enter a valid email address.',
    };
  }

  if (!EMAIL_STARTS_WITH_LETTER_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Please enter a valid email address.',
    };
  }

  if (domain === 'gmail.com' && !GMAIL_STARTS_WITH_LETTER_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_EMAIL_FORMAT',
      error: 'Gmail addresses must start with a letter and may only contain letters, numbers, and single dots.',
    };
  }

  return { valid: true, normalized };
}

/**
 * Reusable Zod schema that trims, lowercases, and enforces letter-start + valid format.
 */
export const emailStartsWithLetterSchema = z
  .string()
  .transform((val) => val.trim().toLowerCase())
  .superRefine((normalized, ctx) => {
    const check = validateEmailStartsWithLetter(normalized);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.error || EMAIL_MUST_START_WITH_LETTER_ERROR,
        params: { ruleCode: check.code ?? 'INVALID_EMAIL_FORMAT' },
      });
    }
  });

export const forgotPasswordBodySchema = z.object({
  email: emailStartsWithLetterSchema,
});

export const authEmailFieldSchema = z.object({
  email: emailStartsWithLetterSchema,
});

export function extractEmailZodError(
  error: z.ZodError,
): { error: string; code: EmailRuleCode } {
  const first = error.issues[0];
  const rawParams = first && 'params' in first ? (first.params as { ruleCode?: EmailRuleCode } | undefined) : undefined;
  return {
    error: first?.message || EMAIL_MUST_START_WITH_LETTER_ERROR,
    code: rawParams?.ruleCode ?? 'INVALID_EMAIL_FORMAT',
  };
}
