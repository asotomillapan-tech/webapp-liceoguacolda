import {
  Course,
  CourseSubjectGradesConfig,
  CourseSubjectRequirement,
  DAYS_OF_WEEK,
  DayBlockSchedule,
  DayOfWeek,
  GradeRecord,
  GradebookData,
  SchoolData,
  Student,
  Subject,
  SubjectPlanType,
  SystemRole,
  TimeBlock,
  ViewSimulationState,
  getAllowedSpecialtiesForGrade,
} from "../types/schedule";
import {
  DEFAULT_COURSES,
  DEFAULT_REQUIREMENTS,
  DEFAULT_SUBJECTS,
  DEFAULT_TEACHERS,
  createInitialGuacoldaData,
} from "../data/seedGuacolda";
import { createSampleGradebook } from "../data/seedGradebook";
import {
  autoGenerateSchedule,
  deriveChronologicalHoursFromLegacyBlocks,
  generateUniqueCourseId,
  isBlockEnabledOnDay,
  normalizeCourseSection,
  normalizeSchedulingRules,
  parseTimeToMinutes,
} from "./schedulerRules";
import { normalizeScheduleBackups } from "./scheduleBackups";

const STORAGE_KEY = "liceo_guacolda_horarios_v4";
const META_KEY = "liceo_guacolda_horarios_meta_v4";
const SNAPSHOTS_KEY = "liceo_guacolda_snapshots_v1";
const MIG_3D_PARVULOS_KEY = "liceo_guacolda_mig_3d_parvulos_v1";
const VIEW_SIM_KEY = "liceo_guacolda_view_sim_v1";

const IDB_NAME = "LiceoGuacoldaHorariosDB";
const IDB_VERSION = 1;
const IDB_STORE = "kv";
const IDB_CURRENT_KEY = "current_state";
const IDB_SNAPSHOTS_KEY = "snapshots";
const MAX_LOCAL_SNAPSHOTS = 12;

export interface LocalSnapshot {
  id: string;
  name: string;
  savedAt: string;
  courseCount: number;
  teacherCount: number;
  entryCount: number;
  data: SchoolData;
}

export interface PersistedEnvelope {
  data: SchoolData;
  savedAt: string;
}

/**
 * Pure validator & normalizer for SchoolData loaded from localStorage, IndexedDB, or JSON backup files.
 * Safely migrates legacy schemas (planType -> planTypes, weeklyBlocks -> weeklyHours, missing courseIds).
 */
