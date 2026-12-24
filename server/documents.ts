import { randomBytes } from "node:crypto";
import { calculate, type Line, type TaxMode, type Totals } from "../shared/calc.js";
import { nextDate, today, type Frequency, addDays } from "../shared/dates.js";
import { digits, format } from "../shared/money.js";
import { fillCounter, series } from "../shared/number.js";
import type { Db } from "./db.js";
import type { BusinessInput, DocumentInput, RecurringInput } from "./schemas.js";

export class UserError extends Error { constructor(message: string, readonly status: 400 | 404 | 409 | 502 = 400) { super(message); } }

export type Business = BusinessInput & { id: number; userId: number };
export interface Client { id: number; businessId: number; name: string; email: string; phone: string; address: string; country: string; state: string; taxId: string; currency: string; notes: string; archived: number }
export type Party = Pick<Client, "name" | "email" | "phone" | "address" | "country" | "state" | "taxId">;
export type Seller = Party & Pick<Business, "logo" | "accent" | "upiId" | "bankDetails" | "paymentLink" | "taxSystem">;
export type Status = "draft" | "sent" | "void" | "accepted" | "declined";
export interface Doc {
  id: number; businessId: number; kind: "invoice" | "quote"; number: string | null; clientId: number; client: Party; seller: Seller; status: Status; issueDate: string; dueDate: string; currency: string; lines: Line[];
  discountType: "none" | "percent" | "amount"; discountValue: number; taxMode: TaxMode; taxLabel: string; pricesIncludeTax: boolean; roundTotal: boolean; notes: string; reference: string; totals: Totals; total: number; shareToken: string;
  viewedAt: string | null; convertedTo: number | null; recurringId: number | null; paid: number; balance: number; state: string;
}

const party = (c: Party): Party => ({ name: c.name, email: c.email, phone: c.phone, address: c.address, country: c.country, state: c.state, taxId: c.taxId });
const sellerOf = (b: Business): Seller => ({ ...party(b), logo: b.logo, accent: b.accent, upiId: b.upiId, bankDetails: b.bankDetails, paymentLink: b.paymentLink, taxSystem: b.taxSystem });

/** What people see: a sent invoice is really paid, part paid, overdue or awaiting payment. */
export function stateOf(d: { kind: string; status: string; dueDate: string; total: number; paid: number }, now = today()): string {
  if (d.status === "draft" || d.status === "void") return d.status;
  if (d.kind === "quote") return d.status === "sent" && d.dueDate < now ? "expired" : d.status;
  if (d.paid >= d.total) return "paid";
  return d.dueDate < now ? "overdue" : d.paid > 0 ? "part paid" : "awaiting";
}

const SELECT = "select d.*, coalesce((select sum(amount) from payments p where p.documentId=d.id),0) as paid from documents d";

export class Documents {
  constructor(private db: Db) {}

  business(id: number, userId?: number): Business {
    const b = this.db.get<Business>("select * from businesses where id=?", id);
    if (!b || (userId !== undefined && b.userId !== userId)) throw new UserError("Business not found", 404);
    return { ...b, roundTotal: !!b.roundTotal };
  }

  private hydrate(r: Record<string, unknown>): Doc {
    const d = { ...r, client: JSON.parse(r.client as string), lines: JSON.parse(r.lines as string), totals: JSON.parse(r.totals as string), pricesIncludeTax: !!r.pricesIncludeTax, roundTotal: !!r.roundTotal } as unknown as Doc;
    // Issued documents keep the business details they were issued with.
    d.seller = r.seller ? JSON.parse(r.seller as string) : sellerOf(this.business(d.businessId));
    d.balance = d.kind === "invoice" && d.status !== "void" ? Math.max(0, d.total - d.paid) : 0;
    d.state = stateOf(d);
    return d;
  }
  get(id: number, businessId: number): Doc {
    const r = this.db.get<Record<string, unknown>>(`${SELECT} where d.id=? and d.businessId=?`, id, businessId);
    if (!r) throw new UserError("Document not found", 404);
    return this.hydrate(r);
  }
  byToken(token: string): Doc {
    const r = this.db.get<Record<string, unknown>>(`${SELECT} where d.shareToken=? and d.status<>'draft'`, token);
    if (!r) throw new UserError("This link is no longer available", 404);
    return this.hydrate(r);
  }
  list(businessId: number, kind: string) {
    return this.db.all<{ status: string; kind: string; dueDate: string; total: number; paid: number }>(
      `select d.id, d.kind, d.number, d.clientId, json_extract(d.client,'$.name') as clientName, d.status, d.issueDate, d.dueDate, d.currency, d.total, d.reference, coalesce((select sum(amount) from payments p where p.documentId=d.id),0) as paid
       from documents d where d.businessId=? and d.kind=? order by d.issueDate desc, d.id desc`, businessId, kind).map((d) => ({ ...d, state: stateOf(d), balance: d.status === "void" || d.kind === "quote" ? 0 : Math.max(0, d.total - d.paid) }));
  }

