const MINUS_SIGN = "−";

function toNumber(value: number | string): number {
  return typeof value === "number" ? value : Number(value);
}

export function formatAmount(
  value: number | string,
  options: { decimals?: number } = {},
): string {
  const decimals = options.decimals ?? 3;
  const magnitude = Math.abs(toNumber(value));
  const formatted = magnitude.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${formatted} KWD`;
}

export function formatSigned(
  value: number | string,
  options: { decimals?: number } = {},
): string {
  const decimals = options.decimals ?? 3;
  const numeric = toNumber(value);
  const sign = numeric < 0 ? MINUS_SIGN : "+";
  const formatted = Math.abs(numeric).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${formatted}`;
}
