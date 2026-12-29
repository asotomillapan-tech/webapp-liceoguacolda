import type http from "node:http";
import type express from "express";
import { createApiApp } from "./app.ts";

const app = createApiApp({ finalizeApi404: true });

/**
 * Restores the original `/api/...` pathname and query string when Vercel
 * rewrites `/api/(.*)` to `/api/index?__api_path=$1`.
 * If `rawUrl` already contains the real `/api/...` route, it is returned unchanged.
 */
export function restoreVercelApiUrl(rawUrl: string | undefined): string {
  if (!rawUrl) return "/api";
  try {
    const parsed = new URL(rawUrl, "http://localhost");
    const rewrittenPath = parsed.searchParams.get("__api_path");
    if (
      rewrittenPath !== null &&
      (parsed.pathname === "/api/index" || parsed.pathname === "/api")
    ) {
      parsed.searchParams.delete("__api_path");
      const cleanSegment = rewrittenPath.replace(/^\/+/, "");
      const query = parsed.searchParams.toString();
      const restoredPath = cleanSegment ? `/api/${cleanSegment}` : "/api";
      return query ? `${restoredPath}?${query}` : restoredPath;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export default function vercelApiHandler(
  req: http.IncomingMessage,
  res: http.ServerResponse
): void {
  try {
    req.url = restoreVercelApiUrl(req.url);
    app(req as unknown as express.Request, res as unknown as express.Response);
  } catch (err) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(
        JSON.stringify({
          error:
            err instanceof Error && err.message
              ? err.message
              : "Error interno al procesar la solicitud API.",
        })
      );
    }
  }
}
