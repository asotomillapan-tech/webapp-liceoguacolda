import {
  type BulkDeleteEntityType,
  type BulkDeleteImpactSummary,
  bulkDeleteFromSchoolData,
} from "../src/utils/bulkCleanup.ts";
import type { SchoolData } from "../src/types/schedule.ts";
import { type PublicUser, listUsers } from "./auth.ts";
import { ensureDbSchema, readSchoolStateParsed, writeSchoolStateRow } from "./db.ts";

const CHUNK_SIZE = 50;

function chunkArray<T>(items: ReadonlyArray<T>, size = CHUNK_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export interface ServerBulkDeleteOutcome {
  deletedIds: string[];
  impact: BulkDeleteImpactSummary;
  relatedAttendanceDeleted: number;
  relatedSupportDeleted: number;
  affectedUsers: PublicUser[];
  version: number;
  updatedAt: string;
  data: SchoolData;
}

/**
 * Executes an admin bulk deletion of teachers, students, or courses:
 * 1. Updates `school_state` with full cascade cleanup.
 * 2. Deletes orphaned rows from `daily_attendance` and `individual_support_actions`
 *    using chunked parameterized SQL.
 * 3. Cleans `linked_teacher_id` or `assigned_course_ids_json` on user accounts and
 *    returns affected users so the caller can broadcast live permission updates.
 */
export async function executeAdminBulkDelete(params: {
  entityType: BulkDeleteEntityType;
  ids: string[];
  actorEmail: string;
}): Promise<ServerBulkDeleteOutcome> {
  const db = await ensureDbSchema();
  const cached = await readSchoolStateParsed<SchoolData>();
  if (!cached) {
    throw new Error("No hay datos del establecimiento inicializados en la base de datos.");
  }

  const result = bulkDeleteFromSchoolData(
    cached.data,
    params.entityType,
    params.ids
  );

  if (result.deletedIds.length === 0) {
    return {
      deletedIds: [],
      impact: result.impact,
      relatedAttendanceDeleted: 0,
      relatedSupportDeleted: 0,
      affectedUsers: [],
      version: cached.version,
      updatedAt: cached.updatedAt,
      data: cached.data,
    };
  }

  const saved = await writeSchoolStateRow(
    JSON.stringify(result.data),
    params.actorEmail,
    result.data
  );

  let relatedAttendanceDeleted = 0;
  let relatedSupportDeleted = 0;
  const affectedUserIds = new Set<string>();
  const now = new Date().toISOString();

  if (params.entityType === "teachers") {
    for (const chunk of chunkArray(result.deletedIds)) {
      const placeholders = chunk.map(() => "?").join(", ");
      const found = await db.execute({
        sql: `SELECT id FROM users WHERE linked_teacher_id IN (${placeholders})`,
        args: chunk,
      });
      for (const row of found.rows) {
        affectedUserIds.add(String(row.id));
      }
      await db.execute({
        sql: `UPDATE users SET linked_teacher_id = NULL, updated_at = ? WHERE linked_teacher_id IN (${placeholders})`,
        args: [now, ...chunk],
      });
    }
  } else if (params.entityType === "students") {
    for (const chunk of chunkArray(result.deletedIds)) {
      const placeholders = chunk.map(() => "?").join(", ");
      const attRes = await db.execute({
        sql: `DELETE FROM daily_attendance WHERE student_id IN (${placeholders})`,
        args: chunk,
      });
      relatedAttendanceDeleted += Number(attRes.rowsAffected ?? 0);

      const supRes = await db.execute({
        sql: `DELETE FROM individual_support_actions WHERE student_id IN (${placeholders})`,
        args: chunk,
      });
      relatedSupportDeleted += Number(supRes.rowsAffected ?? 0);
    }
  } else if (params.entityType === "courses") {
    const deletedCourseSet = new Set(result.deletedIds);

    for (const chunk of chunkArray(result.deletedIds)) {
      const placeholders = chunk.map(() => "?").join(", ");
      const attRes = await db.execute({
        sql: `DELETE FROM daily_attendance WHERE course_id IN (${placeholders})`,
        args: chunk,
      });
      relatedAttendanceDeleted += Number(attRes.rowsAffected ?? 0);

      const supRes = await db.execute({
        sql: `DELETE FROM individual_support_actions WHERE course_id IN (${placeholders})`,
        args: chunk,
      });
      relatedSupportDeleted += Number(supRes.rowsAffected ?? 0);
    }

    // Also delete any attendance/support rows linked to students that belonged to those courses
    if (result.removedStudentIds.length > 0) {
      for (const chunk of chunkArray(result.removedStudentIds)) {
        const placeholders = chunk.map(() => "?").join(", ");
        const attRes = await db.execute({
          sql: `DELETE FROM daily_attendance WHERE student_id IN (${placeholders})`,
          args: chunk,
        });
        relatedAttendanceDeleted += Number(attRes.rowsAffected ?? 0);

        const supRes = await db.execute({
          sql: `DELETE FROM individual_support_actions WHERE student_id IN (${placeholders})`,
          args: chunk,
        });
        relatedSupportDeleted += Number(supRes.rowsAffected ?? 0);
      }
    }

    // Clean removed course IDs from users.assigned_course_ids_json
    const assignedUsers = await db.execute(
      `SELECT id, assigned_course_ids_json FROM users WHERE assigned_course_ids_json IS NOT NULL`
    );
    for (const row of assignedUsers.rows) {
      const uid = String(row.id);
      const rawJson = String(row.assigned_course_ids_json ?? "");
      try {
        const parsed = JSON.parse(rawJson) as unknown;
        if (!Array.isArray(parsed)) continue;
        const orig = parsed.filter((x): x is string => typeof x === "string");
        const filtered = orig.filter((cid) => !deletedCourseSet.has(cid));
        if (filtered.length !== orig.length) {
          affectedUserIds.add(uid);
          await db.execute({
            sql: `UPDATE users SET assigned_course_ids_json = ?, updated_at = ? WHERE id = ?`,
            args: [
              filtered.length > 0 ? JSON.stringify(filtered) : null,
              now,
              uid,
            ],
          });
        }
      } catch {
        // Ignore malformed legacy json
      }
    }
  }

  const affectedUsers: PublicUser[] =
    affectedUserIds.size > 0
      ? (await listUsers()).filter((u) => affectedUserIds.has(u.id))
      : [];

  return {
    deletedIds: result.deletedIds,
    impact: result.impact,
    relatedAttendanceDeleted,
    relatedSupportDeleted,
    affectedUsers,
    version: saved.version,
    updatedAt: saved.updatedAt,
    data: result.data,
  };
}
