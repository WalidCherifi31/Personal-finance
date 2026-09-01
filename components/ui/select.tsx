"use client";

import { type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  options: SelectOption[];
  placeholder?: string;
  size?: "sm" | "md";
  clearable?: boolean;
}

export function Select({ options, placeholder, size = "md", clearable = false, className, ...props }: SelectProps) {
  const classes = cn(
    "rounded-lg border border-border-default bg-surface-card text-[15px] text-text-body",
    size === "sm" ? "px-3 py-2" : "px-3.5 py-3",
    className,
  );

  return (
    <select className={classes} {...props}>
      {placeholder ? (
        <option value="" disabled={!clearable}>
          {placeholder}
        </option>
      ) : null}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
