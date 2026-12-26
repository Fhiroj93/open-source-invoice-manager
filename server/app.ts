import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import type { ZodType } from "zod";
import { today } from "../shared/dates.js";
import { series } from "../shared/number.js";
import { toInput } from "../shared/money.js";
import { checkPassword, hashPassword, Sessions, Throttle, type User } from "./auth.js";
import type { Db } from "./db.js";
import { Documents, UserError, type Business, type Doc } from "./documents.js";
import { mailReady, sendDocument } from "./mail.js";
import { renderPdf, upiLink } from "./pdf.js";
import { csv, report } from "./reports.js";
import * as S from "./schemas.js";

type Env = { Variables: { user: User; business: Business } };
type Row = Record<string, unknown> & { id: number };

export interface Options { allowSignup?: boolean; trustProxy?: boolean; publicUrl?: string; /** Everything belongs to this user, without signing in. For the version that runs inside one browser. */ localUser?: number; clientIp?: (c: Context) => string | undefined }

export function createApp(db: Db, opts: Options = {}) {
  const app = new Hono<Env>();
  const docs = new Documents(db), sessions = new Sessions(db), throttle = new Throttle();
  const who = (c: Context) => (opts.localUser ? db.get<User>("select id, email, name from users where id=?", opts.localUser) : sessions.user(getCookie(c, "session")));
  const ip = (c: Context) => (opts.trustProxy ? c.req.header("x-forwarded-for")?.split(",").pop()?.trim() : opts.clientIp?.(c)) ?? "unknown";
  const id = (c: Context, k = "id") => { const n = Number(c.req.param(k)); if (!Number.isSafeInteger(n) || n < 1) throw new UserError("Not found", 404); return n; };
  const body = async <T,>(c: Context, schema: ZodType<T>): Promise<T> => {
    const r = schema.safeParse(await c.req.json().catch(() => null));
    if (r.success) return r.data;
    const i = r.error.issues[0];
    throw Object.assign(new UserError(i.path.length ? i.message : "Some details are missing"), { field: i.path.join(".") });
  };

  app.onError((e, c) => {
    if (e instanceof UserError) return c.json({ error: e.message, field: (e as { field?: string }).field }, e.status);
    if (/FOREIGN KEY constraint/.test(e.message)) return c.json({ error: "This is used by other records, so it can't be deleted" }, 409);
    console.error(e);
    return c.json({ error: "Something went wrong on the server. Check its log for details" }, 500);
  });
  app.use(secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'self'"], imgSrc: ["'self'", "data:"], styleSrc: ["'self'", "'unsafe-inline'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"] }, referrerPolicy: "no-referrer", strictTransportSecurity: false }));
  app.use("/api/*", bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: "That's too much data" }, 413) }));
  app.use("/api/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    // A page on another site can't send our JSON content type without permission, and its Origin won't match.
    if (!["GET", "HEAD"].includes(c.req.method)) {
      const origin = c.req.header("origin"), host = (opts.trustProxy && c.req.header("x-forwarded-host")) || c.req.header("host");
      if (origin && new URL(origin).host !== host) return c.json({ error: "Request blocked: it came from another site" }, 403);
      if (c.req.method !== "DELETE" && !c.req.header("content-type")?.startsWith("application/json")) return c.json({ error: "Send JSON" }, 415);
    }
    await next();
  });
  app.get("/api/health", (c) => { db.get("select 1"); return c.json({ ok: true }); });

  // Accounts
  const canSignup = () => opts.allowSignup || !db.get("select 1 from users limit 1");
  const signIn = (c: Context, userId: number) => setCookie(c, "session", sessions.create(userId), { httpOnly: true, sameSite: "Lax", path: "/", maxAge: sessions.maxAge, secure: opts.publicUrl?.startsWith("https:") || (opts.trustProxy && c.req.header("x-forwarded-proto") === "https") || false });
  const setup = (c: Context, user?: User) => c.json({ user: user ?? null, online: !!opts.localUser, canSignup: canSignup(), mail: mailReady(), businesses: user ? db.all("select * from businesses where userId=? order by name", user.id) : [] });
  app.get("/api/session", (c) => setup(c, who(c)));
  app.post("/api/signup", async (c) => {
    if (!canSignup()) throw new UserError("New accounts are switched off on this server");
    const d = await body(c, S.signup);
    const password = await hashPassword(d.password);
    const userId = db.tx(() => {
      if (!canSignup()) throw new UserError("New accounts are switched off on this server");
      if (db.get("select 1 from users where email=?", d.email)) throw new UserError("That email already has an account", 409);
      return db.insert("users", { email: d.email, name: d.name, password });
    });
    signIn(c, userId);
    return setup(c, { id: userId, email: d.email, name: d.name });
  });
  app.post("/api/login", async (c) => {
    const d = await body(c, S.credentials), keys = ["e:" + d.email.toLowerCase(), "i:" + ip(c)];
    if (keys.some((k) => throttle.blocked(k))) return c.json({ error: "Too many attempts. Wait ten minutes and try again" }, 429);
    const u = db.get<User & { password: string }>("select * from users where email=?", d.email);
    if (!(await checkPassword(d.password, u?.password))) { keys.forEach((k) => throttle.fail(k)); return c.json({ error: "The email or password is wrong" }, 401); }
    throttle.clear(keys[0]);
    signIn(c, u!.id);
    return setup(c, { id: u!.id, email: u!.email, name: u!.name });
  });
  app.post("/api/logout", (c) => { const t = getCookie(c, "session"); if (t) sessions.end(t); deleteCookie(c, "session", { path: "/" }); return c.json({ ok: true }); });

  // Shared invoice links. No account needed, only the long random token.
  const shared = (c: Context) => docs.byToken(c.req.param("token") ?? "");
  const publicDoc = (d: Doc) => ({ kind: d.kind, number: d.number, state: d.state, seller: d.seller, client: d.client, issueDate: d.issueDate, dueDate: d.dueDate, currency: d.currency, lines: d.lines, totals: d.totals, discountType: d.discountType, discountValue: d.discountValue, taxMode: d.taxMode, notes: d.notes, reference: d.reference, paid: d.paid, balance: d.balance, upi: upiLink(d) });
  const pdf = async (c: Context, d: Doc) => { const buf = await renderPdf(d); return c.body(new Uint8Array(buf), 200, { "Content-Type": "application/pdf", "Content-Disposition": `${c.req.query("download") ? "attachment" : "inline"}; filename="${(d.number ?? "draft").replace(/[^\w-]+/g, "-")}.pdf"` }); };
  app.get("/api/public/:token", (c) => {
    const d = shared(c);
    // The owner opening their own link doesn't count as the client seeing it.
    const viewer = who(c);
    if (!d.viewedAt && docs.business(d.businessId).userId !== viewer?.id) { db.run("update documents set viewedAt=current_timestamp where id=?", d.id); docs.log(d.id, "Opened by the client"); }
    return c.json(publicDoc(d));
  });
  app.get("/api/public/:token/pdf", (c) => pdf(c, shared(c)));
  app.post("/api/public/:token/answer", async (c) => {
    const d = shared(c), a = ((await c.req.json().catch(() => ({}))) as { answer?: string }).answer;
    if (d.kind !== "quote" || d.state !== "sent" || (a !== "accepted" && a !== "declined")) throw new UserError("This quotation can't be answered any more", 409);
    docs.setStatus(docs.business(d.businessId), d.id, a);
    return c.json(publicDoc(shared(c)));
  });

  app.use("/api/*", async (c, next) => { const u = who(c); if (!u) return c.json({ error: "Sign in to continue" }, 401); c.set("user", u); await next(); });
  app.post("/api/password", async (c) => {
    const d = await body(c, S.signup.pick({ password: true }).extend({ current: S.credentials.shape.password }));
    const u = c.get("user");
    if (!(await checkPassword(d.current, db.get<{ password: string }>("select password from users where id=?", u.id)?.password))) throw new UserError("The current password is wrong");
    db.update("users", u.id, { password: await hashPassword(d.password) });
    sessions.endAll(u.id); signIn(c, u.id);
    return c.json({ ok: true });
  });
  const checkBusiness = (b: S.BusinessInput) => { try { new Intl.DisplayNames("en", { type: "region" }).of(b.country); } catch { throw new UserError("Choose a country"); } return b; };
  app.post("/api/businesses", async (c) => { const n = db.insert("businesses", { ...checkBusiness(await body(c, S.business)), userId: c.get("user").id }); return c.json(docs.business(n), 201); });

  // Everything below belongs to one business, and the business must belong to the signed-in user.
  const b = new Hono<Env>();
  b.use("*", async (c, next) => { c.set("business", docs.business(id(c, "bid"), c.get("user").id)); await next(); });
  const biz = (c: Context<Env>) => c.get("business");
  b.get("/", (c) => c.json(biz(c)));
  b.put("/", async (c) => { db.update("businesses", biz(c).id, checkBusiness(await body(c, S.business))); return c.json(docs.business(biz(c).id)); });
  b.get("/next-number", (c) => { const x = biz(c); return c.json(Object.fromEntries((["invoice", "quote"] as const).map((k) => { const s = series(k === "invoice" ? x.invoicePattern : x.quotePattern, today(), x.fyStart); return [k, db.get<{ next: number }>("select next from counters where businessId=? and series=?", x.id, s)?.next ?? 1]; }))); });
  b.put("/next-number", async (c) => {
    const x = biz(c), d = (await c.req.json().catch(() => ({}))) as { kind?: string; next?: number };
    if ((d.kind !== "invoice" && d.kind !== "quote") || !Number.isInteger(d.next) || d.next! < 1 || d.next! > 1e9) throw new UserError("Enter a whole number, 1 or higher");
    db.run("insert into counters values (?,?,?) on conflict do update set next=excluded.next", x.id, series(d.kind === "invoice" ? x.invoicePattern : x.quotePattern, today(), x.fyStart), d.next!);
    return c.json({ ok: true });
  });

  const crud = <T extends Record<string, unknown>>(path: string, table: string, schema: ZodType<T>, order: string) => {
    const own = (c: Context<Env>) => { const r = db.get<Row>(`select * from ${table} where id=? and businessId=?`, id(c), biz(c).id); if (!r) throw new UserError("Not found", 404); return r; };
    b.get(path, (c) => c.json(db.all(`select * from ${table} where businessId=? order by ${order}`, biz(c).id)));
    b.post(path, async (c) => { const n = db.insert(table, { ...(await body(c, schema)), businessId: biz(c).id }); return c.json(db.get(`select * from ${table} where id=?`, n), 201); });
    b.put(`${path}/:id`, async (c) => { const r = own(c); db.update(table, r.id, await body(c, schema)); return c.json(db.get(`select * from ${table} where id=?`, r.id)); });
    b.delete(`${path}/:id`, (c) => { db.run(`delete from ${table} where id=?`, own(c).id); return c.json({ ok: true }); });
  };
  b.post("/clients/:id/archive", async (c) => { const on = !!((await c.req.json().catch(() => ({}))) as { archived?: boolean }).archived; db.run("update clients set archived=? where id=? and businessId=?", Number(on), id(c), biz(c).id); return c.json({ ok: true }); });
  crud("/clients", "clients", S.client, "name collate nocase");
  crud("/items", "items", S.item, "name collate nocase");
  crud("/expenses", "expenses", S.expense, "date desc, id desc");

  // Repeating invoices
  const splitRecurring = (c: Context<Env>, r: S.RecurringInput) => {
    if (!db.get("select 1 from clients where id=? and businessId=?", r.clientId, biz(c).id)) throw new UserError("Choose a client");
    if (r.endDate && r.endDate < r.nextDate) throw new UserError("The end date can't be before the next invoice");
    const { name, frequency, nextDate, endDate, autoEmail, active, ...template } = r;
    return { name, frequency, nextDate, endDate, autoEmail, active, day: Number(nextDate.slice(8)), clientId: r.clientId, template: JSON.stringify(template) };
  };
  const viewRecurring = (r: Record<string, unknown>) => ({ ...r, template: JSON.parse(r.template as string), autoEmail: !!r.autoEmail, active: !!r.active });
  b.get("/recurring", (c) => c.json(db.all<Record<string, unknown>>("select r.*, c.name as clientName from recurring r join clients c on c.id=r.clientId where r.businessId=? order by r.active desc, r.nextDate", biz(c).id).map(viewRecurring)));
  b.post("/recurring", async (c) => { db.insert("recurring", { ...splitRecurring(c, await body(c, S.recurring)), businessId: biz(c).id }); return c.json({ ok: true }, 201); });
  b.put("/recurring/:id", async (c) => { if (!db.get("select 1 from recurring where id=? and businessId=?", id(c), biz(c).id)) throw new UserError("Not found", 404); db.update("recurring", id(c), splitRecurring(c, await body(c, S.recurring))); return c.json({ ok: true }); });
  b.delete("/recurring/:id", (c) => { db.run("delete from recurring where id=? and businessId=?", id(c), biz(c).id); return c.json({ ok: true }); });

  // Invoices and quotations
  const full = (c: Context<Env>, d: Doc) => ({ ...d, payments: docs.payments(d.id), activity: docs.activity(d.id), upi: upiLink(d), convertedNumber: d.convertedTo ? docs.get(d.convertedTo, biz(c).id).number : null });
  b.get("/documents", (c) => c.json(docs.list(biz(c).id, c.req.query("kind") === "quote" ? "quote" : "invoice")));
  b.post("/documents", async (c) => c.json(full(c, docs.create(biz(c), await body(c, S.document))), 201));
  b.get("/documents/:id", (c) => c.json(full(c, docs.get(id(c), biz(c).id))));
  b.put("/documents/:id", async (c) => c.json(full(c, docs.update(biz(c), id(c), await body(c, S.document)))));
  b.delete("/documents/:id", (c) => { docs.remove(biz(c), id(c)); return c.json({ ok: true }); });
  b.get("/documents/:id/pdf", (c) => pdf(c, docs.get(id(c), biz(c).id)));
  b.post("/documents/:id/issue", (c) => c.json(full(c, docs.issue(biz(c), id(c)))));
  b.post("/documents/:id/duplicate", (c) => c.json(full(c, docs.duplicate(biz(c), id(c))), 201));
  b.post("/documents/:id/convert", (c) => c.json(full(c, docs.convert(biz(c), id(c))), 201));
  b.post("/documents/:id/status", async (c) => {
    const s = ((await c.req.json().catch(() => ({}))) as { status?: string }).status;
    if (s !== "void" && s !== "accepted" && s !== "declined" && s !== "sent") throw new UserError("Unknown status");
    return c.json(full(c, docs.setStatus(biz(c), id(c), s)));
  });
  b.post("/documents/:id/payments", async (c) => c.json(full(c, docs.pay(biz(c), id(c), await body(c, S.payment))), 201));
  b.delete("/documents/:id/payments/:pid", (c) => c.json(full(c, docs.unpay(biz(c), id(c), id(c, "pid")))));
  b.post("/documents/:id/email", async (c) => {
    const d = docs.get(id(c), biz(c).id), m = await body(c, S.mail);
    if (d.status === "draft") throw new UserError("Issue it before you send it");
    await sendDocument(d, m);
    docs.log(d.id, `Emailed to ${m.to}`);
    return c.json(full(c, d));
  });

  // Reports and exports
  const range = (c: Context) => { const f = S.date.safeParse(c.req.query("from")), t = S.date.safeParse(c.req.query("to")); if (!f.success || !t.success || f.data > t.data) throw new UserError("Choose a valid date range"); return [f.data, t.data] as const; };
  b.get("/report", (c) => { const [f, t] = range(c); return c.json({ ...report(db, biz(c).id, c.req.query("currency") || biz(c).currency, f, t), currencies: db.all<{ currency: string }>("select currency from documents where businessId=? union select currency from expenses where businessId=? union select currency from businesses where id=?", biz(c).id, biz(c).id, biz(c).id).map((x) => x.currency) }); });
  b.get("/export/:what", (c) => {
    const [f, t] = range(c), what = c.req.param("what");
    let rows: (string | number | null)[][];
    if (what === "invoices") {
      rows = [["Number", "Issued", "Due", "Client", "Client tax ID", "Place of supply", "Status", "Currency", "Taxable value", "CGST", "SGST", "IGST or VAT", "Rounding", "Total", "Paid", "Balance"]];
      for (const r of db.all<{ id: number }>("select id from documents where businessId=? and kind='invoice' and status<>'draft' and issueDate between ? and ? order by issueDate, id", biz(c).id, f, t)) {
        const d = docs.get(r.id, biz(c).id), v = d.state === "void", tax = (l: string[]) => d.totals.taxes.filter((x) => l.includes(x.label)).reduce((n, x) => n + x.amount, 0), m = (n: number) => Number(toInput(v ? 0 : n, d.currency));
        rows.push([d.number, d.issueDate, d.dueDate, d.client.name, d.client.taxId, d.client.state, d.state, d.currency, m(d.totals.taxable), m(tax(["CGST"])), m(tax(["SGST"])), m(tax(["IGST", "VAT", "Tax"])), m(d.totals.rounding), m(d.total), m(d.paid), m(d.balance)]);
      }
    } else if (what === "expenses") rows = [["Date", "Vendor", "Category", "Currency", "Amount", "Tax included", "Note"], ...db.all<{ date: string; vendor: string; category: string; currency: string; amount: number; tax: number; note: string }>("select * from expenses where businessId=? and date between ? and ? order by date", biz(c).id, f, t).map((e) => [e.date, e.vendor, e.category, e.currency, Number(toInput(e.amount, e.currency)), Number(toInput(e.tax, e.currency)), e.note])];
    else throw new UserError("Unknown export", 404);
    return c.body(csv(rows), 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${what}-${f}-to-${t}.csv"` });
  });
  b.get("/backup", (c) => {
    const n = biz(c).id, tables = ["clients", "items", "expenses", "recurring", "documents"];
    return c.json({ exportedAt: new Date().toISOString(), business: biz(c), ...Object.fromEntries(tables.map((x) => [x, db.all(`select * from ${x} where businessId=?`, n)])), payments: db.all("select p.* from payments p join documents d on d.id=p.documentId where d.businessId=?", n) }, 200, { "Content-Disposition": `attachment; filename="invoice-manager-${today()}.json"` });
  });
  app.route("/api/b/:bid", b);
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));
  return { app, docs };
}
