import {
  CourseSubjectGradesConfig,
  GradeColumnConfig,
  GradePeriod,
  GradeRecord,
  GradebookData,
  SchoolData,
  SemesterNumber,
  Student,
  Subject,
  SystemRole,
  Teacher,
  ViewSimulationState,
  getSubjectPlans,
  isDualDivisionSubject,
  isSpecialtySubject,
} from "../types/schedule";

export const EMPTY_GRADEBOOK: GradebookData = {
  students: [],
  columns: [],
  grades: [],
  subjectOrderByCourse: {},
};

/**
 * Truncates a numeric value to exactly one decimal place (no rounding).
 * Example: 6.46 -> 6.4, 6.25 -> 6.2.
 * Uses a tiny epsilon to guard against IEEE-754 artifacts like 6.3999999999999995.
 */
export function truncateToTenth(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.floor(value * 10 + 1e-9) / 10;
}

/**
 * Formats a grade using Chilean comma notation (e.g. 6,4) or an em dash if null.
 */
export function formatGrade(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return value.toFixed(1).replace(".", ",");
}

/**
 * Parses a user-entered grade string accepting comma or dot decimals.
 * Valid range is [2.0, 7.0]. Empty string returns { ok: true, value: null }.
 */
export function parseGradeInput(
  raw: string
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: null };
  const normalized = trimmed.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return { ok: false, error: "Ingresa una nota numérica entre 2,0 y 7,0." };
  }
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 2.0 || parsed > 7.0) {
    return { ok: false, error: "La nota debe estar entre 2,0 y 7,0." };
  }
  return { ok: true, value: truncateToTenth(parsed) };
}

export function getEffectiveSystemRole(teacher: Teacher): SystemRole {
  if (teacher.systemRole) {
    if (teacher.systemRole === "administrador") return "administrador";
    if (teacher.systemRole === "profesor_jefe" && teacher.homeroomCourseId) {
      return "profesor_jefe";
    }
    if (teacher.systemRole === "docente" && !teacher.homeroomCourseId) {
      return "docente";
    }
  }
  return teacher.homeroomCourseId ? "profesor_jefe" : "docente";
}

export function formatStudentFullName(student: Student): string {
  const surnames = [student.apellidoPaterno, student.apellidoMaterno]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" ");
  const givenNames = student.nombres.trim();
  if (surnames && givenNames) return `${surnames}, ${givenNames}`;
  return surnames || givenNames || "Sin nombre";
}

export function sortStudentsAlphabetically(students: Student[]): Student[] {
  return [...students].sort((a, b) => {
    const pCmp = a.apellidoPaterno.localeCompare(b.apellidoPaterno, "es-CL", {
      sensitivity: "base",
    });
    if (pCmp !== 0) return pCmp;
    const mCmp = a.apellidoMaterno.localeCompare(b.apellidoMaterno, "es-CL", {
      sensitivity: "base",
    });
    if (mCmp !== 0) return mCmp;
    return a.nombres.localeCompare(b.nombres, "es-CL", {
      sensitivity: "base",
    });
  });
}

export function getStudentsForCourse(
  gradebook: GradebookData | undefined,
  courseId: string
): Student[] {
  if (!gradebook) return [];
  return sortStudentsAlphabetically(
    gradebook.students.filter((s) => s.courseId === courseId)
  );
}

/**
 * Parses pasted lines into structured Chilean student names.
 * Supports:
 * - "Apellido1 Apellido2, Nombre1 Nombre2"
 * - "1. Apellido1 Apellido2, Nombre1 Nombre2"
 * - "Apellido1 Apellido2 Nombre1 Nombre2"
 */
export function parseBulkStudentsText(
  text: string
): Array<{ apellidoPaterno: string; apellidoMaterno: string; nombres: string }> {
  const results: Array<{
    apellidoPaterno: string;
    apellidoMaterno: string;
    nombres: string;
  }> = [];

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+[.)\-\s]+/, "").trim())
    .filter(Boolean);

  for (const line of lines) {
    if (line.includes(",")) {
      const [rawSurnames, ...rest] = line.split(",");
      const surnameParts = rawSurnames.trim().split(/\s+/).filter(Boolean);
      const nombres = rest.join(" ").trim();
      if (surnameParts.length === 0 && !nombres) continue;
      results.push({
        apellidoPaterno: surnameParts[0] ?? "",
        apellidoMaterno: surnameParts.slice(1).join(" "),
        nombres: nombres || "Sin nombre",
      });
    } else {
      const parts = line.split(/\s+/).filter(Boolean);
      if (parts.length === 1) {
        results.push({
          apellidoPaterno: parts[0],
          apellidoMaterno: "",
          nombres: "",
        });
      } else if (parts.length === 2) {
        results.push({
          apellidoPaterno: parts[0],
          apellidoMaterno: "",
          nombres: parts[1],
        });
      } else {
        results.push({
          apellidoPaterno: parts[0],
          apellidoMaterno: parts[1],
          nombres: parts.slice(2).join(" "),
        });
      }
    }
  }
  return results;
}

