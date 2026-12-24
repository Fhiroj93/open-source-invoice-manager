import { resolve } from "node:path";
import { hashPassword } from "../server/auth.js";
import { Db } from "../server/db.js";
const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < 10) { console.error("Usage: npm run reset-password -- you@example.com new-password-of-10-or-more"); process.exit(1); }
const db = new Db(resolve(process.env.DATABASE_PATH || "data/invoices.db"));
const u = db.get<{ id: number }>("select id from users where email=?", email);
if (!u) { console.error("No account uses that email."); process.exit(1); }
db.update("users", u.id, { password: await hashPassword(password) });
db.run("delete from sessions where userId=?", u.id);
console.log("Password changed. Sign in with the new one.");
