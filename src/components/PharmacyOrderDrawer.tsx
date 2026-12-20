import { useEffect, useState } from 'react';
import { X, ArrowUpRight, ShieldCheck, CheckCircle2, FileCheck2 } from 'lucide-react';
import { PHARMACY_PARTNERS } from '../lib/pharmacies.ts';
import { apiFetch } from '../lib/api.ts';
import { MedicineImage } from './MedicineImage.tsx';

interface OrderTarget {
  medicineId?: number | null;
  medicineName: string;
  strength?: string;
  dosageForm?: string;
  imageUrl?: string | null;
  isRxRequired?: boolean;
  verifiedPrescriptionName?: string | null;
}

interface PharmacyOrderDrawerProps {
  target: OrderTarget | null;
  onClose: () => void;
  onOrderLogged?: () => void;
}

export function PharmacyOrderDrawer({
  target,
  onClose,
  onOrderLogged,
}: PharmacyOrderDrawerProps) {
  const [recentClick, setRecentClick] = useState<string | null>(null);

  useEffect(() => {
    setRecentClick(null);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;

  const queryTerm = target.strength
    ? `${target.medicineName.replace(/\([^)]*\)/g, '').trim()} ${target.strength}`.trim()
    : target.medicineName;

  const handlePartnerClick = async (partnerName: string, redirectUrl: string) => {
    setRecentClick(partnerName);
    try {
      await apiFetch('/api/order-logs', {
        method: 'POST',
        body: JSON.stringify({
          medicineId: target.medicineId ?? null,
          medicineName: target.medicineName,
          pharmacyPartner: partnerName,
          redirectUrl,
        }),
      });
      onOrderLogged?.();
    } catch {
      // Non-blocking: still allow external pharmacy tab to open
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[2px] transition-opacity"
      role="dialog"
      aria-modal="true"
      aria-label="Order from verified pharmacy partners"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl border-l border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
          <div>
            <p className="text-xs font-medium text-teal-700">External Pharmacy Redirect</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">Compare Pharmacy Partners</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <div className="flex items-center gap-4 border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
            <MedicineImage
              src={target.imageUrl}
              alt={target.medicineName}
              dosageForm={target.dosageForm}
              className="h-16 w-20 shrink-0 rounded-md border border-slate-200"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">{target.medicineName}</p>
              <p className="mt-0.5 text-xs text-slate-600">
                {[target.strength, target.dosageForm].filter(Boolean).join(' · ') || 'Pharmacy search query'}
              </p>
              {target.isRxRequired && (
                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-teal-700">
                  <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {target.verifiedPrescriptionName
                      ? `Rx attached: ${target.verifiedPrescriptionName}`
                      : 'Prescription required at pharmacy checkout'}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-medium text-slate-500">
              Select a licensed partner to search for “{queryTerm}” in a new tab. Outbound clicks are saved in your Order History.
            </p>

            {PHARMACY_PARTNERS.map((partner) => {
              const href = partner.buildUrl(queryTerm);
              return (
                <div
                  key={partner.id}
                  className="flex items-center justify-between gap-4 border border-slate-200 rounded-lg p-4 hover:border-teal-600/50 hover:bg-teal-50/20 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{partner.name}</span>
                      <ShieldCheck className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{partner.tagline}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {partner.deliveryWindow} · {partner.coverageNote}
                    </p>
                  </div>

                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handlePartnerClick(partner.name, href)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-teal-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-700 transition-colors whitespace-nowrap"
                  >
                    <span>Open Search</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              );
            })}
          </div>

          {recentClick && (
            <div className="flex items-center gap-2 border border-emerald-200 bg-emerald-50/60 rounded-lg px-4 py-3 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>Logged your redirect to {recentClick} in Order History.</span>
            </div>
          )}

          <p className="text-xs leading-relaxed text-slate-500 border-t border-slate-200 pt-4">
            MediBridge links directly to third-party licensed pharmacies for convenience and does not dispense medications or process pharmacy payments. Verify batch expiry, dosage instructions, and prescription validity at checkout.
          </p>
        </div>
      </div>
    </div>
  );
}
