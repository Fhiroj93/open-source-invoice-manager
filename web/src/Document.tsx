import { useState } from "react";
import { daysBetween, show, today } from "../../shared/dates";
import { format } from "../../shared/money";
import { api, Form, go, Link, Modal, Money, Problem, Select, State, Text, useAction, useApp, useData, type FullDoc } from "./lib";
import Sheet from "./Sheet";

export function messageFor(online: boolean, d: Pick<FullDoc, "number" | "kind" | "dueDate" | "state" | "currency" | "balance" | "total" | "shareToken"> & { client: { name: string }; seller: { name: string } }, remind: boolean) {
  const link = `${location.origin}/i/${d.shareToken}`, amount = format(d.kind === "quote" ? d.total : d.balance, d.currency), late = daysBetween(d.dueDate, today());
  let body = d.kind === "quote" ? `Here is quotation ${d.number} for ${amount}. It is valid until ${show(d.dueDate)}. You can read and accept it here:\n${link}`
    : remind ? `${late > 0 ? `Invoice ${d.number} for ${amount} was due on ${show(d.dueDate)} and is still open on our side.` : `This is a reminder that invoice ${d.number} for ${amount} is due on ${show(d.dueDate)}.`} You can view and pay it here:\n${link}\n\nIf you have already paid, please ignore this message.`
      : `Here is invoice ${d.number} for ${amount}, due on ${show(d.dueDate)}. You can view and download it here:\n${link}`;
  // Without a server there is no link that a client could open, so the PDF goes along instead.
  if (online) body = body.replace(/:\n\S+\/i\/\S+/, ".").replace(/ You can (?:read and accept it|view and pay it|view and download it) here\./, " The PDF is attached.");
  return { subject: remind ? `Reminder: invoice ${d.number} from ${d.seller.name}` : `${d.kind === "quote" ? "Quotation" : "Invoice"} ${d.number} from ${d.seller.name}`, message: `Hello ${d.client.name},\n\n${body}\n\nThank you,\n${d.seller.name}` };
}

