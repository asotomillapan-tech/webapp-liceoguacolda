import type { PublicUser } from "./auth.ts";

export interface StoredGradeColumn {
  courseId: string;
  subjectId: string;
  semesters: Record<string, { count: number; lockedIndices: number[] }>;
}

export interface StoredGradeRecord {
  studentId: string;
  courseId: string;
  subjectId: string;
  semester: 1 | 2;
  slotIndex: number;
  value: number | null;
}

export interface StoredTeacher {
  id: string;
  name: string;
  email?: string;
  role?: string;
  systemRole?: string;
  subjectIds?: string[];
  subjectDivisions?: Record<string, 0 | 1 | "both">;
  courseIds?: string[];
  homeroomCourseId?: string | null;
  chronologicalHours?: number;
  lectivasHours?: number;
  piePedagogicalHours?: number;
  hoursRoundingPriority?: string;
  maxWeeklyBlocks?: number;
  availability?: Record<string, string[]>;
  [key: string]: unknown;
}

export interface StoredCourse {
  id: string;
  name: string;
  grade: number;
  section: string;
  specialty: string;
  room: string;
  [key: string]: unknown;
}

export interface StoredSubject {
  id: string;
  name: string;
  code: string;
  isDualDivision?: boolean;
  divisionLabels?: [string, string];
  [key: string]: unknown;
}

export interface StoredEntry {
  id: string;
  courseId: string;
  day: string;
  blockId: string;
  subjectId: string;
  teacherId: string;
  supportTeacherId?: string | null;
  secondaryTeacherId?: string | null;
  room?: string;
  secondaryRoom?: string;
  [key: string]: unknown;
}

export interface StoredRequirement {
  courseId: string;
  subjectId: string;
  weeklyHours: number;
  preferredTeacherId?: string;
  supportTeacherId?: string;
  secondaryTeacherId?: string;
  room?: string;
  secondaryRoom?: string;
  [key: string]: unknown;
}

export interface StoredStudent {
  id: string;
  courseId: string;
  apellidoPaterno: string;
  apellidoMaterno?: string;
  nombres: string;
  [key: string]: unknown;
}

export interface StoredSchoolPayload {
  blocks?: unknown[];
  courses?: StoredCourse[];
  subjects?: StoredSubject[];
  teachers?: StoredTeacher[];
  requirements?: StoredRequirement[];
  entries?: StoredEntry[];
  gradebook?: {
    students?: StoredStudent[];
    columns?: StoredGradeColumn[];
    grades?: StoredGradeRecord[];
    subjectOrderByCourse?: Record<string, string[]>;
    subjectDivisions?: Record<string, Record<string, 0 | 1>>;
  };
  [key: string]: unknown;
}

export function isStoredDualDivisionSubject(
  subject: StoredSubject | undefined | null
): boolean {
  if (!subject) return false;
  if (typeof subject.isDualDivision === "boolean") {
    return subject.isDualDivision;
  }
  return subject.code.toUpperCase() === "ART" || subject.id === "sub-art";
}

export function getTeacherDivisionForPair(
  school: StoredSchoolPayload | null,
  teacherId: string | null,
  courseId: string,
  subjectId: string
): 0 | 1 | "both" | null {
  if (!school || !teacherId) return null;
  const subject = (school.subjects ?? []).find((s) => s.id === subjectId);
  if (!isStoredDualDivisionSubject(subject)) {
    const pairs = getTeacherTaughtPairKeys(school, teacherId);
    return pairs.has(`${courseId}|${subjectId}`) ? "both" : null;
  }

  let hasPrimary = false;
  let hasSecondary = false;
  for (const e of school.entries ?? []) {
    if (e.courseId !== courseId || e.subjectId !== subjectId) continue;
    if (e.teacherId === teacherId) hasPrimary = true;
    if (e.secondaryTeacherId === teacherId) hasSecondary = true;
  }
  for (const r of school.requirements ?? []) {
    if (r.courseId !== courseId || r.subjectId !== subjectId) continue;
    if (r.preferredTeacherId === teacherId) hasPrimary = true;
    if (r.secondaryTeacherId === teacherId) hasSecondary = true;
  }

  if (hasPrimary && hasSecondary) return "both";
  if (hasPrimary) return 0;
  if (hasSecondary) return 1;
  return null;
}

export function getTeacherHomeroomCourseId(
  school: StoredSchoolPayload | null,
  teacherId: string | null
): string | null {
  if (!school || !teacherId) return null;
  const teacher = (school.teachers ?? []).find((t) => t.id === teacherId);
  return teacher?.homeroomCourseId ?? null;
}

/**
 * Returns the set of `${courseId}|${subjectId}` keys that a teacher actually teaches
 * (or supports as PIE co-teacher).
 */
