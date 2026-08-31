import { describe, expect, it } from "vitest";
import { formatAmount, formatSigned } from "./money";

describe("formatAmount", () => {
  it("formats with 3 decimals and a KWD suffix by default", () => {
    expect(formatAmount(1000)).toBe("1,000.000 KWD");
  });

  it("rounds to the requested decimal count", () => {
    expect(formatAmount(25.6, { decimals: 0 })).toBe("26 KWD");
  });

  it("formats zero", () => {
    expect(formatAmount(0)).toBe("0.000 KWD");
  });

  it("takes the absolute value (sign is not shown)", () => {
    expect(formatAmount(-42.5)).toBe("42.500 KWD");
  });
});

describe("formatAmount with signed option", () => {
  it("prefixes a positive value with + and keeps the KWD suffix", () => {
    expect(formatAmount(400, { signed: true })).toBe("+400.000 KWD");
  });

  it("prefixes a negative value with the real minus glyph and keeps the KWD suffix", () => {
    expect(formatAmount(-42.5, { signed: true })).toBe("−42.500 KWD");
  });

  it("defaults to unsigned (absolute value, no prefix) when signed is omitted", () => {
    expect(formatAmount(-42.5)).toBe("42.500 KWD");
  });
});

describe("formatSigned", () => {
  it("prefixes positive values with +", () => {
    expect(formatSigned(400)).toBe("+400.000");
  });

  it("prefixes negative values with a real minus glyph, not a hyphen", () => {
    expect(formatSigned(-25)).toBe("−25.000");
  });
});
