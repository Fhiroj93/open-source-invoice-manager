// Creates a sample account so you can look around: demo@example.com / demo-password
import { resolve } from "node:path";
import { createApp } from "../server/app.js";
import { hashPassword } from "../server/auth.js";
import { Db } from "../server/db.js";
import * as S from "../server/schemas.js";
import { addDays, addMonths, today } from "../shared/dates.js";

const db = new Db(resolve(process.env.DATABASE_PATH || "data/invoices.db"));
if (db.get("select 1 from users where email='demo@example.com'")) { console.log("The demo account already exists."); process.exit(0); }
const { docs } = createApp(db);
const password = await hashPassword("demo-password");
db.tx(() => {
  const userId = db.insert("users", { email: "demo@example.com", name: "Asha Rao", password });
  const bid = db.insert("businesses", { userId, ...S.business.parse({ name: "Asha Rao Studio", email: "hello@asharao.example", phone: "+91 98200 00000", address: "14 Lake Road, Bandra West\nMumbai 400050", country: "IN", state: "27", taxId: "27AAPFU0939F1ZV", taxSystem: "gst", currency: "INR", upiId: "demo@upi", bankDetails: "Asha Rao Studio\nSample Bank, account 0000 1111 2222", invoicePattern: "INV-{YYYY}-{000}", quotePattern: "QUO-{YYYY}-{000}", fyStart: 4, termsDays: 15, notes: "Thank you for your business.", roundTotal: true }) });
  const b = docs.business(bid);
  const clients = [["ABC Technologies", "27", "accounts@abc.example"], ["Meridian Foods", "29", "pay@meridian.example"], ["Kite & Co", "07", "finance@kite.example"], ["Harbor Dental", "27", "office@harbor.example"]].map(([name, state, email]) => db.insert("clients", { businessId: bid, ...S.client.parse({ name, state, email, phone: "9820000001" }) }));
  const work = [["Website development", 4500000], ["Automation setup", 1500000], ["Monthly support", 1200000], ["Brand identity", 3800000]] as const;
  for (const [name, rate] of work) db.insert("items", { businessId: bid, ...S.item.parse({ name, rate, currency: "INR", taxRate: 1800, code: "998314" }) });
  const now = today();
  for (let i = 0; i < 22; i++) {
    const date = i < 20 ? addDays(addMonths(now.slice(0, 7) + "-01", -11 + Math.floor(i * 0.6)), (i * 7) % 26) : addDays(now, -i + 18);
    const issue = date > now ? now : date, w = work[i % 4];
    const d = docs.create(b, S.document.parse({ kind: "invoice", clientId: clients[(i * 3) % 4], issueDate: issue, dueDate: addDays(issue, 15), currency: "INR", lines: [{ description: w[0], code: "998314", quantity: 1000 + (i % 3) * 500, rate: w[1], taxRate: 1800 }], notes: b.notes }));
    if (i === 21) continue;
    docs.issue(b, d.id);
    if (i < 16 || i === 18) docs.pay(b, d.id, { amount: i === 15 ? Math.floor(d.total / 2) : d.total, date: [addDays(issue, 9 + (i % 5) * 3), now].sort()[0], method: "UPI", reference: "" });
  }
  const q = docs.create(b, S.document.parse({ kind: "quote", clientId: clients[1], issueDate: now, dueDate: addDays(now, 14), currency: "INR", lines: [{ description: "Online ordering system", quantity: 1000, rate: 9500000, taxRate: 1800 }] }));
  docs.issue(b, q.id);
  for (let i = 0; i < 9; i++) db.insert("expenses", { businessId: bid, ...S.expense.parse({ date: addMonths(now, -i), vendor: ["Hostinger", "Figma", "Indigo"][i % 3], category: ["Hosting", "Software", "Travel"][i % 3], amount: 150000 + i * 41000, tax: 20000, currency: "INR" }) });
  db.insert("recurring", { businessId: bid, clientId: clients[3], name: "Support retainer", frequency: "monthly", nextDate: addMonths(now.slice(0, 7) + "-01", 1), day: 1, template: JSON.stringify({ clientId: clients[3], currency: "INR", lines: [{ description: "Monthly support", details: "", code: "998314", unit: "", quantity: 1000, rate: 1200000, taxRate: 1800 }], discountType: "none", discountValue: 0, pricesIncludeTax: false, notes: "", reference: "" }) });
});
console.log("Demo account ready. Sign in with demo@example.com and demo-password");