export function normalizeSchoolData(
  raw: unknown,
  options?: { allowEmptyCourses?: boolean }
): SchoolData | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = raw as Partial<SchoolData>;
  if (
    !Array.isArray(parsed.blocks) ||
    !Array.isArray(parsed.courses) ||
    !Array.isArray(parsed.subjects) ||
    !Array.isArray(parsed.teachers) ||
    !Array.isArray(parsed.requirements) ||
    !Array.isArray(parsed.entries)
  ) {
    return null;
  }

  const validDayIds = new Set<DayOfWeek>(DAYS_OF_WEEK.map((d) => d.id));

  const validBlocks: TimeBlock[] = parsed.blocks
    .filter(
      (b): b is TimeBlock =>
        Boolean(
          b &&
            typeof b === "object" &&
            typeof b.id === "string" &&
            b.id.trim() &&
            typeof b.startTime === "string" &&
            typeof b.endTime === "string"
        )
    )
    .map((b) => {
      if (!b.daySchedules || typeof b.daySchedules !== "object") {
        const { daySchedules: _ignored, ...rest } = b;
        return rest;
      }
      const cleanDaySchedules: Partial<Record<DayOfWeek, DayBlockSchedule>> = {};
      for (const [dayKey, rawEntry] of Object.entries(b.daySchedules)) {
        if (!validDayIds.has(dayKey as DayOfWeek)) continue;
        if (!rawEntry || typeof rawEntry !== "object") continue;
        const entry = rawEntry as Partial<DayBlockSchedule>;
        const startTime =
          typeof entry.startTime === "string" &&
          parseTimeToMinutes(entry.startTime) !== null
            ? entry.startTime
            : b.startTime;
        const endTime =
          typeof entry.endTime === "string" &&
          parseTimeToMinutes(entry.endTime) !== null
            ? entry.endTime
            : b.endTime;
        const cleanOrder =
          typeof entry.order === "number" &&
          Number.isFinite(entry.order) &&
          entry.order > 0
            ? Math.round(entry.order)
            : undefined;
        cleanDaySchedules[dayKey as DayOfWeek] = {
          startTime,
          endTime,
          enabled: entry.enabled === false ? false : true,
          ...(cleanOrder !== undefined ? { order: cleanOrder } : {}),
        };
      }
      return Object.keys(cleanDaySchedules).length > 0
        ? { ...b, daySchedules: cleanDaySchedules }
        : {
            id: b.id,
            label: b.label,
            startTime: b.startTime,
            endTime: b.endTime,
            kind: b.kind,
            pedagogicalHours: b.pedagogicalHours,
            order: b.order,
          };
    });

  const rawValidCourses = parsed.courses.filter(
    (c): c is Course =>
      Boolean(
        c &&
          typeof c === "object" &&
          typeof c.id === "string" &&
          c.id.trim()
      )
  );
  if (
    validBlocks.length === 0 ||
    (!options?.allowEmptyCourses && rawValidCourses.length === 0)
  ) {
    return null;
  }

  const validCourses: Course[] = [];
  const seenCourseIds = new Set<string>();
  for (const c of rawValidCourses) {
    const rawGrade = Number(c.grade);
    const inferredGradeMatch = `${c.name ?? ""} ${c.id}`.match(/([1-4])/);
    const grade: Course["grade"] =
      rawGrade === 1 || rawGrade === 2 || rawGrade === 3 || rawGrade === 4
        ? rawGrade
        : inferredGradeMatch
          ? (Number(inferredGradeMatch[1]) as Course["grade"])
          : 1;
    const section =
      normalizeCourseSection(typeof c.section === "string" ? c.section : "") ||
      normalizeCourseSection(typeof c.name === "string" ? c.name : "") ||
      normalizeCourseSection(c.id) ||
      "A";
    const allowedSpecialties = getAllowedSpecialtiesForGrade(grade);
    const specialty = allowedSpecialties.includes(c.specialty)
      ? c.specialty
      : allowedSpecialties[0];
    const room =
      typeof c.room === "string" && c.room.trim()
        ? c.room.trim()
        : `Sala ${grade}01`;
    const name =
      typeof c.name === "string" && c.name.trim()
        ? c.name.trim()
        : `${grade}º Medio ${section}`;
    const id = seenCourseIds.has(c.id)
      ? generateUniqueCourseId(validCourses, grade, section)
      : c.id;
    seenCourseIds.add(id);
    validCourses.push({
      id,
      name,
      grade,
      section,
      specialty,
      room,
    });
  }
  const validCourseIds = new Set(validCourses.map((c) => c.id));

  const getDefaultClassBlockIdsForDay = (day: DayOfWeek) =>
    validBlocks
      .filter((b) => b.kind === "class" && isBlockEnabledOnDay(b, day))
      .map((b) => b.id);

  const normalizedSubjects: Subject[] = parsed.subjects
    .filter(
      (s): s is Subject =>
        Boolean(
          s &&
            typeof s === "object" &&
            typeof s.id === "string" &&
            s.id.trim() &&
            typeof s.name === "string"
        )
    )
    .map((s) => {
      const legacy = s as unknown as { planType?: SubjectPlanType };
      const planTypes: SubjectPlanType[] =
        Array.isArray(s.planTypes) && s.planTypes.length > 0
          ? s.planTypes
          : legacy.planType
            ? [legacy.planType]
            : ["plan_general"];
      const divisionLabels =
        Array.isArray(s.divisionLabels) &&
        s.divisionLabels.length === 2 &&
        typeof s.divisionLabels[0] === "string" &&
        typeof s.divisionLabels[1] === "string" &&
        s.divisionLabels[0].trim() &&
        s.divisionLabels[1].trim()
          ? ([s.divisionLabels[0].trim(), s.divisionLabels[1].trim()] as [string, string])
          : undefined;
      const validContinuousVariant =
        s.continuousVariant === "continuous_only" ||
        s.continuousVariant === "morning_only" ||
        s.continuousVariant === "monday_morning_only" ||
        s.continuousVariant === "continuous_break_split" ||
        s.continuousVariant === "same_day_flexible"
          ? s.continuousVariant
          : undefined;
      return {
        ...s,
        code: typeof s.code === "string" ? s.code : s.name.slice(0, 4).toUpperCase(),
        accentColor: typeof s.accentColor === "string" ? s.accentColor : "#111318",
        planTypes,
        usesSpecialtyWorkshop: s.usesSpecialtyWorkshop === true ? true : undefined,
        consecutiveHours: s.consecutiveHours === true ? true : undefined,
        preferAfternoon: s.preferAfternoon === true ? true : undefined,
        ...(typeof s.allHoursContinuous === "boolean"
          ? { allHoursContinuous: s.allHoursContinuous }
          : {}),
        ...(validContinuousVariant
          ? { continuousVariant: validContinuousVariant }
          : {}),
        ...(typeof s.continuousSplitBeforeHours === "number" &&
        Number.isFinite(s.continuousSplitBeforeHours) &&
        s.continuousSplitBeforeHours > 0
          ? {
              continuousSplitBeforeHours: Math.round(
                s.continuousSplitBeforeHours
              ),
            }
          : {}),
        ...(typeof s.continuousSplitAfterHours === "number" &&
        Number.isFinite(s.continuousSplitAfterHours) &&
        s.continuousSplitAfterHours > 0
          ? {
              continuousSplitAfterHours: Math.round(
                s.continuousSplitAfterHours
              ),
            }
          : {}),
        ...(typeof s.isDualDivision === "boolean"
          ? { isDualDivision: s.isDualDivision }
          : {}),
        ...(divisionLabels ? { divisionLabels } : {}),
      };
    });
  const validSubjectIds = new Set(normalizedSubjects.map((s) => s.id));

  const normalizedTeachers = parsed.teachers
    .filter(
      (t): t is SchoolData["teachers"][number] =>
        Boolean(
          t &&
            typeof t === "object" &&
            typeof t.id === "string" &&
            t.id.trim() &&
            typeof t.name === "string"
        )
    )
    .map((t) => {
      const rawAvail =
        t.availability && typeof t.availability === "object"
          ? t.availability
          : ({} as Partial<Record<string, unknown>>);
      const safeDay = (dayKey: DayOfWeek) => {
        const list = (rawAvail as Record<string, unknown>)[dayKey];
        if (!Array.isArray(list)) return getDefaultClassBlockIdsForDay(dayKey);
        return list.filter((id): id is string => typeof id === "string");
      };
      const safeMaxBlocks =
        typeof t.maxWeeklyBlocks === "number" && t.maxWeeklyBlocks > 0
          ? Math.min(40, Math.round(t.maxWeeklyBlocks))
          : 16;
      const chronologicalHours =
        typeof t.chronologicalHours === "number" && t.chronologicalHours > 0
          ? Math.min(60, Math.max(1, Math.round(t.chronologicalHours)))
          : deriveChronologicalHoursFromLegacyBlocks(safeMaxBlocks);
      const hoursRoundingPriority =
        t.hoursRoundingPriority === "non_teaching"
          ? ("non_teaching" as const)
          : ("pedagogical" as const);
      const lectivasHours =
        typeof t.lectivasHours === "number" &&
        Number.isFinite(t.lectivasHours) &&
        t.lectivasHours >= 0
          ? Math.min(80, Math.round(t.lectivasHours))
          : undefined;
      const piePedagogicalHours =
        typeof t.piePedagogicalHours === "number" &&
        Number.isFinite(t.piePedagogicalHours) &&
        t.piePedagogicalHours >= 0
          ? Math.min(60, Math.round(t.piePedagogicalHours))
          : 0;
      const normalizedHomeroom =
        t.role === "diferencial"
          ? null
          : typeof t.homeroomCourseId === "string" &&
              t.homeroomCourseId.trim() &&
              validCourseIds.has(t.homeroomCourseId)
            ? t.homeroomCourseId
            : null;
      const inferredSystemRole: SystemRole =
        t.systemRole === "administrador" ||
        t.systemRole === "inspector_general" ||
        t.systemRole === "inspector_piso" ||
        t.systemRole === "coordinador_convivencia" ||
        t.systemRole === "profesor_jefe" ||
        t.systemRole === "docente"
          ? t.systemRole
          : normalizedHomeroom
            ? "profesor_jefe"
            : "docente";
      return {
        ...t,
        email: typeof t.email === "string" ? t.email : "",
        role: t.role === "diferencial" ? ("diferencial" as const) : ("asignatura" as const),
        systemRole: inferredSystemRole,
        subjectIds: (() => {
          const safeIds = Array.isArray(t.subjectIds)
            ? Array.from(
                new Set(t.subjectIds.filter((id): id is string => typeof id === "string"))
              )
            : [];
          return safeIds;
        })(),
        ...(() => {
          const safeIds = new Set(
            Array.isArray(t.subjectIds)
              ? t.subjectIds.filter((id): id is string => typeof id === "string")
              : []
          );
          const rawDivs = (t as { subjectDivisions?: unknown }).subjectDivisions;
          if (!rawDivs || typeof rawDivs !== "object" || Array.isArray(rawDivs)) {
            return { subjectDivisions: undefined };
          }
          const cleaned: Record<string, 0 | 1 | "both"> = {};
          for (const [sid, val] of Object.entries(rawDivs as Record<string, unknown>)) {
            if (
              validSubjectIds.has(sid) &&
              safeIds.has(sid) &&
              (val === 0 || val === 1 || val === "both")
            ) {
              cleaned[sid] = val;
            }
          }
          return {
            subjectDivisions:
              Object.keys(cleaned).length > 0 ? cleaned : undefined,
          };
        })(),
        courseIds: Array.isArray(t.courseIds)
          ? Array.from(
              new Set(t.courseIds.filter((id): id is string => typeof id === "string"))
            )
          : [],
        homeroomCourseId: normalizedHomeroom,
        chronologicalHours,
        ...(lectivasHours !== undefined ? { lectivasHours } : {}),
        piePedagogicalHours,
        hoursRoundingPriority,
        maxWeeklyBlocks: safeMaxBlocks,
        availability: {
          lunes: safeDay("lunes"),
          martes: safeDay("martes"),
          miercoles: safeDay("miercoles"),
          jueves: safeDay("jueves"),
          viernes: safeDay("viernes"),
        },
      };
    });

  const seenReqKeys = new Set<string>();
  const normalizedRequirements: CourseSubjectRequirement[] = [];
  for (const r of parsed.requirements) {
    if (
      !r ||
      typeof r !== "object" ||
      typeof r.courseId !== "string" ||
      typeof r.subjectId !== "string" ||
      !validCourseIds.has(r.courseId)
    ) {
      continue;
    }
    const key = `${r.courseId}|${r.subjectId}`;
    if (seenReqKeys.has(key)) continue;
    seenReqKeys.add(key);

    const legacy = r as unknown as { weeklyBlocks?: number };
    const weeklyHours =
      typeof r.weeklyHours === "number" && r.weeklyHours > 0
        ? r.weeklyHours
        : typeof legacy.weeklyBlocks === "number" && legacy.weeklyBlocks > 0
          ? legacy.weeklyBlocks * 2
          : 2;
    normalizedRequirements.push({
      courseId: r.courseId,
      subjectId: r.subjectId,
      weeklyHours,
      preferredTeacherId: r.preferredTeacherId,
      ...(typeof r.secondaryTeacherId === "string" && r.secondaryTeacherId.trim()
        ? { secondaryTeacherId: r.secondaryTeacherId.trim() }
        : {}),
      supportTeacherId: r.supportTeacherId,
      ...(typeof r.room === "string" && r.room.trim() ? { room: r.room.trim() } : {}),
      ...(typeof r.secondaryRoom === "string" && r.secondaryRoom.trim()
        ? { secondaryRoom: r.secondaryRoom.trim() }
        : {}),
    });
  }

  const normalizedEntries = parsed.entries.filter(
    (e): e is SchoolData["entries"][number] =>
      Boolean(
        e &&
          typeof e === "object" &&
          typeof e.id === "string" &&
          typeof e.courseId === "string" &&
          validCourseIds.has(e.courseId) &&
          typeof e.day === "string" &&
          typeof e.blockId === "string" &&
          typeof e.subjectId === "string" &&
          typeof e.teacherId === "string"
      )
  );

  let normalizedGradebook: GradebookData | undefined;
  if (parsed.gradebook && typeof parsed.gradebook === "object") {
    const rawGb = parsed.gradebook as Partial<GradebookData>;
    const students: Student[] = Array.isArray(rawGb.students)
      ? rawGb.students.filter(
          (s): s is Student =>
            Boolean(
              s &&
                typeof s === "object" &&
                typeof s.id === "string" &&
                s.id.trim() &&
                typeof s.courseId === "string" &&
                validCourseIds.has(s.courseId) &&
                typeof s.apellidoPaterno === "string" &&
                typeof s.nombres === "string"
            )
        ).map((s) => ({
          id: s.id,
          courseId: s.courseId,
          apellidoPaterno: s.apellidoPaterno.trim(),
          apellidoMaterno: typeof s.apellidoMaterno === "string" ? s.apellidoMaterno.trim() : "",
          nombres: s.nombres.trim(),
        }))
      : [];
    const validStudentIds = new Set(students.map((s) => s.id));
    const columns: CourseSubjectGradesConfig[] = Array.isArray(rawGb.columns)
      ? rawGb.columns
          .filter(
            (c): c is CourseSubjectGradesConfig =>
              Boolean(
                c &&
                  typeof c === "object" &&
                  typeof c.courseId === "string" &&
                  validCourseIds.has(c.courseId) &&
                  typeof c.subjectId === "string"
              )
          )
          .map((c) => {
            const normSem = (sem: 1 | 2) => {
              const rawSem = c.semesters?.[sem];
              const count =
                rawSem && typeof rawSem.count === "number" && Number.isFinite(rawSem.count)
                  ? Math.max(1, Math.min(20, Math.round(rawSem.count)))
                  : 1;
              const lockedIndices =
                rawSem && Array.isArray(rawSem.lockedIndices)
                  ? Array.from(
                      new Set(
                        rawSem.lockedIndices.filter(
                          (idx): idx is number =>
                            typeof idx === "number" && idx >= 0 && idx < count
                        )
                      )
                    ).sort((a, b) => a - b)
                  : [];
              return { count, lockedIndices };
            };
            return {
              courseId: c.courseId,
              subjectId: c.subjectId,
              semesters: { 1: normSem(1), 2: normSem(2) },
            };
          })
      : [];
    const grades: GradeRecord[] = Array.isArray(rawGb.grades)
      ? rawGb.grades.filter(
          (g): g is GradeRecord =>
            Boolean(
              g &&
                typeof g === "object" &&
                typeof g.studentId === "string" &&
                validStudentIds.has(g.studentId) &&
                typeof g.courseId === "string" &&
                validCourseIds.has(g.courseId) &&
                typeof g.subjectId === "string" &&
                (g.semester === 1 || g.semester === 2) &&
                typeof g.slotIndex === "number" &&
                g.slotIndex >= 0 &&
                (g.value === null ||
                  (typeof g.value === "number" &&
                    Number.isFinite(g.value) &&
                    g.value >= 2.0 &&
                    g.value <= 7.0))
            )
        )
      : [];
    const subjectOrderByCourse: Record<string, string[]> = {};
    if (rawGb.subjectOrderByCourse && typeof rawGb.subjectOrderByCourse === "object") {
      for (const [cid, list] of Object.entries(rawGb.subjectOrderByCourse)) {
        if (validCourseIds.has(cid) && Array.isArray(list)) {
          subjectOrderByCourse[cid] = list.filter((x): x is string => typeof x === "string");
        }
      }
    }
    const subjectDivisions: Record<string, Record<string, 0 | 1>> = {};
    if (rawGb.subjectDivisions && typeof rawGb.subjectDivisions === "object") {
      for (const [pairKey, rawMap] of Object.entries(rawGb.subjectDivisions)) {
        const [cid] = pairKey.split("|");
        if (!cid || !validCourseIds.has(cid) || !rawMap || typeof rawMap !== "object") {
          continue;
        }
        const cleanMap: Record<string, 0 | 1> = {};
        for (const [sid, div] of Object.entries(rawMap)) {
          if (validStudentIds.has(sid) && (div === 0 || div === 1)) {
            cleanMap[sid] = div;
          }
        }
        if (Object.keys(cleanMap).length > 0) {
          subjectDivisions[pairKey] = cleanMap;
        }
      }
    }
    normalizedGradebook = {
      students,
      columns,
      grades,
      subjectOrderByCourse,
      ...(Object.keys(subjectDivisions).length > 0 ? { subjectDivisions } : {}),
    };
  }

  const normalizedScheduleBackups = normalizeScheduleBackups(
    parsed.scheduleBackups,
    {
      validCourseIds,
      validSubjectIds: new Set(normalizedSubjects.map((s) => s.id)),
      validTeacherIds: new Set(normalizedTeachers.map((t) => t.id)),
      validBlockIds: new Set(
        validBlocks.filter((b) => b.kind === "class").map((b) => b.id)
      ),
      blockHoursById: new Map(
        validBlocks.map((b) => [b.id, b.pedagogicalHours])
      ),
      totalRequiredHours: normalizedRequirements.reduce(
        (sum, r) => sum + r.weeklyHours,
        0
      ),
    }
  );

  const baseData: SchoolData = {
    institutionName:
      typeof parsed.institutionName === "string" && parsed.institutionName.trim()
        ? parsed.institutionName
        : "Liceo Intercultural Técnico Profesional Guacolda",
    commune:
      typeof parsed.commune === "string" && parsed.commune.trim()
        ? parsed.commune
        : "Chol-Chol",
    academicYear:
      typeof parsed.academicYear === "number" && parsed.academicYear >= 2020
        ? parsed.academicYear
        : 2026,
    blocks: validBlocks,
    courses: validCourses,
    subjects: normalizedSubjects,
    teachers: normalizedTeachers,
    requirements: normalizedRequirements,
    entries: normalizedEntries,
    ...(normalizedGradebook ? { gradebook: normalizedGradebook } : {}),
    ...(parsed.schedulingRules
      ? { schedulingRules: normalizeSchedulingRules(parsed.schedulingRules) }
      : {}),
    ...(normalizedScheduleBackups.length > 0
      ? { scheduleBackups: normalizedScheduleBackups }
      : {}),
  };

  return migrateSplitConsejoOrientacion(baseData).data;
}

