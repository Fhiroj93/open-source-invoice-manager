import { useMemo, useState } from "react";
import { show, today } from "../../shared/dates";
import { STATES, validGstin } from "../../shared/india";
import { CURRENCIES, format } from "../../shared/money";
import type { Repeat } from "./Editor";
import { api, COUNTRIES, Field, Form, go, Link, Modal, Money, NumberInput, Problem, Select, State, sum, Text, useAction, useApp, useData, type Client, type Item, type Listed } from "./lib";

const FILTERS = { invoice: [["all", "All"], ["draft", "Drafts"], ["open", "Unpaid"], ["overdue", "Overdue"], ["paid", "Paid"]], quote: [["all", "All"], ["draft", "Drafts"], ["sent", "Awaiting reply"], ["accepted", "Accepted"]] } as const;
export function Documents({ kind }: { kind: "invoice" | "quote" }) {
  const { base } = useApp();
  const { data, error, load } = useData<Listed[]>(`${base}/documents?kind=${kind}`);
  const [f, setF] = useState("all"), [q, setQ] = useState(""), [limit, setLimit] = useState(100);
  const rows = useMemo(() => (data ?? []).filter((d) => (f === "all" || d.state === f || (f === "open" && ["awaiting", "part paid", "overdue"].includes(d.state))) && `${d.number ?? "draft"} ${d.clientName} ${d.reference}`.toLowerCase().includes(q.trim().toLowerCase())), [data, f, q]);
  if (error) return <Problem text={error} retry={load} />;
  const word = kind === "quote" ? "quotation" : "invoice";
  return <>
    <div className="head"><h1>{kind === "quote" ? "Quotations" : "Invoices"}</h1><Link className="button primary" to={`/${kind}s/new`}>New {word}</Link></div>
    {data && !data.length ? <div className="empty"><h2>{kind === "quote" ? "Quote first, invoice later" : "Create your first invoice"}</h2><p>{kind === "quote" ? "Clients can accept a quotation from their link. Turn it into an invoice with one click." : "It gets a number only when you issue it, so you can delete drafts freely."}</p><Link className="button primary" to={`/${kind}s/new`}>New {word}</Link></div> : data && <>
      <div className="tools"><div className="seg" role="group" aria-label="Show">{FILTERS[kind].map(([v, t]) => <button key={v} aria-pressed={f === v} onClick={() => setF(v)}>{t}</button>)}</div><input type="search" aria-label="Search" placeholder="Search number or client" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="scroll"><table className="ledger"><thead><tr><th>Number</th><th>Client</th><th>Issued</th><th>{kind === "quote" ? "Valid until" : "Due"}</th><th>Status</th><th className="r">Total</th>{kind === "invoice" && <th className="r">Balance</th>}</tr></thead>
        <tbody>{rows.slice(0, limit).map((d) => <tr key={d.id} onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) go(`/${kind}s/${d.id}`); }}><td><Link to={`/${kind}s/${d.id}`}>{d.number ?? "Draft"}</Link></td><td>{d.clientName}</td><td>{show(d.issueDate)}</td><td>{show(d.dueDate)}</td><td><State s={d.state} /></td><td className="r">{format(d.total, d.currency)}</td>{kind === "invoice" && <td className={d.state === "overdue" ? "r red" : "r"}>{d.status === "draft" || !d.balance ? "" : format(d.balance, d.currency)}</td>}</tr>)}</tbody>
        {rows.length > 0 && <tfoot><tr><td colSpan={5}>{rows.length} {rows.length === 1 ? word : word + "s"}</td><td className="r">{sum(rows.filter((d) => d.status !== "void"), (d: Listed) => d.total)}</td>{kind === "invoice" && <td className="r">{sum(rows.filter((d) => d.status === "sent"), (d: Listed) => d.balance)}</td>}</tr></tfoot>}</table></div>
      {!rows.length && <p className="hint">Nothing matches.</p>}{rows.length > limit && <button onClick={() => setLimit(limit + 200)}>Show more</button>}
    </>}
  </>;
}