export function getGradebook(data: Pick<SchoolData, "gradebook">): GradebookData {
  return data.gradebook ?? EMPTY_GRADEBOOK;
}

export function makeGradeKey(
  studentId: string,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber,
  slotIndex: number
): string {
  return `${studentId}|${courseId}|${subjectId}|${semester}|${slotIndex}`;
}

export function getColumnConfig(
  gradebook: GradebookData,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber
): GradeColumnConfig {
  const found = gradebook.columns.find(
    (c) => c.courseId === courseId && c.subjectId === subjectId
  );
  const raw = found?.semesters?.[semester];
  if (!raw) return { count: 1, lockedIndices: [] };
  return {
    count: Math.max(1, Math.min(20, raw.count)),
    lockedIndices: Array.isArray(raw.lockedIndices) ? raw.lockedIndices : [],
  };
}

export function isColumnLocked(
  gradebook: GradebookData,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber,
  slotIndex: number
): boolean {
  return getColumnConfig(gradebook, courseId, subjectId, semester).lockedIndices.includes(
    slotIndex
  );
}

export function buildGradeLookup(
  gradebook: GradebookData
): Map<string, number> {
  const map = new Map<string, number>();
  for (const g of gradebook.grades) {
    if (g.value !== null && Number.isFinite(g.value)) {
      map.set(
        makeGradeKey(g.studentId, g.courseId, g.subjectId, g.semester, g.slotIndex),
        g.value
      );
    }
  }
  return map;
}

export function calculateSemesterAverageFromLookup(
  lookup: Map<string, number>,
  studentId: string,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber,
  columnCount: number
): number | null {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < columnCount; i++) {
    const val = lookup.get(
      makeGradeKey(studentId, courseId, subjectId, semester, i)
    );
    if (val !== undefined && Number.isFinite(val)) {
      sum += val;
      count += 1;
    }
  }
  if (count === 0) return null;
  return truncateToTenth(sum / count);
}

export function calculateSemesterSubjectAverage(
  gradebook: GradebookData,
  studentId: string,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber,
  lookup?: Map<string, number>
): number | null {
  const map = lookup ?? buildGradeLookup(gradebook);
  const colCfg = getColumnConfig(gradebook, courseId, subjectId, semester);
  return calculateSemesterAverageFromLookup(
    map,
    studentId,
    courseId,
    subjectId,
    semester,
    colCfg.count
  );
}

export interface AnnualSubjectAverage {
  value: number | null;
  s1: number | null;
  s2: number | null;
  isPartialS1: boolean;
}

/**
 * Calculates annual subject average:
 * - Both S1 and S2 exist: truncate((s1_truncated + s2_truncated) / 2).
 * - Only S1 exists (confirmed decision): temporarily returns s1_truncated with isPartialS1: true.
 * - Only S2 exists: returns s2_truncated.
 */
export function calculateAnnualSubjectAverage(
  gradebook: GradebookData,
  studentId: string,
  courseId: string,
  subjectId: string,
  lookup?: Map<string, number>
): AnnualSubjectAverage {
  const map = lookup ?? buildGradeLookup(gradebook);
  const s1 = calculateSemesterSubjectAverage(
    gradebook,
    studentId,
    courseId,
    subjectId,
    1,
    map
  );
  const s2 = calculateSemesterSubjectAverage(
    gradebook,
    studentId,
    courseId,
    subjectId,
    2,
    map
  );

  if (s1 !== null && s2 !== null) {
    return {
      value: truncateToTenth((s1 + s2) / 2),
      s1,
      s2,
      isPartialS1: false,
    };
  }
  if (s1 !== null) {
    return { value: s1, s1, s2: null, isPartialS1: true };
  }
  if (s2 !== null) {
    return { value: s2, s1: null, s2, isPartialS1: false };
  }
  return { value: null, s1: null, s2: null, isPartialS1: false };
}

export type RetentionRiskStatus =
  | "sin_notas"
  | "promovido"
  | "promovido_obs"
  | "riesgo_1_rojo"
  | "riesgo_2_rojos"
  | "reprobado_automatico"
  | "riesgo_promedio";

export interface RetentionRiskAssessment {
  status: RetentionRiskStatus;
  redCount: number;
  requiredAverage: number | null;
  isAtRisk: boolean;
  label: string;
  shortLabel: string;
  detail: string;
}

/**
 * Decreto de Evaluación retention risk calculation based on annual truncated subject averages < 4.0:
 * - 1 rojo: requires final general average >= 4.5
 * - 2 rojos: requires final general average >= 5.0
 * - 3+ rojos: automatic retention (reprobado automáticamente)
 */
