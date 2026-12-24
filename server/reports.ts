import { addDays, addMonths, today } from "../shared/dates.js";
import type { TaxLine } from "../shared/calc.js";
import type { Db } from "./db.js";

const ISSUED = "businessId=? and kind='invoice' and status='sent' and currency=?";
export function report(db: Db, businessId: number, currency: string, from: string, to: string) {
  const now = today();
  const docs = db.all<{ id: number; client: string; clientId: number; issueDate: string; dueDate: string; total: number; totals: string; paid: number }>(
    `select id, json_extract(client,'$.name') as client, clientId, issueDate, dueDate, total, totals, coalesce((select sum(amount) from payments where documentId=documents.id),0) as paid from documents where ${ISSUED}`, businessId, currency);
  const inRange = docs.filter((d) => d.issueDate >= from && d.issueDate <= to);
  const paid = db.all<{ date: string; amount: number }>(`select p.date, p.amount from payments p join documents d on d.id=p.documentId where d.businessId=? and d.currency=? and d.status='sent' and p.date between ? and ?`, businessId, currency, from, to);
  const spent = db.all<{ date: string; amount: number; tax: number; category: string }>("select date, amount, tax, category from expenses where businessId=? and currency=? and date between ? and ?", businessId, currency, from, to);

  const months: { month: string; invoiced: number; received: number; spent: number }[] = [];
  for (let m = from.slice(0, 7) + "-01"; m <= to && months.length < 120; m = addMonths(m, 1)) {
    const k = m.slice(0, 7), sum = (a: { amount: number; date: string }[]) => a.filter((x) => x.date.startsWith(k)).reduce((n, x) => n + x.amount, 0);
    months.push({ month: k, invoiced: inRange.filter((d) => d.issueDate.startsWith(k)).reduce((n, d) => n + d.total, 0), received: sum(paid), spent: sum(spent) });
  }
  const group = <T,>(list: T[], key: (t: T) => string, val: (t: T) => number) => { const m = new Map<string, number>(); for (const x of list) m.set(key(x), (m.get(key(x)) ?? 0) + val(x)); return [...m].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount); };
  const taxes = new Map<string, TaxLine>();
  for (const d of inRange) for (const t of (JSON.parse(d.totals) as { taxes: TaxLine[] }).taxes) { const k = `${t.label}|${t.rate}`, c = taxes.get(k) ?? { ...t, taxable: 0, amount: 0 }; c.taxable += t.taxable; c.amount += t.amount; taxes.set(k, c); }
  const open = docs.map((d) => ({ ...d, balance: d.total - d.paid })).filter((d) => d.balance > 0);
  const age = (a: number, b: number) => open.filter((d) => d.dueDate < addDays(now, -a + 1) && d.dueDate >= addDays(now, -b)).reduce((n, d) => n + d.balance, 0);
  return {
    currency, from, to, months,
    invoiced: inRange.reduce((n, d) => n + d.total, 0), received: paid.reduce((n, p) => n + p.amount, 0), spent: spent.reduce((n, e) => n + e.amount, 0), expenseTax: spent.reduce((n, e) => n + e.tax, 0),
    outstanding: open.reduce((n, d) => n + d.balance, 0), overdue: open.filter((d) => d.dueDate < now).reduce((n, d) => n + d.balance, 0),
    aging: [{ name: "Not due yet", amount: open.filter((d) => d.dueDate >= now).reduce((n, d) => n + d.balance, 0) }, { name: "1 to 30 days late", amount: age(1, 30) }, { name: "31 to 60 days late", amount: age(31, 60) }, { name: "Over 60 days late", amount: age(61, 36500) }],
    clients: group(inRange, (d) => d.client, (d) => d.total).slice(0, 10), categories: group(spent, (e) => e.category, (e) => e.amount), taxes: [...taxes.values()].sort((a, b) => a.rate - b.rate || a.label.localeCompare(b.label)),
  };
}

/** A leading = + - @ can run as a formula in Excel, so those cells get an apostrophe. */
export function csv(rows: (string | number | null)[][]): string {
  return "\ufeff" + rows.map((r) => r.map((v) => { let s = v === null ? "" : String(v); if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n");
}
