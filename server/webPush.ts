import crypto from "node:crypto";
import net from "node:net";
import { ensureDbSchema } from "./db.ts";
import { listUsers } from "./auth.ts";
import { getChileTodayInfo } from "./attendance.ts";
import {
  type NotificationRow,
  doesNotificationTargetUser,
} from "./notifications.ts";

export interface ValidatedPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface WebPushPayload {
  title: string;
  body: string;
  tag: string;
  url?: string;
  category?: string;
  notificationId?: string;
}

export interface WebPushDispatchResult {
  targetedDevices: number;
  delivered: number;
  removedExpired: number;
  failed: number;
}

interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

let cachedVapidConfig: VapidConfig | null = null;
let lastReminderCheckAt = 0;

type WebPushModule = typeof import("web-push");
let cachedWebPushModule: WebPushModule | null = null;

async function getWebPush(): Promise<WebPushModule> {
  if (cachedWebPushModule) return cachedWebPushModule;
  const mod = await import("web-push");
  const maybeDefault = (mod as unknown as { default?: WebPushModule }).default;
  cachedWebPushModule =
    maybeDefault && typeof maybeDefault.sendNotification === "function"
      ? maybeDefault
      : mod;
  return cachedWebPushModule;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::"
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const octets = host.split(".").map(Number);
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n))) return true;
    const [a, b] = octets;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (ipVersion === 6) {
    if (
      host === "::1" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168.") ||
      host.startsWith("::ffff:169.254.")
    ) {
      return true;
    }
  }

  return false;
}

export function validatePushSubscriptionInput(
  raw: unknown
): ValidatedPushSubscription | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const endpointRaw = typeof obj.endpoint === "string" ? obj.endpoint.trim() : "";
  if (endpointRaw.length < 16 || endpointRaw.length > 2048) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpointRaw);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== "https:") return null;
  if (parsedUrl.username || parsedUrl.password) return null;
  if (isPrivateOrBlockedHost(parsedUrl.hostname)) return null;

  const keysObj = obj.keys as Record<string, unknown> | undefined;
  if (!keysObj || typeof keysObj !== "object") return null;
  const p256dh = typeof keysObj.p256dh === "string" ? keysObj.p256dh.trim() : "";
  const auth = typeof keysObj.auth === "string" ? keysObj.auth.trim() : "";

  const base64UrlPattern = /^[A-Za-z0-9_-]{16,256}={0,2}$/;
  if (!base64UrlPattern.test(p256dh) || !base64UrlPattern.test(auth)) {
    return null;
  }

  return {
    endpoint: parsedUrl.toString(),
    keys: { p256dh, auth },
  };
}

export function resetVapidCacheForTests(): void {
  cachedVapidConfig = null;
  lastReminderCheckAt = 0;
}

export async function getVapidConfig(): Promise<VapidConfig> {
  if (cachedVapidConfig) return cachedVapidConfig;

  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  const envSubject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:intranet@liceoguacolda.cl";

  const webpush = await getWebPush();

  if (envPub && envPriv) {
    cachedVapidConfig = {
      publicKey: envPub,
      privateKey: envPriv,
      subject: envSubject,
    };
    webpush.setVapidDetails(envSubject, envPub, envPriv);
    return cachedVapidConfig;
  }

  const db = await ensureDbSchema();
  const readExisting = async (): Promise<Map<string, string>> => {
    const res = await db.execute({
      sql: `SELECT key, value FROM app_config WHERE key IN ('vapid_public_key', 'vapid_private_key', 'vapid_subject')`,
      args: [],
    });
    const map = new Map<string, string>();
    for (const row of res.rows) {
      map.set(String(row.key), String(row.value));
    }
    return map;
  };

  let existing = await readExisting();
  if (!existing.get("vapid_public_key") || !existing.get("vapid_private_key")) {
    const generated = webpush.generateVAPIDKeys();
    const now = new Date().toISOString();
    await db.batch(
      [
        {
          sql: `INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES ('vapid_public_key', ?, ?)`,
          args: [generated.publicKey, now],
        },
        {
          sql: `INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES ('vapid_private_key', ?, ?)`,
          args: [generated.privateKey, now],
        },
        {
          sql: `INSERT OR IGNORE INTO app_config (key, value, updated_at) VALUES ('vapid_subject', ?, ?)`,
          args: [envSubject, now],
        },
      ],
      "write"
    );
    existing = await readExisting();
  }

  const publicKey = existing.get("vapid_public_key") ?? "";
  const privateKey = existing.get("vapid_private_key") ?? "";
  const subject = existing.get("vapid_subject") ?? envSubject;

  if (!publicKey || !privateKey) {
    throw new Error("No se pudieron inicializar las claves VAPID para notificaciones push.");
  }

  cachedVapidConfig = { publicKey, privateKey, subject };
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return cachedVapidConfig;
}