export function evaluateRetentionRisk(
  finalAverage: number | null,
  redCount: number
): RetentionRiskAssessment {
  if (finalAverage === null) {
    return {
      status: "sin_notas",
      redCount: 0,
      requiredAverage: null,
      isAtRisk: false,
      label: "Sin notas",
      shortLabel: "Sin notas",
      detail: "Aún no hay calificaciones registradas para evaluar.",
    };
  }

  if (redCount >= 3) {
    return {
      status: "reprobado_automatico",
      redCount,
      requiredAverage: null,
      isAtRisk: true,
      label: `Reprueba automático (${redCount} rojos)`,
      shortLabel: `Reprueba (${redCount} rojos)`,
      detail: `Con ${redCount} promedios anuales insuficientes (< 4,0) reprueba automáticamente según Decreto de Evaluación.`,
    };
  }

  if (redCount === 2) {
    if (finalAverage < 5.0) {
      return {
        status: "riesgo_2_rojos",
        redCount: 2,
        requiredAverage: 5.0,
        isAtRisk: true,
        label: "Riesgo · Requiere prom. ≥ 5,0",
        shortLabel: "Riesgo (req. 5,0)",
        detail: `Tiene 2 promedios anuales bajo 4,0 y su promedio general (${formatGrade(finalAverage)}) no alcanza el 5,0 exigido.`,
      };
    }
    return {
      status: "promovido_obs",
      redCount: 2,
      requiredAverage: 5.0,
      isAtRisk: false,
      label: "En norma · 2 rojos (≥ 5,0)",
      shortLabel: "En norma (2 rojos)",
      detail: `Tiene 2 promedios anuales bajo 4,0, pero cumple el promedio general exigido (≥ 5,0).`,
    };
  }

  if (redCount === 1) {
    if (finalAverage < 4.5) {
      return {
        status: "riesgo_1_rojo",
        redCount: 1,
        requiredAverage: 4.5,
        isAtRisk: true,
        label: "Riesgo · Requiere prom. ≥ 4,5",
        shortLabel: "Riesgo (req. 4,5)",
        detail: `Tiene 1 promedio anual bajo 4,0 y su promedio general (${formatGrade(finalAverage)}) no alcanza el 4,5 exigido.`,
      };
    }
    return {
      status: "promovido_obs",
      redCount: 1,
      requiredAverage: 4.5,
      isAtRisk: false,
      label: "En norma · 1 rojo (≥ 4,5)",
      shortLabel: "En norma (1 rojo)",
      detail: `Tiene 1 promedio anual bajo 4,0, pero cumple el promedio general exigido (≥ 4,5).`,
    };
  }

  if (finalAverage < 4.0) {
    return {
      status: "riesgo_promedio",
      redCount: 0,
      requiredAverage: 4.0,
      isAtRisk: true,
      label: "Riesgo · Promedio < 4,0",
      shortLabel: "Riesgo (< 4,0)",
      detail: `Su promedio general (${formatGrade(finalAverage)}) está bajo 4,0.`,
    };
  }

  return {
    status: "promovido",
    redCount: 0,
    requiredAverage: 4.0,
    isAtRisk: false,
    label: "Promovido",
    shortLabel: "Promovido",
    detail: "Sin promedios anuales insuficientes (< 4,0).",
  };
}

function defaultSubjectSortRank(subject: Subject): number {
  const plans = getSubjectPlans(subject);
  if (plans.includes("plan_general")) return 0;
  if (isSpecialtySubject(subject)) return 1;
  return 2; // Jefatura / Orientación
}

/**
 * Returns subjects taught in a course (derived from requirements + schedule entries + graded subjects),
 * ordered by Admin's custom course order if set, otherwise Plan Común first and Especialidad TP after.
 * Non-graded homeroom Consejo de Curso can still be included if in requirements, placed at end.
 */
export function getOrderedSubjectsForCourse(
  data: SchoolData,
  courseId: string
): Subject[] {
  const subjectIds = new Set<string>();
  for (const r of data.requirements) {
    if (r.courseId === courseId) subjectIds.add(r.subjectId);
  }
  for (const e of data.entries) {
    if (e.courseId === courseId) subjectIds.add(e.subjectId);
  }
  const gb = getGradebook(data);
  for (const g of gb.grades) {
    if (g.courseId === courseId) subjectIds.add(g.subjectId);
  }

  const subjectMap = new Map(data.subjects.map((s) => [s.id, s]));
  const available = Array.from(subjectIds)
    .map((id) => subjectMap.get(id))
    .filter((s): s is Subject => Boolean(s));

  const customOrder = gb.subjectOrderByCourse[courseId];
  const orderIndex = new Map<string, number>();
  if (Array.isArray(customOrder)) {
    customOrder.forEach((id, idx) => orderIndex.set(id, idx));
  }

  return available.sort((a, b) => {
    const idxA = orderIndex.get(a.id);
    const idxB = orderIndex.get(b.id);
    if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
    if (idxA !== undefined) return -1;
    if (idxB !== undefined) return 1;
    const rankA = defaultSubjectSortRank(a);
    const rankB = defaultSubjectSortRank(b);
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name, "es-CL");
  });
}

