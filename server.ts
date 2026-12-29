import "dotenv/config";
import http from "node:http";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApiApp } from "./server/app.ts";
import { ensureDbSchema } from "./server/db.ts";
import { syncEnvAdminAccount } from "./server/auth.ts";
import { attachRealtimeServer } from "./server/realtime.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

async function startServer() {
  const app = createApiApp({ finalizeApi404: true });

  // Initialize DB schema and sync optional env-configured admin account
  await ensureDbSchema().catch((err) => {
    console.error("Error inicializando base de datos:", err);
  });
  await syncEnvAdminAccount().catch((err) => {
    console.error("Error sincronizando cuenta administradora:", err);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: true,
      },
      appType: "spa",
    });

    app.get("/@vite/client", (_req, res) => {
      res.type("application/javascript").send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith(".") && !url.startsWith("/")) return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + hash;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const httpServer = http.createServer(app);
  attachRealtimeServer(httpServer);

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Intranet Liceo Guacolda escuchando en http://0.0.0.0:${PORT}`);
  });
}

startServer();
