export interface BarItem {
  key: string;
  label: string;
  /** Behind the label, in small print. */
  note?: string;
  /** Null when it was not measured. */
  value: number | null;
  text: string;
}

/** Compares named things. Every bar has its number, so nothing has to be read off an axis. */
export function BarList({ items, max }: { items: BarItem[]; max?: number }) {
  const longest = max ?? Math.max(1e-9, ...items.map(({ value }) => value ?? 0));
  return (
    <ul className="grid gap-3">
      {items.map(({ key, label, note, value, text }) => (
        <li key={key} title={`${label}: ${text}`} className="grid gap-1 text-sm">
          <div className="flex items-baseline justify-between gap-4">
            <span className="min-w-0 truncate">
              {label}
              {note && <span className="ml-2 text-xs text-muted-foreground">{note}</span>}
            </span>
            <span className={value === null ? "shrink-0 text-xs text-muted-foreground" : "shrink-0 font-medium tabular-nums"}>{text}</span>
          </div>
          <div className="h-2">
            {value !== null && value > 0 && (
              <div className="h-full min-w-1 rounded-r-sm bg-chart-1" style={{ width: `${Math.min(100, (value / longest) * 100)}%` }} />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