/**
 * Non-destructive migration that splits the legacy combined subject
 * "Consejo de curso/Orientación" (sub-cco / jefaturaKind: "consejo_y_orientacion")
 * into two separate 1-hour subjects:
 *  - "Consejo de curso" (sub-ccu, 1º–4º Medio, 1h)
 *  - "Orientación" (sub-ori, 1º–2º Medio, 1h)
 * Both remain in the "jefatura" plan so each course's Profesor Jefe teaches them.
 * Strictly preserves all saved bell-schedule blocks and daySchedules.
 */
export function migrateSplitConsejoOrientacion(data: SchoolData): {
  data: SchoolData;
  changed: boolean;
} {
  const legacyIds = new Set<string>(["sub-cco"]);
  for (const s of data.subjects) {
    if ((s.jefaturaKind as string | undefined) === "consejo_y_orientacion") {
      legacyIds.add(s.id);
    }
  }

  const hasLegacySubject = data.subjects.some((s) => legacyIds.has(s.id));
  const hasLegacyReq = data.requirements.some((r) => legacyIds.has(r.subjectId));
  const hasLegacyEntry = data.entries.some((e) => legacyIds.has(e.subjectId));
  const hasLegacyTeacher = data.teachers.some((t) =>
    t.subjectIds.some((id) => legacyIds.has(id))
  );

  if (!hasLegacySubject && !hasLegacyReq && !hasLegacyEntry && !hasLegacyTeacher) {
    return { data, changed: false };
  }

  const courseById = new Map(data.courses.map((c) => [c.id, c]));
  const nextSubjects: Subject[] = data.subjects
    .filter((s) => !legacyIds.has(s.id))
    .map((s) =>
      s.id === "sub-ccu"
        ? {
            ...s,
            jefaturaKind: "consejo_curso" as const,
            curriculumRef: "Plan de Estudio Guacolda · 1º a 4º Medio (1h)",
          }
        : s
    );

  if (!nextSubjects.some((s) => s.id === "sub-ccu")) {
    nextSubjects.push({
      id: "sub-ccu",
      code: "CCU",
      name: "Consejo de curso",
      planTypes: ["jefatura"],
      jefaturaKind: "consejo_curso",
      accentColor: "#475569",
      curriculumRef: "Plan de Estudio Guacolda · 1º a 4º Medio (1h)",
    });
  }

  if (!nextSubjects.some((s) => s.id === "sub-ori")) {
    const ccuIdx = nextSubjects.findIndex((s) => s.id === "sub-ccu");
    const oriSubject: Subject = {
      id: "sub-ori",
      code: "ORI",
      name: "Orientación",
      planTypes: ["jefatura"],
      jefaturaKind: "orientacion",
      accentColor: "#64748B",
      curriculumRef: "Plan de Estudio Guacolda · 1º y 2º Medio (1h)",
    };
    if (ccuIdx !== -1) {
      nextSubjects.splice(ccuIdx + 1, 0, oriSubject);
    } else {
      nextSubjects.push(oriSubject);
    }
  }

  const nextTeachers = data.teachers.map((t) => {
    const hasLegacy = t.subjectIds.some((id) => legacyIds.has(id));
    const hasLegacyDiv =
      t.subjectDivisions &&
      Object.keys(t.subjectDivisions).some((id) => legacyIds.has(id));
    if (!hasLegacy && !hasLegacyDiv) return t;

    const updatedSubjectIds: string[] = [];
    for (const id of t.subjectIds) {
      if (legacyIds.has(id)) {
        updatedSubjectIds.push("sub-ccu", "sub-ori");
      } else {
        updatedSubjectIds.push(id);
      }
    }
    const dedupedIds = Array.from(new Set(updatedSubjectIds));

    let nextDivisions = t.subjectDivisions;
    if (hasLegacyDiv && t.subjectDivisions) {
      const cleaned: Record<string, 0 | 1 | "both"> = {};
      for (const [sid, val] of Object.entries(t.subjectDivisions)) {
        if (!legacyIds.has(sid)) cleaned[sid] = val;
      }
      nextDivisions = Object.keys(cleaned).length > 0 ? cleaned : undefined;
    }

    return {
      ...t,
      subjectIds: dedupedIds,
      ...(nextDivisions !== t.subjectDivisions
        ? { subjectDivisions: nextDivisions }
        : {}),
    };
  });

  const existingReqPairs = new Set(
    data.requirements
      .filter((r) => !legacyIds.has(r.subjectId))
      .map((r) => `${r.courseId}|${r.subjectId}`)
  );
  const nextRequirements: SchoolData["requirements"] = [];
  for (const r of data.requirements) {
    if (!legacyIds.has(r.subjectId)) {
      nextRequirements.push(r);
      continue;
    }
    const course = courseById.get(r.courseId);
    const homeroomTeacher = data.teachers.find(
      (t) => t.homeroomCourseId === r.courseId
    );
    const preferredTeacherId = r.preferredTeacherId ?? homeroomTeacher?.id;
    const baseReq = {
      ...r,
      weeklyHours: 1,
      ...(preferredTeacherId ? { preferredTeacherId } : {}),
    };

    const ccuKey = `${r.courseId}|sub-ccu`;
    if (!existingReqPairs.has(ccuKey)) {
      existingReqPairs.add(ccuKey);
      nextRequirements.push({ ...baseReq, subjectId: "sub-ccu" });
    }

    if (!course || course.grade <= 2) {
      const oriKey = `${r.courseId}|sub-ori`;
      if (!existingReqPairs.has(oriKey)) {
        existingReqPairs.add(oriKey);
        nextRequirements.push({ ...baseReq, subjectId: "sub-ori" });
      }
    }
  }

  const migratedLegacyCountByCourse = new Map<string, number>();
  const nextEntries = data.entries.map((e) => {
    if (!legacyIds.has(e.subjectId)) return e;
    const course = courseById.get(e.courseId);
    const count = migratedLegacyCountByCourse.get(e.courseId) ?? 0;
    migratedLegacyCountByCourse.set(e.courseId, count + 1);
    const targetSubjectId =
      (!course || course.grade <= 2) && count === 1 ? "sub-ori" : "sub-ccu";
    return {
      ...e,
      subjectId: targetSubjectId,
    };
  });

  return {
    data: {
      ...data,
      subjects: nextSubjects,
      teachers: nextTeachers,
      requirements: nextRequirements,
      entries: nextEntries,
    },
    changed: true,
  };
}

