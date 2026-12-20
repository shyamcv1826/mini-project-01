interface DailyBarPoint {
  label: string;
  taken: number;
  scheduled: number;
}

interface DoseActivityBarChartProps {
  points: DailyBarPoint[];
  title?: string;
  subtitle?: string;
}

export function DoseActivityBarChart({
  points,
  title = 'Doses & Adherence',
  subtitle = 'Last 10 days',
}: DoseActivityBarChartProps) {
  const maxVal = Math.max(4, ...points.flatMap((p) => [p.taken, p.scheduled]));
  const chartHeight = 148;

  return (
    <div className="rounded-2xl border border-[#E2EAE8] bg-white p-5 shadow-[0_2px_10px_rgba(15,47,42,0.04)] flex flex-col justify-between h-full">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div>
          <h3 className="font-display text-sm font-bold text-[#0F2F2A]">{title}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#199F60]" />
            <span>Taken</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#0F4F3C]" />
            <span>Scheduled</span>
          </span>
        </div>
      </div>

      {/* Dual-series vertical bar chart matching MediStock reference */}
      <div className="w-full pt-2">
        <div className="flex items-end justify-between gap-1.5 sm:gap-2.5 border-b border-slate-100 px-1 h-[156px]">
          {points.map((pt, idx) => {
            const takenH = pt.taken > 0 ? Math.max(10, Math.round((pt.taken / maxVal) * chartHeight)) : 6;
            const schedH =
              pt.scheduled > 0 ? Math.max(10, Math.round((pt.scheduled / maxVal) * chartHeight)) : 6;
            return (
              <div
                key={`${pt.label}-${idx}`}
                className="flex flex-1 items-end justify-center gap-[3px] group"
                title={`${pt.label}: ${pt.taken} taken / ${pt.scheduled} scheduled`}
              >
                <div
                  className="w-2 sm:w-2.5 rounded-t-[3px] bg-[#199F60] transition-all group-hover:bg-[#22BA72]"
                  style={{ height: `${takenH}px` }}
                />
                <div
                  className="w-2 sm:w-2.5 rounded-t-[3px] bg-[#0F4F3C] transition-all group-hover:bg-[#17684F]"
                  style={{ height: `${schedH}px` }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between gap-1 px-1 text-[10px] text-slate-400 font-medium">
          {points.map((pt, idx) => (
            <span
              key={`lbl-${pt.label}-${idx}`}
              className={`flex-1 text-center truncate ${idx % 2 === 1 ? 'hidden sm:block' : ''}`}
            >
              {pt.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface CategorySlice {
  label: string;
  count: number;
  percent: number;
  color: string;
}

interface CategoryDonutChartProps {
  slices: CategorySlice[];
  total: number;
  centerSublabel?: string;
  title?: string;
}

export function CategoryDonutChart({
  slices,
  total,
  centerSublabel = 'items',
  title = 'Stock by Category',
}: CategoryDonutChartProps) {
  const size = 148;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <div className="rounded-2xl border border-[#E2EAE8] bg-white p-5 shadow-[0_2px_10px_rgba(15,47,42,0.04)] flex flex-col justify-between h-full">
      <div className="mb-3">
        <h3 className="font-display text-sm font-bold text-[#0F2F2A]">{title}</h3>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-5 my-auto">
        <div className="relative h-[148px] w-[148px] shrink-0">
          <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="#EAF0EE"
              strokeWidth={strokeWidth}
            />
            {slices.map((slice) => {
              const segLen = Math.max(0, (slice.percent / 100) * circumference - 2);
              const dashOffset = -cumulativeOffset;
              cumulativeOffset += (slice.percent / 100) * circumference;
              return (
                <circle
                  key={slice.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${segLen} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                  className="transition-all duration-500"
                />
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
            <span className="font-display text-2xl font-bold text-[#0F2F2A] leading-none tabular-nums">
              {total}
            </span>
            <span className="mt-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
              {centerSublabel}
            </span>
          </div>
        </div>

        <ul className="flex-1 w-full space-y-2.5">
          {slices.map((slice) => (
            <li key={slice.label} className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 min-w-0 text-slate-600">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="truncate font-medium">{slice.label}</span>
              </span>
              <span className="font-semibold text-[#0F2F2A] tabular-nums shrink-0">
                {slice.percent}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