export interface StudentSubjectAverageEntry {
  subjectId: string;
  value: number | null;
  s1: number | null;
  s2: number | null;
  isPartialS1: boolean;
}

export interface StudentCourseSummary {
  student: Student;
  subjects: StudentSubjectAverageEntry[];
  periodAverage: number | null;
  annualAverage: number | null;
  redSubjectIds: string[];
  redCount: number;
  hasPartialS1Only: boolean;
  risk: RetentionRiskAssessment;
}

export function calculateStudentCourseSummary(
  data: SchoolData,
  student: Student,
  courseId: string,
  period: GradePeriod,
  orderedSubjects?: Subject[],
  lookup?: Map<string, number>
): StudentCourseSummary {
  const gb = getGradebook(data);
  const subjects = orderedSubjects ?? getOrderedSubjectsForCourse(data, courseId);
  const map = lookup ?? buildGradeLookup(gb);

  const subjectResults: StudentSubjectAverageEntry[] = subjects.map((subj) => {
    const annual = calculateAnnualSubjectAverage(
      gb,
      student.id,
      courseId,
      subj.id,
      map
    );
    const value =
      period === "s1" ? annual.s1 : period === "s2" ? annual.s2 : annual.value;
    return {
      subjectId: subj.id,
      value,
      s1: annual.s1,
      s2: annual.s2,
      isPartialS1: annual.isPartialS1,
    };
  });

  const periodValues = subjectResults
    .map((r) => r.value)
    .filter((v): v is number => v !== null);
  const periodAverage =
    periodValues.length > 0
      ? truncateToTenth(
          periodValues.reduce((sum, v) => sum + v, 0) / periodValues.length
        )
      : null;

  const annualValues = subjectResults
    .map((r) =>
      r.s1 !== null && r.s2 !== null
        ? truncateToTenth((r.s1 + r.s2) / 2)
        : r.s1 !== null
          ? r.s1
          : r.s2
    )
    .filter((v): v is number => v !== null);

  const annualAverage =
    annualValues.length > 0
      ? truncateToTenth(
          annualValues.reduce((sum, v) => sum + v, 0) / annualValues.length
        )
      : null;

  const redSubjectIds = subjectResults
    .filter((r) => {
      const annualVal =
        r.s1 !== null && r.s2 !== null
          ? truncateToTenth((r.s1 + r.s2) / 2)
          : r.s1 !== null
            ? r.s1
            : r.s2;
      return annualVal !== null && annualVal < 4.0;
    })
    .map((r) => r.subjectId);

  const hasPartialS1Only =
    subjectResults.some((r) => r.s1 !== null) &&
    subjectResults.every((r) => r.s2 === null);

  const risk = evaluateRetentionRisk(annualAverage, redSubjectIds.length);

  return {
    student,
    subjects: subjectResults,
    periodAverage,
    annualAverage,
    redSubjectIds,
    redCount: redSubjectIds.length,
    hasPartialS1Only,
    risk,
  };
}

export function getCourseSummaries(
  data: SchoolData,
  courseId: string,
  period: GradePeriod
): {
  subjects: Subject[];
  summaries: StudentCourseSummary[];
} {
  const gb = getGradebook(data);
  const subjects = getOrderedSubjectsForCourse(data, courseId);
  const students = getStudentsForCourse(gb, courseId);
  const lookup = buildGradeLookup(gb);
  const summaries = students.map((student) =>
    calculateStudentCourseSummary(data, student, courseId, period, subjects, lookup)
  );
  return { subjects, summaries };
}

/**
 * Resolves all (courseId, subjectId) pairs taught by a given teacher,
 * combining timetable entries and course-subject requirements.
 */
export function getTeacherTaughtPairs(
  data: SchoolData,
  teacherId: string
): Array<{ courseId: string; subjectId: string }> {
  const seen = new Set<string>();
  const pairs: Array<{ courseId: string; subjectId: string }> = [];
  const push = (courseId: string, subjectId: string) => {
    const key = `${courseId}|${subjectId}`;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ courseId, subjectId });
  };

  for (const e of data.entries) {
    if (e.teacherId === teacherId || e.secondaryTeacherId === teacherId) {
      push(e.courseId, e.subjectId);
    }
  }
  for (const r of data.requirements) {
    if (r.preferredTeacherId === teacherId || r.secondaryTeacherId === teacherId) {
      push(r.courseId, r.subjectId);
    }
  }

  return pairs;
}

export function makeDivisionPairKey(courseId: string, subjectId: string): string {
  return `${courseId}|${subjectId}`;
}

