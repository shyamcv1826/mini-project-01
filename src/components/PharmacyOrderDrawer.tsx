import { useEffect, useState, type MouseEvent } from 'react';
import { X, ArrowUpRight, ShieldCheck, CheckCircle2, FileCheck2, Lock, Loader2, ShieldAlert } from 'lucide-react';
import { PHARMACY_PARTNERS } from '../lib/pharmacies.ts';
import { apiFetch } from '../lib/api.ts';
import { MedicineImage } from './MedicineImage.tsx';

export interface OrderTarget {
  medicineId?: number | null;
  medicineName: string;
  strength?: string;
  dosageForm?: string;
  imageUrl?: string | null;
  isRxRequired?: boolean;
  verifiedPrescriptionId?: number | null;
  verifiedPrescriptionName?: string | null;
}

interface PharmacyOrderDrawerProps {
  target: OrderTarget | null;
  onClose: () => void;
  onOrderLogged?: () => void;
}

interface EligibilityResponse {
  eligible: boolean;
  isRxRequired: boolean;
  prescription: { id: number; fileName: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' } | null;
  reason: string | null;
}

export function PharmacyOrderDrawer({
  target,
  onClose,
  onOrderLogged,
}: PharmacyOrderDrawerProps) {
  const [recentClick, setRecentClick] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [checkingEligibility, setCheckingEligibility] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityResponse | null>(null);

  useEffect(() => {
    setRecentClick(null);
    setOrderError(null);
    if (!target) {
      setEligibility(null);
      return;
    }
    if (!target.isRxRequired) {
      setEligibility({ eligible: true, isRxRequired: false, prescription: null, reason: null });
      return;
    }

    let cancelled = false;
    setCheckingEligibility(true);
    const params = new URLSearchParams();
    if (target.medicineId) params.set('medicineId', String(target.medicineId));
    params.set('medicineName', target.medicineName);
    if (target.verifiedPrescriptionId) {
      params.set('prescriptionId', String(target.verifiedPrescriptionId));
    }

    apiFetch<EligibilityResponse>(`/api/orders/eligibility?${params.toString()}`)
      .then((res) => {
        if (!cancelled) {
          setEligibility(res);
          if (!res.eligible && res.reason) {
            setOrderError(res.reason);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setEligibility({
            eligible: false,
            isRxRequired: true,
            prescription: null,
            reason: err instanceof Error ? err.message : 'Unable to verify prescription status.',
          });
          setOrderError('Unable to verify prescription status right now. Ordering is locked for safety.');
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingEligibility(false);
      });

    return () => {
      cancelled = true;
    };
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

  const isLocked =
    Boolean(target.isRxRequired) && (checkingEligibility || !eligibility?.eligible);

  const handlePartnerClick = async (
    e: MouseEvent<HTMLAnchorElement>,
    partnerName: string,
    redirectUrl: string,
  ) => {
    if (isLocked) {
      e.preventDefault();
      setOrderError(
        eligibility?.reason || 'A verified prescription is required before ordering this Rx medicine.',
      );
      return;
    }

    setOrderError(null);
    try {
      await apiFetch('/api/order-logs', {
        method: 'POST',
        body: JSON.stringify({
          medicineId: target.medicineId ?? null,
          medicineName: target.medicineName,
          prescriptionId: eligibility?.prescription?.id ?? target.verifiedPrescriptionId ?? null,
          pharmacyPartner: partnerName,
          redirectUrl,
        }),
      });
      setRecentClick(partnerName);
      onOrderLogged?.();
    } catch (err) {
      e.preventDefault();
      setRecentClick(null);
      const message =
        err instanceof Error
          ? err.message
          : 'Ordering is blocked until your prescription is verified.';
      setOrderError(message);
      if (target.isRxRequired) {
        setEligibility((prev) => ({
          eligible: false,
          isRxRequired: true,
          prescription: prev?.prescription ?? null,
          reason: message,
        }));
      }
    }
  };

  const activeRxLabel =
    eligibility?.prescription?.status === 'APPROVED'
      ? `Rx verified: ${eligibility.prescription.fileName}`
      : target.verifiedPrescriptionName && eligibility?.eligible
        ? `Rx verified: ${target.verifiedPrescriptionName}`
        : eligibility?.prescription?.status === 'PENDING'
          ? 'Pending Verification — ordering locked'
          : eligibility?.prescription?.status === 'REJECTED'
            ? 'Rx rejected — upload a valid prescription'
            : 'Verified prescription required before ordering';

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
                <div
                  className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium ${
                    isLocked ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {checkingEligibility ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : isLocked ? (
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {checkingEligibility ? 'Checking prescription verification…' : activeRxLabel}
                  </span>
                </div>
              )}
            </div>
          </div>

          {orderError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
              <ShieldAlert className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <span>{orderError}</span>
            </div>
          )}

          <div className="space-y-3">
            <p className="text-xs font-medium text-slate-500">
              Select a licensed partner to search for “{queryTerm}” in a new tab. Outbound clicks are saved in your Order History.
            </p>

            {PHARMACY_PARTNERS.map((partner) => {
              const href = partner.buildUrl(queryTerm);
              return (
                <div
                  key={partner.id}
                  className={`flex items-center justify-between gap-4 border rounded-lg p-4 transition-colors ${
                    isLocked
                      ? 'border-slate-200 bg-slate-50/70 opacity-70'
                      : 'border-slate-200 hover:border-teal-600/50 hover:bg-teal-50/20'
                  }`}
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

                  {isLocked ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-slate-300 px-3.5 py-2 text-xs font-medium text-slate-600 cursor-not-allowed whitespace-nowrap"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>Rx Locked</span>
                    </button>
                  ) : (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => void handlePartnerClick(e, partner.name, href)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-teal-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-700 transition-colors whitespace-nowrap"
                    >
                      <span>Open Search</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  )}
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
