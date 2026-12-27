import { describe, expect, it } from "vitest";
import {
  addDays,
  ageOn,
  dateRange,
  daysBetween,
  isLocalDate,
  isTimeZone,
  localDateOf,
  localTimeOf,
  wallTimeToInstant,
  weekStart,
} from "../../shared/dates.js";

describe("local dates", () => {
  it("gives each zone its own date for one moment", () => {
    const moment = new Date("2026-01-31T19:00:00Z");
    expect(localDateOf(moment, "Asia/Kolkata")).toBe("2026-02-01");
    expect(localTimeOf(moment, "Asia/Kolkata")).toBe("00:30");
    expect(localDateOf(moment, "Europe/London")).toBe("2026-01-31");
    expect(localDateOf(moment, "America/Los_Angeles")).toBe("2026-01-31");
    expect(localDateOf(moment, "Pacific/Kiritimati")).toBe("2026-02-01");
  });

  it("goes from wall clock time to a moment and back", () => {
    for (const zone of ["Asia/Kolkata", "America/New_York", "Australia/Lord_Howe", "UTC"]) {
      for (const [date, time] of [["2026-03-08", "12:15"], ["2026-11-01", "23:50"], ["2026-07-01", "00:00"]] as const) {
        const instant = wallTimeToInstant(date, time, zone);
        expect(localDateOf(instant, zone), zone).toBe(date);
        expect(localTimeOf(instant, zone), zone).toBe(time);
      }
    }
  });

  it("handles month ends, leap days and clock changes", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2);
    expect(dateRange("2026-12-30", "2027-01-02")).toHaveLength(4);
    expect(dateRange("2026-01-02", "2026-01-01")).toEqual([]);
  });

  it("starts weeks on Monday", () => {
    expect(weekStart("2026-12-27")).toBe("2026-12-21");
    expect(weekStart("2026-12-21")).toBe("2026-12-21");
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
  });

  it("counts age by birthday", () => {
    expect(ageOn("1994-05-20", "2026-05-19")).toBe(31);
    expect(ageOn("1994-05-20", "2026-05-20")).toBe(32);
  });

  it("rejects dates and zones that do not exist", () => {
    expect(isLocalDate("2026-02-29")).toBe(false);
    expect(isLocalDate("2026-2-1")).toBe(false);
    expect(isLocalDate("2028-02-29")).toBe(true);
    expect(isTimeZone("Asia/Kolkata")).toBe(true);
    expect(isTimeZone("Mars/Base")).toBe(false);
    expect(isTimeZone("")).toBe(false);
  });
});
