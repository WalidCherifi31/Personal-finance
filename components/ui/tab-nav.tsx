"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface Tab {
  label: string;
  href: string;
}

export function TabNav({ tabs, className }: { tabs: Tab[]; className?: string }) {
  const pathname = usePathname();

  return (
    <nav className={["flex items-center gap-1", className ?? ""].join(" ")}>
      {tabs.map((tab) => {
        const isActive = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? "page" : "false"}
            className={[
              "rounded-lg px-3 py-2 text-[15px] font-medium transition-colors",
              isActive
                ? "bg-black text-white"
                : "text-text-secondary hover:bg-gray-100",
            ].join(" ")}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
