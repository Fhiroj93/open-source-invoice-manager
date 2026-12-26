/// <reference lib="webworker" />
import initSqlJs from "sql.js";
import { today } from "../shared/dates";
import { createApp } from "../server/app";
import { Db } from "../server/db";
import { useFonts } from "../server/pdf";
import { addSample } from "../server/sample";
import { BrowserSqlite } from "./sqlite";
import { load, save } from "./storage";

/**
 * The online version has no server. The same server code runs here, in a service worker of the visitor's browser,
 * and the database is saved in that browser. Nothing is uploaded.
 */
declare const self: ServiceWorkerGlobalScope;
interface Running { raw: BrowserSqlite; db: Db; user: number; server: ReturnType<typeof createApp> }
let running: Promise<Running> | null = null, saving: Promise<unknown> = Promise.resolve();

async function start(data?: Uint8Array | null): Promise<Running> {
  const lib = await initSqlJs({ locateFile: () => "/online/sql-wasm.wasm" });
  const [regular, bold] = await Promise.all(["Regular", "Bold"].map(async (w) => { const r = await fetch(`/online/NotoSans-${w}.ttf`); if (!r.ok) throw new Error("The fonts couldn't be loaded"); return new Uint8Array(await r.arrayBuffer()); }));
  useFonts(regular, bold);
  const raw = new BrowserSqlite(lib, data === undefined ? await load() : data), db = new Db(raw as never);
  const user = db.get<{ id: number }>("select id from users order by id limit 1")?.id ?? db.insert("users", { email: "you@this-browser.local", name: "", password: "-" });
  return { raw, db, user, server: createApp(db, { localUser: user }) };
}
const get = () => (running ??= start().catch((e) => { running = null; throw e; }));
const store = (r: Running) => { if (r.raw.dirty) { const d = r.raw.export(); saving = saving.catch(() => {}).then(() => save(d)); } return saving; };
const json = (d: unknown, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });

async function answer(req: Request, path: string): Promise<Response> {
  let r = await get();
  try {
    if (path === "/api/online/backup") return new Response(new Blob([r.raw.export() as Uint8Array<ArrayBuffer>]), { headers: { "content-type": "application/vnd.sqlite3", "content-disposition": `attachment; filename="invoice-manager-${today()}.db"` } });
    if (path === "/api/online/restore" && req.method === "POST") {
      const d = new Uint8Array(await req.arrayBuffer()); let next: Running;
      try { if (new TextDecoder().decode(d.subarray(0, 15)) !== "SQLite format 3") throw new Error(); next = await start(d); next.db.get("select count(*) from documents"); } catch { return json({ error: "That isn't a backup from Invoice Manager" }, 400); }
      running = Promise.resolve(next); r = next; r.raw.dirty = true; await store(r); return json({ ok: true });
    }
    if (path === "/api/online/erase" && req.method === "POST") { r = await start(null); running = Promise.resolve(r); r.raw.dirty = true; await store(r); return json({ ok: true }); }
    if (path === "/api/online/sample" && req.method === "POST") { if (!r.db.get("select 1 from businesses limit 1")) { r.db.update("users", r.user, { name: "Asha Rao" }); addSample(r.db, r.server.docs, r.user); } await store(r); return json({ ok: true }); }
    r.server.docs.runRecurring();
    const res = await r.server.app.fetch(req);
    await store(r);
    return res;
  } catch (e) { console.error(e); return json({ error: `Your browser couldn't save this: ${(e as Error).message}` }, 500); }
}
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// After a forced reload (Ctrl+Shift+R) a page starts without its worker until it is claimed again.
self.addEventListener("message", (e) => { if (e.data === "claim") e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin === location.origin && u.pathname.startsWith("/api/")) e.respondWith(answer(e.request, u.pathname).catch((x) => json({ error: `The app couldn't start in this browser: ${(x as Error).message}` }, 500)));
});
