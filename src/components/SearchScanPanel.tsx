import { useRef } from 'react';
import {
  Camera,
  FileScan,
  ShieldCheck,
  ShieldAlert,
  Loader2,
  X,
  RotateCcw,
  History,
  CheckCircle2,
} from 'lucide-react';

export interface RxScanResult {
  verified: boolean;
  isRealPrescription: boolean;
  isClearlyReadable: boolean;
  detectedMedicines: string[];
  summary: string;
  warningReason: string;
  previewUrl?: string;
  compressedNote?: string;
}

export interface TabletCandidateMatch {
  id: number;
  name: string;
  strength: string;
  confidence: 'high' | 'medium' | 'low';
  score: number;
  matchedBy: string;
}

export interface TabletScanResult {
  isClearlyReadable: boolean;
  isMedicinePhoto: boolean;
  medicineName: string;
  strength: string;
  activeIngredient: string;
  searchQuery: string;
  summary: string;
  matchedCandidates?: TabletCandidateMatch[];
  previewUrl?: string;
  compressedNote?: string;
}

interface SearchScanPanelProps {
  scanningTablet: boolean;
  scanningRx: boolean;
  rxScanResult: RxScanResult | null;
  tabletScanResult: TabletScanResult | null;
  scanError: string | null;
  recentSearches: string[];
  onUploadTabletPhoto: (file: File) => void;
  onUploadRxPhoto: (file: File) => void;
  onClearRxScan: () => void;
  onClearTabletScan: () => void;
  onSelectRecentSearch: (q: string) => void;
  onClearRecentSearches: () => void;
  rxInputTriggerRef?: React.RefObject<HTMLInputElement | null>;
}

