import { useMemo, useState } from "react";
import { calculate, type TaxMode } from "../../shared/calc";
import { addDays, today, type Frequency } from "../../shared/dates";
import { CURRENCIES, digits, format } from "../../shared/money";
import { api, Check, Field, go, NumberInput, Problem, Select, Text, useAction, useApp, useData, type Client, type FullDoc, type Item } from "./lib";
import { ClientForm } from "./Lists";

interface Draft { key: number; description: string; details: string; code: string; unit: string; quantity: number; rate: number; taxRate: number }
let key = 1;
const blank = (taxRate = 0): Draft => ({ key: key++, description: "", details: "", code: "", unit: "", quantity: 1000, rate: 0, taxRate });
export interface Repeat { id: number; name: string; frequency: Frequency; nextDate: string; endDate: string | null; autoEmail: boolean; active: boolean; clientId: number; template: { currency: string; lines: Omit<Draft, "key">[]; discountType: "none" | "percent" | "amount"; discountValue: number; pricesIncludeTax: boolean; notes: string; reference: string } }

export default function Editor({ kind, id, repeat }: { kind: "invoice" | "quote" | "recurring"; id?: number; repeat?: Repeat }) {
  const { base } = useApp();
  const clients = useData<Client[]>(`${base}/clients`), items = useData<Item[]>(`${base}/items`), doc = useData<FullDoc | { none: true }>(id && kind !== "recurring" ? `${base}/documents/${id}` : `${base}`);
  const err = clients.error || items.error || doc.error;
  if (err) return <Problem text={err} retry={() => { clients.load(); items.load(); doc.load(); }} />;
  if (!clients.data || !items.data || !doc.data) return null;
  return <Inner kind={kind} doc={id && kind !== "recurring" ? (doc.data as FullDoc) : undefined} repeat={repeat} clients={clients.data} items={items.data} reload={clients.load} />;
}

