import { useState } from 'react';
import { BellRing, Check, Clock, X, ShieldAlert, CalendarX2, AlertTriangle, Volume2, VolumeX } from 'lucide-react';
import type { Reminder } from '../types.ts';
import { formatMealRelation, formatTime12h } from '../lib/utils.ts';
import { getDosageLimitStatus, getExpiryStatus } from '../lib/safety.ts';
import { formatTemplate, useLanguage } from '../lib/i18n.ts';
import { MedicineImage } from './MedicineImage.tsx';

export interface ActiveAlarm {
  key: string;
  isTest?: boolean;
  reminder: Reminder;
  scheduledTime: string;
  takenSlotsToday?: number;
}

interface DoseAlarmModalProps {
  alarm: ActiveAlarm | null;
  snoozeMinutes?: number;
  soundEnabled?: boolean;
  onToggleMute?: () => void;
  onMarkTaken: (alarm: ActiveAlarm) => void;
  onSnooze: (alarm: ActiveAlarm, minutes?: number) => void;
  onDismiss: (alarm: ActiveAlarm) => void;
}

export function DoseAlarmModal({
  alarm,
  snoozeMinutes = 15,
  soundEnabled = true,
  onToggleMute,
  onMarkTaken,
  onSnooze,
  onDismiss,
}: DoseAlarmModalProps) {
  const { t } = useLanguage();
  const [confirmOverLimit, setConfirmOverLimit] = useState(false);

  if (!alarm) return null;

  const { reminder, scheduledTime, isTest, takenSlotsToday = 0 } = alarm;
  const expiry = getExpiryStatus(reminder.expiryDate);
  const limitStatus = getDosageLimitStatus(takenSlotsToday, reminder.doseCount, reminder.maxDailyDoses);
  const wouldExceed =
    !isTest && limitStatus.limitUnits !== null && limitStatus.nextUnits > limitStatus.limitUnits;

  const handleTakeClick = () => {
    if (wouldExceed && !confirmOverLimit) {
      setConfirmOverLimit(true);
      return;
    }
    setConfirmOverLimit(false);
    onMarkTaken(alarm);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="alertdialog"
      aria-modal="true"
      aria-label="Medication reminder alarm"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-teal-200 shadow-2xl overflow-hidden">
        <div
          className={`px-6 py-5 text-white flex items-center justify-between ${
            expiry.state === 'EXPIRED'
              ? 'bg-gradient-to-r from-red-600 to-red-700'
              : 'bg-gradient-to-r from-teal-600 to-teal-700'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 animate-bounce">
              <BellRing className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-xs font-medium text-white/85">
                {isTest ? t.alarmTestPreview : t.alarmDueNow}
              </p>
              <p className="font-mono text-lg font-bold tabular-nums">
                {formatTime12h(scheduledTime)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {onToggleMute && (
              <button
                type="button"
                onClick={onToggleMute}
                className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/25 cursor-pointer"
                aria-label={soundEnabled ? 'Mute alarm sound' : 'Unmute alarm sound'}
                title={soundEnabled ? 'Mute alarm sound' : 'Unmute alarm sound'}
              >
                {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setConfirmOverLimit(false);
                onDismiss(alarm);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
              aria-label="Dismiss alarm"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {/* Expiry alert inside alarm */}
          {expiry.state === 'EXPIRED' && (
            <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-700">
              <CalendarX2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                {t.expiredBadge} ({formatTemplate(t.expiredAgo, { days: Math.abs(expiry.daysDiff ?? 0) })}) — do not take expired stock.
              </span>
            </div>
          )}
          {expiry.state === 'EXPIRING_SOON' && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                {t.expiringSoonBadge} — {formatTemplate(t.expiresInDays, { days: expiry.daysDiff ?? 0 })}
              </span>
            </div>
          )}

          <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <MedicineImage
              src={reminder.imageUrl}
              alt={reminder.medicineName}
              dosageForm={reminder.dosageForm}
              className="h-16 w-20 shrink-0 rounded-lg border border-slate-200"
            />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 leading-snug">
                {reminder.medicineName}
              </h2>
              <p className="mt-0.5 text-sm font-medium text-teal-700">
                {reminder.dosage} · {reminder.dosageForm}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {reminder.doseCount} {reminder.doseCount === 1 ? 'unit' : 'units'} ·{' '}
                {formatMealRelation(reminder.mealRelation)}
              </p>
            </div>
          </div>

          {/* Red dosage / consumption limit callout */}
          {(reminder.maxDailyDosage || limitStatus.limitUnits) && (
            <div className="rounded-lg border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-xs text-red-600 space-y-0.5">
              <p className="inline-flex items-center gap-1.5 font-bold">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {t.dailyLimitLabel}:{' '}
                  {reminder.maxDailyDosage || `${limitStatus.limitUnits} units/day`}
                </span>
              </p>
              {wouldExceed && (
                <p className="font-bold text-red-700">
                  {formatTemplate(t.exceededLimitWarning, {
                    used: limitStatus.nextUnits,
                    max: limitStatus.limitUnits ?? 0,
                  })}
                </p>
              )}
              {!wouldExceed && limitStatus.level === 'APPROACHING' && (
                <p className="font-semibold text-red-600">
                  {formatTemplate(t.approachingLimitWarning, {
                    used: limitStatus.consumedUnits,
                    max: limitStatus.limitUnits ?? 0,
                  })}
                </p>
              )}
            </div>
          )}

          {confirmOverLimit && (
            <div className="rounded-lg border border-red-400 bg-red-100/80 p-3 text-xs text-red-800 font-medium">
              {formatTemplate(t.confirmOverLimitBody, {
                name: reminder.medicineName,
                next: limitStatus.nextUnits,
                max: limitStatus.limitUnits ?? 0,
              })}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleTakeClick}
              className={`w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold text-white transition-colors shadow-sm cursor-pointer ${
                confirmOverLimit
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-teal-600 hover:bg-teal-700'
              }`}
            >
              <Check className="h-4 w-4" />
              <span>{confirmOverLimit ? t.proceedAnyway : t.alarmMarkTaken}</span>
            </button>
            <div className="space-y-1.5">
              <div className="grid grid-cols-3 gap-2">
                {[5, 10, 15].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setConfirmOverLimit(false);
                      onSnooze(alarm, mins);
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      snoozeMinutes === mins
                        ? 'border-amber-400 bg-amber-100 text-amber-950'
                        : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    <Clock className="h-3 w-3" />
                    <span>{mins} min</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmOverLimit(false);
                  onDismiss(alarm);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {t.alarmDismiss}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
