const TIME_ZONE = "Asia/Kuwait";

export function formatDate(date: Date | string, style: "full" | "short" = "full"): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-US", {
    timeZone: TIME_ZONE,
    month: "short",
    day: "numeric",
    ...(style === "full" ? { year: "numeric" as const } : {}),
  });
}