export function ClientForm({ client, close, saved }: { client?: Client; close(): void; saved(c: Client): void | Promise<void> }) {
  const { base, business: b, say } = useApp();
  const [c, setC] = useState({ name: "", email: "", phone: "", address: "", country: b.country, state: b.country === "IN" ? b.state : "", taxId: "", currency: "", notes: "", ...client });
  const set = (k: keyof typeof c) => (v: string) => setC((x) => ({ ...x, [k]: v, ...(k === "taxId" && x.country === "IN" && STATES[v.slice(0, 2)] && v.length >= 2 && v.length <= 15 && b.taxSystem === "gst" ? { state: v.slice(0, 2) } : {}) }));
  const india = c.country === "IN", bad = india && c.taxId && c.taxId.length === 15 && !validGstin(c.taxId);
  return <Modal title={client ? "Edit client" : "New client"} close={close}><Form save="Save client" close={close} submit={async () => saved(await api<Client>(`${base}/clients${client ? `/${client.id}` : ""}`, client ? "PUT" : "POST", c))} remove={client && (async () => { await api(`${base}/clients/${client.id}`, "DELETE"); say("Client deleted."); saved(client); })}>
    <Text label="Name" value={c.name} set={set("name")} required /><div className="grid two"><Text label="Email" type="email" value={c.email} set={set("email")} /><Text label="Phone" value={c.phone} set={set("phone")} /></div><Text label="Address" area={3} value={c.address} set={set("address")} />
    <div className="grid two"><Select label="Country" value={c.country} set={set("country")} options={COUNTRIES} />{india && <Select label="State" value={c.state} set={set("state")} options={[["", "Not set"], ...Object.entries(STATES).sort((x, y) => x[1].localeCompare(y[1]))]} hint={b.taxSystem === "gst" ? "Decides between CGST + SGST and IGST" : undefined} />}<Text label={india ? "GSTIN" : "Tax ID"} value={c.taxId} set={set("taxId")} hint={bad ? "This GSTIN has a typing mistake: its check digit is wrong." : undefined} /><Select label="Currency" value={c.currency} set={set("currency")} options={[["", `Same as business (${b.currency})`], ...CURRENCIES.map((x) => [x, x] as [string, string])]} /></div>
    <Text label="Private notes" area={2} value={c.notes} set={set("notes")} /></Form></Modal>;
}
export function Clients() {
  const { base, say } = useApp();
  const { data, error, load } = useData<Client[]>(`${base}/clients`);
  const [edit, setEdit] = useState<Client | "new" | null>(null), [q, setQ] = useState(""), [old, setOld] = useState(false);
  if (error) return <Problem text={error} retry={load} />;
  const rows = (data ?? []).filter((c) => !!c.archived === old && `${c.name} ${c.email}`.toLowerCase().includes(q.toLowerCase()));
  return <><div className="head"><h1>Clients</h1><button className="primary" onClick={() => setEdit("new")}>New client</button></div>
    {data && (data.length ? <><div className="tools"><div className="seg" role="group" aria-label="Show"><button aria-pressed={!old} onClick={() => setOld(false)}>Active</button><button aria-pressed={old} onClick={() => setOld(true)}>Archived</button></div><input type="search" aria-label="Search" placeholder="Search clients" value={q} onChange={(e) => setQ(e.target.value)} /></div><div className="scroll"><table className="ledger"><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Tax ID</th><th /></tr></thead><tbody>{rows.map((c) => <tr key={c.id}><td><button className="text" onClick={() => setEdit(c)}>{c.name}</button></td><td>{c.email}</td><td>{c.phone}</td><td>{c.taxId}</td><td className="r"><Link to={`/invoices/new?client=${c.id}`}>New invoice</Link> <button className="text" onClick={async () => { try { await api(`${base}/clients/${c.id}/archive`, "POST", { archived: !c.archived }); await load(); } catch (e) { say((e as Error).message); } }}>{c.archived ? "Restore" : "Archive"}</button></td></tr>)}</tbody></table></div>{!rows.length && <p className="hint">No clients here.</p>}</> : <div className="empty"><h2>Add someone you work for</h2><p>Their details go on each invoice automatically.</p><button className="primary" onClick={() => setEdit("new")}>New client</button></div>)}
    {edit && <ClientForm client={edit === "new" ? undefined : edit} close={() => setEdit(null)} saved={async () => { setEdit(null); await load(); }} />}</>;
}