export default function DocumentView({ id }: { id: number }) {
  const { base, say } = useApp();
  const { data: d, setData, error, load } = useData<FullDoc>(`${base}/documents/${id}`);
  const [open, setOpen] = useState<"" | "pay" | "send" | "remind">("");
  const [sure, setSure] = useState("");
  const a = useAction();
  if (error) return <Problem text={error} retry={load} />;
  if (!d) return null;
  const at = `${base}/documents/${d.id}`, quote = d.kind === "quote", thing = quote ? "quotation" : "invoice";
  const post = (path: string, body: unknown, done: string) => a.run(async () => { setData(await api<FullDoc>(at + path, "POST", body)); say(done); setSure(""); });
  const fork = (path: string, done: string) => a.run(async () => { const n = await api<FullDoc>(at + path, "POST"); say(done); go(`/${n.kind}s/${n.id}`); });
  const live = d.status === "sent";
  return (
    <div className="docview">
      <div className="head"><div><h1>{d.number ?? `Draft ${thing}`}</h1><p><State s={d.state} /> {d.client.name}{!quote && d.balance > 0 && live && <>, {format(d.balance, d.currency)} due {show(d.dueDate)}</>}</p></div>
        <div className="acts">
          {d.status === "draft" && <button className="primary" disabled={a.busy} onClick={() => post("/issue", {}, "Issued. You can send it now.")}>Issue {thing}</button>}
          {live && <button className={d.viewedAt || d.payments.length ? "" : "primary"} onClick={() => setOpen("send")}>Send</button>}
          {live && !quote && d.balance > 0 && <button className={d.viewedAt || d.payments.length ? "primary" : ""} onClick={() => setOpen("pay")}>Record payment</button>}
          {live && !quote && d.balance > 0 && <button onClick={() => setOpen("remind")}>Remind</button>}
          {quote && !d.convertedTo && d.status !== "draft" && <button className={d.status === "accepted" ? "primary" : ""} disabled={a.busy} onClick={() => fork("/convert", "Invoice draft created.")}>Turn into invoice</button>}
          <a className="button" href={`/api${at}/pdf?download=1`}>Download PDF</a>
        </div></div>
      {a.error && <p className="error" role="alert">{a.error.message}</p>}
      {d.convertedTo && <p className="hint">This became <Link to={`/invoices/${d.convertedTo}`}>{d.convertedNumber ?? "a draft invoice"}</Link>.</p>}
      <div className="split">
        <Sheet d={d} />
        <aside>
          {!quote && d.payments.length > 0 && <section><h2>Payments</h2><ul className="rows">{d.payments.map((p) => <li key={p.id}><span>{show(p.date)}<small>{[p.method, p.reference].filter(Boolean).join(", ")}</small></span><b>{format(p.amount, d.currency)}</b><button className="text" onClick={() => (sure === `p${p.id}` ? a.run(async () => { setData(await api<FullDoc>(`${at}/payments/${p.id}`, "DELETE")); say("Payment removed."); setSure(""); }) : setSure(`p${p.id}`))}>{sure === `p${p.id}` ? "Really remove?" : "Remove"}</button></li>)}</ul></section>}
          <section><h2>More</h2><div className="stack">
            {d.status !== "void" && !d.convertedTo && <Link className="button" to={`/${d.kind}s/${d.id}/edit`}>Edit</Link>}
            <button disabled={a.busy} onClick={() => fork("/duplicate", "Copied as a new draft.")}>Copy as new draft</button>
            {quote && live && <><button disabled={a.busy} onClick={() => post("/status", { status: "accepted" }, "Marked as accepted.")}>Mark accepted</button><button disabled={a.busy} onClick={() => post("/status", { status: "declined" }, "Marked as declined.")}>Mark declined</button></>}
            {quote && (d.status === "declined" || d.status === "accepted") && !d.convertedTo && <button disabled={a.busy} onClick={() => post("/status", { status: "sent" }, "Reopened.")}>Reopen</button>}
            {d.status === "draft" && <button className={sure === "del" ? "danger" : ""} disabled={a.busy} onClick={() => (sure === "del" ? a.run(async () => { await api(at, "DELETE"); say("Draft deleted."); go(`/${d.kind}s`, true); }) : setSure("del"))}>{sure === "del" ? "Yes, delete this draft" : "Delete draft"}</button>}
            {!quote && live && d.paid === 0 && <button className={sure === "void" ? "danger" : ""} disabled={a.busy} onClick={() => (sure === "void" ? post("/status", { status: "void" }, "Invoice voided.") : setSure("void"))}>{sure === "void" ? "Yes, void it for good" : "Void invoice"}</button>}
          </div></section>
          <section><h2>History</h2><ol className="log">{d.activity.map((x, i) => <li key={i}>{x.text}<small>{new Date(x.at.replace(" ", "T") + "Z").toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</small></li>)}</ol></section>
        </aside>
      </div>
      {open === "pay" && <Pay d={d} at={at} close={() => setOpen("")} done={(n) => { setData(n); setOpen(""); say(n.balance ? "Payment recorded." : "Paid in full."); }} />}
      {(open === "send" || open === "remind") && <Send d={d} at={at} remind={open === "remind"} close={() => setOpen("")} done={(n) => { setData(n); setOpen(""); say("Email sent."); }} />}
    </div>
  );
}

function Pay({ d, at, close, done }: { d: FullDoc; at: string; close(): void; done(d: FullDoc): void }) {
  const [amount, setAmount] = useState(d.balance), [date, setDate] = useState(today()), [method, setMethod] = useState("UPI"), [reference, setReference] = useState("");
  return <Modal title="Record payment" close={close}><Form save="Record payment" close={close} submit={async () => done(await api<FullDoc>(`${at}/payments`, "POST", { amount, date, method, reference }))}>
    <Money label="Amount received" value={amount} set={setAmount} currency={d.currency} /><Text label="Date" type="date" value={date} set={setDate} /><Select label="Method" value={method} set={setMethod} options={["UPI", "Bank transfer", "Card", "Cash", "Cheque", "PayPal", "Other"].map((x) => [x, x])} /><Text label="Reference (optional)" value={reference} set={setReference} placeholder="Transaction number" /></Form></Modal>;
}
function Send({ d, at, remind, close, done }: { d: FullDoc; at: string; remind: boolean; close(): void; done(d: FullDoc): void }) {
  const { session, say } = useApp();
  const first = messageFor(session.online, d, remind);
  const [to, setTo] = useState(d.client.email), [subject, setSubject] = useState(first.subject), [message, setMessage] = useState(first.message);
  let phone = d.client.phone.replace(/[^\d+]/g, "").replace(/^00/, "+");
  if (/^0?\d{10}$/.test(phone) && d.client.country === "IN") phone = "91" + phone.slice(-10);
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); say(`${what} copied.`); } catch { say("Copying is blocked here. Select the text and copy it yourself."); } };
  const fields = <><Text label="Subject" value={subject} set={setSubject} /><Text label="Message" area={9} value={message} set={setMessage} /></>;
  const links = <div className="acts"><a className="button" target="_blank" rel="noreferrer" href={`https://wa.me/${phone.replace("+", "")}?text=${encodeURIComponent(message)}`}>Open in WhatsApp</a><a className="button" href={`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`}>Open in email app</a>{session.online ? <a className="button" href={`/api${at}/pdf?download=1`}>Download PDF</a> : <button type="button" onClick={() => copy(`${location.origin}/i/${d.shareToken}`, "Link")}>Copy link</button>}<button type="button" onClick={() => copy(message, "Message")}>Copy message</button></div>;
  return <Modal title={remind ? "Send a reminder" : `Send ${d.number}`} close={close}>
    {session.mail ? <><Form save="Send email with PDF" close={close} submit={async () => done(await api<FullDoc>(`${at}/email`, "POST", { to, subject, message }))}><Text label="To" type="email" value={to} set={setTo} />{fields}</Form><h3>Or share it another way</h3>{links}</> : <>{fields}{links}<p className="hint">{session.online ? "Download the PDF first, then attach it to your message." : "To send email with the PDF attached from here, add SMTP settings on the server."}</p><div className="acts"><button onClick={close}>Close</button></div></>}
  </Modal>;
}