/**
 * Non-destructive migration that ensures 3º Medio Atención de Párvulos exists as
 * 3º Medio D (id: "3D", 42h official plan).
 * - If a previous snapshot stored it as "3C", renames it in-place to "3D" preserving all entries.
 * - If no 3º Medio Atención de Párvulos course exists yet, adds "3D" from the official seed.
 */
export function migrateAddThirdYearParvulos(data: SchoolData): {
  data: SchoolData;
  changed: boolean;
} {
  const has3D = data.courses.some((c) => c.id === "3D");
  const legacy3C = data.courses.find(
    (c) => c.id === "3C" && c.grade === 3 && c.specialty === "atencion_parvulos"
  );
  if (legacy3C && !has3D) {
    const courses = data.courses.map((c) =>
      c.id === "3C" ? { ...c, id: "3D", name: "3º Medio D", section: "D" } : c
    );
    const teachers = data.teachers.map((t) => {
      const nextCourseIds = t.courseIds.map((cid) => (cid === "3C" ? "3D" : cid));
      const nextHomeroom = t.homeroomCourseId === "3C" ? "3D" : t.homeroomCourseId;
      const nextNotes = t.notes
        ?.replace(/3º Medio C/g, "3º Medio D")
        .replace(/3ºC/g, "3ºD");
      return {
        ...t,
        courseIds: nextCourseIds,
        homeroomCourseId: nextHomeroom,
        notes: nextNotes,
      };
    });
    const requirements = data.requirements.map((r) =>
      r.courseId === "3C" ? { ...r, courseId: "3D" } : r
    );
    const entries = data.entries.map((e) =>
      e.courseId === "3C" ? { ...e, courseId: "3D" } : e
    );
    return {
      data: {
        ...data,
        courses,
        teachers,
        requirements,
        entries,
      },
      changed: true,
    };
  }

  const hasThirdYearParvulos = data.courses.some(
    (c) => c.grade === 3 && c.specialty === "atencion_parvulos"
  );
  if (hasThirdYearParvulos) {
    return { data, changed: false };
  }

  const course3D = DEFAULT_COURSES.find((c) => c.id === "3D");
  if (!course3D) return { data, changed: false };

  const newCourseId = generateUniqueCourseId(data.courses, 3, "D");
  const courses = [...data.courses, { ...course3D, id: newCourseId }];

  // Ensure all required subjects (sub-p3-* and sub-tp-csm) exist
  const existingSubjectIds = new Set(data.subjects.map((s) => s.id));
  const required3DReqs = DEFAULT_REQUIREMENTS.filter((r) => r.courseId === "3D");
  const neededSubjectIds = new Set(required3DReqs.map((r) => r.subjectId));
  const missingSubjects = DEFAULT_SUBJECTS.filter(
    (s) => neededSubjectIds.has(s.id) && !existingSubjectIds.has(s.id)
  ).map((s) => ({ ...s, planTypes: [...s.planTypes] }));
  const subjects = [...data.subjects, ...missingSubjects];

  // Ensure t-par-2 exists and existing teachers mapped to 3D include newCourseId in courseIds
  const seedTeacher3DMap = new Set(
    DEFAULT_TEACHERS.filter((t) => t.courseIds.includes("3D")).map((t) => t.id)
  );
  const existingTeacherIds = new Set(data.teachers.map((t) => t.id));
  const teachers = data.teachers.map((t) => {
    if (!seedTeacher3DMap.has(t.id)) return t;
    const nextCourseIds =
      t.courseIds.length > 0 && !t.courseIds.includes(newCourseId)
        ? [...t.courseIds, newCourseId]
        : t.courseIds;
    const nextSubjectIds =
      t.id === "t-pie-3" && !t.subjectIds.includes("sub-p3-mat")
        ? [...t.subjectIds, "sub-p3-mat"]
        : t.subjectIds;
    return {
      ...t,
      courseIds: nextCourseIds,
      subjectIds: nextSubjectIds,
    };
  });

  const seedPar2 = DEFAULT_TEACHERS.find((t) => t.id === "t-par-2");
  if (seedPar2 && !existingTeacherIds.has(seedPar2.id)) {
    const enabledForDay = (day: DayOfWeek) =>
      data.blocks
        .filter((b) => b.kind === "class" && isBlockEnabledOnDay(b, day))
        .map((b) => b.id);
    teachers.push({
      ...seedPar2,
      subjectIds: [...seedPar2.subjectIds],
      courseIds: seedPar2.courseIds.map((cid) =>
        cid === "3D" ? newCourseId : cid
      ),
      homeroomCourseId:
        seedPar2.homeroomCourseId === "3D"
          ? newCourseId
          : seedPar2.homeroomCourseId,
      availability: {
        lunes: enabledForDay("lunes"),
        martes: enabledForDay("martes"),
        miercoles: enabledForDay("miercoles"),
        jueves: enabledForDay("jueves"),
        viernes: enabledForDay("viernes"),
      },
    });
  }

  // Append 3D official requirements (avoid duplicates if partially present)
  const existing3DSubjs = new Set(
    data.requirements
      .filter((r) => r.courseId === newCourseId)
      .map((r) => r.subjectId)
  );
  const addedReqs = required3DReqs
    .filter((r) => !existing3DSubjs.has(r.subjectId))
    .map((r) => ({ ...r, courseId: newCourseId }));
  const requirements = [...data.requirements, ...addedReqs];

  const merged: SchoolData = {
    ...data,
    courses,
    subjects,
    teachers,
    requirements,
  };

  // Fill only missing slots so existing placed schedules stay untouched
  const filled = autoGenerateSchedule(merged, { keepExisting: true });
  return {
    data: {
      ...merged,
      entries: filled.entries,
    },
    changed: true,
  };
}

