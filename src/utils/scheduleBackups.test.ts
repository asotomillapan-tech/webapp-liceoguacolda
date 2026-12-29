import test from "node:test";
import assert from "node:assert/strict";
import { createInitialGuacoldaData } from "../data/seedGuacolda";
import { normalizeSchoolData } from "./storage";
import {
  MAX_SCHEDULE_BACKUPS,
  appendScheduleBackup,
  computeScheduleEntriesSignature,
  createScheduleBackup,
  deleteScheduleBackup,
  formatBackupExportFilename,
  restoreScheduleBackup,
} from "./scheduleBackups";
import { DEFAULT_SCHEDULING_RULES } from "./schedulerRules";

test("createScheduleBackup deep-clones entries and rules without mutating when live schedule changes", () => {
  const base = createInitialGuacoldaData();
  const data = {
    ...base,
    schedulingRules: { ...DEFAULT_SCHEDULING_RULES, maxSameSubjectHoursPerDay: 2 },
  };
  const backup = createScheduleBackup(data, {
    kind: "manual",
    label: "Punto seguro inicial",
    createdBy: "Admin",
    nowIso: "2026-03-10T10:30:00.000Z",
  });

  assert.equal(backup.label, "Punto seguro inicial");
  assert.equal(backup.kind, "manual");
  assert.equal(backup.createdBy, "Admin");
  assert.equal(backup.entries.length, data.entries.length);
  assert.equal(backup.summary.entriesCount, data.entries.length);
  assert.ok(backup.summary.assignedPedagogicalHours > 0);
  assert.equal(backup.schedulingRules?.maxSameSubjectHoursPerDay, 2);

  // Mutate original entries and rules; backup must stay isolated
  if (data.entries[0]) {
    data.entries[0].room = "SALA-MUTADA";
  }
  data.schedulingRules.maxSameSubjectHoursPerDay = 4;

  assert.notEqual(backup.entries[0]?.room, "SALA-MUTADA");
  assert.equal(backup.schedulingRules?.maxSameSubjectHoursPerDay, 2);
});

test("appendScheduleBackup deduplicates consecutive identical auto backups and protects manual backups during pruning", () => {
  const data = createInitialGuacoldaData();
  const auto1 = createScheduleBackup(data, {
    kind: "auto",
    label: "Auto 1",
    id: "auto-1",
  });
  const auto2 = createScheduleBackup(data, {
    kind: "auto",
    label: "Auto 2 (same entries)",
    id: "auto-2",
  });

  let list = appendScheduleBackup([], auto1);
  list = appendScheduleBackup(list, auto2);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "auto-1");

  // Fill list with manual safe points and auto backups beyond limit
  const manualSafe = createScheduleBackup(data, {
    kind: "manual",
    label: "Manual importante",
    id: "manual-keep",
  });
  let capped = appendScheduleBackup([], manualSafe, 4);

  for (let i = 0; i < 6; i += 1) {
    const mutated = {
      ...data,
      entries: data.entries.slice(0, Math.max(1, data.entries.length - i - 1)),
    };
    capped = appendScheduleBackup(
      capped,
      createScheduleBackup(mutated, {
        kind: "auto",
        label: `Auto #${i}`,
        id: `auto-${i}`,
      }),
      4
    );
  }

  assert.equal(capped.length, 4);
  assert.ok(
    capped.some((b) => b.id === "manual-keep"),
    "Manual safe point should survive while older auto backups are pruned"
  );
  assert.equal(MAX_SCHEDULE_BACKUPS, 15);
});

test("restoreScheduleBackup restores exact schedule, creates pre-restore safety backup, preserves blocks/gradebook, and drops orphaned entries", () => {
  const base = createInitialGuacoldaData();
  const originalBlocks = base.blocks.map((b) => ({ ...b }));
  const safePoint = createScheduleBackup(
    {
      ...base,
      schedulingRules: { ...DEFAULT_SCHEDULING_RULES, preventRecessSplit: false },
    },
    {
      kind: "manual",
      label: "Horario antes de pruebas",
      id: "bkp-safe",
      nowIso: "2026-03-10T11:00:00.000Z",
    }
  );

  // Simulate edits: clear half the entries, alter schedulingRules, and remove one course after backup
  const removedCourseId = base.courses[base.courses.length - 1].id;
  const remainingCourses = base.courses.filter((c) => c.id !== removedCourseId);
  const editedData = {
    ...base,
    courses: remainingCourses,
    entries: base.entries.filter((e) => e.courseId === remainingCourses[0].id),
    schedulingRules: { ...DEFAULT_SCHEDULING_RULES, preventRecessSplit: true },
    scheduleBackups: [safePoint],
  };

  const result = restoreScheduleBackup(editedData, "bkp-safe", {
    restoreRules: true,
    createdBy: "Admin",
    nowIso: "2026-03-10T12:00:00.000Z",
  });

  assert.ok(result);
  assert.equal(result.createdSafetyBackup, true);
  assert.equal(result.data.scheduleBackups?.length, 2);
  assert.equal(result.data.scheduleBackups?.[0].kind, "auto");
  assert.equal(
    result.data.schedulingRules?.preventRecessSplit,
    false,
    "Should restore saved scheduling rules when restoreRules is enabled"
  );
  assert.deepEqual(
    result.data.blocks,
    originalBlocks,
    "Restoring a schedule backup must never mutate bell-schedule blocks"
  );
  assert.equal(
    result.data.entries.some((e) => e.courseId === removedCourseId),
    false,
    "Entries belonging to deleted courses must be dropped safely"
  );
  const expectedRestored = safePoint.entries.filter(
    (e) => e.courseId !== removedCourseId
  );
  assert.equal(result.restoredCount, expectedRestored.length);
  assert.equal(
    result.droppedOrphanCount,
    safePoint.entries.length - expectedRestored.length
  );
  assert.equal(
    computeScheduleEntriesSignature(result.data.entries),
    computeScheduleEntriesSignature(expectedRestored)
  );

  // Deleting a backup removes only that backup
  const afterDelete = deleteScheduleBackup(result.data, "bkp-safe");
  assert.equal(afterDelete.scheduleBackups?.length, 1);
  assert.equal(afterDelete.scheduleBackups?.[0].kind, "auto");
});

test("normalizeSchoolData persists valid scheduleBackups and formatBackupExportFilename produces safe filename", () => {
  const base = createInitialGuacoldaData();
  const backup = createScheduleBackup(base, {
    kind: "manual",
    label: "Antes de ajuste 3° Medio (Marzo)",
    id: "bkp-persist",
    nowIso: "2026-03-15T14:25:00.000Z",
  });

  const normalized = normalizeSchoolData({
    ...base,
    scheduleBackups: [
      backup,
      { id: "", entries: [] } as unknown as typeof backup,
    ],
  });

  assert.ok(normalized);
  assert.equal(normalized.scheduleBackups?.length, 1);
  assert.equal(normalized.scheduleBackups?.[0].id, "bkp-persist");
  assert.equal(
    normalized.scheduleBackups?.[0].entries.length,
    base.entries.length
  );

  const filename = formatBackupExportFilename(backup);
  assert.match(filename, /^respaldo-horarios-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-antes-de-ajuste-3-medio-marzo\.json$/);
});