export function getTeacherTaughtPairKeys(
  school: StoredSchoolPayload | null,
  teacherId: string | null
): Set<string> {
  const keys = new Set<string>();
  if (!school || !teacherId) return keys;

  for (const e of school.entries ?? []) {
    if (
      e.teacherId === teacherId ||
      e.supportTeacherId === teacherId ||
      e.secondaryTeacherId === teacherId
    ) {
      keys.add(`${e.courseId}|${e.subjectId}`);
    }
  }
  for (const r of school.requirements ?? []) {
    if (
      r.preferredTeacherId === teacherId ||
      r.supportTeacherId === teacherId ||
      r.secondaryTeacherId === teacherId
    ) {
      keys.add(`${r.courseId}|${r.subjectId}`);
    }
  }
  return keys;
}

/**
 * Returns the exact list of courseIds a teacher is authorized to read.
 */
export function getTeacherVisibleCourseIds(
  school: StoredSchoolPayload | null,
  teacherId: string | null,
  includeHomeroom: boolean
): string[] {
  if (!school || !teacherId) return [];
  const ids = new Set<string>();
  const teacher = (school.teachers ?? []).find((t) => t.id === teacherId);
  if (includeHomeroom && teacher?.homeroomCourseId) {
    ids.add(teacher.homeroomCourseId);
  }
  for (const cid of teacher?.courseIds ?? []) {
    ids.add(cid);
  }
  for (const e of school.entries ?? []) {
    if (
      e.teacherId === teacherId ||
      e.supportTeacherId === teacherId ||
      e.secondaryTeacherId === teacherId
    ) {
      ids.add(e.courseId);
    }
  }
  for (const r of school.requirements ?? []) {
    if (
      r.preferredTeacherId === teacherId ||
      r.supportTeacherId === teacherId ||
      r.secondaryTeacherId === teacherId
    ) {
      ids.add(r.courseId);
    }
  }
  return Array.from(ids);
}

/**
 * Returns allowed course IDs for any user role (`null` = unrestricted all courses).
 */
export function getUserAllowedCourseIds(
  school: StoredSchoolPayload | null,
  user: PublicUser
): string[] | null {
  if (
    user.role === "administrador" ||
    user.role === "inspector_general" ||
    user.role === "coordinador_convivencia"
  ) {
    return null;
  }
  if (user.role === "inspector_piso") {
    return user.assignedCourseIds && user.assignedCourseIds.length > 0
      ? user.assignedCourseIds
      : null;
  }
  return getTeacherVisibleCourseIds(
    school,
    user.linkedTeacherId,
    user.role === "profesor_jefe"
  );
}

export function canUserReadCourseAttendance(
  school: StoredSchoolPayload | null,
  user: PublicUser,
  courseId: string
): boolean {
  const allowed = getUserAllowedCourseIds(school, user);
  return allowed === null || allowed.includes(courseId);
}

export function canUserReadGradePair(
  school: StoredSchoolPayload | null,
  user: PublicUser,
  courseId: string,
  subjectId: string
): boolean {
  if (
    user.role === "administrador" ||
    user.role === "inspector_general" ||
    user.role === "coordinador_convivencia"
  ) {
    return true;
  }
  if (user.role === "inspector_piso") {
    return false;
  }
  if (!user.linkedTeacherId) return false;
  if (user.role === "profesor_jefe") {
    const hr = getTeacherHomeroomCourseId(school, user.linkedTeacherId);
    if (hr && hr === courseId) return true;
  }
  const pairs = getTeacherTaughtPairKeys(school, user.linkedTeacherId);
  return pairs.has(`${courseId}|${subjectId}`);
}

export function canUserReadStudentGrade(
  school: StoredSchoolPayload | null,
  user: PublicUser,
  courseId: string,
  subjectId: string,
  studentId: string
): boolean {
  if (!canUserReadGradePair(school, user, courseId, subjectId)) {
    return false;
  }
  if (
    user.role === "administrador" ||
    user.role === "inspector_general" ||
    user.role === "coordinador_convivencia"
  ) {
    return true;
  }
  if (!user.linkedTeacherId) return false;
  if (user.role === "profesor_jefe") {
    const hr = getTeacherHomeroomCourseId(school, user.linkedTeacherId);
    if (hr && hr === courseId) return true;
  }
  const div = getTeacherDivisionForPair(school, user.linkedTeacherId, courseId, subjectId);
  if (div === 0 || div === 1) {
    return (
      school?.gradebook?.subjectDivisions?.[`${courseId}|${subjectId}`]?.[studentId] === div
    );
  }
  return true;
}

export function canUserReadSupportCourse(
  school: StoredSchoolPayload | null,
  user: PublicUser,
  courseId: string
): boolean {
  if (
    user.role === "administrador" ||
    user.role === "coordinador_convivencia"
  ) {
    return true;
  }
  if (user.role === "profesor_jefe") {
    const hr = getTeacherHomeroomCourseId(school, user.linkedTeacherId);
    return Boolean(hr && hr === courseId);
  }
  return false;
}

