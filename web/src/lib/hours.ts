/**
 * Opening hours of a branch: seven entries, Sunday first. A closing time that
 * is not after the opening time belongs to the next day ("08:00" to "02:00"),
 * and equal times mean open around the clock. Pure functions: the caller gives
 * the moment and the branch's time zone.
 */

export type DayHours = { open: string; close: string } | null;
export type WeekHours = DayHours[];

export const DAY_NAMES = {
  ar: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
} as const;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Reads hours from the database or a form; anything malformed is null ("not set"). */
export function parseHours(raw: unknown): WeekHours | null {
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  const week: WeekHours = [];
  for (const day of raw) {
    if (day === null) {
      week.push(null);
      continue;
    }
    const { open, close } = (typeof day === "object" ? day : {}) as { open?: unknown; close?: unknown };
    if (typeof open !== "string" || typeof close !== "string" || !TIME.test(open) || !TIME.test(close)) return null;
    week.push({ open, close });
  }
  return week;
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The weekday (0 = Sunday) and minutes since midnight at `now` in `timeZone`. */
function localClock(now: Date, timeZone: string): { day: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")), minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

export type OpenState = { open: true; closesAt: string | null } | { open: false; opensDay: number | null; opensAt: string | null; today: boolean };

/** Whether the branch is open at `now`, and when that changes next. Hours not set: always open. */
export function openState(hours: WeekHours | null, now: Date, timeZone: string): OpenState {
  if (!hours) return { open: true, closesAt: null };
  const { day, minute } = localClock(now, timeZone);
  // Still inside yesterday's hours, past midnight.
  const yesterday = hours[(day + 6) % 7];
  if (yesterday && minutes(yesterday.close) < minutes(yesterday.open) && minute < minutes(yesterday.close)) {
    return { open: true, closesAt: yesterday.close };
  }
  const today = hours[day];
  if (today) {
    const [from, to] = [minutes(today.open), minutes(today.close)];
    if (from === to) return { open: true, closesAt: null };
    if (minute >= from && (to < from || minute < to)) return { open: true, closesAt: today.close };
    if (minute < from) return { open: false, opensDay: day, opensAt: today.open, today: true };
  }
  for (let ahead = 1; ahead <= 7; ahead++) {
    const next = hours[(day + ahead) % 7];
    if (next) return { open: false, opensDay: (day + ahead) % 7, opensAt: next.open, today: false };
  }
  return { open: false, opensDay: null, opensAt: null, today: false };
}
