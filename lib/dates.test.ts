import { describe, expect, it } from "vitest";
import { formatDate } from "./dates";

describe("formatDate", () => {
  it("formats a full date with the year, pinned to Asia/Kuwait regardless of local timezone", () => {
    expect(formatDate("2026-08-30T00:00:00.000Z", "full")).toBe("Aug 30, 2026");
  });

  it("formats a short date without the year", () => {
    expect(formatDate("2026-08-30T00:00:00.000Z", "short")).toBe("Aug 30");
  });

  it("defaults to the full style when none is given", () => {
    expect(formatDate("2026-08-30T00:00:00.000Z")).toBe("Aug 30, 2026");
  });

  it("accepts a Date object as well as a string", () => {
    expect(formatDate(new Date("2026-08-30T00:00:00.000Z"), "short")).toBe("Aug 30");
  });
});
