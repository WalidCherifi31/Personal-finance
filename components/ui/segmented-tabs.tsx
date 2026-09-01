"use client";

export interface SegmentedTab {
  value: string;
  label: string;
}

export function SegmentedTabs({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: SegmentedTab[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={["flex items-center gap-1", className ?? ""].join(" ")}>
      {tabs.map((tab) => {
        const isActive = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.value)}
            className={[
              "rounded-lg px-3 py-2 text-[15px] font-medium transition-colors",
              isActive ? "bg-black text-white" : "text-text-secondary hover:bg-gray-100",
            ].join(" ")}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