export function getStudentDivision(
  gradebook: GradebookData | undefined,
  courseId: string,
  subjectId: string,
  studentId: string
): 0 | 1 | null {
  const val =
    gradebook?.subjectDivisions?.[makeDivisionPairKey(courseId, subjectId)]?.[
      studentId
    ];
  return val === 0 || val === 1 ? val : null;
}

/**
 * Determines which division a teacher owns for a dual-division subject (e.g., Artes Visuales = 0, Música = 1).
 * Returns "both" for non-dual subjects or if the teacher is assigned to both slots.
 */
export function getTeacherDivisionForSubject(
  data: SchoolData,
  teacherId: string,
  courseId: string,
  subjectId: string
): 0 | 1 | "both" | null {
  const subject = data.subjects.find((s) => s.id === subjectId);
  if (!isDualDivisionSubject(subject)) {
    const teaches = getTeacherTaughtPairs(data, teacherId).some(
      (p) => p.courseId === courseId && p.subjectId === subjectId
    );
    return teaches ? "both" : null;
  }

  let hasPrimary = false;
  let hasSecondary = false;

  for (const e of data.entries) {
    if (e.courseId !== courseId || e.subjectId !== subjectId) continue;
    if (e.teacherId === teacherId) hasPrimary = true;
    if (e.secondaryTeacherId === teacherId) hasSecondary = true;
  }
  for (const r of data.requirements) {
    if (r.courseId !== courseId || r.subjectId !== subjectId) continue;
    if (r.preferredTeacherId === teacherId) hasPrimary = true;
    if (r.secondaryTeacherId === teacherId) hasSecondary = true;
  }

  if (hasPrimary && hasSecondary) return "both";
  if (hasPrimary) return 0;
  if (hasSecondary) return 1;
  return null;
}

export function setStudentDivision(
  gradebook: GradebookData,
  courseId: string,
  subjectId: string,
  studentId: string,
  division: 0 | 1 | null
): GradebookData {
  const key = makeDivisionPairKey(courseId, subjectId);
  const existingMap = { ...(gradebook.subjectDivisions?.[key] ?? {}) };
  if (division === null) {
    delete existingMap[studentId];
  } else {
    existingMap[studentId] = division;
  }
  const nextDivisions = { ...(gradebook.subjectDivisions ?? {}) };
  if (Object.keys(existingMap).length === 0) {
    delete nextDivisions[key];
  } else {
    nextDivisions[key] = existingMap;
  }
  return {
    ...gradebook,
    subjectDivisions: nextDivisions,
  };
}

export function splitCourseStudentsEvenly(
  gradebook: GradebookData,
  courseId: string,
  subjectId: string
): GradebookData {
  const students = getStudentsForCourse(gradebook, courseId);
  const key = makeDivisionPairKey(courseId, subjectId);
  const nextMap: Record<string, 0 | 1> = {};
  const midpoint = Math.ceil(students.length / 2);
  students.forEach((student, idx) => {
    nextMap[student.id] = idx < midpoint ? 0 : 1;
  });
  return {
    ...gradebook,
    subjectDivisions: {
      ...(gradebook.subjectDivisions ?? {}),
      [key]: nextMap,
    },
  };
}

export function canEditCourseSubject(
  data: SchoolData,
  activeView: ViewSimulationState,
  courseId: string,
  subjectId: string
): boolean {
  if (activeView.mode === "administrador") return true;
  if (!activeView.activeTeacherId) return false;
  return getTeacherTaughtPairs(data, activeView.activeTeacherId).some(
    (p) => p.courseId === courseId && p.subjectId === subjectId
  );
}

export function canViewCourseSummary(
  data: SchoolData,
  activeView: ViewSimulationState,
  courseId: string
): boolean {
  if (activeView.mode === "administrador") return true;
  if (!activeView.activeTeacherId) return false;
  const teacher = data.teachers.find((t) => t.id === activeView.activeTeacherId);
  if (!teacher) return false;
  if (
    activeView.mode === "profesor_jefe" &&
    teacher.homeroomCourseId === courseId
  ) {
    return true;
  }
  return false;
}

export interface SubjectStatsRow {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  isSpecialty: boolean;
  average: number | null;
  gradedStudentCount: number;
  failingGradesCount: number;
  totalGradesCount: number;
  failingAveragesCount: number;
  courseCount: number;
}

export interface CourseStatsSummary {
  courseId: string;
  courseName: string;
  studentCount: number;
  courseAverage: number | null;
  atRiskStudents: StudentCourseSummary[];
  autoFailStudents: StudentCourseSummary[];
  promotedCount: number;
  failingGradesTotal: number;
  failingAveragesTotal: number;
  subjectStats: SubjectStatsRow[];
  bestSubjects: SubjectStatsRow[];
  worstSubjects: SubjectStatsRow[];
}

