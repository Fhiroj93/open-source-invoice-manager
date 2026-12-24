import { z } from "zod";
import { CURRENCIES } from "../shared/money.js";

const text = (max = 200) => z.string().trim().max(max).default("");
const name = z.string({ error: "Enter a name" }).trim().min(1, "Enter a name").max(200);
const email = z.union([z.literal(""), z.email("Enter a valid email address").max(200)]).default("");
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").refine((s) => { const d = new Date(s + "T00:00:00Z"); return !Number.isNaN(+d) && d.toISOString().startsWith(s); }, "Choose a real date");
const currency = z.enum(CURRENCIES as [string, ...string[]], { error: "Choose a currency" });
const minor = z.number({ error: "Enter an amount" }).int().min(0, "Enter an amount of zero or more").max(1e14);
const taxRate = z.number().int().min(0).max(10000);
const link = z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "Enter a full link starting with https://" }).max(500)]).default("");

export const credentials = z.object({ email: z.email("Enter a valid email address"), password: z.string().min(1, "Enter your password").max(200) });
export const signup = credentials.extend({ name, password: z.string().min(10, "Use at least 10 characters").max(200) });

export const business = z.object({
  name, email, phone: text(40), address: text(600), country: z.string().length(2), state: text(4), taxId: text(40), taxSystem: z.enum(["gst", "vat", "none"]), currency,
  logo: z.string().max(400_000, "Use a smaller logo, under 300 KB").regex(/^(data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)?$/, "Use a PNG or JPG logo").default(""),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i).default("#1f4b3f"), upiId: z.string().trim().regex(/^([\w.-]{2,}@[a-z][a-z0-9]+)?$/i, "A UPI ID looks like name@bank").max(100).default(""), bankDetails: text(600), paymentLink: link,
  invoicePattern: z.string().trim().regex(/\{0+\}/, "Include {000} where the counter goes").max(40), quotePattern: z.string().trim().regex(/\{0+\}/, "Include {000} where the counter goes").max(40),
  fyStart: z.number().int().min(1).max(12), termsDays: z.number().int().min(0).max(365), notes: text(2000), roundTotal: z.coerce.boolean(),
});
export const client = z.object({ name, email, phone: text(40), address: text(600), country: z.string().length(2).default("IN"), state: text(4), taxId: text(40), currency: z.union([z.literal(""), currency]).default(""), notes: text(2000) });
export const item = z.object({ name, details: text(500), code: text(20), unit: text(20), rate: minor, currency, taxRate: taxRate.default(0) });
export const expense = z.object({ date, vendor: name, category: text(60).transform((s) => s || "Other"), amount: minor.min(1, "Enter an amount"), tax: minor.default(0), currency, note: text(500) }).refine((e) => e.tax <= e.amount, { path: ["tax"], message: "Tax can't be more than the total" });
export const line = z.object({ description: z.string().trim().min(1, "Describe each line").max(500), details: text(1000), code: text(20), unit: text(20), quantity: z.number().int().min(1, "Enter a quantity").max(1e10), rate: minor, taxRate });
const docFields = {
  clientId: z.number({ error: "Choose a client" }).int(), currency, lines: z.array(line).min(1, "Add at least one line").max(200),
  discountType: z.enum(["none", "percent", "amount"]).default("none"), discountValue: minor.default(0), pricesIncludeTax: z.boolean().default(false), notes: text(2000), reference: text(100),
};
export const document = z.object({ kind: z.enum(["invoice", "quote"]), issueDate: date, dueDate: date, ...docFields }).refine((d) => d.dueDate >= d.issueDate, { path: ["dueDate"], message: "The due date can't be before the issue date" });
export const payment = z.object({ amount: minor.min(1, "Enter an amount"), date, method: text(40), reference: text(100) });
export const recurring = z.object({ name, frequency: z.enum(["weekly", "monthly", "quarterly", "yearly"]), nextDate: date, endDate: date.nullable().default(null), autoEmail: z.boolean().default(false), active: z.boolean().default(true), ...docFields });
export const mail = z.object({ to: z.email("Enter a valid email address"), subject: z.string().trim().min(1, "Enter a subject").max(200), message: z.string().trim().min(1, "Write a message").max(5000) });

export type BusinessInput = z.infer<typeof business>;
export type DocumentInput = z.infer<typeof document>;
export type RecurringInput = z.infer<typeof recurring>;