function Inner({ kind, doc, repeat, clients, items, reload }: { kind: "invoice" | "quote" | "recurring"; doc?: FullDoc; repeat?: Repeat; clients: Client[]; items: Item[]; reload(): Promise<void> }) {
  const { business: b, base, say, session } = useApp();
  const src = doc ?? (repeat && { ...repeat.template, clientId: repeat.clientId });
  const taxed = b.taxSystem !== "none", rate = b.taxSystem === "gst" ? 1800 : 0;
  const [clientId, setClient] = useState(src?.clientId ?? (Number(new URLSearchParams(location.search).get("client")) || 0));
  const [currency, setCurrency] = useState(src?.currency ?? (clients.find((c) => c.id === clientId)?.currency || b.currency));
  const [issueDate, setIssue] = useState(doc?.issueDate ?? today());
  const [dueDate, setDue] = useState(doc?.dueDate ?? addDays(today(), b.termsDays));
  const [reference, setReference] = useState(src?.reference ?? "");
  const [lines, setLines] = useState<Draft[]>(src?.lines.map((l) => ({ ...blank(), ...l, key: key++ })) ?? [blank(rate)]);
  const [discountType, setDiscountType] = useState(src?.discountType ?? "none");
  const [discountValue, setDiscountValue] = useState(src?.discountValue ?? 0);
  const [incl, setIncl] = useState(src?.pricesIncludeTax ?? false);
  const [notes, setNotes] = useState(src?.notes ?? b.notes);
  const [name, setName] = useState(repeat?.name ?? ""), [frequency, setFrequency] = useState<Frequency>(repeat?.frequency ?? "monthly"), [nextDate, setNext] = useState(repeat?.nextDate ?? today()), [endDate, setEnd] = useState(repeat?.endDate ?? ""), [autoEmail, setAuto] = useState(repeat?.autoEmail ?? false);
  const [adding, setAdding] = useState(false);
  const a = useAction();

  const client = clients.find((c) => c.id === clientId);
  const taxMode: TaxMode = !taxed ? "none" : b.taxSystem === "gst" && (!client || (client.country === "IN" && (!client.state || client.state === b.state))) ? "split" : "single";
  const totals = useMemo(() => calculate({ lines, discountType, discountValue, taxMode, taxLabel: b.taxSystem === "gst" ? "IGST" : "VAT", pricesIncludeTax: incl, roundTotal: !!b.roundTotal && digits(currency) > 0, minorDigits: digits(currency) }), [lines, discountType, discountValue, taxMode, incl, b, currency]);
  const patch = (k: number, p: Partial<Draft>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const describe = (l: Draft, text: string) => { const it = items.find((i) => i.name === text && i.currency === currency); patch(l.key, it && !l.rate ? { description: it.name, details: it.details, code: it.code, unit: it.unit, rate: it.rate, taxRate: taxed ? it.taxRate : 0 } : { description: text }); };
  const pick = (cid: number) => { setClient(cid); const c = clients.find((x) => x.id === cid); if (c?.currency && !doc && lines.every((l) => !l.rate)) setCurrency(c.currency); };
  const thing = kind === "quote" ? "quotation" : "invoice";
  const m = (n: number) => format(n, currency);

  const save = (issue: boolean) => a.run(async () => {
    const common = { clientId: clientId || undefined, currency, lines: lines.filter((l) => l.description.trim() || l.rate).map(({ key: _key, ...l }) => l), discountType, discountValue, pricesIncludeTax: incl, notes, reference };
    if (kind === "recurring") {
      await api(`${base}/recurring${repeat ? `/${repeat.id}` : ""}`, repeat ? "PUT" : "POST", { ...common, name, frequency, nextDate, endDate: endDate || null, autoEmail, active: repeat?.active ?? true });
      say("Repeating invoice saved."); go("/recurring"); return;
    }
    let d = await api<FullDoc>(`${base}/documents${doc ? `/${doc.id}` : ""}`, doc ? "PUT" : "POST", { ...common, kind, issueDate, dueDate });
    if (issue) d = await api<FullDoc>(`${base}/documents/${d.id}/issue`, "POST");
    say(issue ? `${d.number} is ready to send.` : "Saved."); go(`/${kind}s/${d.id}`, true);
  });

  return (
    <form className="editor" onSubmit={(e) => { e.preventDefault(); save(kind !== "recurring" && (!doc || doc.status === "draft")); }}>
      <h1>{kind === "recurring" ? (repeat ? "Edit repeating invoice" : "New repeating invoice") : doc ? `Edit ${doc.number ?? "draft"}` : `New ${thing}`}</h1>
      <div className="grid">
        <Field label="Client">{(fid) => <div className="join"><select id={fid} value={clientId || ""} onChange={(e) => pick(Number(e.target.value))}><option value="" disabled>Choose a client</option>{clients.filter((c) => !c.archived || c.id === clientId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><button type="button" onClick={() => setAdding(true)}>New client</button></div>}</Field>
        {kind === "recurring" ? <>
          <Text label="Name for this schedule" value={name} set={setName} placeholder="Monthly retainer" />
          <Select label="Repeats" value={frequency} set={(v) => setFrequency(v as Frequency)} options={[["weekly", "Every week"], ["monthly", "Every month"], ["quarterly", "Every three months"], ["yearly", "Every year"]]} />
          <Text label="Next invoice" type="date" value={nextDate} set={setNext} /><Text label="Last date (optional)" type="date" value={endDate} set={setEnd} />
        </> : <><Text label="Issue date" type="date" value={issueDate} set={(v) => { setIssue(v); if (v && !doc) setDue(addDays(v, b.termsDays)); }} /><Text label={kind === "quote" ? "Valid until" : "Due date"} type="date" value={dueDate} set={setDue} /></>}
        <Select label="Currency" value={currency} set={setCurrency} options={CURRENCIES.map((c) => [c, c])} />
        <Text label="Reference (optional)" value={reference} set={setReference} placeholder="Purchase order number" />
      </div>
      <datalist id="items">{items.filter((i) => i.currency === currency).map((i) => <option key={i.id} value={i.name}>{m(i.rate)}</option>)}</datalist>
      <div className="lines" data-taxed={taxed}>
        <div className="lhead" aria-hidden="true"><span>Description</span>{taxed && <span>{b.taxSystem === "gst" ? "HSN/SAC" : "Code"}</span>}<span className="r">Quantity</span><span className="r">Rate</span>{taxed && <span className="r">Tax %</span>}<span className="r">Amount</span><span /></div>
        {lines.map((l, i) => (
          <div className="line" key={l.key}>
            <div><input aria-label={`Line ${i + 1} description`} list="items" value={l.description} placeholder="What did you do or sell?" onChange={(e) => describe(l, e.target.value)} /><input aria-label={`Line ${i + 1} details`} className="sub" value={l.details} placeholder="More details (optional)" onChange={(e) => patch(l.key, { details: e.target.value })} /></div>
            {taxed && <div className="cell"><span aria-hidden="true">{b.taxSystem === "gst" ? "HSN/SAC" : "Code"}</span><input aria-label={`Line ${i + 1} code`} value={l.code} onChange={(e) => patch(l.key, { code: e.target.value })} /></div>}
            <div className="cell"><span aria-hidden="true">Quantity</span><NumberInput label={`Line ${i + 1} quantity`} value={l.quantity} scale={1000} set={(v) => patch(l.key, { quantity: v })} /></div>
            <div className="cell"><span aria-hidden="true">Rate</span><NumberInput key={currency} label={`Line ${i + 1} rate`} value={l.rate} currency={currency} set={(v) => patch(l.key, { rate: v })} /></div>
            {taxed && <div className="cell"><span aria-hidden="true">Tax %</span><NumberInput label={`Line ${i + 1} tax percent`} value={l.taxRate} scale={100} set={(v) => patch(l.key, { taxRate: v })} /></div>}
            <output>{m(totals.lineTotals[i])}</output>
            <button type="button" className="text" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>Remove</button>
          </div>))}
        <button type="button" onClick={() => setLines([...lines, blank(lines.at(-1)?.taxRate ?? rate)])}>Add line</button>
      </div>
      <div className="foot">
        <div><Text label="Notes" area={4} value={notes} set={setNotes} placeholder="Payment terms, thanks, or anything else" />{kind === "recurring" && <><Check label="Email it to the client automatically" value={autoEmail} set={setAuto} />{autoEmail && !session.mail && <p className="hint">Email isn&rsquo;t set up on this server yet, so invoices will be created but not sent.</p>}</>}{taxed && <Check label="Prices already include tax" value={incl} set={setIncl} />}</div>
        <div>
          <div className="join discount"><Select label="Discount" value={discountType} set={(v) => { setDiscountType(v as typeof discountType); setDiscountValue(0); }} options={[["none", "None"], ["percent", "Percent"], ["amount", "Amount"]]} />{discountType !== "none" && <NumberInput key={discountType + currency} label="Discount value" value={discountValue} set={setDiscountValue} {...(discountType === "percent" ? { scale: 100 } : { currency })} />}</div>
          <dl className="totals"><dt>Subtotal</dt><dd>{m(totals.subtotal)}</dd>{totals.discount > 0 && <><dt>Discount</dt><dd>-{m(totals.discount)}</dd></>}{totals.taxes.map((t) => <div key={t.label + t.rate}><dt>{t.label} {t.rate / 100}%</dt><dd>{m(t.amount)}</dd></div>)}{totals.rounding !== 0 && <><dt>Rounding</dt><dd>{m(totals.rounding)}</dd></>}<dt className="big">Total</dt><dd className="big">{m(totals.total)}</dd></dl>
        </div>
      </div>
      {a.error && <p className="error" role="alert">{a.error.message}</p>}
      <div className="acts">{kind === "recurring" || (doc && doc.status !== "draft") ? <button className="primary" disabled={a.busy}>Save changes</button> : <><button className="primary" disabled={a.busy}>Save and issue</button><button type="button" disabled={a.busy} onClick={() => save(false)}>Save draft</button></>}<button type="button" className="text" onClick={() => history.back()}>Cancel</button></div>
      {adding && <ClientForm close={() => setAdding(false)} saved={async (c) => { await reload(); setAdding(false); setClient(c.id); if (c.currency) setCurrency(c.currency); }} />}
    </form>
  );
}
