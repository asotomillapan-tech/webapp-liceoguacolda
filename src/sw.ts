/// <reference lib="webworker" />
import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
const rawManifest = self.__WB_MANIFEST;
const manifestEntries = Array.isArray(rawManifest) ? rawManifest : [];
precacheAndRoute(manifestEntries);

// SPA navigation fallback (only bind when index.html is precached, avoiding dev-mode Workbox errors)
const hasPrecachedIndex = manifestEntries.some((entry) => {
  const url = typeof entry === "string" ? entry : entry.url;
  return url === "/index.html" || url === "index.html";
});
if (hasPrecachedIndex) {
  const navigationHandler = createHandlerBoundToURL("/index.html");
  registerRoute(
    new NavigationRoute(navigationHandler, {
      denylist: [
        /^\/api\//,
        /^\/ws$/,
        /^\/__cookie_check\.html/,
        /^\/_aistudio/,
      ],
    })
  );
}

// Runtime caching for Google Fonts
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: "google-fonts-cache",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: "gstatic-fonts-cache",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

interface PushMessageData {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  category?: string;
  notificationId?: string | null;
}

// Receive background Web Push messages even when the PWA/browser is completely closed
self.addEventListener("push", (event: PushEvent) => {
  let payload: PushMessageData = {};
  if (event.data) {
    try {
      payload = event.data.json() as PushMessageData;
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title?.trim() || "Intranet Liceo Guacolda";
  const body =
    payload.body?.trim() || "Tienes una nueva notificación institucional.";
  const tag = payload.tag?.trim() || `guacolda-push-${Date.now()}`;
  const targetUrl =
    typeof payload.url === "string" && payload.url.startsWith("/")
      ? payload.url
      : "/";

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, {
        body,
        icon: "/pwa-192x192.png",
        badge: "/pwa-192x192.png",
        tag,
        silent: false,
        data: {
          url: targetUrl,
          notificationId: payload.notificationId ?? null,
        },
      });

      // Notify any open app windows immediately so UI + chime stay synchronized
      const openClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of openClients) {
        client.postMessage({
          type: "guacolda:push-received",
          payload: {
            title,
            body,
            tag,
            url: targetUrl,
            notificationId: payload.notificationId ?? null,
          },
        });
      }
    })()
  );
});

self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();
  const data = (event.notification.data || {}) as { url?: string };
  const targetPath =
    typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/";

  event.waitUntil(
    (async () => {
      const targetUrl = new URL(targetPath, self.location.origin).href;
      const clientList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client && targetPath !== "/") {
            try {
              await client.navigate(targetUrl);
            } catch {
              // Ignore if navigation is disallowed in current client state
            }
          }
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
