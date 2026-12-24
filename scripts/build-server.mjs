import { build } from "esbuild";
import { cpSync } from "node:fs";
await build({ entryPoints: ["server/main.ts"], bundle: true, platform: "node", format: "esm", target: "node22", packages: "external", outfile: "dist/server/main.js", logLevel: "info" });
cpSync("server/assets", "dist/server/assets", { recursive: true });
