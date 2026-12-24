import { mulDiv } from "./money.js";

export interface Line { description: string; details?: string; code?: string; unit?: string; /** Thousandths: 1.5 is 1500 */ quantity: number; /** Minor units */ rate: number; /** Hundredths of a percent: 18% is 1800 */ taxRate: number }
/** split: CGST + SGST. single: one tax such as IGST or VAT. none: no tax. */
export type TaxMode = "split" | "single" | "none";
export interface CalcInput { lines: Line[]; discountType: "none" | "percent" | "amount"; /** Hundredths of a percent, or minor units */ discountValue: number; taxMode: TaxMode; taxLabel: string; pricesIncludeTax: boolean; roundTotal: boolean; minorDigits: number }
export interface TaxLine { label: string; rate: number; taxable: number; amount: number }
export interface Totals { lineTotals: number[]; subtotal: number; discount: number; taxable: number; taxes: TaxLine[]; tax: number; rounding: number; total: number }

export function calculate(d: CalcInput): Totals {
  const lineTotals = d.lines.map((l) => mulDiv(l.quantity, l.rate, 1000));
  const subtotal = lineTotals.reduce((a, b) => a + b, 0);
  const wanted = d.discountType === "percent" ? mulDiv(subtotal, Math.min(d.discountValue, 10000), 10000) : d.discountType === "amount" ? d.discountValue : 0;
  const discount = Math.max(0, Math.min(wanted, Math.max(0, subtotal)));

  // Spread the discount over the lines in proportion, so each tax rate gets its fair share. The last line absorbs rounding.
  let given = 0, seen = 0;
  const net = lineTotals.map((t) => {
    seen += t;
    const upTo = subtotal ? mulDiv(discount, seen, subtotal) : 0;
    const share = upTo - given;
    given = upTo;
    return t - share;
  });

  const byRate = new Map<number, number>();
  d.lines.forEach((l, i) => { const r = d.taxMode === "none" ? 0 : l.taxRate; byRate.set(r, (byRate.get(r) ?? 0) + net[i]); });
  const taxes: TaxLine[] = [];
  let taxable = 0, tax = 0;
  for (const [rate, amount] of [...byRate].sort((a, b) => a[0] - b[0])) {
    const base = d.pricesIncludeTax && rate ? mulDiv(amount, 10000, 10000 + rate) : amount;
    taxable += base;
    if (!rate) continue;
    if (d.taxMode === "split") {
      // Both halves are always equal by law, so round one half and use it twice.
      const half = d.pricesIncludeTax ? Math.floor((amount - base) / 2) : mulDiv(base, rate, 20000);
      if (d.pricesIncludeTax) taxable += amount - base - half * 2;
      const taxBase = d.pricesIncludeTax ? amount - half * 2 : base;
      taxes.push({ label: "CGST", rate: rate / 2, taxable: taxBase, amount: half }, { label: "SGST", rate: rate / 2, taxable: taxBase, amount: half });
      tax += half * 2;
    } else {
      const t = d.pricesIncludeTax ? amount - base : mulDiv(base, rate, 10000);
      taxes.push({ label: d.taxLabel, rate, taxable: base, amount: t });
      tax += t;
    }
  }
  const exact = taxable + tax;
  const unit = 10 ** d.minorDigits;
  const total = d.roundTotal ? mulDiv(exact, 1, unit) * unit : exact;
  return { lineTotals, subtotal, discount, taxable, taxes, tax, rounding: total - exact, total };
}
