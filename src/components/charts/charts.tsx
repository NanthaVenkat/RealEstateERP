"use client";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { STATUS_SERIES } from "@/lib/status-colors";
import { fmtINRCompact } from "@/lib/format";
const SINGLE = "#257de0";
const AXIS = { fontSize: 11, fill: "#64748b" };

type Row = Record<string, string | number>;

function TipBox({ title, items, money }: { title: string; items: { label: string; value: number; color?: string }[]; money?: boolean }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-navy-950">{title}</p>
      {items.map((i) => (
        <p key={i.label} className="flex items-center justify-between gap-4 text-slate-600">
          <span className="flex items-center gap-1.5">{i.color && <span className="h-2 w-2 rounded-sm" style={{ background: i.color }} />}{i.label}</span>
          <span className="font-medium tabular-nums text-navy-950">{money ? fmtINRCompact(i.value) : i.value}</span>
        </p>
      ))}
    </div>
  );
}

export function Legend() {
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {STATUS_SERIES.map((s) => <span key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}
    </div>
  );
}

/** Horizontal stacked bar of unit status per category; clicking a bar drills into the inventory list. */
export function StatusStackChart({ data, labelKey, hrefPrefix, hrefKey }: { data: Row[]; labelKey: string; hrefPrefix: string; hrefKey: string }) {
  const router = useRouter();
  const height = Math.max(120, data.length * 34 + 40);
  return (
    <>
      <Legend />
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke="#eef2f7" />
          <XAxis type="number" allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey={labelKey} width={140} tick={AXIS} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: "#f1f4f9" }} content={({ active, payload, label }) => active && payload?.length ? (
            <TipBox title={String(label)} items={STATUS_SERIES.map((s) => ({ label: s.label, value: Number((payload[0].payload as Row)[s.key] ?? 0), color: s.color }))} />
          ) : null} />
          {STATUS_SERIES.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} stackId="a" fill={s.color} stroke="#ffffff" strokeWidth={2} maxBarSize={22}
              radius={i === STATUS_SERIES.length - 1 ? [0, 4, 4, 0] : 0} cursor="pointer" onClick={(d) => router.push(hrefPrefix + encodeURIComponent(String((d.payload as Row)[hrefKey])))} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

/** Single-series horizontal bar (no legend: one series). */
export function CountBarChart({ data, labelKey, valueKey, valueLabel, hrefPrefix, hrefKey, money }: { data: Row[]; labelKey: string; valueKey: string; valueLabel: string; hrefPrefix: string; hrefKey: string; money?: boolean }) {
  const fmt = (v: unknown) => (money ? fmtINRCompact(Number(v)) : String(v));
  const router = useRouter();
  const height = Math.max(100, data.length * 30 + 30);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }} barCategoryGap={8}>
        <CartesianGrid horizontal={false} stroke="#eef2f7" />
        <XAxis type="number" allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} tickFormatter={fmt} />
        <YAxis type="category" dataKey={labelKey} width={130} tick={AXIS} axisLine={false} tickLine={false} />
        <Tooltip cursor={{ fill: "#f1f4f9" }} content={({ active, payload, label }) => active && payload?.length ? (
          <TipBox title={String(label)} money={money} items={[{ label: valueLabel, value: Number(payload[0].value) }]} />
        ) : null} />
        <Bar dataKey={valueKey} fill={SINGLE} radius={[0, 4, 4, 0]} maxBarSize={18} cursor="pointer" label={{ position: "right", fontSize: 11, fill: "#334155", formatter: fmt }}
          onClick={(d) => router.push(hrefPrefix + encodeURIComponent(String((d.payload as Row)[hrefKey])))} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Single-series vertical columns by month (money unless `money={false}`). Clicking a column opens the row's `href`. */
export function MonthColumnChart({ data, valueKey, valueLabel, money = true }: { data: { label: string; href: string; [k: string]: string | number | null }[]; valueKey: string; valueLabel: string; money?: boolean }) {
  const router = useRouter();
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 16, bottom: 4 }} barCategoryGap={6}>
        <CartesianGrid vertical={false} stroke="#eef2f7" />
        <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} width={money ? 64 : 40} allowDecimals={false} tickFormatter={(v) => (money ? fmtINRCompact(Number(v)) : String(v))} />
        <Tooltip cursor={{ fill: "#f1f4f9" }} content={({ active, payload, label }) => active && payload?.length ? (
          <TipBox title={String(label)} money={money} items={[{ label: valueLabel, value: Number(payload[0].value) }]} />
        ) : null} />
        <Bar dataKey={valueKey} fill={SINGLE} radius={[4, 4, 0, 0]} maxBarSize={28} cursor="pointer" onClick={(d) => router.push(String((d.payload as Row).href))} />
      </BarChart>
    </ResponsiveContainer>
  );
}