function applyOneTime3DMigration(data: SchoolData): SchoolData {
  if (typeof window === "undefined") return data;
  try {
    if (window.localStorage.getItem(MIG_3D_PARVULOS_KEY) === "1") {
      return data;
    }
    const { data: migrated, changed } = migrateAddThirdYearParvulos(data);
    window.localStorage.setItem(MIG_3D_PARVULOS_KEY, "1");
    if (changed) {
      saveSchoolData(migrated);
    }
    return migrated;
  } catch {
    return data;
  }
}

export function parseSchoolDataBackupJson(jsonText: string): SchoolData | null {
  try {
    const parsed = JSON.parse(jsonText);
    return normalizeSchoolData(parsed);
  } catch {
    return null;
  }
}

function openLocalDB(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openLocalDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  const db = await openLocalDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export function getLastSavedAt(): string | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: string };
    return typeof parsed.savedAt === "string" ? parsed.savedAt : null;
  } catch {
    return null;
  }
}

function ensureGradebook(data: SchoolData): SchoolData {
  if (data.gradebook && data.gradebook.students.length > 0) {
    return data;
  }
  return {
    ...data,
    gradebook: createSampleGradebook(data),
  };
}

export function loadSchoolData(): SchoolData {
  try {
    if (typeof window === "undefined") {
      return ensureGradebook(createInitialGuacoldaData());
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return ensureGradebook(createInitialGuacoldaData());
    }
    const normalized = normalizeSchoolData(JSON.parse(raw));
    if (!normalized) return ensureGradebook(createInitialGuacoldaData());
    return ensureGradebook(applyOneTime3DMigration(normalized));
  } catch {
    return ensureGradebook(createInitialGuacoldaData());
  }
}

