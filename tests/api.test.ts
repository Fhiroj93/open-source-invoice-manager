import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { Db } from "../server/db";
import { addDays, today } from "../shared/dates";

let db: Db, server: ReturnType<typeof createApp>, cookie = "", bid = 0, cid = 0;
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await server.app.request("http://localhost/api" + path, { method, headers: { cookie, host: "localhost", ...(body !== undefined || method === "POST" ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
  const type = res.headers.get("content-type") ?? "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, body: (type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer())) as any };
}
const business = { name: "Asha Studio", country: "IN", state: "27", taxId: "27AAPFU0939F1ZV", taxSystem: "gst", currency: "INR", upiId: "asha@okaxis", invoicePattern: "INV-{YYYY}-{000}", quotePattern: "QUO-{YYYY}-{000}", fyStart: 4, termsDays: 15, roundTotal: false };
const doc = (over = {}) => ({ kind: "invoice", clientId: cid, issueDate: "2026-05-01", dueDate: "2026-05-16", currency: "INR", lines: [{ description: "Website", quantity: 1000, rate: 1500000, taxRate: 1800 }, { description: "Automation", quantity: 1000, rate: 500000, taxRate: 1800 }], ...over });

beforeEach(async () => {
  db = new Db(":memory:"); server = createApp(db); cookie = "";
  await call("POST", "/signup", { name: "Asha", email: "asha@example.com", password: "correct horse" });
  bid = (await call("POST", "/businesses", business)).body.id;
  cid = (await call("POST", `/b/${bid}/clients`, { name: "ABC Technologies", state: "27" })).body.id;
});

describe("accounts", () => {
  it("allows only the first sign-up", async () => expect((await call("POST", "/signup", { name: "B", email: "b@example.com", password: "another password" })).status).toBe(400));
  it("rejects wrong passwords and slows guessing", async () => {
    for (let i = 0; i < 8; i++) expect((await call("POST", "/login", { email: "asha@example.com", password: "no" })).status).toBe(401);
    expect((await call("POST", "/login", { email: "asha@example.com", password: "correct horse" })).status).toBe(429);
  });
  it("needs a session, and ends it on sign out", async () => {
    expect((await call("GET", `/b/${bid}/clients`)).status).toBe(200);
    const old = cookie; await call("POST", "/logout", {}); cookie = old;
    expect((await call("GET", `/b/${bid}/clients`)).status).toBe(401);
  });
  it("blocks requests from other sites", async () => {
    expect((await call("POST", `/b/${bid}/clients`, { name: "x" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await call("POST", `/b/${bid}/clients`, { name: "x" }, { "content-type": "text/plain" })).status).toBe(415);
  });
  it("keeps accounts apart", async () => {
    const mine = cookie; const inv = (await call("POST", `/b/${bid}/documents`, doc())).body.id;
    server = createApp(db, { allowSignup: true });
    await call("POST", "/signup", { name: "Eve", email: "eve@example.com", password: "another password" });
    const other = (await call("POST", "/businesses", { ...business, name: "Eve" })).body.id;
    expect((await call("GET", `/b/${bid}/documents/${inv}`)).status).toBe(404);
    expect((await call("GET", `/b/${other}/documents/${inv}`)).status).toBe(404);
    expect((await call("DELETE", `/b/${other}/clients/${cid}`)).status).toBe(404);
    expect((await call("POST", `/b/${other}/documents`, doc())).body.error).toMatch(/client/);
    cookie = mine; expect((await call("GET", `/b/${bid}/documents/${inv}`)).status).toBe(200);
  });
});

describe("invoice life", () => {
  it("goes from draft to paid", async () => {
    const d = (await call("POST", `/b/${bid}/documents`, doc())).body;
    expect(d).toMatchObject({ number: null, state: "draft", total: 2360000, taxMode: "split" });
    expect((await call("GET", `/public/${d.shareToken}`)).status).toBe(404);
    const p = `/b/${bid}/documents/${d.id}`;
    expect((await call("POST", `${p}/payments`, { amount: 1, date: today() })).status).toBe(409);
    const s = (await call("POST", `${p}/issue`)).body;
    expect(s).toMatchObject({ number: "INV-2026-001", state: "overdue", balance: 2360000 });
    expect(s.upi).toBe("upi://pay?pa=asha%40okaxis&pn=Asha%20Studio&am=23600.00&cu=INR&tn=Invoice%20INV-2026-001");
    expect((await call("POST", `${p}/payments`, { amount: 2360001, date: today() })).status).toBe(400);
    expect((await call("POST", `${p}/payments`, { amount: 1000000, date: today() })).body.balance).toBe(1360000);
    expect((await call("PUT", p, doc({ lines: [{ description: "x", quantity: 1000, rate: 100, taxRate: 0 }] }))).status).toBe(409);
    expect((await call("POST", `${p}/status`, { status: "void" })).status).toBe(409);
    const paid = (await call("POST", `${p}/payments`, { amount: 1360000, date: today() })).body;
    expect(paid.state).toBe("paid");
    expect((await call("DELETE", `${p}/payments/${paid.payments[0].id}`)).body.balance).toBe(1000000);
    expect((await call("DELETE", p)).status).toBe(409);
  });
  it("numbers without gaps, even when drafts are deleted", async () => {
    const ids = []; for (let i = 0; i < 3; i++) ids.push((await call("POST", `/b/${bid}/documents`, doc())).body.id);
    await call("DELETE", `/b/${bid}/documents/${ids[1]}`);
    expect((await call("POST", `/b/${bid}/documents/${ids[2]}/issue`)).body.number).toBe("INV-2026-001");
    expect((await call("POST", `/b/${bid}/documents/${ids[0]}/issue`)).body.number).toBe("INV-2026-002");
    await call("PUT", `/b/${bid}/next-number`, { kind: "invoice", next: 2 });
    const y = today().slice(0, 4), n = (await call("POST", `/b/${bid}/documents`, doc({ issueDate: `${y}-06-01`, dueDate: `${y}-06-02` }))).body.id;
    expect((await call("POST", `/b/${bid}/documents/${n}/issue`)).body.number).not.toBe("INV-2026-002");
  });
  it("uses IGST for another state and keeps issued details fixed", async () => {
    const other = (await call("POST", `/b/${bid}/clients`, { name: "Delhi Co", state: "07" })).body.id;
    const d = (await call("POST", `/b/${bid}/documents`, doc({ clientId: other }))).body;
    expect(d.totals.taxes[0].label).toBe("IGST");
    await call("POST", `/b/${bid}/documents/${d.id}/issue`);
    await call("PUT", `/b/${bid}/clients/${other}`, { name: "Renamed", state: "07" });
    await call("PUT", `/b/${bid}`, { ...business, name: "New name" });
    expect((await call("GET", `/b/${bid}/documents/${d.id}`)).body).toMatchObject({ client: { name: "Delhi Co" }, seller: { name: "Asha Studio" } });
    expect((await call("DELETE", `/b/${bid}/clients/${other}`)).status).toBe(409);
  });
  it("lets a client accept a quotation, then converts it once", async () => {
    const q = (await call("POST", `/b/${bid}/documents`, doc({ kind: "quote", issueDate: today(), dueDate: addDays(today(), 9) }))).body;
    await call("POST", `/b/${bid}/documents/${q.id}/issue`);
    const me = cookie; cookie = "";
    const seen = (await call("GET", `/public/${q.shareToken}`)).body;
    expect(seen).not.toHaveProperty("id");
    expect((await call("POST", `/public/${q.shareToken}/answer`, { answer: "accepted" })).body.state).toBe("accepted");
    expect((await call("POST", `/public/${q.shareToken}/answer`, { answer: "declined" })).status).toBe(409);
    cookie = me;
    const a = (await call("POST", `/b/${bid}/documents/${q.id}/convert`)).body, b = (await call("POST", `/b/${bid}/documents/${q.id}/convert`)).body;
    expect(a.id).toBe(b.id);
    expect(a).toMatchObject({ kind: "invoice", state: "draft" });
  });
  it("makes missed recurring invoices once each", async () => {
    await call("POST", `/b/${bid}/recurring`, { name: "Retainer", frequency: "monthly", nextDate: "2026-01-31", endDate: "2026-04-15", clientId: cid, currency: "INR", lines: doc().lines });
    expect(server.docs.runRecurring("2026-03-31").map((d) => d.issueDate)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(server.docs.runRecurring("2026-03-31")).toEqual([]);
    expect(server.docs.runRecurring("2026-12-31")).toEqual([]);
    expect((await call("GET", `/b/${bid}/recurring`)).body[0].active).toBe(false);
  });
});

describe("output", () => {
  it("makes PDFs, including long ones and drafts", async () => {
    const d = (await call("POST", `/b/${bid}/documents`, doc({ notes: "धन्यवाद", lines: Array.from({ length: 70 }, (_, i) => ({ description: `Item ${i} with a long description that needs to wrap over more than one line in the table`, details: "Extra detail", quantity: 1500, rate: 12345, taxRate: 1800 })) }))).body;
    const r = await call("GET", `/b/${bid}/documents/${d.id}/pdf`);
    expect(r.body.subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("reports by currency and exports CSV safely", async () => {
    const evil = (await call("POST", `/b/${bid}/clients`, { name: "=HYPERLINK(1)", state: "27" })).body.id;
    for (const clientId of [cid, evil]) { const d = (await call("POST", `/b/${bid}/documents`, doc({ clientId }))).body; await call("POST", `/b/${bid}/documents/${d.id}/issue`); }
    await call("POST", `/b/${bid}/expenses`, { date: "2026-05-05", vendor: "Host", amount: 50000, tax: 5000, currency: "INR" });
    const r = (await call("GET", `/b/${bid}/report?from=2026-04-01&to=2026-06-30`)).body;
    expect(r).toMatchObject({ invoiced: 4720000, spent: 50000, outstanding: 4720000, overdue: 4720000 });
    expect(r.aging.reduce((n: number, a: { amount: number }) => n + a.amount, 0)).toBe(r.outstanding);
    expect(r.months.map((m: { month: string }) => m.month)).toEqual(["2026-04", "2026-05", "2026-06"]);
    const csv = (await call("GET", `/b/${bid}/export/invoices?from=2026-04-01&to=2026-06-30`)).body.toString();
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain("INV-2026-001,2026-05-01");
  });
  it("explains what is wrong with a form", async () => expect((await call("POST", `/b/${bid}/documents`, doc({ dueDate: "2026-04-01" }))).body).toEqual({ error: "The due date can't be before the issue date", field: "dueDate" }));
});