export function computeCourseStatistics(
  data: SchoolData,
  courseId: string,
  period: GradePeriod
): CourseStatsSummary {
  const course = data.courses.find((c) => c.id === courseId);
  const gb = getGradebook(data);
  const lookup = buildGradeLookup(gb);
  const { subjects, summaries } = getCourseSummaries(data, courseId, period);

  const avgList = summaries
    .map((s) => s.periodAverage)
    .filter((v): v is number => v !== null);
  const courseAverage =
    avgList.length > 0
      ? truncateToTenth(avgList.reduce((acc, v) => acc + v, 0) / avgList.length)
      : null;

  const atRiskStudents = summaries
    .filter((s) => s.risk.isAtRisk)
    .sort((a, b) => {
      if (b.redCount !== a.redCount) return b.redCount - a.redCount;
      return (a.annualAverage ?? 0) - (b.annualAverage ?? 0);
    });
  const autoFailStudents = summaries.filter(
    (s) => s.risk.status === "reprobado_automatico"
  );
  const promotedCount = summaries.filter(
    (s) => !s.risk.isAtRisk && s.annualAverage !== null
  ).length;

  let failingGradesTotal = 0;
  let failingAveragesTotal = 0;

  const subjectStats: SubjectStatsRow[] = subjects.map((subj) => {
    const subjAverages: number[] = [];
    let failingGradesCount = 0;
    let totalGradesCount = 0;
    let failingAveragesCount = 0;

    for (const s of summaries) {
      const entry = s.subjects.find((x) => x.subjectId === subj.id);
      if (entry && entry.value !== null) {
        subjAverages.push(entry.value);
        if (entry.value < 4.0) failingAveragesCount += 1;
      }
      const semestersToCount: SemesterNumber[] =
        period === "s1" ? [1] : period === "s2" ? [2] : [1, 2];
      for (const sem of semestersToCount) {
        const colCfg = getColumnConfig(gb, courseId, subj.id, sem);
        for (let i = 0; i < colCfg.count; i++) {
          const val = lookup.get(makeGradeKey(s.student.id, courseId, subj.id, sem, i));
          if (val !== undefined) {
            totalGradesCount += 1;
            if (val < 4.0) failingGradesCount += 1;
          }
        }
      }
    }

    failingGradesTotal += failingGradesCount;
    failingAveragesTotal += failingAveragesCount;

    const avg =
      subjAverages.length > 0
        ? truncateToTenth(
            subjAverages.reduce((acc, v) => acc + v, 0) / subjAverages.length
          )
        : null;

    return {
      subjectId: subj.id,
      subjectName: subj.name,
      subjectCode: subj.code,
      isSpecialty: isSpecialtySubject(subj),
      average: avg,
      gradedStudentCount: subjAverages.length,
      failingGradesCount,
      totalGradesCount,
      failingAveragesCount,
      courseCount: 1,
    };
  });

  const gradedSubjects = subjectStats.filter((s) => s.average !== null);
  const bestSubjects = [...gradedSubjects].sort(
    (a, b) => (b.average ?? 0) - (a.average ?? 0)
  );
  const worstSubjects = [...gradedSubjects].sort(
    (a, b) => (a.average ?? 0) - (b.average ?? 0)
  );

  return {
    courseId,
    courseName: course?.name ?? courseId,
    studentCount: summaries.length,
    courseAverage,
    atRiskStudents,
    autoFailStudents,
    promotedCount,
    failingGradesTotal,
    failingAveragesTotal,
    subjectStats,
    bestSubjects,
    worstSubjects,
  };
}

export interface GeneralStatisticsSummary {
  totalStudents: number;
  generalAverage: number | null;
  totalAtRisk: number;
  totalAutoFail: number;
  totalPromoted: number;
  totalFailingGrades: number;
  totalFailingAverages: number;
  courseSummaries: CourseStatsSummary[];
  subjectRankings: SubjectStatsRow[];
  bestSubjects: SubjectStatsRow[];
  worstSubjects: SubjectStatsRow[];
  mostFailingGradesSubjects: SubjectStatsRow[];
  mostFailingAveragesSubjects: SubjectStatsRow[];
}

