import { describe, expect, it } from "vitest";
import { changeOf, dayIso, dayNumber, jalaliOf, monthStart, resolveCustomRange, resolveRange, tehranDay, weekStart, weekdayIndex, yearStart } from "../../../shared/utils/business-calendar";

// The Business calendar (admin-analytics spec "Business calendar and ranges"). Tehran is UTC+3:30 all year since 2023.
// 2026-11-01 is Sunday 10 Aban 1405; its Tehran day starts at 2026-10-31T20:30:00Z.
const at = (iso: string) => new Date(iso);
const NOW = at("2026-11-01T10:35:00Z"); // 14:05 Tehran, Sunday 10 Aban
const iso = (d: Date) => d.toISOString();

describe("Tehran days and the Jalali calendar", () => {
  it("puts an instant on the Tehran day, not the UTC day", () => {
    expect(dayIso(tehranDay(at("2026-10-31T20:29:59Z")))).toBe("2026-10-31");
    expect(dayIso(tehranDay(at("2026-10-31T20:30:00Z")))).toBe("2026-11-01");
  });

  it("maps days to Jalali months and Nowruz years", () => {
    expect(jalaliOf(dayNumber("2026-11-01"))).toEqual({ year: 1405, month: 8, day: 10 });
    expect(dayIso(monthStart(dayNumber("2026-11-01")))).toBe("2026-10-23");
    expect(dayIso(yearStart(dayNumber("2026-11-01")))).toBe("2026-03-21");
    expect(dayIso(yearStart(dayNumber("2026-03-21")))).toBe("2026-03-21");
    expect(dayIso(yearStart(dayNumber("2026-03-20")))).toBe("2025-03-21");
    // 1403 is a leap year: Esfand has 30 days, so Nowruz 1404 is the day after 30 Esfand.
    expect(jalaliOf(dayNumber("2025-03-20"))).toEqual({ year: 1403, month: 12, day: 30 });
    expect(dayIso(yearStart(dayNumber("2025-03-20")))).toBe("2024-03-20");
  });

  it("starts the week on Saturday and ends it on Friday", () => {
    expect(weekdayIndex(dayNumber("2026-10-31"))).toBe(0); // Saturday
    expect(weekdayIndex(dayNumber("2026-11-06"))).toBe(6); // Friday
    expect(dayIso(weekStart(dayNumber("2026-11-01")))).toBe("2026-10-31");
    expect(dayIso(weekStart(dayNumber("2026-10-31")))).toBe("2026-10-31");
    expect(dayIso(weekStart(dayNumber("2026-11-06")))).toBe("2026-10-31");
  });
});

describe("rolling presets include today and compare back to the same clock time", () => {
  it("Today is compared with yesterday until the same time", () => {
    const r = resolveRange("today", NOW);
    expect([iso(r.window.from), iso(r.window.to)]).toEqual(["2026-10-31T20:30:00.000Z", "2026-11-01T10:35:00.000Z"]);
    expect([iso(r.previous.from), iso(r.previous.to)]).toEqual(["2026-10-30T20:30:00.000Z", "2026-10-31T10:35:00.000Z"]);
    expect(r.includesToday).toBe(true);
  });

  it("Yesterday is the whole day, compared with the whole day before", () => {
    const r = resolveRange("yesterday", NOW);
    expect([iso(r.window.from), iso(r.window.to)]).toEqual(["2026-10-30T20:30:00.000Z", "2026-10-31T20:30:00.000Z"]);
    expect([iso(r.previous.from), iso(r.previous.to)]).toEqual(["2026-10-29T20:30:00.000Z", "2026-10-30T20:30:00.000Z"]);
    expect(r.includesToday).toBe(false);
  });

  it("Last 7 days is today plus the 6 days before, against the 7 days before that", () => {
    const r = resolveRange("last-7-days", NOW);
    expect([r.firstDay, r.lastDay]).toEqual(["2026-10-26", "2026-11-01"]);
    expect(iso(r.window.from)).toBe("2026-10-25T20:30:00.000Z");
    expect(iso(r.previous.from)).toBe("2026-10-18T20:30:00.000Z");
    expect(iso(r.previous.to)).toBe("2026-10-25T10:35:00.000Z");
  });

  it("Last 30 and 90 days span 30 and 90 Tehran days", () => {
    expect(dayNumber(resolveRange("last-30-days", NOW).lastDay) - dayNumber(resolveRange("last-30-days", NOW).firstDay) + 1).toBe(30);
    expect(dayNumber(resolveRange("last-90-days", NOW).lastDay) - dayNumber(resolveRange("last-90-days", NOW).firstDay) + 1).toBe(90);
  });

  it("changes day at Tehran midnight, not UTC midnight", () => {
    const justAfter = resolveRange("today", at("2026-10-31T20:31:00Z"));
    expect(justAfter.firstDay).toBe("2026-11-01");
    expect(iso(justAfter.previous.to)).toBe("2026-10-30T20:31:00.000Z");
  });
});