  private prepare(b: Business, input: Omit<DocumentInput, "kind" | "issueDate" | "dueDate">) {
    const c = this.db.get<Client>("select * from clients where id=? and businessId=?", input.clientId, b.id);
    if (!c) throw new UserError("Choose a client");
    // GST inside one state is split into CGST and SGST. Across states or borders it is IGST.
    const taxMode: TaxMode = b.taxSystem === "none" ? "none" : b.taxSystem === "gst" && c.country === "IN" && (!c.state || c.state === b.state) ? "split" : "single";
    const taxLabel = b.taxSystem === "gst" ? "IGST" : b.taxSystem === "vat" ? "VAT" : "Tax";
    const roundTotal = b.roundTotal && digits(input.currency) > 0;
    const totals = calculate({ ...input, taxMode, taxLabel, roundTotal, minorDigits: digits(input.currency) });
    if (!Number.isSafeInteger(totals.total)) throw new UserError("These amounts are too large");
    return { clientId: c.id, client: JSON.stringify(party(c)), currency: input.currency, lines: JSON.stringify(input.lines), discountType: input.discountType, discountValue: input.discountValue, taxMode, taxLabel, pricesIncludeTax: input.pricesIncludeTax, roundTotal, notes: input.notes, reference: input.reference, totals: JSON.stringify(totals), total: totals.total };
  }

  create(b: Business, input: DocumentInput, extra: Record<string, unknown> = {}): Doc {
    return this.db.tx(() => {
      const id = this.db.insert("documents", { businessId: b.id, kind: input.kind, issueDate: input.issueDate, dueDate: input.dueDate, shareToken: randomBytes(18).toString("base64url"), ...this.prepare(b, input), ...extra });
      this.log(id, "Created");
      return this.get(id, b.id);
    });
  }
  update(b: Business, id: number, input: DocumentInput): Doc {
    return this.db.tx(() => {
      const d = this.get(id, b.id);
      if (d.kind !== input.kind) throw new UserError("An invoice can't become a quotation");
      if (d.status === "void") throw new UserError("A void invoice can't be changed", 409);
      if (d.convertedTo) throw new UserError("This quotation is already an invoice. Edit the invoice instead", 409);
      const row = this.prepare(b, input);
      if (d.paid > 0 && row.currency !== d.currency) throw new UserError("The currency can't change after a payment", 409);
      if (row.total < d.paid) throw new UserError(`${format(d.paid, d.currency)} is already paid, so the total can't be lower than that`, 409);
      this.db.update("documents", id, { ...row, issueDate: input.issueDate, dueDate: input.dueDate, ...(d.status === "draft" ? {} : { seller: JSON.stringify(sellerOf(b)) }) });
      this.log(id, d.status === "draft" ? "Edited" : `Edited after issue. Total ${format(d.total, d.currency)} became ${format(row.total, row.currency)}`);
      return this.get(id, b.id);
    });
  }

