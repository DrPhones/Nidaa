import { MAX_REPORT_DAYS, type ReportRange } from "@/server/reports";

export const PRESETS = [
  { days: 1, name: "اليوم" },
  { days: 7, name: "7 أيام" },
  { days: 30, name: "30 يوماً" },
  { days: 90, name: "90 يوماً" },
] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const time = (value: string) => (DAY.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN);

/** The period named in the address: two dates, or a number of days. Anything unreadable is the last 30 days. */
export function readRange(search: { days?: string | string[]; from?: string | string[]; to?: string | string[] }): ReportRange {
  const { from, to, days } = search;
  if (typeof from === "string" && typeof to === "string") {
    const span = (time(to) - time(from)) / 86_400_000 + 1;
    if (span >= 1 && span <= MAX_REPORT_DAYS) return { from, to };
  }
  const preset = PRESETS.find((p) => String(p.days) === days);
  return { days: preset?.days ?? 30 };
}
