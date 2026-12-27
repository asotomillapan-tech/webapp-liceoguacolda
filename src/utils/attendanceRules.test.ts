import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  LOW_ATTENDANCE_THRESHOLD,
  computeCourseAttendanceStats,
  computeStudentAttendanceStats,
  formatMonthLabelEs,
  getMonthSchoolDays,
  isSchoolDayEditable,
  shiftMonthIso,
} from "./attendanceRules.ts";
import type { DailyAttendanceRecord } from "../types/schedule.ts";

function makeRecord(
  studentId: string,
  courseId: string,
  dateIso: string,
  status: "P" | "A"
): DailyAttendanceRecord {
  return {
    courseId,
    studentId,
    dateIso,
    status,
    recordedByUserId: "u-insp-1",
    recordedByName: "Inspector Prueba",
    updatedAt: "2026-04-10T12:00:00.000Z",
  };
}

describe("attendanceRules", () => {
  it("generates only Monday-Friday school days for a month", () => {
    const days = getMonthSchoolDays("2026-04");
    assert.ok(days.length >= 20 && days.length <= 23);
    for (const d of days) {
      const dow = new Date(`${d.dateIso}T00:00:00Z`).getUTCDay();
      assert.ok(dow >= 1 && dow <= 5, `${d.dateIso} should be a weekday`);
    }
    assert.equal(formatMonthLabelEs("2026-04"), "Abril 2026");
    assert.equal(shiftMonthIso("2026-01", -1), "2025-12");
    assert.equal(shiftMonthIso("2026-12", 1), "2027-01");
  });

  it("enforces editable window: current month, <= today, Mon-Fri, Inspector role only", () => {
    const today = "2026-04-15"; // Wednesday
    assert.equal(isSchoolDayEditable("2026-04-15", today, true), true);
    assert.equal(isSchoolDayEditable("2026-04-01", today, true), true);
    assert.equal(isSchoolDayEditable("2026-04-16", today, true), false); // future
    assert.equal(isSchoolDayEditable("2026-04-11", today, true), false); // Saturday
    assert.equal(isSchoolDayEditable("2026-04-12", today, true), false); // Sunday
    assert.equal(isSchoolDayEditable("2026-03-31", today, true), false); // previous month
    assert.equal(isSchoolDayEditable("2026-04-15", today, false), false); // non-inspector role
  });

  it("computes binary P/A student and course stats accurately with <85% flag", () => {
    const records: DailyAttendanceRecord[] = [
      // s1: 5/6 = 83.3% (below 85%)
      makeRecord("s1", "1A", "2026-04-01", "P"),
      makeRecord("s1", "1A", "2026-04-02", "P"),
      makeRecord("s1", "1A", "2026-04-03", "P"),
      makeRecord("s1", "1A", "2026-04-06", "P"),
      makeRecord("s1", "1A", "2026-04-07", "P"),
      makeRecord("s1", "1A", "2026-04-08", "A"),
      // s2: 6/6 = 100%
      makeRecord("s2", "1A", "2026-04-01", "P"),
      makeRecord("s2", "1A", "2026-04-02", "P"),
      makeRecord("s2", "1A", "2026-04-03", "P"),
      makeRecord("s2", "1A", "2026-04-06", "P"),
      makeRecord("s2", "1A", "2026-04-07", "P"),
      makeRecord("s2", "1A", "2026-04-08", "P"),
    ];

    const s1 = computeStudentAttendanceStats(records, "s1", { courseId: "1A" });
    assert.equal(s1.presentCount, 5);
    assert.equal(s1.absentCount, 1);
    assert.equal(s1.totalDays, 6);
    assert.equal(s1.percent, 83.3);
    assert.equal(s1.isLowAttendance, true);
    assert.equal(LOW_ATTENDANCE_THRESHOLD, 85);

    const s2 = computeStudentAttendanceStats(records, "s2", { courseId: "1A" });
    assert.equal(s2.percent, 100);
    assert.equal(s2.isLowAttendance, false);

    const students = [
      { id: "s1", courseId: "1A", apellidoPaterno: "A", apellidoMaterno: "B", nombres: "Uno" },
      { id: "s2", courseId: "1A", apellidoPaterno: "C", apellidoMaterno: "D", nombres: "Dos" },
    ];
    const course = computeCourseAttendanceStats(records, students, "1A", "2026-04-08", "2026-04");
    assert.equal(course.presentTotal, 11);
    assert.equal(course.absentTotal, 1);
    assert.equal(course.totalRecords, 12);
    assert.equal(course.percent, 91.6);
    assert.equal(course.lowAttendanceStudents, 1);
    assert.equal(course.isCompleteToday, true);
  });
});
