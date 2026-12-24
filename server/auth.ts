import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import type { Db } from "./db.js";

const OPTS: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const derive = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(pw.normalize("NFKC"), salt, 32, OPTS, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw: string) { const salt = randomBytes(16); return `${salt.toString("base64")}.${(await derive(pw, salt)).toString("base64")}`; }
export async function checkPassword(pw: string, stored: string | undefined) {
  // Do the same work when the account doesn't exist, so timing gives nothing away.
  const [s, h] = (stored ?? `${Buffer.alloc(16).toString("base64")}.${Buffer.alloc(32).toString("base64")}`).split(".");
  const same = timingSafeEqual(await derive(pw, Buffer.from(s, "base64")), Buffer.from(h, "base64"));
  return same && !!stored;
}

export interface User { id: number; email: string; name: string }
const DAYS = 30;
const digest = (t: string) => createHash("sha256").update(t).digest("hex");
export class Sessions {
  readonly maxAge = DAYS * 86400;
  constructor(private db: Db) {}
  create(userId: number): string {
    const token = randomBytes(32).toString("base64url");
    this.db.run("delete from sessions where expiresAt<?", Date.now());
    this.db.run("insert into sessions values (?,?,?)", digest(token), userId, Date.now() + this.maxAge * 1000);
    return token;
  }
  user(token?: string) { return token ? this.db.get<User>("select u.id, u.email, u.name from sessions s join users u on u.id=s.userId where s.token=? and s.expiresAt>?", digest(token), Date.now()) : undefined; }
  end(token: string) { this.db.run("delete from sessions where token=?", digest(token)); }
  endAll(userId: number) { this.db.run("delete from sessions where userId=?", userId); }
}

/** Slows password guessing. Counts per account and per address. */
export class Throttle {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(private max = 8, private windowMs = 10 * 60_000) {}
  blocked(key: string) { const h = this.hits.get(key); return !!h && h.until > Date.now() && h.n >= this.max; }
  fail(key: string) {
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (v.until < Date.now()) this.hits.delete(k);
    const h = this.hits.get(key);
    if (!h || h.until < Date.now()) this.hits.set(key, { n: 1, until: Date.now() + this.windowMs }); else h.n++;
  }
  clear(key: string) { this.hits.delete(key); }
}
