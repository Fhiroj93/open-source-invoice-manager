/**
 * Builds document numbers from a pattern: {YYYY} {YY} {MM} {FY} and zeros for the counter.
 * "INV-{YYYY}-{000}" gives INV-2026-001. {FY} is the financial year, such as 26-27.
 * The counter restarts whenever the filled-in date part changes.
 */
export function series(pattern: string, date: string, fyStart: number): string {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  const fy = m >= fyStart ? y : y - 1;
  const fyText = fyStart === 1 ? String(y) : `${String(fy).slice(2)}-${String(fy + 1).slice(2)}`;
  return pattern.replace(/\{YYYY\}/g, String(y)).replace(/\{YY\}/g, String(y).slice(2)).replace(/\{MM\}/g, date.slice(5, 7)).replace(/\{FY\}/g, fyText);
}
export const fillCounter = (s: string, n: number) => (/\{0+\}/.test(s) ? s.replace(/\{(0+)\}/, (_, z: string) => String(n).padStart(z.length, "0")) : s + n);
