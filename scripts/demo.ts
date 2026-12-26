// Creates a sample account so you can look around: demo@example.com / demo-password
import { resolve } from "node:path";
import { createApp } from "../server/app.js";
import { hashPassword } from "../server/auth.js";
import { Db } from "../server/db.js";
import { addSample } from "../server/sample.js";

const db = new Db(resolve(process.env.DATABASE_PATH || "data/invoices.db"));
if (db.get("select 1 from users where email='demo@example.com'")) { console.log("The demo account already exists."); process.exit(0); }
const { docs } = createApp(db), password = await hashPassword("demo-password");
db.tx(() => addSample(db, docs, db.insert("users", { email: "demo@example.com", name: "Asha Rao", password })));
console.log("Demo account ready. Sign in with demo@example.com and demo-password");
