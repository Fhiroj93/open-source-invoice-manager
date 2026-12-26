import { useState } from "react";
import { today } from "../../shared/dates";
import { STATES, validGstin } from "../../shared/india";
import { CURRENCIES } from "../../shared/money";
import { fillCounter, series } from "../../shared/number";
import { api, Check, COUNTRIES, Field, Form, Select, Text, useApp, useData, type Business } from "./lib";

const MONTHS = Array.from({ length: 12 }, (_, i) => [String(i + 1), new Date(2026, i, 1).toLocaleDateString("en", { month: "long" })] as [string, string]);
const fresh = { name: "", email: "", phone: "", address: "", country: "IN", state: "", taxId: "", taxSystem: "none", currency: "INR", logo: "", accent: "#1f4b3f", upiId: "", bankDetails: "", paymentLink: "", invoicePattern: "INV-{YYYY}-{000}", quotePattern: "QUO-{YYYY}-{000}", fyStart: 4, termsDays: 15, notes: "", roundTotal: false };

export function BusinessForm({ business, done, close }: { business?: Business; done(b: Business): Promise<void>; close?(): void }) {
  const [b, setB] = useState<Omit<Business, "id" | "userId">>({ ...(fresh as unknown as Business), ...business });
  const [logoError, setLogoError] = useState("");
  const set = <K extends keyof typeof b>(k: K) => (v: (typeof b)[K]) => setB((x) => ({ ...x, [k]: v }));
  const india = b.country === "IN";
  const logo = async (f?: File) => {
    if (!f) return; setLogoError("");
    try { const img = await createImageBitmap(f), k = Math.min(1, 600 / img.width, 240 / img.height), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); set("logo")(c.toDataURL("image/png")); } catch { setLogoError("That file isn't a picture we can open. Use a PNG or JPG."); }
  };
  return <Form save={business ? "Save changes" : "Create business"} close={close} submit={async () => done(await api<Business>(business ? `/b/${business.id}` : "/businesses", business ? "PUT" : "POST", b))}>
    <fieldset><legend>Your details</legend><div className="grid two"><Text label="Business name" value={b.name} set={set("name")} required /><Text label="Email" type="email" value={b.email} set={set("email")} /><Select label="Country" value={b.country} set={(v) => setB((x) => ({ ...x, country: v, state: "", taxSystem: v === "IN" ? x.taxSystem : x.taxSystem === "gst" ? "vat" : x.taxSystem, ...(business ? {} : { fyStart: v === "IN" ? 4 : 1 }) }))} options={COUNTRIES} /><Text label="Phone" value={b.phone} set={set("phone")} /></div><Text label="Address" area={3} value={b.address} set={set("address")} /></fieldset>
    <fieldset><legend>Money and tax</legend><div className="grid two"><Select label="Main currency" value={b.currency} set={set("currency") as (v: string) => void} options={CURRENCIES.map((c) => [c, c])} /><Select label="Tax" value={b.taxSystem} set={set("taxSystem") as (v: string) => void} options={[["none", "I don't charge tax"], ...(india ? [["gst", "GST (India)"] as [string, string]] : []), ["vat", "VAT or sales tax"]]} />
      {india && <Select label="State" value={b.state} set={set("state")} options={[["", "Choose a state"], ...Object.entries(STATES).sort((x, y) => x[1].localeCompare(y[1]))]} />}
      {b.taxSystem !== "none" && <Text label={b.taxSystem === "gst" ? "GSTIN" : "Tax number"} value={b.taxId} set={(v) => setB((x) => ({ ...x, taxId: v, ...(x.taxSystem === "gst" && validGstin(v) ? { state: v.slice(0, 2) } : {}) }))} hint={b.taxSystem === "gst" && b.taxId && !validGstin(b.taxId) ? "Not a complete, valid GSTIN yet." : undefined} />}
      <Select label="Financial year starts" value={String(b.fyStart)} set={(v) => set("fyStart")(Number(v))} options={MONTHS} /><Field label="Days to pay">{(id) => <input id={id} type="number" min={0} max={365} value={b.termsDays} onChange={(e) => set("termsDays")(Math.max(0, Math.round(Number(e.target.value))))} />}</Field></div>
      <Check label="Round totals to the nearest whole amount" value={b.roundTotal} set={set("roundTotal")} /></fieldset>
    {business && <><fieldset><legend>How clients pay you</legend>{india && <Text label="UPI ID" value={b.upiId} set={set("upiId")} placeholder="name@bank" hint="Adds a QR code with the exact amount to INR invoices. The money goes straight to you." />}<Text label="Bank details" area={3} value={b.bankDetails} set={set("bankDetails")} /><Text label="Payment link" type="url" value={b.paymentLink} set={set("paymentLink")} placeholder="https://" hint="From Razorpay, Stripe, PayPal or similar." /></fieldset>
      <fieldset><legend>Look and numbering</legend><div className="grid two"><Field label="Logo">{(id) => <div className="join">{b.logo && <img className="logo" src={b.logo} alt="Your logo" />}<input id={id} type="file" accept="image/*" onChange={(e) => logo(e.target.files?.[0])} />{b.logo && <button type="button" className="text" onClick={() => set("logo")("")}>Remove</button>}</div>}</Field><Field label="Color">{(id) => <input id={id} type="color" value={b.accent} onChange={(e) => set("accent")(e.target.value)} />}</Field>
        {(["invoicePattern", "quotePattern"] as const).map((k) => <Text key={k} label={k === "invoicePattern" ? "Invoice number" : "Quotation number"} value={b[k]} set={set(k)} hint={`Looks like ${fillCounter(series(b[k], today(), b.fyStart), 1)}`} />)}</div>{logoError && <p className="error">{logoError}</p>}<p className="hint">Use {"{YYYY}, {YY}, {MM} or {FY}"} for dates and {"{000}"} for the counter. GST invoice numbers can have up to 16 characters.</p>
        <Text label="Notes on every new invoice" area={3} value={b.notes} set={set("notes")} /></fieldset></>}
  </Form>;
}

