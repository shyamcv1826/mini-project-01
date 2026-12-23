import { useState } from 'react';

interface DailyBarPoint {
  label: string;
  taken: number;
  scheduled: number;
  date?: string;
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
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const maxVal = Math.max(4, ...points.flatMap((p) => [p.taken, p.scheduled]));
  const chartHeight = 148;
  const activePoint = activeIdx !== null ? points[activeIdx] : null;

  return (
    <div
      className="rounded-2xl border border-[#E2EAE8] bg-white p-5 shadow-[0_2px_10px_rgba(15,47,42,0.04)] flex flex-col justify-between h-full relative"
      onMouseLeave={() => setActiveIdx(null)}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <h3 className="font-display text-sm font-bold text-[#0F2F2A]">{title}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">{subtitle} · tap or hover bars</p>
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

      {/* Exact tooltip display for hover and mobile touch */}
      <div className="min-h-[30px] mb-1">
        {activePoint ? (
          <div
            role="status"
            className="inline-flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg border border-emerald-200 bg-emerald-50/90 px-2.5 py-1 text-[11px] font-medium text-[#0F2F2A]"
          >
            <span className="font-bold">{activePoint.date || activePoint.label}</span>
            <span className="text-[#199F60] font-semibold tabular-nums">Taken: {activePoint.taken}</span>
            <span className="text-[#0F4F3C] font-semibold tabular-nums">Scheduled: {activePoint.scheduled}</span>
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">Select a day bar to inspect exact doses</span>
        )}
      </div>

      {/* Dual-series vertical bar chart with hover + touch focus */}
      <div className="w-full pt-1">
        <div className="flex items-end justify-between gap-1 sm:gap-2 border-b border-slate-100 px-1 h-[156px]">
          {points.map((pt, idx) => {
            const takenH = pt.taken > 0 ? Math.max(10, Math.round((pt.taken / maxVal) * chartHeight)) : 6;
            const schedH =
              pt.scheduled > 0 ? Math.max(10, Math.round((pt.scheduled / maxVal) * chartHeight)) : 6;
            const isSelected = activeIdx === idx;
            return (
              <button
                key={`${pt.label}-${idx}`}
                type="button"
                aria-label={`${pt.label}: ${pt.taken} taken out of ${pt.scheduled} scheduled`}
                onMouseEnter={() => setActiveIdx(idx)}
                onFocus={() => setActiveIdx(idx)}
                onClick={() => setActiveIdx((prev) => (prev === idx ? null : idx))}
                onTouchStart={() => setActiveIdx(idx)}
                className={`flex flex-1 items-end justify-center gap-[3px] h-full rounded-t-md px-0.5 pt-1 transition-all cursor-pointer focus:outline-none ${
                  isSelected ? 'bg-emerald-50/80 ring-1 ring-emerald-300' : 'hover:bg-slate-50'
                } ${activeIdx !== null && !isSelected ? 'opacity-50' : 'opacity-100'}`}
              >
                <span
                  className="w-2 sm:w-2.5 rounded-t-[3px] bg-[#199F60] transition-all"
                  style={{ height: `${takenH}px` }}
                />
                <span
                  className="w-2 sm:w-2.5 rounded-t-[3px] bg-[#0F4F3C] transition-all"
                  style={{ height: `${schedH}px` }}
                />
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between gap-1 px-1 text-[10px] text-slate-400 font-medium">
          {points.map((pt, idx) => (
            <span
              key={`lbl-${pt.label}-${idx}`}
              className={`flex-1 text-center truncate ${idx % 2 === 1 ? 'hidden sm:block' : ''} ${
                activeIdx === idx ? 'text-[#0F2F2A] font-bold' : ''
              }`}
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
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const size = 148;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const activeSlice = activeIdx !== null ? slices[activeIdx] : null;
  let cumulativeOffset = 0;

  return (
    <div
      className="rounded-2xl border border-[#E2EAE8] bg-white p-5 shadow-[0_2px_10px_rgba(15,47,42,0.04)] flex flex-col justify-between h-full"
      onMouseLeave={() => setActiveIdx(null)}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-bold text-[#0F2F2A]">{title}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">Tap or hover a slice for details</p>
        </div>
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
            {slices.map((slice, idx) => {
              const segLen = Math.max(0, (slice.percent / 100) * circumference - 2);
              const dashOffset = -cumulativeOffset;
              cumulativeOffset += (slice.percent / 100) * circumference;
              const isSelected = activeIdx === idx;
              return (
                <circle
                  key={slice.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={isSelected ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${segLen} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                  opacity={activeIdx !== null && !isSelected ? 0.4 : 1}
                  className="transition-all duration-200 cursor-pointer"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => setActiveIdx((prev) => (prev === idx ? null : idx))}
                  onTouchStart={() => setActiveIdx(idx)}
                />
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
            <span className="font-display text-2xl font-bold text-[#0F2F2A] leading-none tabular-nums">
              {activeSlice ? activeSlice.count : total}
            </span>
            <span className="mt-1 text-[10px] font-medium uppercase tracking-wider text-slate-500 truncate max-w-[90px]">
              {activeSlice ? `${activeSlice.label} (${activeSlice.percent}%)` : centerSublabel}
            </span>
          </div>
        </div>

        <ul className="flex-1 w-full space-y-1.5">
          {slices.map((slice, idx) => {
            const isSelected = activeIdx === idx;
            return (
              <li key={slice.label}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onFocus={() => setActiveIdx(idx)}
                  onClick={() => setActiveIdx((prev) => (prev === idx ? null : idx))}
                  onTouchStart={() => setActiveIdx(idx)}
                  className={`w-full flex items-center justify-between gap-2 text-xs rounded-lg px-2 py-1.5 transition-all cursor-pointer ${
                    isSelected ? 'bg-teal-50 ring-1 ring-teal-300' : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0 text-slate-700">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate font-medium">{slice.label}</span>
                  </span>
                  <span className="font-semibold text-[#0F2F2A] tabular-nums shrink-0">
                    {slice.count} · {slice.percent}%
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
