import { describe, expect, it } from "vitest";

import { formatDateTime, isPast } from "./format";

describe("formatDateTime", () => {
  it("formats an ISO timestamp", () => {
    expect(formatDateTime("2026-01-15T10:30:00+00:00")).not.toContain("2026-01-15T");
  });

  it("returns unparseable input unchanged", () => {
    expect(formatDateTime("not-a-date")).toBe("not-a-date");
  });
});

describe("isPast", () => {
  it("is true for a past date", () => {
    expect(isPast("2020-01-01T00:00:00+00:00")).toBe(true);
  });

  it("is false for a future date", () => {
    expect(isPast("2999-01-01T00:00:00+00:00")).toBe(false);
  });

  it("is false for invalid input", () => {
    expect(isPast("not-a-date")).toBe(false);
  });
});
