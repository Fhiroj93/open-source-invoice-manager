/** Calendar dates are plain YYYY-MM-DD strings, so time zones can't shift them. */
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => iso(new Date());
const utc = (s: string) => new Date(s + "T00:00:00Z");
export const addDays = (s: string, n: number) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const daysBetween = (a: string, b: string) => Math.round((+utc(b) - +utc(a)) / 864e5);
/** Adds months and keeps the wanted day where the month has it: 31 Jan, 28 Feb, 31 Mar. */
export function addMonths(s: string, n: number, day = Number(s.slice(8))): string {
  const m = Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1 + n;
  const y = Math.floor(m / 12), mo = m % 12;
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  return `${y}-${String(mo + 1).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
export const show = (s: string) => utc(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export type Frequency = "weekly" | "monthly" | "quarterly" | "yearly";
export const nextDate = (s: string, f: Frequency, day: number) => (f === "weekly" ? addDays(s, 7) : addMonths(s, { monthly: 1, quarterly: 3, yearly: 12 }[f], day));
