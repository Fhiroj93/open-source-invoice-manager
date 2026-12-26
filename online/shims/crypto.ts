import { scrypt as derive } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Buffer } from "buffer";
/** The parts of node:crypto that the server uses. */
export const randomBytes = (n: number) => {
  const b = Buffer.from(crypto.getRandomValues(new Uint8Array(n))), text = b.toString.bind(b);
  // The browser version of Buffer doesn't know base64url.
  b.toString = ((e?: string) => (e === "base64url" ? text("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "") : text(e as "hex"))) as typeof b.toString;
  return b;
};
export const createHash = (_: "sha256") => { const h = sha256.create(), o = { update(s: string | Uint8Array) { h.update(typeof s === "string" ? new TextEncoder().encode(s) : s); return o; }, digest(e?: string) { const b = Buffer.from(h.digest()); return e ? b.toString(e as "hex") : b; } }; return o; };
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) throw new Error("Different lengths"); let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return !d; };
export const scrypt = (pw: string, salt: Uint8Array, dkLen: number, o: { N: number; r: number; p: number }, done: (e: Error | null, k: Uint8Array) => void) => { try { done(null, Buffer.from(derive(new TextEncoder().encode(pw), salt, { ...o, dkLen }))); } catch (e) { done(e as Error, new Uint8Array()); } };
