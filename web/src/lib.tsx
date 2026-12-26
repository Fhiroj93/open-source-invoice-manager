import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Business, Client, Doc } from "../../server/documents";
import { digits, format, parse, toInput } from "../../shared/money";

export type { Business, Client, Doc };
export interface User { id: number; name: string; email: string }
export interface Session { /** Runs inside the browser, without a server. */ online: boolean; user: User | null; canSignup: boolean; mail: boolean; businesses: Business[] }
export interface Item { id: number; name: string; details: string; code: string; unit: string; rate: number; currency: string; taxRate: number }
export interface Listed { id: number; kind: string; number: string | null; clientId: number; clientName: string; status: string; state: string; issueDate: string; dueDate: string; currency: string; total: number; paid: number; balance: number; reference: string }
export type FullDoc = Doc & { payments: { id: number; amount: number; date: string; method: string; reference: string }[]; activity: { at: string; text: string }[]; upi: string | null; convertedNumber: string | null };

export class ApiError extends Error { constructor(message: string, readonly status: number, readonly field?: string) { super(message); } }
export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch("/api" + path, { method, headers: method === "GET" || method === "DELETE" ? {} : { "content-type": "application/json" }, body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify(body ?? {}) }); }
  catch { throw new ApiError("Can't reach the server. Check that it's running and try again.", 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== "/login") dispatchEvent(new Event("signed-out"));
    throw new ApiError(data.error ?? "Something went wrong. Try again.", res.status, data.field);
  }
  return data as T;
}

export function useRoute() {
  const [path, setPath] = useState(location.pathname + location.search);
  useEffect(() => { const f = () => setPath(location.pathname + location.search); addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);
  return path;
}
export function go(to: string, replace = false) { history[replace ? "replaceState" : "pushState"](null, "", to); dispatchEvent(new PopStateEvent("popstate")); scrollTo(0, 0); }
export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return <a href={to} className={className} aria-current={location.pathname === to ? "page" : undefined} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); }}>{children}</a>;
}

export const Ctx = createContext<{ session: Session; business: Business; refresh(): Promise<void>; say(text: string): void }>(null!);
export const useApp = () => { const c = useContext(Ctx); return { ...c, base: `/b/${c.business.id}` }; };

export function useData<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const n = useRef(0);
  const load = useCallback(async () => { const id = ++n.current; try { const d = await api<T>(path); if (id === n.current) { setData(d); setError(""); } } catch (e) { if (id === n.current) setError((e as Error).message); } }, [path]);
  useEffect(() => { load(); }, [load]);
  return { data, setData, error, load };
}
/** Runs an action once at a time and keeps its error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(null); try { await fn(); return true; } catch (e) { setError(e instanceof ApiError ? e : new ApiError((e as Error).message, 0)); return false; } finally { setBusy(false); } };
  return { busy, error, run, setError };
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>;
}
export function Text({ label, value, set, hint, type = "text", area, required, placeholder, auto, max }: { label: string; value: string; set(v: string): void; hint?: ReactNode; type?: string; area?: number; required?: boolean; placeholder?: string; auto?: string; max?: number }) {
  return <Field label={label} hint={hint}>{(id) => area ? <textarea id={id} rows={area} value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)} /> : <input id={id} type={type} value={value} required={required} placeholder={placeholder} autoComplete={auto ?? "off"} maxLength={max} onChange={(e) => set(e.target.value)} />}</Field>;
}
export function Select({ label, value, set, options, hint }: { label: string; value: string; set(v: string): void; options: [string, string][]; hint?: ReactNode }) {
  return <Field label={label} hint={hint}>{(id) => <select id={id} value={value} onChange={(e) => set(e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>}</Field>;
}
export function Check({ label, value, set }: { label: string; value: boolean; set(v: boolean): void }) { return <label className="check"><input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} />{label}</label>; }

/** Keeps what the person typed, and reports whole minor units. */
export function NumberInput({ value, set, scale, currency, id, label }: { value: number; set(v: number): void; scale?: number; currency?: string; id?: string; label?: string }) {
  const show = (v: number) => (currency ? toInput(v, currency) : String(v / scale!));
  const read = (s: string) => { if (currency) return parse(s, currency); const n = Number(s.replace(/,/g, "")); return s.trim() === "" || Number.isNaN(n) ? null : Math.round(n * scale!); };
  const [text, setText] = useState(value ? show(value) : "");
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { last.current = value; setText(value ? show(value) : ""); } });
  return <input id={id} aria-label={label} inputMode="decimal" className="num" value={text} placeholder={currency ? toInput(0, currency) : "0"} onChange={(e) => { setText(e.target.value); const n = read(e.target.value) ?? 0; if (n >= 0) { last.current = n; set(n); } }} onBlur={() => setText(last.current ? show(last.current) : "")} />;
}
export function Money({ label, value, set, currency }: { label: string; value: number; set(v: number): void; currency: string }) { return <Field label={`${label} (${currency})`}>{(id) => <NumberInput key={digits(currency)} id={id} value={value} set={set} currency={currency} />}</Field>; }

export function Modal({ title, close, children }: { title: string; close(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }}><h2>{title}</h2>{children}</dialog>;
}
export function Form({ submit, save, close, children, remove }: { submit(): Promise<unknown>; save: string; close?(): void; children: ReactNode; remove?(): Promise<unknown> }) {
  const a = useAction();
  const [sure, setSure] = useState(false);
  return <form onSubmit={(e: FormEvent) => { e.preventDefault(); a.run(submit); }}>{children}{a.error && <p className="error" role="alert">{a.error.message}</p>}
    <div className="acts"><button className="primary" disabled={a.busy}>{save}</button>{close && <button type="button" onClick={close}>Cancel</button>}{remove && <button type="button" className={sure ? "danger right" : "text right"} disabled={a.busy} onClick={() => (sure ? a.run(remove) : setSure(true))}>{sure ? "Yes, delete it" : "Delete"}</button>}</div></form>;
}
const TONE: Record<string, string> = { paid: "good", accepted: "good", overdue: "bad", declined: "bad", expired: "quiet", void: "quiet", draft: "quiet" };
export const State = ({ s }: { s: string }) => <span className={`state ${TONE[s] ?? "open"}`}>{{ awaiting: "Awaiting payment", "part paid": "Part paid", sent: "Awaiting reply" }[s] ?? s[0].toUpperCase() + s.slice(1)}</span>;
export const Problem = ({ text, retry }: { text: string; retry(): void }) => <div className="empty" role="alert"><p>{text}</p><button onClick={retry}>Try again</button></div>;
export const sum = (list: { currency: string }[], pick: (x: never) => number) => { const m = new Map<string, number>(); for (const x of list) m.set(x.currency, (m.get(x.currency) ?? 0) + pick(x as never)); return [...m].filter(([, v]) => v).map(([c, v]) => format(v, c)).join(" and "); };
export const COUNTRIES: [string, string][] = (() => { const n = new Intl.DisplayNames("en", { type: "region" }); return "AE AR AT AU BD BE BR CA CH CL CN CO CZ DE DK EG ES FI FR GB GR HK HU ID IE IL IN IT JP KE KR KW LK MX MY NG NL NO NP NZ OM PH PK PL PT QA RO SA SE SG TH TR UA US VN ZA".split(" ").map((c) => [c, n.of(c)!] as [string, string]).sort((a, b) => a[1].localeCompare(b[1])); })();
