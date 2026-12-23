import { useEffect, useState, type FormEvent } from 'react';
import { X, Plus, Trash2, AlertTriangle, ShieldAlert, CalendarX2 } from 'lucide-react';
import type { Medicine, Reminder } from '../types.ts';
import { apiFetch } from '../lib/api.ts';
import { getTodayISO } from '../lib/utils.ts';
import { getDefaultDosageLimitForMedicine, getExpiryStatus } from '../lib/safety.ts';
import { formatTemplate, useLanguage } from '../lib/i18n.ts';
import { resolveMedicineImage } from '../lib/medicineImages.ts';
import { MedicineImage } from './MedicineImage.tsx';

interface AddReminderModalProps {
  open: boolean;
  editReminder?: Reminder | null;
  prefillMedicine?: Medicine | null;
  draftMedicineName?: string | null;
  verifiedPrescriptionId?: number | null;
  onClose: () => void;
  onCreated: (reminder: Reminder) => void;
  onUpdated?: (reminder: Reminder) => void;
  onDeleted?: (reminderId: number, medicineName: string) => void;
}

export function AddReminderModal({
  open,
  editReminder,
  prefillMedicine,
  draftMedicineName,
  verifiedPrescriptionId,
  onClose,
  onCreated,
  onUpdated,
  onDeleted,
}: AddReminderModalProps) {
  const { t } = useLanguage();
  const isEditing = Boolean(editReminder);

  const [medicineName, setMedicineName] = useState('');
  const [dosage, setDosage] = useState('500 mg');
  const [dosageForm, setDosageForm] = useState('Tablet');
  const [doseCount, setDoseCount] = useState('1');
  const [frequency, setFrequency] = useState<'ONCE' | 'TWICE' | 'THRICE' | 'CUSTOM'>('ONCE');
  const [scheduledTimes, setScheduledTimes] = useState<string[]>(['08:00']);
  const [mealRelation, setMealRelation] = useState<'BEFORE_FOOD' | 'AFTER_FOOD' | 'WITH_FOOD' | 'ANYTIME'>('AFTER_FOOD');
  const [startDate, setStartDate] = useState(getTodayISO());
  const [endDate, setEndDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [maxDailyDosage, setMaxDailyDosage] = useState('');
  const [maxDailyDoses, setMaxDailyDoses] = useState('');
  const [totalQuantity, setTotalQuantity] = useState('30');
  const [currentStock, setCurrentStock] = useState('30');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [imageUrl, setImageUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirmingDelete(false);
    setError(null);

    if (editReminder) {
      setMedicineName(editReminder.medicineName);
      setDosage(editReminder.dosage);
      setDosageForm(editReminder.dosageForm);
      setDoseCount(String(editReminder.doseCount));
      setFrequency(editReminder.frequency);
      setScheduledTimes(
        editReminder.scheduledTimes.length > 0 ? [...editReminder.scheduledTimes] : ['08:00'],
      );
      setMealRelation(editReminder.mealRelation);
      setStartDate(editReminder.startDate);
      setEndDate(editReminder.endDate ?? '');
      setExpiryDate(editReminder.expiryDate ?? '');
      setMaxDailyDosage(editReminder.maxDailyDosage ?? '');
      setMaxDailyDoses(editReminder.maxDailyDoses ? String(editReminder.maxDailyDoses) : '');
      setTotalQuantity(String(editReminder.totalQuantity));
      setCurrentStock(String(editReminder.currentStock));
      setLowStockThreshold(String(editReminder.lowStockThreshold));
      setImageUrl(resolveMedicineImage(editReminder.imageUrl, editReminder.dosageForm));
    } else if (prefillMedicine) {
      const defaults = getDefaultDosageLimitForMedicine(
        prefillMedicine.name,
        prefillMedicine.strength,
        prefillMedicine.dosageForm,
      );
      setMedicineName(prefillMedicine.name);
      setDosage(prefillMedicine.strength);
      setDosageForm(prefillMedicine.dosageForm);
      setDoseCount('1');
      setFrequency('ONCE');
      setScheduledTimes(['08:00']);
      setMealRelation('AFTER_FOOD');
      setStartDate(getTodayISO());
      setEndDate('');
      setExpiryDate('');
      setMaxDailyDosage(prefillMedicine.maxDailyDosage ?? defaults.maxDailyDosage);
      setMaxDailyDoses(String(prefillMedicine.maxDailyDoses ?? defaults.maxDailyDoses));
      setTotalQuantity(String(prefillMedicine.typicalUnitCount));
      setCurrentStock(String(prefillMedicine.typicalUnitCount));
      setLowStockThreshold('5');
      setImageUrl(resolveMedicineImage(prefillMedicine.imageUrl, prefillMedicine.dosageForm));
    } else {
      setMedicineName(draftMedicineName ?? '');
      setDosage('500 mg');
      setDosageForm('Tablet');
      setDoseCount('1');
      setFrequency('ONCE');
      setScheduledTimes(['08:00']);
      setMealRelation('AFTER_FOOD');
      setStartDate(getTodayISO());
      setEndDate('');
      setExpiryDate('');
      setMaxDailyDosage('Max 3 units per day (follow label)');
      setMaxDailyDoses('3');
      setTotalQuantity('30');
      setCurrentStock('30');
      setLowStockThreshold('5');
      setImageUrl('');
    }
  }, [editReminder, prefillMedicine, draftMedicineName, open]);

  if (!open) return null;

  const expiryPreview = getExpiryStatus(expiryDate);

  const handleFrequencyChange = (next: 'ONCE' | 'TWICE' | 'THRICE' | 'CUSTOM') => {
    setFrequency(next);
    if (next === 'ONCE') setScheduledTimes(['08:00']);
    else if (next === 'TWICE') setScheduledTimes(['08:00', '20:00']);
    else if (next === 'THRICE') setScheduledTimes(['08:00', '14:00', '20:00']);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const cleanedTimes = Array.from(new Set(scheduledTimes.filter((time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)))).sort();
    if (cleanedTimes.length === 0) {
      setError('Add at least one valid reminder time.');
      setLoading(false);
      return;
    }

    const commonPayload = {
      medicineName,
      dosage,
      dosageForm,
      doseCount: Number(doseCount) || 1,
      frequency,
      scheduledTimes: cleanedTimes,
      mealRelation,
      startDate,
      endDate: endDate || null,
      expiryDate: expiryDate || null,
      maxDailyDosage: maxDailyDosage.trim() || null,
      maxDailyDoses: maxDailyDoses.trim() ? Math.max(1, Math.floor(Number(maxDailyDoses) || 1)) : null,
      totalQuantity: Math.max(1, Number(totalQuantity) || 1),
      currentStock: Math.max(0, Number(currentStock) || 0),
      lowStockThreshold: Math.max(0, Number(lowStockThreshold) || 0),
      imageUrl,
    };

    try {
      if (isEditing && editReminder) {
        const res = await apiFetch<{ reminder: Reminder }>(`/api/reminders/${editReminder.id}`, {
          method: 'PATCH',
          body: JSON.stringify(commonPayload),
        });
        onUpdated?.(res.reminder);
        onClose();
      } else {
        const res = await apiFetch<{ reminder: Reminder }>('/api/reminders', {
          method: 'POST',
          body: JSON.stringify({
            ...commonPayload,
            medicineId: prefillMedicine?.id ?? null,
            prescriptionId: verifiedPrescriptionId ?? null,
            isRxRequired: prefillMedicine?.isRxRequired ?? false,
          }),
        });
        onCreated(res.reminder);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reminder.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!editReminder) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/reminders/${editReminder.id}`, { method: 'DELETE' });
      onDeleted?.(editReminder.id, editReminder.medicineName);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete reminder.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit medication reminder' : 'Add medication reminder'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[92vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50/50">
          <div>
            <p className="text-xs font-medium text-teal-700">
              {isEditing ? 'Update Schedule, Limits & Expiry' : 'Smart Schedule, Stock & Safety'}
            </p>
            <h2 className="text-lg font-semibold text-slate-900">
              {isEditing ? `${t.edit} — ${editReminder?.medicineName}` : t.addMedicine}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer transition-colors"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          {!isEditing && prefillMedicine?.isRxRequired && verifiedPrescriptionId && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/60 px-3.5 py-2 text-xs text-teal-900">
              {t.rxAttached} — verified for this Rx medicine.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Medicine name</label>
              <input
                type="text"
                required
                value={medicineName}
                onChange={(e) => setMedicineName(e.target.value)}
                placeholder="e.g., Dolo 650 (Paracetamol)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dosage</label>
              <input
                type="text"
                required
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="e.g., 500 mg"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Form</label>
              <select
                value={dosageForm}
                onChange={(e) => setDosageForm(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              >
                <option value="Tablet">Tablet</option>
                <option value="Capsule">Capsule</option>
                <option value="Syrup">Syrup</option>
                <option value="Inhaler">Inhaler</option>
                <option value="Drops">Drops</option>
              </select>
            </div>
          </div>

          {/* Red Consumption Limit Safety Box */}
          <div className="rounded-xl border border-red-200 bg-red-50/60 p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-red-600">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{t.dailyLimitLabel}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-red-700 mb-1">
                  {t.maxDailyDosageLabel}
                </label>
                <input
                  type="text"
                  value={maxDailyDosage}
                  onChange={(e) => setMaxDailyDosage(e.target.value)}
                  placeholder="e.g., Max 4000 mg / 4 tablets per day"
                  className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-semibold text-red-600 placeholder:text-red-300 focus:border-red-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-red-700 mb-1">
                  {t.maxDailyDosesLabel}
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={maxDailyDoses}
                  onChange={(e) => setMaxDailyDoses(e.target.value)}
                  placeholder="4"
                  className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 font-mono text-xs font-bold text-red-600 tabular-nums focus:border-red-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Frequency</label>
              <select
                value={frequency}
                onChange={(e) => handleFrequencyChange(e.target.value as 'ONCE' | 'TWICE' | 'THRICE' | 'CUSTOM')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              >
                <option value="ONCE">Once daily</option>
                <option value="TWICE">Twice daily</option>
                <option value="THRICE">Thrice daily</option>
                <option value="CUSTOM">Custom times</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Meal relation</label>
              <select
                value={mealRelation}
                onChange={(e) =>
                  setMealRelation(e.target.value as 'BEFORE_FOOD' | 'AFTER_FOOD' | 'WITH_FOOD' | 'ANYTIME')
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              >
                <option value="BEFORE_FOOD">Before food</option>
                <option value="AFTER_FOOD">After food</option>
                <option value="WITH_FOOD">With food</option>
                <option value="ANYTIME">Anytime</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-700">Scheduled times (24-hour local)</label>
              <button
                type="button"
                onClick={() => {
                  setFrequency('CUSTOM');
                  setScheduledTimes((prev) => [...prev, '21:00']);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>Add time</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {scheduledTimes.map((time, idx) => (
                <div
                  key={`${idx}`}
                  className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus-within:border-teal-600"
                >
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => {
                      const next = [...scheduledTimes];
                      next[idx] = e.target.value;
                      setScheduledTimes(next);
                    }}
                    className="font-mono text-xs text-slate-900 focus:outline-none tabular-nums"
                  />
                  {scheduledTimes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setScheduledTimes((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="Remove time"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Units / dose</label>
              <input
                type="number"
                min={1}
                max={20}
                value={doseCount}
                onChange={(e) => setDoseCount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pack total</label>
              <input
                type="number"
                min={1}
                max={1000}
                value={totalQuantity}
                onChange={(e) => {
                  setTotalQuantity(e.target.value);
                  if (!isEditing) setCurrentStock(e.target.value);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Current stock</label>
              <input
                type="number"
                min={0}
                max={1000}
                value={currentStock}
                onChange={(e) => setCurrentStock(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Refill alert ≤</label>
              <input
                type="number"
                min={0}
                max={200}
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Start date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">End date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">{t.expiryDateLabel}</label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                  expiryPreview.state === 'EXPIRED'
                    ? 'border-red-400 bg-red-50 text-red-700 font-semibold'
                    : expiryPreview.state === 'EXPIRING_SOON'
                      ? 'border-amber-400 bg-amber-50 text-amber-900 font-semibold'
                      : 'border-slate-300 focus:border-teal-600'
                }`}
              />
            </div>
          </div>

          {expiryPreview.state === 'EXPIRED' && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              <CalendarX2 className="h-4 w-4 shrink-0" />
              <span>
                {t.expiredBadge} — {formatTemplate(t.expiredAgo, { days: Math.abs(expiryPreview.daysDiff ?? 0) })}
              </span>
            </div>
          )}
          {expiryPreview.state === 'EXPIRING_SOON' && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {t.expiringSoonBadge} — {formatTemplate(t.expiresInDays, { days: expiryPreview.daysDiff ?? 0 })}
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Medicine image preview</label>
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <MedicineImage
                src={imageUrl || null}
                alt={medicineName || dosageForm || 'Medicine'}
                dosageForm={dosageForm}
                className="h-14 w-20 shrink-0 rounded-lg border border-slate-200"
              />
              <div className="min-w-0 flex-1 text-[11px] text-slate-600">
                {imageUrl ? (
                  <p className="font-medium text-slate-800">Showing this medicine&apos;s unique catalog photo.</p>
                ) : (
                  <p>No photo assigned yet — displaying a neutral placeholder with the medicine name and form icon.</p>
                )}
              </div>
              {imageUrl && (
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {isEditing && confirmingDelete && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2 text-xs text-red-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                <span>
                  Permanently delete <strong>{editReminder?.medicineName}</strong> and its dose history?
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Keep
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  {deleting ? 'Deleting…' : 'Confirm Delete'}
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div>
              {isEditing && !confirmingDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t.deleteReminder}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {loading ? 'Saving…' : isEditing ? t.saveChanges : t.saveReminder}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
