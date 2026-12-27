import crypto from "node:crypto";
import { ensureDbSchema } from "./db.ts";
import { isValidDateIso } from "./attendance.ts";

export type PersonalNoteColor =
  | "ivory"
  | "amber"
  | "sky"
  | "sage"
  | "lavender"
  | "crimson";

export interface PersonalNoteRow {
  id: string;
  userId: string;
  title: string;
  content: string;
  color: PersonalNoteColor;
  dueDate: string | null;
  completed: boolean;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

const VALID_COLORS = new Set<PersonalNoteColor>([
  "ivory",
  "amber",
  "sky",
  "sage",
  "lavender",
  "crimson",
]);

export function validateNoteColor(raw: unknown): PersonalNoteColor | null {
  return typeof raw === "string" && VALID_COLORS.has(raw as PersonalNoteColor)
    ? (raw as PersonalNoteColor)
    : null;
}

function rowToNote(row: Record<string, unknown>): PersonalNoteRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    content: String(row.content ?? ""),
    color: validateNoteColor(row.color) ?? "ivory",
    dueDate: row.due_date ? String(row.due_date) : null,
    completed: Number(row.completed) === 1,
    pinned: Number(row.pinned) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listPersonalNotesForUser(
  userId: string
): Promise<PersonalNoteRow[]> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: `
      SELECT id, user_id, title, content, color, due_date, completed, pinned, created_at, updated_at
      FROM personal_notes
      WHERE user_id = ?
      ORDER BY pinned DESC, completed ASC, CASE WHEN due_date IS NULL THEN 1 ELSE 0 END ASC, due_date ASC, updated_at DESC
    `,
    args: [userId],
  });
  return res.rows.map((r) => rowToNote(r as unknown as Record<string, unknown>));
}

export async function createPersonalNoteForUser(params: {
  userId: string;
  title: string;
  content?: string;
  color?: PersonalNoteColor;
  dueDate?: string | null;
  pinned?: boolean;
}): Promise<PersonalNoteRow> {
  const db = await ensureDbSchema();
  const id = `note-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const title = params.title.trim().slice(0, 120);
  if (!title) {
    throw new Error("El título es obligatorio.");
  }
  const content = (params.content ?? "").trim().slice(0, 1500);
  let color: PersonalNoteColor = "ivory";
  if (params.color !== undefined) {
    if (!VALID_COLORS.has(params.color)) {
      throw new Error("Color de nota no válido.");
    }
    color = params.color;
  }
  let dueDate: string | null = null;
  if (params.dueDate !== undefined && params.dueDate !== null && params.dueDate !== "") {
    if (!isValidDateIso(params.dueDate)) {
      throw new Error("Formato de fecha inválido (use YYYY-MM-DD).");
    }
    dueDate = params.dueDate;
  }
  const pinned = params.pinned ? 1 : 0;

  await db.execute({
    sql: `
      INSERT INTO personal_notes (id, user_id, title, content, color, due_date, completed, pinned, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `,
    args: [id, params.userId, title, content, color, dueDate, pinned, now, now],
  });

  return {
    id,
    userId: params.userId,
    title,
    content,
    color,
    dueDate,
    completed: false,
    pinned: pinned === 1,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updatePersonalNoteForUser(
  userId: string,
  noteId: string,
  patch: {
    title?: string;
    content?: string;
    color?: PersonalNoteColor;
    dueDate?: string | null;
    completed?: boolean;
    pinned?: boolean;
  }
): Promise<PersonalNoteRow | null> {
  const db = await ensureDbSchema();
  const existing = await db.execute({
    sql: `
      SELECT id, user_id, title, content, color, due_date, completed, pinned, created_at, updated_at
      FROM personal_notes
      WHERE id = ? AND user_id = ?
      LIMIT 1
    `,
    args: [noteId, userId],
  });
  const row = existing.rows[0];
  if (!row) return null;

  const current = rowToNote(row as unknown as Record<string, unknown>);
  const nextTitle =
    patch.title !== undefined ? patch.title.trim().slice(0, 120) : current.title;
  const nextContent =
    patch.content !== undefined ? patch.content.trim().slice(0, 1500) : current.content;
  const nextColor =
    patch.color !== undefined && VALID_COLORS.has(patch.color)
      ? patch.color
      : current.color;
  const nextDueDate =
    patch.dueDate !== undefined
      ? patch.dueDate && isValidDateIso(patch.dueDate)
        ? patch.dueDate
        : null
      : current.dueDate;
  const nextCompleted =
    patch.completed !== undefined ? patch.completed : current.completed;
  const nextPinned = patch.pinned !== undefined ? patch.pinned : current.pinned;
  const now = new Date().toISOString();

  await db.execute({
    sql: `
      UPDATE personal_notes
      SET title = ?, content = ?, color = ?, due_date = ?, completed = ?, pinned = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `,
    args: [
      nextTitle,
      nextContent,
      nextColor,
      nextDueDate,
      nextCompleted ? 1 : 0,
      nextPinned ? 1 : 0,
      now,
      noteId,
      userId,
    ],
  });

  return {
    ...current,
    title: nextTitle,
    content: nextContent,
    color: nextColor,
    dueDate: nextDueDate,
    completed: nextCompleted,
    pinned: nextPinned,
    updatedAt: now,
  };
}

export async function deletePersonalNoteForUser(
  userId: string,
  noteId: string
): Promise<boolean> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: "DELETE FROM personal_notes WHERE id = ? AND user_id = ?",
    args: [noteId, userId],
  });
  return (res.rowsAffected ?? 0) > 0;
}