  private takeNumber(b: Business, kind: "invoice" | "quote", date: string): string {
    const s = series(kind === "invoice" ? b.invoicePattern : b.quotePattern, date, b.fyStart);
    this.db.run("insert or ignore into counters values (?,?,1)", b.id, s);
    for (;;) {
      const { next } = this.db.get<{ next: number }>("select next from counters where businessId=? and series=?", b.id, s)!;
      this.db.run("update counters set next=next+1 where businessId=? and series=?", b.id, s);
      const number = fillCounter(s, next);
      if (!this.db.get("select 1 from documents where businessId=? and kind=? and number=?", b.id, kind, number)) return number;
    }
  }
  /** Drafts have no number, so deleting one never leaves a gap in the sequence. */
  issue(b: Business, id: number): Doc {
    return this.db.tx(() => {
      const d = this.get(id, b.id);
      if (d.status !== "draft") return d;
      const number = this.takeNumber(b, d.kind, d.issueDate);
      this.db.update("documents", id, { number, status: "sent", seller: JSON.stringify(sellerOf(b)) });
      this.log(id, `Issued as ${number}`);
      return this.get(id, b.id);
    });
  }
  setStatus(b: Business, id: number, status: "void" | "accepted" | "declined" | "sent"): Doc {
    return this.db.tx(() => {
      const d = this.get(id, b.id);
      if (d.status === "draft") throw new UserError("Issue it first");
      if (d.kind === "invoice" && status !== "void") throw new UserError("Not possible for an invoice");
      if (d.kind === "invoice" && d.paid > 0) throw new UserError("Remove the payments before you void this invoice", 409);
      if (d.convertedTo) throw new UserError("This quotation is already an invoice", 409);
      this.db.update("documents", id, { status });
      this.log(id, { void: "Voided", accepted: "Accepted", declined: "Declined", sent: "Reopened" }[status]);
      return this.get(id, b.id);
    });
  }
  remove(b: Business, id: number) {
    const d = this.get(id, b.id);
    if (d.status !== "draft") throw new UserError("Only drafts can be deleted. Void an issued invoice instead, so its number stays accounted for", 409);
    this.db.run("delete from documents where id=?", id);
  }
  toInput(d: Doc): DocumentInput {
    return { kind: d.kind, clientId: d.clientId, issueDate: d.issueDate, dueDate: d.dueDate, currency: d.currency, lines: d.lines as DocumentInput["lines"], discountType: d.discountType, discountValue: d.discountValue, pricesIncludeTax: d.pricesIncludeTax, notes: d.notes, reference: d.reference };
  }
  duplicate(b: Business, id: number): Doc {
    const d = this.get(id, b.id), now = today();
    return this.create(b, { ...this.toInput(d), issueDate: now, dueDate: addDays(now, b.termsDays) });
  }
  convert(b: Business, id: number): Doc {
    return this.db.tx(() => {
      const q = this.get(id, b.id);
      if (q.kind !== "quote") throw new UserError("Only a quotation can become an invoice");
      if (q.convertedTo) return this.get(q.convertedTo, b.id);
      const now = today();
      const inv = this.create(b, { ...this.toInput(q), kind: "invoice", issueDate: now, dueDate: addDays(now, b.termsDays), reference: q.reference || q.number || "" });
      this.db.update("documents", id, { convertedTo: inv.id, ...(q.status === "draft" ? {} : { status: "accepted" }) });
      this.log(id, "Turned into an invoice");
      return inv;
    });
  }

  pay(b: Business, id: number, p: { amount: number; date: string; method: string; reference: string }): Doc {
    return this.db.tx(() => {
      const d = this.get(id, b.id);
      if (d.kind !== "invoice" || d.status !== "sent") throw new UserError("Issue the invoice before you record a payment", 409);
      if (p.amount > d.balance) throw new UserError(`Only ${format(d.balance, d.currency)} is still due`);
      this.db.insert("payments", { documentId: id, ...p });
      this.log(id, `Payment of ${format(p.amount, d.currency)} recorded`);
      return this.get(id, b.id);
    });
  }
  unpay(b: Business, id: number, paymentId: number): Doc {
    return this.db.tx(() => {
      const d = this.get(id, b.id);
      const p = this.db.get<{ amount: number }>("select amount from payments where id=? and documentId=?", paymentId, id);
      if (!p) throw new UserError("Payment not found", 404);
      this.db.run("delete from payments where id=?", paymentId);
      this.log(id, `Payment of ${format(p.amount, d.currency)} removed`);
      return this.get(id, b.id);
    });
  }
  payments(id: number) { return this.db.all("select * from payments where documentId=? order by date, id", id); }
  activity(id: number) { return this.db.all("select at, text from activity where documentId=? order by id desc", id); }
  log(id: number, text: string) { this.db.insert("activity", { documentId: id, text }); }

  /** Creates every invoice that is due, including ones missed while the server was off. */
  runRecurring(now = today()): Doc[] {
    const made: Doc[] = [];
    const due = this.db.all<{ id: number; businessId: number; template: string; frequency: Frequency; day: number; nextDate: string; endDate: string | null; autoEmail: number }>("select * from recurring where active=1 and nextDate<=?", now);
    for (const r of due) {
      let next = r.nextDate;
      for (let n = 0; next <= now && n < 60 && (!r.endDate || next <= r.endDate); n++) {
        try {
          this.db.tx(() => {
            const b = this.business(r.businessId);
            // The unique (recurringId, recurringDate) pair makes a second run harmless.
            if (!this.db.get("select 1 from documents where recurringId=? and recurringDate=?", r.id, next)) {
              const t = JSON.parse(r.template) as Omit<RecurringInput, "name">;
              const d = this.create(b, { ...t, kind: "invoice", issueDate: next, dueDate: addDays(next, b.termsDays) }, { recurringId: r.id, recurringDate: next });
              made.push(this.issue(b, d.id));
            }
            next = nextDate(next, r.frequency, r.day);
            this.db.update("recurring", r.id, { nextDate: next, active: !r.endDate || next <= r.endDate });
          });
        } catch (e) { console.error(`Recurring invoice ${r.id} failed:`, e); break; }
      }
      if (r.endDate && next > r.endDate) this.db.update("recurring", r.id, { active: false });
    }
    return made;
  }
}
