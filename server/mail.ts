import nodemailer, { type Transporter } from "nodemailer";
import type { Doc } from "./documents.js";
import { renderPdf } from "./pdf.js";
import { UserError } from "./documents.js";

export const mailReady = () => !!(process.env.SMTP_HOST && process.env.MAIL_FROM);
let transport: Transporter | undefined;
export async function sendDocument(d: Doc, m: { to: string; subject: string; message: string }) {
  if (!mailReady()) throw new UserError("Email isn't set up. Add SMTP settings on the server, or download the PDF and send it yourself");
  const port = Number(process.env.SMTP_PORT) || 587;
  transport ??= nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, connectionTimeout: 15_000, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
  try {
    await transport.sendMail({ from: { name: d.seller.name, address: process.env.MAIL_FROM! }, replyTo: d.seller.email || undefined, to: m.to, subject: m.subject, text: m.message, attachments: [{ filename: `${(d.number ?? "draft").replace(/[^\w-]+/g, "-")}.pdf`, content: await renderPdf(d), contentType: "application/pdf" }] });
  } catch (e) { console.error("Email failed:", e); throw new UserError(`The email couldn't be sent. The mail server said: ${(e as Error).message}`, 502); }
}
