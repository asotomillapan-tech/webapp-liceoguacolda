import assert from "node:assert/strict";
import test from "node:test";
import { createInitialGuacoldaData } from "../data/seedGuacolda";
import { createSampleGradebook } from "../data/seedGradebook";
import {
  addGradeColumn,
  bulkAddStudentsToGradebook,
  calculateAnnualSubjectAverage,
  calculateSemesterSubjectAverage,
  canEditCourseSubject,
  canViewCourseSummary,
  evaluateRetentionRisk,
  formatGrade,
  getColumnConfig,
  getOrderedSubjectsForCourse,
  moveCourseSubjectInOrder,
  parseBulkStudentsText,
  parseGradeInput,
  removeLastEmptyGradeColumn,
  resetCourseSubjectOrder,
  sortStudentsAlphabetically,
  toggleGradeColumnLock,
  truncateToTenth,
  upsertGradeValue,
} from "./gradesRules";
import { EMPTY_GRADEBOOK } from "./gradesRules";

test("truncateToTenth truncates without rounding and avoids float jitter", () => {
  assert.equal(truncateToTenth(6.46), 6.4);
  assert.equal(truncateToTenth(6.49), 6.4);
  assert.equal(truncateToTenth((6.4 + 6.1) / 2), 6.2); // 6.25 -> 6.2
  assert.equal(truncateToTenth(6.3999999999999995), 6.4);
  assert.equal(truncateToTenth(3.99), 3.9);
  assert.equal(formatGrade(6.4), "6,4");
  assert.equal(formatGrade(null), "—");
});

test("parseGradeInput validates [2.0, 7.0] with comma or dot", () => {
  assert.deepEqual(parseGradeInput(""), { ok: true, value: null });
  assert.deepEqual(parseGradeInput("6,46"), { ok: true, value: 6.4 });
  assert.deepEqual(parseGradeInput("7.0"), { ok: true, value: 7.0 });
  assert.deepEqual(parseGradeInput("2,0"), { ok: true, value: 2.0 });
  assert.equal(parseGradeInput("1.9").ok, false);
  assert.equal(parseGradeInput("7.1").ok, false);
  assert.equal(parseGradeInput("abc").ok, false);
});

test("evaluateRetentionRisk implements exact Decreto de Evaluación rules", () => {
  assert.equal(evaluateRetentionRisk(null, 0).status, "sin_notas");
  assert.equal(evaluateRetentionRisk(5.2, 0).isAtRisk, false);
  assert.equal(evaluateRetentionRisk(4.5, 1).isAtRisk, false);
  assert.equal(evaluateRetentionRisk(4.4, 1).isAtRisk, true);
  assert.equal(evaluateRetentionRisk(4.4, 1).requiredAverage, 4.5);
  assert.equal(evaluateRetentionRisk(5.0, 2).isAtRisk, false);
  assert.equal(evaluateRetentionRisk(4.9, 2).isAtRisk, true);
  assert.equal(evaluateRetentionRisk(4.9, 2).requiredAverage, 5.0);
  assert.equal(evaluateRetentionRisk(6.5, 3).status, "reprobado_automatico");
  assert.equal(evaluateRetentionRisk(6.5, 3).isAtRisk, true);
});

test("semester & annual averages use truncated intermediates and S1 partial fallback", () => {
  let gb = { ...EMPTY_GRADEBOOK };
  gb = addGradeColumn(gb, "2C", "sub-len", 1); // count = 2
  gb = upsertGradeValue(gb, { studentId: "s1", courseId: "2C", subjectId: "sub-len", semester: 1, slotIndex: 0, value: 6.4 });
  gb = upsertGradeValue(gb, { studentId: "s1", courseId: "2C", subjectId: "sub-len", semester: 1, slotIndex: 1, value: 6.5 });
  // (6.4 + 6.5) / 2 = 6.45 -> truncated 6.4
  assert.equal(calculateSemesterSubjectAverage(gb, "s1", "2C", "sub-len", 1), 6.4);

  // Only S1 exists -> partial S1 fallback
  const partial = calculateAnnualSubjectAverage(gb, "s1", "2C", "sub-len");
  assert.equal(partial.value, 6.4);
  assert.equal(partial.isPartialS1, true);

  // Add S2 = 6.1 -> annual = trunc((6.4 + 6.1)/2) = trunc(6.25) = 6.2
  gb = upsertGradeValue(gb, { studentId: "s1", courseId: "2C", subjectId: "sub-len", semester: 2, slotIndex: 0, value: 6.1 });
  const annual = calculateAnnualSubjectAverage(gb, "s1", "2C", "sub-len");
  assert.equal(annual.value, 6.2);
  assert.equal(annual.isPartialS1, false);
});

