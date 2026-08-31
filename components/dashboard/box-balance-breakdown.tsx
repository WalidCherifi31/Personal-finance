import { formatAmount } from "@/lib/money";

export interface BoxBalanceItem {
  name: string;
  balance: number;
}

const DOT_COLORS = ["bg-blue-500", "bg-green-600", "bg-amber-600", "bg-red-600", "bg-gray-500", "bg-black"];

export function BoxBalanceBreakdown({ boxes, total }: { boxes: BoxBalanceItem[]; total: number }) {
  return (
    <div className="flex h-full flex-col">
      <h3 className="text-sm font-semibold text-text-strong">Balance by box</h3>
      <div className="mt-4 flex flex-col gap-3">
        {boxes.map((box, index) => {
          const pct = total > 0 ? (box.balance / total) * 100 : 0;
          return (
            <div key={box.name} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${DOT_COLORS[index % DOT_COLORS.length]}`} />
                  {box.name}
                </span>
                <span className="text-text-muted">{pct.toFixed(0)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-150">
                <div
                  className={`h-full rounded-full ${DOT_COLORS[index % DOT_COLORS.length]}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-right text-xs tabular-nums text-text-muted">
                {formatAmount(box.balance)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