export function SearchScanPanel({
  scanningTablet,
  scanningRx,
  rxScanResult,
  tabletScanResult,
  scanError,
  recentSearches,
  onUploadTabletPhoto,
  onUploadRxPhoto,
  onClearRxScan,
  onClearTabletScan,
  onSelectRecentSearch,
  onClearRecentSearches,
  rxInputTriggerRef,
}: SearchScanPanelProps) {
  const tabletInputRef = useRef<HTMLInputElement>(null);
  const localRxRef = useRef<HTMLInputElement>(null);
  const rxRef = rxInputTriggerRef ?? localRxRef;

  const candidates = tabletScanResult?.matchedCandidates ?? [];
  const topCandidate = candidates[0];

  return (
    <div className="space-y-4">
      {/* Photo Scan Action Bar */}
      <div className="rounded-2xl border border-teal-200/80 bg-gradient-to-r from-teal-50/80 via-white to-blue-50/70 p-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-display text-sm font-bold text-slate-900">
              Scan &amp; Verify Medicine Photos
            </p>
            <p className="text-xs text-slate-600">
              Upload a tablet strip to match across the full catalogue instantly, or pre-verify a prescription for ordering Rx medicines.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={scanningTablet || scanningRx}
              onClick={() => tabletInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50 transition-colors cursor-pointer shadow-sm whitespace-nowrap"
            >
              {scanningTablet ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
              <span>{scanningTablet ? 'Scanning…' : 'Upload Tablet Photo'}</span>
            </button>
            <button
              type="button"
              disabled={scanningTablet || scanningRx}
              onClick={() => rxRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 transition-colors cursor-pointer shadow-sm whitespace-nowrap"
            >
              {scanningRx ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileScan className="h-3.5 w-3.5" />}
              <span>{scanningRx ? 'Verifying Rx…' : 'Upload Prescription Photo'}</span>
            </button>

            <input
              ref={tabletInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadTabletPhoto(file);
                e.target.value = '';
              }}
            />
            <input
              ref={rxRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadRxPhoto(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Scan Error */}
        {scanError && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            <span>{scanError}</span>
          </div>
        )}

        {/* Prescription Verification Result */}
        {rxScanResult && (
          <div
            className={`mt-3 rounded-xl border px-4 py-3 text-xs ${
              rxScanResult.verified
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {rxScanResult.verified ? (
                  <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
                ) : (
                  <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
                )}
                <div className="space-y-1">
                  <p className="font-bold text-sm">
                    {rxScanResult.verified
                      ? 'Prescription Verified — Ready to Order Rx Medicines'
                      : 'Prescription Not Confirmed — You Can Still Browse Rx Info'}
                  </p>
                  <p className="leading-relaxed">
                    {rxScanResult.verified
                      ? rxScanResult.summary || 'Your prescription looks genuine and readable.'
                      : rxScanResult.warningReason ||
                        'The uploaded photo could not be confirmed as a clearly readable prescription. Ordering Rx medicines still requires a clear prescription upload.'}
                  </p>
                  {rxScanResult.compressedNote && (
                    <p className="text-[11px] opacity-75">{rxScanResult.compressedNote}</p>
                  )}
                  {rxScanResult.detectedMedicines.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {rxScanResult.detectedMedicines.map((med) => (
                        <button
                          key={med}
                          type="button"
                          onClick={() => onSelectRecentSearch(med)}
                          className="rounded-md bg-white border border-emerald-300 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                        >
                          Search: {med}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => rxRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Re-upload</span>
                </button>
                <button
                  type="button"
                  onClick={onClearRxScan}
                  className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                  aria-label="Clear prescription scan result"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tablet Photo Scan Result + Manual Confirmation Chips */}
        {tabletScanResult && (
          <div
            className={`mt-3 rounded-xl border px-4 py-3 text-xs ${
              tabletScanResult.isClearlyReadable && tabletScanResult.isMedicinePhoto
                ? topCandidate?.confidence === 'high'
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                  : 'border-blue-200 bg-blue-50/70 text-blue-950'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <p className="font-bold flex items-center gap-1.5 flex-wrap">
                  {topCandidate?.confidence === 'high' && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  )}
                  <span>
                    {tabletScanResult.isClearlyReadable && tabletScanResult.isMedicinePhoto
                      ? `Detected: ${tabletScanResult.medicineName || tabletScanResult.searchQuery}`
                      : 'Could not read strip clearly — please re-upload'}
                  </span>
                  {topCandidate && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        topCandidate.confidence === 'high'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {topCandidate.confidence === 'high' ? 'Exact / Strong Match' : 'Please Confirm Match'}
                    </span>
                  )}
                </p>
                <p className="leading-relaxed">
                  {tabletScanResult.summary ||
                    (tabletScanResult.activeIngredient
                      ? `Active salt: ${tabletScanResult.activeIngredient} ${tabletScanResult.strength}`
                      : 'Try photographing the medicine strip flat in bright light.')}
                </p>
                {tabletScanResult.compressedNote && (
                  <p className="text-[11px] opacity-75">{tabletScanResult.compressedNote}</p>
                )}

                {candidates.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      {topCandidate?.confidence === 'high' ? 'Matched in catalogue:' : 'Confirm match:'}
                    </span>
                    {candidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => onSelectRecentSearch(cand.name)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          cand.confidence === 'high'
                            ? 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100'
                            : 'border-blue-300 bg-white text-blue-800 hover:bg-blue-100'
                        }`}
                      >
                        <span>{cand.name}</span>
                        {cand.strength && <span className="opacity-70">({cand.strength})</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={onClearTabletScan}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                aria-label="Clear tablet scan result"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Recent Searches Bar */}
      {recentSearches.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 shrink-0">
              <History className="h-3.5 w-3.5" />
              <span>Recent Searches:</span>
            </span>
            {recentSearches.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => onSelectRecentSearch(item)}
                className="rounded-full border border-slate-200 bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-slate-700 hover:border-teal-400 hover:bg-teal-50 hover:text-[#0D9488] transition-colors cursor-pointer"
              >
                {item}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClearRecentSearches}
            className="text-xs font-semibold text-red-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Clear Search
          </button>
        </div>
      )}
    </div>
  );
}
