/** In the online build, a service worker plays the server. It has to be in charge before the first request. */
export async function ready(): Promise<void> {
  if (import.meta.env.MODE !== "online") return;
  try { await worker(); } catch (e) { console.warn("Running without a service worker:", e); await inPage(); }
  // Asks the browser not to clear the data when the disk gets full.
  navigator.storage?.persist?.().catch(() => {});
}
async function worker() {
  const sw = navigator.serviceWorker;
  if (!sw) throw new Error("Not supported");
  await sw.register("/sw.js", { updateViaCache: "none" });
  if (sw.controller) return;
  await new Promise<void>((ok, no) => {
    sw.addEventListener("controllerchange", () => ok(), { once: true });
    setTimeout(() => (sw.controller ? ok() : no(new Error("It didn't start"))), 8000);
    sw.ready.then((r) => (sw.controller ? ok() : r.active?.postMessage("claim")));
  });
}
async function inPage() {
  // Two pages with their own copy of the data would overwrite each other's work.
  const free = await new Promise<boolean>((ok) => { if (!navigator.locks) return ok(true); void navigator.locks.request("database", { ifAvailable: true }, (l) => { ok(!!l); return l ? new Promise(() => {}) : undefined; }); });
  if (!free) throw new Error("This app is already open in another tab. Close that one, then reload this page.");
  await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "/inpage.js"; s.onload = ok; s.onerror = () => no(new Error("The app couldn't be loaded. Check your connection and reload the page.")); document.head.append(s); });
}
