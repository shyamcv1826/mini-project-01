import { Globe } from 'lucide-react';
import type { AppLanguage } from '../types.ts';
import { LANGUAGE_OPTIONS } from '../lib/i18n.ts';

interface LanguageSwitcherProps {
  value: AppLanguage;
  onChange: (lang: AppLanguage) => void;
  compact?: boolean;
}

export function LanguageSwitcher({ value, onChange, compact = false }: LanguageSwitcherProps) {
  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 ${
        compact ? 'py-1.5' : 'py-1.5'
      } shadow-sm shrink-0`}
    >
      <Globe className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as AppLanguage)}
        aria-label="Select language"
        className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none cursor-pointer pr-1"
      >
        {LANGUAGE_OPTIONS.map((opt) => (
          <option key={opt.code} value={opt.code}>
            {opt.native}
          </option>
        ))}
      </select>
    </div>
  );
}
