import { show } from "../../shared/dates";
import { STATES } from "../../shared/india";
import { format } from "../../shared/money";
import type { Doc } from "./lib";

type Shown = Pick<Doc, "kind" | "number" | "state" | "seller" | "client" | "issueDate" | "dueDate" | "currency" | "lines" | "totals" | "discountType" | "discountValue" | "taxMode" | "notes" | "reference" | "paid" | "balance">;
/** On-screen version of the document. The PDF is made separately on the server. */
export default function Sheet({ d }: { d: Shown }) {
  const m = (n: number) => format(n, d.currency), t = d.totals, taxed = d.taxMode !== "none";
  const place = (p: Shown["client"]) => <>{p.address && <span className="pre">{p.address}</span>}{p.country === "IN" && p.state && <span>{STATES[p.state]} ({p.state})</span>}{p.taxId && <span>{p.country === "IN" ? "GSTIN" : "Tax ID"}: {p.taxId}</span>}{p.email && <span>{p.email}</span>}</>;
  return (
    <article className="sheet" style={{ ["--accent" as string]: d.seller.accent }}>
      <header><div className="who">{d.seller.logo && <img src={d.seller.logo} alt="" />}<strong>{d.seller.name || "Your business"}</strong>{place(d.seller)}</div>
        <div className="what"><h2>{d.kind === "quote" ? "Quotation" : d.seller.taxSystem === "gst" && d.seller.taxId ? "Tax invoice" : "Invoice"}</h2><b>{d.number ?? "Draft"}</b><dl><dt>Issued</dt><dd>{show(d.issueDate)}</dd><dt>{d.kind === "quote" ? "Valid until" : "Due"}</dt><dd>{show(d.dueDate)}</dd>{d.reference && <><dt>Reference</dt><dd>{d.reference}</dd></>}</dl></div></header>
      <div className="who to"><span>{d.kind === "quote" ? "Prepared for" : "Bill to"}</span><strong>{d.client.name}</strong>{place(d.client)}</div>
      <div className="scroll"><table><thead><tr><th>Description</th><th className="r">Qty</th><th className="r">Rate</th>{taxed && <th className="r">Tax</th>}<th className="r">Amount</th></tr></thead>
        <tbody>{d.lines.map((l, i) => <tr key={i}><td>{l.description}{l.details && <small className="pre">{l.details}</small>}{l.code && <small>HSN/SAC {l.code}</small>}</td><td className="r">{l.quantity / 1000} {l.unit}</td><td className="r">{m(l.rate)}</td>{taxed && <td className="r">{l.taxRate / 100}%</td>}<td className="r">{m(t.lineTotals[i])}</td></tr>)}</tbody></table></div>
      <dl className="totals"><dt>Subtotal</dt><dd>{m(t.subtotal)}</dd>{t.discount > 0 && <><dt>Discount{d.discountType === "percent" && ` (${d.discountValue / 100}%)`}</dt><dd>-{m(t.discount)}</dd></>}{t.taxes.map((x) => <div key={x.label + x.rate}><dt>{x.label} {x.rate / 100}%</dt><dd>{m(x.amount)}</dd></div>)}{t.rounding !== 0 && <><dt>Rounding</dt><dd>{m(t.rounding)}</dd></>}<dt className="big">Total</dt><dd className="big">{m(t.total)}</dd>{d.paid > 0 && <><dt>Paid</dt><dd>-{m(d.paid)}</dd><dt className="big">Balance due</dt><dd className="big">{m(d.balance)}</dd></>}</dl>
      {d.kind === "invoice" && d.balance > 0 && d.seller.bankDetails && <section><h3>Bank transfer</h3><p className="pre">{d.seller.bankDetails}</p></section>}
      {d.notes && <section><h3>Notes</h3><p className="pre">{d.notes}</p></section>}
    </article>
  );
}
