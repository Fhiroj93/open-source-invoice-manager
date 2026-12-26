import { useState } from "react";
import type { report } from "../../server/reports";
import { addMonths, daysBetween, today } from "../../shared/dates";
import { format } from "../../shared/money";
import { api, Link, Modal, Problem, Select, State, Text, useApp, useData, type FullDoc, type Listed } from "./lib";
import { messageFor } from "./Document";

type Report = ReturnType<typeof report> & { currencies: string[] };
const monthName = (m: string) => new Date(m + "-02").toLocaleDateString("en", { month: "short" });
export function yearRange(fyStart: number, back = 0): [string, string] { const t = today(), y = Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) < fyStart ? 1 : 0) - back, from = `${y}-${String(fyStart).padStart(2, "0")}-01`; const end = new Date(addMonths(from, 12) + "T00:00:00Z"); end.setUTCDate(0); return [from, end.toISOString().slice(0, 10)]; }

function Bars({ r }: { r: Report }) {
  const max = Math.max(1, ...r.months.flatMap((m) => [m.invoiced, m.received])), step = 700 / Math.max(1, r.months.length), w = Math.min(22, step * 0.32), short = (n: number) => format(n, r.currency).replace(/\.\d+$/, "");
  return <figure className="chart"><svg viewBox="0 0 700 210" role="img" aria-label={`Invoiced and received by month. The highest month is ${short(max)}.`}>
    {[0, 0.5, 1].map((g) => <g key={g}><line x1="0" x2="700" y1={170 - g * 140} y2={170 - g * 140} className="gridline" /><text x="0" y={165 - g * 140}>{g ? short(max * g) : ""}</text></g>)}
    {r.months.map((m, i) => { const x = i * step + step / 2; return <g key={m.month}><rect className="inv" x={x - w - 1} width={w} y={170 - (m.invoiced / max) * 140} height={(m.invoiced / max) * 140}><title>{monthName(m.month)} invoiced {format(m.invoiced, r.currency)}</title></rect><rect className="rec" x={x + 1} width={w} y={170 - (m.received / max) * 140} height={(m.received / max) * 140}><title>{monthName(m.month)} received {format(m.received, r.currency)}</title></rect>{(r.months.length < 14 || i % 3 === 0) && <text x={x} y="190" textAnchor="middle">{monthName(m.month)}</text>}</g>; })}
  </svg><figcaption><span className="key inv" />Invoiced <span className="key rec" />Received</figcaption></figure>;
}

export function Home() {
  const { base, business: b, session, say } = useApp();
  const [from, to] = [addMonths(today().slice(0, 7) + "-01", -11), today()];
  const r = useData<Report>(`${base}/report?from=${from}&to=${to}`), docs = useData<Listed[]>(`${base}/documents?kind=invoice`);
  const [remind, setRemind] = useState("");
  if (r.error) return <Problem text={r.error} retry={r.load} />;
  if (!r.data || !docs.data) return null;
  const d = r.data, m = (n: number) => format(n, b.currency), late = docs.data.filter((x) => x.state === "overdue").sort((x, y) => x.dueDate.localeCompare(y.dueDate)), soon = docs.data.filter((x) => ["awaiting", "part paid"].includes(x.state)).sort((x, y) => x.dueDate.localeCompare(y.dueDate)).slice(0, 5);
  const copy = async (id: number) => { try { const x = await api<FullDoc>(`${base}/documents/${id}`), t = messageFor(session.online, x, true).message; try { await navigator.clipboard.writeText(t); say("Reminder copied. Paste it anywhere."); } catch { setRemind(t); } } catch (e) { say((e as Error).message); } };
  return <>
    <div className="head"><h1>{session.user?.name ? `Hello ${session.user.name.split(" ")[0]}` : "Home"}</h1><Link className="button primary" to="/invoices/new">New invoice</Link></div>
    {!docs.data.length ? <div className="empty"><h2>Your books are empty</h2><p>Create an invoice and this page will show who owes you and what came in.</p><Link className="button primary" to="/invoices/new">New invoice</Link></div> : <>
      <p className="owed">You are owed <strong>{m(d.outstanding)}</strong>{d.overdue > 0 ? <>, and <strong className="red">{m(d.overdue)}</strong> of it is late.</> : d.outstanding ? ". Nothing is late." : ". Everyone has paid."}</p>
      <div className="split even"><section><h2>Follow up</h2>{late.length ? <ul className="rows">{late.slice(0, 8).map((x) => <li key={x.id}><span><Link to={`/invoices/${x.id}`}>{x.clientName}</Link><small>{x.number}, {daysBetween(x.dueDate, today())} days late</small></span><b className="red">{format(x.balance, x.currency)}</b><button className="text" onClick={() => copy(x.id)}>Copy reminder</button></li>)}</ul> : <p className="hint">No late invoices.</p>}</section>
        <section><h2>Due next</h2>{soon.length ? <ul className="rows">{soon.map((x) => <li key={x.id}><span><Link to={`/invoices/${x.id}`}>{x.clientName}</Link><small>{x.number}, due in {daysBetween(today(), x.dueDate)} days</small></span><b>{format(x.balance, x.currency)}</b><State s={x.state} /></li>)}</ul> : <p className="hint">Nothing is waiting to be paid.</p>}</section></div>
      <section><h2>Last 12 months</h2><Bars r={d} />{d.currencies.length > 1 && <p className="hint">Showing {b.currency} only. Reports has your other currencies.</p>}</section></>}
    {remind && <Modal title="Reminder" close={() => setRemind("")}><Text label="Copy this message" area={9} value={remind} set={setRemind} /><div className="acts"><button onClick={() => setRemind("")}>Close</button></div></Modal>}
  </>;
}

