import test from "node:test";
import assert from "node:assert/strict";
import { createInitialGuacoldaData } from "../data/seedGuacolda";
import {
  buildCourseMatrixRows,
  buildTeacherMatrixRows,
  getCourseExportFilename,
  getTeacherExportFilename,
  sanitizeSpreadsheetCell,
} from "./exporters";

test("buildCourseMatrixRows produces chronological HH:MM - HH:MM rows with 6 columns (Hora + 5 días)", () => {
  const data = createInitialGuacoldaData();
  const course = data.courses[0];
  const rows = buildCourseMatrixRows(data, course);

  assert.ok(rows.length >= data.blocks.length);
  for (const row of rows) {
    assert.equal(row.length, 6);
    assert.match(row[0], /^\d{2}:\d{2} - \d{2}:\d{2}$/);
  }

  // Verify chronological non-decreasing order
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i][0] >= rows[i - 1][0], `Expected chronological order at row ${i}`);
  }

  // Verify lunch/recess rows are labeled properly
  const hasLunch = rows.some((r) => r[1].startsWith("ALMUERZO"));
  const hasRecess = rows.some((r) => r[1].startsWith("RECREO"));
  assert.equal(hasLunch, true);
  assert.equal(hasRecess, true);
});

test("buildTeacherMatrixRows distinguishes assigned classes, Disponible, and No asiste chronologically", () => {
  const data = createInitialGuacoldaData();
  const teacher = data.teachers[0];
  const rows = buildTeacherMatrixRows(data, teacher);

  assert.ok(rows.length >= data.blocks.length);
  for (const row of rows) {
    assert.equal(row.length, 6);
    assert.match(row[0], /^\d{2}:\d{2} - \d{2}:\d{2}$/);
  }

  const assignedCells = rows.flatMap((r) =>
    r.slice(1).filter((c) => c.includes("Docente Titular") || c.includes("Acompañamiento PIE"))
  );
  assert.ok(assignedCells.length > 0, "Expected teacher to have assigned class cells");
});

test("export filenames are sanitized and distinct for courses and teachers", () => {
  assert.equal(
    getCourseExportFilename({ grade: 3, section: "A" }, "pdf"),
    "Horario_3A_Liceo_TP_Guacolda.pdf"
  );
  assert.equal(
    getCourseExportFilename({ grade: 4, section: "B" }, "xlsx"),
    "Horario_4B_Liceo_TP_Guacolda.xlsx"
  );
  assert.equal(
    getTeacherExportFilename({ name: "Prof. María José Ñanco" }, "pdf"),
    "Horario_Docente_Prof_Maria_Jose_Nanco.pdf"
  );
  assert.equal(
    getTeacherExportFilename({ name: "Prof. Carlos Pérez" }, "xlsx"),
    "Horario_Docente_Prof_Carlos_Perez.xlsx"
  );
});

test("buildCourseMatrixRows and buildTeacherMatrixRows align staggered per-day schedules chronologically with Sin jornada", () => {
  const data = createInitialGuacoldaData();
  const customBlocks = data.blocks.map((b) => {
    if (b.id === "b1") {
      return {
        ...b,
        daySchedules: {
          viernes: { startTime: "09:00", endTime: "10:30", enabled: true },
        },
      };
    }
    if (b.id === "b6") {
      return {
        ...b,
        daySchedules: {
          viernes: { startTime: b.startTime, endTime: b.endTime, enabled: false },
        },
      };
    }
    return b;
  });
  const customData = { ...data, blocks: customBlocks };

  const courseRows = buildCourseMatrixRows(customData, customData.courses[0]);
  // Early row starting at 08:00: Viernes doesn't start until 09:00 so it must be Sin jornada
  const firstRow = courseRows[0];
  assert.ok(firstRow[0].startsWith("08:00"));
  assert.equal(firstRow[5], "Sin jornada");
  // Late row belonging to b6: Viernes is disabled -> Sin jornada
  const lastRow = courseRows[courseRows.length - 1];
  assert.equal(lastRow[5], "Sin jornada");

  const teacherRows = buildTeacherMatrixRows(customData, customData.teachers[0]);
  assert.equal(teacherRows[0][5], "Sin jornada");
  assert.equal(teacherRows[teacherRows.length - 1][5], "Sin jornada");
});

test("buildCourseMatrixRows and buildTeacherMatrixRows render dual-division Artes properly", () => {
  const base = createInitialGuacoldaData();
  const t1 = base.teachers[0];
  const t2 = base.teachers[1];
  const course = base.courses[0];
  const artSub = base.subjects.find((s) => s.code === "ART") ?? {
    id: "sub-art",
    name: "Artes",
    code: "ART",
    planTypes: ["plan_general" as const],
    accentColor: "#9333EA",
    isDualDivision: true,
    divisionLabels: ["Artes Visuales", "Música"] as [string, string],
  };
  const customData = {
    ...base,
    subjects: base.subjects.some((s) => s.id === artSub.id)
      ? base.subjects
      : [...base.subjects, artSub],
    entries: [
      {
        id: "e-art-1",
        courseId: course.id,
        day: "lunes" as const,
        blockId: "b1",
        subjectId: artSub.id,
        teacherId: t1.id,
        secondaryTeacherId: t2.id,
        room: "Sala Artes",
        secondaryRoom: "Sala Música",
      },
    ],
  };

  const courseRows = buildCourseMatrixRows(customData, course);
  const lunesB1 = courseRows[0][1];
  assert.ok(lunesB1.includes("Artes Visuales"), `Expected Artes Visuales in: ${lunesB1}`);
  assert.ok(lunesB1.includes("Música"), `Expected Música in: ${lunesB1}`);
  assert.ok(lunesB1.includes("Sala Artes"));
  assert.ok(lunesB1.includes("Sala Música"));

  const t1Rows = buildTeacherMatrixRows(customData, t1);
  assert.ok(t1Rows[0][1].includes("Artes Visuales"));
  assert.ok(t1Rows[0][1].includes("Sala Artes"));
  assert.ok(!t1Rows[0][1].includes("Sala Música"));

  const t2Rows = buildTeacherMatrixRows(customData, t2);
  assert.ok(t2Rows[0][1].includes("Música"));
  assert.ok(t2Rows[0][1].includes("Sala Música"));
  assert.ok(!t2Rows[0][1].includes("Sala Artes"));
});

test("sanitizeSpreadsheetCell neutralizes Excel formula prefixes while keeping safe values intact", () => {
  assert.equal(sanitizeSpreadsheetCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeSpreadsheetCell("+1+1"), "'+1+1");
  assert.equal(sanitizeSpreadsheetCell("@SUM(A1:A2)"), "'@SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetCell("-HYPERLINK(1)"), "'-HYPERLINK(1)");
  assert.equal(sanitizeSpreadsheetCell("\t=1+1"), "'\t=1+1");
  assert.equal(sanitizeSpreadsheetCell("\r=1+1"), "'\r=1+1");
  assert.equal(sanitizeSpreadsheetCell("-40"), "-40");
  assert.equal(sanitizeSpreadsheetCell("-12.5"), "-12.5");
  assert.equal(sanitizeSpreadsheetCell("—"), "—");
  assert.equal(sanitizeSpreadsheetCell("Lenguaje y Comunicación"), "Lenguaje y Comunicación");
});
