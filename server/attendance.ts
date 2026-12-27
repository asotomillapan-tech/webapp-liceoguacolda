import crypto from "node:crypto";
import { ensureDbSchema } from "./db.ts";
import type { AccountRole, PublicUser } from "./auth.ts";

export type AttendanceStatus = "P" | "A";

export interface DailyAttendanceRow {
  courseId: string;
  studentId: string;
  dateIso: string;
  status: AttendanceStatus;
  recordedByUserId: string;
  recordedByName: string;
  updatedAt: string;
}

export type SupportActionType =
  | "entrevista_estudiante"
  | "entrevista_apoderado"
  | "entrevista_ambos"
  | "seguimiento_asistencia"
  | "seguimiento_academico"
  | "derivacion"
  | "otro";

export type SupportActionStatus = "pendiente" | "realizada";

export type SupportTriggerReason =
  | "riesgo_repitencia"
  | "inasistencia_alta"
  | "ambos"
  | "preventivo";

export interface SupportActionRow {
  id: string;
  studentId: string;
  courseId: string;
  authorUserId: string;
  authorName: string;
  authorRole: AccountRole;
  actionType: SupportActionType;
  summary: string;
  triggerReason: SupportTriggerReason;
  scheduledDate: string;
  status: SupportActionStatus;
  createdAt: string;
  updatedAt: string;
}

const VALID_ACTION_TYPES = new Set<SupportActionType>([
  "entrevista_estudiante",
  "entrevista_apoderado",
  "entrevista_ambos",
  "seguimiento_asistencia",
  "seguimiento_academico",
  "derivacion",
  "otro",
]);

const VALID_TRIGGERS = new Set<SupportTriggerReason>([
  "riesgo_repitencia",
  "inasistencia_alta",
  "ambos",
  "preventivo",
]);

