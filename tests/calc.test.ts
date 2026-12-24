import { describe, expect, it } from "vitest";
import { calculate, type CalcInput } from "../shared/calc";
import { addMonths, nextDate } from "../shared/dates";
import { validGstin } from "../shared/india";
import { format, mulDiv, parse, rupeesInWords, toInput } from "../shared/money";
import { fillCounter, series } from "../shared/number";

const base: CalcInput = { lines: [], discountType: "none", discountValue: 0, taxMode: "split", taxLabel: "IGST", pricesIncludeTax: false, roundTotal: false, minorDigits: 2 };
const line = (quantity: number, rate: number, taxRate = 1800) => ({ description: "x", quantity: quantity * 1000, rate, taxRate });

describe("totals", () => {
  it("matches a hand-worked GST invoice", () => {
    const t = calculate({ ...base, lines: [line(1, 1500000), line(1, 500000)] });
    expect(t).toMatchObject({ subtotal: 2000000, tax: 360000, total: 2360000 });
    expect(t.taxes).toEqual([{ label: "CGST", rate: 900, taxable: 2000000, amount: 180000 }, { label: "SGST", rate: 900, taxable: 2000000, amount: 180000 }]);
  });
  it("uses one tax across states", () => expect(calculate({ ...base, taxMode: "single", lines: [line(1, 10000)] }).taxes).toEqual([{ label: "IGST", rate: 1800, taxable: 10000, amount: 1800 }]));
  it("shares a discount across tax rates", () => {
    const t = calculate({ ...base, taxMode: "single", discountType: "percent", discountValue: 1000, lines: [line(1, 10000, 500), line(1, 20000, 1800)] });
    expect(t.taxes.map((x) => x.taxable)).toEqual([9000, 18000]);
    expect(t.total).toBe(27000 + 450 + 3240);
  });
  it("adds up exactly for thousands of random invoices", () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let i = 0; i < 3000; i++) {
      const lines = Array.from({ length: 1 + rnd(6) }, () => ({ description: "x", quantity: 1 + rnd(9999), rate: rnd(999999), taxRate: [0, 500, 1200, 1800, 2800][rnd(5)] }));
      const d = { ...base, lines, discountType: (["none", "percent", "amount"] as const)[rnd(3)], discountValue: rnd(5000), pricesIncludeTax: !!rnd(2), taxMode: (["split", "single", "none"] as const)[rnd(3)], roundTotal: !!rnd(2) };
      const t = calculate(d);
      expect(t.taxable + t.tax + t.rounding).toBe(t.total);
      if (d.pricesIncludeTax || d.taxMode === "none") expect(t.total - t.rounding).toBe(t.subtotal - t.discount);
      else expect(t.taxable).toBe(t.subtotal - t.discount);
      if (d.taxMode === "split") for (let j = 0; j < t.taxes.length; j += 2) expect(t.taxes[j].amount).toBe(t.taxes[j + 1].amount);
      if (d.roundTotal) expect(t.total % 100).toBe(0);
    }
  });
  it("never discounts below zero", () => expect(calculate({ ...base, discountType: "amount", discountValue: 99999, lines: [line(1, 100)] }).total).toBe(0));
});

describe("money, dates and numbers", () => {
  it("parses without floating point errors", () => {
    expect(parse("1,23,456.78", "INR")).toBe(12345678);
    expect(parse("1.005", "USD")).toBe(101);
    expect(parse("1500", "JPY")).toBe(1500);
    expect(parse("1.234", "KWD")).toBe(1234);
    for (const bad of ["", "abc", "1.2.3", "."]) expect(parse(bad, "INR")).toBeNull();
    expect(toInput(1005, "INR")).toBe("10.05");
    expect(format(12345678, "INR")).toBe("₹1,23,456.78");
  });
  it("rounds half away from zero", () => { expect(mulDiv(5, 1, 2)).toBe(3); expect(mulDiv(-5, 1, 2)).toBe(-3); });
  it("writes rupees in words", () => {
    expect(rupeesInWords(2000000)).toBe("Rupees twenty thousand only");
    expect(rupeesInWords(1234567850)).toBe("Rupees one crore twenty-three lakh forty-five thousand six hundred seventy-eight and fifty paise only");
  });
  it("keeps the end of the month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(nextDate("2026-02-28", "monthly", 31)).toBe("2026-03-31");
    expect(nextDate("2028-02-29", "yearly", 29)).toBe("2029-02-28");
  });
  it("numbers by year and financial year", () => {
    expect(fillCounter(series("INV-{YYYY}-{000}", "2026-05-01", 4), 1)).toBe("INV-2026-001");
    expect(series("{FY}/{00}", "2026-03-31", 4)).toBe("25-26/{00}");
    expect(series("{FY}/{00}", "2026-04-01", 4)).toBe("26-27/{00}");
  });
  it("checks GSTIN check digits", () => {
    expect(validGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(validGstin("27AAPFU0939F1ZW")).toBe(false);
  });
});
