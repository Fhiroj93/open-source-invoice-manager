/// <reference lib="webworker" />
import { answer, failed } from "./server";
declare const self: ServiceWorkerGlobalScope;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// After a forced reload (Ctrl+Shift+R) a page starts without its worker until it is claimed again.
self.addEventListener("message", (e) => { if (e.data === "claim") e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin === location.origin && u.pathname.startsWith("/api/")) e.respondWith(answer(e.request, u.pathname).catch(failed));
});
