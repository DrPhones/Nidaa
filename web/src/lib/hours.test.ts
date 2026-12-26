import { describe, expect, it } from "vitest";
import { openState, parseHours, type WeekHours } from "./hours";

const RIYADH = "Asia/Riyadh";
/** Riyadh is UTC+3 all year. 2026-12-27 is a Sunday. */
const at = (day: number, time: string) => new Date(`2026-12-${27 + day}T${time}:00+03:00`);
const every = (open: string, close: string): WeekHours => Array.from({ length: 7 }, () => ({ open, close }));

describe("opening hours", () => {
  it("is always open when hours are not set", () => {
    expect(openState(null, at(0, "03:00"), RIYADH)).toEqual({ open: true, closesAt: null });
  });

  it("opens at the opening minute and is closed at the closing minute", () => {
    const week = every("08:00", "16:00");
    expect(openState(week, at(0, "07:59"), RIYADH)).toEqual({ open: false, opensDay: 0, opensAt: "08:00", today: true });
    expect(openState(week, at(0, "08:00"), RIYADH)).toEqual({ open: true, closesAt: "16:00" });
    expect(openState(week, at(0, "16:00"), RIYADH)).toEqual({ open: false, opensDay: 1, opensAt: "08:00", today: false });
  });

  it("carries a night past midnight into the next day, even a closed one", () => {
    const week = every("12:00", "02:00");
    week[1] = null; // closed on Monday
    expect(openState(week, at(0, "23:30"), RIYADH)).toEqual({ open: true, closesAt: "02:00" });
    expect(openState(week, at(1, "01:59"), RIYADH)).toEqual({ open: true, closesAt: "02:00" });
    expect(openState(week, at(1, "02:00"), RIYADH)).toEqual({ open: false, opensDay: 2, opensAt: "12:00", today: false });
  });

  it("treats equal times as open around the clock, and a week of closed days as never", () => {
    expect(openState(every("00:00", "00:00"), at(3, "04:44"), RIYADH)).toEqual({ open: true, closesAt: null });
    expect(openState(Array.from({ length: 7 }, () => null), at(3, "04:44"), RIYADH)).toEqual({ open: false, opensDay: null, opensAt: null, today: false });
  });

  it("uses the branch's own time zone", () => {
    // 20:30 UTC on Sunday is 23:30 in Riyadh but 15:30 in New York.
    const now = new Date("2026-12-27T20:30:00Z");
    expect(openState(every("08:00", "16:00"), now, RIYADH).open).toBe(false);
    expect(openState(every("08:00", "16:00"), now, "America/New_York").open).toBe(true);
  });

  it("refuses malformed hours", () => {
    expect(parseHours(null)).toBeNull();
    expect(parseHours([null, null])).toBeNull();
    expect(parseHours([...every("08:00", "16:00").slice(1), { open: "8:00", close: "16:00" }])).toBeNull();
    expect(parseHours(every("08:00", "16:00"))).toEqual(every("08:00", "16:00"));
  });
});
