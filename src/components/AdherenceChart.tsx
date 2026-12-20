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
  const percent = total > 0 ? Math.round((taken / total) * 100) : 0;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percent / 100) * circumference;

  const segments = [
    { label: 'Taken', count: taken, color: 'bg-emerald-500', text: 'text-emerald-700', icon: CheckCircle2 },
    { label: 'Upcoming', count: upcoming, color: 'bg-blue-500', text: 'text-blue-700', icon: Hourglass },
    { label: 'Snoozed', count: snoozed, color: 'bg-amber-500', text: 'text-amber-700', icon: Clock },
    { label: 'Missed', count: missed, color: 'bg-red-500', text: 'text-red-600', icon: AlertTriangle },
    { label: 'Skipped', count: skipped, color: 'bg-slate-400', text: 'text-slate-600', icon: SkipForward },
  ];

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900">Adherence Progress</h3>
          <p className="text-[11px] text-slate-500">Live dose completion breakdown for today</p>
        </div>
        <span className="rounded-full bg-teal-50 px-2.5 py-1 font-mono text-[11px] font-bold text-[#0D9488] tabular-nums">
          {taken}/{total} doses
        </span>
      </div>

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
              stroke="url(#adherenceGrad)"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              className="transition-all duration-700 ease-out"
            />
            <defs>
              <linearGradient id="adherenceGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0D9488" />
                <stop offset="100%" stopColor="#10B981" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {total > 0 ? `${percent}%` : '—'}
            </span>
            <span className="text-[10px] font-medium text-slate-500">Today</span>
          </div>
        </div>

        {/* Horizontal Progress Bars */}
        <div className="flex-1 w-full space-y-2.5">
          {total > 0 && (
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              {segments.map((seg) => {
                if (seg.count <= 0) return null;
                return (
                  <div
                    key={seg.label}
                    className={`${seg.color} transition-all duration-500`}
                    style={{ width: `${(seg.count / total) * 100}%` }}
                    title={`${seg.label}: ${seg.count}`}
                  />
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {segments.map((seg) => {
              const Icon = seg.icon;
              return (
                <div
                  key={seg.label}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-[#F8FAFC] px-2.5 py-1.5"
                >
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                    <Icon className={`h-3 w-3 shrink-0 ${seg.text}`} />
                    <span>{seg.label}</span>
                  </span>
                  <span className={`font-mono text-xs font-bold tabular-nums ${seg.text}`}>
                    {seg.count}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
