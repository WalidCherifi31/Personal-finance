import { formatAmount } from "@/lib/money";

export interface MonthBar {
  label: string;
  in: number;
  out: number;
}

export function AllocationChart({ months }: { months: MonthBar[] }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.in, m.out]));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-strong">Allocated vs. spent</h3>
        <div className="flex items-center gap-4 text-sm text-text-secondary">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> In
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-gray-300" /> Out
          </span>
        </div>
      </div>
      <div className="mt-4 flex flex-1 items-end justify-between gap-3">
        {months.map((month) => (
          <div key={month.label} className="flex flex-1 flex-col items-center gap-1.5">
            <div className="flex h-32 w-full items-end justify-center gap-1">
              <div
                className="w-3 rounded-t bg-blue-500"
                style={{ height: `${(month.in / max) * 100}%` }}
                title={formatAmount(month.in)}
              />
              <div
                className="w-3 rounded-t bg-gray-300"
                style={{ height: `${(month.out / max) * 100}%` }}
                title={formatAmount(month.out)}
              />
            </div>
            <span className="text-xs text-text-muted">{month.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
