import {
  Course,
  DailyAttendanceRecord,
  SchoolData,
  Student,
  SupportTriggerReason,
  SystemRole,
} from "../types/schedule";
import { getCourseSummaries, truncateToTenth } from "./gradesRules";

export const LOW_ATTENDANCE_THRESHOLD = 85;

export interface SchoolCalendarDay {
  dateIso: string; // YYYY-MM-DD
  dayNumber: number; // 1..31
  dayLabel: string; // "01".."31"
  weekdayShort: string; // "L", "M", "X", "J", "V"
  weekdayLabel: string; // "Lun", "Mar", "Mié", "Jue", "Vie"
}

const WEEKDAY_MAP: Record<number, { short: string; label: string }> = {
  1: { short: "L", label: "Lun" },
  2: { short: "M", label: "Mar" },
  3: { short: "X", label: "Mié" },
  4: { short: "J", label: "Jue" },
  5: { short: "V", label: "Vie" },
};

const MONTH_NAMES_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

export function getLocalChileTodayIso(now: Date = new Date()): string {
  try {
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
    return `${y}-${m}-${d}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function getMonthSchoolDays(monthIso: string): SchoolCalendarDay[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthIso)) return [];
  const [y, m] = monthIso.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days: SchoolCalendarDay[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay();
    if (dow >= 1 && dow <= 5) {
      const dd = String(d).padStart(2, "0");
      const mm = String(m).padStart(2, "0");
      const meta = WEEKDAY_MAP[dow];
      days.push({
        dateIso: `${y}-${mm}-${dd}`,
        dayNumber: d,
        dayLabel: dd,
        weekdayShort: meta.short,
        weekdayLabel: meta.label,
      });
    }
  }
  return days;
}

export function formatMonthLabelEs(monthIso: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthIso)) return monthIso;
  const [y, m] = monthIso.split("-").map(Number);
  return `${MONTH_NAMES_ES[m - 1] ?? m} ${y}`;
}

export function shiftMonthIso(monthIso: string, delta: number): string {
  const [y, m] = monthIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatShortDateEs(dateIso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return dateIso;
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

export function isSchoolDayEditable(
  dateIso: string,
  todayIso: string,
  canEditRole: boolean
): boolean {
  if (!canEditRole) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return false;
  const [y, m, d] = dateIso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (dow < 1 || dow > 5) return false;
  return dateIso.slice(0, 7) === todayIso.slice(0, 7) && dateIso <= todayIso;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(1).replace(".", ",")}%`;
}

export interface StudentAttendanceStats {
  presentCount: number;
  absentCount: number;
  totalDays: number;
  percent: number | null;
  isLowAttendance: boolean;
  isWarning: boolean;
}

export function computeStudentAttendanceStats(
  records: DailyAttendanceRecord[],
  studentId: string,
  options?: { courseId?: string; month?: string; untilDateIso?: string }
): StudentAttendanceStats {
  let presentCount = 0;
  let absentCount = 0;
  for (const r of records) {
    if (r.studentId !== studentId) continue;
    if (options?.courseId && r.courseId !== options.courseId) continue;
    if (options?.month && !r.dateIso.startsWith(options.month)) continue;
    if (options?.untilDateIso && r.dateIso > options.untilDateIso) continue;
    if (r.status === "P") presentCount += 1;
    else if (r.status === "A") absentCount += 1;
  }
  const totalDays = presentCount + absentCount;
  const percent =
    totalDays > 0 ? truncateToTenth((presentCount / totalDays) * 100) : null;
  return {
    presentCount,
    absentCount,
    totalDays,
    percent,
    isLowAttendance: percent !== null && percent < LOW_ATTENDANCE_THRESHOLD,
    isWarning:
      percent !== null &&
      percent >= LOW_ATTENDANCE_THRESHOLD &&
      percent < 90,
  };
}

export interface CourseAttendanceStats {
  courseId: string;
  presentTotal: number;
  absentTotal: number;
  totalRecords: number;
  percent: number | null;
  lowAttendanceStudents: number;
  registeredTodayCount: number;
  totalStudents: number;
  isCompleteToday: boolean;
}

export function computeCourseAttendanceStats(
  records: DailyAttendanceRecord[],
  students: Student[],
  courseId: string,
  todayIso: string,
  month?: string
): CourseAttendanceStats {
  const courseStudents = students.filter((s) => s.courseId === courseId);
  const studentIdSet = new Set(courseStudents.map((s) => s.id));
  let presentTotal = 0;
  let absentTotal = 0;
  const registeredToday = new Set<string>();

  for (const r of records) {
    if (r.courseId !== courseId) continue;
    if (r.dateIso === todayIso && studentIdSet.has(r.studentId)) {
      registeredToday.add(r.studentId);
    }
    if (month && !r.dateIso.startsWith(month)) continue;
    if (r.status === "P") presentTotal += 1;
    else if (r.status === "A") absentTotal += 1;
  }

  let lowAttendanceStudents = 0;
  for (const s of courseStudents) {
    const st = computeStudentAttendanceStats(records, s.id, { courseId, month });
    if (st.isLowAttendance) lowAttendanceStudents += 1;
  }

  const totalRecords = presentTotal + absentTotal;
  const percent =
    totalRecords > 0 ? truncateToTenth((presentTotal / totalRecords) * 100) : null;

  return {
    courseId,
    presentTotal,
    absentTotal,
    totalRecords,
    percent,
    lowAttendanceStudents,
    registeredTodayCount: registeredToday.size,
    totalStudents: courseStudents.length,
    isCompleteToday:
      courseStudents.length > 0 && registeredToday.size >= courseStudents.length,
  };
}

export function getAllowedCoursesForAttendance(
  data: SchoolData,
  role: SystemRole,
  linkedTeacherId: string | null,
  assignedCourseIds?: string[] | null
): Course[] {
  if (
    role === "administrador" ||
    role === "inspector_general" ||
    role === "coordinador_convivencia"
  ) {
    return data.courses;
  }
  if (role === "inspector_piso") {
    if (!assignedCourseIds || assignedCourseIds.length === 0) {
      return data.courses;
    }
    const allowed = new Set(assignedCourseIds);
    return data.courses.filter((c) => allowed.has(c.id));
  }
  if (!linkedTeacherId) return [];
  const teacher = data.teachers.find((t) => t.id === linkedTeacherId);
  const allowed = new Set<string>(teacher?.courseIds ?? []);
  if (role === "profesor_jefe" && teacher?.homeroomCourseId) {
    allowed.add(teacher.homeroomCourseId);
  }
  for (const e of data.entries) {
    if (e.teacherId === linkedTeacherId || e.supportTeacherId === linkedTeacherId) {
      allowed.add(e.courseId);
    }
  }
  for (const r of data.requirements) {
    if (r.preferredTeacherId === linkedTeacherId) {
      allowed.add(r.courseId);
    }
  }
  return data.courses.filter((c) => allowed.has(c.id));
}

export interface StudentSupportAlert {
  student: Student;
  course: Course;
  triggerReason: Exclude<SupportTriggerReason, "preventivo">;
  annualAverage: number | null;
  redCount: number;
  retentionLabel: string | null;
  attendancePercent: number | null;
  absentDays: number;
  totalAttendanceDays: number;
}

export function buildAtRiskStudentAlerts(
  data: SchoolData,
  attendanceRecords: DailyAttendanceRecord[],
  scopeCourseIds: string[] | null // null = all courses
): StudentSupportAlert[] {
  const alerts: StudentSupportAlert[] = [];
  const allowed = scopeCourseIds ? new Set(scopeCourseIds) : null;

  for (const course of data.courses) {
    if (allowed && !allowed.has(course.id)) continue;
    const { summaries } = getCourseSummaries(data, course.id, "anual");

    for (const s of summaries) {
      const att = computeStudentAttendanceStats(attendanceRecords, s.student.id, {
        courseId: course.id,
      });
      const gradeRisk = s.risk.isAtRisk;
      const attRisk = att.isLowAttendance;
      if (!gradeRisk && !attRisk) continue;

      const triggerReason: Exclude<SupportTriggerReason, "preventivo"> =
        gradeRisk && attRisk
          ? "ambos"
          : gradeRisk
            ? "riesgo_repitencia"
            : "inasistencia_alta";

      alerts.push({
        student: s.student,
        course,
        triggerReason,
        annualAverage: s.annualAverage,
        redCount: s.redCount,
        retentionLabel: gradeRisk ? s.risk.shortLabel : null,
        attendancePercent: att.percent,
        absentDays: att.absentCount,
        totalAttendanceDays: att.totalDays,
      });
    }
  }

  return alerts.sort((a, b) => {
    const rank = (r: StudentSupportAlert["triggerReason"]) =>
      r === "ambos" ? 0 : r === "riesgo_repitencia" ? 1 : 2;
    const rDiff = rank(a.triggerReason) - rank(b.triggerReason);
    if (rDiff !== 0) return rDiff;
    const cDiff = a.course.name.localeCompare(b.course.name, "es-CL");
    if (cDiff !== 0) return cDiff;
    return a.student.apellidoPaterno.localeCompare(
      b.student.apellidoPaterno,
      "es-CL"
    );
  });
}
