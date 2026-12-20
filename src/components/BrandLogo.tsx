import { useState } from 'react';
import { HeartPulse } from 'lucide-react';
import { cn } from '../lib/utils.ts';

export const MEDIBRIDGE_LOGO_URL = '/images/medibridge-logo.jpg';

interface BrandLogoProps {
  className?: string;
  sizeClass?: string;
  showWordmark?: boolean;
  wordmarkClassName?: string;
  onDark?: boolean;
}

export function BrandLogo({
  className,
  sizeClass = 'h-9 w-9',
  showWordmark = false,
  wordmarkClassName,
  onDark = false,
}: BrandLogoProps) {
  const [errored, setErrored] = useState(false);

  return (
    <span className={cn('inline-flex items-center gap-2.5 shrink-0', className)}>
      <span
        className={cn(
          'inline-flex items-center justify-center rounded-full overflow-hidden bg-white p-[2px] shadow-sm shrink-0',
          onDark ? 'ring-1 ring-white/25' : 'ring-1 ring-slate-200/80',
          sizeClass,
        )}
      >
        {!errored ? (
          <img
            src={MEDIBRIDGE_LOGO_URL}
            alt="MediBridge logo"
            onError={() => setErrored(true)}
            className="h-full w-full rounded-full object-contain"
          />
        ) : (
          <HeartPulse className="h-5 w-5 text-[#0D9488]" strokeWidth={2.2} />
        )}
      </span>
      {showWordmark && (
        <span
          className={cn(
            'font-display font-bold tracking-tight whitespace-nowrap',
            onDark ? 'text-white' : 'text-[#0F2F2A]',
            wordmarkClassName,
          )}
        >
          MediBridge
        </span>
      )}
    </span>
  );
}
