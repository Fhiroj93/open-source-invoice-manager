/** In the online build, a service worker plays the server. It has to be in charge before the first request. */
export async function ready(): Promise<void> {
  if (import.meta.env.MODE !== "online") return;
  if (!("serviceWorker" in navigator)) throw new Error("This online version needs a normal browser window. Private windows of some browsers block what it uses to save your data.");
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  if (!navigator.serviceWorker.controller) await new Promise<void>((ok, no) => { navigator.serviceWorker.addEventListener("controllerchange", () => ok(), { once: true }); setTimeout(() => (navigator.serviceWorker.controller ? ok() : no(new Error("The app couldn't start. Reload the page to try again."))), 15_000); navigator.serviceWorker.ready.then((r) => { if (navigator.serviceWorker.controller) ok(); else r.active?.postMessage("claim"); }); });
  // Asks the browser not to clear the data when the disk gets full.
  navigator.storage?.persist?.().catch(() => {});
}
