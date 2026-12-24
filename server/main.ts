import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { today } from "../shared/dates.js";
import { format } from "../shared/money.js";
import { createApp } from "./app.js";
import { Db } from "./db.js";
import { mailReady, sendDocument } from "./mail.js";

if (existsSync(".env")) process.loadEnvFile(".env");
// Assigning it makes Node pick up a time zone that came from the .env file.
if (process.env.TZ) process.env.TZ = `${process.env.TZ}`;
const db = new Db(resolve(process.env.DATABASE_PATH || "data/invoices.db"));
const { app, docs } = createApp(db, { allowSignup: process.env.ALLOW_SIGNUP === "true", trustProxy: process.env.TRUST_PROXY === "true", publicUrl: process.env.PUBLIC_URL, clientIp: (c) => getConnInfo(c).remote.address });

const web = [join(dirname(fileURLToPath(import.meta.url)), "../web"), resolve("dist/web")].find((p) => existsSync(join(p, "index.html")));
if (web) {
  const index = readFileSync(join(web, "index.html"), "utf8");
  app.use("/assets/*", async (c, next) => { await next(); if (c.res.ok) c.header("Cache-Control", "public, max-age=31536000, immutable"); });
  app.use("*", serveStatic({ root: web }));
  app.get("*", (c) => c.html(index));
}

async function hourly() {
  for (const d of docs.runRecurring()) {
    const r = db.get<{ autoEmail: number }>("select autoEmail from recurring where id=?", d.recurringId!);
    if (!r?.autoEmail || !d.client.email || !mailReady()) continue;
    try {
      const link = process.env.PUBLIC_URL ? `\n\nView it online: ${process.env.PUBLIC_URL.replace(/\/$/, "")}/i/${d.shareToken}` : "";
      await sendDocument(d, { to: d.client.email, subject: `Invoice ${d.number} from ${d.seller.name}`, message: `Hello ${d.client.name},\n\nInvoice ${d.number} for ${format(d.total, d.currency)} is attached. It is due on ${d.dueDate}.${link}\n\nThank you,\n${d.seller.name}` });
      docs.log(d.id, `Emailed to ${d.client.email}`);
    } catch (e) { docs.log(d.id, `Automatic email failed: ${(e as Error).message}`); }
  }
}
const tick = () => hourly().catch((e) => console.error("Repeating invoices:", e));
tick();
const timer = setInterval(tick, 3_600_000);

const port = Number(process.env.PORT) || 4000;
const server = serve({ fetch: app.fetch, port, hostname: process.env.HOST || "127.0.0.1" }, () => console.log(`${today()} Invoice Manager is running at http://localhost:${port}`));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { clearInterval(timer); server.close(() => { db.raw.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); });
