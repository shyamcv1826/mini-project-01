import { AlertCircle } from 'lucide-react';
import { COUNTRY_CODES, getPhoneRuleForCountry, sanitizePhoneDigits, validatePhone } from '../lib/phone.ts';

interface PhoneInputProps {
  countryCode: string;
  onCountryCodeChange: (code: string) => void;
  digits: string;
  onDigitsChange: (digits: string) => void;
  required?: boolean;
  label?: string;
  placeholder?: string;
  showErrorWhenEmpty?: boolean;
  id?: string;
  name?: string;
}

export function PhoneInput({
  countryCode,
  onCountryCodeChange,
  digits,
  onDigitsChange,
  required = false,
  label,
  placeholder = '9845123456',
  showErrorWhenEmpty = false,
  id,
  name,
}: PhoneInputProps) {
  const rule = getPhoneRuleForCountry(countryCode);
  const cleanDigits = sanitizePhoneDigits(digits, countryCode);
  const result = validatePhone(cleanDigits, countryCode);
  const isPartial = cleanDigits.length > 0 && !result.valid;
  const isMissingRequired = showErrorWhenEmpty && required && cleanDigits.length === 0;
  const hasError = isPartial || isMissingRequired;
  const errorText = isMissingRequired
    ? 'Please enter a valid 10-digit mobile number.'
    : result.error || 'Please enter a valid 10-digit mobile number.';

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-slate-700 mb-1">
          {label}
        </label>
      )}
      <div
        className={`flex rounded-lg border bg-white overflow-hidden transition-all ${
          hasError
            ? 'border-red-400 focus-within:ring-2 focus-within:ring-red-500/20'
            : 'border-slate-300 focus-within:border-teal-600 focus-within:ring-2 focus-within:ring-teal-600/20'
        }`}
      >
        <select
          aria-label="Country code"
          value={countryCode}
          onChange={(e) => {
            const nextCode = e.target.value;
            onCountryCodeChange(nextCode);
            if (cleanDigits.length > getPhoneRuleForCountry(nextCode).maxDigits) {
              onDigitsChange(sanitizePhoneDigits(cleanDigits, nextCode));
            }
          }}
          className="shrink-0 bg-slate-50 border-r border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-800 focus:outline-none cursor-pointer"
        >
          {COUNTRY_CODES.map((c) => (
            <option key={`${c.iso}-${c.dialCode}`} value={c.dialCode}>
              {c.flag} {c.dialCode}
            </option>
          ))}
        </select>
        <input
          id={id}
          name={name}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={rule.maxDigits + 6}
          required={required}
          value={cleanDigits}
          onChange={(e) => onDigitsChange(sanitizePhoneDigits(e.target.value, countryCode))}
          placeholder={placeholder}
          className="flex-1 min-w-0 px-3 py-2 font-mono text-sm tracking-wide text-slate-900 placeholder:text-slate-400 focus:outline-none tabular-nums"
        />
        <span
          className={`shrink-0 flex items-center pr-3 font-mono text-[11px] tabular-nums ${
            result.valid ? 'text-emerald-700 font-medium' : 'text-slate-400'
          }`}
        >
          {cleanDigits.length}/{rule.maxDigits}
        </span>
      </div>
      {hasError && (
        <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{errorText}</span>
        </p>
      )}
    </div>
  );
}
