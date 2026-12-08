"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatDuration, formatNumber, formatUsd } from "@/lib/format";

export type ValueFormat = "number" | "usd" | "duration";

const formatters: Record<ValueFormat, (v: number) => string> = {
  number: (v) => formatNumber(v, { compact: true }),
  usd: (v) => formatUsd(v),
  duration: (v) => formatDuration(v),
};

function tickTime(iso: string, spanMs: number) {
  const d = new Date(iso);
  if (spanMs <= 36 * 3_600_000) return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export interface SeriesDef {
  key: string;
  label: string;
  color: string;
}

function ChartTooltip({ active, payload, label, format, spanMs }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; format: ValueFormat; spanMs: number }) {
  if (!active || !payload?.length || !label) return null;
  const d = new Date(label);
  return (
    <div className="rounded-md border border-line-strong bg-raised px-2.5 py-2 text-xs shadow-lg shadow-black/40">
      <div className="mb-1 text-fg-muted">
        {spanMs <= 36 * 3_600_000 ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
      </div>
      {payload.map((p) => (
        <div key={p.name} className="tabular flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-fg-muted">
            <span className="inline-block size-2 rounded-sm" style={{ background: p.color }} />
            {p.name}
          </span>
          <span className="text-fg">{formatters[format](Number(p.value) || 0)}</span>
        </div>
      ))}
    </div>
  );
}

export function TimeChart({
  data,
  series,
  format = "number",
  height = 180,
  stacked = false,
  kind = "area",
}: {
  data: object[];
  series: SeriesDef[];
  format?: ValueFormat;
  height?: number;
  stacked?: boolean;
  kind?: "area" | "bar";
}) {
  const rows = data as { t?: string }[];
  const first = rows[0]?.t;
  const last = rows[rows.length - 1]?.t;
  const spanMs = first && last ? new Date(last).getTime() - new Date(first).getTime() : 0;
  const axis = { stroke: "#636a7b", fontSize: 11, tickLine: false, axisLine: false } as const;
  const common = (
    <>
      <CartesianGrid vertical={false} stroke="#262a36" />
      <XAxis dataKey="t" {...axis} tickFormatter={(v: string) => tickTime(v, spanMs)} minTickGap={40} />
      <YAxis {...axis} width={52} tickFormatter={(v: number) => formatters[format](v)} allowDecimals={format !== "number"} />
      <Tooltip cursor={{ fill: "#1a1d26", stroke: "#343a4a" }} content={<ChartTooltip format={format} spanMs={spanMs} />} />
    </>
  );
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        {kind === "bar" ? (
          <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            {common}
            {series.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} stackId={stacked ? "a" : undefined} isAnimationActive={false} maxBarSize={24} />
            ))}
          </BarChart>
        ) : (
          <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            {common}
            {series.map((s) => (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                fill={s.color}
                fillOpacity={0.12}
                strokeWidth={1.5}
                stackId={stacked ? "a" : undefined}
                isAnimationActive={false}
                connectNulls
              />
            ))}
          </AreaChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