export async function getPublicVapidKey(): Promise<string> {
  const cfg = await getVapidConfig();
  return cfg.publicKey;
}

export async function savePushSubscriptionForUser(
  userId: string,
  subscription: ValidatedPushSubscription,
  userAgent?: string | null
): Promise<{ id: string; endpoint: string }> {
  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  const id = `psub-${crypto.randomUUID()}`;
  const cleanUa =
    typeof userAgent === "string" && userAgent.trim()
      ? userAgent.trim().slice(0, 240)
      : null;

  await db.execute({
    sql: `
      INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = excluded.updated_at
    `,
    args: [
      id,
      userId,
      subscription.endpoint,
      subscription.keys.p256dh,
      subscription.keys.auth,
      cleanUa,
      now,
      now,
    ],
  });

  return { id, endpoint: subscription.endpoint };
}

export async function removePushSubscriptionForUser(
  userId: string,
  endpoint: string
): Promise<boolean> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: `DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`,
    args: [userId, endpoint.trim()],
  });
  return Number(res.rowsAffected ?? 0) > 0;
}

export async function countPushSubscriptionsForUser(
  userId: string
): Promise<number> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: `SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?`,
    args: [userId],
  });
  return Number(res.rows[0]?.cnt ?? 0);
}

interface StoredSubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

async function fetchSubscriptionsForUsers(
  userIds: string[]
): Promise<StoredSubRow[]> {
  if (userIds.length === 0) return [];
  const db = await ensureDbSchema();
  const uniqueIds = Array.from(new Set(userIds));
  const placeholders = uniqueIds.map(() => "?").join(", ");
  const res = await db.execute({
    sql: `
      SELECT endpoint, p256dh, auth
      FROM push_subscriptions
      WHERE user_id IN (${placeholders})
    `,
    args: uniqueIds,
  });

  return res.rows.map((r) => ({
    endpoint: String(r.endpoint),
    p256dh: String(r.p256dh),
    auth: String(r.auth),
  }));
}

async function deleteSubscriptionByEndpoint(endpoint: string): Promise<void> {
  const db = await ensureDbSchema();
  await db.execute({
    sql: `DELETE FROM push_subscriptions WHERE endpoint = ?`,
    args: [endpoint],
  });
}

export async function sendWebPushToUsers(
  userIds: string[],
  payload: WebPushPayload
): Promise<WebPushDispatchResult> {
  if (userIds.length === 0) {
    return { targetedDevices: 0, delivered: 0, removedExpired: 0, failed: 0 };
  }

  const subs = await fetchSubscriptionsForUsers(userIds);
  if (subs.length === 0) {
    return { targetedDevices: 0, delivered: 0, removedExpired: 0, failed: 0 };
  }

  const [cfg, webpush] = await Promise.all([getVapidConfig(), getWebPush()]);
  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag,
    url: payload.url || "/",
    category: payload.category || "general",
    notificationId: payload.notificationId || null,
    timestamp: Date.now(),
  });

  let delivered = 0;
  let removedExpired = 0;
  let failed = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          serialized,
          {
            TTL: 60 * 60 * 24,
            urgency: "high",
            vapidDetails: {
              subject: cfg.subject,
              publicKey: cfg.publicKey,
              privateKey: cfg.privateKey,
            },
          }
        );
        delivered += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          removedExpired += 1;
          await deleteSubscriptionByEndpoint(sub.endpoint).catch(() => {});
        } else {
          failed += 1;
        }
      }
    })
  );

  return {
    targetedDevices: subs.length,
    delivered,
    removedExpired,
    failed,
  };
}