test("column locking and empty column removal work accurately", () => {
  let gb = { ...EMPTY_GRADEBOOK };
  assert.equal(getColumnConfig(gb, "2C", "sub-len", 1).count, 1);
  gb = addGradeColumn(gb, "2C", "sub-len", 1);
  assert.equal(getColumnConfig(gb, "2C", "sub-len", 1).count, 2);

  gb = toggleGradeColumnLock(gb, "2C", "sub-len", 1, 0);
  assert.deepEqual(getColumnConfig(gb, "2C", "sub-len", 1).lockedIndices, [0]);

  const removedRes = removeLastEmptyGradeColumn(gb, "2C", "sub-len", 1);
  assert.equal(removedRes.removed, true);
  assert.equal(getColumnConfig(removedRes.gradebook, "2C", "sub-len", 1).count, 1);

  // Cannot remove Nota 1
  const blockedRes = removeLastEmptyGradeColumn(removedRes.gradebook, "2C", "sub-len", 1);
  assert.equal(blockedRes.removed, false);
});

test("sortStudentsAlphabetically and parseBulkStudentsText handle Chilean names", () => {
  const parsed = parseBulkStudentsText(
    "1. Soto Morales, Diego Andrés\nAguilera Díaz, Camila Sofía\nCatrileo Melinao Fernanda Belén"
  );
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].apellidoPaterno, "Soto");
  assert.equal(parsed[1].apellidoMaterno, "Díaz");
  assert.equal(parsed[2].nombres, "Fernanda Belén");

  const gb = bulkAddStudentsToGradebook(EMPTY_GRADEBOOK, "2C", parsed).gradebook;
  const sorted = sortStudentsAlphabetically(gb.students);
  assert.equal(sorted[0].apellidoPaterno, "Aguilera");
  assert.equal(sorted[1].apellidoPaterno, "Catrileo");
  assert.equal(sorted[2].apellidoPaterno, "Soto");
});

test("course subject order defaults to Plan Común before Especialidad and allows reorder/reset", () => {
  const school = createInitialGuacoldaData();
  const sampleGb = createSampleGradebook(school);
  const full = { ...school, gradebook: sampleGb };
  const course3 = school.courses.find((c) => c.grade === 3);
  assert.ok(course3);

  const initial = getOrderedSubjectsForCourse(full, course3.id);
  assert.ok(initial.length >= 2);
  const firstId = initial[0].id;
  const secondId = initial[1].id;

  const movedGb = moveCourseSubjectInOrder(full, course3.id, firstId, "down");
  const moved = getOrderedSubjectsForCourse({ ...full, gradebook: movedGb }, course3.id);
  assert.equal(moved[0].id, secondId);
  assert.equal(moved[1].id, firstId);

  const resetGb = resetCourseSubjectOrder(movedGb, course3.id);
  const restored = getOrderedSubjectsForCourse({ ...full, gradebook: resetGb }, course3.id);
  assert.equal(restored[0].id, firstId);
});

test("permissions enforce Admin, Docente, and Profesor Jefe access boundaries", () => {
  const school = createInitialGuacoldaData();
  const homeroomTeacher = school.teachers.find((t) => Boolean(t.homeroomCourseId));
  assert.ok(homeroomTeacher && homeroomTeacher.homeroomCourseId);

  const entry = school.entries.find((e) => e.teacherId === homeroomTeacher.id);
  assert.ok(entry);

  assert.equal(
    canEditCourseSubject(school, { mode: "administrador", activeTeacherId: null }, "any", "any"),
    true
  );
  assert.equal(
    canEditCourseSubject(
      school,
      { mode: "docente", activeTeacherId: homeroomTeacher.id },
      entry.courseId,
      entry.subjectId
    ),
    true
  );
  assert.equal(
    canEditCourseSubject(
      school,
      { mode: "docente", activeTeacherId: homeroomTeacher.id },
      entry.courseId,
      "sub-nonexistent"
    ),
    false
  );
  assert.equal(
    canViewCourseSummary(
      school,
      { mode: "profesor_jefe", activeTeacherId: homeroomTeacher.id },
      homeroomTeacher.homeroomCourseId
    ),
    true
  );
  assert.equal(
    canViewCourseSummary(
      school,
      { mode: "docente", activeTeacherId: homeroomTeacher.id },
      homeroomTeacher.homeroomCourseId
    ),
    false
  );
});
