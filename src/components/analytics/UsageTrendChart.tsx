"use client";

import React, { useId, useState } from "react";
import { formatShortDate } from "@/lib/analytics/formatters";

export interface TrendSeriesItem {
  key: string;
  label: string;
  color: string;
  values: Array<number | null>;
}

interface UsageTrendChartProps {
  title: string;
  subtitle?: string;
  dates: string[];
  series: TrendSeriesItem[];
  mode?: "line" | "stacked-bar";
  valueFormatter?: (value: number) => string;
  headerRight?: React.ReactNode;
  emptyMessage?: string;
}

export const UsageTrendChart: React.FC<UsageTrendChartProps> = ({
  title,
  subtitle,
  dates,
  series,
  mode = "line",
  valueFormatter = (v) => v.toLocaleString("en-US"),
  headerRight,
  emptyMessage = "No activity recorded in this period.",
}) => {
  const gradId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const count = dates.length;
  const hasAnyNonNull = series.some((s) => s.values.some((v) => v !== null && v > 0));
  const hasAnyData = series.some((s) => s.values.some((v) => v !== null));

  let peak = 1;
  if (mode === "stacked-bar") {
    for (let i = 0; i < count; i += 1) {
      let stack = 0;
      for (const s of series) {
        const v = s.values[i];
        if (v !== null && v > 0) stack += v;
      }
      if (stack > peak) peak = stack;
    }
  } else {
    for (const s of series) {
      for (const v of s.values) {
        if (v !== null && v > peak) peak = v;
      }
    }
  }

  const width = 600;
  const height = 160;
  const padTop = 12;
  const padBottom = 10;
  const chartH = height - padTop - padBottom;
  const xFor = (i: number) => (count <= 1 ? width / 2 : (i * width) / (count - 1));
  const yFor = (val: number) => padTop + chartH - (val / peak) * chartH;

  // Build line segments breaking cleanly at null (unavailable) values.
  const buildSegments = (vals: Array<number | null>) => {
    const segs: string[] = [];
    let current = "";
    for (let i = 0; i < vals.length; i += 1) {
      const v = vals[i];
      if (v === null) {
        if (current) {
          segs.push(current);
          current = "";
        }
        continue;
      }
      const cmd = current ? "L" : "M";
      current += `${cmd}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)} `;
    }
    if (current) segs.push(current);
    return segs;
  };

  const activeBarWidth = count > 0 ? Math.max(2, Math.min(26, (width / count) * 0.65)) : 10;

  return (
    <div className="ua-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold" style={{ color: "var(--ua-ink)" }}>
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs mt-0.5" style={{ color: "var(--ua-muted)" }}>
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerRight}
          <button
            type="button"
            className="ua-control-btn text-xs"
            style={{ minHeight: "32px", padding: "0 10px" }}
            onClick={() => setShowTable((v) => !v)}
            aria-expanded={showTable}
          >
            {showTable ? "Hide table" : "View data table"}
          </button>
        </div>
      </div>

      {!hasAnyData ? (
        <div
          className="h-44 grid place-items-center text-xs text-center rounded-xl"
          style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}
        >
          Data unavailable for this period.
        </div>
      ) : !hasAnyNonNull ? (
        <div
          className="h-44 grid place-items-center text-xs text-center rounded-xl"
          style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}
        >
          {emptyMessage}
        </div>
      ) : (
        <div className="relative">
          <svg
            className="w-full h-44 overflow-visible"
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`${title}. ${dates.length} days from ${dates[0]} to ${dates[dates.length - 1]}. Peak value ${valueFormatter(peak)}.`}
          >
            <defs>
              <linearGradient id={gradId} x2="0" y2="1">
                <stop stopColor={series[0]?.color || "var(--ua-brand)"} stopOpacity="0.28" />
                <stop offset="1" stopColor={series[0]?.color || "var(--ua-brand)"} stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {[0, 0.33, 0.66, 1].map((t) => {
              const y = padTop + chartH * t;
              return (
                <line
                  key={t}
                  x1={0}
                  x2={width}
                  y1={y}
                  y2={y}
                  stroke="var(--ua-line)"
                  strokeDasharray="4 4"
                />
              );
            })}

            {mode === "line" &&
              series.map((s, sIdx) => {
                const segs = buildSegments(s.values);
                return (
                  <g key={s.key}>
                    {sIdx === 0 &&
                      segs.length === 1 &&
                      count > 1 &&
                      s.values.every((v) => v !== null) && (
                        <path
                          d={`${segs[0]} L${xFor(count - 1).toFixed(1)},${padTop + chartH} L0,${padTop + chartH} Z`}
                          fill={`url(#${gradId})`}
                        />
                      )}
                    {segs.map((d, segIdx) => (
                      <path
                        key={segIdx}
                        d={d}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={2.5}
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                    {s.values.map((v, i) =>
                      v !== null ? (
                        <circle
                          key={i}
                          cx={xFor(i)}
                          cy={yFor(v)}
                          r={hoveredIdx === i ? 5 : count <= 14 ? 3.5 : 2}
                          fill={s.color}
                        />
                      ) : null
                    )}
                  </g>
                );
              })}

            {mode === "stacked-bar" &&
              dates.map((_, i) => {
                const centerX = count <= 1 ? width / 2 : (i + 0.5) * (width / count);
                let cumulative = 0;
                return (
                  <g key={i}>
                    {series.map((s) => {
                      const v = s.values[i];
                      if (v === null || v <= 0) return null;
                      const barH = (v / peak) * chartH;
                      const y = padTop + chartH - cumulative - barH;
                      cumulative += barH;
                      return (
                        <rect
                          key={s.key}
                          x={centerX - activeBarWidth / 2}
                          y={y}
                          width={activeBarWidth}
                          height={Math.max(1, barH)}
                          fill={s.color}
                          rx={2}
                          opacity={hoveredIdx === null || hoveredIdx === i ? 1 : 0.45}
                        />
                      );
                    })}
                  </g>
                );
              })}

            {/* Interactive hit targets */}
            {dates.map((d, i) => {
              const slotW = count > 0 ? width / count : width;
              const startX =
                mode === "stacked-bar"
                  ? i * slotW
                  : Math.max(0, xFor(i) - slotW / 2);
              return (
                <rect
                  key={d}
                  x={startX}
                  y={0}
                  width={slotW}
                  height={height}
                  fill="transparent"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(i)}
                  onBlur={() => setHoveredIdx(null)}
                  tabIndex={0}
                  aria-label={`${formatShortDate(d)}: ${series
                    .map((s) => `${s.label} ${s.values[i] === null ? "unavailable" : valueFormatter(s.values[i]!)}`)
                    .join(", ")}`}
                >
                  <title>
                    {formatShortDate(d)} —{" "}
                    {series
                      .map((s) => `${s.label}: ${s.values[i] === null ? "Unavailable" : valueFormatter(s.values[i]!)}`)
                      .join(" · ")}
                  </title>
                </rect>
              );
            })}
          </svg>

          {hoveredIdx !== null && dates[hoveredIdx] && (
            <div
              className="mt-2 px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-x-4 gap-y-1"
              style={{
                background: "var(--ua-raised)",
                border: "1px solid var(--ua-line)",
                color: "var(--ua-ink)",
              }}
              aria-live="polite"
            >
              <strong>{formatShortDate(dates[hoveredIdx])}</strong>
              {series.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full inline-block"
                    style={{ background: s.color }}
                    aria-hidden="true"
                  />
                  <span style={{ color: "var(--ua-muted)" }}>{s.label}:</span>
                  <span>
                    {s.values[hoveredIdx] === null
                      ? "Unavailable"
                      : valueFormatter(s.values[hoveredIdx]!)}
                  </span>
                </span>
              ))}
            </div>
          )}

          <div
            className="flex justify-between text-[11px] mt-2"
            style={{ color: "var(--ua-muted)" }}
          >
            <span>{dates[0] ? formatShortDate(dates[0]) : ""}</span>
            <span>Peak: {valueFormatter(peak)}</span>
            <span>{dates[count - 1] ? formatShortDate(dates[count - 1]) : ""}</span>
          </div>
        </div>
      )}

      {series.length > 1 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--ua-muted)" }}>
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm inline-block"
                style={{ background: s.color }}
                aria-hidden="true"
              />
              {s.label}
            </span>
          ))}
        </div>
      )}

      {showTable && (
        <div className="overflow-x-auto max-h-64 overflow-y-auto rounded-xl" style={{ border: "1px solid var(--ua-line)" }}>
          <table className="w-full text-xs text-left">
            <thead style={{ background: "var(--ua-raised)", color: "var(--ua-muted)" }}>
              <tr>
                <th className="py-2 px-3 font-semibold">Date</th>
                {series.map((s) => (
                  <th key={s.key} className="py-2 px-3 font-semibold text-right">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dates.map((d, i) => (
                <tr key={d} style={{ borderTop: "1px solid var(--ua-line)" }}>
                  <td className="py-1.5 px-3 whitespace-nowrap">{d}</td>
                  {series.map((s) => (
                    <td key={s.key} className="py-1.5 px-3 text-right whitespace-nowrap">
                      {s.values[i] === null ? "Unavailable" : valueFormatter(s.values[i]!)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