export function Reports() {
  const { base, business: b } = useApp();
  const [[from, to], setRange] = useState(() => yearRange(b.fyStart)), [currency, setCurrency] = useState(b.currency);
  const { data: d, error, load } = useData<Report>(`${base}/report?from=${from}&to=${to}&currency=${currency}`);
  const m = (n: number) => format(n, currency), month = today().slice(0, 7) + "-01", prev = addMonths(month, -1);
  const lastDay = (first: string) => { const x = new Date(addMonths(first, 1) + "T00:00:00Z"); x.setUTCDate(0); return x.toISOString().slice(0, 10); };
  const table = (title: string, rows: { name: string; amount: number }[], none: string) => <section><h2>{title}</h2>{rows.some((x) => x.amount) ? <table className="ledger"><tbody>{rows.map((x) => <tr key={x.name}><td>{x.name}</td><td className="r">{m(x.amount)}</td></tr>)}</tbody></table> : <p className="hint">{none}</p>}</section>;
  return <>
    <div className="head"><h1>Reports</h1><div className="acts"><a className="button" href={`/api${base}/export/invoices?from=${from}&to=${to}`}>Invoices CSV</a><a className="button" href={`/api${base}/export/expenses?from=${from}&to=${to}`}>Expenses CSV</a></div></div>
    <div className="tools"><div className="seg" role="group" aria-label="Period">{([["This month", [month, lastDay(month)]], ["Last month", [prev, lastDay(prev)]], ["This year", yearRange(b.fyStart)], ["Last year", yearRange(b.fyStart, 1)]] as [string, [string, string]][]).map(([t, r]) => <button key={t} aria-pressed={from === r[0] && to === r[1]} onClick={() => setRange(r)}>{t}</button>)}</div><input type="date" aria-label="From" value={from} onChange={(e) => e.target.value && setRange([e.target.value, to])} /><input type="date" aria-label="To" value={to} onChange={(e) => e.target.value && setRange([from, e.target.value])} />{d && d.currencies.length > 1 && <Select label="Currency" value={currency} set={setCurrency} options={d.currencies.map((c) => [c, c])} />}</div>
    {error ? <Problem text={error} retry={load} /> : d && <>
      <dl className="figures"><div><dt>Invoiced</dt><dd>{m(d.invoiced)}</dd></div><div><dt>Received</dt><dd>{m(d.received)}</dd></div><div><dt>Spent</dt><dd>{m(d.spent)}</dd></div><div><dt>Received less spent</dt><dd className={d.received < d.spent ? "red" : ""}>{m(d.received - d.spent)}</dd></div></dl>
      {d.months.length > 1 && <Bars r={d} />}
      <section><h2>Tax on invoices issued</h2>{d.taxes.length ? <table className="ledger"><thead><tr><th>Tax</th><th className="r">Taxable amount</th><th className="r">Tax</th></tr></thead><tbody>{d.taxes.map((t) => <tr key={t.label + t.rate}><td>{t.label} {t.rate / 100}%</td><td className="r">{m(t.taxable)}</td><td className="r">{m(t.amount)}</td></tr>)}</tbody><tfoot><tr><td colSpan={2}>Total</td><td className="r">{m(d.taxes.reduce((n, t) => n + t.amount, 0))}</td></tr></tfoot></table> : <p className="hint">No tax in this period.</p>}{d.expenseTax > 0 && <p>Tax included in your expenses: {m(d.expenseTax)}. Ask your accountant how much you can claim back.</p>}</section>
      <div className="split even">{table("Unpaid today, by age", d.aging, "Nothing is unpaid.")}{table("Top clients", d.clients, "No invoices in this period.")}{table("Spending by category", d.categories, "No expenses in this period.")}</div></>}
  </>;
}
