import {
  DAYS_OF_WEEK,
  DayOfWeek,
  ScheduleBackup,
  ScheduleBackupKind,
  ScheduleBackupSummary,
  ScheduleEntry,
  SchoolData,
} from "../types/schedule";
import {
  normalizeSchedulingRules,
  validateFullSchedule,
} from "./schedulerRules";

export const MAX_SCHEDULE_BACKUPS = 15;

const VALID_DAYS = new Set<DayOfWeek>(DAYS_OF_WEEK.map((d) => d.id));

function cloneEntry(entry: ScheduleEntry): ScheduleEntry {
  return {
    id: entry.id,
    courseId: entry.courseId,
    day: entry.day,
    blockId: entry.blockId,
    subjectId: entry.subjectId,
    teacherId: entry.teacherId,
    ...(entry.supportTeacherId !== undefined
      ? { supportTeacherId: entry.supportTeacherId }
      : {}),
    ...(entry.secondaryTeacherId !== undefined
      ? { secondaryTeacherId: entry.secondaryTeacherId }
      : {}),
    ...(entry.room !== undefined ? { room: entry.room } : {}),
    ...(entry.secondaryRoom !== undefined
      ? { secondaryRoom: entry.secondaryRoom }
      : {}),
  };
}

/**
 * Deterministic canonical signature of a timetable's entries (order-independent)
 * used to avoid redundant automatic backups and highlight when the live schedule
 * matches an existing restore point.
 */
export function computeScheduleEntriesSignature(
  entries: ScheduleEntry[]
): string {
  return [...entries]
    .map(
      (e) =>
        `${e.courseId}|${e.day}|${e.blockId}|${e.subjectId}|${e.teacherId}|${e.supportTeacherId ?? ""}|${e.secondaryTeacherId ?? ""}|${e.room ?? ""}|${e.secondaryRoom ?? ""}`
    )
    .sort()
    .join(";");
}

export function computeScheduleBackupSummary(
  data: SchoolData,
  entries: ScheduleEntry[] = data.entries
): ScheduleBackupSummary {
  const blockHours = new Map(
    data.blocks.map((b) => [b.id, b.pedagogicalHours])
  );
  const assignedPedagogicalHours = entries.reduce(
    (sum, e) => sum + (blockHours.get(e.blockId) ?? 2),
    0
  );
  const requiredPedagogicalHours = data.requirements.reduce(
    (sum, r) => sum + r.weeklyHours,
    0
  );
  const coursesWithEntries = new Set(entries.map((e) => e.courseId)).size;
  const conflictCount = validateFullSchedule({
    ...data,
    entries,
  }).filter((v) => v.severity === "error").length;

  return {
    entriesCount: entries.length,
    assignedPedagogicalHours,
    requiredPedagogicalHours,
    coursesWithEntries,
    conflictCount,
  };
}