function stripTeacherSensitiveFields(teacher: StoredTeacher): StoredTeacher {
  return {
    ...teacher,
    email: "",
  };
}

function minimalTeacherStub(teacher: StoredTeacher): StoredTeacher {
  return {
    id: teacher.id,
    name: teacher.name,
    email: "",
    role: teacher.role ?? "asignatura",
    systemRole: teacher.systemRole ?? "docente",
    subjectIds: [],
    courseIds: [],
    homeroomCourseId: teacher.homeroomCourseId ?? null,
    chronologicalHours: teacher.chronologicalHours ?? 44,
    maxWeeklyBlocks: teacher.maxWeeklyBlocks ?? 16,
    availability: {
      lunes: [],
      martes: [],
      miercoles: [],
      jueves: [],
      viernes: [],
    },
  };
}

/**
 * Strictly minimizes SchoolData sent over the network based on the authenticated user's role.
 * - Administrador: full dataset.
 * - Inspector General / Coordinador Convivencia: all courses/students/grades, private teacher emails stripped.
 * - Inspector de Piso: ONLY assigned courses, their schedules and student rosters; ZERO grades/columns.
 * - Docente: ONLY courses they teach, ONLY their own schedule entries, ONLY their own teacher profile,
 *   ONLY students in their courses, ONLY grades/columns for their taught (course, subject) pairs.
 * - Profesor Jefe: ONLY courses they teach + homeroom course; schedule entries for own classes + homeroom;
 *   grades/columns for taught pairs + homeroom course; ZERO data from unrelated courses.
 */