export function computeGeneralStatistics(
  data: SchoolData,
  period: GradePeriod
): GeneralStatisticsSummary {
  const courseSummaries = data.courses.map((c) =>
    computeCourseStatistics(data, c.id, period)
  );

  const totalStudents = courseSummaries.reduce((s, c) => s + c.studentCount, 0);
  const totalAtRisk = courseSummaries.reduce(
    (s, c) => s + c.atRiskStudents.length,
    0
  );
  const totalAutoFail = courseSummaries.reduce(
    (s, c) => s + c.autoFailStudents.length,
    0
  );
  const totalPromoted = courseSummaries.reduce((s, c) => s + c.promotedCount, 0);
  const totalFailingGrades = courseSummaries.reduce(
    (s, c) => s + c.failingGradesTotal,
    0
  );
  const totalFailingAverages = courseSummaries.reduce(
    (s, c) => s + c.failingAveragesTotal,
    0
  );

  const courseAvgs = courseSummaries
    .map((c) => c.courseAverage)
    .filter((v): v is number => v !== null);
  const generalAverage =
    courseAvgs.length > 0
      ? truncateToTenth(
          courseAvgs.reduce((acc, v) => acc + v, 0) / courseAvgs.length
        )
      : null;

  // Aggregate by subjectId across courses
  const bySubject = new Map<
    string,
    {
      subjectId: string;
      subjectName: string;
      subjectCode: string;
      isSpecialty: boolean;
      avgSum: number;
      avgCount: number;
      gradedStudentCount: number;
      failingGradesCount: number;
      totalGradesCount: number;
      failingAveragesCount: number;
      courseCount: number;
    }
  >();

  for (const cs of courseSummaries) {
    for (const row of cs.subjectStats) {
      const existing = bySubject.get(row.subjectId);
      if (!existing) {
        bySubject.set(row.subjectId, {
          subjectId: row.subjectId,
          subjectName: row.subjectName,
          subjectCode: row.subjectCode,
          isSpecialty: row.isSpecialty,
          avgSum: row.average !== null ? row.average : 0,
          avgCount: row.average !== null ? 1 : 0,
          gradedStudentCount: row.gradedStudentCount,
          failingGradesCount: row.failingGradesCount,
          totalGradesCount: row.totalGradesCount,
          failingAveragesCount: row.failingAveragesCount,
          courseCount: 1,
        });
      } else {
        if (row.average !== null) {
          existing.avgSum += row.average;
          existing.avgCount += 1;
        }
        existing.gradedStudentCount += row.gradedStudentCount;
        existing.failingGradesCount += row.failingGradesCount;
        existing.totalGradesCount += row.totalGradesCount;
        existing.failingAveragesCount += row.failingAveragesCount;
        existing.courseCount += 1;
      }
    }
  }

  const subjectRankings: SubjectStatsRow[] = Array.from(bySubject.values()).map(
    (item) => ({
      subjectId: item.subjectId,
      subjectName: item.subjectName,
      subjectCode: item.subjectCode,
      isSpecialty: item.isSpecialty,
      average:
        item.avgCount > 0 ? truncateToTenth(item.avgSum / item.avgCount) : null,
      gradedStudentCount: item.gradedStudentCount,
      failingGradesCount: item.failingGradesCount,
      totalGradesCount: item.totalGradesCount,
      failingAveragesCount: item.failingAveragesCount,
      courseCount: item.courseCount,
    })
  );

  const gradedRankings = subjectRankings.filter((r) => r.average !== null);

  return {
    totalStudents,
    generalAverage,
    totalAtRisk,
    totalAutoFail,
    totalPromoted,
    totalFailingGrades,
    totalFailingAverages,
    courseSummaries,
    subjectRankings,
    bestSubjects: [...gradedRankings].sort(
      (a, b) => (b.average ?? 0) - (a.average ?? 0)
    ),
    worstSubjects: [...gradedRankings].sort(
      (a, b) => (a.average ?? 0) - (b.average ?? 0)
    ),
    mostFailingGradesSubjects: [...gradedRankings].sort(
      (a, b) => b.failingGradesCount - a.failingGradesCount
    ),
    mostFailingAveragesSubjects: [...gradedRankings].sort(
      (a, b) => b.failingAveragesCount - a.failingAveragesCount
    ),
  };
}

// ============================================================================
// Pure Gradebook State Mutations
// ============================================================================

export function upsertGradeValue(
  gradebook: GradebookData,
  record: GradeRecord
): GradebookData {
  const filtered = gradebook.grades.filter(
    (g) =>
      !(
        g.studentId === record.studentId &&
        g.courseId === record.courseId &&
        g.subjectId === record.subjectId &&
        g.semester === record.semester &&
        g.slotIndex === record.slotIndex
      )
  );
  if (record.value === null) {
    return { ...gradebook, grades: filtered };
  }
  return { ...gradebook, grades: [...filtered, record] };
}

function updateColumnConfig(
  gradebook: GradebookData,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber,
  updater: (prev: GradeColumnConfig) => GradeColumnConfig
): GradebookData {
  const idx = gradebook.columns.findIndex(
    (c) => c.courseId === courseId && c.subjectId === subjectId
  );
  if (idx === -1) {
    const base: CourseSubjectGradesConfig = {
      courseId,
      subjectId,
      semesters: {
        1: { count: 1, lockedIndices: [] },
        2: { count: 1, lockedIndices: [] },
      },
    };
    base.semesters[semester] = updater(base.semesters[semester]);
    return { ...gradebook, columns: [...gradebook.columns, base] };
  }

  const nextColumns = gradebook.columns.map((c, i) => {
    if (i !== idx) return c;
    return {
      ...c,
      semesters: {
        ...c.semesters,
        [semester]: updater(c.semesters[semester]),
      },
    };
  });
  return { ...gradebook, columns: nextColumns };
}