function defaultBackupLabel(kind: ScheduleBackupKind, iso: string): string {
  const date = new Date(iso);
  const formatted = Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString("es-CL", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
  return kind === "manual"
    ? `Copia manual (${formatted})`
    : `Respaldo automático (${formatted})`;
}

export function createScheduleBackup(
  data: SchoolData,
  options: {
    label?: string;
    kind: ScheduleBackupKind;
    createdBy?: string;
    nowIso?: string;
    id?: string;
  }
): ScheduleBackup {
  const createdAt = options.nowIso ?? new Date().toISOString();
  const trimmedLabel = options.label?.trim() ?? "";
  const label = trimmedLabel
    ? trimmedLabel.slice(0, 120)
    : defaultBackupLabel(options.kind, createdAt);
  const clonedEntries = data.entries.map(cloneEntry);
  const summary = computeScheduleBackupSummary(data, clonedEntries);
  const id =
    options.id ??
    `bkp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    label,
    createdAt,
    kind: options.kind,
    ...(options.createdBy?.trim()
      ? { createdBy: options.createdBy.trim().slice(0, 80) }
      : {}),
    entries: clonedEntries,
    ...(data.schedulingRules
      ? { schedulingRules: { ...data.schedulingRules } }
      : {}),
    summary,
  };
}

/**
 * Prepends a new backup while:
 * 1) Skipping redundant consecutive automatic backups with identical entries.
 * 2) Enforcing `maxCount` by pruning oldest automatic backups first so manual
 *    safe points are protected whenever possible.
 */
export function appendScheduleBackup(
  existing: ScheduleBackup[] | undefined,
  backup: ScheduleBackup,
  maxCount: number = MAX_SCHEDULE_BACKUPS
): ScheduleBackup[] {
  const current = Array.isArray(existing) ? existing : [];

  if (backup.kind === "auto" && current.length > 0) {
    const latest = current[0];
    if (
      latest.kind === "auto" &&
      computeScheduleEntriesSignature(latest.entries) ===
        computeScheduleEntriesSignature(backup.entries)
    ) {
      return current;
    }
  }

  const next = [backup, ...current];
  if (next.length <= maxCount) {
    return next;
  }

  // Prune oldest auto backups first (from the tail)
  while (next.length > maxCount) {
    let removeIdx = -1;
    for (let i = next.length - 1; i >= 1; i -= 1) {
      if (next[i].kind === "auto") {
        removeIdx = i;
        break;
      }
    }
    if (removeIdx === -1) {
      removeIdx = next.length - 1;
    }
    next.splice(removeIdx, 1);
  }

  return next;
}

export interface RestoreScheduleBackupResult {
  data: SchoolData;
  backup: ScheduleBackup;
  restoredCount: number;
  droppedOrphanCount: number;
  createdSafetyBackup: boolean;
}

/**
 * Restores timetable `entries` (and optionally `schedulingRules`) from a saved
 * backup while strictly preserving current bell-schedule `blocks`, `courses`,
 * `subjects`, `teachers`, `requirements`, and `gradebook`.
 * Also creates an automatic pre-restore safety point if the live schedule has
 * unsaved differences, so any restore can itself be undone.
 */
export function restoreScheduleBackup(
  data: SchoolData,
  backupId: string,
  options?: {
    restoreRules?: boolean;
    createdBy?: string;
    nowIso?: string;
  }
): RestoreScheduleBackupResult | null {
  const backups = data.scheduleBackups ?? [];
  const target = backups.find((b) => b.id === backupId);
  if (!target) return null;

  const validCourseIds = new Set(data.courses.map((c) => c.id));
  const validSubjectIds = new Set(data.subjects.map((s) => s.id));
  const validTeacherIds = new Set(data.teachers.map((t) => t.id));
  const validClassBlockIds = new Set(
    data.blocks.filter((b) => b.kind === "class").map((b) => b.id)
  );

  const restoredEntries: ScheduleEntry[] = [];
  const occupiedSlots = new Set<string>();
  let droppedOrphanCount = 0;

  for (const rawEntry of target.entries) {
    if (
      !validCourseIds.has(rawEntry.courseId) ||
      !validSubjectIds.has(rawEntry.subjectId) ||
      !validTeacherIds.has(rawEntry.teacherId) ||
      !validClassBlockIds.has(rawEntry.blockId) ||
      !VALID_DAYS.has(rawEntry.day)
    ) {
      droppedOrphanCount += 1;
      continue;
    }
    const slotKey = `${rawEntry.courseId}|${rawEntry.day}|${rawEntry.blockId}`;
    if (occupiedSlots.has(slotKey)) {
      droppedOrphanCount += 1;
      continue;
    }
    occupiedSlots.add(slotKey);

    const cloned = cloneEntry(rawEntry);
    if (cloned.supportTeacherId && !validTeacherIds.has(cloned.supportTeacherId)) {
      cloned.supportTeacherId = null;
    }
    if (
      cloned.secondaryTeacherId &&
      !validTeacherIds.has(cloned.secondaryTeacherId)
    ) {
      cloned.secondaryTeacherId = null;
    }
    restoredEntries.push(cloned);
  }

  let nextBackups = backups;
  let createdSafetyBackup = false;
  const currentSig = computeScheduleEntriesSignature(data.entries);
  const targetSig = computeScheduleEntriesSignature(restoredEntries);

  if (data.entries.length > 0 && currentSig !== targetSig) {
    const safetyBackup = createScheduleBackup(data, {
      kind: "auto",
      label: `Respaldo automático antes de restaurar "${target.label.slice(0, 50)}"`,
      createdBy: options?.createdBy,
      nowIso: options?.nowIso,
    });
    nextBackups = appendScheduleBackup(backups, safetyBackup);
    createdSafetyBackup = true;
  }

  const shouldRestoreRules =
    options?.restoreRules !== false && Boolean(target.schedulingRules);

  const nextData: SchoolData = {
    ...data,
    entries: restoredEntries,
    ...(shouldRestoreRules && target.schedulingRules
      ? { schedulingRules: normalizeSchedulingRules(target.schedulingRules) }
      : {}),
    scheduleBackups: nextBackups,
  };

  return {
    data: nextData,
    backup: target,
    restoredCount: restoredEntries.length,
    droppedOrphanCount,
    createdSafetyBackup,
  };
}

export function deleteScheduleBackup(
  data: SchoolData,
  backupId: string
): SchoolData {
  const backups = data.scheduleBackups ?? [];
  const filtered = backups.filter((b) => b.id !== backupId);
  if (filtered.length === backups.length) return data;
  return {
    ...data,
    scheduleBackups: filtered,
  };
}

export function normalizeScheduleBackups(
  raw: unknown,
  context: {
    validCourseIds: Set<string>;
    validSubjectIds: Set<string>;
    validTeacherIds: Set<string>;
    validBlockIds: Set<string>;
    blockHoursById: Map<string, number>;
    totalRequiredHours: number;
  }
): ScheduleBackup[] {
  if (!Array.isArray(raw)) return [];

  const result: ScheduleBackup[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Partial<ScheduleBackup>;
    if (
      typeof rec.id !== "string" ||
      !rec.id.trim() ||
      seenIds.has(rec.id) ||
      !Array.isArray(rec.entries)
    ) {
      continue;
    }

    const cleanEntries: ScheduleEntry[] = [];
    for (const e of rec.entries) {
      if (!e || typeof e !== "object") continue;
      if (
        typeof e.id !== "string" ||
        !context.validCourseIds.has(e.courseId) ||
        !context.validSubjectIds.has(e.subjectId) ||
        !context.validTeacherIds.has(e.teacherId) ||
        !context.validBlockIds.has(e.blockId) ||
        !VALID_DAYS.has(e.day)
      ) {
        continue;
      }
      cleanEntries.push({
        id: e.id,
        courseId: e.courseId,
        day: e.day,
        blockId: e.blockId,
        subjectId: e.subjectId,
        teacherId: e.teacherId,
        ...(e.supportTeacherId && context.validTeacherIds.has(e.supportTeacherId)
          ? { supportTeacherId: e.supportTeacherId }
          : e.supportTeacherId === null
            ? { supportTeacherId: null }
            : {}),
        ...(e.secondaryTeacherId &&
        context.validTeacherIds.has(e.secondaryTeacherId)
          ? { secondaryTeacherId: e.secondaryTeacherId }
          : e.secondaryTeacherId === null
            ? { secondaryTeacherId: null }
            : {}),
        ...(typeof e.room === "string" && e.room.trim()
          ? { room: e.room.trim() }
          : {}),
        ...(typeof e.secondaryRoom === "string" && e.secondaryRoom.trim()
          ? { secondaryRoom: e.secondaryRoom.trim() }
          : {}),
      });
    }

    const createdAt =
      typeof rec.createdAt === "string" && rec.createdAt.trim()
        ? rec.createdAt
        : new Date().toISOString();
    const kind: ScheduleBackupKind = rec.kind === "auto" ? "auto" : "manual";
    const label =
      typeof rec.label === "string" && rec.label.trim()
        ? rec.label.trim().slice(0, 120)
        : defaultBackupLabel(kind, createdAt);

    const assignedHours = cleanEntries.reduce(
      (sum, e) => sum + (context.blockHoursById.get(e.blockId) ?? 2),
      0
    );
    const rawSummary =
      rec.summary && typeof rec.summary === "object" ? rec.summary : undefined;
    const summary: ScheduleBackupSummary = {
      entriesCount: cleanEntries.length,
      assignedPedagogicalHours:
        typeof rawSummary?.assignedPedagogicalHours === "number" &&
        Number.isFinite(rawSummary.assignedPedagogicalHours)
          ? rawSummary.assignedPedagogicalHours
          : assignedHours,
      requiredPedagogicalHours:
        typeof rawSummary?.requiredPedagogicalHours === "number" &&
        Number.isFinite(rawSummary.requiredPedagogicalHours)
          ? rawSummary.requiredPedagogicalHours
          : context.totalRequiredHours,
      coursesWithEntries: new Set(cleanEntries.map((e) => e.courseId)).size,
      conflictCount:
        typeof rawSummary?.conflictCount === "number" &&
        Number.isFinite(rawSummary.conflictCount) &&
        rawSummary.conflictCount >= 0
          ? rawSummary.conflictCount
          : 0,
    };

    seenIds.add(rec.id);
    result.push({
      id: rec.id,
      label,
      createdAt,
      kind,
      ...(typeof rec.createdBy === "string" && rec.createdBy.trim()
        ? { createdBy: rec.createdBy.trim().slice(0, 80) }
        : {}),
      entries: cleanEntries,
      ...(rec.schedulingRules
        ? { schedulingRules: normalizeSchedulingRules(rec.schedulingRules) }
        : {}),
      summary,
    });

    if (result.length >= MAX_SCHEDULE_BACKUPS) break;
  }

  return result;
}

export function formatBackupExportFilename(backup: ScheduleBackup): string {
  const date = new Date(backup.createdAt);
  const stamp = Number.isNaN(date.getTime())
    ? "copia"
    : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
        date.getDate()
      ).padStart(2, "0")}_${String(date.getHours()).padStart(2, "0")}-${String(
        date.getMinutes()
      ).padStart(2, "0")}`;
  const slug = backup.label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `respaldo-horarios-${stamp}${slug ? `-${slug}` : ""}.json`;
}
