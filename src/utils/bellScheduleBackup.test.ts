import test from "node:test";
import assert from "node:assert/strict";
import { buildGuacoldaWeeklyScheduleBlocks, getBlockOrderForDay, getBlockScheduleForDay } from "./schedulerRules";
import {
  BELL_SCHEDULE_BACKUP_TYPE,
  getBellScheduleExportFilename,
  parseBellScheduleImportJson,
  serializeBellScheduleBackup,
} from "./bellScheduleBackup";

test("bell schedule export and import round-trip preserves per-day times, enabled flags, and custom orders", () => {
  const blocks = buildGuacoldaWeeklyScheduleBlocks();
  const raw = serializeBellScheduleBackup({
    blocks,
    institutionName: "Liceo TP Guacolda",
    academicYear: 2026,
  });

  const parsedPayload = JSON.parse(raw);
  assert.equal(parsedPayload.type, BELL_SCHEDULE_BACKUP_TYPE);
  assert.equal(getBellScheduleExportFilename(2026), "Jornada_Escolar_Liceo_TP_Guacolda_2026.json");

  const imported = parseBellScheduleImportJson(raw);
  assert.equal(imported.ok, true);
  if (!imported.ok) return;

  assert.equal(imported.blocks.length, blocks.length);
  const alm = imported.blocks.find((b) => b.id === "alm")!;
  assert.equal(getBlockOrderForDay(alm, "lunes"), 4);
  assert.equal(getBlockOrderForDay(alm, "martes"), 6);
  assert.equal(getBlockScheduleForDay(alm, "viernes").enabled, false);
});

test("parseBellScheduleImportJson rejects malformed, empty, class-less, and invalid-time files", () => {
  assert.equal(parseBellScheduleImportJson("").ok, false);
  assert.equal(parseBellScheduleImportJson("{bad json").ok, false);
  assert.equal(parseBellScheduleImportJson(JSON.stringify({ blocks: [] })).ok, false);

  // Only breaks (no class block)
  assert.equal(
    parseBellScheduleImportJson(
      JSON.stringify([
        { id: "r1", label: "Recreo", startTime: "09:30", endTime: "09:45", kind: "break", pedagogicalHours: 0, order: 1 },
      ])
    ).ok,
    false
  );

  // End time before start time
  assert.equal(
    parseBellScheduleImportJson(
      JSON.stringify([
        { id: "b1", label: "Bloque 1", startTime: "10:00", endTime: "09:00", kind: "class", pedagogicalHours: 2, order: 1 },
      ])
    ).ok,
    false
  );

  // Accepts raw block array and skips duplicate IDs with warning
  const dup = parseBellScheduleImportJson(
    JSON.stringify([
      { id: "b1", label: "Bloque 1", startTime: "08:15", endTime: "09:35", kind: "class", pedagogicalHours: 2, order: 1 },
      { id: "b1", label: "Bloque 1 dup", startTime: "08:15", endTime: "09:35", kind: "class", pedagogicalHours: 2, order: 2 },
    ])
  );
  assert.equal(dup.ok, true);
  if (dup.ok) {
    assert.equal(dup.blocks.length, 1);
    assert.equal(dup.warnings.length, 1);
  }
});
