import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/libre-franklin";
import "./styles.css";
import DocumentView from "./Document";
import Editor, { type Repeat } from "./Editor";
import { api, Ctx, Form, go, Link, Problem, Text, useRoute, type Session } from "./lib";
import { Clients, Documents, Expenses, Items, Recurring } from "./Lists";
import Public from "./Public";
import { Home, Reports } from "./Reports";
import Settings, { BusinessForm } from "./Settings";
import { ready } from "./online";

const NAV = [["/", "Home"], ["/invoices", "Invoices"], ["/quotes", "Quotations"], ["/recurring", "Repeating"], ["/clients", "Clients"], ["/items", "Items"], ["/expenses", "Expenses"], ["/reports", "Reports"], ["/settings", "Settings"]];

function Auth({ canSignup, done }: { canSignup: boolean; done(s: Session): void }) {
  const [f, setF] = useState({ name: "", email: "", password: "" }), [create, setCreate] = useState(canSignup);
  return <main className="auth"><h1>{create ? "Set up your invoice manager" : "Sign in"}</h1>{create && <p>Your data stays on this server. Nobody else can sign up after you unless you allow it.</p>}
    <Form save={create ? "Create account" : "Sign in"} submit={async () => done(await api<Session>(create ? "/signup" : "/login", "POST", f))}>{create && <Text label="Your name" value={f.name} set={(name) => setF({ ...f, name })} auto="name" required />}<Text label="Email" type="email" value={f.email} set={(email) => setF({ ...f, email })} auto="username" required /><Text label="Password" type="password" value={f.password} set={(password) => setF({ ...f, password })} auto={create ? "new-password" : "current-password"} required hint={create ? "At least 10 characters" : undefined} /></Form>
    {canSignup && <button className="text" onClick={() => setCreate(!create)}>{create ? "I already have an account" : "Create an account"}</button>}</main>;
}

function App() {
  const path = useRoute();
  const [session, setSession] = useState<Session | null>(null), [error, setError] = useState(""), [note, setNote] = useState("");
  const [bid, setBid] = useState(() => { try { return Number(localStorage.getItem("business")) || 0; } catch { return 0; } });
  const [adding, setAdding] = useState(false), [repeat, setRepeat] = useState<Repeat | null>(null);
  const refresh = useCallback(async () => { try { setSession(await api<Session>("/session")); setError(""); } catch (e) { setError((e as Error).message); } }, []);
  useEffect(() => { refresh(); addEventListener("signed-out", refresh); return () => removeEventListener("signed-out", refresh); }, [refresh]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(""), 5000); return () => clearTimeout(t); }, [note]);
  const choose = (id: number) => { setBid(id); try { localStorage.setItem("business", String(id)); } catch { /* private mode */ } go("/"); };

  if (error) return <Problem text={error} retry={refresh} />;
  if (!session) return null;
  if (!session.user) return <Auth canSignup={session.canSignup} done={setSession} />;
  const business = session.businesses.find((b) => b.id === bid) ?? session.businesses[0];
  if (!business || adding) return <main className="auth wide"><h1>{adding ? "Add a business" : "Tell us about your business"}</h1><p>This appears on your invoices. You can change it later.</p>{session.online && !adding && <p className="notice">This online version saves everything in this browser only. Nothing is uploaded. <button className="text" onClick={async () => { try { await api("/online/sample", "POST"); await refresh(); } catch (e) { setError((e as Error).message); } }}>Look around with sample data first</button></p>}<BusinessForm close={adding ? () => setAdding(false) : undefined} done={async (b) => { await refresh(); setAdding(false); choose(b.id); }} /></main>;

  const [, a = "", b = "", c = ""] = path.split("?")[0].split("/");
  const kind = a === "quotes" ? "quote" : "invoice";
  const page = a === "" ? <Home /> : a === "invoices" || a === "quotes" ? (b === "new" ? <Editor kind={kind} /> : /^\d+$/.test(b) ? (c === "edit" ? <Editor kind={kind} id={Number(b)} /> : <DocumentView id={Number(b)} />) : <Documents kind={kind} />)
    : a === "recurring" ? (b === "new" ? <Editor kind="recurring" /> : b === "edit" && repeat ? <Editor kind="recurring" repeat={repeat} /> : <Recurring edit={(r) => { setRepeat(r); go("/recurring/edit"); }} />)
      : a === "clients" ? <Clients /> : a === "items" ? <Items /> : a === "expenses" ? <Expenses /> : a === "reports" ? <Reports /> : a === "settings" ? <Settings /> : <div className="empty"><h1>Page not found</h1><Link to="/">Go home</Link></div>;
  return (
    <Ctx.Provider value={{ session, business, refresh, say: setNote }}>
      <header className="top"><select aria-label="Business" value={business.id} onChange={(e) => (e.target.value === "add" ? setAdding(true) : choose(Number(e.target.value)))}>{session.businesses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="add">Add a business…</option></select>
        <nav aria-label="Main">{NAV.map(([to, t]) => <a key={to} href={to} aria-current={(to === "/" ? a === "" : "/" + a === to) ? "page" : undefined} onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); go(to); } }}>{t}</a>)}</nav>
        {session.online ? <Link className="text" to="/settings">Saved in this browser</Link> : <button className="text" onClick={async () => { await api("/logout", "POST").catch(() => {}); go("/"); refresh(); }}>Sign out</button>}</header>
      <main className="page" key={`${business.id}${path}`}>{page}</main>
      <p className="toast" role="status">{note}</p>
    </Ctx.Provider>
  );
}
const token = /^\/i\/([\w-]+)$/.exec(location.pathname)?.[1];
const root = createRoot(document.getElementById("root")!);
ready().then(() => root.render(<StrictMode>{token ? <Public token={token} /> : <App />}</StrictMode>), (e: Error) => root.render(<Problem text={e.message} retry={() => location.reload()} />));
