import crypto from "node:crypto";
import { ensureDbSchema } from "./db.ts";
import { isValidDateIso } from "./attendance.ts";

export type AcademicEventKind =
  | "sin_clases"
  | "cambio_actividades"
  | "hito"
  | "reunion";

const VALID_KINDS = new Set<AcademicEventKind>([
  "sin_clases",
  "cambio_actividades",
  "hito",
  "reunion",
]);

export interface AcademicCalendarSettingsRow {
  academicYear: number;
  startDate: string;
  endDate: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface AcademicCalendarEventRow {
  id: string;
  academicYear: number;
  startDate: string;
  endDate: string;
  kind: AcademicEventKind;
  title: string;
  description: string;
  notifyAll: boolean;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export function validateAcademicEventKind(raw: unknown): AcademicEventKind | null {
  if (typeof raw !== "string") return null;
  return VALID_KINDS.has(raw as AcademicEventKind)
    ? (raw as AcademicEventKind)
    : null;
}

function rowToEvent(row: Record<string, unknown>): AcademicCalendarEventRow {
  return {
    id: String(row.id),
    academicYear: Number(row.academic_year),
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    kind: validateAcademicEventKind(row.kind) ?? "hito",
    title: String(row.title),
    description: String(row.description ?? ""),
    notifyAll: Number(row.notify_all ?? 1) === 1,
    createdByUserId: String(row.created_by_user_id),
    createdByName: String(row.created_by_name),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getDefaultAcademicCalendarSettings(
  year: number
): AcademicCalendarSettingsRow {
  return {
    academicYear: year,
    startDate: `${year}-03-04`,
    endDate: `${year}-12-11`,
    updatedAt: null,
    updatedBy: null,
  };
}

export async function getAcademicCalendarForYear(year: number): Promise<{
  settings: AcademicCalendarSettingsRow;
  events: AcademicCalendarEventRow[];
}> {
  const db = await ensureDbSchema();
  const [settingsRes, eventsRes] = await Promise.all([
    db.execute({
      sql: `
        SELECT academic_year, start_date, end_date, updated_at, updated_by
        FROM academic_calendar_settings
        WHERE academic_year = ?
        LIMIT 1
      `,
      args: [year],
    }),
    db.execute({
      sql: `
        SELECT id, academic_year, start_date, end_date, kind, title, description,
               notify_all, created_by_user_id, created_by_name, created_at, updated_at
        FROM academic_calendar_events
        WHERE academic_year = ?
        ORDER BY start_date ASC, end_date ASC, created_at ASC
      `,
      args: [year],
    }),
  ]);

  const sRow = settingsRes.rows[0];
  const settings: AcademicCalendarSettingsRow = sRow
    ? {
        academicYear: Number(sRow.academic_year),
        startDate: String(sRow.start_date),
        endDate: String(sRow.end_date),
        updatedAt: sRow.updated_at ? String(sRow.updated_at) : null,
        updatedBy: sRow.updated_by ? String(sRow.updated_by) : null,
      }
    : getDefaultAcademicCalendarSettings(year);

  const events = eventsRes.rows.map((r) =>
    rowToEvent(r as unknown as Record<string, unknown>)
  );

  return { settings, events };
}

export async function upsertAcademicCalendarSettings(input: {
  academicYear: number;
  startDate: string;
  endDate: string;
  updatedBy: string;
}): Promise<AcademicCalendarSettingsRow> {
  if (!Number.isInteger(input.academicYear) || input.academicYear < 2020 || input.academicYear > 2050) {
    throw new Error("Año académico fuera de rango.");
  }
  if (!isValidDateIso(input.startDate) || !isValidDateIso(input.endDate)) {
    throw new Error("Las fechas de ingreso y término deben tener formato YYYY-MM-DD.");
  }
  if (input.startDate >= input.endDate) {
    throw new Error("El día de ingreso debe ser anterior al día de término del año escolar.");
  }

  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  await db.execute({
    sql: `
      INSERT INTO academic_calendar_settings (academic_year, start_date, end_date, updated_at, updated_by)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(academic_year) DO UPDATE SET
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
    `,
    args: [input.academicYear, input.startDate, input.endDate, now, input.updatedBy],
  });

  return {
    academicYear: input.academicYear,
    startDate: input.startDate,
    endDate: input.endDate,
    updatedAt: now,
    updatedBy: input.updatedBy,
  };
}

export async function createAcademicCalendarEvent(input: {
  academicYear: number;
  startDate: string;
  endDate?: string;
  kind: AcademicEventKind;
  title: string;
  description?: string;
  notifyAll?: boolean;
  createdByUserId: string;
  createdByName: string;
}): Promise<AcademicCalendarEventRow> {
  const kind = validateAcademicEventKind(input.kind);
  if (!kind) {
    throw new Error("Tipo de evento académico no válido.");
  }
  const startDate = input.startDate.trim();
  const endDate = (input.endDate?.trim() || startDate);
  if (!isValidDateIso(startDate) || !isValidDateIso(endDate)) {
    throw new Error("Las fechas del evento deben tener formato YYYY-MM-DD.");
  }
  if (endDate < startDate) {
    throw new Error("La fecha de término del evento no puede ser anterior a la fecha de inicio.");
  }
  const title = input.title.trim();
  if (title.length < 2 || title.length > 140) {
    throw new Error("El título del evento debe tener entre 2 y 140 caracteres.");
  }
  const description = (input.description ?? "").trim().slice(0, 1000);
  const notifyAll = input.notifyAll !== false;
  const academicYear = Number.isInteger(input.academicYear)
    ? input.academicYear
    : Number.parseInt(startDate.slice(0, 4), 10);

  const db = await ensureDbSchema();
  const id = `cal-${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  await db.execute({
    sql: `
      INSERT INTO academic_calendar_events (
        id, academic_year, start_date, end_date, kind, title, description,
        notify_all, created_by_user_id, created_by_name, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    args: [
      id,
      academicYear,
      startDate,
      endDate,
      kind,
      title,
      description,
      notifyAll ? 1 : 0,
      input.createdByUserId,
      input.createdByName,
      now,
      now,
    ],
  });

  return {
    id,
    academicYear,
    startDate,
    endDate,
    kind,
    title,
    description,
    notifyAll,
    createdByUserId: input.createdByUserId,
    createdByName: input.createdByName,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateAcademicCalendarEvent(
  eventId: string,
  patch: {
    startDate?: string;
    endDate?: string;
    kind?: AcademicEventKind;
    title?: string;
    description?: string;
    notifyAll?: boolean;
  }
): Promise<AcademicCalendarEventRow | null> {
  const db = await ensureDbSchema();
  const existingRes = await db.execute({
    sql: `
      SELECT id, academic_year, start_date, end_date, kind, title, description,
             notify_all, created_by_user_id, created_by_name, created_at, updated_at
      FROM academic_calendar_events
      WHERE id = ?
      LIMIT 1
    `,
    args: [eventId],
  });
  const row = existingRes.rows[0];
  if (!row) return null;
  const current = rowToEvent(row as unknown as Record<string, unknown>);

  const nextStart = patch.startDate !== undefined ? patch.startDate.trim() : current.startDate;
  const nextEnd = patch.endDate !== undefined ? patch.endDate.trim() : current.endDate;
  if (!isValidDateIso(nextStart) || !isValidDateIso(nextEnd)) {
    throw new Error("Las fechas del evento deben tener formato YYYY-MM-DD.");
  }
  if (nextEnd < nextStart) {
    throw new Error("La fecha de término del evento no puede ser anterior a la de inicio.");
  }

  let nextKind = current.kind;
  if (patch.kind !== undefined) {
    const validated = validateAcademicEventKind(patch.kind);
    if (!validated) throw new Error("Tipo de evento académico no válido.");
    nextKind = validated;
  }

  const nextTitle = patch.title !== undefined ? patch.title.trim() : current.title;
  if (nextTitle.length < 2 || nextTitle.length > 140) {
    throw new Error("El título del evento debe tener entre 2 y 140 caracteres.");
  }
  const nextDescription =
    patch.description !== undefined
      ? patch.description.trim().slice(0, 1000)
      : current.description;
  const nextNotifyAll =
    typeof patch.notifyAll === "boolean" ? patch.notifyAll : current.notifyAll;
  const nextYear = Number.parseInt(nextStart.slice(0, 4), 10) || current.academicYear;
  const now = new Date().toISOString();

  await db.execute({
    sql: `
      UPDATE academic_calendar_events
      SET academic_year = ?, start_date = ?, end_date = ?, kind = ?,
          title = ?, description = ?, notify_all = ?, updated_at = ?
      WHERE id = ?
    `,
    args: [
      nextYear,
      nextStart,
      nextEnd,
      nextKind,
      nextTitle,
      nextDescription,
      nextNotifyAll ? 1 : 0,
      now,
      eventId,
    ],
  });

  return {
    ...current,
    academicYear: nextYear,
    startDate: nextStart,
    endDate: nextEnd,
    kind: nextKind,
    title: nextTitle,
    description: nextDescription,
    notifyAll: nextNotifyAll,
    updatedAt: now,
  };
}

export async function deleteAcademicCalendarEvent(
  eventId: string
): Promise<{ deleted: boolean; academicYear?: number }> {
  const db = await ensureDbSchema();
  const existing = await db.execute({
    sql: "SELECT academic_year FROM academic_calendar_events WHERE id = ? LIMIT 1",
    args: [eventId],
  });
  if (existing.rows.length === 0) {
    return { deleted: false };
  }
  const academicYear = Number(existing.rows[0].academic_year);
  const res = await db.execute({
    sql: "DELETE FROM academic_calendar_events WHERE id = ?",
    args: [eventId],
  });
  return {
    deleted: Number(res.rowsAffected ?? 0) > 0,
    academicYear: Number.isInteger(academicYear) ? academicYear : undefined,
  };
}
