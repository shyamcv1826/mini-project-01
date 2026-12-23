import { useState } from 'react';
import { CheckCircle2, Clock, AlertTriangle, SkipForward, Hourglass } from 'lucide-react';

interface AdherenceChartProps {
  total: number;
  taken: number;
  upcoming: number;
  snoozed: number;
  missed: number;
  skipped: number;
}

export function AdherenceChart({
  total,
  taken,
  upcoming,
  snoozed,
  missed,
  skipped,
}: AdherenceChartProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const percent = total > 0 ? Math.round((taken / total) * 100) : 0;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percent / 100) * circumference;

  const segments = [
    { label: 'Taken', count: taken, color: 'bg-emerald-500', stroke: '#10B981', text: 'text-emerald-700', icon: CheckCircle2 },
    { label: 'Upcoming', count: upcoming, color: 'bg-blue-500', stroke: '#3B82F6', text: 'text-blue-700', icon: Hourglass },
    { label: 'Snoozed', count: snoozed, color: 'bg-amber-500', stroke: '#F59E0B', text: 'text-amber-700', icon: Clock },
    { label: 'Missed', count: missed, color: 'bg-red-500', stroke: '#EF4444', text: 'text-red-600', icon: AlertTriangle },
    { label: 'Skipped', count: skipped, color: 'bg-slate-400', stroke: '#94A3B8', text: 'text-slate-600', icon: SkipForward },
  ];

  const activeSeg = activeIdx !== null ? segments[activeIdx] : null;
  const activePercent = activeSeg && total > 0 ? Math.round((activeSeg.count / total) * 100) : 0;

  return (
    <section
      className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm hover:shadow-md transition-shadow relative"
      onMouseLeave={() => setActiveIdx(null)}
    >
      <div className="flex items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900">Adherence Progress</h3>
          <p className="text-[11px] text-slate-500">Tap or hover a segment for exact counts</p>
        </div>
        <span className="rounded-full bg-teal-50 px-2.5 py-1 font-mono text-[11px] font-bold text-[#0D9488] tabular-nums">
          {taken}/{total} doses
        </span>
      </div>

      {/* Live interactive tooltip banner */}
      {activeSeg && (
        <div
          role="status"
          className="mb-3 flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50/80 px-3 py-2 text-xs text-slate-900"
        >
          <span className="flex items-center gap-2 font-semibold">
            <span className={`h-2.5 w-2.5 rounded-full ${activeSeg.color}`} />
            <span>{activeSeg.label}</span>
          </span>
          <span className="font-mono font-bold tabular-nums">
            {activeSeg.count} dose{activeSeg.count === 1 ? '' : 's'} ({activePercent}%)
          </span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-center gap-5">
        {/* Donut Progress Ring */}
        <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
          <svg className="h-28 w-28 -rotate-90" viewBox="0 0 108 108" aria-label={`Adherence ${percent}%`}>
            <circle cx="54" cy="54" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="10" />
            <circle
              cx="54"
              cy="54"
              r={radius}
              fill="none"
              stroke={activeSeg ? activeSeg.stroke : 'url(#adherenceGrad)'}
              strokeWidth={activeSeg ? 12 : 10}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={
                activeSeg && total > 0
                  ? circumference - (activeSeg.count / total) * circumference
                  : offset
              }
              className="transition-all duration-300 ease-out"
            />
            <defs>
              <linearGradient id="adherenceGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0D9488" />
                <stop offset="100%" stopColor="#10B981" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {total > 0 ? `${activeSeg ? activePercent : percent}%` : '—'}
            </span>
            <span className="text-[10px] font-medium text-slate-500">
              {activeSeg ? activeSeg.label : 'Today'}
            </span>
          </div>
        </div>

        {/* Interactive Progress Bars */}
        <div className="flex-1 w-full space-y-2.5">
          {total > 0 && (
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
              {segments.map((seg, idx) => {
                if (seg.count <= 0) return null;
                const isSelected = activeIdx === idx;
                return (
                  <button
                    key={seg.label}
                    type="button"
                    aria-label={`${seg.label}: ${seg.count} doses`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onFocus={() => setActiveIdx(idx)}
                    onClick={() => setActiveIdx((prev) => (prev === idx ? null : idx))}
                    onTouchStart={() => setActiveIdx(idx)}
                    className={`${seg.color} transition-all duration-200 cursor-pointer focus:outline-none ${
                      activeIdx !== null && !isSelected ? 'opacity-45' : 'opacity-100'
                    }`}
                    style={{ width: `${(seg.count / total) * 100}%` }}
                  />
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {segments.map((seg, idx) => {
              const Icon = seg.icon;
              const isSelected = activeIdx === idx;
              return (
                <button
                  key={seg.label}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onFocus={() => setActiveIdx(idx)}
                  onClick={() => setActiveIdx((prev) => (prev === idx ? null : idx))}
                  onTouchStart={() => setActiveIdx(idx)}
                  className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 transition-all cursor-pointer text-left ${
                    isSelected
                      ? 'border-teal-400 bg-teal-50/70 ring-1 ring-teal-300'
                      : 'border-slate-100 bg-[#F8FAFC] hover:border-slate-300'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                    <Icon className={`h-3 w-3 shrink-0 ${seg.text}`} />
                    <span>{seg.label}</span>
                  </span>
                  <span className={`font-mono text-xs font-bold tabular-nums ${seg.text}`}>
                    {seg.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
