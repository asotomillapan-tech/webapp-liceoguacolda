import crypto from "node:crypto";
import { ensureDbSchema } from "./db.ts";
import { type AccountRole, type PublicUser, validateRole } from "./auth.ts";

export type NotificationCategory =
  | "evaluaciones"
  | "cambio_actividades"
  | "reunion"
  | "calendario"
  | "general";

export type NotificationAudienceType = "all" | "roles" | "users";

const VALID_CATEGORIES = new Set<NotificationCategory>([
  "evaluaciones",
  "cambio_actividades",
  "reunion",
  "calendario",
  "general",
]);

const VALID_AUDIENCES = new Set<NotificationAudienceType>(["all", "roles", "users"]);

export interface NotificationRow {
  id: string;
  title: string;
  body: string;
  category: NotificationCategory;
  templateKey: string | null;
  audienceType: NotificationAudienceType;
  targetRoles: AccountRole[] | null;
  targetUserIds: string[] | null;
  scheduledFor: string;
  dispatched: boolean;
  dispatchedAt: string | null;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  isRead?: boolean;
  readAt?: string | null;
}

export function validateNotificationCategory(
  raw: unknown
): NotificationCategory | null {
  if (typeof raw !== "string") return null;
  return VALID_CATEGORIES.has(raw as NotificationCategory)
    ? (raw as NotificationCategory)
    : null;
}

export function validateAudienceType(
  raw: unknown
): NotificationAudienceType | null {
  if (typeof raw !== "string") return null;
  return VALID_AUDIENCES.has(raw as NotificationAudienceType)
    ? (raw as NotificationAudienceType)
    : null;
}

function parseJsonStringArray(raw: unknown): string[] | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const cleaned = parsed.filter((x): x is string => typeof x === "string" && x.length > 0);
    return cleaned.length > 0 ? cleaned : null;
  } catch {
    return null;
  }
}

function rowToNotification(row: Record<string, unknown>): NotificationRow {
  const rawRoles = parseJsonStringArray(row.target_roles_json);
  const validRoles = rawRoles
    ? (rawRoles.map((r) => validateRole(r)).filter(Boolean) as AccountRole[])
    : null;
  return {
    id: String(row.id),
    title: String(row.title),
    body: String(row.body),
    category: validateNotificationCategory(row.category) ?? "general",
    templateKey: row.template_key ? String(row.template_key) : null,
    audienceType: validateAudienceType(row.audience_type) ?? "all",
    targetRoles: validRoles && validRoles.length > 0 ? validRoles : null,
    targetUserIds: parseJsonStringArray(row.target_user_ids_json),
    scheduledFor: String(row.scheduled_for),
    dispatched: Number(row.dispatched ?? 0) === 1,
    dispatchedAt: row.dispatched_at ? String(row.dispatched_at) : null,
    createdByUserId: String(row.created_by_user_id),
    createdByName: String(row.created_by_name),
    createdAt: String(row.created_at),
    ...(row.read_at !== undefined
      ? {
          isRead: Boolean(row.read_at),
          readAt: row.read_at ? String(row.read_at) : null,
        }
      : {}),
  };
}

export function doesNotificationTargetUser(
  notification: Pick<
    NotificationRow,
    "audienceType" | "targetRoles" | "targetUserIds"
  >,
  user: Pick<PublicUser, "id" | "role">
): boolean {
  if (notification.audienceType === "all") return true;
  if (notification.audienceType === "roles") {
    return Boolean(notification.targetRoles?.includes(user.role));
  }
  if (notification.audienceType === "users") {
    return Boolean(notification.targetUserIds?.includes(user.id));
  }
  return false;
}

export async function dispatchDueScheduledNotifications(
  nowIsoOverride?: string
): Promise<NotificationRow[]> {
  const db = await ensureDbSchema();
  const nowIso = nowIsoOverride || new Date().toISOString();
  const dueRes = await db.execute({
    sql: `
      SELECT id, title, body, category, template_key, audience_type,
             target_roles_json, target_user_ids_json, scheduled_for,
             dispatched, dispatched_at, created_by_user_id, created_by_name, created_at
      FROM notifications
      WHERE dispatched = 0 AND scheduled_for <= ?
      ORDER BY scheduled_for ASC
      LIMIT 50
    `,
    args: [nowIso],
  });

  if (dueRes.rows.length === 0) return [];

  const delivered: NotificationRow[] = [];
  for (const row of dueRes.rows) {
    const id = String(row.id);
    const upd = await db.execute({
      sql: `
        UPDATE notifications
        SET dispatched = 1, dispatched_at = ?
        WHERE id = ? AND dispatched = 0
      `,
      args: [nowIso, id],
    });
    if (Number(upd.rowsAffected ?? 0) > 0) {
      const parsed = rowToNotification(row as unknown as Record<string, unknown>);
      delivered.push({
        ...parsed,
        dispatched: true,
        dispatchedAt: nowIso,
      });
    }
  }
  return delivered;
}

