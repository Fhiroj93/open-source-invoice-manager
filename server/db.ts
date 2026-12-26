import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";


/** Append new steps. Never edit a step that has been released. */
const MIGRATIONS = [`
create table users (id integer primary key, email text not null unique collate nocase, name text not null, password text not null, createdAt text not null default current_timestamp);
create table sessions (token text primary key, userId integer not null references users(id) on delete cascade, expiresAt integer not null);
create table businesses (id integer primary key, userId integer not null references users(id) on delete cascade, name text not null, email text not null default '', phone text not null default '', address text not null default '',
  country text not null default 'IN', state text not null default '', taxId text not null default '', taxSystem text not null default 'none', currency text not null default 'INR', logo text not null default '', accent text not null default '#1f4b3f',
  upiId text not null default '', bankDetails text not null default '', paymentLink text not null default '', invoicePattern text not null default 'INV-{YYYY}-{000}', quotePattern text not null default 'QUO-{YYYY}-{000}',
  fyStart integer not null default 4, termsDays integer not null default 15, notes text not null default '', roundTotal integer not null default 0);
create table clients (id integer primary key, businessId integer not null references businesses(id) on delete cascade, name text not null, email text not null default '', phone text not null default '', address text not null default '',
  country text not null default 'IN', state text not null default '', taxId text not null default '', currency text not null default '', notes text not null default '', archived integer not null default 0);
create table items (id integer primary key, businessId integer not null references businesses(id) on delete cascade, name text not null, details text not null default '', code text not null default '', unit text not null default '', rate integer not null, currency text not null, taxRate integer not null default 0);
create table recurring (id integer primary key, businessId integer not null references businesses(id) on delete cascade, clientId integer not null references clients(id), name text not null, template text not null, frequency text not null, day integer not null, nextDate text not null, endDate text, autoEmail integer not null default 0, active integer not null default 1);
create table documents (id integer primary key, businessId integer not null references businesses(id) on delete cascade, kind text not null, number text, clientId integer not null references clients(id), client text not null, seller text,
  status text not null default 'draft', issueDate text not null, dueDate text not null, currency text not null, lines text not null, discountType text not null default 'none', discountValue integer not null default 0,
  taxMode text not null default 'none', taxLabel text not null default 'Tax', pricesIncludeTax integer not null default 0, roundTotal integer not null default 0, notes text not null default '', reference text not null default '',
  totals text not null, total integer not null, shareToken text not null unique, viewedAt text, convertedTo integer references documents(id) on delete set null, recurringId integer references recurring(id) on delete set null, recurringDate text, createdAt text not null default current_timestamp,
  unique (businessId, kind, number), unique (recurringId, recurringDate));
create index documents_list on documents(businessId, kind, issueDate);
create table payments (id integer primary key, documentId integer not null references documents(id) on delete cascade, amount integer not null check (amount > 0), date text not null, method text not null default '', reference text not null default '');
create index payments_doc on payments(documentId);
create table expenses (id integer primary key, businessId integer not null references businesses(id) on delete cascade, date text not null, vendor text not null, category text not null default 'Other', amount integer not null, tax integer not null default 0, currency text not null, note text not null default '');
create table counters (businessId integer not null references businesses(id) on delete cascade, series text not null, next integer not null, primary key (businessId, series));
create table activity (id integer primary key, documentId integer not null references documents(id) on delete cascade, at text not null default current_timestamp, text text not null);
`];

export class Db {
  readonly raw: DatabaseSync;
  private depth = 0;
  /** Takes the path of the file, or a database that is already open. */
  constructor(source: string | DatabaseSync) {
    if (typeof source === "string") {
      if (source !== ":memory:") mkdirSync(dirname(source), { recursive: true });
      const { DatabaseSync: Sqlite } = process.getBuiltinModule("node:sqlite");
      this.raw = new Sqlite(source);
    } else this.raw = source;
    this.raw.exec("pragma journal_mode=wal; pragma foreign_keys=on; pragma busy_timeout=5000; pragma synchronous=full;");
    const { user_version: at } = this.raw.prepare("pragma user_version").get() as { user_version: number };
    for (let i = at; i < MIGRATIONS.length; i++) this.tx(() => { this.raw.exec(MIGRATIONS[i]); this.raw.exec(`pragma user_version=${i + 1}`); });
  }
  all<T>(sql: string, ...p: SQLInputValue[]): T[] { return this.raw.prepare(sql).all(...p).map((r) => ({ ...r })) as T[]; }
  get<T>(sql: string, ...p: SQLInputValue[]): T | undefined { const r = this.raw.prepare(sql).get(...p); return r ? ({ ...r } as T) : undefined; }
  run(sql: string, ...p: SQLInputValue[]) { return this.raw.prepare(sql).run(...p); }
  tx<T>(fn: () => T): T {
    if (this.depth) return fn();
    this.raw.exec("begin immediate");
    this.depth++;
    try { const r = fn(); this.raw.exec("commit"); return r; } catch (e) { this.raw.exec("rollback"); throw e; } finally { this.depth--; }
  }
  /** Column names come from validated schemas in this codebase, never from the request. */
  insert(table: string, row: Record<string, unknown>): number {
    const k = Object.keys(row);
    return Number(this.run(`insert into ${table} (${k.join(",")}) values (${k.map(() => "?").join(",")})`, ...k.map((c) => bind(row[c]))).lastInsertRowid);
  }
  update(table: string, id: number, row: Record<string, unknown>) {
    const k = Object.keys(row);
    if (k.length) this.run(`update ${table} set ${k.map((c) => c + "=?").join(",")} where id=?`, ...k.map((c) => bind(row[c])), id);
  }
}
const bind = (v: unknown): SQLInputValue => (typeof v === "boolean" ? Number(v) : v === undefined ? null : (v as SQLInputValue));
