import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const rootDir = process.cwd();
const distDir = path.join(rootDir, "dist");
const outputDir = path.join(rootDir, ".vercel", "output");
const staticDir = path.join(outputDir, "static");
const funcDir = path.join(outputDir, "functions", "api", "index.func");

if (!fs.existsSync(distDir)) {
  throw new Error("dist/ directory not found. Run `vite build` before build-vercel.mjs.");
}

// Reset .vercel/output cleanly on every build
fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(staticDir, { recursive: true });
fs.mkdirSync(funcDir, { recursive: true });

// 1. Copy Vite static assets into .vercel/output/static
fs.cpSync(distDir, staticDir, { recursive: true });

// 2. Bundle Express API handler into a single self-contained CommonJS serverless function
//    using @libsql/client/web (pure HTTP/HTTPS client for Turso, zero native bindings).
await build({
  stdin: {
    contents: [
      'import vercelApiHandler from "./server/vercelEntry.ts";',
      "const exported = Object.assign(vercelApiHandler, { default: vercelApiHandler });",
      "module.exports = exported;",
    ].join("\n"),
    resolveDir: rootDir,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  alias: {
    "@libsql/client": "@libsql/client/web",
  },
  outfile: path.join(funcDir, "index.cjs"),
  logLevel: "warning",
});

// 3. Write Vercel Build Output API v3 function runtime config
fs.writeFileSync(
  path.join(funcDir, ".vc-config.json"),
  JSON.stringify(
    {
      runtime: "nodejs22.x",
      handler: "index.cjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
    },
    null,
    2
  ) + "\n",
  "utf8"
);

// 4. Write Vercel Build Output API v3 global routing config
fs.writeFileSync(
  path.join(outputDir, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [
        {
          src: "^/api(?:/(.*))?$",
          dest: "/api/index?__api_path=$1",
        },
        {
          handle: "filesystem",
        },
        {
          src: "^/(.*)$",
          dest: "/index.html",
        },
      ],
    },
    null,
    2
  ) + "\n",
  "utf8"
);

console.log("[build-vercel] Generated .vercel/output (static + api/index.func)");
