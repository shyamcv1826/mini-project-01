import { AlertCircle } from 'lucide-react';
import { COUNTRY_CODES, isValidTenDigitPhone, sanitizeTenDigits } from '../lib/phone.ts';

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
}

export function PhoneInput({
  countryCode,
  onCountryCodeChange,
  digits,
  onDigitsChange,
  required = false,
  label,
  placeholder = '9876543210',
  showErrorWhenEmpty = false,
  id,
}: PhoneInputProps) {
  const isPartial = digits.length > 0 && !isValidTenDigitPhone(digits);
  const isMissingRequired = showErrorWhenEmpty && required && digits.length === 0;
  const hasError = isPartial || isMissingRequired;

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
          onChange={(e) => onCountryCodeChange(e.target.value)}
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
          type="tel"
          inputMode="numeric"
          pattern="[0-9]{10}"
          maxLength={10}
          required={required}
          value={digits}
          onChange={(e) => onDigitsChange(sanitizeTenDigits(e.target.value))}
          placeholder={placeholder}
          className="flex-1 min-w-0 px-3 py-2 font-mono text-sm tracking-wide text-slate-900 placeholder:text-slate-400 focus:outline-none tabular-nums"
        />
        <span
          className={`shrink-0 flex items-center pr-3 font-mono text-[11px] tabular-nums ${
            isValidTenDigitPhone(digits) ? 'text-emerald-700 font-medium' : 'text-slate-400'
          }`}
        >
          {digits.length}/10
        </span>
      </div>
      {hasError && (
        <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Please enter a valid 10-digit mobile number</span>
        </p>
      )}
    </div>
  );
}