/**
 * Checks IndexedDB on startup to recover saved state if localStorage was evicted
 * or if IndexedDB contains a more recent timestamp.
 */
export async function hydrateSchoolDataFromLocalDB(): Promise<PersistedEnvelope | null> {
  const env = await idbGet<PersistedEnvelope>(IDB_CURRENT_KEY);
  if (!env || !env.data) return null;
  const normalized = normalizeSchoolData(env.data);
  if (!normalized) return null;
  return {
    data: ensureGradebook(applyOneTime3DMigration(normalized)),
    savedAt: env.savedAt,
  };
}

export function saveSchoolData(data: SchoolData): string {
  const savedAt = new Date().toISOString();
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      window.localStorage.setItem(META_KEY, JSON.stringify({ savedAt }));
    }
  } catch {
    // Ignore localStorage quota errors; IndexedDB mirror below handles larger payloads
  }
  void idbSet<PersistedEnvelope>(IDB_CURRENT_KEY, { data, savedAt });
  return savedAt;
}

export function resetSchoolData(): SchoolData {
  const fresh = ensureGradebook(createInitialGuacoldaData());
  saveSchoolData(fresh);
  return fresh;
}

export function loadViewSimulation(): ViewSimulationState {
  try {
    if (typeof window === "undefined") {
      return { mode: "administrador", activeTeacherId: null };
    }
    const raw = window.localStorage.getItem(VIEW_SIM_KEY);
    if (!raw) return { mode: "administrador", activeTeacherId: null };
    const parsed = JSON.parse(raw) as Partial<ViewSimulationState>;
    const mode: SystemRole =
      parsed.mode === "docente" ||
      parsed.mode === "profesor_jefe" ||
      parsed.mode === "inspector_piso" ||
      parsed.mode === "inspector_general" ||
      parsed.mode === "coordinador_convivencia" ||
      parsed.mode === "administrador"
        ? parsed.mode
        : "administrador";
    const activeTeacherId =
      typeof parsed.activeTeacherId === "string" ? parsed.activeTeacherId : null;
    return { mode, activeTeacherId };
  } catch {
    return { mode: "administrador", activeTeacherId: null };
  }
}

