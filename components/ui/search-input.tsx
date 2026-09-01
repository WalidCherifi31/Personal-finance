"use client";

import { type InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./icon";

export interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> {
  size?: "sm" | "md";
}

export function SearchInput({ size = "md", className, ...props }: SearchInputProps) {
  return (
    <div className="relative flex-1">
      <Icon
        name="search"
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
      />
      <input
        type="text"
        className={cn(
          "w-full rounded-2xl border border-border-default bg-surface-card pl-9 text-[15px] text-text-body",
          size === "sm" ? "py-2" : "py-3",
          className,
        )}
        {...props}
      />
    </div>
  );
}