describe("calendar presets compare the same elapsed part", () => {
  it("This week runs from Saturday and compares with the same part of the last Saturday-to-Friday week", () => {
    const r = resolveRange("this-week", NOW);
    expect(r.firstDay).toBe("2026-10-31");
    expect([iso(r.previous.from), iso(r.previous.to)]).toEqual(["2026-10-23T20:30:00.000Z", "2026-10-25T10:35:00.000Z"]);
  });

  it("This month starts on the 1st of the Jalali month", () => {
    const r = resolveRange("this-month", NOW);
    expect(r.firstDay).toBe("2026-10-23");
    expect(iso(r.previous.from)).toBe("2026-09-22T20:30:00.000Z"); // 1 Mehr 1405 begins 23 Sep
  });

  it("stops the comparison at the last day of a shorter previous month", () => {
    // 31 Farvardin 1406 (20 Apr 2027) against Esfand 1405, which has 29 days: the comparison ends with Esfand.
    const r = resolveRange("this-month", at("2027-04-20T08:00:00Z"));
    expect(r.firstDay).toBe("2027-03-21");
    expect([iso(r.previous.from), iso(r.previous.to)]).toEqual(["2027-02-19T20:30:00.000Z", "2027-03-20T20:30:00.000Z"]);
    // Earlier in the month the same elapsed time is compared.
    const early = resolveRange("this-month", at("2027-03-22T08:00:00Z"));
    expect(iso(early.previous.to)).toBe("2027-02-21T08:00:00.000Z");
  });

  it("Last month is the whole Jalali month, compared with the whole month before", () => {
    const r = resolveRange("last-month", NOW);
    expect([r.firstDay, r.lastDay]).toEqual(["2026-09-23", "2026-10-22"]);
    expect([iso(r.previous.from), iso(r.previous.to)]).toEqual(["2026-08-22T20:30:00.000Z", "2026-09-22T20:30:00.000Z"]);
    expect(r.includesToday).toBe(false);
  });

  it("This year starts at Nowruz and compares with the same part of the year before", () => {
    const r = resolveRange("this-year", NOW);
    expect(r.firstDay).toBe("2026-03-21");
    expect(iso(r.previous.from)).toBe("2025-03-20T20:30:00.000Z");
    expect(iso(r.previous.to)).toBe("2025-11-01T10:35:00.000Z");
  });
});

describe("custom ranges", () => {
  it("compares with the same number of days immediately before", () => {
    const r = resolveCustomRange("2026-10-10", "2026-10-19", NOW)!;
    expect([r.firstDay, r.lastDay]).toEqual(["2026-10-10", "2026-10-19"]);
    expect(iso(r.previous.from)).toBe("2026-09-29T20:30:00.000Z");
    expect(iso(r.previous.to)).toBe("2026-10-09T20:30:00.000Z");
  });

  it("refuses more than two years, a future day, a reversed range and a non-date", () => {
    expect(resolveCustomRange("2024-01-01", "2026-10-01", NOW)).toBeNull();
    expect(resolveCustomRange("2026-10-01", "2026-11-02", NOW)).toBeNull();
    expect(resolveCustomRange("2026-10-05", "2026-10-01", NOW)).toBeNull();
    expect(resolveCustomRange("2026-02-30", "2026-03-01", NOW)).toBeNull();
    expect(resolveCustomRange("2026-10-01", "2026-11-01", NOW)).not.toBeNull();
  });
});

describe("how a change is shown", () => {
  it("is a percentage with at most one decimal", () => {
    expect(changeOf(150, 100)).toEqual({ kind: "percent", percent: 50 });
    expect(changeOf(50, 100)).toEqual({ kind: "percent", percent: -50 });
    expect(changeOf(1, 3)).toEqual({ kind: "percent", percent: -66.7 });
    expect(changeOf(100, 100)).toEqual({ kind: "percent", percent: 0 });
  });
  it("is New when the previous value is 0 and the current is not, and none when both are 0", () => {
    expect(changeOf(5, 0)).toEqual({ kind: "new" });
    expect(changeOf(0, 0)).toEqual({ kind: "none" });
  });
  it("measures a negative previous value against its size", () => {
    expect(changeOf(100, -200)).toEqual({ kind: "percent", percent: 150 });
  });
});