export async function sendWebPushForNotification(
  notification: NotificationRow
): Promise<WebPushDispatchResult> {
  try {
    const allUsers = await listUsers();
    const targetUserIds = allUsers
      .filter((u) => u.active && doesNotificationTargetUser(notification, u))
      .map((u) => u.id);

    if (targetUserIds.length === 0) {
      return { targetedDevices: 0, delivered: 0, removedExpired: 0, failed: 0 };
    }

    return await sendWebPushToUsers(targetUserIds, {
      title: notification.title,
      body: notification.body,
      tag: `guacolda-notif-${notification.id}`,
      url: "/",
      category: notification.category,
      notificationId: notification.id,
    });
  } catch {
    return { targetedDevices: 0, delivered: 0, removedExpired: 0, failed: 0 };
  }
}

async function claimPushReminderDedupKey(dedupKey: string): Promise<boolean> {
  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  const res = await db.execute({
    sql: `INSERT OR IGNORE INTO push_reminder_log (dedup_key, sent_at) VALUES (?, ?)`,
    args: [dedupKey, now],
  });
  return Number(res.rowsAffected ?? 0) > 0;
}

/**
 * Dispatches closed-app Web Push notifications for:
 * 1. Personal notes due today (only to the owning user's subscribed devices)
 * 2. Active academic calendar events today with notify_all = 1 (to all active users' subscribed devices)
 * Deduplicated atomically in Turso so multiple Cloud Run instances never double-send.
 */
export async function dispatchDailyReminderWebPushes(options?: {
  force?: boolean;
}): Promise<number> {
  const nowMs = Date.now();
  if (!options?.force && nowMs - lastReminderCheckAt < 5 * 60 * 1000) {
    return 0;
  }
  lastReminderCheckAt = nowMs;

  try {
    const db = await ensureDbSchema();
    const subCountRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM push_subscriptions`,
      args: [],
    });
    if (Number(subCountRes.rows[0]?.cnt ?? 0) === 0) {
      return 0;
    }

    const { todayIso } = getChileTodayInfo();
    let totalSent = 0;

    // 1. Due personal notes for today
    const notesRes = await db.execute({
      sql: `
        SELECT n.id, n.user_id, n.title, n.content
        FROM personal_notes n
        WHERE n.completed = 0 AND n.due_date = ?
        LIMIT 100
      `,
      args: [todayIso],
    });

    for (const row of notesRes.rows) {
      const noteId = String(row.id);
      const userId = String(row.user_id);
      const title = String(row.title);
      const content = String(row.content ?? "");
      const claimed = await claimPushReminderDedupKey(
        `note:${todayIso}:${userId}:${noteId}`
      );
      if (!claimed) continue;

      const res = await sendWebPushToUsers([userId], {
        title: `Recordatorio hoy: ${title}`,
        body:
          content ||
          "Tienes una nota programada para hoy en Intranet Liceo Guacolda.",
        tag: `guacolda-note-${noteId}`,
        url: "/",
        category: "general",
      });
      totalSent += res.delivered;
    }

    // 2. Active academic calendar events for today
    const calRes = await db.execute({
      sql: `
        SELECT id, title, description
        FROM academic_calendar_events
        WHERE notify_all = 1 AND start_date <= ? AND end_date >= ?
        LIMIT 30
      `,
      args: [todayIso, todayIso],
    });

    if (calRes.rows.length > 0) {
      const allUsers = await listUsers();
      const activeUserIds = allUsers.filter((u) => u.active).map((u) => u.id);

      for (const row of calRes.rows) {
        const eventId = String(row.id);
        const title = String(row.title);
        const description = String(row.description ?? "");
        const claimed = await claimPushReminderDedupKey(
          `cal:${todayIso}:${eventId}`
        );
        if (!claimed) continue;

        const res = await sendWebPushToUsers(activeUserIds, {
          title: `Calendario Escolar: ${title}`,
          body:
            description ||
            "Actividad o modificación vigente hoy en el Calendario Escolar del Liceo Guacolda.",
          tag: `guacolda-cal-${eventId}`,
          url: "/calendario",
          category: "calendario",
        });
        totalSent += res.delivered;
      }
    }

    return totalSent;
  } catch {
    return 0;
  }
}
