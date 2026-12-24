/** Money is always a whole number of the smallest unit (paise, cents). No floating point sums. */
const digitsCache = new Map<string, number>();
export function digits(currency: string): number {
  let d = digitsCache.get(currency);
  if (d === undefined) {
    try { d = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2; } catch { d = 2; }
    digitsCache.set(currency, d);
  }
  return d;
}
export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "SGD", "JPY", "CHF", "NZD", "ZAR", "BRL", "MXN", "NPR", "BDT", "LKR", "PKR", "IDR", "MYR", "PHP", "THB", "SAR", "KWD", "KES", "NGN", "SEK", "NOK", "DKK", "PLN"];

export function format(minor: number, currency: string): string {
  const d = digits(currency);
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, minimumFractionDigits: d, maximumFractionDigits: d }).format(minor / 10 ** d);
}

/** Reads "1,23,456.78" exactly. Returns null when it isn't a number. */
export function parse(text: string, currency: string): number | null {
  const d = digits(currency);
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(text.replace(/[,\s]/g, ""));
  if (!m || (!m[2] && !m[3])) return null;
  const frac = (m[3] ?? "").padEnd(d + 1, "0");
  const n = Number((m[2] || "0") + frac.slice(0, d)) + (Number(frac[d]) >= 5 ? 1 : 0);
  return Number.isSafeInteger(n) ? (m[1] ? -n : n) : null;
}
export const toInput = (minor: number, currency: string) => (minor / 10 ** digits(currency)).toFixed(digits(currency));

/** a * b / c, rounded half away from zero, exact for any size. */
export function mulDiv(a: number, b: number, c: number): number {
  const n = BigInt(a) * BigInt(b), d = BigInt(c);
  const abs = n < 0n ? -n : n;
  const q = (abs * 2n + d) / (d * 2n);
  return Number(n < 0n ? -q : q);
}

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? "-" + ONES[n % 10] : "");
  for (const [size, name] of [[1e7, "crore"], [1e5, "lakh"], [1e3, "thousand"], [100, "hundred"]] as const)
    if (n >= size) return `${words(Math.floor(n / size))} ${name}${n % size ? " " + words(n % size) : ""}`;
  return "";
}
/** Indian invoices usually state the total in words. */
export function rupeesInWords(minor: number): string {
  const r = Math.floor(minor / 100), p = minor % 100;
  const s = `rupees ${r ? words(r) : "zero"}${p ? ` and ${words(p)} paise` : ""} only`;
  return s[0].toUpperCase() + s.slice(1);
}
