import { type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icon";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  "aria-label": string;
}

export function IconButton({ icon, className, ...props }: IconButtonProps) {
  const classes = cn(
    "flex h-10 w-10 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-gray-100 disabled:opacity-40 disabled:pointer-events-none",
    className,
  );

  return (
    <button className={classes} {...props}>
      <Icon name={icon} />
    </button>
  );
}
