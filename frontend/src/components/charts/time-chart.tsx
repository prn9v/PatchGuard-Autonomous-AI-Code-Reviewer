"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface Series {
  key: string;
  label: string;
}

/** In this order everywhere: the first series of a chart always has the first color. */
const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"];

interface TimeChartProps {
  /** What the chart shows, for people who cannot see it. The table has the numbers. */
  label: string;
  data: readonly object[];
  x: string;
  series: Series[];
  formatX: (value: string) => string;
  formatY: (value: number) => string;
  /** For example [0, 1] for shares. From zero to the largest value when left out. */
  domain?: [number, number];
  /** Bars are for amounts of a day, which can be added up. Lines are for everything else. */
  kind: "line" | "bar";
}

export function TimeChart({ label, data, x, series, formatX, formatY, domain, kind }: TimeChartProps) {
  const shared = (
    <>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <XAxis
        dataKey={x}
        tickFormatter={formatX}
        minTickGap={32}
        tickLine={false}
        axisLine={{ stroke: "var(--border)" }}
        tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
        tickMargin={8}
      />
      <YAxis
        // Recharts breaks labels at normal spaces.
        tickFormatter={(value: number) => formatY(value).replaceAll(" ", "\u00a0")}
        domain={domain ?? [0, "auto"]}
        width={80}
        tickLine={false}
        axisLine={false}
        tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
      />
      <Tooltip
        cursor={kind === "line" ? { stroke: "var(--input)" } : { fill: "var(--accent)" }}
        isAnimationActive={false}
        content={({ active, payload, label: at }) =>
          active && payload?.length ? (
            <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-lg shadow-indigo/15">
              <p className="mb-1 text-muted-foreground">{formatX(String(at))}</p>
              {series.map(({ key, label: name }, index) => {
                const value = (payload[0]?.payload as Record<string, unknown> | undefined)?.[key];
                return (
                  <p key={key} className="flex items-center gap-2">
                    <Swatch index={index} />
                    <span className="font-bold tabular-nums">{typeof value === "number" ? formatY(value) : "No data"}</span>
                    <span className="text-muted-foreground">{name}</span>
                  </p>
                );
              })}
            </div>
          ) : null
        }
      />
    </>
  );
  const margin = { top: 8, right: 12, bottom: 0, left: 0 };
  return (
    <figure aria-label={label}>
      {series.length > 1 && (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map(({ key, label: name }, index) => (
            <li key={key} className="flex items-center gap-1.5">
              <Swatch index={index} />
              {name}
            </li>
          ))}
        </ul>
      )}
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          {kind === "line" ? (
            <LineChart data={data} margin={margin} accessibilityLayer>
              {shared}
              {series.map(({ key }, index) => (
                <Line
                  key={key}
                  dataKey={key}
                  type="linear"
                  stroke={COLORS[index]}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  // Days without a value are bridged, and dots show where values exist.
                  connectNulls
                  dot={{ r: 4, fill: COLORS[index], stroke: "var(--card)", strokeWidth: 2 }}
                  activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          ) : (
            <BarChart data={data} margin={margin} accessibilityLayer>
              {shared}
              {series.map(({ key }, index) => (
                <Bar
                  key={key}
                  dataKey={key}
                  stackId="all"
                  fill={COLORS[index]}
                  maxBarSize={24}
                  radius={index === series.length - 1 ? [4, 4, 0, 0] : 0}
                  stroke="var(--card)"
                  strokeWidth={series.length > 1 ? 1 : 0}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

function Swatch({ index }: { index: number }) {
  return <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: COLORS[index] }} />;
}