export function saveViewSimulation(state: ViewSimulationState): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(VIEW_SIM_KEY, JSON.stringify(state));
    }
  } catch {
    // Best-effort local preference save
  }
}

export async function loadLocalSnapshots(): Promise<LocalSnapshot[]> {
  const fromIdb = await idbGet<LocalSnapshot[]>(IDB_SNAPSHOTS_KEY);
  if (Array.isArray(fromIdb)) {
    return fromIdb;
  }
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(SNAPSHOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalSnapshot[]) : [];
  } catch {
    return [];
  }
}

async function persistSnapshots(snapshots: LocalSnapshot[]): Promise<void> {
  const trimmed = snapshots.slice(0, MAX_LOCAL_SNAPSHOTS);
  await idbSet(IDB_SNAPSHOTS_KEY, trimmed);
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(trimmed));
    }
  } catch {
    // IndexedDB holds the authoritative copy if localStorage is tight
  }
}

export async function createLocalSnapshot(
  name: string,
  data: SchoolData
): Promise<LocalSnapshot[]> {
  const existing = await loadLocalSnapshots();
  const label =
    name.trim() ||
    `Respaldo ${new Date().toLocaleDateString("es-CL", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  const snapshot: LocalSnapshot = {
    id: `snap-${Date.now()}`,
    name: label,
    savedAt: new Date().toISOString(),
    courseCount: data.courses.length,
    teacherCount: data.teachers.length,
    entryCount: data.entries.length,
    data: JSON.parse(JSON.stringify(data)) as SchoolData,
  };
  const next = [snapshot, ...existing].slice(0, MAX_LOCAL_SNAPSHOTS);
  await persistSnapshots(next);
  return next;
}

export async function deleteLocalSnapshot(
  snapshotId: string
): Promise<LocalSnapshot[]> {
  const existing = await loadLocalSnapshots();
  const next = existing.filter((s) => s.id !== snapshotId);
  await persistSnapshots(next);
  return next;
}

export function requestPersistentStorage(): void {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      typeof navigator.storage.persist === "function"
    ) {
      void navigator.storage.persist();
    }
  } catch {
    // Best-effort persistent storage request for Android Chromium
  }
}
