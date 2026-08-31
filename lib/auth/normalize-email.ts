/**
 * Normalizes an email address for storage and lookup: trims surrounding
 * whitespace and lowercases it, so "Noura@Example.com" and
 * "noura@example.com " are treated as the same account everywhere.
 *
 * Every path that reads or writes `User.email` (sign-up, sign-in) MUST
 * route through this so the `@unique` constraint and credential lookups
 * stay case-insensitive in practice.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
