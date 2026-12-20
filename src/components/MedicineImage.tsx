import { useEffect, useRef, useState } from 'react';
import { Pill, FlaskConical, Wind, Droplets, CircleDot, AlertTriangle, Upload, CheckCircle2 } from 'lucide-react';
import { cn } from '../lib/utils.ts';
import { checkImageClarity } from '../lib/safety.ts';
import { getLocalMedicineImageForForm, resolveMedicineImage } from '../lib/medicineImages.ts';
import { useLanguage } from '../lib/i18n.ts';

interface MedicineImageProps {
  src: string | null | undefined;
  alt: string;
  dosageForm?: string;
  className?: string;
  fit?: 'cover' | 'contain';
  verifyClarity?: boolean;
  onUploadPhoto?: (dataUrl: string) => void;
}

export function MedicineImage({
  src,
  alt,
  dosageForm = 'Tablet',
  className,
  fit = 'cover',
  verifyClarity = false,
  onUploadPhoto,
}: MedicineImageProps) {
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const resolvedSrc = resolveMedicineImage(src, dosageForm);
  const formFallbackSrc = getLocalMedicineImageForForm(dosageForm);
  const [activeSrc, setActiveSrc] = useState(resolvedSrc);
  const [errored, setErrored] = useState(false);
  const [clarityState, setClarityState] = useState<'idle' | 'checking' | 'clear' | 'unclear'>('idle');

  useEffect(() => {
    setActiveSrc(resolvedSrc);
    setErrored(false);
    if (!verifyClarity) {
      setClarityState('idle');
      return;
    }
    if (!resolvedSrc) {
      setClarityState('unclear');
      return;
    }
    let active = true;
    setClarityState('checking');
    void checkImageClarity(resolvedSrc).then((res) => {
      if (!active) return;
      setClarityState(res.isClear ? 'clear' : 'unclear');
    });
    return () => {
      active = false;
    };
  }, [resolvedSrc, verifyClarity]);

  const formMeta = (() => {
    const form = dosageForm.toLowerCase();
    if (form.includes('syrup') || form.includes('liquid') || form.includes('suspension')) {
      return { Icon: FlaskConical, label: 'Syrup', bg: 'from-amber-50 via-orange-50/70 to-slate-100', tint: 'text-amber-700' };
    }
    if (form.includes('inhaler') || form.includes('spray') || form.includes('rotacap')) {
      return { Icon: Wind, label: 'Inhaler', bg: 'from-sky-50 via-teal-50/70 to-slate-100', tint: 'text-sky-700' };
    }
    if (form.includes('drop') || form.includes('eye') || form.includes('ear') || form.includes('nasal')) {
      return { Icon: Droplets, label: 'Drops', bg: 'from-cyan-50 via-slate-50 to-slate-100', tint: 'text-cyan-700' };
    }
    if (form.includes('capsule') || form.includes('softgel')) {
      return { Icon: CircleDot, label: 'Capsule', bg: 'from-teal-50 via-emerald-50/60 to-slate-100', tint: 'text-teal-700' };
    }
    return { Icon: Pill, label: 'Tablet', bg: 'from-teal-50 via-slate-50 to-blue-50/60', tint: 'text-[#0D9488]' };
  })();

  const { Icon } = formMeta;

  const handleImgError = () => {
    if (activeSrc !== formFallbackSrc) {
      setActiveSrc(formFallbackSrc);
      return;
    }
    setErrored(true);
    if (verifyClarity) setClarityState('unclear');
  };

  const handleFilePicked = (file: File | undefined) => {
    if (!file || !onUploadPhoto) return;
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUploadPhoto(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const isUnclear = !activeSrc || errored || (verifyClarity && clarityState === 'unclear');

  return (
    <div className={cn('relative overflow-hidden bg-slate-100/90', className)}>
      {!activeSrc || errored ? (
        <div
          className={cn(
            'h-full w-full flex flex-col items-center justify-center bg-gradient-to-br px-2 text-center select-none',
            formMeta.bg,
            formMeta.tint,
          )}
          role="img"
          aria-label={alt}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/90 shadow-sm ring-1 ring-slate-200/70">
            <Icon className="h-5 w-5" strokeWidth={1.9} />
          </div>
          <span className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-700 leading-tight">
            {verifyClarity ? t.notClearlyVisible : formMeta.label}
          </span>
        </div>
      ) : (
        <img
          src={activeSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={handleImgError}
          className={cn(
            'h-full w-full bg-slate-50',
            fit === 'contain' ? 'object-contain p-1.5' : 'object-cover',
            verifyClarity && clarityState === 'unclear' && 'opacity-65 blur-[1px]',
          )}
        />
      )}

      {verifyClarity && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-2.5 py-1.5 bg-gradient-to-t from-slate-950/80 via-slate-950/55 to-transparent">
          {isUnclear ? (
            <span className="inline-flex items-center gap-1 rounded bg-red-600/95 px-2 py-0.5 text-[10px] font-semibold text-white">
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>{t.notClearlyVisible}</span>
            </span>
          ) : clarityState === 'clear' ? (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-700/90 px-2 py-0.5 text-[10px] font-medium text-white">
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span>{t.photoVerified}</span>
            </span>
          ) : (
            <span />
          )}

          {onUploadPhoto && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  inputRef.current?.click();
                }}
                className="inline-flex items-center gap-1 rounded bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-slate-800 hover:bg-white cursor-pointer shadow-sm"
              >
                <Upload className="h-2.5 w-2.5" />
                <span>{isUnclear ? t.reuploadPhoto : t.uploadPhoto}</span>
              </button>
              <input
                ref={inputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  handleFilePicked(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