export function Items() {
  const { base, business: b } = useApp();
  const { data, error, load } = useData<Item[]>(`${base}/items`);
  const [edit, setEdit] = useState<Partial<Item> | null>(null);
  if (error) return <Problem text={error} retry={load} />;
  const fresh = { name: "", details: "", code: "", unit: "", rate: 0, currency: b.currency, taxRate: b.taxSystem === "gst" ? 1800 : 0 };
  const done = async () => { setEdit(null); await load(); };
  const e = { ...fresh, ...edit };
  return <><div className="head"><h1>Products and services</h1><button className="primary" onClick={() => setEdit(fresh)}>New item</button></div>
    {data && (data.length ? <div className="scroll"><table className="ledger"><thead><tr><th>Name</th><th>Details</th><th>Code</th><th className="r">Tax</th><th className="r">Rate</th></tr></thead><tbody>{data.map((i) => <tr key={i.id}><td><button className="text" onClick={() => setEdit(i)}>{i.name}</button></td><td>{i.details}</td><td>{i.code}</td><td className="r">{i.taxRate / 100}%</td><td className="r">{format(i.rate, i.currency)}{i.unit && ` / ${i.unit}`}</td></tr>)}</tbody></table></div> : <div className="empty"><h2>Save what you sell</h2><p>Start typing its name on an invoice and the rate, code and tax fill in.</p><button className="primary" onClick={() => setEdit(fresh)}>New item</button></div>)}
    {edit && <Modal title={edit.id ? "Edit item" : "New item"} close={() => setEdit(null)}><Form save="Save item" close={() => setEdit(null)} submit={async () => { await api(`${base}/items${edit.id ? `/${edit.id}` : ""}`, edit.id ? "PUT" : "POST", e); await done(); }} remove={edit.id ? async () => { await api(`${base}/items/${edit.id}`, "DELETE"); await done(); } : undefined}>
      <Text label="Name" value={e.name} set={(name) => setEdit({ ...e, name })} required /><Text label="Details" value={e.details} set={(details) => setEdit({ ...e, details })} /><div className="grid two"><Money label="Rate" value={e.rate} set={(rate) => setEdit({ ...e, rate })} currency={e.currency} /><Select label="Currency" value={e.currency} set={(currency) => setEdit({ ...e, currency })} options={CURRENCIES.map((c) => [c, c])} /><Text label="Unit" value={e.unit} set={(unit) => setEdit({ ...e, unit })} placeholder="hour" /><Text label="HSN/SAC or code" value={e.code} set={(code) => setEdit({ ...e, code })} /><Field label="Tax %">{(id) => <NumberInput id={id} scale={100} value={e.taxRate} set={(taxRate) => setEdit({ ...e, taxRate })} />}</Field></div></Form></Modal>}</>;
}

