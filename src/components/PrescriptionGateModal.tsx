import { useRef, useState, type DragEvent } from 'react';
import { X, UploadCloud, FileText, ShieldAlert, CheckCircle2, Trash2, AlertTriangle } from 'lucide-react';
import type { Medicine, Prescription } from '../types.ts';
import { apiFetch } from '../lib/api.ts';
import { checkImageClarity } from '../lib/safety.ts';
import { useLanguage } from '../lib/i18n.ts';

interface PrescriptionGateModalProps {
  open: boolean;
  medicine: Medicine | null;
  actionLabel: string;
  onClose: () => void;
  onVerified: (prescription: Prescription) => void;
}

const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_BYTES = 2 * 1024 * 1024;

export function PrescriptionGateModal({
  open,
  medicine,
  actionLabel,
  onClose,
  onVerified,
}: PrescriptionGateModalProps) {
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileMeta, setFileMeta] = useState<{
    name: string;
    mimeType: string;
    size: number;
    dataUrl: string;
    isClear?: boolean;
  } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open || !medicine) return null;

  const processFile = (file: File) => {
    setError(null);
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Unsupported file type. Upload a PDF, JPG, or PNG copy of your prescription.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('File exceeds 2 MB. Please compress or choose a smaller scan.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        let isClear = true;
        if (file.type.startsWith('image/')) {
          const check = await checkImageClarity(dataUrl);
          isClear = check.isClear;
        }
        setFileMeta({
          name: file.name,
          mimeType: file.type,
          size: file.size,
          dataUrl,
          isClear,
        });
      }
    };
    reader.onerror = () => setError('Could not read the selected file.');
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleSubmit = async () => {
    if (!fileMeta) {
      setError('Upload a prescription file before continuing.');
      return;
    }
    if (!acknowledged) {
      setError('Confirm that this is a valid prescription issued by a licensed medical practitioner.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ prescription: Prescription }>('/api/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          medicineId: medicine.id,
          medicineNameSnapshot: medicine.name,
          fileName: fileMeta.name,
          fileMimeType: fileMeta.mimeType,
          fileSize: fileMeta.size,
          fileDataUrl: fileMeta.dataUrl,
        }),
      });
      setFileMeta(null);
      setAcknowledged(false);
      onVerified(res.prescription);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload prescription.');
    } finally {
      setSubmitting(false);
    }
  };

  const isImage = fileMeta?.mimeType.startsWith('image/');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Prescription verification required"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>Mandatory Prescription Gate (Rx)</span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">{medicine.name}</h2>
            <p className="text-xs text-slate-500">
              {medicine.activeIngredient} · {medicine.strength} · {medicine.dosageForm}
            </p>
            {medicine.maxDailyDosage && (
              <p className="mt-1 text-xs font-bold text-red-600">
                {t.dailyLimitLabel}: {medicine.maxDailyDosage}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <p className="text-sm text-slate-600 leading-relaxed">
            This medication requires a <strong>verified prescription</strong> before ordering or scheduling. Upload a clear JPG or PNG photo for instant automated verification — PDFs stay <strong>Pending Verification</strong> and keep ordering locked until verified.
          </p>

          {!fileMeta ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => inputRef.current?.click()}
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-9 text-center cursor-pointer transition-colors ${
                dragging
                  ? 'border-teal-600 bg-teal-50/50'
                  : 'border-slate-300 bg-slate-50/60 hover:border-teal-600/60 hover:bg-teal-50/20'
              }`}
            >
              <UploadCloud className="h-8 w-8 text-teal-700" strokeWidth={1.6} />
              <p className="mt-3 text-sm font-medium text-slate-900">
                Drop your prescription here, or click to browse
              </p>
              <p className="mt-1 text-xs text-slate-500">PDF, JPG, or PNG · Maximum 2 MB</p>
              <input
                ref={inputRef}
                type="file"
                accept=".pdf,image/jpeg,image/png"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processFile(file);
                }}
              />
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 border border-teal-200">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{fileMeta.name}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {(fileMeta.size / 1024).toFixed(1)} KB · {fileMeta.mimeType}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFileMeta(null)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 hover:text-red-700 transition-colors cursor-pointer"
                  aria-label="Remove file"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {isImage && (
                <img
                  src={fileMeta.dataUrl}
                  alt="Prescription preview"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="max-h-44 w-full rounded-lg border border-slate-200 object-contain bg-white"
                />
              )}
              {isImage && fileMeta.isClear === false ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{t.notClearlyVisible} — please upload a sharper photo</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setFileMeta(null)}
                    className="rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    {t.reuploadPhoto}
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-teal-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {isImage
                      ? 'Image looks readable — server will verify authenticity and medicine match on upload.'
                      : 'PDF attached — will be saved as Pending Verification (ordering stays locked until verified).'}
                  </span>
                </div>
              )}
            </div>
          )}

          <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
            />
            <span>
              I confirm this is a valid, current prescription issued for me by a licensed medical practitioner.
            </span>
          </label>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            {t.cancel}
          </button>
          <button
            type="button"
            disabled={!fileMeta || !acknowledged || submitting}
            onClick={handleSubmit}
            className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting ? 'Verifying & Uploading…' : `Verify Rx & ${actionLabel}`}
          </button>
        </div>
      </div>
    </div>
  );
}
