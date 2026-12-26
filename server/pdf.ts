import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { show } from "../shared/dates.js";
import { STATES } from "../shared/india.js";
import { format, rupeesInWords, toInput } from "../shared/money.js";
import type { Doc, Party } from "./documents.js";

const here = dirname(fileURLToPath(import.meta.url));
const assets = [join(here, "assets"), join(here, "../server/assets"), join(here, "../../server/assets")].find((p) => existsSync(join(p, "NotoSans-Regular.ttf"))) ?? "";

let regular: string | Uint8Array = join(assets, "NotoSans-Regular.ttf"), bold: string | Uint8Array = join(assets, "NotoSans-Bold.ttf");
/** For places without files, such as the browser. */
export const useFonts = (r: Uint8Array, b: Uint8Array) => { regular = r; bold = b; };

/** A standard UPI payment link. Any UPI app can read it. */
export function upiLink(d: Doc): string | null {
  if (d.status === "draft" || !d.seller.upiId || d.currency !== "INR" || d.balance <= 0 || d.kind !== "invoice") return null;
  // Written by hand because UPI apps want %20, not the + that URLSearchParams makes.
  return "upi://pay?" + Object.entries({ pa: d.seller.upiId, pn: d.seller.name, am: toInput(d.balance, "INR"), cu: "INR", tn: `Invoice ${d.number}` }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}
export const title = (d: Doc) => (d.kind === "quote" ? "Quotation" : d.seller.taxSystem === "gst" && d.seller.taxId ? "Tax invoice" : "Invoice");
export const quantity = (q: number) => String(q / 1000);
export const percent = (r: number) => `${r / 100}%`;
const place = (p: Party) => [p.address, p.country === "IN" && p.state ? `${STATES[p.state] ?? p.state} (${p.state})` : ""].filter(Boolean).join("\n");

export async function renderPdf(d: Doc): Promise<Buffer> {
  const pdf = new PDFDocument({ size: "A4", margin: 44, bufferPages: true, info: { Title: `${title(d)} ${d.number ?? "draft"}`, Author: d.seller.name } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((ok, no) => { pdf.on("data", (c: Buffer) => chunks.push(c)); pdf.on("end", () => ok(Buffer.concat(chunks))); pdf.on("error", no); });
  pdf.registerFont("r", regular as string).registerFont("b", bold as string);
  const L = 44, R = pdf.page.width - 44, W = R - L, bottom = pdf.page.height - 70;
  const ink = "#17211d", soft = "#5b6761", line = "#cfd8d3", accent = d.seller.accent;
  const m = (n: number) => format(n, d.currency);
  const text = (s: string, x: number, y: number, w: number, o: { size?: number; bold?: boolean; color?: string; align?: "left" | "right" } = {}) => {
    pdf.font(o.bold ? "b" : "r").fontSize(o.size ?? 9.5).fillColor(o.color ?? ink).text(s, x, y, { width: w, align: o.align ?? "left", lineGap: 1 });
    return pdf.y;
  };
  const height = (s: string, w: number, size = 9.5, bold = false) => pdf.font(bold ? "b" : "r").fontSize(size).heightOfString(s, { width: w, lineGap: 1 });

  pdf.rect(0, 0, pdf.page.width, 7).fill(accent);
  let top = 40;
  if (d.seller.logo) { try { pdf.image(Buffer.from(d.seller.logo.split(",")[1], "base64"), L, top, { fit: [150, 52] }); top += 60; } catch { /* an unreadable logo should never block an invoice */ } }
  let y1 = text(d.seller.name, L, top, W * 0.55, { size: 14, bold: true });
  y1 = text([place(d.seller), d.seller.taxId && `${d.seller.taxSystem === "gst" ? "GSTIN" : "Tax ID"}: ${d.seller.taxId}`, d.seller.email, d.seller.phone].filter(Boolean).join("\n"), L, y1 + 2, W * 0.5, { color: soft });
  let y2 = text(title(d), L + W * 0.55, 38, W * 0.45, { size: 22, bold: true, color: accent, align: "right" });
  y2 = text(d.number ?? "Draft", L + W * 0.55, y2 + 1, W * 0.45, { size: 12, bold: true, align: "right" });
  const facts = [["Issued", show(d.issueDate)], [d.kind === "quote" ? "Valid until" : "Due", show(d.dueDate)], ...(d.reference ? [["Reference", d.reference]] : [])];
  y2 += 8;
  for (const [k, v] of facts) { text(k, R - 215, y2, 95, { color: soft, align: "right" }); y2 = text(v, R - 112, y2, 112, { align: "right" }); }
  let y = Math.max(y1, y2) + 20;

  text(d.kind === "quote" ? "Prepared for" : "Bill to", L, y, 200, { color: soft });
  y = text(d.client.name, L, y + 14, W * 0.6, { size: 11.5, bold: true });
  y = text([place(d.client), d.client.taxId && `${d.client.country === "IN" ? "GSTIN" : "Tax ID"}: ${d.client.taxId}`, d.client.email].filter(Boolean).join("\n") || " ", L, y + 1, W * 0.6, { color: soft }) + 18;
  if (d.seller.taxSystem === "gst" && d.client.country === "IN" && d.client.state) y = text(`Place of supply: ${STATES[d.client.state] ?? d.client.state} (${d.client.state})`, L, y - 10, W, { color: soft }) + 10;

  const taxed = d.taxMode !== "none", coded = d.lines.some((l) => l.code);
  const amt = 92, rate = 84, qty = 58, tax = taxed ? 44 : 0, code = coded ? 58 : 0;
  const desc = W - amt - rate - qty - tax - code - 8;
  const cols = (yy: number, v: { d: string; c: string; q: string; r: string; t: string; a: string }, o: { bold?: boolean; color?: string }) => {
    let x = L + 8;
    const ys = [text(v.d, x, yy, desc - 10, o)];
    x += desc;
    if (coded) { ys.push(text(v.c, x, yy, code - 6, o)); x += code; }
    ys.push(text(v.q, x, yy, qty - 6, { ...o, align: "right" })); x += qty;
    ys.push(text(v.r, x, yy, rate - 6, { ...o, align: "right" })); x += rate;
    if (taxed) { ys.push(text(v.t, x, yy, tax - 4, { ...o, align: "right" })); x += tax; }
    ys.push(text(v.a, x, yy, amt - 8, { ...o, align: "right" }));
    return Math.max(...ys);
  };
  const header = () => { pdf.rect(L, y, W, 22).fill(accent); cols(y + 5, { d: "Description", c: d.seller.taxSystem === "gst" ? "HSN/SAC" : "Code", q: "Qty", r: "Rate", t: "Tax", a: "Amount" }, { bold: true, color: "#ffffff" }); y += 28; };
  const space = (h: number, again = false) => { if (y + h <= bottom) return; pdf.addPage(); y = 48; if (again) header(); };
  header();
  d.lines.forEach((l, i) => {
    const h = height(l.description, desc - 10) + (l.details ? height(l.details, desc - 10, 8.5) + 1 : 0) + 11;
    space(Math.min(h, bottom - 100), true);
    let end = cols(y, { d: l.description, c: l.code ?? "", q: quantity(l.quantity) + (l.unit ? ` ${l.unit}` : ""), r: m(l.rate), t: percent(l.taxRate), a: m(d.totals.lineTotals[i]) }, {});
    if (l.details) end = Math.max(end, text(l.details, L + 8, y + height(l.description, desc - 10) + 1, desc - 10, { size: 8.5, color: soft }));
    y = end + 5;
    pdf.moveTo(L, y).lineTo(R, y).lineWidth(0.6).strokeColor(line).stroke();
    y += 6;
  });

  const t = d.totals;
  const rows: [string, string, boolean?][] = [["Subtotal", m(t.subtotal)]];
  if (t.discount) rows.push([d.discountType === "percent" ? `Discount (${percent(d.discountValue)})` : "Discount", `-${m(t.discount)}`]);
  if (taxed && (t.discount || d.pricesIncludeTax)) rows.push(["Taxable amount", m(t.taxable)]);
  for (const x of t.taxes) rows.push([`${x.label} ${percent(x.rate)}`, m(x.amount)]);
  if (t.rounding) rows.push(["Rounding", m(t.rounding)]);
  rows.push(["Total", m(t.total), true]);
  if (d.paid) rows.push(["Paid", `-${m(d.paid)}`], ["Balance due", m(d.balance), true]);
  const link = upiLink(d);
  const boxH = rows.length * 17 + 24;
  space(Math.max(boxH, link ? 130 : 0));
  const startY = y + 6;
  let ty = startY;
  for (const [k, v, strong] of rows) {
    if (strong) { pdf.moveTo(R - 235, ty).lineTo(R, ty).lineWidth(1.2).strokeColor(accent).stroke(); ty += 5; }
    text(k, R - 235, ty, 120, { bold: strong, size: strong ? 11.5 : 9.5, color: strong ? ink : soft });
    ty = text(v, R - 125, ty, 117, { bold: strong, size: strong ? 11.5 : 9.5, align: "right" }) + 3;
  }
  let ly = startY;
  const leftW = W - 260;
  if (d.kind === "invoice" && d.currency === "INR") ly = text(rupeesInWords(t.total), L, ly, leftW, { color: soft }) + 10;
  if (link) {
    const { size, data } = QRCode.create(link, { errorCorrectionLevel: "M" }).modules, dot = 88 / size;
    // Neighbours are drawn as one bar, so no thin white lines appear between them.
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (data[r * size + c]) { const from = c; while (c + 1 < size && data[r * size + c + 1]) c++; pdf.rect(L + 2 + from * dot, ly + 2 + r * dot, (c - from + 1) * dot, dot + 0.05); }
    pdf.fill("#000");
    text("Scan to pay with any UPI app", L + 102, ly + 6, leftW - 102, { bold: true });
    text(`${d.seller.upiId}\n${m(d.balance)}`, L + 102, ly + 34, leftW - 102, { color: soft });
    ly += 102;
  }
  y = Math.max(ty, ly) + 12;
  const block = (h: string, body: string) => { space(Math.min(200, height(body, W) + 24)); y = text(h, L, y, W, { bold: true }); y = text(body, L, y + 1, W, { color: soft }) + 11; };
  if (d.kind === "invoice" && d.balance > 0 && d.seller.bankDetails) block("Bank transfer", d.seller.bankDetails);
  if (d.kind === "invoice" && d.balance > 0 && d.seller.paymentLink) { space(40); y = text("Pay online", L, y, W, { bold: true }); pdf.font("r").fillColor(accent).text(d.seller.paymentLink, L, y + 1, { width: W, link: d.seller.paymentLink, underline: true }); y = pdf.y + 11; }
  if (d.notes) block("Notes", d.notes);

  const pages = pdf.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    pdf.switchToPage(i);
    pdf.page.margins.bottom = 0;
    text(d.number ?? "Draft, not a valid invoice", L, pdf.page.height - 38, W / 2, { size: 8, color: soft });
    text(`Page ${i + 1} of ${pages.count}`, L + W / 2, pdf.page.height - 38, W / 2, { size: 8, color: soft, align: "right" });
    if (d.status === "void" || d.status === "draft") { pdf.save().rotate(-35, { origin: [pdf.page.width / 2, pdf.page.height / 2] }).opacity(0.08); pdf.font("b").fontSize(120).fillColor("#b3261e").text(d.status === "void" ? "VOID" : "DRAFT", 0, pdf.page.height / 2 - 80, { width: pdf.page.width, align: "center" }); pdf.restore().opacity(1); }
  }
  pdf.end();
  return done;
}