export async function createNotificationRecord(input: {
  title: string;
  body: string;
  category?: NotificationCategory;
  templateKey?: string | null;
  audienceType: NotificationAudienceType;
  targetRoles?: AccountRole[] | null;
  targetUserIds?: string[] | null;
  scheduledFor?: string | null;
  createdByUserId: string;
  createdByName: string;
}): Promise<NotificationRow> {
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 2 || title.length > 140) {
    throw new Error("El título de la notificación debe tener entre 2 y 140 caracteres.");
  }
  if (body.length < 2 || body.length > 1200) {
    throw new Error("El mensaje debe tener entre 2 y 1200 caracteres.");
  }
  const category = validateNotificationCategory(input.category ?? "general");
  if (!category) {
    throw new Error("Categoría de notificación no válida.");
  }
  const audienceType = validateAudienceType(input.audienceType);
  if (!audienceType) {
    throw new Error("Tipo de destinatarios no válido.");
  }

  let cleanRoles: AccountRole[] | null = null;
  let cleanUserIds: string[] | null = null;
  if (audienceType === "roles") {
    const valid = Array.from(
      new Set(
        (input.targetRoles ?? [])
          .map((r) => validateRole(r))
          .filter((r): r is AccountRole => Boolean(r))
      )
    );
    if (valid.length === 0) {
      throw new Error("Selecciona al menos un rol destinatario.");
    }
    cleanRoles = valid;
  } else if (audienceType === "users") {
    const valid = Array.from(
      new Set(
        (input.targetUserIds ?? [])
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim())
          .filter((id) => id.length > 0 && id.length <= 120)
      )
    );
    if (valid.length === 0) {
      throw new Error("Selecciona al menos una cuenta destinataria.");
    }
    cleanUserIds = valid;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  let scheduledIso = nowIso;
  if (input.scheduledFor && input.scheduledFor.trim().length > 0) {
    const parsedMs = Date.parse(input.scheduledFor.trim());
    if (Number.isNaN(parsedMs)) {
      throw new Error("Fecha y hora de programación no válidas.");
    }
    scheduledIso = new Date(parsedMs).toISOString();
  }

  const isImmediate = Date.parse(scheduledIso) <= now.getTime() + 5_000;
  const dispatched = isImmediate ? 1 : 0;
  const dispatchedAt = isImmediate ? nowIso : null;

  const db = await ensureDbSchema();
  const id = `ntf-${crypto.randomUUID()}`;
  const templateKey =
    typeof input.templateKey === "string" && input.templateKey.trim()
      ? input.templateKey.trim().slice(0, 60)
      : null;

  await db.execute({
    sql: `
      INSERT INTO notifications (
        id, title, body, category, template_key, audience_type,
        target_roles_json, target_user_ids_json, scheduled_for,
        dispatched, dispatched_at, created_by_user_id, created_by_name, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    args: [
      id,
      title,
      body,
      category,
      templateKey,
      audienceType,
      cleanRoles ? JSON.stringify(cleanRoles) : null,
      cleanUserIds ? JSON.stringify(cleanUserIds) : null,
      scheduledIso,
      dispatched,
      dispatchedAt,
      input.createdByUserId,
      input.createdByName,
      nowIso,
    ],
  });

  return {
    id,
    title,
    body,
    category,
    templateKey,
    audienceType,
    targetRoles: cleanRoles,
    targetUserIds: cleanUserIds,
    scheduledFor: scheduledIso,
    dispatched: Boolean(dispatched),
    dispatchedAt,
    createdByUserId: input.createdByUserId,
    createdByName: input.createdByName,
    createdAt: nowIso,
  };
}

export async function listNotificationsForUser(
  user: PublicUser
): Promise<NotificationRow[]> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: `
      SELECT n.id, n.title, n.body, n.category, n.template_key, n.audience_type,
             n.target_roles_json, n.target_user_ids_json, n.scheduled_for,
             n.dispatched, n.dispatched_at, n.created_by_user_id, n.created_by_name, n.created_at,
             r.read_at
      FROM notifications n
      LEFT JOIN notification_reads r
        ON r.notification_id = n.id AND r.user_id = ?
      WHERE n.dispatched = 1
      ORDER BY COALESCE(n.dispatched_at, n.scheduled_for) DESC
      LIMIT 120
    `,
    args: [user.id],
  });

  return res.rows
    .map((r) => rowToNotification(r as unknown as Record<string, unknown>))
    .filter((n) => doesNotificationTargetUser(n, user));
}

export async function listAllAdminNotifications(): Promise<NotificationRow[]> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: `
      SELECT id, title, body, category, template_key, audience_type,
             target_roles_json, target_user_ids_json, scheduled_for,
             dispatched, dispatched_at, created_by_user_id, created_by_name, created_at
      FROM notifications
      ORDER BY dispatched ASC, scheduled_for DESC, created_at DESC
      LIMIT 150
    `,
    args: [],
  });
  return res.rows.map((r) =>
    rowToNotification(r as unknown as Record<string, unknown>)
  );
}

export async function markNotificationRead(
  notificationId: string,
  userId: string
): Promise<void> {
  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  await db.execute({
    sql: `
      INSERT INTO notification_reads (notification_id, user_id, read_at)
      VALUES (?, ?, ?)
      ON CONFLICT(notification_id, user_id) DO NOTHING
    `,
    args: [notificationId, userId, now],
  });
}

export async function markAllNotificationsReadForUser(
  user: PublicUser
): Promise<void> {
  const visible = await listNotificationsForUser(user);
  const unread = visible.filter((n) => !n.isRead);
  if (unread.length === 0) return;

  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  await db.batch(
    unread.map((n) => ({
      sql: `
        INSERT INTO notification_reads (notification_id, user_id, read_at)
        VALUES (?, ?, ?)
        ON CONFLICT(notification_id, user_id) DO NOTHING
      `,
      args: [n.id, user.id, now],
    })),
    "write"
  );
}

export async function deleteNotificationById(
  notificationId: string
): Promise<boolean> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: "DELETE FROM notifications WHERE id = ?",
    args: [notificationId],
  });
  return Number(res.rowsAffected ?? 0) > 0;
}