function NextNumbers() {
  const { base, say } = useApp();
  const { data, setData } = useData<{ invoice: number; quote: number }>(`${base}/next-number`);
  if (!data) return null;
  return <section><h2>Next numbers</h2><p>Moving from another tool? Continue where you left off.</p>{(["invoice", "quote"] as const).map((k) => <Form key={k} save="Set" submit={async () => { await api(`${base}/next-number`, "PUT", { kind: k, next: data[k] }); say("Next number set."); }}><Field label={k === "invoice" ? "Next invoice" : "Next quotation"}>{(id) => <input id={id} type="number" min={1} value={data[k]} onChange={(e) => setData({ ...data, [k]: Number(e.target.value) })} />}</Field></Form>)}</section>;
}
/** Only in the online version, where the browser is the only place that has the data. */
function Online() {
  const { say } = useApp(), [error, setError] = useState(""), [sure, setSure] = useState(false);
  const act = async (path: string, body?: File) => {
    try {
      const r = await fetch(`/api/online/${path}`, { method: "POST", body });
      if (!r.ok) throw new Error((await r.json()).error);
      location.assign("/");
    } catch (e) { setError((e as Error).message); }
  };
  return <section><h2>Your data</h2><p>Everything is saved in this browser only. If you clear its data or lose this device, it's gone, so save a backup regularly.</p>
    <div className="acts"><a className="button primary" href="/api/online/backup" onClick={() => say("Backup saved to your downloads.")}>Save a backup</a>
      <label className="button">Open a backup<input type="file" accept=".db" hidden onChange={(e) => { const x = e.target.files?.[0]; if (x) act("restore", x); }} /></label></div>
    <p className="hint">Opening a backup replaces what is here now.</p>{error && <p className="error" role="alert">{error}</p>}
    {sure ? <div className="acts"><button className="danger" onClick={() => act("erase")}>Erase everything</button><button onClick={() => setSure(false)}>Keep it</button></div> : <button className="text" onClick={() => setSure(true)}>Erase everything and start again</button>}
    <h3>Use it with a team or send links to clients</h3><p>Shared links, quotations accepted online, and automatic emails need your own copy on a server. It's free: <a href="https://github.com/Fhiroj93/open-source-invoice-manager">see how to set it up</a>.</p></section>;
}
export default function Settings() {
  const { business, base, refresh, say, session } = useApp();
  const [p, setP] = useState({ current: "", password: "" });
  return <><h1>Settings</h1><div className="split"><BusinessForm key={business.id} business={business} done={async () => { await refresh(); say("Settings saved. Issued invoices keep their old details."); }} />
    <aside><NextNumbers />{session.online ? <Online /> : <><section><h2>Password</h2><Form save="Change password" submit={async () => { await api("/password", "POST", p); setP({ current: "", password: "" }); say("Password changed. Other devices are signed out."); }}><Text label="Current password" type="password" auto="current-password" value={p.current} set={(current) => setP({ ...p, current })} required /><Text label="New password" type="password" auto="new-password" value={p.password} set={(password) => setP({ ...p, password })} required hint="At least 10 characters" /></Form></section>
      <section><h2>Your data</h2><p>Download everything for this business as a JSON file.</p><a className="button" href={`/api${base}/backup`}>Download data</a></section></>}</aside></div></>;
}
