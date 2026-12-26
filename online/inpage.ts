import { answer, failed } from "./server";

/** Used when a browser has no service workers, such as some private windows and built-in browsers. The page then answers itself. */
const network = window.fetch.bind(window);
const local = (u: URL) => u.origin === location.origin && u.pathname.startsWith("/api/") && u.pathname !== "/api/page";
window.fetch = (input, init) => {
  const u = new URL(input instanceof Request ? input.url : input, location.href);
  return local(u) ? answer(new Request(input instanceof Request ? input : u, init), u.pathname).catch(failed) : network(input, init);
};
// Links to files have no server to go to, so the page hands the file over.
addEventListener("click", (e) => {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[href]");
  if (!a || !local(new URL(a.href))) return;
  e.preventDefault();
  void window.fetch(a.href).then(async (r) => {
    const link = document.createElement("a"), kind = r.headers.get("content-disposition") ?? "";
    link.href = URL.createObjectURL(await r.blob());
    link.download = /filename="([^"]+)"/.exec(kind)?.[1] ?? "file";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  });
}, true);