export function scopeSchoolDataForUser(
  school: StoredSchoolPayload,
  user: PublicUser
): StoredSchoolPayload {
  if (user.role === "administrador") {
    return school;
  }

  const allCourses = school.courses ?? [];
  const allSubjects = school.subjects ?? [];
  const allTeachers = school.teachers ?? [];
  const allRequirements = school.requirements ?? [];
  const allEntries = school.entries ?? [];
  const gb = school.gradebook ?? {};
  const allStudents = gb.students ?? [];
  const allColumns = gb.columns ?? [];
  const allGrades = gb.grades ?? [];
  const allSubjectOrders = gb.subjectOrderByCourse ?? {};
  const allSubjectDivisions = gb.subjectDivisions ?? {};

  // Inspector General & Coordinador de Convivencia: school-wide read without private teacher emails
  if (
    user.role === "inspector_general" ||
    user.role === "coordinador_convivencia"
  ) {
    return {
      ...school,
      teachers: allTeachers.map(stripTeacherSensitiveFields),
    };
  }

  // Inspector de Piso: ONLY assigned courses + student rosters for attendance, NEVER grades
  if (user.role === "inspector_piso") {
    const allowedIds = getUserAllowedCourseIds(school, user);
    const allowedSet = allowedIds ? new Set(allowedIds) : null;
    const scopedCourses = allowedSet
      ? allCourses.filter((c) => allowedSet.has(c.id))
      : allCourses;
    const courseSet = new Set(scopedCourses.map((c) => c.id));
    const scopedEntries = allEntries.filter((e) => courseSet.has(e.courseId));
    const scopedRequirements = allRequirements.filter((r) =>
      courseSet.has(r.courseId)
    );
    const scopedStudents = allStudents.filter((s) => courseSet.has(s.courseId));

    const referencedTeacherIds = new Set<string>();
    for (const e of scopedEntries) {
      referencedTeacherIds.add(e.teacherId);
      if (e.supportTeacherId) referencedTeacherIds.add(e.supportTeacherId);
      if (e.secondaryTeacherId) referencedTeacherIds.add(e.secondaryTeacherId);
    }
    for (const t of allTeachers) {
      if (t.homeroomCourseId && courseSet.has(t.homeroomCourseId)) {
        referencedTeacherIds.add(t.id);
      }
    }

    const referencedSubjectIds = new Set<string>();
    for (const e of scopedEntries) referencedSubjectIds.add(e.subjectId);
    for (const r of scopedRequirements) referencedSubjectIds.add(r.subjectId);

    return {
      blocks: school.blocks ?? [],
      courses: scopedCourses,
      subjects: allSubjects.filter((s) => referencedSubjectIds.has(s.id)),
      teachers: allTeachers
        .filter((t) => referencedTeacherIds.has(t.id))
        .map(minimalTeacherStub),
      requirements: scopedRequirements,
      entries: scopedEntries,
      gradebook: {
        students: scopedStudents,
        columns: [],
        grades: [],
        subjectOrderByCourse: {},
        subjectDivisions: {},
      },
    };
  }

  // Docente & Profesor Jefe: strict least-privilege projection
  const teacherId = user.linkedTeacherId;
  if (!teacherId) {
    return {
      blocks: school.blocks ?? [],
      courses: [],
      subjects: [],
      teachers: [],
      requirements: [],
      entries: [],
      gradebook: {
        students: [],
        columns: [],
        grades: [],
        subjectOrderByCourse: {},
        subjectDivisions: {},
      },
    };
  }

  const isHomeroomRole = user.role === "profesor_jefe";
  const homeroomCourseId = isHomeroomRole
    ? getTeacherHomeroomCourseId(school, teacherId)
    : null;
  const taughtPairs = getTeacherTaughtPairKeys(school, teacherId);
  const allowedCourseIds = getTeacherVisibleCourseIds(
    school,
    teacherId,
    isHomeroomRole
  );
  const allowedCourseSet = new Set(allowedCourseIds);

  const scopedCourses = allCourses.filter((c) => allowedCourseSet.has(c.id));

  const scopedEntries = allEntries.filter((e) => {
    if (
      e.teacherId === teacherId ||
      e.supportTeacherId === teacherId ||
      e.secondaryTeacherId === teacherId
    ) {
      return true;
    }
    if (homeroomCourseId && e.courseId === homeroomCourseId) {
      return true;
    }
    return false;
  });

  const isAuthorizedPair = (courseId: string, subjectId: string) => {
    if (homeroomCourseId && courseId === homeroomCourseId) return true;
    return taughtPairs.has(`${courseId}|${subjectId}`);
  };

  const scopedRequirements = allRequirements.filter((r) =>
    isAuthorizedPair(r.courseId, r.subjectId)
  );

  const scopedStudents = allStudents.filter((s) =>
    allowedCourseSet.has(s.courseId)
  );
  const scopedColumns = allColumns.filter((c) =>
    isAuthorizedPair(c.courseId, c.subjectId)
  );
  const scopedGrades = allGrades.filter((g) =>
    canUserReadStudentGrade(school, user, g.courseId, g.subjectId, g.studentId)
  );

  const scopedSubjectOrder: Record<string, string[]> = {};
  for (const cid of allowedCourseSet) {
    if (Array.isArray(allSubjectOrders[cid])) {
      scopedSubjectOrder[cid] = allSubjectOrders[cid];
    }
  }

  const scopedSubjectDivisions: Record<string, Record<string, 0 | 1>> = {};
  for (const [pairKey, divMap] of Object.entries(allSubjectDivisions)) {
    const sepIdx = pairKey.indexOf("|");
    if (sepIdx <= 0) continue;
    const cid = pairKey.slice(0, sepIdx);
    const sid = pairKey.slice(sepIdx + 1);
    if (isAuthorizedPair(cid, sid) && divMap && typeof divMap === "object") {
      scopedSubjectDivisions[pairKey] = divMap;
    }
  }

  // Teachers list: own full profile + minimal name stubs ONLY for homeroom schedule display
  const referencedTeacherIds = new Set<string>([teacherId]);
  if (homeroomCourseId) {
    for (const e of scopedEntries) {
      if (e.courseId === homeroomCourseId) {
        referencedTeacherIds.add(e.teacherId);
        if (e.supportTeacherId) referencedTeacherIds.add(e.supportTeacherId);
        if (e.secondaryTeacherId) referencedTeacherIds.add(e.secondaryTeacherId);
      }
    }
    for (const r of scopedRequirements) {
      if (r.courseId === homeroomCourseId) {
        if (r.preferredTeacherId) referencedTeacherIds.add(r.preferredTeacherId);
        if (r.secondaryTeacherId) referencedTeacherIds.add(r.secondaryTeacherId);
      }
    }
  }

  const scopedTeachers = allTeachers
    .filter((t) => referencedTeacherIds.has(t.id))
    .map((t) => (t.id === teacherId ? t : minimalTeacherStub(t)));

  const referencedSubjectIds = new Set<string>();
  for (const e of scopedEntries) referencedSubjectIds.add(e.subjectId);
  for (const r of scopedRequirements) referencedSubjectIds.add(r.subjectId);
  for (const c of scopedColumns) referencedSubjectIds.add(c.subjectId);
  for (const g of scopedGrades) referencedSubjectIds.add(g.subjectId);

  return {
    blocks: school.blocks ?? [],
    courses: scopedCourses,
    subjects: allSubjects.filter((s) => referencedSubjectIds.has(s.id)),
    teachers: scopedTeachers,
    requirements: scopedRequirements,
    entries: scopedEntries,
    gradebook: {
      students: scopedStudents,
      columns: scopedColumns,
      grades: scopedGrades,
      subjectOrderByCourse: scopedSubjectOrder,
      subjectDivisions: scopedSubjectDivisions,
    },
  };
}