export function addGradeColumn(
  gradebook: GradebookData,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber
): GradebookData {
  return updateColumnConfig(gradebook, courseId, subjectId, semester, (prev) => ({
    ...prev,
    count: Math.min(20, prev.count + 1),
  }));
}

export function removeLastEmptyGradeColumn(
  gradebook: GradebookData,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber
): { gradebook: GradebookData; removed: boolean } {
  const cfg = getColumnConfig(gradebook, courseId, subjectId, semester);
  if (cfg.count <= 1) return { gradebook, removed: false };
  const lastIdx = cfg.count - 1;
  const hasGrades = gradebook.grades.some(
    (g) =>
      g.courseId === courseId &&
      g.subjectId === subjectId &&
      g.semester === semester &&
      g.slotIndex === lastIdx &&
      g.value !== null
  );
  if (hasGrades) return { gradebook, removed: false };
  const next = updateColumnConfig(
    gradebook,
    courseId,
    subjectId,
    semester,
    (prev) => ({
      count: Math.max(1, prev.count - 1),
      lockedIndices: prev.lockedIndices.filter((idx) => idx < prev.count - 1),
    })
  );
  return { gradebook: next, removed: true };
}

export function toggleGradeColumnLock(
  gradebook: GradebookData,
  courseId: string,
  subjectId: string,
  semester: SemesterNumber,
  slotIndex: number
): GradebookData {
  return updateColumnConfig(gradebook, courseId, subjectId, semester, (prev) => {
    const exists = prev.lockedIndices.includes(slotIndex);
    return {
      ...prev,
      lockedIndices: exists
        ? prev.lockedIndices.filter((idx) => idx !== slotIndex)
        : [...prev.lockedIndices, slotIndex].sort((a, b) => a - b),
    };
  });
}

export function moveCourseSubjectInOrder(
  data: SchoolData,
  courseId: string,
  subjectId: string,
  direction: "up" | "down"
): GradebookData {
  const gb = getGradebook(data);
  const current = getOrderedSubjectsForCourse(data, courseId).map((s) => s.id);
  const idx = current.indexOf(subjectId);
  if (idx === -1) return gb;
  const targetIdx = direction === "up" ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= current.length) return gb;
  const next = [...current];
  [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
  return {
    ...gb,
    subjectOrderByCourse: {
      ...gb.subjectOrderByCourse,
      [courseId]: next,
    },
  };
}

export function resetCourseSubjectOrder(
  gradebook: GradebookData,
  courseId: string
): GradebookData {
  const nextMap = { ...gradebook.subjectOrderByCourse };
  delete nextMap[courseId];
  return { ...gradebook, subjectOrderByCourse: nextMap };
}

export function upsertStudentInGradebook(
  gradebook: GradebookData,
  student: Student
): GradebookData {
  const exists = gradebook.students.some((s) => s.id === student.id);
  const nextStudents = exists
    ? gradebook.students.map((s) => (s.id === student.id ? student : s))
    : [...gradebook.students, student];
  return { ...gradebook, students: nextStudents };
}

export function deleteStudentFromGradebook(
  gradebook: GradebookData,
  studentId: string
): GradebookData {
  return {
    ...gradebook,
    students: gradebook.students.filter((s) => s.id !== studentId),
    grades: gradebook.grades.filter((g) => g.studentId !== studentId),
  };
}

export function bulkAddStudentsToGradebook(
  gradebook: GradebookData,
  courseId: string,
  parsed: Array<{ apellidoPaterno: string; apellidoMaterno: string; nombres: string }>
): { gradebook: GradebookData; addedCount: number; skippedCount: number } {
  const existingKeys = new Set(
    gradebook.students
      .filter((s) => s.courseId === courseId)
      .map((s) =>
        `${s.apellidoPaterno}|${s.apellidoMaterno}|${s.nombres}`
          .toLowerCase()
          .replace(/\s+/g, " ")
          .trim()
      )
  );
  const toAdd: Student[] = [];
  let skippedCount = 0;
  const baseTs = Date.now();

  parsed.forEach((item, idx) => {
    const key = `${item.apellidoPaterno}|${item.apellidoMaterno}|${item.nombres}`
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
    if (!key || existingKeys.has(key)) {
      skippedCount += 1;
      return;
    }
    existingKeys.add(key);
    toAdd.push({
      id: `st-${courseId}-${baseTs}-${idx}`,
      courseId,
      apellidoPaterno: item.apellidoPaterno.trim(),
      apellidoMaterno: item.apellidoMaterno.trim(),
      nombres: item.nombres.trim(),
    });
  });

  return {
    gradebook: {
      ...gradebook,
      students: [...gradebook.students, ...toAdd],
    },
    addedCount: toAdd.length,
    skippedCount,
  };
}