export function isValidDateIso(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidMonthIso(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(raw);
}

export function isSchoolWeekday(dateIso: string): boolean {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  return dow >= 1 && dow <= 5;
}

export function getChileTodayInfo(now: Date = new Date()): {
  todayIso: string;
  currentMonth: string;
  year: number;
  month: number;
  day: number;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return {
    todayIso: `${y}-${m}-${d}`,
    currentMonth: `${y}-${m}`,
    year: Number(y),
    month: Number(m),
    day: Number(d),
  };
}

export function isEditableAttendanceDate(
  dateIso: string,
  todayInfo = getChileTodayInfo()
): { ok: true } | { ok: false; error: string } {
  if (!isValidDateIso(dateIso)) {
    return { ok: false, error: "Fecha inválida (usa formato AAAA-MM-DD)." };
  }
  if (!isSchoolWeekday(dateIso)) {
    return { ok: false, error: "Solo se registra asistencia en días hábiles (lunes a viernes)." };
  }
  const monthPrefix = dateIso.slice(0, 7);
  if (monthPrefix !== todayInfo.currentMonth) {
    return {
      ok: false,
      error: "Solo puedes editar días hábiles del mes en curso; los meses anteriores son de solo lectura.",
    };
  }
  if (dateIso > todayInfo.todayIso) {
    return { ok: false, error: "No es posible registrar asistencia en fechas futuras." };
  }
  return { ok: true };
}

export function validateActionType(raw: unknown): SupportActionType | null {
  return typeof raw === "string" && VALID_ACTION_TYPES.has(raw as SupportActionType)
    ? (raw as SupportActionType)
    : null;
}

export function validateTriggerReason(raw: unknown): SupportTriggerReason | null {
  return typeof raw === "string" && VALID_TRIGGERS.has(raw as SupportTriggerReason)
    ? (raw as SupportTriggerReason)
    : null;
}

export function validateActionStatus(raw: unknown): SupportActionStatus | null {
  return raw === "pendiente" || raw === "realizada" ? raw : null;
}

function rowToAttendance(row: Record<string, unknown>): DailyAttendanceRow {
  return {
    courseId: String(row.course_id),
    studentId: String(row.student_id),
    dateIso: String(row.date_iso),
    status: String(row.status) === "A" ? "A" : "P",
    recordedByUserId: String(row.recorded_by_user_id),
    recordedByName: String(row.recorded_by_name),
    updatedAt: String(row.updated_at),
  };
}

function rowToSupportAction(row: Record<string, unknown>): SupportActionRow {
  return {
    id: String(row.id),
    studentId: String(row.student_id),
    courseId: String(row.course_id),
    authorUserId: String(row.author_user_id),
    authorName: String(row.author_name),
    authorRole: String(row.author_role) as AccountRole,
    actionType: (validateActionType(row.action_type) ?? "otro") as SupportActionType,
    summary: String(row.summary),
    triggerReason: (validateTriggerReason(row.trigger_reason) ??
      "preventivo") as SupportTriggerReason,
    scheduledDate: String(row.scheduled_date),
    status: String(row.status) === "realizada" ? "realizada" : "pendiente",
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function queryAttendanceRecords(params: {
  allowedCourseIds: string[] | null; // null = all courses
  courseId?: string | null;
  month?: string | null; // YYYY-MM
  year?: string | null; // YYYY
}): Promise<DailyAttendanceRow[]> {
  const db = await ensureDbSchema();
  const clauses: string[] = [];
  const args: Array<string | number | null> = [];

  if (params.allowedCourseIds !== null) {
    if (params.allowedCourseIds.length === 0) return [];
    const placeholders = params.allowedCourseIds.map(() => "?").join(", ");
    clauses.push(`course_id IN (${placeholders})`);
    args.push(...params.allowedCourseIds);
  }
  if (params.courseId) {
    clauses.push("course_id = ?");
    args.push(params.courseId);
  }
  if (params.month && isValidMonthIso(params.month)) {
    clauses.push("date_iso LIKE ?");
    args.push(`${params.month}%`);
  } else if (params.year && /^\d{4}$/.test(params.year)) {
    clauses.push("date_iso LIKE ?");
    args.push(`${params.year}-%`);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const res = await db.execute({
    sql: `
      SELECT course_id, student_id, date_iso, status, recorded_by_user_id, recorded_by_name, updated_at
      FROM daily_attendance
      ${where}
      ORDER BY date_iso ASC, course_id ASC, student_id ASC
    `,
    args,
  });
  return res.rows.map((r) => rowToAttendance(r as unknown as Record<string, unknown>));
}

export async function upsertAttendanceBatch(params: {
  user: PublicUser;
  courseId: string;
  entries: Array<{ studentId: string; dateIso: string; status: AttendanceStatus | null }>;
}): Promise<{ savedCount: number; deletedCount: number; updatedAt: string }> {
  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  const stmts: Array<{ sql: string; args: Array<string | number | null> }> = [];
  let savedCount = 0;
  let deletedCount = 0;

  for (const entry of params.entries) {
    if (entry.status === null) {
      stmts.push({
        sql: "DELETE FROM daily_attendance WHERE course_id = ? AND student_id = ? AND date_iso = ?",
        args: [params.courseId, entry.studentId, entry.dateIso],
      });
      deletedCount += 1;
    } else {
      stmts.push({
        sql: `
          INSERT INTO daily_attendance (course_id, student_id, date_iso, status, recorded_by_user_id, recorded_by_name, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(course_id, student_id, date_iso) DO UPDATE SET
            status = excluded.status,
            recorded_by_user_id = excluded.recorded_by_user_id,
            recorded_by_name = excluded.recorded_by_name,
            updated_at = excluded.updated_at
        `,
        args: [
          params.courseId,
          entry.studentId,
          entry.dateIso,
          entry.status,
          params.user.id,
          params.user.name,
          now,
        ],
      });
      savedCount += 1;
    }
  }

  if (stmts.length > 0) {
    await db.batch(stmts, "write");
  }
  return { savedCount, deletedCount, updatedAt: now };
}

export async function querySupportActions(params: {
  allowedCourseIds: string[] | null; // null = all courses
  courseId?: string | null;
  studentId?: string | null;
}): Promise<SupportActionRow[]> {
  const db = await ensureDbSchema();
  const clauses: string[] = [];
  const args: Array<string | number | null> = [];

  if (params.allowedCourseIds !== null) {
    if (params.allowedCourseIds.length === 0) return [];
    const placeholders = params.allowedCourseIds.map(() => "?").join(", ");
    clauses.push(`course_id IN (${placeholders})`);
    args.push(...params.allowedCourseIds);
  }
  if (params.courseId) {
    clauses.push("course_id = ?");
    args.push(params.courseId);
  }
  if (params.studentId) {
    clauses.push("student_id = ?");
    args.push(params.studentId);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const res = await db.execute({
    sql: `
      SELECT id, student_id, course_id, author_user_id, author_name, author_role,
             action_type, summary, trigger_reason, scheduled_date, status, created_at, updated_at
      FROM individual_support_actions
      ${where}
      ORDER BY
        CASE status WHEN 'pendiente' THEN 0 ELSE 1 END,
        scheduled_date ASC,
        created_at DESC
    `,
    args,
  });
  return res.rows.map((r) => rowToSupportAction(r as unknown as Record<string, unknown>));
}

export async function findSupportActionById(
  id: string
): Promise<SupportActionRow | null> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: `
      SELECT id, student_id, course_id, author_user_id, author_name, author_role,
             action_type, summary, trigger_reason, scheduled_date, status, created_at, updated_at
      FROM individual_support_actions
      WHERE id = ?
      LIMIT 1
    `,
    args: [id],
  });
  const row = res.rows[0];
  return row ? rowToSupportAction(row as unknown as Record<string, unknown>) : null;
}

export async function createSupportAction(input: {
  studentId: string;
  courseId: string;
  author: PublicUser;
  actionType: SupportActionType;
  summary: string;
  triggerReason: SupportTriggerReason;
  scheduledDate: string;
  status: SupportActionStatus;
}): Promise<SupportActionRow> {
  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  const id = `sup-${crypto.randomUUID()}`;

  await db.execute({
    sql: `
      INSERT INTO individual_support_actions (
        id, student_id, course_id, author_user_id, author_name, author_role,
        action_type, summary, trigger_reason, scheduled_date, status, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    args: [
      id,
      input.studentId,
      input.courseId,
      input.author.id,
      input.author.name,
      input.author.role,
      input.actionType,
      input.summary.trim(),
      input.triggerReason,
      input.scheduledDate,
      input.status,
      now,
      now,
    ],
  });

  return {
    id,
    studentId: input.studentId,
    courseId: input.courseId,
    authorUserId: input.author.id,
    authorName: input.author.name,
    authorRole: input.author.role,
    actionType: input.actionType,
    summary: input.summary.trim(),
    triggerReason: input.triggerReason,
    scheduledDate: input.scheduledDate,
    status: input.status,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateSupportAction(
  id: string,
  patch: {
    actionType?: SupportActionType;
    summary?: string;
    triggerReason?: SupportTriggerReason;
    scheduledDate?: string;
    status?: SupportActionStatus;
  }
): Promise<SupportActionRow | null> {
  const existing = await findSupportActionById(id);
  if (!existing) return null;

  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  const nextType = patch.actionType ?? existing.actionType;
  const nextSummary = patch.summary !== undefined ? patch.summary.trim() : existing.summary;
  const nextTrigger = patch.triggerReason ?? existing.triggerReason;
  const nextDate = patch.scheduledDate ?? existing.scheduledDate;
  const nextStatus = patch.status ?? existing.status;

  await db.execute({
    sql: `
      UPDATE individual_support_actions
      SET action_type = ?, summary = ?, trigger_reason = ?, scheduled_date = ?, status = ?, updated_at = ?
      WHERE id = ?
    `,
    args: [nextType, nextSummary, nextTrigger, nextDate, nextStatus, now, id],
  });

  return {
    ...existing,
    actionType: nextType,
    summary: nextSummary,
    triggerReason: nextTrigger,
    scheduledDate: nextDate,
    status: nextStatus,
    updatedAt: now,
  };
}

export async function deleteSupportAction(id: string): Promise<boolean> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: "DELETE FROM individual_support_actions WHERE id = ?",
    args: [id],
  });
  return res.rowsAffected > 0;
}