interface Expense { id?: number; date: string; vendor: string; category: string; amount: number; tax: number; currency: string; note: string }
const CATEGORIES = ["Software", "Hosting", "Equipment", "Travel", "Office", "Marketing", "Contractors", "Fees", "Training", "Other"];
export function Expenses() {
  const { base, business: b } = useApp();
  const { data, error, load } = useData<(Expense & { id: number })[]>(`${base}/expenses`);
  const [e, setE] = useState<Expense | null>(null);
  if (error) return <Problem text={error} retry={load} />;
  const fresh = { date: today(), vendor: "", category: "Software", amount: 0, tax: 0, currency: b.currency, note: "" };
  const done = async () => { setE(null); await load(); };
  return <><div className="head"><h1>Expenses</h1><button className="primary" onClick={() => setE(fresh)}>New expense</button></div>
    {data && (data.length ? <div className="scroll"><table className="ledger"><thead><tr><th>Date</th><th>Vendor</th><th>Category</th><th>Note</th><th className="r">Tax included</th><th className="r">Amount</th></tr></thead><tbody>{data.map((x) => <tr key={x.id}><td>{show(x.date)}</td><td><button className="text" onClick={() => setE(x)}>{x.vendor}</button></td><td>{x.category}</td><td>{x.note}</td><td className="r">{x.tax ? format(x.tax, x.currency) : ""}</td><td className="r">{format(x.amount, x.currency)}</td></tr>)}</tbody></table></div> : <div className="empty"><h2>Record what you spend</h2><p>Reports then show what you really keep, and the tax you paid.</p><button className="primary" onClick={() => setE(fresh)}>New expense</button></div>)}
    {e && <Modal title={e.id ? "Edit expense" : "New expense"} close={() => setE(null)}><Form save="Save expense" close={() => setE(null)} submit={async () => { await api(`${base}/expenses${e.id ? `/${e.id}` : ""}`, e.id ? "PUT" : "POST", e); await done(); }} remove={e.id ? async () => { await api(`${base}/expenses/${e.id}`, "DELETE"); await done(); } : undefined}>
      <div className="grid two"><Text label="Paid to" value={e.vendor} set={(vendor) => setE({ ...e, vendor })} required /><Text label="Date" type="date" value={e.date} set={(date) => setE({ ...e, date })} /><Money label="Amount, with tax" value={e.amount} set={(amount) => setE({ ...e, amount })} currency={e.currency} /><Money label="Tax included" value={e.tax} set={(tax) => setE({ ...e, tax })} currency={e.currency} /><Select label="Category" value={e.category} set={(category) => setE({ ...e, category })} options={[...new Set([...CATEGORIES, e.category])].map((c) => [c, c])} /><Select label="Currency" value={e.currency} set={(currency) => setE({ ...e, currency })} options={CURRENCIES.map((c) => [c, c])} /></div><Text label="Note" value={e.note} set={(note) => setE({ ...e, note })} /></Form></Modal>}</>;
}

export function Recurring({ edit }: { edit(r: Repeat): void }) {
  const { base, say } = useApp();
  const { data, error, load } = useData<(Repeat & { clientName: string })[]>(`${base}/recurring`);
  const [sure, setSure] = useState(0);
  const a = useAction();
  if (error) return <Problem text={error} retry={load} />;
  const every = { weekly: "Every week", monthly: "Every month", quarterly: "Every three months", yearly: "Every year" };
  return <><div className="head"><h1>Repeating invoices</h1><Link className="button primary" to="/recurring/new">New repeating invoice</Link></div>{a.error && <p className="error" role="alert">{a.error.message}</p>}
    {data && (data.length ? <div className="scroll"><table className="ledger"><thead><tr><th>Name</th><th>Client</th><th>Repeats</th><th>Next invoice</th><th /></tr></thead><tbody>{data.map((r) => <tr key={r.id}><td><button className="text" onClick={() => edit(r)}>{r.name}</button></td><td>{r.clientName}</td><td>{every[r.frequency]}{r.autoEmail && ", emailed"}</td><td>{r.active ? show(r.nextDate) : <span className="state quiet">Stopped</span>}</td><td className="r"><button className="text" disabled={a.busy} onClick={() => a.run(async () => { const { template, ...rest } = r; await api(`${base}/recurring/${r.id}`, "PUT", { ...template, ...rest, active: !r.active }); await load(); say(r.active ? "Paused." : "Started again."); })}>{r.active ? "Pause" : "Start"}</button><button className="text" disabled={a.busy} onClick={() => (sure === r.id ? a.run(async () => { await api(`${base}/recurring/${r.id}`, "DELETE"); await load(); }) : setSure(r.id))}>{sure === r.id ? "Really delete?" : "Delete"}</button></td></tr>)}</tbody></table></div> : <div className="empty"><h2>Bill retainers without thinking about it</h2><p>Invoices are created and numbered on their date, even if the server was off that day.</p><Link className="button primary" to="/recurring/new">New repeating invoice</Link></div>)}</>;
}
