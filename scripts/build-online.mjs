// Builds the version for static hosts such as Vercel: the web app, plus the server code as a service worker.
import { build } from "esbuild";
import { cpSync, mkdirSync } from "node:fs";
import { build as vite } from "vite";
await vite({ mode: "online" });
const shim = (n) => `./online/shims/${n}.ts`;
await build({
  entryPoints: ["online/sw.ts", "online/inpage.ts"], outdir: "dist/web", bundle: true, minify: true, format: "iife", platform: "browser", target: "es2022", logLevel: "info",
  inject: [shim("globals")], define: { "import.meta.url": '""', __filename: '""' },
  alias: { "node:crypto": shim("crypto"), "node:fs": shim("files"), "node:url": shim("files"), url: shim("files"), nodemailer: shim("files"), "node:path": "path-browserify", pdfkit: "./node_modules/pdfkit/js/pdfkit.standalone.js" },
  external: ["fs", "path", "crypto"],
});
mkdirSync("dist/web/online", { recursive: true });
cpSync("node_modules/sql.js/dist/sql-wasm.wasm", "dist/web/online/sql-wasm.wasm");
for (const f of ["Regular", "Bold"]) cpSync(`server/assets/NotoSans-${f}.ttf`, `dist/web/online/NotoSans-${f}.ttf`);
