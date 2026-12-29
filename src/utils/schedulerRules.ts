import {
  Course,
  DAYS_OF_WEEK,
  DayBlockSchedule,
  DayOfWeek,
  HoursRoundingPriority,
  JefaturaPairMode,
  RuleViolation,
  SPECIALTY_WORKSHOP_LABELS,
  ScheduleEntry,
  SchedulingRuleKey,
  SchedulingRulesConfig,
  SchoolData,
  SpecialtyContinuousVariant,
  SpecialtyType,
  Subject,
  TP_SPECIALTIES,
  Teacher,
  TimeBlock,
  TpSpecialtyType,
  ViolationCode,
  getAllowedSpecialtiesForGrade,
  getSubjectDivisionLabels,
  getSubjectPlans,
  getTeacherSubjectDivision,
  isDualDivisionSubject,
  subjectMatchesPlan,
} from "../types/schedule";

export const DEFAULT_SCHEDULING_RULES: SchedulingRulesConfig = {
  enforceTeacherAvailability: true,
  enforceTeacherCourseAssignment: true,
  enforceSameSubjectSameDay: true,
  maxSameSubjectHoursPerDay: 2,
  preventRecessSplit: true,
  enforceConsecutiveHours: true,
  enforceSpecialtyContinuousRules: true,
  enforceSpecialtyTimeWindows: true,
  enforceInnovacionBreakSplitPattern: true,
  enforceHomeroomDaySeparation: true,
  allowHomeroomMorningRegularAfternoonJefatura: true,
  allowHomeroomSameDayWhenMultiSubjectTP: true,
  jefaturaPairMode: "adjacent_or_separate_days",
  enforceWorkshopExclusivity: true,
  enforceGastronomiaSameDaySeparation: true,
  enforceDualDivisionDistinct: true,
  enforcePieSupportConstraints: true,
  warnTeacherOverCapacity: true,
};

const VALID_JEFATURA_PAIR_MODES = new Set<JefaturaPairMode>([
  "adjacent_or_separate_days",
  "separate_days_only",
  "adjacent_same_day_only",
  "flexible",
]);

export function normalizeSchedulingRules(raw: unknown): SchedulingRulesConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SCHEDULING_RULES };
  }
  const obj = raw as Partial<Record<keyof SchedulingRulesConfig, unknown>>;
  const boolOr = (val: unknown, fallback: boolean) =>
    typeof val === "boolean" ? val : fallback;
  const maxHrsRaw =
    typeof obj.maxSameSubjectHoursPerDay === "number" &&
    Number.isFinite(obj.maxSameSubjectHoursPerDay)
      ? Math.round(obj.maxSameSubjectHoursPerDay)
      : DEFAULT_SCHEDULING_RULES.maxSameSubjectHoursPerDay;
  const modeRaw =
    typeof obj.jefaturaPairMode === "string" &&
    VALID_JEFATURA_PAIR_MODES.has(obj.jefaturaPairMode as JefaturaPairMode)
      ? (obj.jefaturaPairMode as JefaturaPairMode)
      : DEFAULT_SCHEDULING_RULES.jefaturaPairMode;

  return {
    enforceTeacherAvailability: boolOr(
      obj.enforceTeacherAvailability,
      DEFAULT_SCHEDULING_RULES.enforceTeacherAvailability
    ),
    enforceTeacherCourseAssignment: boolOr(
      obj.enforceTeacherCourseAssignment,
      DEFAULT_SCHEDULING_RULES.enforceTeacherCourseAssignment
    ),
    enforceSameSubjectSameDay: boolOr(
      obj.enforceSameSubjectSameDay,
      DEFAULT_SCHEDULING_RULES.enforceSameSubjectSameDay
    ),
    maxSameSubjectHoursPerDay: Math.max(1, Math.min(4, maxHrsRaw)),
    preventRecessSplit: boolOr(
      obj.preventRecessSplit,
      DEFAULT_SCHEDULING_RULES.preventRecessSplit
    ),
    enforceConsecutiveHours: boolOr(
      obj.enforceConsecutiveHours,
      DEFAULT_SCHEDULING_RULES.enforceConsecutiveHours
    ),
    enforceSpecialtyContinuousRules: boolOr(
      obj.enforceSpecialtyContinuousRules,
      DEFAULT_SCHEDULING_RULES.enforceSpecialtyContinuousRules
    ),
    enforceSpecialtyTimeWindows: boolOr(
      obj.enforceSpecialtyTimeWindows,
      DEFAULT_SCHEDULING_RULES.enforceSpecialtyTimeWindows
    ),
    enforceInnovacionBreakSplitPattern: boolOr(
      obj.enforceInnovacionBreakSplitPattern,
      DEFAULT_SCHEDULING_RULES.enforceInnovacionBreakSplitPattern
    ),
    enforceHomeroomDaySeparation: boolOr(
      obj.enforceHomeroomDaySeparation,
      DEFAULT_SCHEDULING_RULES.enforceHomeroomDaySeparation
    ),
    allowHomeroomMorningRegularAfternoonJefatura: boolOr(
      obj.allowHomeroomMorningRegularAfternoonJefatura,
      DEFAULT_SCHEDULING_RULES.allowHomeroomMorningRegularAfternoonJefatura
    ),
    allowHomeroomSameDayWhenMultiSubjectTP: boolOr(
      obj.allowHomeroomSameDayWhenMultiSubjectTP,
      DEFAULT_SCHEDULING_RULES.allowHomeroomSameDayWhenMultiSubjectTP
    ),
    jefaturaPairMode: modeRaw,
    enforceWorkshopExclusivity: boolOr(
      obj.enforceWorkshopExclusivity,
      DEFAULT_SCHEDULING_RULES.enforceWorkshopExclusivity
    ),
    enforceGastronomiaSameDaySeparation: boolOr(
      obj.enforceGastronomiaSameDaySeparation,
      DEFAULT_SCHEDULING_RULES.enforceGastronomiaSameDaySeparation
    ),
    enforceDualDivisionDistinct: boolOr(
      obj.enforceDualDivisionDistinct,
      DEFAULT_SCHEDULING_RULES.enforceDualDivisionDistinct
    ),
    enforcePieSupportConstraints: boolOr(
      obj.enforcePieSupportConstraints,
      DEFAULT_SCHEDULING_RULES.enforcePieSupportConstraints
    ),
    warnTeacherOverCapacity: boolOr(
      obj.warnTeacherOverCapacity,
      DEFAULT_SCHEDULING_RULES.warnTeacherOverCapacity
    ),
  };
}

export function getEffectiveSchedulingRules(
  rules?: Partial<SchedulingRulesConfig> | null
): SchedulingRulesConfig {
  return rules ? normalizeSchedulingRules(rules) : DEFAULT_SCHEDULING_RULES;
}

export function getClassBlocks(blocks: TimeBlock[]): TimeBlock[] {
  return [...blocks]
    .filter((b) => b.kind === "class")
    .sort((a, b) => a.order - b.order);
}

export function getSortedBlocks(blocks: TimeBlock[]): TimeBlock[] {
  return [...blocks].sort((a, b) => a.order - b.order);
}

export function getBlockScheduleForDay(
  block: TimeBlock,
  day: DayOfWeek
): { startTime: string; endTime: string; enabled: boolean } {
  const override = block.daySchedules?.[day];
  return {
    startTime: override?.startTime || block.startTime,
    endTime: override?.endTime || block.endTime,
    enabled: override?.enabled !== false,
  };
}

export function isBlockEnabledOnDay(
  block: TimeBlock,
  day: DayOfWeek
): boolean {
  return getBlockScheduleForDay(block, day).enabled;
}

export function getBlockOrderForDay(
  block: TimeBlock,
  day: DayOfWeek
): number {
  const overrideOrder = block.daySchedules?.[day]?.order;
  return typeof overrideOrder === "number" &&
    Number.isFinite(overrideOrder) &&
    overrideOrder > 0
    ? overrideOrder
    : block.order;
}

export function getAllBlocksSortedForDay(
  blocks: TimeBlock[],
  day: DayOfWeek
): TimeBlock[] {
  return [...blocks].sort((a, b) => {
    const orderDiff = getBlockOrderForDay(a, day) - getBlockOrderForDay(b, day);
    if (orderDiff !== 0) return orderDiff;
    return a.order - b.order;
  });
}

export function getSortedBlocksForDay(
  blocks: TimeBlock[],
  day: DayOfWeek
): TimeBlock[] {
  return getAllBlocksSortedForDay(blocks, day)
    .map((block) => {
      const sched = getBlockScheduleForDay(block, day);
      const dayOrder = getBlockOrderForDay(block, day);
      return {
        block: {
          ...block,
          startTime: sched.startTime,
          endTime: sched.endTime,
          order: dayOrder,
        },
        enabled: sched.enabled,
      };
    })
    .filter((item) => item.enabled)
    .map((item) => item.block);
}

export function hasDifferentDayBlockOrders(blocks: TimeBlock[]): boolean {
  if (blocks.length <= 1) return false;
  const orderByDay = DAYS_OF_WEEK.map((d) =>
    getSortedBlocksForDay(blocks, d.id).map((b) => b.id)
  );
  for (let i = 0; i < orderByDay.length; i++) {
    for (let j = i + 1; j < orderByDay.length; j++) {
      const a = orderByDay[i];
      const b = orderByDay[j];
      const setA = new Set(a);
      const setB = new Set(b);
      const commonA = a.filter((id) => setB.has(id));
      const commonB = b.filter((id) => setA.has(id));
      if (
        commonA.length !== commonB.length ||
        commonA.some((id, idx) => id !== commonB[idx])
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Builds the official Liceo Guacolda weekly bell schedule preset:
 * - Lunes (09:55–16:30): B1, R1, B2, Almuerzo, B3, R3, B4 (4 blq.)
 * - Martes & Miércoles (08:15–16:25): B1, R1, B2, R2, B3, Almuerzo, B4, R3, B5 (5 blq.)
 * - Jueves (08:15–14:50): B1, R1, B2, R2, B3, Almuerzo, B4 (4 blq.)
 * - Viernes (08:15–12:45): B1, R1, B2, R2, B3 (3 blq.)
 * Uses 40-min pedagogical hours (80 min per 2-hr block), 15-min breaks, and 45-min lunch.
 */
export function buildGuacoldaWeeklyScheduleBlocks(): TimeBlock[] {
  return [
    {
      id: "b1",
      label: "Bloque 1",
      startTime: "08:15",
      endTime: "09:35",
      kind: "class",
      pedagogicalHours: 2,
      order: 1,
      daySchedules: {
        lunes: { startTime: "09:55", endTime: "11:15", enabled: true, order: 1 },
        martes: { startTime: "08:15", endTime: "09:35", enabled: true, order: 1 },
        miercoles: { startTime: "08:15", endTime: "09:35", enabled: true, order: 1 },
        jueves: { startTime: "08:15", endTime: "09:35", enabled: true, order: 1 },
        viernes: { startTime: "08:15", endTime: "09:35", enabled: true, order: 1 },
      },
    },
    {
      id: "r1",
      label: "Recreo 1",
      startTime: "09:35",
      endTime: "09:50",
      kind: "break",
      pedagogicalHours: 0,
      order: 2,
      daySchedules: {
        lunes: { startTime: "11:15", endTime: "11:30", enabled: true, order: 2 },
        martes: { startTime: "09:35", endTime: "09:50", enabled: true, order: 2 },
        miercoles: { startTime: "09:35", endTime: "09:50", enabled: true, order: 2 },
        jueves: { startTime: "09:35", endTime: "09:50", enabled: true, order: 2 },
        viernes: { startTime: "09:35", endTime: "09:50", enabled: true, order: 2 },
      },
    },
    {
      id: "b2",
      label: "Bloque 2",
      startTime: "09:50",
      endTime: "11:10",
      kind: "class",
      pedagogicalHours: 2,
      order: 3,
      daySchedules: {
        lunes: { startTime: "11:30", endTime: "12:50", enabled: true, order: 3 },
        martes: { startTime: "09:50", endTime: "11:10", enabled: true, order: 3 },
        miercoles: { startTime: "09:50", endTime: "11:10", enabled: true, order: 3 },
        jueves: { startTime: "09:50", endTime: "11:10", enabled: true, order: 3 },
        viernes: { startTime: "09:50", endTime: "11:10", enabled: true, order: 3 },
      },
    },
    {
      id: "r2",
      label: "Recreo 2",
      startTime: "11:10",
      endTime: "11:25",
      kind: "break",
      pedagogicalHours: 0,
      order: 4,
      daySchedules: {
        lunes: { startTime: "11:10", endTime: "11:25", enabled: false, order: 8 },
        martes: { startTime: "11:10", endTime: "11:25", enabled: true, order: 4 },
        miercoles: { startTime: "11:10", endTime: "11:25", enabled: true, order: 4 },
        jueves: { startTime: "11:10", endTime: "11:25", enabled: true, order: 4 },
        viernes: { startTime: "11:10", endTime: "11:25", enabled: true, order: 4 },
      },
    },
    {
      id: "b3",
      label: "Bloque 3",
      startTime: "11:25",
      endTime: "12:45",
      kind: "class",
      pedagogicalHours: 2,
      order: 5,
      daySchedules: {
        lunes: { startTime: "13:35", endTime: "14:55", enabled: true, order: 5 },
        martes: { startTime: "11:25", endTime: "12:45", enabled: true, order: 5 },
        miercoles: { startTime: "11:25", endTime: "12:45", enabled: true, order: 5 },
        jueves: { startTime: "11:25", endTime: "12:45", enabled: true, order: 5 },
        viernes: { startTime: "11:25", endTime: "12:45", enabled: true, order: 5 },
      },
    },
    {
      id: "alm",
      label: "Almuerzo",
      startTime: "12:45",
      endTime: "13:30",
      kind: "lunch",
      pedagogicalHours: 0,
      order: 6,
      daySchedules: {
        lunes: { startTime: "12:50", endTime: "13:35", enabled: true, order: 4 },
        martes: { startTime: "12:45", endTime: "13:30", enabled: true, order: 6 },
        miercoles: { startTime: "12:45", endTime: "13:30", enabled: true, order: 6 },
        jueves: { startTime: "12:45", endTime: "13:30", enabled: true, order: 6 },
        viernes: { startTime: "12:45", endTime: "13:30", enabled: false, order: 6 },
      },
    },
    {
      id: "b4",
      label: "Bloque 4",
      startTime: "13:30",
      endTime: "14:50",
      kind: "class",
      pedagogicalHours: 2,
      order: 7,
      daySchedules: {
        lunes: { startTime: "15:10", endTime: "16:30", enabled: true, order: 7 },
        martes: { startTime: "13:30", endTime: "14:50", enabled: true, order: 7 },
        miercoles: { startTime: "13:30", endTime: "14:50", enabled: true, order: 7 },
        jueves: { startTime: "13:30", endTime: "14:50", enabled: true, order: 7 },
        viernes: { startTime: "13:30", endTime: "14:50", enabled: false, order: 7 },
      },
    },
    {
      id: "r3",
      label: "Recreo 3",
      startTime: "14:50",
      endTime: "15:05",
      kind: "break",
      pedagogicalHours: 0,
      order: 8,
      daySchedules: {
        lunes: { startTime: "14:55", endTime: "15:10", enabled: true, order: 6 },
        martes: { startTime: "14:50", endTime: "15:05", enabled: true, order: 8 },
        miercoles: { startTime: "14:50", endTime: "15:05", enabled: true, order: 8 },
        jueves: { startTime: "14:50", endTime: "15:05", enabled: false, order: 8 },
        viernes: { startTime: "14:50", endTime: "15:05", enabled: false, order: 8 },
      },
    },
    {
      id: "b5",
      label: "Bloque 5",
      startTime: "15:05",
      endTime: "16:25",
      kind: "class",
      pedagogicalHours: 2,
      order: 9,
      daySchedules: {
        lunes: { startTime: "15:05", endTime: "16:25", enabled: false, order: 9 },
        martes: { startTime: "15:05", endTime: "16:25", enabled: true, order: 9 },
        miercoles: { startTime: "15:05", endTime: "16:25", enabled: true, order: 9 },
        jueves: { startTime: "15:05", endTime: "16:25", enabled: false, order: 9 },
        viernes: { startTime: "15:05", endTime: "16:25", enabled: false, order: 9 },
      },
    },
  ];
}

export function getClassBlocksForDay(
  blocks: TimeBlock[],
  day: DayOfWeek
): TimeBlock[] {
  return getSortedBlocksForDay(blocks, day).filter((b) => b.kind === "class");
}

export function blockHasCustomDaySchedule(block: TimeBlock): boolean {
  const schedules = DAYS_OF_WEEK.map((d) =>
    getBlockScheduleForDay(block, d.id)
  );
  if (schedules.some((s) => !s.enabled)) return true;
  const first = schedules[0];
  return schedules.some(
    (s) => s.startTime !== first.startTime || s.endTime !== first.endTime
  );
}

export function getDayTimeSpan(
  blocks: TimeBlock[],
  day: DayOfWeek
): {
  startTime: string;
  endTime: string;
  classBlockCount: number;
  pedagogicalHours: number;
} | null {
  const activeBlocks = getSortedBlocksForDay(blocks, day);
  if (activeBlocks.length === 0) return null;
  const classBlocks = activeBlocks.filter((b) => b.kind === "class");
  return {
    startTime: activeBlocks[0].startTime,
    endTime: activeBlocks[activeBlocks.length - 1].endTime,
    classBlockCount: classBlocks.length,
    pedagogicalHours: classBlocks.reduce(
      (sum, b) => sum + b.pedagogicalHours,
      0
    ),
  };
}

export function updateBlockDaySchedule(
  block: TimeBlock,
  day: DayOfWeek,
  patch: Partial<DayBlockSchedule>
): TimeBlock {
  const current = getBlockScheduleForDay(block, day);
  const existingOrder = block.daySchedules?.[day]?.order;
  const nextOrder =
    typeof patch.order === "number" &&
    Number.isFinite(patch.order) &&
    patch.order > 0
      ? Math.round(patch.order)
      : existingOrder;
  const nextForDay: DayBlockSchedule = {
    startTime: patch.startTime ?? current.startTime,
    endTime: patch.endTime ?? current.endTime,
    enabled: patch.enabled ?? current.enabled,
    ...(nextOrder !== undefined ? { order: nextOrder } : {}),
  };
  return {
    ...block,
    daySchedules: {
      ...(block.daySchedules ?? {}),
      [day]: nextForDay,
    },
  };
}

export function shiftTimeString(
  hhmm: string,
  deltaMinutes: number
): string | null {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return null;
  const next = mins + deltaMinutes;
  if (next < 0 || next >= 24 * 60) return null;
  const hh = String(Math.floor(next / 60)).padStart(2, "0");
  const mm = String(next % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  return hours * 60 + minutes;
}

/**
 * Returns the index in `sortedBlocks` right before which a live current-time line
 * should be drawn (0..sortedBlocks.length), or `null` when `nowMinutes` is outside
 * the school day window.
 */
export function getCurrentTimeInsertionIndex(
  sortedBlocks: TimeBlock[],
  nowMinutes: number
): number | null {
  if (sortedBlocks.length === 0) return null;
  const firstStart = parseTimeToMinutes(sortedBlocks[0].startTime);
  const lastEnd = parseTimeToMinutes(
    sortedBlocks[sortedBlocks.length - 1].endTime
  );
  if (firstStart === null || lastEnd === null) return null;
  if (nowMinutes < firstStart || nowMinutes > lastEnd) return null;

  for (let i = 0; i < sortedBlocks.length; i++) {
    const start = parseTimeToMinutes(sortedBlocks[i].startTime);
    if (start !== null && nowMinutes < start) {
      return i;
    }
  }
  return sortedBlocks.length;
}

export function isTeacherAvailable(
  teacher: Teacher,
  day: DayOfWeek,
  blockId: string
): boolean {
  const dayBlocks = teacher.availability[day] ?? [];
  return dayBlocks.includes(blockId);
}

export function getExpectedJefaturaKindsForGrade(
  grade: Course["grade"]
): Array<"consejo_curso" | "orientacion"> {
  return grade <= 2 ? ["consejo_curso", "orientacion"] : ["consejo_curso"];
}

export function isJefaturaSubjectAllowedForGrade(
  subject: Pick<Subject, "jefaturaKind"> | undefined,
  grade: Course["grade"]
): boolean {
  if (!subject?.jefaturaKind) return true;
  if (subject.jefaturaKind === "consejo_curso") return true;
  if (subject.jefaturaKind === "orientacion") return grade <= 2;
  return false;
}

export function isJefaturaSubject(subject: Subject | undefined): boolean {
  return subjectMatchesPlan(subject, "jefatura");
}

export function countHomeroomRegularSubjectsForCourse(
  data: Pick<SchoolData, "subjects" | "entries"> & {
    requirements?: SchoolData["requirements"];
  },
  courseId: string,
  homeroomTeacher: Teacher,
  extraEntry?: Pick<ScheduleEntry, "courseId" | "subjectId" | "teacherId" | "secondaryTeacherId">
): number {
  const subjectById = new Map(data.subjects.map((s) => [s.id, s]));
  const distinctSubjects = new Set<string>();

  for (const req of data.requirements ?? []) {
    if (req.courseId !== courseId || req.weeklyHours <= 0) continue;
    const subj = subjectById.get(req.subjectId);
    if (!subj || isJefaturaSubject(subj)) continue;
    const explicitlyAssigned =
      req.preferredTeacherId === homeroomTeacher.id ||
      req.secondaryTeacherId === homeroomTeacher.id;
    const implicitlyAssigned =
      !req.preferredTeacherId &&
      homeroomTeacher.subjectIds.includes(req.subjectId) &&
      isTeacherAssignedToCourse(homeroomTeacher, courseId);
    if (explicitlyAssigned || implicitlyAssigned) {
      distinctSubjects.add(req.subjectId);
    }
  }

  for (const entry of data.entries ?? []) {
    if (entry.courseId !== courseId) continue;
    if (
      entry.teacherId !== homeroomTeacher.id &&
      entry.secondaryTeacherId !== homeroomTeacher.id
    ) {
      continue;
    }
    const subj = subjectById.get(entry.subjectId);
    if (subj && !isJefaturaSubject(subj)) {
      distinctSubjects.add(entry.subjectId);
    }
  }

  if (
    extraEntry &&
    extraEntry.courseId === courseId &&
    (extraEntry.teacherId === homeroomTeacher.id ||
      extraEntry.secondaryTeacherId === homeroomTeacher.id)
  ) {
    const subj = subjectById.get(extraEntry.subjectId);
    if (subj && !isJefaturaSubject(subj)) {
      distinctSubjects.add(extraEntry.subjectId);
    }
  }

  return distinctSubjects.size;
}

export function isHomeroomMultiSubjectSpecialtyExempt(
  data: Pick<SchoolData, "subjects" | "entries"> & {
    requirements?: SchoolData["requirements"];
  },
  course: Course | undefined,
  homeroomTeacher: Teacher | undefined,
  extraEntry?: Pick<ScheduleEntry, "courseId" | "subjectId" | "teacherId" | "secondaryTeacherId">
): boolean {
  if (!course || !homeroomTeacher) return false;
  if (course.grade < 3 || course.specialty === "plan_general") return false;
  return (
    countHomeroomRegularSubjectsForCourse(
      data,
      course.id,
      homeroomTeacher,
      extraEntry
    ) >= 2
  );
}

export function isTeacherAssignedToCourse(
  teacher: Teacher,
  courseId: string
): boolean {
  if (teacher.homeroomCourseId === courseId) return true;
  if (!teacher.courseIds || teacher.courseIds.length === 0) return true;
  return teacher.courseIds.includes(courseId);
}

export function getSubjectWorkshopSpecialty(
  subject: Subject | undefined,
  course?: Course
): TpSpecialtyType | null {
  if (!subject || !subject.usesSpecialtyWorkshop) return null;
  const plans = getSubjectPlans(subject);
  if (
    course &&
    course.specialty !== "plan_general" &&
    plans.includes(course.specialty)
  ) {
    return course.specialty;
  }
  const firstTp = plans.find((p): p is TpSpecialtyType =>
    (TP_SPECIALTIES as string[]).includes(p)
  );
  return firstTp ?? null;
}

export function isAfternoonBlock(
  blocks: TimeBlock[],
  blockId: string,
  day: DayOfWeek
): boolean {
  const sortedForDay = getSortedBlocksForDay(blocks, day);
  const targetIdx = sortedForDay.findIndex((b) => b.id === blockId);
  if (targetIdx !== -1) {
    const lunchIdx = sortedForDay.findIndex((b) => b.kind === "lunch");
    if (lunchIdx !== -1) return targetIdx > lunchIdx;
    const mins = parseTimeToMinutes(sortedForDay[targetIdx].startTime);
    return mins !== null && mins >= 13 * 60 + 30;
  }
  const rawTarget = blocks.find((b) => b.id === blockId);
  if (!rawTarget) return false;
  const rawLunch = blocks.find((b) => b.kind === "lunch");
  if (rawLunch) return rawTarget.order > rawLunch.order;
  const mins = parseTimeToMinutes(rawTarget.startTime);
  return mins !== null && mins >= 13 * 60 + 30;
}

export function partitionClassBlocksForDay(
  blocks: TimeBlock[],
  day: DayOfWeek
): {
  all: TimeBlock[];
  morning: TimeBlock[];
  afternoon: TimeBlock[];
} {
  const all = getClassBlocksForDay(blocks, day);
  const morning: TimeBlock[] = [];
  const afternoon: TimeBlock[] = [];
  for (const blk of all) {
    if (isAfternoonBlock(blocks, blk.id, day)) {
      afternoon.push(blk);
    } else {
      morning.push(blk);
    }
  }
  return { all, morning, afternoon };
}

export function syncTeachersAvailabilityWithBlocks(
  prevBlocks: TimeBlock[],
  nextBlocks: TimeBlock[],
  teachers: Teacher[]
): Teacher[] {
  const prevClassIdsByDay = new Map(
    DAYS_OF_WEEK.map((d) => [
      d.id,
      new Set(getClassBlocksForDay(prevBlocks, d.id).map((b) => b.id)),
    ])
  );
  const nextClassIdsByDay = new Map(
    DAYS_OF_WEEK.map((d) => [
      d.id,
      getClassBlocksForDay(nextBlocks, d.id).map((b) => b.id),
    ])
  );
  const nextClassSetByDay = new Map(
    DAYS_OF_WEEK.map((d) => [d.id, new Set(nextClassIdsByDay.get(d.id) ?? [])])
  );

  return teachers.map((t) => {
    const nextAvail = { ...t.availability };
    for (const day of DAYS_OF_WEEK) {
      const prevDaySet = prevClassIdsByDay.get(day.id) ?? new Set<string>();
      const nextDayIds = nextClassIdsByDay.get(day.id) ?? [];
      const nextDaySet = nextClassSetByDay.get(day.id) ?? new Set<string>();
      const addedOnDay = nextDayIds.filter((id) => !prevDaySet.has(id));

      const filtered = (nextAvail[day.id] ?? []).filter((id) =>
        nextDaySet.has(id)
      );
      const hadAvailabilityOnDay = (t.availability[day.id] ?? []).length > 0;
      const extended =
        hadAvailabilityOnDay && addedOnDay.length > 0
          ? [...filtered, ...addedOnDay]
          : filtered;
      nextAvail[day.id] = Array.from(new Set(extended));
    }
    return { ...t, availability: nextAvail };
  });
}

export function getConsecutiveClassBlockPairsForDay(
  blocks: TimeBlock[],
  day: DayOfWeek,
  durationEach = 2,
  options?: { breakOnRecess?: boolean }
): Array<[TimeBlock, TimeBlock]> {
  const sortedForDay = getSortedBlocksForDay(blocks, day);
  const breakOnRecess = options?.breakOnRecess ?? durationEach === 1;
  const pairs: Array<[TimeBlock, TimeBlock]> = [];
  let prevClass: TimeBlock | null = null;
  for (const block of sortedForDay) {
    if (block.kind === "lunch" || (breakOnRecess && block.kind === "break")) {
      prevClass = null;
      continue;
    }
    if (block.kind === "class") {
      if (
        prevClass &&
        prevClass.pedagogicalHours === durationEach &&
        block.pedagogicalHours === durationEach
      ) {
        pairs.push([prevClass, block]);
      }
      prevClass = block;
    }
  }
  return pairs;
}

export function areBlocksConsecutiveOnDay(
  blocks: TimeBlock[],
  day: DayOfWeek,
  blockIds: string[],
  options?: { breakOnRecess?: boolean; allowCrossLunch?: boolean }
): boolean {
  if (blockIds.length <= 1) return true;
  const uniqueIds = Array.from(new Set(blockIds));
  if (uniqueIds.length !== blockIds.length) return false;

  const breakOnRecess = options?.breakOnRecess ?? false;
  const allowCrossLunch = options?.allowCrossLunch ?? false;
  const sortedForDay = getSortedBlocksForDay(blocks, day);
  const segments: string[][] = [];
  let currentSegment: string[] = [];

  for (const block of sortedForDay) {
    const breaksSegment =
      (!allowCrossLunch && block.kind === "lunch") ||
      (breakOnRecess && block.kind === "break");
    if (breaksSegment) {
      if (currentSegment.length > 0) {
        segments.push(currentSegment);
        currentSegment = [];
      }
      continue;
    }
    if (block.kind === "class") {
      currentSegment.push(block.id);
    }
  }
  if (currentSegment.length > 0) {
    segments.push(currentSegment);
  }

  const targetSegment = segments.find((seg) => seg.includes(uniqueIds[0]));
  if (!targetSegment) return false;

  const indices: number[] = [];
  for (const id of uniqueIds) {
    const idx = targetSegment.indexOf(id);
    if (idx === -1) return false;
    indices.push(idx);
  }
  indices.sort((a, b) => a - b);
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] !== indices[i - 1] + 1) return false;
  }
  return true;
}

export interface SpecialtyContinuousCatalogEntry {
  subjectId: string;
  label: string;
  nameAliases: string[];
  variant: SpecialtyContinuousVariant;
  splitBeforeHours?: number;
  splitAfterHours?: number;
}

export interface ResolvedSpecialtyContinuousRule {
  variant: SpecialtyContinuousVariant;
  splitBeforeHours?: number;
  splitAfterHours?: number;
  source: "subject" | "catalog";
}

export const SPECIALTY_CONTINUOUS_SUBJECT_CATALOG: SpecialtyContinuousCatalogEntry[] = [
  {
    subjectId: "sub-g3-map",
    label: "Cocina Mapuche y Fusión",
    nameAliases: ["cocina mapuche y fusion"],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-e3-bio",
    label: "Higiene y Bioseguridad del Ambiente",
    nameAliases: ["higiene y bioseguridad del ambiente"],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-e3-cui",
    label: "Aplicación de Cuidados Básicos",
    nameAliases: ["aplicacion de cuidados basicos"],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-e3-par",
    label: "Medición y Control de Parámetros Básicos en Salud",
    nameAliases: ["medicion y control de parametros basicos en salud"],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-g4-chi",
    label: "Cocina chilena (pastelería)",
    nameAliases: ["cocina chilena"],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-e4-pni",
    label: "Técnicas Básicas de Enfermería",
    nameAliases: [
      "tecnica basica de enfermeria",
      "tecnicas basicas de enfermeria",
    ],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-e4-iih",
    label: "Prevención y Control de Infecciones Intrahospitalaria",
    nameAliases: [
      "prevencion y control de infecciones intrahospitalaria",
      "prevencion y control de infecciones intrahospitalarias",
      "prevencion y control de infecciones intra hospitalarias",
      "prevencion y control de infecciones intra hospitalaria",
    ],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-p4-lit",
    label: "Expresión Literaria y Teatral con Párvulos",
    nameAliases: ["expresion literaria y teatral"],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-p4-act",
    label: "Actividades Educativas para Párvulos",
    nameAliases: ["actividades educativas para parvulos"],
    variant: "continuous_only",
  },
  {
    subjectId: "sub-g3-baj",
    label: "Elaboración de Alimentos de Baja Complejidad",
    nameAliases: ["elaboracion de alimentos de baja complejidad"],
    variant: "morning_only",
  },
  {
    subjectId: "sub-a4-rem",
    label: "Cálculo de remuneración, finiquitos y obligaciones laborales",
    nameAliases: [
      "calculo de remuneracion finiquito y obligaciones laborales",
      "calculo de remuneracion finiquitos y obligaciones laborales",
      "calculo de remuneraciones finiquitos y obligaciones laborales",
    ],
    variant: "monday_morning_only",
  },
  {
    subjectId: "sub-g4-int",
    label: "Innovación y Cocina Internacional",
    nameAliases: ["innovacion y cocina internacional"],
    variant: "continuous_break_split",
    splitBeforeHours: 2,
    splitAfterHours: 4,
  },
  {
    subjectId: "sub-e4-map",
    label: "Medicina Tradicional Mapuche",
    nameAliases: ["medicina tradicional mapuche"],
    variant: "same_day_flexible",
  },
];

function isStrictSpecialtyContinuousRule(
  rule: ResolvedSpecialtyContinuousRule | null
): boolean {
  return Boolean(rule && rule.variant !== "same_day_flexible");
}

function normalizeSpanishMatchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function getSpecialtyContinuousRule(
  subject:
    | Pick<
        Subject,
        | "id"
        | "name"
        | "allHoursContinuous"
        | "continuousVariant"
        | "continuousSplitBeforeHours"
        | "continuousSplitAfterHours"
      >
    | undefined,
  rules?: Partial<SchedulingRulesConfig> | null
): ResolvedSpecialtyContinuousRule | null {
  if (!subject) return null;
  const effective = getEffectiveSchedulingRules(rules);
  if (!effective.enforceSpecialtyContinuousRules) return null;
  if (subject.allHoursContinuous === false) return null;

  if (subject.allHoursContinuous === true || subject.continuousVariant) {
    const variant: SpecialtyContinuousVariant =
      subject.continuousVariant ?? "continuous_only";
    const splitBeforeHours =
      variant === "continuous_break_split"
        ? subject.continuousSplitBeforeHours ?? 2
        : undefined;
    const splitAfterHours =
      variant === "continuous_break_split"
        ? subject.continuousSplitAfterHours ?? 4
        : undefined;
    return {
      variant,
      splitBeforeHours,
      splitAfterHours,
      source: "subject",
    };
  }

  const normalizedName = normalizeSpanishMatchText(subject.name ?? "");
  const matched = SPECIALTY_CONTINUOUS_SUBJECT_CATALOG.find((entry) => {
    if (entry.subjectId === subject.id) return true;
    if (!normalizedName) return false;
    return entry.nameAliases.some(
      (alias) => normalizedName === alias || normalizedName.includes(alias)
    );
  });

  if (!matched) return null;
  return {
    variant: matched.variant,
    splitBeforeHours: matched.splitBeforeHours,
    splitAfterHours: matched.splitAfterHours,
    source: "catalog",
  };
}

export function matchesBreakSplitPattern(
  blocks: TimeBlock[],
  day: DayOfWeek,
  blockIds: string[],
  beforeHours: number,
  afterHours: number
): boolean {
  if (blockIds.length < 2) return false;
  const idSet = new Set(blockIds);
  const sortedForDay = getSortedBlocksForDay(blocks, day);
  const selectedPositions: Array<{ sortedIdx: number; hours: number }> = [];

  for (let i = 0; i < sortedForDay.length; i++) {
    const blk = sortedForDay[i];
    if (blk.kind === "class" && idSet.has(blk.id)) {
      selectedPositions.push({ sortedIdx: i, hours: blk.pedagogicalHours });
    }
  }
  if (selectedPositions.length !== idSet.size) return false;
  const totalHours = selectedPositions.reduce((acc, p) => acc + p.hours, 0);
  if (totalHours !== beforeHours + afterHours) return false;

  // Ensure no non-selected class block sits between first and last selected block
  const firstIdx = selectedPositions[0].sortedIdx;
  const lastIdx = selectedPositions[selectedPositions.length - 1].sortedIdx;
  for (let i = firstIdx; i <= lastIdx; i++) {
    const blk = sortedForDay[i];
    if (blk.kind === "class" && !idSet.has(blk.id)) {
      return false;
    }
  }

  // Check if any break/lunch divider strictly between two selected blocks yields beforeHours / afterHours
  let runningHours = 0;
  for (let i = firstIdx; i <= lastIdx; i++) {
    const blk = sortedForDay[i];
    if (blk.kind === "class" && idSet.has(blk.id)) {
      runningHours += blk.pedagogicalHours;
    } else if (
      (blk.kind === "break" || blk.kind === "lunch") &&
      runningHours === beforeHours &&
      totalHours - runningHours === afterHours
    ) {
      return true;
    }
  }
  return false;
}

export function findContiguousBlockSequencesForDay(
  blocks: TimeBlock[],
  day: DayOfWeek,
  targetHours: number,
  options?: {
    breakOnRecess?: boolean;
    allowCrossLunch?: boolean;
    morningOnly?: boolean;
    requireBreakSplit?: { beforeHours: number; afterHours: number };
  }
): TimeBlock[][] {
  if (targetHours <= 0) return [];
  const breakOnRecess = options?.breakOnRecess ?? false;
  const allowCrossLunch = options?.allowCrossLunch ?? false;
  const morningOnly = options?.morningOnly ?? false;
  const sortedForDay = getSortedBlocksForDay(blocks, day);

  const segments: TimeBlock[][] = [];
  let current: TimeBlock[] = [];
  for (const blk of sortedForDay) {
    if (morningOnly && blk.kind === "class" && isAfternoonBlock(blocks, blk.id, day)) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      continue;
    }
    const breaksSegment =
      (!allowCrossLunch && blk.kind === "lunch") ||
      (breakOnRecess && blk.kind === "break");
    if (breaksSegment) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      continue;
    }
    if (blk.kind === "class") {
      current.push(blk);
    }
  }
  if (current.length > 0) segments.push(current);

  const sequences: TimeBlock[][] = [];
  for (const seg of segments) {
    for (let start = 0; start < seg.length; start++) {
      let sum = 0;
      const slice: TimeBlock[] = [];
      for (let end = start; end < seg.length; end++) {
        sum += seg[end].pedagogicalHours;
        slice.push(seg[end]);
        if (sum === targetHours) {
          if (options?.requireBreakSplit) {
            if (
              matchesBreakSplitPattern(
                blocks,
                day,
                slice.map((b) => b.id),
                options.requireBreakSplit.beforeHours,
                options.requireBreakSplit.afterHours
              )
            ) {
              sequences.push([...slice]);
            }
          } else {
            sequences.push([...slice]);
          }
          break;
        }
        if (sum > targetHours) break;
      }
    }
  }
  return sequences;
}

export function hasUnbrokenSegmentForHours(
  blocks: TimeBlock[],
  day: DayOfWeek,
  targetHours: number,
  options?: { morningOnly?: boolean; allowCrossLunch?: boolean }
): boolean {
  return (
    findContiguousBlockSequencesForDay(blocks, day, targetHours, {
      breakOnRecess: true,
      allowCrossLunch: options?.allowCrossLunch ?? false,
      morningOnly: options?.morningOnly ?? false,
    }).length > 0
  );
}

export function getDefaultRoomForSubject(
  subject: Subject | undefined,
  course: Course
): string {
  if (!subject) return course.room;
  const workshopSpec = getSubjectWorkshopSpecialty(subject, course);
  if (workshopSpec) {
    return SPECIALTY_WORKSHOP_LABELS[workshopSpec];
  }
  return course.room;
}

export function getHomeroomTeacherForCourse(
  teachers: Teacher[],
  courseId: string
): Teacher | undefined {
  return teachers.find(
    (t) => t.role === "asignatura" && t.homeroomCourseId === courseId
  );
}

export interface AssignmentCandidate {
  id?: string;
  courseId: string;
  day: DayOfWeek;
  blockId: string;
  subjectId: string;
  teacherId: string;
  supportTeacherId?: string | null;
  secondaryTeacherId?: string | null;
  room?: string;
  secondaryRoom?: string;
}

/**
 * Validates a proposed or existing schedule entry against all institutional rules:
 * 1. Titular teacher availability on that day & block
 * 2. Titular teacher no double-booking across courses on that day & block
 * 3. PIE Educación Diferencial support teacher role, availability, and no double-booking
 * 4. Same teacher cannot teach the same subject twice in the same day to the same course
 * 5. Profesor Jefe rule: on the day the homeroom teacher teaches their subject to their
 *    homeroom course, that course cannot have Consejo de Curso y Orientación (1º-2º)
 *    or Consejo de Curso (3º-4º) — and vice versa.
 * 6. Correct jefatura subject for grade (1º-2º vs 3º-4º)
 */
function entryInvolvesTeacher(
  entry: Pick<ScheduleEntry, "teacherId" | "supportTeacherId" | "secondaryTeacherId">,
  teacherId: string
): boolean {
  return (
    entry.teacherId === teacherId ||
    entry.supportTeacherId === teacherId ||
    entry.secondaryTeacherId === teacherId
  );
}

export function validateAssignment(
  data: Pick<SchoolData, "courses" | "subjects" | "teachers" | "entries"> & {
    blocks?: TimeBlock[];
    requirements?: SchoolData["requirements"];
    schedulingRules?: SchedulingRulesConfig;
  },
  candidate: AssignmentCandidate
): RuleViolation[] {
  const violations: RuleViolation[] = [];
  const rules = getEffectiveSchedulingRules(data.schedulingRules);
  const course = data.courses.find((c) => c.id === candidate.courseId);
  const subject = data.subjects.find((s) => s.id === candidate.subjectId);
  const teacher = data.teachers.find((t) => t.id === candidate.teacherId);
  const block = data.blocks?.find((b) => b.id === candidate.blockId);

  if (block && !isBlockEnabledOnDay(block, candidate.day)) {
    const dayLabel =
      DAYS_OF_WEEK.find((d) => d.id === candidate.day)?.label ?? candidate.day;
    violations.push({
      code: "BLOCK_DISABLED_ON_DAY",
      severity: "error",
      message: `${block.label} no tiene jornada habilitada el día ${dayLabel}.`,
      entryId: candidate.id,
      courseId: candidate.courseId,
      day: candidate.day,
      blockId: candidate.blockId,
      teacherId: candidate.teacherId,
    });
  }

  const otherEntries = data.entries.filter((entry) => {
    if (candidate.id && entry.id === candidate.id) return false;
    if (
      entry.courseId === candidate.courseId &&
      entry.day === candidate.day &&
      entry.blockId === candidate.blockId
    ) {
      return false;
    }
    return true;
  });

  if (teacher) {
    // Rule 1: Availability
    if (
      rules.enforceTeacherAvailability &&
      !isTeacherAvailable(teacher, candidate.day, candidate.blockId)
    ) {
      violations.push({
        code: "TEACHER_UNAVAILABLE",
        severity: "error",
        message: `${teacher.name} no tiene disponibilidad registrada este día y bloque.`,
        entryId: candidate.id,
        courseId: candidate.courseId,
        day: candidate.day,
        blockId: candidate.blockId,
        teacherId: teacher.id,
      });
    }

    // Rule 2: No teacher collision in same day + block (structural — always active)
    const clashEntry = otherEntries.find(
      (e) =>
        e.day === candidate.day &&
        e.blockId === candidate.blockId &&
        entryInvolvesTeacher(e, teacher.id)
    );
    if (clashEntry) {
      const clashCourse = data.courses.find((c) => c.id === clashEntry.courseId);
      violations.push({
        code: "TEACHER_CLASH",
        severity: "error",
        message: `${teacher.name} ya tiene clase asignada en ${clashCourse?.name ?? clashEntry.courseId} en este mismo bloque.`,
        entryId: candidate.id,
        courseId: candidate.courseId,
        day: candidate.day,
        blockId: candidate.blockId,
        teacherId: teacher.id,
      });
    }

    // Rule 1b: Teacher course assignment check (when courses are configured for the teacher)
    if (
      rules.enforceTeacherCourseAssignment &&
      !isTeacherAssignedToCourse(teacher, candidate.courseId)
    ) {
      violations.push({
        code: "TEACHER_NOT_ASSIGNED_TO_COURSE",
        severity: "error",
        message: `${teacher.name} no tiene asignado el curso ${course?.name ?? candidate.courseId} en su perfil docente.`,
        entryId: candidate.id,
        courseId: candidate.courseId,
        day: candidate.day,
        blockId: candidate.blockId,
        teacherId: teacher.id,
      });
    }

    // Rule 4: Same subject on the same day / consecutive hours / specialty continuous rules
    const continuousRule = getSpecialtyContinuousRule(subject, rules);
    if (continuousRule && rules.enforceSpecialtyTimeWindows) {
      if (continuousRule.variant === "monday_morning_only") {
        const isAfternoon =
          data.blocks && data.blocks.length > 0
            ? isAfternoonBlock(data.blocks, candidate.blockId, candidate.day)
            : false;
        if (candidate.day !== "lunes" || isAfternoon) {
          violations.push({
            code: "SPECIALTY_TIME_WINDOW",
            severity: "error",
            message: `${subject?.name ?? "Esta asignatura"} en ${course?.name ?? candidate.courseId} debe impartirse con todas sus horas continuas únicamente el lunes en la mañana.`,
            entryId: candidate.id,
            courseId: candidate.courseId,
            day: candidate.day,
            blockId: candidate.blockId,
            teacherId: teacher.id,
          });
        }
      } else if (continuousRule.variant === "morning_only") {
        const isAfternoon =
          data.blocks && data.blocks.length > 0
            ? isAfternoonBlock(data.blocks, candidate.blockId, candidate.day)
            : false;
        if (isAfternoon) {
          violations.push({
            code: "SPECIALTY_TIME_WINDOW",
            severity: "error",
            message: `${subject?.name ?? "Esta asignatura"} en ${course?.name ?? candidate.courseId} debe impartirse con todas sus horas continuas únicamente durante la mañana.`,
            entryId: candidate.id,
            courseId: candidate.courseId,
            day: candidate.day,
            blockId: candidate.blockId,
            teacherId: teacher.id,
          });
        }
      }
    }

    const strictContinuousRule = isStrictSpecialtyContinuousRule(continuousRule);
    const sameSubjectEntriesOtherDays = strictContinuousRule
      ? otherEntries.filter(
          (e) =>
            e.courseId === candidate.courseId &&
            e.subjectId === candidate.subjectId &&
            e.day !== candidate.day
        )
      : [];
    if (strictContinuousRule && sameSubjectEntriesOtherDays.length > 0) {
      const otherDayId = sameSubjectEntriesOtherDays[0].day;
      const otherDayLabel =
        DAYS_OF_WEEK.find((d) => d.id === otherDayId)?.label ?? otherDayId;
      violations.push({
        code: "CONSECUTIVE_HOURS_SPLIT",
        severity: "error",
        message: `${subject?.name ?? "Esta asignatura"} en ${course?.name ?? candidate.courseId} debe concentrar todas sus horas continuas en un solo día (ya tiene clases el día ${otherDayLabel}).`,
        entryId: candidate.id,
        courseId: candidate.courseId,
        day: candidate.day,
        blockId: candidate.blockId,
        teacherId: teacher.id,
      });
    }

    const sameSubjectEntriesToday = otherEntries.filter(
      (e) =>
        e.courseId === candidate.courseId &&
        e.day === candidate.day &&
        e.subjectId === candidate.subjectId
    );
    const usesOnlyOneHourBlocks = Boolean(
      data.blocks &&
        data.blocks.some((b) => b.kind === "class" && b.pedagogicalHours === 1) &&
        !data.blocks.some((b) => b.kind === "class" && b.pedagogicalHours >= 2)
    );
    if (sameSubjectEntriesToday.length > 0) {
      const hasUnbrokenOneHourPairs =
        rules.preventRecessSplit &&
        usesOnlyOneHourBlocks &&
        Boolean(
          data.blocks &&
            getConsecutiveClassBlockPairsForDay(data.blocks, candidate.day, 1, {
              breakOnRecess: true,
            }).length > 0
        );
      if (continuousRule?.variant === "same_day_flexible") {
        // Flexible specialty rule: omits max-2h/day and allows all hours on the same day,
        // either contiguous (e.g. 4h together) or split across morning/afternoon/other blocks.
      } else if (continuousRule) {
        // Specialty continuous rules override max-2h/day and require all hours contiguous on one day
        const allBlockIds = [
          ...sameSubjectEntriesToday.map((e) => e.blockId),
          candidate.blockId,
        ];
        if (data.blocks && data.blocks.length > 0) {
          const allowCrossLunch =
            continuousRule.variant === "continuous_break_split";
          const morningOnly =
            continuousRule.variant === "morning_only" ||
            continuousRule.variant === "monday_morning_only";
          const req = data.requirements?.find(
            (r) =>
              r.courseId === candidate.courseId &&
              r.subjectId === candidate.subjectId
          );
          const blockHrs = new Map(
            data.blocks.map((b) => [b.id, b.pedagogicalHours])
          );
          const sumHrs = allBlockIds.reduce(
            (acc, bid) => acc + (blockHrs.get(bid) ?? 0),
            0
          );
          const targetHours = req?.weeklyHours ?? sumHrs;
          const shouldBreakOnRecess =
            !allowCrossLunch &&
            hasUnbrokenSegmentForHours(data.blocks, candidate.day, targetHours, {
              morningOnly,
              allowCrossLunch: false,
            });
          if (
            !areBlocksConsecutiveOnDay(data.blocks, candidate.day, allBlockIds, {
              breakOnRecess: shouldBreakOnRecess,
              allowCrossLunch,
            })
          ) {
            const splitByRecess =
              shouldBreakOnRecess &&
              areBlocksConsecutiveOnDay(data.blocks, candidate.day, allBlockIds, {
                breakOnRecess: false,
                allowCrossLunch,
              });
            violations.push({
              code: "CONSECUTIVE_HOURS_SPLIT",
              severity: "error",
              message: allowCrossLunch
                ? `${subject?.name ?? "Esta asignatura"} en ${course?.name ?? candidate.courseId} debe mantener todas sus horas continuas el mismo día (solo pueden quedar divididas por recreo o almuerzo, sin otras clases entre medio).`
                : splitByRecess
                  ? `${subject?.name ?? "Esta asignatura"} en ${course?.name ?? candidate.courseId} tiene horas continuas sin corte de recreo: sus bloques del mismo día deben ir seguidos.`
                  : `${subject?.name ?? "Esta asignatura"} en ${course?.name ?? candidate.courseId} está configurado con todas sus horas continuas: sus bloques deben quedar consecutivos sin saltos ni cruce de almuerzo.`,
              entryId: candidate.id,
              courseId: candidate.courseId,
              day: candidate.day,
              blockId: candidate.blockId,
              teacherId: teacher.id,
            });
          }
        }
      } else if (subject?.consecutiveHours && rules.enforceConsecutiveHours) {
        const allBlockIds = [
          ...sameSubjectEntriesToday.map((e) => e.blockId),
          candidate.blockId,
        ];
        if (
          data.blocks &&
          data.blocks.length > 0 &&
          !areBlocksConsecutiveOnDay(data.blocks, candidate.day, allBlockIds, {
            breakOnRecess: hasUnbrokenOneHourPairs,
          })
        ) {
          const splitByRecess =
            hasUnbrokenOneHourPairs &&
            areBlocksConsecutiveOnDay(data.blocks, candidate.day, allBlockIds, {
              breakOnRecess: false,
            });
          violations.push({
            code: "CONSECUTIVE_HOURS_SPLIT",
            severity: "error",
            message: splitByRecess
              ? `${subject.name} en ${course?.name ?? candidate.courseId} no puede quedar dividida por un recreo: sus bloques del mismo día deben ir seguidos antes o después del recreo.`
              : `${subject.name} en ${course?.name ?? candidate.courseId} está configurado con horas juntas: sus bloques del mismo día deben quedar consecutivos sin saltos ni cruce de almuerzo.`,
            entryId: candidate.id,
            courseId: candidate.courseId,
            day: candidate.day,
            blockId: candidate.blockId,
            teacherId: teacher.id,
          });
        }
      } else if (
        rules.enforceSameSubjectSameDay &&
        usesOnlyOneHourBlocks &&
        data.blocks
      ) {
        const allBlockIds = [
          ...sameSubjectEntriesToday.map((e) => e.blockId),
          candidate.blockId,
        ];
        const maxPerDay = Math.max(1, Math.min(4, rules.maxSameSubjectHoursPerDay));
        const tooMany = allBlockIds.length > maxPerDay;
        const notConsecutive =
          maxPerDay > 1 &&
          !areBlocksConsecutiveOnDay(data.blocks, candidate.day, allBlockIds, {
            breakOnRecess: hasUnbrokenOneHourPairs,
          });
        if (tooMany || notConsecutive) {
          const splitByRecess =
            !tooMany &&
            hasUnbrokenOneHourPairs &&
            areBlocksConsecutiveOnDay(data.blocks, candidate.day, allBlockIds, {
              breakOnRecess: false,
            });
          violations.push({
            code: "SAME_SUBJECT_SAME_DAY",
            severity: "error",
            message: splitByRecess
              ? `En bloques de 1 hora, ${subject?.name ?? "la asignatura"} no puede quedar dividida por un recreo en ${course?.name ?? candidate.courseId}: agrupa las horas seguidas antes o después del recreo.`
              : `En bloques de 1 hora, ${subject?.name ?? "la asignatura"} solo puede agruparse hasta ${maxPerDay} hora${maxPerDay === 1 ? "" : "s"} consecutiva${maxPerDay === 1 ? "" : "s"} el mismo día en ${course?.name ?? candidate.courseId}.`,
            entryId: candidate.id,
            courseId: candidate.courseId,
            day: candidate.day,
            blockId: candidate.blockId,
            teacherId: teacher.id,
          });
        }
      } else if (rules.enforceSameSubjectSameDay && !subject?.consecutiveHours) {
        const sameTeacherSameSubject = sameSubjectEntriesToday.find(
          (e) => e.teacherId === candidate.teacherId
        );
        if (sameTeacherSameSubject) {
          violations.push({
            code: "SAME_SUBJECT_SAME_DAY",
            severity: "error",
            message: `${teacher.name} no puede impartir dos clases de ${subject?.name ?? "la misma asignatura"} el mismo día a ${course?.name ?? candidate.courseId}.`,
            entryId: candidate.id,
            courseId: candidate.courseId,
            day: candidate.day,
            blockId: candidate.blockId,
            teacherId: teacher.id,
          });
        }
      }
    }
  }

  // Rule 3: Educación Diferencial (PIE) co-teacher validation
  if (candidate.supportTeacherId && rules.enforcePieSupportConstraints) {
    const supportTeacher = data.teachers.find(
      (t) => t.id === candidate.supportTeacherId
    );
    if (supportTeacher) {
      if (supportTeacher.role !== "diferencial") {
        violations.push({
          code: "SUPPORT_TEACHER_ROLE",
          severity: "error",
          message: `${supportTeacher.name} no corresponde a rol de Educación Diferencial.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: supportTeacher.id,
        });
      }
      if (
        rules.enforceTeacherAvailability &&
        !isTeacherAvailable(supportTeacher, candidate.day, candidate.blockId)
      ) {
        violations.push({
          code: "SUPPORT_TEACHER_UNAVAILABLE",
          severity: "error",
          message: `${supportTeacher.name} (Ed. Diferencial) no asiste en este día y bloque.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: supportTeacher.id,
        });
      }
      if (
        rules.enforceTeacherCourseAssignment &&
        !isTeacherAssignedToCourse(supportTeacher, candidate.courseId)
      ) {
        violations.push({
          code: "SUPPORT_TEACHER_NOT_ASSIGNED_TO_COURSE",
          severity: "error",
          message: `${supportTeacher.name} (Ed. Diferencial) no tiene asignado acompañamiento en ${course?.name ?? candidate.courseId}.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: supportTeacher.id,
        });
      }
      const supportClash = otherEntries.find(
        (e) =>
          e.day === candidate.day &&
          e.blockId === candidate.blockId &&
          entryInvolvesTeacher(e, supportTeacher.id)
      );
      if (supportClash) {
        const clashCourse = data.courses.find(
          (c) => c.id === supportClash.courseId
        );
        violations.push({
          code: "SUPPORT_TEACHER_CLASH",
          severity: "error",
          message: `${supportTeacher.name} (Ed. Diferencial) ya acompaña en ${clashCourse?.name ?? supportClash.courseId} en este bloque.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: supportTeacher.id,
        });
      }
    }
  }

  // Rule 3b: Dual-division second teacher validation (e.g. Artes Visuales + Música)
  if (candidate.secondaryTeacherId) {
    const [div1Label, div2Label] = getSubjectDivisionLabels(subject);
    if (
      rules.enforceDualDivisionDistinct &&
      candidate.secondaryTeacherId === candidate.teacherId
    ) {
      violations.push({
        code: "DUAL_DIVISION_SAME_TEACHER",
        severity: "error",
        message: `${div1Label} y ${div2Label} deben impartirse en simultáneo por dos docentes distintos.`,
        entryId: candidate.id,
        courseId: candidate.courseId,
        day: candidate.day,
        blockId: candidate.blockId,
        teacherId: candidate.secondaryTeacherId,
      });
    }
    const secondaryTeacher = data.teachers.find(
      (t) => t.id === candidate.secondaryTeacherId
    );
    if (secondaryTeacher) {
      if (
        rules.enforceTeacherAvailability &&
        !isTeacherAvailable(secondaryTeacher, candidate.day, candidate.blockId)
      ) {
        violations.push({
          code: "SECONDARY_TEACHER_UNAVAILABLE",
          severity: "error",
          message: `${secondaryTeacher.name} (${div2Label}) no tiene disponibilidad en este día y bloque.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: secondaryTeacher.id,
        });
      }
      if (
        rules.enforceTeacherCourseAssignment &&
        !isTeacherAssignedToCourse(secondaryTeacher, candidate.courseId)
      ) {
        violations.push({
          code: "SECONDARY_TEACHER_NOT_ASSIGNED_TO_COURSE",
          severity: "error",
          message: `${secondaryTeacher.name} (${div2Label}) no tiene asignado el curso ${course?.name ?? candidate.courseId}.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: secondaryTeacher.id,
        });
      }
      const secondaryClash = otherEntries.find(
        (e) =>
          e.day === candidate.day &&
          e.blockId === candidate.blockId &&
          entryInvolvesTeacher(e, secondaryTeacher.id)
      );
      if (secondaryClash) {
        const clashCourse = data.courses.find(
          (c) => c.id === secondaryClash.courseId
        );
        violations.push({
          code: "SECONDARY_TEACHER_CLASH",
          severity: "error",
          message: `${secondaryTeacher.name} (${div2Label}) ya tiene clase asignada en ${clashCourse?.name ?? secondaryClash.courseId} en este mismo bloque.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: secondaryTeacher.id,
        });
      }
    }
    if (
      rules.enforceDualDivisionDistinct &&
      candidate.room &&
      candidate.secondaryRoom &&
      candidate.room.trim().toLowerCase() === candidate.secondaryRoom.trim().toLowerCase()
    ) {
      violations.push({
        code: "DUAL_DIVISION_SAME_ROOM",
        severity: "error",
        message: `${div1Label} y ${div2Label} deben utilizar espacios distintos en el mismo bloque.`,
        entryId: candidate.id,
        courseId: candidate.courseId,
        day: candidate.day,
        blockId: candidate.blockId,
        teacherId: candidate.secondaryTeacherId,
      });
    }
  }

  // Rule 6: Correct Jefatura subject for grade (Consejo de curso: 1º–4º, Orientación: 1º–2º)
  if (course && subject && isJefaturaSubject(subject)) {
    if (!isJefaturaSubjectAllowedForGrade(subject, course.grade)) {
      violations.push({
        code: "WRONG_JEFATURA_GRADE",
        severity: "error",
        message: `${subject.name} corresponde solo a 1º y 2º Medio; para ${course.name} utiliza "Consejo de curso".`,
        entryId: candidate.id,
        courseId: candidate.courseId,
        day: candidate.day,
        blockId: candidate.blockId,
        teacherId: candidate.teacherId,
      });
    }
  }

  // Rule 5: Profesor Jefe cannot have Consejo de Curso / Orientación on the same day
  // they teach their regular subject to their homeroom course, with optional exceptions:
  // (a) 3º/4º Medio specialty courses where the Profesor Jefe teaches 2+ distinct regular subjects
  //     to that same course (excluding Consejo de curso) can have Consejo de curso on the same day.
  // (b) Optional morning-regular + afternoon-jefatura fallback.
  if (rules.enforceHomeroomDaySeparation && course && subject) {
    const homeroomTeacher = getHomeroomTeacherForCourse(
      data.teachers,
      course.id
    );
    const exemptByMultiSubjectTP =
      rules.allowHomeroomSameDayWhenMultiSubjectTP &&
      isHomeroomMultiSubjectSpecialtyExempt(
        data,
        course,
        homeroomTeacher,
        candidate
      );
    if (homeroomTeacher && !exemptByMultiSubjectTP) {
      const courseSameDayEntries = otherEntries.filter(
        (e) => e.courseId === course.id && e.day === candidate.day
      );
      const allowMorningAfternoon =
        rules.allowHomeroomMorningRegularAfternoonJefatura;
      const blocksForCheck = data.blocks ?? [];
      const candidateIsAfternoon = isAfternoonBlock(
        blocksForCheck,
        candidate.blockId,
        candidate.day
      );

      if (isJefaturaSubject(subject)) {
        // Placing Consejo de Curso / Orientación -> check if homeroom teacher teaches a regular subject today
        const homeroomRegularEntriesToday = courseSameDayEntries.filter((e) => {
          const entrySubj = data.subjects.find((s) => s.id === e.subjectId);
          return (
            e.teacherId === homeroomTeacher.id && !isJefaturaSubject(entrySubj)
          );
        });
        if (homeroomRegularEntriesToday.length > 0) {
          const allRegularInMorning = homeroomRegularEntriesToday.every(
            (e) => !isAfternoonBlock(blocksForCheck, e.blockId, e.day)
          );
          const allowedByMorningAfternoon =
            allowMorningAfternoon && candidateIsAfternoon && allRegularInMorning;
          if (!allowedByMorningAfternoon) {
            const regularSubj = data.subjects.find(
              (s) => s.id === homeroomRegularEntriesToday[0].subjectId
            );
            violations.push({
              code: "HOMEROOM_CONSEJO_CONFLICT",
              severity: "error",
              message: allowMorningAfternoon
                ? `Conflicto de jefatura: ${homeroomTeacher.name} (Prof. Jefe de ${course.name}) imparte ${regularSubj?.name ?? "su asignatura"} este mismo día. Solo se permite si la asignatura regular es en la mañana y ${subject.name} en la tarde.`
                : `Conflicto de jefatura: ${homeroomTeacher.name} (Prof. Jefe de ${course.name}) imparte ${regularSubj?.name ?? "su asignatura"} este mismo día, por lo que no puede tener ${subject.name}.`,
              entryId: candidate.id,
              courseId: candidate.courseId,
              day: candidate.day,
              blockId: candidate.blockId,
              teacherId: homeroomTeacher.id,
            });
          }
        }
      } else if (candidate.teacherId === homeroomTeacher.id) {
        // Homeroom teacher placing their regular subject -> check if Consejo de Curso / Orientación is today
        const jefaturaEntriesToday = courseSameDayEntries.filter((e) => {
          const entrySubj = data.subjects.find((s) => s.id === e.subjectId);
          return isJefaturaSubject(entrySubj);
        });
        if (jefaturaEntriesToday.length > 0) {
          const allJefaturaInAfternoon = jefaturaEntriesToday.every((e) =>
            isAfternoonBlock(blocksForCheck, e.blockId, e.day)
          );
          const allowedByMorningAfternoon =
            allowMorningAfternoon &&
            !candidateIsAfternoon &&
            allJefaturaInAfternoon;
          if (!allowedByMorningAfternoon) {
            const jefSubj = data.subjects.find(
              (s) => s.id === jefaturaEntriesToday[0].subjectId
            );
            violations.push({
              code: "HOMEROOM_CONSEJO_CONFLICT",
              severity: "error",
              message: allowMorningAfternoon
                ? `Conflicto de jefatura: ${course.name} tiene ${jefSubj?.name ?? "Consejo de Curso"} este día; su Profesor Jefe (${homeroomTeacher.name}) solo puede impartir ${subject.name} el mismo día si la asignatura queda en la mañana y ${jefSubj?.name ?? "Consejo/Orientación"} en la tarde.`
                : `Conflicto de jefatura: ${course.name} tiene ${jefSubj?.name ?? "Consejo de Curso"} este día; su Profesor Jefe (${homeroomTeacher.name}) no puede impartir ${subject.name} el mismo día.`,
              entryId: candidate.id,
              courseId: candidate.courseId,
              day: candidate.day,
              blockId: candidate.blockId,
              teacherId: homeroomTeacher.id,
            });
          }
        }
      }
    }
  }

  // Rule 5b: Consejo de curso and Orientación pairing rule (configurable via jefaturaPairMode)
  if (
    rules.jefaturaPairMode !== "flexible" &&
    course &&
    subject &&
    isJefaturaSubject(subject)
  ) {
    const otherJefaturaEntries = otherEntries.filter((e) => {
      if (e.courseId !== course.id || e.subjectId === candidate.subjectId) {
        return false;
      }
      const entrySubj = data.subjects.find((s) => s.id === e.subjectId);
      return isJefaturaSubject(entrySubj);
    });
    const otherJefaturaToday = otherJefaturaEntries.filter(
      (e) => e.day === candidate.day
    );
    const otherJefaturaDiffDay = otherJefaturaEntries.find(
      (e) => e.day !== candidate.day
    );

    if (
      rules.jefaturaPairMode === "adjacent_same_day_only" &&
      (course.grade === 1 || course.grade === 2) &&
      otherJefaturaDiffDay
    ) {
      const otherSubj = data.subjects.find(
        (s) => s.id === otherJefaturaDiffDay.subjectId
      );
      violations.push({
        code: "HOMEROOM_CONSEJO_CONFLICT",
        severity: "error",
        message: `${subject.name} y ${otherSubj?.name ?? "la otra asignatura de jefatura"} están configuradas para ir seguidas el mismo día en ${course.name}.`,
        entryId: candidate.id,
        courseId: candidate.courseId,
        day: candidate.day,
        blockId: candidate.blockId,
        teacherId: candidate.teacherId,
      });
    }

    if (otherJefaturaToday.length > 0) {
      const otherEntry = otherJefaturaToday[0];
      const otherSubj = data.subjects.find(
        (s) => s.id === otherEntry.subjectId
      );
      const allowsAdjacentPair =
        rules.jefaturaPairMode !== "separate_days_only" &&
        (course.grade === 1 || course.grade === 2);
      const isValidAdjacentPair =
        allowsAdjacentPair &&
        otherJefaturaToday.length === 1 &&
        Boolean(
          data.blocks &&
            data.blocks.length > 0 &&
            areBlocksConsecutiveOnDay(
              data.blocks,
              candidate.day,
              [otherEntry.blockId, candidate.blockId],
              { breakOnRecess: true }
            )
        );
      if (!isValidAdjacentPair) {
        violations.push({
          code: "HOMEROOM_CONSEJO_CONFLICT",
          severity: "error",
          message:
            rules.jefaturaPairMode === "adjacent_same_day_only" &&
            (course.grade === 1 || course.grade === 2)
              ? `${subject.name} y ${otherSubj?.name ?? "la otra asignatura de jefatura"} deben quedar seguidas (sin recreo ni almuerzo en medio) el mismo día para ${course.name}.`
              : allowsAdjacentPair
                ? `${subject.name} y ${otherSubj?.name ?? "la otra asignatura de jefatura"} deben quedar seguidas (sin recreo ni almuerzo en medio) o en días separados para ${course.name}.`
                : `${subject.name} y ${otherSubj?.name ?? "la otra asignatura de jefatura"} deben quedar en días separados para ${course.name}.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: candidate.teacherId,
        });
      }
    }
  }

  // Rule 7: Specialty workshop exclusivity (all 4 TP specialties) + Gastronomía same-day separation
  const workshopSpec = getSubjectWorkshopSpecialty(subject, course);
  if (workshopSpec) {
    const workshopLabel = SPECIALTY_WORKSHOP_LABELS[workshopSpec];
    const dayLabel =
      DAYS_OF_WEEK.find((d) => d.id === candidate.day)?.label ?? candidate.day;

    if (rules.enforceWorkshopExclusivity) {
      const workshopClash = otherEntries.find((e) => {
        if (
          e.courseId === candidate.courseId ||
          e.day !== candidate.day ||
          e.blockId !== candidate.blockId
        ) {
          return false;
        }
        const otherCourse = data.courses.find((c) => c.id === e.courseId);
        const otherSubject = data.subjects.find((s) => s.id === e.subjectId);
        return getSubjectWorkshopSpecialty(otherSubject, otherCourse) === workshopSpec;
      });

      if (workshopClash) {
        const otherCourse = data.courses.find(
          (c) => c.id === workshopClash.courseId
        );
        const otherSubject = data.subjects.find(
          (s) => s.id === workshopClash.subjectId
        );
        violations.push({
          code: "WORKSHOP_CLASH",
          severity: "error",
          message: `Conflicto de ${workshopLabel}: ${otherCourse?.name ?? workshopClash.courseId} ya utiliza este taller en el mismo bloque (${otherSubject?.name ?? workshopClash.subjectId}).`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: candidate.teacherId,
        });
      }
    }

    if (
      rules.enforceGastronomiaSameDaySeparation &&
      workshopSpec === "gastronomia_cocina"
    ) {
      const sameDayGastronomia = otherEntries.find((e) => {
        if (e.courseId === candidate.courseId || e.day !== candidate.day) {
          return false;
        }
        const otherCourse = data.courses.find((c) => c.id === e.courseId);
        const otherSubject = data.subjects.find((s) => s.id === e.subjectId);
        return (
          getSubjectWorkshopSpecialty(otherSubject, otherCourse) ===
          "gastronomia_cocina"
        );
      });

      if (sameDayGastronomia) {
        const otherCourse = data.courses.find(
          (c) => c.id === sameDayGastronomia.courseId
        );
        const otherSubject = data.subjects.find(
          (s) => s.id === sameDayGastronomia.subjectId
        );
        violations.push({
          code: "GASTRONOMIA_WORKSHOP_SAME_DAY",
          severity: "error",
          message: `Conflicto diario de ${workshopLabel}: ${otherCourse?.name ?? sameDayGastronomia.courseId} ya tiene taller práctico de cocina el día ${dayLabel} (${otherSubject?.name ?? sameDayGastronomia.subjectId}). Tercero y Cuarto Medio no pueden coincidir el mismo día.`,
          entryId: candidate.id,
          courseId: candidate.courseId,
          day: candidate.day,
          blockId: candidate.blockId,
          teacherId: candidate.teacherId,
        });
      }
    }
  }

  return violations;
}

export function validateFullSchedule(data: SchoolData): RuleViolation[] {
  const allViolations: RuleViolation[] = [];
  const seenKeys = new Set<string>();

  for (const entry of data.entries) {
    const entryViolations = validateAssignment(data, entry);
    for (const v of entryViolations) {
      const dedupeKey = `${v.code}:${v.courseId}:${v.day}:${v.blockId}:${v.teacherId}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        allViolations.push(v);
      }
    }
  }

  // Check afternoon preference warnings for practical workshops and specialty break-split pattern
  const effectiveRules = getEffectiveSchedulingRules(data.schedulingRules);
  const blockHoursMap = new Map(
    data.blocks.map((b) => [b.id, b.pedagogicalHours])
  );
  for (const req of data.requirements) {
    const subject = data.subjects.find((s) => s.id === req.subjectId);
    const matchingEntries = data.entries.filter(
      (e) => e.courseId === req.courseId && e.subjectId === req.subjectId
    );
    if (matchingEntries.length === 0) continue;

    const continuousRule = getSpecialtyContinuousRule(subject, effectiveRules);
    if (
      continuousRule?.variant === "continuous_break_split" &&
      effectiveRules.enforceInnovacionBreakSplitPattern
    ) {
      const beforeHrs = continuousRule.splitBeforeHours ?? 2;
      const afterHrs = continuousRule.splitAfterHours ?? 4;
      const uniqueDays = Array.from(new Set(matchingEntries.map((e) => e.day)));
      const totalAssignedHrs = matchingEntries.reduce(
        (sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 0),
        0
      );
      if (
        uniqueDays.length === 1 &&
        totalAssignedHrs === beforeHrs + afterHrs &&
        areBlocksConsecutiveOnDay(
          data.blocks,
          uniqueDays[0],
          matchingEntries.map((e) => e.blockId),
          { breakOnRecess: false, allowCrossLunch: true }
        ) &&
        !matchesBreakSplitPattern(
          data.blocks,
          uniqueDays[0],
          matchingEntries.map((e) => e.blockId),
          beforeHrs,
          afterHrs
        )
      ) {
        const course = data.courses.find((c) => c.id === req.courseId);
        allViolations.push({
          code: "SPECIALTY_TIME_WINDOW",
          severity: "warning",
          message: `${subject?.name ?? req.subjectId} (${course?.name ?? req.courseId}) se recomienda con ${beforeHrs} hrs antes de un recreo/almuerzo y ${afterHrs} hrs después.`,
          courseId: req.courseId,
          day: uniqueDays[0],
        });
      }
    }

    if (
      continuousRule &&
      (continuousRule.variant === "morning_only" ||
        continuousRule.variant === "monday_morning_only" ||
        continuousRule.variant === "continuous_break_split")
    ) {
      continue;
    }

    if (!subject?.preferAfternoon) continue;

    if (continuousRule) {
      const scheduledDay = matchingEntries[0]?.day;
      const maxAfternoonHrs = scheduledDay
        ? partitionClassBlocksForDay(data.blocks, scheduledDay).afternoon.reduce(
            (sum, blk) => sum + blk.pedagogicalHours,
            0
          )
        : 0;
      if (req.weeklyHours > maxAfternoonHrs) {
        continue;
      }
    }

    const afternoonHours = matchingEntries
      .filter((e) => isAfternoonBlock(data.blocks, e.blockId, e.day))
      .reduce((sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 2), 0);
    const targetAfternoonHours = Math.min(4, req.weeklyHours);
    if (afternoonHours < targetAfternoonHours) {
      const course = data.courses.find((c) => c.id === req.courseId);
      allViolations.push({
        code: "WORKSHOP_AFTERNOON_REQUIRED",
        severity: "warning",
        message: `${subject.name} (${course?.name ?? req.courseId}) requiere jornada de tarde (post-almuerzo), pero solo registra ${afternoonHours} de ${targetAfternoonHours} hrs pedagógicas esperadas en la tarde.`,
        courseId: req.courseId,
      });
    }
  }

  // Check teacher capacity warnings against official MINEDUC table (45 min + PIE + breaks)
  if (getEffectiveSchedulingRules(data.schedulingRules).warnTeacherOverCapacity) {
    for (const teacher of data.teachers) {
      const breakdown = getTeacherMineducHoursBreakdown(
        teacher,
        data.entries,
        data.blocks
      );
      const pieSuffix =
        breakdown.pieHours > 0
          ? ` (${breakdown.lectivasHours} aula + ${breakdown.pieHours} PIE)`
          : "";
      if (breakdown.exceedsMineducMax) {
        allViolations.push({
          code: "TEACHER_OVER_CAPACITY",
          severity: "warning",
          message: `${teacher.name} suma ${breakdown.totalLectivasHours} hrs pedagógicas lectivas${pieSuffix}, superando el máximo oficial MINEDUC de ${breakdown.mineducMaxPedagogicalHours} hrs para un contrato de ${breakdown.chronologicalHours} hrs.`,
          teacherId: teacher.id,
        });
      } else if (breakdown.hasNegativeNonTeaching) {
        allViolations.push({
          code: "TEACHER_OVER_CAPACITY",
          severity: "warning",
          message: `${teacher.name} presenta horas no lectivas negativas (${formatMinutesAsHoursMinutes(breakdown.nonTeachingMinutes)}): sus clases (${formatMinutesAsHoursMinutes(breakdown.lectivasMinutes)}) más recreos (${formatMinutesAsHoursMinutes(breakdown.breakMinutes)}) exceden su contrato de ${breakdown.chronologicalHours}h.`,
          teacherId: teacher.id,
        });
      }
    }
  }

  return allViolations;
}

export interface MissingHourFixAction {
  id: string;
  label: string;
  description: string;
  kind:
    | "place_entry"
    | "relocate_and_place"
    | "swap_and_place"
    | "reorganize_and_place"
    | "grant_availability_and_place"
    | "assign_course_and_place";
  courseId: string;
  subjectId: string;
  nextEntries: ScheduleEntry[];
  teacherAvailabilityUpdates?: Array<{
    teacherId: string;
    day: DayOfWeek;
    blockId: string;
  }>;
  teacherCourseUpdates?: Array<{
    teacherId: string;
    courseId: string;
  }>;
}

export interface MissingScheduleHourDiagnosis {
  courseId: string;
  courseName: string;
  subjectId: string;
  subjectName: string;
  requiredHours: number;
  assignedHours: number;
  missingHours: number;
  teacherId?: string;
  teacherName?: string;
  secondaryTeacherId?: string;
  secondaryTeacherName?: string;
  reasons: string[];
  suggestions: string[];
  recommendedFix?: MissingHourFixAction;
  blockingRuleCounts?: Partial<Record<ViolationCode, number>>;
}

/**
 * Applies a verified `MissingHourFixAction` immutably to a `SchoolData` snapshot.
 * Never mutates bell-schedule blocks or per-day schedules.
 */
export function applyMissingHourFix(
  data: SchoolData,
  action: MissingHourFixAction
): SchoolData {
  let teachers = data.teachers;

  if (
    (action.teacherAvailabilityUpdates &&
      action.teacherAvailabilityUpdates.length > 0) ||
    (action.teacherCourseUpdates && action.teacherCourseUpdates.length > 0)
  ) {
    teachers = data.teachers.map((t) => {
      const availUpdates =
        action.teacherAvailabilityUpdates?.filter((u) => u.teacherId === t.id) ??
        [];
      const courseUpdates =
        action.teacherCourseUpdates?.filter((u) => u.teacherId === t.id) ?? [];
      if (availUpdates.length === 0 && courseUpdates.length === 0) return t;

      let nextAvailability = t.availability;
      if (availUpdates.length > 0) {
        nextAvailability = { ...t.availability };
        for (const u of availUpdates) {
          const existing = nextAvailability[u.day] ?? [];
          if (!existing.includes(u.blockId)) {
            nextAvailability[u.day] = [...existing, u.blockId];
          }
        }
      }

      let nextCourseIds = t.courseIds;
      if (courseUpdates.length > 0) {
        const set = new Set(t.courseIds);
        for (const u of courseUpdates) {
          set.add(u.courseId);
        }
        nextCourseIds = Array.from(set);
      }

      return {
        ...t,
        availability: nextAvailability,
        courseIds: nextCourseIds,
      };
    });
  }

  return {
    ...data,
    teachers,
    entries: action.nextEntries.map((e) => ({ ...e })),
  };
}

/**
 * Inspects all unmet course/subject requirements against the current schedule,
 * tests every empty enabled slot with `validateAssignment`, searches for a
 * verified conflict-free one-click fix (direct placement, single relocation,
 * 2-step swap, or safe teacher course/availability unlock), and guarantees that
 * no recommended fix introduces new schedule conflicts.
 */
export function diagnoseMissingScheduleHours(
  data: SchoolData
): MissingScheduleHourDiagnosis[] {
  const results: MissingScheduleHourDiagnosis[] = [];
  const blockHoursMap = new Map(
    data.blocks.map((b) => [b.id, b.pedagogicalHours])
  );
  const courseMap = new Map(data.courses.map((c) => [c.id, c]));
  const subjectMap = new Map(data.subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(data.teachers.map((t) => [t.id, t]));
  const classBlocks = data.blocks.filter((b) => b.kind === "class");
  const usesOnlyOneHourBlocks =
    classBlocks.some((b) => b.pedagogicalHours === 1) &&
    !classBlocks.some((b) => b.pedagogicalHours >= 2);
  const hasTwoHourBlocks = classBlocks.some((b) => b.pedagogicalHours === 2);

  const dayLabel = (day: DayOfWeek): string =>
    DAYS_OF_WEEK.find((d) => d.id === day)?.label ?? day;

  const formatSlot = (day: DayOfWeek, block: TimeBlock): string => {
    const sched = getBlockScheduleForDay(block, day);
    return `${dayLabel(day)} ${sched.startTime}–${sched.endTime}`;
  };

  const errorSignature = (v: RuleViolation): string =>
    `${v.code}|${v.courseId ?? ""}|${v.teacherId ?? ""}|${v.day ?? ""}|${v.blockId ?? ""}`;

  const baselineErrors = validateFullSchedule(data).filter(
    (v) => v.severity === "error"
  );
  const baselineErrorCount = baselineErrors.length;
  const baselineErrorSigs = new Set(baselineErrors.map(errorSignature));
  const baselineTotalAssigned = data.entries.reduce(
    (sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 2),
    0
  );

  // Lazy single-run cached mini-reorganizer shared across all unmet items
  let cachedReorgEntries: ScheduleEntry[] | null | undefined;
  const getCachedReorgEntries = (): ScheduleEntry[] | null => {
    if (cachedReorgEntries !== undefined) return cachedReorgEntries;
    const attempt = autoGenerateSchedule(data, {
      keepExisting: false,
      timeBudgetMs: 250,
      maxAttempts: 24,
    });
    cachedReorgEntries = attempt.entries;
    return cachedReorgEntries;
  };

  const verifyFix = (
    action: MissingHourFixAction,
    targetCourseId: string,
    targetSubjectId: string,
    currentAssignedHours: number,
    checkTeacherCapacityIds?: string[]
  ): boolean => {
    const nextData = applyMissingHourFix(data, action);
    const nextAssigned = nextData.entries
      .filter(
        (e) => e.courseId === targetCourseId && e.subjectId === targetSubjectId
      )
      .reduce((sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 2), 0);
    if (nextAssigned <= currentAssignedHours) return false;

    const nextTotalAssigned = nextData.entries.reduce(
      (sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 2),
      0
    );
    if (nextTotalAssigned <= baselineTotalAssigned) return false;

    const nextErrors = validateFullSchedule(nextData).filter(
      (v) => v.severity === "error"
    );
    if (nextErrors.length > baselineErrorCount) return false;
    for (const err of nextErrors) {
      if (!baselineErrorSigs.has(errorSignature(err))) return false;
    }

    if (checkTeacherCapacityIds && checkTeacherCapacityIds.length > 0) {
      for (const tid of checkTeacherCapacityIds) {
        const nextTeacher = nextData.teachers.find((t) => t.id === tid);
        if (!nextTeacher) continue;
        const maxHours = getMineducMaxPedagogicalHours(
          typeof nextTeacher.chronologicalHours === "number" &&
            nextTeacher.chronologicalHours > 0
            ? nextTeacher.chronologicalHours
            : deriveChronologicalHoursFromLegacyBlocks(
                nextTeacher.maxWeeklyBlocks
              )
        );
        const pieExtra =
          typeof nextTeacher.piePedagogicalHours === "number" &&
          nextTeacher.piePedagogicalHours > 0
            ? nextTeacher.piePedagogicalHours
            : 0;
        const assigned = getTeacherAssignedPedagogicalHours(
          nextData.entries,
          nextData.blocks,
          tid
        );
        if (assigned + pieExtra > maxHours) return false;
      }
    }

    return true;
  };

  const canAddHoursToTeacher = (teacher: Teacher, addedHours: number): boolean => {
    const maxHours = getMineducMaxPedagogicalHours(
      typeof teacher.chronologicalHours === "number" &&
        teacher.chronologicalHours > 0
        ? teacher.chronologicalHours
        : deriveChronologicalHoursFromLegacyBlocks(teacher.maxWeeklyBlocks)
    );
    const pieExtra =
      typeof teacher.piePedagogicalHours === "number" &&
      teacher.piePedagogicalHours > 0
        ? teacher.piePedagogicalHours
        : 0;
    const assigned = getTeacherAssignedPedagogicalHours(
      data.entries,
      data.blocks,
      teacher.id
    );
    return assigned + pieExtra + addedHours <= maxHours;
  };

  const isProtectedForRelocation = (idx: number): boolean => {
    const entry = data.entries[idx];
    const subj = subjectMap.get(entry.subjectId);
    if (subj?.consecutiveHours) return true;
    if (isStrictSpecialtyContinuousRule(getSpecialtyContinuousRule(subj, data.schedulingRules))) {
      return true;
    }
    if (
      usesOnlyOneHourBlocks &&
      data.entries.some(
        (e, i) =>
          i !== idx &&
          e.courseId === entry.courseId &&
          e.day === entry.day &&
          e.subjectId === entry.subjectId
      )
    ) {
      return true;
    }
    return false;
  };

  // Returns an atomic group of 1 or 2 consecutive same-day/same-subject entries
  // so 2x1h pairs in 1-hour-block schools can be moved or swapped intact.
  const getAtomicGroupIndices = (idx: number): number[] | null => {
    const entry = data.entries[idx];
    const subj = subjectMap.get(entry.subjectId);
    if (subj?.consecutiveHours) return null;
    if (isStrictSpecialtyContinuousRule(getSpecialtyContinuousRule(subj, data.schedulingRules))) {
      return null;
    }
    if (!usesOnlyOneHourBlocks) return [idx];
    const sameDayIndices: number[] = [];
    for (let i = 0; i < data.entries.length; i++) {
      const e = data.entries[i];
      if (
        e.courseId === entry.courseId &&
        e.day === entry.day &&
        e.subjectId === entry.subjectId
      ) {
        sameDayIndices.push(i);
      }
    }
    if (sameDayIndices.length === 1) return sameDayIndices;
    if (sameDayIndices.length === 2) {
      const [i0, i1] = sameDayIndices;
      const e0 = data.entries[i0];
      const e1 = data.entries[i1];
      if (
        e0.teacherId === e1.teacherId &&
        (e0.secondaryTeacherId ?? null) === (e1.secondaryTeacherId ?? null) &&
        areBlocksConsecutiveOnDay(
          data.blocks,
          entry.day,
          [e0.blockId, e1.blockId],
          { breakOnRecess: true }
        )
      ) {
        const b0 = data.blocks.find((b) => b.id === e0.blockId);
        const b1 = data.blocks.find((b) => b.id === e1.blockId);
        const order0 = b0 ? getBlockOrderForDay(b0, entry.day) : 0;
        const order1 = b1 ? getBlockOrderForDay(b1, entry.day) : 0;
        return order0 <= order1 ? [i0, i1] : [i1, i0];
      }
    }
    return null;
  };

  const getConsecutivePairsOnDay = (day: DayOfWeek): Array<[TimeBlock, TimeBlock]> => {
    const sorted = getSortedBlocksForDay(data.blocks, day);
    const pairs: Array<[TimeBlock, TimeBlock]> = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const b0 = sorted[i];
      const b1 = sorted[i + 1];
      if (b0.kind === "class" && b1.kind === "class") {
        pairs.push([b0, b1]);
      }
    }
    return pairs;
  };

  const findEligibleFreeBlocks = (durationHours: number): TimeBlock[] => {
    if (durationHours === 1) {
      const one = classBlocks.filter((b) => b.pedagogicalHours === 1);
      return one.length > 0 ? one : classBlocks;
    }
    if (durationHours === 2) {
      const two = classBlocks.filter((b) => b.pedagogicalHours === 2);
      return two.length > 0 ? two : classBlocks;
    }
    return classBlocks;
  };

  for (const req of data.requirements) {
    const course = courseMap.get(req.courseId);
    const subject = subjectMap.get(req.subjectId);
    if (!course || !subject) continue;

    const assignedHours = data.entries
      .filter((e) => e.courseId === req.courseId && e.subjectId === req.subjectId)
      .reduce((sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 2), 0);

    const missingHours = req.weeklyHours - assignedHours;
    if (missingHours <= 0) continue;

    const isDual = isDualDivisionSubject(subject);
    let teacherId = req.preferredTeacherId;
    if (!teacherId) {
      if (isJefaturaSubject(subject)) {
        teacherId = getHomeroomTeacherForCourse(data.teachers, course.id)?.id;
      } else {
        if (isDual) {
          teacherId =
            data.teachers.find((t) => {
              if (t.role !== "asignatura" || !t.subjectIds.includes(subject.id)) {
                return false;
              }
              const div = getTeacherSubjectDivision(t, subject.id);
              return (
                (div === 0 || div === "both") &&
                isTeacherAssignedToCourse(t, course.id)
              );
            })?.id ??
            data.teachers.find((t) => {
              if (t.role !== "asignatura" || !t.subjectIds.includes(subject.id)) {
                return false;
              }
              const div = getTeacherSubjectDivision(t, subject.id);
              return div === 0 || div === "both";
            })?.id;
        }
        if (!teacherId) {
          teacherId =
            data.teachers.find(
              (t) =>
                t.role === "asignatura" &&
                t.subjectIds.includes(subject.id) &&
                isTeacherAssignedToCourse(t, course.id)
            )?.id ??
            data.teachers.find(
              (t) => t.role === "asignatura" && t.subjectIds.includes(subject.id)
            )?.id;
        }
      }
    }

    const secondaryTeacherId = isDual
      ? req.secondaryTeacherId ??
        data.teachers.find((t) => {
          if (t.role !== "asignatura" || t.id === teacherId) return false;
          if (!t.subjectIds.includes(subject.id)) return false;
          const div = getTeacherSubjectDivision(t, subject.id);
          return (
            (div === 1 || div === "both") &&
            isTeacherAssignedToCourse(t, course.id)
          );
        })?.id ??
        data.teachers.find((t) => {
          if (t.role !== "asignatura" || t.id === teacherId) return false;
          if (!t.subjectIds.includes(subject.id)) return false;
          const div = getTeacherSubjectDivision(t, subject.id);
          return div === 1 || div === "both";
        })?.id
      : undefined;

    const teacher = teacherId ? teacherMap.get(teacherId) : undefined;
    const secondaryTeacher = secondaryTeacherId
      ? teacherMap.get(secondaryTeacherId)
      : undefined;

    const reasons: string[] = [];
    const suggestions: string[] = [];

    if (!teacher) {
      reasons.push(
        isJefaturaSubject(subject)
          ? `El curso ${course.name} no tiene Profesor Jefe asignado.`
          : "No hay ningún docente asignado ni habilitado para esta asignatura."
      );
      suggestions.push(
        isJefaturaSubject(subject)
          ? `Asigna un Profesor Jefe para ${course.name} en la sección Profesores.`
          : "Asigna un docente en la sección Asignaturas o marca esta asignatura en el perfil de un profesor."
      );
      results.push({
        courseId: course.id,
        courseName: course.name,
        subjectId: subject.id,
        subjectName: subject.name,
        requiredHours: req.weeklyHours,
        assignedHours,
        missingHours,
        reasons,
        suggestions,
      });
      continue;
    }

    if (isDual && !secondaryTeacher) {
      reasons.push(
        "Falta el segundo docente requerido para las dos divisiones simultáneas."
      );
      suggestions.push(
        "Asigna el profesor de la segunda división (ej. Artes Visuales y Música) en Asignaturas o en Profesores."
      );
    }

    const occupiedSet = new Set(
      data.entries
        .filter((e) => e.courseId === course.id)
        .map((e) => `${e.day}|${e.blockId}`)
    );

    const emptySlots: Array<{ day: DayOfWeek; block: TimeBlock }> = [];
    for (const d of DAYS_OF_WEEK) {
      const dayBlocks = getSortedBlocksForDay(data.blocks, d.id).filter(
        (b) => b.kind === "class"
      );
      for (const block of dayBlocks) {
        if (!occupiedSet.has(`${d.id}|${block.id}`)) {
          emptySlots.push({ day: d.id, block });
        }
      }
    }

    const totalEmptyHours = emptySlots.reduce(
      (sum, s) => sum + s.block.pedagogicalHours,
      0
    );

    const room = req.room?.trim() || getDefaultRoomForSubject(subject, course);
    const secondaryRoom = isDual
      ? req.secondaryRoom?.trim() ||
        (room.toLowerCase().includes("música") ||
        room.toLowerCase().includes("musica")
          ? "Sala de Artes Visuales"
          : "Sala de Música")
      : undefined;

    const buildEntry = (day: DayOfWeek, blockId: string): ScheduleEntry => ({
      id: `ent-${course.id}-${day}-${blockId}`,
      courseId: course.id,
      day,
      blockId,
      subjectId: subject.id,
      teacherId: teacher.id,
      ...(secondaryTeacher ? { secondaryTeacherId: secondaryTeacher.id } : {}),
      supportTeacherId: null,
      room,
      ...(secondaryRoom ? { secondaryRoom } : {}),
    });

    const codeCounts = new Map<string, number>();
    const codeSamples = new Map<string, string[]>();
    const validEmptySlots: Array<{ day: DayOfWeek; block: TimeBlock }> = [];
    const courseUnlockCandidates: Array<{
      day: DayOfWeek;
      block: TimeBlock;
      updates: Array<{ teacherId: string; courseId: string }>;
    }> = [];
    const availUnlockCandidates: Array<{
      day: DayOfWeek;
      block: TimeBlock;
      updates: Array<{ teacherId: string; day: DayOfWeek; blockId: string }>;
    }> = [];
    let recessSplitSample: string | null = null;
    let homeroomSample: string | null = null;
    let clashDetailSample: string | null = null;
    let mismatchedDurationCount = 0;

    for (const slot of emptySlots) {
      if (
        missingHours === 1 &&
        !usesOnlyOneHourBlocks &&
        slot.block.pedagogicalHours >= 2 &&
        hasTwoHourBlocks
      ) {
        mismatchedDurationCount++;
        continue;
      }
      const candidate = buildEntry(slot.day, slot.block.id);
      const errors = validateAssignment(data, candidate).filter(
        (v) => v.severity === "error"
      );
      const slotText = formatSlot(slot.day, slot.block);
      if (errors.length === 0) {
        validEmptySlots.push(slot);
        continue;
      }

      // Track slots blocked SOLELY by teacher course assignment or availability
      const onlyCourseAssignmentErrors = errors.every(
        (e) =>
          e.code === "TEACHER_NOT_ASSIGNED_TO_COURSE" ||
          e.code === "SECONDARY_TEACHER_NOT_ASSIGNED_TO_COURSE"
      );
      if (onlyCourseAssignmentErrors) {
        const updates: Array<{ teacherId: string; courseId: string }> = [];
        for (const err of errors) {
          if (err.code === "TEACHER_NOT_ASSIGNED_TO_COURSE") {
            updates.push({ teacherId: teacher.id, courseId: course.id });
          } else if (
            err.code === "SECONDARY_TEACHER_NOT_ASSIGNED_TO_COURSE" &&
            secondaryTeacher
          ) {
            updates.push({
              teacherId: secondaryTeacher.id,
              courseId: course.id,
            });
          }
        }
        if (updates.length > 0) {
          courseUnlockCandidates.push({
            day: slot.day,
            block: slot.block,
            updates,
          });
        }
      }

      const onlyAvailabilityErrors = errors.every(
        (e) =>
          e.code === "TEACHER_UNAVAILABLE" ||
          e.code === "SECONDARY_TEACHER_UNAVAILABLE"
      );
      if (onlyAvailabilityErrors) {
        const updates: Array<{
          teacherId: string;
          day: DayOfWeek;
          blockId: string;
        }> = [];
        for (const err of errors) {
          if (err.code === "TEACHER_UNAVAILABLE") {
            updates.push({
              teacherId: teacher.id,
              day: slot.day,
              blockId: slot.block.id,
            });
          } else if (
            err.code === "SECONDARY_TEACHER_UNAVAILABLE" &&
            secondaryTeacher
          ) {
            updates.push({
              teacherId: secondaryTeacher.id,
              day: slot.day,
              blockId: slot.block.id,
            });
          }
        }
        if (updates.length > 0) {
          availUnlockCandidates.push({
            day: slot.day,
            block: slot.block,
            updates,
          });
        }
      }

      for (const err of errors) {
        codeCounts.set(err.code, (codeCounts.get(err.code) ?? 0) + 1);
        const list = codeSamples.get(err.code) ?? [];
        if (list.length < 2 && !list.includes(slotText)) {
          list.push(slotText);
          codeSamples.set(err.code, list);
        }
        if (
          (err.code === "SAME_SUBJECT_SAME_DAY" ||
            err.code === "CONSECUTIVE_HOURS_SPLIT") &&
          /recreo/i.test(err.message) &&
          !recessSplitSample
        ) {
          recessSplitSample = slotText;
        }
        if (err.code === "HOMEROOM_CONSEJO_CONFLICT" && !homeroomSample) {
          homeroomSample = `${slotText}: ${err.message}`;
        }
        if (
          (err.code === "TEACHER_CLASH" ||
            err.code === "SECONDARY_TEACHER_CLASH") &&
          !clashDetailSample
        ) {
          clashDetailSample = `${slotText}`;
        }
      }
    }

    // --- Search for a VERIFIED conflict-free one-click fix ---
    let recommendedFix: MissingHourFixAction | undefined;
    const isMissingOnlyOneHour =
      missingHours === 1 || (usesOnlyOneHourBlocks && missingHours > 0);
    const desiredBlockDuration = isMissingOnlyOneHour
      ? 1
      : hasTwoHourBlocks
        ? 2
        : 1;
    const desiredBlocks = findEligibleFreeBlocks(desiredBlockDuration);
    const isSlotCompatible = (block: TimeBlock) =>
      !(
        missingHours === 1 &&
        !usesOnlyOneHourBlocks &&
        block.pedagogicalHours >= 2 &&
        hasTwoHourBlocks
      );

    // 1. Direct empty slot placement
    for (const slot of validEmptySlots) {
      const candidate = buildEntry(slot.day, slot.block.id);
      const fix: MissingHourFixAction = {
        id: `fix-place-${course.id}-${subject.id}-${slot.day}-${slot.block.id}`,
        label: `Ubicar en ${formatSlot(slot.day, slot.block)}`,
        description: `Ubica ${subject.name} en ${formatSlot(slot.day, slot.block)} sin generar conflictos.`,
        kind: "place_entry",
        courseId: course.id,
        subjectId: subject.id,
        nextEntries: [...data.entries, candidate],
      };
      if (verifyFix(fix, course.id, subject.id, assignedHours)) {
        recommendedFix = fix;
        break;
      }
    }

    // 2. Relocate a single blocking entry (course blocker or teacher/secondaryTeacher clash)
    if (!recommendedFix && emptySlots.length > 0 && (!isDual || secondaryTeacher)) {
      const searchDeadline = Date.now() + 35;

      // 2a. Teacher / secondary teacher blocker sitting on an empty slot of this course
      // (supports moving either a single entry OR an intact 2x1h pair to free slots)
      outerTeacherFix: for (const slot of emptySlots) {
        if (Date.now() >= searchDeadline) break;
        if (!isSlotCompatible(slot.block)) continue;
        const blockerIdx = data.entries.findIndex(
          (e) =>
            e.day === slot.day &&
            e.blockId === slot.block.id &&
            (e.teacherId === teacher.id ||
              e.secondaryTeacherId === teacher.id ||
              (secondaryTeacher &&
                (e.teacherId === secondaryTeacher.id ||
                  e.secondaryTeacherId === secondaryTeacher.id)))
        );
        if (blockerIdx === -1) continue;
        const groupIndices = getAtomicGroupIndices(blockerIdx);
        if (!groupIndices) continue;
        const groupSet = new Set(groupIndices);
        const blocker = data.entries[blockerIdx];
        const blockerSubj = subjectMap.get(blocker.subjectId);
        const blockerCourse = courseMap.get(blocker.courseId);
        const withoutBlocker = data.entries.filter((_, i) => !groupSet.has(i));
        const candidate = buildEntry(slot.day, slot.block.id);
        if (
          validateAssignment({ ...data, entries: withoutBlocker }, candidate).some(
            (v) => v.severity === "error"
          )
        ) {
          continue;
        }
        const withCand = [...withoutBlocker, candidate];

        if (groupIndices.length === 1) {
          const blockerDur = blockHoursMap.get(blocker.blockId) ?? 2;
          const blockerEligible = findEligibleFreeBlocks(blockerDur);
          for (const d of DAYS_OF_WEEK) {
            for (const altBlock of blockerEligible) {
              if (!isBlockEnabledOnDay(altBlock, d.id)) continue;
              if (
                withCand.some(
                  (e) =>
                    e.courseId === blocker.courseId &&
                    e.day === d.id &&
                    e.blockId === altBlock.id
                )
              ) {
                continue;
              }
              const moved: ScheduleEntry = {
                ...blocker,
                id: `ent-${blocker.courseId}-${d.id}-${altBlock.id}`,
                day: d.id,
                blockId: altBlock.id,
              };
              if (
                validateAssignment({ ...data, entries: withCand }, moved).some(
                  (v) => v.severity === "error"
                )
              ) {
                continue;
              }
              const fix: MissingHourFixAction = {
                id: `fix-treloc-${course.id}-${subject.id}-${blocker.id}-${d.id}-${altBlock.id}`,
                label: `Mover ${blockerSubj?.name ?? "clase"} (${blockerCourse?.name ?? blocker.courseId}) y ubicar`,
                description: `Mueve ${blockerSubj?.name ?? "la clase"} de ${blockerCourse?.name ?? blocker.courseId} a ${formatSlot(d.id, altBlock)} y ubica ${subject.name} en ${formatSlot(slot.day, slot.block)} sin conflictos.`,
                kind: "relocate_and_place",
                courseId: course.id,
                subjectId: subject.id,
                nextEntries: [...withCand, moved],
              };
              if (verifyFix(fix, course.id, subject.id, assignedHours)) {
                recommendedFix = fix;
                break outerTeacherFix;
              }
            }
          }
        } else if (groupIndices.length === 2) {
          const [g0, g1] = groupIndices;
          const e0 = data.entries[g0];
          const e1 = data.entries[g1];
          for (const d of DAYS_OF_WEEK) {
            for (const [b0, b1] of getConsecutivePairsOnDay(d.id)) {
              if (
                withCand.some(
                  (e) =>
                    e.courseId === blocker.courseId &&
                    e.day === d.id &&
                    (e.blockId === b0.id || e.blockId === b1.id)
                )
              ) {
                continue;
              }
              const m0: ScheduleEntry = {
                ...e0,
                id: `ent-${e0.courseId}-${d.id}-${b0.id}`,
                day: d.id,
                blockId: b0.id,
              };
              const m1: ScheduleEntry = {
                ...e1,
                id: `ent-${e1.courseId}-${d.id}-${b1.id}`,
                day: d.id,
                blockId: b1.id,
              };
              if (
                validateAssignment({ ...data, entries: withCand }, m0).some(
                  (v) => v.severity === "error"
                )
              ) {
                continue;
              }
              const withM0 = [...withCand, m0];
              if (
                validateAssignment({ ...data, entries: withM0 }, m1).some(
                  (v) => v.severity === "error"
                )
              ) {
                continue;
              }
              const fix: MissingHourFixAction = {
                id: `fix-tpair-${course.id}-${subject.id}-${e0.id}-${d.id}-${b0.id}`,
                label: `Mover bloque de ${blockerSubj?.name ?? "clase"} (${blockerCourse?.name ?? blocker.courseId}) y ubicar`,
                description: `Mueve el bloque doble de ${blockerSubj?.name ?? "la clase"} de ${blockerCourse?.name ?? blocker.courseId} a ${formatSlot(d.id, b0)} y ubica ${subject.name} en ${formatSlot(slot.day, slot.block)} sin conflictos.`,
                kind: "relocate_and_place",
                courseId: course.id,
                subjectId: subject.id,
                nextEntries: [...withM0, m1],
              };
              if (verifyFix(fix, course.id, subject.id, assignedHours)) {
                recommendedFix = fix;
                break outerTeacherFix;
              }
            }
          }
        }
      }

      // 2b. Course blocker occupying a slot in this course
      if (!recommendedFix) {
        outerCourseFix: for (const d of DAYS_OF_WEEK) {
          if (Date.now() >= searchDeadline) break;
          for (const block of desiredBlocks) {
            if (!isBlockEnabledOnDay(block, d.id)) continue;
            const blockerIdx = data.entries.findIndex(
              (e) =>
                e.courseId === course.id &&
                e.day === d.id &&
                e.blockId === block.id
            );
            if (blockerIdx === -1 || isProtectedForRelocation(blockerIdx)) {
              continue;
            }
            const blocker = data.entries[blockerIdx];
            const blockerSubj = subjectMap.get(blocker.subjectId);
            const withoutBlocker = data.entries.filter(
              (_, i) => i !== blockerIdx
            );
            const candidate = buildEntry(d.id, block.id);
            if (
              validateAssignment(
                { ...data, entries: withoutBlocker },
                candidate
              ).some((v) => v.severity === "error")
            ) {
              continue;
            }
            const withCand = [...withoutBlocker, candidate];
            const blockerDur = blockHoursMap.get(blocker.blockId) ?? 2;
            const blockerEligible = findEligibleFreeBlocks(blockerDur);

            for (const altSlot of emptySlots) {
              if (!blockerEligible.some((b) => b.id === altSlot.block.id)) {
                continue;
              }
              const moved: ScheduleEntry = {
                ...blocker,
                id: `ent-${blocker.courseId}-${altSlot.day}-${altSlot.block.id}`,
                day: altSlot.day,
                blockId: altSlot.block.id,
              };
              if (
                validateAssignment({ ...data, entries: withCand }, moved).some(
                  (v) => v.severity === "error"
                )
              ) {
                continue;
              }
              const fix: MissingHourFixAction = {
                id: `fix-creloc-${course.id}-${subject.id}-${blocker.id}-${altSlot.day}-${altSlot.block.id}`,
                label: `Mover ${blockerSubj?.name ?? "clase"} y ubicar en ${formatSlot(d.id, block)}`,
                description: `Mueve ${blockerSubj?.name ?? "la clase"} a ${formatSlot(altSlot.day, altSlot.block)} y ubica ${subject.name} en ${formatSlot(d.id, block)} sin conflictos.`,
                kind: "relocate_and_place",
                courseId: course.id,
                subjectId: subject.id,
                nextEntries: [...withCand, moved],
              };
              if (verifyFix(fix, course.id, subject.id, assignedHours)) {
                recommendedFix = fix;
                break outerCourseFix;
              }
            }
          }
        }
      }

      // 2c. Teacher-blocker SWAP inside the other course (works even when the other course is 100% full!)
      if (!recommendedFix) {
        const tSwapDeadline = Date.now() + 60;
        outerTeacherSwap: for (const slot of emptySlots) {
          if (Date.now() >= tSwapDeadline) break;
          if (!isSlotCompatible(slot.block)) continue;
          const blockerIdx = data.entries.findIndex(
            (e) =>
              e.day === slot.day &&
              e.blockId === slot.block.id &&
              (e.teacherId === teacher.id ||
                e.secondaryTeacherId === teacher.id ||
                (secondaryTeacher &&
                  (e.teacherId === secondaryTeacher.id ||
                    e.secondaryTeacherId === secondaryTeacher.id)))
          );
          if (blockerIdx === -1) continue;
          const bGroup = getAtomicGroupIndices(blockerIdx);
          if (!bGroup) continue;
          const bSet = new Set(bGroup);
          const blocker = data.entries[blockerIdx];
          const blockerCourse = courseMap.get(blocker.courseId);
          const blockerSubj = subjectMap.get(blocker.subjectId);
          const seenOtherKeys = new Set<string>();

          for (let oIdx = 0; oIdx < data.entries.length; oIdx++) {
            if (Date.now() >= tSwapDeadline) break outerTeacherSwap;
            if (bSet.has(oIdx)) continue;
            const other = data.entries[oIdx];
            if (other.courseId !== blocker.courseId) continue;
            const oGroup = getAtomicGroupIndices(oIdx);
            if (!oGroup || oGroup.length !== bGroup.length) continue;
            const groupKey = oGroup.join(",");
            if (seenOtherKeys.has(groupKey)) continue;
            seenOtherKeys.add(groupKey);
            if (oGroup.some((idx) => bSet.has(idx))) continue;

            // Check matching block durations
            const dursMatch = bGroup.every(
              (bi, k) =>
                (blockHoursMap.get(data.entries[bi].blockId) ?? 2) ===
                (blockHoursMap.get(data.entries[oGroup[k]].blockId) ?? 2)
            );
            if (!dursMatch) continue;

            const removedSet = new Set([...bGroup, ...oGroup]);
            const base = data.entries.filter((_, i) => !removedSet.has(i));
            const candidate = buildEntry(slot.day, slot.block.id);
            if (
              validateAssignment({ ...data, entries: base }, candidate).some(
                (v) => v.severity === "error"
              )
            ) {
              continue;
            }
            let working = [...base, candidate];
            let validSwap = true;

            for (let k = 0; k < bGroup.length; k++) {
              const origB = data.entries[bGroup[k]];
              const targetO = data.entries[oGroup[k]];
              const movedB: ScheduleEntry = {
                ...origB,
                id: `ent-${origB.courseId}-${targetO.day}-${targetO.blockId}`,
                day: targetO.day,
                blockId: targetO.blockId,
              };
              if (
                validateAssignment({ ...data, entries: working }, movedB).some(
                  (v) => v.severity === "error"
                )
              ) {
                validSwap = false;
                break;
              }
              working = [...working, movedB];
            }
            if (!validSwap) continue;

            for (let k = 0; k < oGroup.length; k++) {
              const origO = data.entries[oGroup[k]];
              const targetB = data.entries[bGroup[k]];
              const movedO: ScheduleEntry = {
                ...origO,
                id: `ent-${origO.courseId}-${targetB.day}-${targetB.blockId}`,
                day: targetB.day,
                blockId: targetB.blockId,
              };
              if (
                validateAssignment({ ...data, entries: working }, movedO).some(
                  (v) => v.severity === "error"
                )
              ) {
                validSwap = false;
                break;
              }
              working = [...working, movedO];
            }
            if (!validSwap) continue;

            const otherSubj = subjectMap.get(other.subjectId);
            const otherBlock = data.blocks.find((b) => b.id === other.blockId);
            const otherSlotLabel = otherBlock
              ? formatSlot(other.day, otherBlock)
              : `${dayLabel(other.day)}`;
            const fix: MissingHourFixAction = {
              id: `fix-tswap-${course.id}-${subject.id}-${blocker.id}-${other.id}`,
              label: `Intercambiar en ${blockerCourse?.name ?? blocker.courseId} y ubicar`,
              description: `En ${blockerCourse?.name ?? blocker.courseId}, intercambia ${blockerSubj?.name ?? "la clase"} con ${otherSubj?.name ?? "otra clase"} (${otherSlotLabel}) y ubica ${subject.name} en ${formatSlot(slot.day, slot.block)} sin conflictos.`,
              kind: "swap_and_place",
              courseId: course.id,
              subjectId: subject.id,
              nextEntries: working,
            };
            if (verifyFix(fix, course.id, subject.id, assignedHours)) {
              recommendedFix = fix;
              break outerTeacherSwap;
            }
          }
        }
      }

      // 3. Two-step swap (b1 -> b2's slot, b2 -> free slot, missing -> b1's slot)
      if (!recommendedFix) {
        const swapDeadline = Date.now() + 50;
        outerSwapFix: for (const d of DAYS_OF_WEEK) {
          if (Date.now() >= swapDeadline) break;
          for (const block of desiredBlocks) {
            if (!isBlockEnabledOnDay(block, d.id)) continue;
            const b1Idx = data.entries.findIndex(
              (e) =>
                e.courseId === course.id &&
                e.day === d.id &&
                e.blockId === block.id
            );
            if (b1Idx === -1 || isProtectedForRelocation(b1Idx)) continue;
            const b1 = data.entries[b1Idx];
            const b1Dur = blockHoursMap.get(b1.blockId) ?? 2;
            const withoutB1 = data.entries.filter((_, i) => i !== b1Idx);
            const candidate = buildEntry(d.id, block.id);
            if (
              validateAssignment(
                { ...data, entries: withoutB1 },
                candidate
              ).some((v) => v.severity === "error")
            ) {
              continue;
            }
            const withCand = [...withoutB1, candidate];

            for (let b2OrigIdx = 0; b2OrigIdx < data.entries.length; b2OrigIdx++) {
              if (Date.now() >= swapDeadline) break outerSwapFix;
              if (b2OrigIdx === b1Idx || isProtectedForRelocation(b2OrigIdx)) {
                continue;
              }
              const b2 = data.entries[b2OrigIdx];
              const b2Dur = blockHoursMap.get(b2.blockId) ?? 2;
              if (b2Dur !== b1Dur) continue;
              const b2InCandIdx = withCand.findIndex((e) => e.id === b2.id);
              if (b2InCandIdx === -1) continue;
              const withoutB2 = withCand.filter((_, i) => i !== b2InCandIdx);
              if (
                withoutB2.some(
                  (e) =>
                    e.courseId === b1.courseId &&
                    e.day === b2.day &&
                    e.blockId === b2.blockId
                )
              ) {
                continue;
              }
              const movedB1: ScheduleEntry = {
                ...b1,
                id: `ent-${b1.courseId}-${b2.day}-${b2.blockId}`,
                day: b2.day,
                blockId: b2.blockId,
              };
              if (
                validateAssignment(
                  { ...data, entries: withoutB2 },
                  movedB1
                ).some((v) => v.severity === "error")
              ) {
                continue;
              }
              const withMovedB1 = [...withoutB2, movedB1];
              const b2Eligible = findEligibleFreeBlocks(b2Dur);

              for (const freeDay of DAYS_OF_WEEK) {
                for (const freeBlock of b2Eligible) {
                  if (!isBlockEnabledOnDay(freeBlock, freeDay.id)) continue;
                  if (
                    withMovedB1.some(
                      (e) =>
                        e.courseId === b2.courseId &&
                        e.day === freeDay.id &&
                        e.blockId === freeBlock.id
                    )
                  ) {
                    continue;
                  }
                  const movedB2: ScheduleEntry = {
                    ...b2,
                    id: `ent-${b2.courseId}-${freeDay.id}-${freeBlock.id}`,
                    day: freeDay.id,
                    blockId: freeBlock.id,
                  };
                  if (
                    validateAssignment(
                      { ...data, entries: withMovedB1 },
                      movedB2
                    ).some((v) => v.severity === "error")
                  ) {
                    continue;
                  }
                  const b1Subj = subjectMap.get(b1.subjectId);
                  const b2Subj = subjectMap.get(b2.subjectId);
                  const fix: MissingHourFixAction = {
                    id: `fix-swap-${course.id}-${subject.id}-${b1.id}-${b2.id}`,
                    label: `Reubicar ${b1Subj?.name ?? "clase"} / ${b2Subj?.name ?? "clase"} y ubicar`,
                    description: `Intercambia ${b1Subj?.name ?? "una clase"} y ${b2Subj?.name ?? "otra clase"} (llevándola a ${formatSlot(freeDay.id, freeBlock)}) para ubicar ${subject.name} en ${formatSlot(d.id, block)} sin conflictos.`,
                    kind: "swap_and_place",
                    courseId: course.id,
                    subjectId: subject.id,
                    nextEntries: [...withMovedB1, movedB2],
                  };
                  if (verifyFix(fix, course.id, subject.id, assignedHours)) {
                    recommendedFix = fix;
                    break outerSwapFix;
                  }
                }
              }
            }
          }
        }
      }
    }

    // 4. Safe course assignment unlock (ONLY if no other conflict & within MINEDUC max hours)
    if (!recommendedFix && courseUnlockCandidates.length > 0) {
      for (const cand of courseUnlockCandidates) {
        const capIds = cand.updates.map((u) => u.teacherId);
        const fix: MissingHourFixAction = {
          id: `fix-course-${course.id}-${subject.id}-${cand.day}-${cand.block.id}`,
          label: `Habilitar en ${course.name} y ubicar (${formatSlot(cand.day, cand.block)})`,
          description: `Habilita al docente en ${course.name} y ubica ${subject.name} en ${formatSlot(cand.day, cand.block)} sin conflictos.`,
          kind: "assign_course_and_place",
          courseId: course.id,
          subjectId: subject.id,
          nextEntries: [...data.entries, buildEntry(cand.day, cand.block.id)],
          teacherCourseUpdates: cand.updates,
        };
        if (verifyFix(fix, course.id, subject.id, assignedHours, capIds)) {
          recommendedFix = fix;
          break;
        }
      }
    }

    // 5. Safe availability unlock (ONLY if no other conflict & within MINEDUC max hours)
    if (!recommendedFix && availUnlockCandidates.length > 0) {
      for (const cand of availUnlockCandidates) {
        const capIds = cand.updates.map((u) => u.teacherId);
        const fix: MissingHourFixAction = {
          id: `fix-avail-${course.id}-${subject.id}-${cand.day}-${cand.block.id}`,
          label: `Habilitar disponibilidad y ubicar (${formatSlot(cand.day, cand.block)})`,
          description: `Habilita ${formatSlot(cand.day, cand.block)} en la disponibilidad docente y ubica ${subject.name} allí sin conflictos.`,
          kind: "grant_availability_and_place",
          courseId: course.id,
          subjectId: subject.id,
          nextEntries: [...data.entries, buildEntry(cand.day, cand.block.id)],
          teacherAvailabilityUpdates: cand.updates,
        };
        if (verifyFix(fix, course.id, subject.id, assignedHours, capIds)) {
          recommendedFix = fix;
          break;
        }
      }
    }

    // 6. Cached targeted reorganization fallback (ONLY if strictly more hours & zero new conflicts)
    if (!recommendedFix && emptySlots.length > 0 && (!isDual || secondaryTeacher)) {
      const reorgEntries = getCachedReorgEntries();
      if (reorgEntries) {
        const fix: MissingHourFixAction = {
          id: `fix-reorg-${course.id}-${subject.id}`,
          label: "Reorganizar automáticamente sin conflictos",
          description: `Reorganiza el horario para ubicar ${subject.name} en ${course.name} sin perder horas en otros cursos ni generar conflictos.`,
          kind: "reorganize_and_place",
          courseId: course.id,
          subjectId: subject.id,
          nextEntries: reorgEntries,
        };
        if (verifyFix(fix, course.id, subject.id, assignedHours)) {
          recommendedFix = fix;
        }
      }
    }

    if (emptySlots.length === 0) {
      reasons.push(
        `${course.name} ya no tiene bloques vacíos disponibles en su jornada semanal.`
      );
      suggestions.push(
        `Revisa las horas exigidas del curso o habilita más bloques en Jornada Escolar para completar las ${missingHours}h faltantes.`
      );
    } else if (missingHours > totalEmptyHours) {
      reasons.push(
        `Faltan ${missingHours}h, pero el curso solo tiene ${totalEmptyHours}h libres en toda la semana.`
      );
      suggestions.push(
        "Ajusta la carga horaria semanal o habilita bloques adicionales en Jornada Escolar."
      );
    }

    if (
      missingHours === 1 &&
      validEmptySlots.length === 0 &&
      mismatchedDurationCount > 0 &&
      mismatchedDurationCount === emptySlots.length
    ) {
      reasons.push(
        `Solo quedan bloques de 2 horas vacíos (${emptySlots
          .slice(0, 2)
          .map((s) => formatSlot(s.day, s.block))
          .join(", ")}) y falta 1 hora suelta.`
      );
      if (!recommendedFix) {
        suggestions.push(
          "Intercambia una clase de 1 hora o habilita un bloque de 1 hora en Jornada Escolar para completar este saldo impar."
        );
      }
    }

    const teacherCanTakeMore = canAddHoursToTeacher(
      teacher,
      Math.min(missingHours, desiredBlockDuration)
    );
    const secondaryCanTakeMore = secondaryTeacher
      ? canAddHoursToTeacher(
          secondaryTeacher,
          Math.min(missingHours, desiredBlockDuration)
        )
      : true;

    const sortedCodes = [...codeCounts.entries()].sort((a, b) => b[1] - a[1]);
    for (const [code, count] of sortedCodes.slice(0, 4)) {
      const sampleText = (codeSamples.get(code) ?? []).join(", ");
      const slotHint = sampleText ? ` (ej. ${sampleText})` : "";

      switch (code) {
        case "TEACHER_UNAVAILABLE":
          reasons.push(
            `${teacher.name} no tiene disponibilidad en ${count} bloque(s) libre(s)${slotHint}.`
          );
          if (!recommendedFix) {
            if (!teacherCanTakeMore) {
              suggestions.push(
                `${teacher.name} ya está en su tope de horas lectivas MINEDUC; asigna otro docente con holgura horaria.`
              );
            } else if (availUnlockCandidates.some((c) => c.updates.some((u) => u.teacherId === teacher.id))) {
              suggestions.push(
                `Amplía la disponibilidad de ${teacher.name} en Profesores solo en bloques libres de otras reglas.`
              );
            } else {
              suggestions.push(
                `La disponibilidad de ${teacher.name} coincide con otras restricciones; asigna un reemplazo o usa Reorganizar.`
              );
            }
          }
          break;
        case "SECONDARY_TEACHER_UNAVAILABLE":
          reasons.push(
            `${secondaryTeacher?.name ?? "El segundo docente"} no tiene disponibilidad en ${count} bloque(s) libre(s)${slotHint}.`
          );
          if (!recommendedFix) {
            if (!secondaryCanTakeMore) {
              suggestions.push(
                `${secondaryTeacher?.name ?? "El segundo docente"} ya está en su tope de horas lectivas; elige otro docente para la segunda división.`
              );
            } else if (
              secondaryTeacher &&
              availUnlockCandidates.some((c) =>
                c.updates.some((u) => u.teacherId === secondaryTeacher.id)
              )
            ) {
              suggestions.push(
                `Amplía la disponibilidad de ${secondaryTeacher.name} en Profesores en bloques sin otros conflictos.`
              );
            }
          }
          break;
        case "TEACHER_CLASH":
          reasons.push(
            `${teacher.name} ya tiene clases en otro curso en ${count} bloque(s) libre(s)${clashDetailSample ? ` (ej. ${clashDetailSample})` : ""}.`
          );
          if (!recommendedFix) {
            suggestions.push(
              `Asigna otro profesor con disponibilidad o usa Reorganizar para liberar una hora de ${teacher.name} sin crear choques.`
            );
          }
          break;
        case "SECONDARY_TEACHER_CLASH":
          reasons.push(
            `${secondaryTeacher?.name ?? "El segundo docente"} choca con otro curso en ${count} bloque(s) libre(s)${slotHint}.`
          );
          if (!recommendedFix) {
            suggestions.push(
              `Asigna otro docente para la segunda división o usa Reorganizar para evitar choques de ${secondaryTeacher?.name ?? "ese docente"}.`
            );
          }
          break;
        case "TEACHER_NOT_ASSIGNED_TO_COURSE":
          reasons.push(
            `${teacher.name} no está habilitado para dictar clases en ${course.name}.`
          );
          if (!recommendedFix && teacherCanTakeMore) {
            suggestions.push(
              `Agrega ${course.name} a los cursos asignados de ${teacher.name} en Profesores.`
            );
          }
          break;
        case "SECONDARY_TEACHER_NOT_ASSIGNED_TO_COURSE":
          reasons.push(
            `${secondaryTeacher?.name ?? "El segundo docente"} no está habilitado para ${course.name}.`
          );
          if (!recommendedFix && secondaryCanTakeMore) {
            suggestions.push(
              `Agrega ${course.name} a los cursos asignados de ${secondaryTeacher?.name ?? "ese docente"} en Profesores.`
            );
          }
          break;
        case "HOMEROOM_CONSEJO_CONFLICT":
          reasons.push(
            homeroomSample
              ? `Regla de jefatura en ${homeroomSample}`
              : `Regla de jefatura: coincide con Consejo de curso, Orientación o la asignatura del Profesor Jefe en ${count} bloque(s)${slotHint}.`
          );
          if (!recommendedFix) {
            suggestions.push(
              getEffectiveSchedulingRules(data.schedulingRules)
                .allowHomeroomMorningRegularAfternoonJefatura
                ? "Usa Reorganizar para separar en días distintos o dejar la asignatura del Profesor Jefe en la mañana y Consejo de curso/Orientación en la tarde."
                : "Usa Reorganizar para dejar Consejo de curso y Orientación seguidas (sin recreo ni almuerzo en medio) o en días separados de las clases regulares del Profesor Jefe."
            );
          }
          break;
        case "SAME_SUBJECT_SAME_DAY":
          reasons.push(
            recessSplitSample
              ? `No se pudo agrupar sin dividirla por un recreo en ${recessSplitSample}.`
              : `En los bloques libres ya hay clases de ${subject.name} ese día o se supera el máximo de 2 horas seguidas${slotHint}.`
          );
          if (!recommendedFix) {
            suggestions.push(
              recessSplitSample
                ? "Usa Reorganizar para liberar 2 bloques seguidos antes o después del recreo sin generar conflictos."
                : "Usa Reorganizar para distribuir esta asignatura en días distintos sin generar conflictos."
            );
          }
          break;
        case "CONSECUTIVE_HOURS_SPLIT":
          reasons.push(
            `Requiere todas sus horas continuas en un mismo día sin cortes${slotHint}.`
          );
          if (!recommendedFix) {
            suggestions.push(
              "Usa Reorganizar para liberar una secuencia de bloques contiguos que cumpla la regla de horas continuas de esta especialidad."
            );
          }
          break;
        case "SPECIALTY_TIME_WINDOW":
          reasons.push(
            `Tiene restricción especial de jornada/día para esta especialidad en ${count} bloque(s)${slotHint}.`
          );
          if (!recommendedFix) {
            suggestions.push(
              "Reorganiza para liberar la franja requerida (ej. mañana o lunes en la mañana) sin choques docentes ni de taller."
            );
          }
          break;
        case "WORKSHOP_CLASH":
        case "GASTRONOMIA_WORKSHOP_SAME_DAY":
          reasons.push(
            `Choque en el taller de especialidad con otro curso en ${count} bloque(s)${slotHint}.`
          );
          if (!recommendedFix) {
            suggestions.push(
              "Usa Reorganizar para mover el taller práctico del otro curso a un día/bloque libre."
            );
          }
          break;
        case "DUAL_DIVISION_SAME_TEACHER":
        case "DUAL_DIVISION_SAME_ROOM":
          reasons.push(
            "Las dos divisiones simultáneas requieren profesores y salas diferentes."
          );
          suggestions.push(
            "Asigna dos docentes distintos y dos salas diferentes en la sección Asignaturas."
          );
          break;
        case "WRONG_JEFATURA_GRADE":
          reasons.push(
            `${subject.name} no corresponde al nivel de ${course.name}.`
          );
          suggestions.push(
            "Quita este requisito de un curso de 3º/4º Medio (Orientación aplica solo a 1º y 2º Medio)."
          );
          break;
        default:
          reasons.push(`Bloqueo por regla (${code}) en ${count} bloque(s)${slotHint}.`);
          break;
      }
    }

    if (recommendedFix) {
      if (recommendedFix.kind === "place_entry") {
        reasons.unshift(
          `Hay ${validEmptySlots.length} bloque(s) libre(s) válido(s) ahora mismo (ej. ${validEmptySlots
            .slice(0, 2)
            .map((s) => formatSlot(s.day, s.block))
            .join(", ")}).`
        );
      }
      suggestions.unshift(recommendedFix.description);
    } else if (reasons.length === 0) {
      reasons.push(
        "No se encontró un bloque disponible que cumpla todas las reglas simultáneamente."
      );
      suggestions.push(
        "Usa Reorganizar o revisa la disponibilidad docente para abrir una combinación libre de conflictos."
      );
    } else if (suggestions.length === 0) {
      suggestions.push(
        "No existe un cambio simple sin conflictos en este estado; usa Reorganizar o revisa la carga horaria del docente."
      );
    }

    const blockingRuleCounts: Partial<Record<ViolationCode, number>> = {};
    for (const [code, count] of codeCounts.entries()) {
      blockingRuleCounts[code as ViolationCode] = count;
    }

    results.push({
      courseId: course.id,
      courseName: course.name,
      subjectId: subject.id,
      subjectName: subject.name,
      requiredHours: req.weeklyHours,
      assignedHours,
      missingHours,
      teacherId: teacher.id,
      teacherName: teacher.name,
      secondaryTeacherId: secondaryTeacher?.id,
      secondaryTeacherName: secondaryTeacher?.name,
      reasons: Array.from(new Set(reasons)),
      suggestions: Array.from(new Set(suggestions)),
      ...(recommendedFix ? { recommendedFix } : {}),
      ...(Object.keys(blockingRuleCounts).length > 0
        ? { blockingRuleCounts }
        : {}),
    });
  }

  return results.sort((a, b) => {
    if (b.missingHours !== a.missingHours) return b.missingHours - a.missingHours;
    return a.courseName.localeCompare(b.courseName, "es");
  });
}

export interface SchedulingRuleImpact {
  key: SchedulingRuleKey;
  title: string;
  description: string;
  category: "docentes" | "asignaturas" | "jefatura" | "talleres";
  enabled: boolean;
  activeErrorCount: number;
  blockingPendingCount: number;
  blockingSlotCount: number;
  affectedCourses: string[];
}

const RULE_KEY_BY_VIOLATION_CODE: Partial<Record<ViolationCode, SchedulingRuleKey>> = {
  TEACHER_UNAVAILABLE: "teacherAvailability",
  SECONDARY_TEACHER_UNAVAILABLE: "teacherAvailability",
  TEACHER_NOT_ASSIGNED_TO_COURSE: "teacherCourseAssignment",
  SECONDARY_TEACHER_NOT_ASSIGNED_TO_COURSE: "teacherCourseAssignment",
  SAME_SUBJECT_SAME_DAY: "sameSubjectSameDay",
  CONSECUTIVE_HOURS_SPLIT: "consecutiveHours",
  SPECIALTY_TIME_WINDOW: "specialtyContinuousRules",
  HOMEROOM_CONSEJO_CONFLICT: "homeroomDaySeparation",
  WORKSHOP_CLASH: "specialtyWorkshopExclusivity",
  GASTRONOMIA_WORKSHOP_SAME_DAY: "gastronomiaSameDaySeparation",
  DUAL_DIVISION_SAME_TEACHER: "dualDivisionDistinct",
  DUAL_DIVISION_SAME_ROOM: "dualDivisionDistinct",
  SUPPORT_TEACHER_ROLE: "pieSupportConstraints",
  SUPPORT_TEACHER_UNAVAILABLE: "pieSupportConstraints",
  SUPPORT_TEACHER_CLASH: "pieSupportConstraints",
  SUPPORT_TEACHER_NOT_ASSIGNED_TO_COURSE: "pieSupportConstraints",
  TEACHER_OVER_CAPACITY: "teacherCapacityWarning",
};

/**
 * Summarizes every configurable scheduling rule alongside live conflict counts
 * and how many pending course/subject hours are currently blocked by each rule.
 */
export function analyzeSchedulingRuleImpacts(
  data: SchoolData,
  diagnostics?: MissingScheduleHourDiagnosis[],
  violations?: RuleViolation[]
): SchedulingRuleImpact[] {
  const rules = getEffectiveSchedulingRules(data.schedulingRules);
  const diags = diagnostics ?? diagnoseMissingScheduleHours(data);
  const allViolations = violations ?? validateFullSchedule(data);

  const meta: Array<{
    key: SchedulingRuleKey;
    title: string;
    description: string;
    category: SchedulingRuleImpact["category"];
    enabled: boolean;
  }> = [
    {
      key: "teacherAvailability",
      title: "Disponibilidad horaria docente",
      description:
        "Solo asigna clases en los días y bloques marcados como disponibles en cada profesor.",
      category: "docentes",
      enabled: rules.enforceTeacherAvailability,
    },
    {
      key: "teacherCourseAssignment",
      title: "Cursos habilitados por docente",
      description:
        "Respeta la lista de cursos asignados en el perfil de cada profesor.",
      category: "docentes",
      enabled: rules.enforceTeacherCourseAssignment,
    },
    {
      key: "teacherCapacityWarning",
      title: "Alerta de tope lectivo MINEDUC",
      description:
        "Muestra advertencia cuando un docente supera sus horas lectivas máximas.",
      category: "docentes",
      enabled: rules.warnTeacherOverCapacity,
    },
    {
      key: "pieSupportConstraints",
      title: "Restricciones de apoyo PIE",
      description:
        "Valida disponibilidad, curso y choques del docente de Educación Diferencial.",
      category: "docentes",
      enabled: rules.enforcePieSupportConstraints,
    },
    {
      key: "sameSubjectSameDay",
      title: "Agrupación diaria por asignatura",
      description:
        "Limita cuántas horas de una misma asignatura van en un mismo día y evita cortes por recreo.",
      category: "asignaturas",
      enabled: rules.enforceSameSubjectSameDay,
    },
    {
      key: "consecutiveHours",
      title: "Bloques consecutivos obligatorios",
      description:
        "Mantiene juntas las asignaturas marcadas con horas seguidas (sin saltos ni almuerzo en medio).",
      category: "asignaturas",
      enabled: rules.enforceConsecutiveHours,
    },
    {
      key: "specialtyContinuousRules",
      title: `Horas continuas y flexibles de especialidades TP (${SPECIALTY_CONTINUOUS_SUBJECT_CATALOG.length} asignaturas)`,
      description:
        "Omite el máximo de 2 h diarias para las asignaturas de especialidad configuradas: agrupa en un solo día las continuas (incluyendo variantes de mañana, lunes AM y corte 2 h + 4 h) y permite 4 h juntas o flexibles en el mismo día para Medicina Tradicional Mapuche.",
      category: "talleres",
      enabled: rules.enforceSpecialtyContinuousRules,
    },
    {
      key: "dualDivisionDistinct",
      title: "Divisiones simultáneas (ej. Artes)",
      description:
        "Exige dos docentes distintos y dos salas diferentes para Artes Visuales y Música.",
      category: "asignaturas",
      enabled: rules.enforceDualDivisionDistinct,
    },
    {
      key: "homeroomDaySeparation",
      title: "Separación diaria Profesor Jefe",
      description: [
        rules.allowHomeroomMorningRegularAfternoonJefatura
          ? "Prioriza días distintos entre la asignatura regular del Profesor Jefe y Consejo de curso/Orientación; como respaldo permite asignatura en la mañana y jefatura en la tarde."
          : "Impide que el Profesor Jefe dicte su asignatura regular el mismo día de Consejo de curso u Orientación.",
        rules.allowHomeroomSameDayWhenMultiSubjectTP
          ? "En 3º y 4º Medio (especialidades) se permite el mismo día si el Profesor Jefe dicta 2 o más asignaturas a su curso."
          : null,
      ]
        .filter(Boolean)
        .join(" "),
      category: "jefatura",
      enabled: rules.enforceHomeroomDaySeparation,
    },
    {
      key: "jefaturaPairRule",
      title: "Consejo de curso y Orientación (1º y 2º Medio)",
      description:
        "Define si pueden ir seguidas (sin recreo/almuerzo), solo en días distintos o libres.",
      category: "jefatura",
      enabled: rules.jefaturaPairMode !== "flexible",
    },
    {
      key: "specialtyWorkshopExclusivity",
      title: "Exclusividad de talleres TP",
      description:
        "Impide que dos cursos usen simultáneamente el mismo taller de especialidad.",
      category: "talleres",
      enabled: rules.enforceWorkshopExclusivity,
    },
    {
      key: "gastronomiaSameDaySeparation",
      title: "Separación diaria taller Gastronomía",
      description:
        "Evita que 3ºA y 4ºA coincidan el mismo día en el taller práctico de cocina.",
      category: "talleres",
      enabled: rules.enforceGastronomiaSameDaySeparation,
    },
  ];

  const stats = new Map<
    SchedulingRuleKey,
    {
      activeErrorCount: number;
      blockingPendingKeys: Set<string>;
      blockingSlotCount: number;
      affectedCourses: Set<string>;
    }
  >();

  const ensure = (key: SchedulingRuleKey) => {
    let entry = stats.get(key);
    if (!entry) {
      entry = {
        activeErrorCount: 0,
        blockingPendingKeys: new Set(),
        blockingSlotCount: 0,
        affectedCourses: new Set(),
      };
      stats.set(key, entry);
    }
    return entry;
  };

  for (const v of allViolations) {
    let ruleKey = RULE_KEY_BY_VIOLATION_CODE[v.code];
    if (
      v.code === "HOMEROOM_CONSEJO_CONFLICT" &&
      /seguidas|otra asignatura de jefatura|días separados para/i.test(v.message)
    ) {
      ruleKey = "jefaturaPairRule";
    }
    if (!ruleKey) continue;
    const st = ensure(ruleKey);
    st.activeErrorCount++;
    if (v.courseId) {
      const cName =
        data.courses.find((c) => c.id === v.courseId)?.name ?? v.courseId;
      st.affectedCourses.add(cName);
    }
  }

  for (const diag of diags) {
    const reqKey = `${diag.courseId}|${diag.subjectId}`;
    const counts = diag.blockingRuleCounts ?? {};
    for (const [rawCode, slotCount] of Object.entries(counts)) {
      const code = rawCode as ViolationCode;
      if (!slotCount || slotCount <= 0) continue;
      let ruleKey = RULE_KEY_BY_VIOLATION_CODE[code];
      if (
        code === "HOMEROOM_CONSEJO_CONFLICT" &&
        diag.reasons.some((r) => /seguidas|otra asignatura de jefatura/i.test(r))
      ) {
        ruleKey = "jefaturaPairRule";
      }
      if (!ruleKey) continue;
      const st = ensure(ruleKey);
      st.blockingPendingKeys.add(reqKey);
      st.blockingSlotCount += slotCount;
      st.affectedCourses.add(diag.courseName);
    }
  }

  return meta.map((item) => {
    const st = stats.get(item.key);
    return {
      ...item,
      activeErrorCount: st?.activeErrorCount ?? 0,
      blockingPendingCount: st?.blockingPendingKeys.size ?? 0,
      blockingSlotCount: st?.blockingSlotCount ?? 0,
      affectedCourses: st ? Array.from(st.affectedCourses).slice(0, 4) : [],
    };
  });
}

export interface TeacherHoursBreakdown {
  chronologicalHours: number;
  roundingPriority: HoursRoundingPriority;
  rawPedagogicalHours: number;
  rawNonTeachingHours: number;
  pedagogicalHours: number;
  nonTeachingHours: number;
}

/**
 * Splits weekly chronological contract hours into 65% pedagogical (lectivas)
 * and 35% non-teaching (no lectivas), using exact integer arithmetic and
 * rounding up in favor of the chosen priority category.
 */
export function calculateTeacherHoursBreakdown(
  chronologicalHours: number,
  roundingPriority: HoursRoundingPriority = "pedagogical"
): TeacherHoursBreakdown {
  const safeChrono = Math.max(
    1,
    Math.min(60, Math.round(Number.isFinite(chronologicalHours) ? chronologicalHours : 44))
  );
  const rawPedagogicalHours = (safeChrono * 65) / 100;
  const rawNonTeachingHours = (safeChrono * 35) / 100;

  let pedagogicalHours: number;
  let nonTeachingHours: number;

  if (roundingPriority === "non_teaching") {
    nonTeachingHours = Math.floor((safeChrono * 35 + 99) / 100);
    pedagogicalHours = safeChrono - nonTeachingHours;
  } else {
    pedagogicalHours = Math.floor((safeChrono * 65 + 99) / 100);
    nonTeachingHours = safeChrono - pedagogicalHours;
  }

  return {
    chronologicalHours: safeChrono,
    roundingPriority,
    rawPedagogicalHours,
    rawNonTeachingHours,
    pedagogicalHours,
    nonTeachingHours,
  };
}

export function deriveChronologicalHoursFromLegacyBlocks(
  maxWeeklyBlocks: number
): number {
  const safeBlocks = Math.max(1, Math.round(maxWeeklyBlocks || 16));
  return Math.min(44, Math.max(1, Math.round((safeBlocks * 2) / 0.65)));
}

export function getTeacherHoursBreakdown(
  teacher: Pick<
    Teacher,
    "chronologicalHours" | "hoursRoundingPriority" | "maxWeeklyBlocks"
  >
): TeacherHoursBreakdown {
  const chrono =
    typeof teacher.chronologicalHours === "number" &&
    teacher.chronologicalHours > 0
      ? teacher.chronologicalHours
      : deriveChronologicalHoursFromLegacyBlocks(teacher.maxWeeklyBlocks);
  const priority: HoursRoundingPriority =
    teacher.hoursRoundingPriority === "non_teaching"
      ? "non_teaching"
      : "pedagogical";
  return calculateTeacherHoursBreakdown(chrono, priority);
}

export function formatHoursDecimalEs(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return Number(value.toFixed(2)).toString().replace(".", ",");
}

export const PEDAGOGICAL_HOUR_MINUTES = 40;

/**
 * Official Chilean MINEDUC table (Ley N.º 20.903, 65/35 general proportion)
 * mapping weekly chronological contract hours (1..44) to maximum pedagogical
 * lectivas hours (converted at 40 min per pedagogical hour).
 */
export const MINEDUC_65_35_MAX_PED_HOURS: Record<number, number> = {
  44: 38,
  43: 37,
  42: 36,
  41: 35,
  40: 35,
  39: 34,
  38: 33,
  37: 32,
  36: 31,
  35: 30,
  34: 29,
  33: 29,
  32: 28,
  31: 27,
  30: 26,
  29: 25,
  28: 24,
  27: 23,
  26: 22,
  25: 21,
  24: 20,
  23: 20,
  22: 19,
  21: 18,
  20: 17,
  19: 16,
  18: 15,
  17: 14,
  16: 13,
  15: 13,
  14: 12,
  13: 11,
  12: 10,
  11: 9,
  10: 8,
  9: 7,
  8: 7,
  7: 6,
  6: 5,
  5: 4,
  4: 3,
  3: 2,
  2: 1,
  1: 0,
};

export function getMineducMaxPedagogicalHours(
  chronologicalHours: number
): number {
  const safe = Math.max(
    0,
    Math.min(60, Math.round(Number.isFinite(chronologicalHours) ? chronologicalHours : 0))
  );
  if (safe === 0) return 0;
  if (safe <= 44) return MINEDUC_65_35_MAX_PED_HOURS[safe] ?? 0;
  return Math.floor((safe * 38) / 44);
}

export function formatMinutesAsHoursMinutes(totalMinutes: number): string {
  const rounded = Math.round(Number.isFinite(totalMinutes) ? totalMinutes : 0);
  const sign = rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `${sign}${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export interface TeacherBreakCalculation {
  totalMinutes: number;
  byDay: Record<DayOfWeek, number>;
}

/**
 * Sums minutes of "break" blocks (strictly excluding "lunch" and "class")
 * located between the teacher's first and last assigned class block on each day,
 * honoring per-day custom bell schedules.
 */
export function getTeacherScheduledBreakMinutes(
  entries: ScheduleEntry[],
  blocks: TimeBlock[],
  teacherId: string
): TeacherBreakCalculation {
  const byDay: Record<DayOfWeek, number> = {
    lunes: 0,
    martes: 0,
    miercoles: 0,
    jueves: 0,
    viernes: 0,
  };

  let totalMinutes = 0;

  for (const { id: day } of DAYS_OF_WEEK) {
    const dayBlocks = getSortedBlocksForDay(blocks, day);
    const blockIndexMap = new Map(dayBlocks.map((b, idx) => [b.id, idx]));
    let minIdx = Infinity;
    let maxIdx = -1;

    for (const entry of entries) {
      if (entry.day !== day) continue;
      if (!entryInvolvesTeacher(entry, teacherId)) {
        continue;
      }
      const idx = blockIndexMap.get(entry.blockId);
      if (idx === undefined) continue;
      if (idx < minIdx) minIdx = idx;
      if (idx > maxIdx) maxIdx = idx;
    }

    if (maxIdx <= minIdx) continue;

    let dayBreakMinutes = 0;
    for (let i = minIdx + 1; i < maxIdx; i++) {
      const candidate = dayBlocks[i];
      if (candidate.kind !== "break") continue;
      const start = parseTimeToMinutes(candidate.startTime);
      const end = parseTimeToMinutes(candidate.endTime);
      if (start !== null && end !== null && end > start) {
        dayBreakMinutes += end - start;
      }
    }

    byDay[day] = dayBreakMinutes;
    totalMinutes += dayBreakMinutes;
  }

  return { totalMinutes, byDay };
}

export interface MineducTeacherHoursBreakdown {
  chronologicalHours: number;
  contractMinutes: number;
  lectivasHours: number;
  pieHours: number;
  totalLectivasHours: number;
  scheduledClassHours: number;
  lectivasMinutes: number;
  breakMinutes: number;
  breakMinutesByDay: Record<DayOfWeek, number>;
  nonTeachingMinutes: number;
  mineducMaxPedagogicalHours: number;
  exceedsMineducMax: boolean;
  hasNegativeNonTeaching: boolean;
  hasManualLectivas: boolean;
}

export function calculateMineducTeacherHoursBreakdown(params: {
  chronologicalHours: number;
  lectivasHours: number;
  pieHours: number;
  breakMinutes: number;
  scheduledClassHours?: number;
  breakMinutesByDay?: Record<DayOfWeek, number>;
  hasManualLectivas?: boolean;
}): MineducTeacherHoursBreakdown {
  const safeChrono = Math.max(
    1,
    Math.min(
      60,
      Math.round(
        Number.isFinite(params.chronologicalHours)
          ? params.chronologicalHours
          : 44
      )
    )
  );
  const safeLectivas = Math.max(
    0,
    Math.min(
      80,
      Math.round(Number.isFinite(params.lectivasHours) ? params.lectivasHours : 0)
    )
  );
  const safePie = Math.max(
    0,
    Math.min(
      60,
      Math.round(Number.isFinite(params.pieHours) ? params.pieHours : 0)
    )
  );
  const safeBreakMinutes = Math.max(
    0,
    Math.round(Number.isFinite(params.breakMinutes) ? params.breakMinutes : 0)
  );
  const scheduledClassHours = Math.max(
    0,
    Math.round(
      Number.isFinite(params.scheduledClassHours ?? safeLectivas)
        ? (params.scheduledClassHours ?? safeLectivas)
        : safeLectivas
    )
  );

  const contractMinutes = safeChrono * 60;
  const totalLectivasHours = safeLectivas + safePie;
  const lectivasMinutes = totalLectivasHours * PEDAGOGICAL_HOUR_MINUTES;
  const nonTeachingMinutes = contractMinutes - (lectivasMinutes + safeBreakMinutes);
  const mineducMaxPedagogicalHours = getMineducMaxPedagogicalHours(safeChrono);

  return {
    chronologicalHours: safeChrono,
    contractMinutes,
    lectivasHours: safeLectivas,
    pieHours: safePie,
    totalLectivasHours,
    scheduledClassHours,
    lectivasMinutes,
    breakMinutes: safeBreakMinutes,
    breakMinutesByDay: params.breakMinutesByDay ?? {
      lunes: 0,
      martes: 0,
      miercoles: 0,
      jueves: 0,
      viernes: 0,
    },
    nonTeachingMinutes,
    mineducMaxPedagogicalHours,
    exceedsMineducMax: totalLectivasHours > mineducMaxPedagogicalHours,
    hasNegativeNonTeaching: nonTeachingMinutes < 0,
    hasManualLectivas: Boolean(params.hasManualLectivas),
  };
}

export function getTeacherMineducHoursBreakdown(
  teacher: Pick<
    Teacher,
    | "id"
    | "chronologicalHours"
    | "lectivasHours"
    | "piePedagogicalHours"
    | "maxWeeklyBlocks"
  >,
  entries: ScheduleEntry[],
  blocks: TimeBlock[],
  overrides?: {
    chronologicalHours?: number;
    lectivasHours?: number;
    piePedagogicalHours?: number;
  }
): MineducTeacherHoursBreakdown {
  const scheduledClassHours = getTeacherAssignedPedagogicalHours(
    entries,
    blocks,
    teacher.id
  );
  const breakCalc = getTeacherScheduledBreakMinutes(entries, blocks, teacher.id);

  const chrono =
    overrides?.chronologicalHours !== undefined
      ? overrides.chronologicalHours
      : typeof teacher.chronologicalHours === "number" &&
          teacher.chronologicalHours > 0
        ? teacher.chronologicalHours
        : deriveChronologicalHoursFromLegacyBlocks(teacher.maxWeeklyBlocks);

  const hasManualLectivas =
    overrides?.lectivasHours !== undefined
      ? true
      : typeof teacher.lectivasHours === "number" && teacher.lectivasHours >= 0;

  const lectivas =
    overrides?.lectivasHours !== undefined
      ? overrides.lectivasHours
      : typeof teacher.lectivasHours === "number" && teacher.lectivasHours >= 0
        ? teacher.lectivasHours
        : scheduledClassHours;

  const pie =
    overrides?.piePedagogicalHours !== undefined
      ? overrides.piePedagogicalHours
      : typeof teacher.piePedagogicalHours === "number" &&
          teacher.piePedagogicalHours >= 0
        ? teacher.piePedagogicalHours
        : 0;

  return calculateMineducTeacherHoursBreakdown({
    chronologicalHours: chrono,
    lectivasHours: lectivas,
    pieHours: pie,
    breakMinutes: breakCalc.totalMinutes,
    scheduledClassHours,
    breakMinutesByDay: breakCalc.byDay,
    hasManualLectivas,
  });
}

export function getTeacherAssignedPedagogicalHours(
  entries: ScheduleEntry[],
  blocks: TimeBlock[],
  teacherId: string
): number {
  const blockHoursMap = new Map(blocks.map((b) => [b.id, b.pedagogicalHours]));
  let total = 0;
  for (const entry of entries) {
    if (entryInvolvesTeacher(entry, teacherId)) {
      total += blockHoursMap.get(entry.blockId) ?? 2;
    }
  }
  return total;
}

export function getTeacherAssignedBlocks(
  entries: ScheduleEntry[],
  teacherId: string
): Array<{ entry: ScheduleEntry; mode: "titular" | "diferencial" }> {
  const result: Array<{ entry: ScheduleEntry; mode: "titular" | "diferencial" }> =
    [];
  for (const entry of entries) {
    if (entry.teacherId === teacherId || entry.secondaryTeacherId === teacherId) {
      result.push({ entry, mode: "titular" });
    } else if (entry.supportTeacherId === teacherId) {
      result.push({ entry, mode: "diferencial" });
    }
  }
  return result;
}

export function getCourseCoverageStats(data: SchoolData, courseId: string) {
  const blockHoursMap = new Map(
    data.blocks.map((b) => [b.id, b.pedagogicalHours])
  );
  const reqs = data.requirements.filter((r) => r.courseId === courseId);
  const courseEntries = data.entries.filter((e) => e.courseId === courseId);

  const items = reqs.map((req) => {
    const subject = data.subjects.find((s) => s.id === req.subjectId);
    const matchingEntries = courseEntries.filter(
      (e) => e.subjectId === req.subjectId
    );
    const assigned = matchingEntries.reduce(
      (sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 2),
      0
    );
    const supportedCount = matchingEntries.filter((e) =>
      Boolean(e.supportTeacherId)
    ).length;
    return {
      requirement: req,
      subject,
      assigned,
      required: req.weeklyHours,
      remaining: Math.max(0, req.weeklyHours - assigned),
      assignedBlocks: matchingEntries.length,
      supportedCount,
    };
  });

  const totalRequired = items.reduce((sum, i) => sum + i.required, 0);
  const totalAssigned = items.reduce(
    (sum, i) => sum + Math.min(i.assigned, i.required),
    0
  );
  const planGeneralHours = items
    .filter(
      (i) =>
        subjectMatchesPlan(i.subject, "plan_general") ||
        subjectMatchesPlan(i.subject, "jefatura")
    )
    .reduce((sum, i) => sum + i.required, 0);
  const specialtyHours = Math.max(0, totalRequired - planGeneralHours);
  const totalSupported = courseEntries.filter((e) =>
    Boolean(e.supportTeacherId)
  ).length;

  return {
    items,
    totalRequired,
    totalAssigned,
    planGeneralHours,
    specialtyHours,
    totalSupported,
    percent:
      totalRequired > 0 ? Math.round((totalAssigned / totalRequired) * 100) : 100,
  };
}

/**
 * Deterministic constraint-based timetable generator for Liceo Intercultural TP Guacolda.
 * Supports mixed 2-hour and 1-hour pedagogical blocks (e.g. 42 hrs/semana with odd-hour subjects)
 * while respecting all hard rules:
 * - Teacher availability matrix
 * - Teacher course assignment (courseIds)
 * - No double-booking across courses
 * - No same-teacher + same-subject + same-day + same-course
 * - Homeroom teacher + Consejo de Curso / Orientación day separation
 * - Differential Education (PIE) co-teaching allocation within PIE max capacity
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function autoGenerateSchedule(
  data: SchoolData,
  options?: {
    keepExisting?: boolean;
    timeBudgetMs?: number;
    maxAttempts?: number;
  }
): {
  entries: ScheduleEntry[];
  unplacedCount: number;
  placedCount: number;
  attempts?: number;
} {
  const keepExisting = Boolean(options?.keepExisting);
  const startTime = Date.now();
  const timeBudgetMs = Math.max(200, options?.timeBudgetMs ?? 6000);
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 120);
  const deadlineMs = startTime + timeBudgetMs;

  const initialLockedIds = new Set<string>(
    keepExisting ? data.entries.map((e) => e.id) : []
  );

  const defaultDayOrder: DayOfWeek[] = [
    "lunes",
    "martes",
    "miercoles",
    "jueves",
    "viernes",
  ];

  const effectiveRules = getEffectiveSchedulingRules(data.schedulingRules);
  const homeroomTeacherByCourse = new Map<string, Teacher>();
  for (const t of data.teachers) {
    if (t.homeroomCourseId) homeroomTeacherByCourse.set(t.homeroomCourseId, t);
  }
  const courseByIdForScore = new Map(data.courses.map((c) => [c.id, c]));
  const subjectByIdForScore = new Map(data.subjects.map((s) => [s.id, s]));

  const countHomeroomSameDayPairs = (entries: ScheduleEntry[]): number => {
    const byCourseDay = new Map<
      string,
      { hasRegular: boolean; hasJefatura: boolean }
    >();
    const scoreData = {
      subjects: data.subjects,
      requirements: data.requirements,
      entries,
    };
    for (const e of entries) {
      const hr = homeroomTeacherByCourse.get(e.courseId);
      if (!hr) continue;
      if (
        effectiveRules.allowHomeroomSameDayWhenMultiSubjectTP &&
        isHomeroomMultiSubjectSpecialtyExempt(
          scoreData,
          courseByIdForScore.get(e.courseId),
          hr
        )
      ) {
        continue;
      }
      const subj = subjectByIdForScore.get(e.subjectId);
      const isJef = isJefaturaSubject(subj);
      if (!isJef && e.teacherId !== hr.id) continue;
      const key = `${e.courseId}|${e.day}`;
      let st = byCourseDay.get(key);
      if (!st) {
        st = { hasRegular: false, hasJefatura: false };
        byCourseDay.set(key, st);
      }
      if (isJef) st.hasJefatura = true;
      else st.hasRegular = true;
    }
    let count = 0;
    for (const st of byCourseDay.values()) {
      if (st.hasRegular && st.hasJefatura) count++;
    }
    return count;
  };

  const isBetterResult = (
    candidate: { unplacedCount: number; entries: ScheduleEntry[] },
    baseline: { unplacedCount: number; entries: ScheduleEntry[] }
  ): boolean => {
    if (candidate.unplacedCount !== baseline.unplacedCount) {
      return candidate.unplacedCount < baseline.unplacedCount;
    }
    if (candidate.entries.length !== baseline.entries.length) {
      return candidate.entries.length > baseline.entries.length;
    }
    return (
      countHomeroomSameDayPairs(candidate.entries) <
      countHomeroomSameDayPairs(baseline.entries)
    );
  };

  const formatOutput = (
    winner: { unplacedCount: number; entries: ScheduleEntry[] },
    totalAttempts: number
  ) => {
    let finalWinner = winner;
    let finalAttempts = totalAttempts;
    if (
      finalWinner.unplacedCount === 0 &&
      maxAttempts > 1 &&
      effectiveRules.enforceHomeroomDaySeparation &&
      effectiveRules.allowHomeroomMorningRegularAfternoonJefatura &&
      countHomeroomSameDayPairs(finalWinner.entries) > 0
    ) {
      const remainingMs = Math.max(80, Math.min(250, deadlineMs - Date.now()));
      const strictCandidate = autoGenerateSchedule(
        {
          ...data,
          schedulingRules: {
            ...effectiveRules,
            allowHomeroomMorningRegularAfternoonJefatura: false,
          },
        },
        {
          keepExisting,
          maxAttempts: Math.min(maxAttempts, 12),
          timeBudgetMs: remainingMs,
        }
      );
      finalAttempts += strictCandidate.attempts ?? 0;
      if (isBetterResult(strictCandidate, finalWinner)) {
        finalWinner = strictCandidate;
      }
    }
    return {
      entries: finalWinner.entries,
      unplacedCount: finalWinner.unplacedCount,
      placedCount: Math.max(0, finalWinner.entries.length - initialLockedIds.size),
      attempts: finalAttempts,
    };
  };

  // Attempt 1: Standard priority & default weekday order
  const first = runSingleSchedulePass(data, {
    keepExisting,
    dayOrder: defaultDayOrder,
    deadlineMs,
  });
  if (first.unplacedCount === 0 || maxAttempts === 1) {
    return formatOutput(first, 1);
  }

  let best = first;
  const failureWeights = new Map<string, number>();
  const accumulatedFailedKeys = new Set<string>();
  const recordFailures = (keys: string[]) => {
    for (const k of keys) {
      accumulatedFailedKeys.add(k);
      failureWeights.set(k, (failureWeights.get(k) ?? 0) + 10);
    }
  };
  recordFailures(first.failedTaskKeys);

  const classBlocks = getClassBlocks(data.blocks);
  const blockHoursMap = new Map(
    classBlocks.map((b) => [b.id, b.pedagogicalHours])
  );
  const oneHourBlocks = classBlocks.filter((b) => b.pedagogicalHours === 1);
  const twoHourBlocks = classBlocks.filter((b) => b.pedagogicalHours === 2);
  const usesOnlyOneHourBlocks =
    oneHourBlocks.length > 0 && twoHourBlocks.length === 0;
  const subjectById = new Map(data.subjects.map((s) => [s.id, s]));

  // Phase 1: Strategic deterministic restarts
  const strategies: Array<{
    dayOrder: DayOfWeek[];
    boostFailed?: boolean;
    groupByTightestCourse?: boolean;
    groupByTightestTeacher?: boolean;
  }> = [
    // 2. Conflict-directed restart: place previously stuck subjects first
    {
      dayOrder: defaultDayOrder,
      boostFailed: true,
    },
    // 3. Reverse week (prioritize Friday/shorter days first)
    {
      dayOrder: ["viernes", "jueves", "miercoles", "martes", "lunes"],
    },
    // 4. Mid-week / early-start days first
    {
      dayOrder: ["martes", "miercoles", "jueves", "lunes", "viernes"],
    },
    // 5. Boost stuck tasks + reverse day order
    {
      dayOrder: ["viernes", "jueves", "miercoles", "martes", "lunes"],
      boostFailed: true,
    },
    // 6. Tightest courses first
    {
      dayOrder: ["miercoles", "lunes", "jueves", "martes", "viernes"],
      groupByTightestCourse: true,
    },
    // 7. Tightest teachers first
    {
      dayOrder: ["jueves", "martes", "viernes", "lunes", "miercoles"],
      groupByTightestTeacher: true,
    },
    // 8. Combined restart boosting every task that ever struggled
    {
      dayOrder: ["martes", "jueves", "lunes", "miercoles", "viernes"],
      boostFailed: true,
      groupByTightestCourse: true,
    },
  ];

  let attempts = 1;
  for (const strategy of strategies) {
    if (attempts >= maxAttempts || Date.now() >= deadlineMs) break;
    const candidate = runSingleSchedulePass(data, {
      keepExisting,
      dayOrder: strategy.dayOrder,
      boostedTaskKeys: strategy.boostFailed
        ? new Set(accumulatedFailedKeys)
        : undefined,
      failureWeights: strategy.boostFailed ? failureWeights : undefined,
      groupByTightestCourse: strategy.groupByTightestCourse,
      groupByTightestTeacher: strategy.groupByTightestTeacher,
      deadlineMs,
    });
    attempts++;
    recordFailures(candidate.failedTaskKeys);

    if (isBetterResult(candidate, best)) {
      best = candidate;
    }
    if (best.unplacedCount === 0) {
      return formatOutput(best, attempts);
    }
  }

  // Deterministic PRNG seeded by school shape (no Math.random())
  const rng = createSeededRng(
    0x5a7e1234 ^
      Math.imul(data.courses.length + 1, 2654435761) ^
      Math.imul(data.requirements.length + 1, 1597334677) ^
      Math.imul(data.teachers.length + 1, 3812015801)
  );

  const buildPriorityJitter = (amplitude: number): Map<string, number> => {
    const jitter = new Map<string, number>();
    for (const req of data.requirements) {
      const key = `${req.courseId}|${req.subjectId}`;
      if (!jitter.has(key)) {
        jitter.set(key, (rng() - 0.5) * 2 * amplitude);
      }
    }
    return jitter;
  };

  // Phase 2: Adaptive failure-weighted seeded restarts
  const phase2AttemptCap = Math.min(
    maxAttempts,
    attempts + Math.max(12, Math.floor(maxAttempts * 0.38))
  );
  const phase2TimeCap = startTime + Math.floor(timeBudgetMs * 0.45);
  let phase2Idx = 0;

  while (
    attempts < phase2AttemptCap &&
    Date.now() < phase2TimeCap &&
    Date.now() < deadlineMs &&
    best.unplacedCount > 0
  ) {
    phase2Idx++;
    const dayOrder = shuffleWithRng(defaultDayOrder, rng);
    const mode = phase2Idx % 4;
    const jitterAmp = mode === 3 ? 28 : 12 + (phase2Idx % 5) * 4;
    const priorityJitterByKey = buildPriorityJitter(jitterAmp);
    const boostedTaskKeys =
      mode === 0 || mode === 1 || rng() < 0.65
        ? new Set(accumulatedFailedKeys)
        : undefined;
    // Skip heavy 2-step swap only on exploratory restarts when far from completion
    const skipHeavySwap = phase2Idx % 3 !== 0 && best.unplacedCount > 4;

    const candidate = runSingleSchedulePass(data, {
      keepExisting,
      dayOrder,
      boostedTaskKeys,
      failureWeights,
      priorityJitterByKey,
      groupByTightestCourse: mode === 1,
      groupByTightestTeacher: mode === 2,
      skipHeavySwap,
      deadlineMs,
    });
    attempts++;
    recordFailures(candidate.failedTaskKeys);

    if (isBetterResult(candidate, best)) {
      best = candidate;
    }
    if (best.unplacedCount === 0) {
      return formatOutput(best, attempts);
    }
  }

  // Helper: identify courses & teachers linked to missing hours in an entry list
  const getMissingTargets = (entriesSnapshot: ScheduleEntry[]) => {
    const missingCourseIds = new Set<string>();
    const missingTeacherIds = new Set<string>();
    const missingTaskKeys = new Set<string>();

    for (const req of data.requirements) {
      const subject = subjectById.get(req.subjectId);
      const course = data.courses.find((c) => c.id === req.courseId);
      if (!subject || !course) continue;
      const assignedHours = entriesSnapshot
        .filter(
          (e) => e.courseId === req.courseId && e.subjectId === req.subjectId
        )
        .reduce((sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 2), 0);
      if (assignedHours >= req.weeklyHours) continue;

      const key = `${req.courseId}|${req.subjectId}`;
      missingTaskKeys.add(key);
      missingCourseIds.add(req.courseId);

      const primaryId =
        req.preferredTeacherId ??
        (isJefaturaSubject(subject)
          ? getHomeroomTeacherForCourse(data.teachers, course.id)?.id
          : data.teachers.find(
              (t) =>
                t.role === "asignatura" &&
                t.subjectIds.includes(subject.id) &&
                isTeacherAssignedToCourse(t, course.id)
            )?.id);
      if (primaryId) missingTeacherIds.add(primaryId);
      if (req.secondaryTeacherId) missingTeacherIds.add(req.secondaryTeacherId);
      const homeroom = getHomeroomTeacherForCourse(data.teachers, course.id);
      if (homeroom) missingTeacherIds.add(homeroom.id);
    }

    return { missingCourseIds, missingTeacherIds, missingTaskKeys };
  };

  // Phase 3: Large Neighborhood Search (Ruin & Recreate) on best solution
  let incumbent = best;
  let stagnation = 0;

  while (
    attempts < maxAttempts &&
    Date.now() < deadlineMs &&
    best.unplacedCount > 0
  ) {
    const { missingCourseIds, missingTeacherIds, missingTaskKeys } =
      getMissingTargets(incumbent.entries);
    if (missingTaskKeys.size === 0) break;

    // Group non-locked entries into atomic units so pairs/consecutive blocks stay whole
    const unitsByKey = new Map<string, ScheduleEntry[]>();
    for (const entry of incumbent.entries) {
      if (initialLockedIds.has(entry.id)) continue;
      const subj = subjectById.get(entry.subjectId);
      const keepGrouped =
        usesOnlyOneHourBlocks ||
        Boolean(subj?.consecutiveHours) ||
        isStrictSpecialtyContinuousRule(
          getSpecialtyContinuousRule(subj, data.schedulingRules)
        );
      const unitKey = keepGrouped
        ? `${entry.courseId}|${entry.day}|${entry.subjectId}`
        : `single|${entry.id}`;
      const existingUnit = unitsByKey.get(unitKey);
      if (existingUnit) {
        existingUnit.push(entry);
      } else {
        unitsByKey.set(unitKey, [entry]);
      }
    }

    const allUnits = Array.from(unitsByKey.values());
    if (allUnits.length === 0) break;

    const courseUnits: ScheduleEntry[][] = [];
    const teacherUnits: ScheduleEntry[][] = [];
    const otherUnits: ScheduleEntry[][] = [];

    for (const unit of allUnits) {
      const sample = unit[0];
      if (missingCourseIds.has(sample.courseId)) {
        courseUnits.push(unit);
      } else if (
        missingTeacherIds.has(sample.teacherId) ||
        (sample.secondaryTeacherId &&
          missingTeacherIds.has(sample.secondaryTeacherId))
      ) {
        teacherUnits.push(unit);
      } else {
        otherUnits.push(unit);
      }
    }

    const ruinScale = Math.min(0.6, 0.16 + stagnation * 0.045);
    const ruinCount = Math.max(
      3,
      Math.min(allUnits.length, Math.round(allUnits.length * ruinScale))
    );

    const shuffledCourseUnits = shuffleWithRng(courseUnits, rng);
    const shuffledTeacherUnits = shuffleWithRng(teacherUnits, rng);
    const shuffledOtherUnits = shuffleWithRng(otherUnits, rng);

    // Prioritize ruining units in affected courses & teachers, plus a small random sample
    const courseQuota = Math.min(
      shuffledCourseUnits.length,
      Math.max(1, Math.ceil(ruinCount * 0.5))
    );
    const teacherQuota = Math.min(
      shuffledTeacherUnits.length,
      Math.max(1, Math.ceil(ruinCount * 0.35))
    );

    const removedIds = new Set<string>();
    const markUnitRemoved = (unit: ScheduleEntry[]) => {
      for (const e of unit) removedIds.add(e.id);
    };
    let unitsRemoved = 0;

    for (let i = 0; i < courseQuota && unitsRemoved < ruinCount; i++) {
      markUnitRemoved(shuffledCourseUnits[i]);
      unitsRemoved++;
    }
    for (let i = 0; i < teacherQuota && unitsRemoved < ruinCount; i++) {
      markUnitRemoved(shuffledTeacherUnits[i]);
      unitsRemoved++;
    }

    const leftovers = shuffleWithRng(
      [
        ...shuffledCourseUnits.slice(courseQuota),
        ...shuffledTeacherUnits.slice(teacherQuota),
        ...shuffledOtherUnits,
      ],
      rng
    );
    for (let i = 0; i < leftovers.length && unitsRemoved < ruinCount; i++) {
      markUnitRemoved(leftovers[i]);
      unitsRemoved++;
    }

    if (removedIds.size === 0) break;

    const survivingEntries = incumbent.entries.filter(
      (e) => !removedIds.has(e.id)
    );
    const ruinedData: SchoolData = { ...data, entries: survivingEntries };
    const boosted = new Set<string>([...missingTaskKeys]);
    if (stagnation >= 4) {
      for (const k of accumulatedFailedKeys) boosted.add(k);
    }

    const candidate = runSingleSchedulePass(ruinedData, {
      keepExisting: true,
      dayOrder: shuffleWithRng(defaultDayOrder, rng),
      boostedTaskKeys: boosted,
      failureWeights,
      priorityJitterByKey: buildPriorityJitter(10 + Math.min(20, stagnation * 2)),
      deadlineMs,
      skipHeavySwap: false,
    });
    attempts++;
    recordFailures(candidate.failedTaskKeys);

    if (isBetterResult(candidate, best)) {
      best = candidate;
      incumbent = candidate;
      stagnation = 0;
    } else if (
      candidate.unplacedCount < incumbent.unplacedCount ||
      (candidate.unplacedCount === incumbent.unplacedCount &&
        candidate.entries.length >= incumbent.entries.length)
    ) {
      incumbent = candidate;
      stagnation++;
    } else {
      stagnation++;
      // After sustained stagnation, restart incumbent from best to intensify around global best
      if (stagnation >= 10) {
        incumbent = best;
        stagnation = 2;
      }
    }

    if (best.unplacedCount === 0) break;
  }

  return formatOutput(best, attempts);
}

function runSingleSchedulePass(
  data: SchoolData,
  options: {
    keepExisting: boolean;
    dayOrder: DayOfWeek[];
    boostedTaskKeys?: Set<string>;
    failureWeights?: Map<string, number>;
    priorityJitterByKey?: Map<string, number>;
    groupByTightestCourse?: boolean;
    groupByTightestTeacher?: boolean;
    skipHeavySwap?: boolean;
    deadlineMs?: number;
  }
): {
  entries: ScheduleEntry[];
  unplacedCount: number;
  placedCount: number;
  failedTaskKeys: string[];
} {
  const rules = getEffectiveSchedulingRules(data.schedulingRules);
  const classBlocks = getClassBlocks(data.blocks);
  const blockHoursMap = new Map(
    classBlocks.map((b) => [b.id, b.pedagogicalHours])
  );
  const oneHourBlocks = classBlocks.filter((b) => b.pedagogicalHours === 1);
  const twoHourBlocks = classBlocks.filter((b) => b.pedagogicalHours === 2);
  const usesOnlyOneHourBlocks =
    oneHourBlocks.length > 0 && twoHourBlocks.length === 0;
  const days = options.dayOrder;
  const hasAnyConsecutiveTwoHourPair = days.some(
    (d) => getConsecutiveClassBlockPairsForDay(data.blocks, d, 2).length > 0
  );

  const workingEntries: ScheduleEntry[] = options.keepExisting
    ? data.entries.map((e) => ({ ...e }))
    : [];
  const lockedEntryIds = new Set<string>(
    options.keepExisting ? data.entries.map((e) => e.id) : []
  );

  let placedCount = 0;
  let unplacedCount = 0;
  const failedTaskKeys: string[] = [];

  interface Task {
    courseId: string;
    subjectId: string;
    teacherId: string;
    secondaryTeacherId?: string | null;
    supportTeacherId?: string;
    isJefatura: boolean;
    durationHours: number;
    priority: number;
    room: string;
    secondaryRoom?: string;
    usesSpecialtyWorkshop: boolean;
    workshopSpecialty: TpSpecialtyType | null;
    preferAfternoon: boolean;
    continuousRule: ResolvedSpecialtyContinuousRule | null;
  }

  const getEligibleBlocksForDuration = (durationHours: 1 | 2): TimeBlock[] => {
    if (durationHours === 1 && oneHourBlocks.length > 0) {
      return oneHourBlocks;
    }
    if (durationHours === 2 && twoHourBlocks.length > 0) {
      return twoHourBlocks;
    }
    return classBlocks;
  };

  const tasks: Task[] = [];

  for (const req of data.requirements) {
    const course = data.courses.find((c) => c.id === req.courseId);
    const subject = data.subjects.find((s) => s.id === req.subjectId);
    if (!course || !subject) continue;

    const alreadyAssignedHours = workingEntries
      .filter((e) => e.courseId === req.courseId && e.subjectId === req.subjectId)
      .reduce((sum, e) => sum + (blockHoursMap.get(e.blockId) ?? 2), 0);

    const remainingHours = Math.max(0, req.weeklyHours - alreadyAssignedHours);
    if (remainingHours === 0) continue;

    const isDual = isDualDivisionSubject(subject);
    let teacherId = req.preferredTeacherId;
    if (!teacherId) {
      if (isJefaturaSubject(subject)) {
        teacherId = getHomeroomTeacherForCourse(data.teachers, course.id)?.id;
      } else {
        if (isDual) {
          teacherId =
            data.teachers.find((t) => {
              if (t.role !== "asignatura" || !t.subjectIds.includes(subject.id)) return false;
              const div = getTeacherSubjectDivision(t, subject.id);
              return (div === 0 || div === "both") && isTeacherAssignedToCourse(t, course.id);
            })?.id ??
            data.teachers.find((t) => {
              if (t.role !== "asignatura" || !t.subjectIds.includes(subject.id)) return false;
              const div = getTeacherSubjectDivision(t, subject.id);
              return div === 0 || div === "both";
            })?.id;
        }
        if (!teacherId) {
          teacherId =
            data.teachers.find(
              (t) =>
                t.role === "asignatura" &&
                t.subjectIds.includes(subject.id) &&
                isTeacherAssignedToCourse(t, course.id)
            )?.id ??
            data.teachers.find(
              (t) => t.role === "asignatura" && t.subjectIds.includes(subject.id)
            )?.id;
        }
      }
    }

    const continuousRule = getSpecialtyContinuousRule(subject, rules);
    const useFullContinuousTask =
      Boolean(continuousRule) && alreadyAssignedHours === 0 && remainingHours >= 2;
    const canPlaceFourHourPairs =
      !useFullContinuousTask &&
      Boolean(subject.consecutiveHours) &&
      hasAnyConsecutiveTwoHourPair;
    const fourHourPairs = canPlaceFourHourPairs
      ? Math.floor(remainingHours / 4)
      : 0;
    const leftoverHours = remainingHours - fourHourPairs * 4;
    const twoHourSessions = useFullContinuousTask ? 0 : Math.floor(leftoverHours / 2);
    const oneHourSessions = useFullContinuousTask ? 0 : leftoverHours % 2;

    if (!teacherId) {
      unplacedCount += useFullContinuousTask
        ? Math.max(1, Math.ceil(remainingHours / (usesOnlyOneHourBlocks ? 1 : 2)))
        : fourHourPairs * 2 + twoHourSessions + oneHourSessions;
      continue;
    }

    const teacher = data.teachers.find((t) => t.id === teacherId);
    const availabilityCount = teacher
      ? days.reduce(
          (acc, d) =>
            acc +
            (teacher.availability[d] ?? []).filter((bid) => {
              const blk = classBlocks.find((b) => b.id === bid);
              return blk ? isBlockEnabledOnDay(blk, d) : false;
            }).length,
          0
        )
      : 30;

    const afternoonPairAvailDays = teacher
      ? days.filter((d) => {
          const pairs = getConsecutiveClassBlockPairsForDay(data.blocks, d, 2);
          return pairs.some(
            ([bA, bB]) =>
              isAfternoonBlock(data.blocks, bA.id, d) &&
              isAfternoonBlock(data.blocks, bB.id, d) &&
              isTeacherAvailable(teacher, d, bA.id) &&
              isTeacherAvailable(teacher, d, bB.id)
          );
        }).length
      : 5;

    const anyPairAvailDays = teacher
      ? days.filter((d) => {
          const pairs = getConsecutiveClassBlockPairsForDay(data.blocks, d, 2);
          return pairs.some(
            ([bA, bB]) =>
              isTeacherAvailable(teacher, d, bA.id) &&
              isTeacherAvailable(teacher, d, bB.id)
          );
        }).length
      : 5;

    const secondaryTeacherId = isDual
      ? req.secondaryTeacherId ??
        data.teachers.find((t) => {
          if (t.role !== "asignatura" || t.id === teacherId) return false;
          if (!t.subjectIds.includes(subject.id)) return false;
          const div = getTeacherSubjectDivision(t, subject.id);
          return (div === 1 || div === "both") && isTeacherAssignedToCourse(t, course.id);
        })?.id ??
        data.teachers.find((t) => {
          if (t.role !== "asignatura" || t.id === teacherId) return false;
          if (!t.subjectIds.includes(subject.id)) return false;
          const div = getTeacherSubjectDivision(t, subject.id);
          return div === 1 || div === "both";
        })?.id ??
        null
      : null;
    const secondaryTeacher = secondaryTeacherId
      ? data.teachers.find((t) => t.id === secondaryTeacherId)
      : undefined;
    const isJef = isJefaturaSubject(subject);
    const defaultPrimaryRoom = getDefaultRoomForSubject(subject, course);
    const room = req.room?.trim() || defaultPrimaryRoom;
    const secondaryRoom = isDual
      ? req.secondaryRoom?.trim() ||
        (room.toLowerCase().includes("música") || room.toLowerCase().includes("musica")
          ? "Sala de Artes Visuales"
          : "Sala de Música")
      : undefined;
    const workshopSpecialty = getSubjectWorkshopSpecialty(subject, course);
    const usesSpecialtyWorkshop = Boolean(workshopSpecialty);
    const preferAfternoon = Boolean(subject.preferAfternoon);

    // Adjust availability estimate for dual-division subjects (both teachers must be free)
    const effectiveAvailCount =
      teacher && secondaryTeacher
        ? days.reduce(
            (acc, d) =>
              acc +
              classBlocks.filter(
                (blk) =>
                  isBlockEnabledOnDay(blk, d) &&
                  isTeacherAvailable(teacher, d, blk.id) &&
                  isTeacherAvailable(secondaryTeacher, d, blk.id)
              ).length,
            0
          )
        : availabilityCount;

    if (useFullContinuousTask && continuousRule) {
      let priority = -40;
      if (continuousRule.variant === "monday_morning_only") {
        priority = -200;
      } else if (continuousRule.variant === "morning_only") {
        priority = -120;
      } else if (continuousRule.variant === "continuous_break_split") {
        priority = -80;
      } else if (continuousRule.variant === "same_day_flexible") {
        priority = -60 + effectiveAvailCount * 0.5;
      } else {
        priority =
          -40 +
          (remainingHours >= 6 ? 0 : 20) +
          (usesSpecialtyWorkshop ? 0 : 10) +
          effectiveAvailCount * 0.2;
      }
      tasks.push({
        courseId: course.id,
        subjectId: subject.id,
        teacherId,
        secondaryTeacherId,
        supportTeacherId: req.supportTeacherId,
        isJefatura: isJef,
        durationHours: remainingHours,
        priority,
        room,
        secondaryRoom,
        usesSpecialtyWorkshop,
        workshopSpecialty,
        preferAfternoon:
          continuousRule.variant === "continuous_only" ? preferAfternoon : false,
        continuousRule,
      });
      continue;
    }

    for (let i = 0; i < fourHourPairs; i++) {
      const priority =
        preferAfternoon && usesSpecialtyWorkshop
          ? afternoonPairAvailDays * 10 + effectiveAvailCount * 0.5
          : 100 +
            (usesSpecialtyWorkshop ? 0 : 40) +
            anyPairAvailDays * 5 +
            effectiveAvailCount * 0.5;
      tasks.push({
        courseId: course.id,
        subjectId: subject.id,
        teacherId,
        secondaryTeacherId,
        supportTeacherId: req.supportTeacherId,
        isJefatura: isJef,
        durationHours: 4,
        priority,
        room,
        secondaryRoom,
        usesSpecialtyWorkshop,
        workshopSpecialty,
        preferAfternoon,
        continuousRule: null,
      });
    }

    for (let i = 0; i < twoHourSessions; i++) {
      let priority: number;
      if (isJef) {
        priority = 300 + effectiveAvailCount;
      } else if (preferAfternoon && usesSpecialtyWorkshop) {
        priority = 200 + afternoonPairAvailDays * 10 + effectiveAvailCount * 0.5;
      } else if (isDual && secondaryTeacherId) {
        // Place simultaneous dual-teacher pairs early while both teachers have open pairs
        priority = 420 + effectiveAvailCount * 1.5;
      } else if (usesSpecialtyWorkshop) {
        priority = 500 + effectiveAvailCount * 2 - req.weeklyHours * 3;
      } else {
        priority = 600 + effectiveAvailCount * 2 - req.weeklyHours * 3;
      }
      tasks.push({
        courseId: course.id,
        subjectId: subject.id,
        teacherId,
        secondaryTeacherId,
        supportTeacherId: req.supportTeacherId,
        isJefatura: isJef,
        durationHours: 2,
        priority,
        room,
        secondaryRoom,
        usesSpecialtyWorkshop,
        workshopSpecialty,
        preferAfternoon,
        continuousRule: null,
      });
    }

    for (let i = 0; i < oneHourSessions; i++) {
      const oneHourAvailCount = teacher
        ? days.reduce(
            (acc, d) =>
              acc +
              (teacher.availability[d] ?? []).filter((bid) => {
                if (blockHoursMap.get(bid) !== 1) return false;
                const blk = classBlocks.find((b) => b.id === bid);
                return blk ? isBlockEnabledOnDay(blk, d) : false;
              }).length,
            0
          )
        : 5;
      const priority =
        usesOnlyOneHourBlocks
          ? (isJef ? 300 : 720) + oneHourAvailCount * 4
          : (isJef ? 300 : 400) + oneHourAvailCount * 10 + effectiveAvailCount;
      tasks.push({
        courseId: course.id,
        subjectId: subject.id,
        teacherId,
        secondaryTeacherId,
        supportTeacherId: req.supportTeacherId,
        isJefatura: isJef,
        durationHours: 1,
        priority,
        room,
        secondaryRoom,
        usesSpecialtyWorkshop,
        workshopSpecialty,
        preferAfternoon,
        continuousRule: null,
      });
    }
  }

  const courseRequiredHours = new Map<string, number>();
  for (const r of data.requirements) {
    courseRequiredHours.set(
      r.courseId,
      (courseRequiredHours.get(r.courseId) ?? 0) + r.weeklyHours
    );
  }
  const teacherLoadCount = new Map<string, number>();
  for (const t of tasks) {
    teacherLoadCount.set(
      t.teacherId,
      (teacherLoadCount.get(t.teacherId) ?? 0) + t.durationHours
    );
  }

  tasks.sort((a, b) => {
    const aKey = `${a.courseId}|${a.subjectId}`;
    const bKey = `${b.courseId}|${b.subjectId}`;
    const aBoost = options.boostedTaskKeys?.has(aKey) ? 0 : 1;
    const bBoost = options.boostedTaskKeys?.has(bKey) ? 0 : 1;
    if (aBoost !== bBoost) return aBoost - bBoost;

    if (aBoost === 0 && bBoost === 0 && options.failureWeights) {
      const aWeight = options.failureWeights.get(aKey) ?? 0;
      const bWeight = options.failureWeights.get(bKey) ?? 0;
      if (aWeight !== bWeight) return bWeight - aWeight;
    }

    if (options.groupByTightestCourse) {
      const aHrs = courseRequiredHours.get(a.courseId) ?? 0;
      const bHrs = courseRequiredHours.get(b.courseId) ?? 0;
      if (aHrs !== bHrs) return bHrs - aHrs;
    }

    if (options.groupByTightestTeacher) {
      const aLoad = teacherLoadCount.get(a.teacherId) ?? 0;
      const bLoad = teacherLoadCount.get(b.teacherId) ?? 0;
      if (aLoad !== bLoad) return bLoad - aLoad;
    }

    const aPrio =
      a.priority + (options.priorityJitterByKey?.get(aKey) ?? 0);
    const bPrio =
      b.priority + (options.priorityJitterByKey?.get(bKey) ?? 0);
    return aPrio - bPrio;
  });

  const pickSupportTeacherId = (
    task: Task,
    day: DayOfWeek,
    blockId: string,
    entriesSnapshot: ScheduleEntry[] = workingEntries
  ): string | null => {
    if (!task.supportTeacherId) return null;

    const canSupport = (candidateSupportId: string): boolean => {
      const st = data.teachers.find((t) => t.id === candidateSupportId);
      if (!st || st.role !== "diferencial") return false;
      const currentHours = getTeacherAssignedPedagogicalHours(
        entriesSnapshot,
        data.blocks,
        st.id
      );
      const slotHours = blockHoursMap.get(blockId) ?? 2;
      const chronoHours =
        typeof st.chronologicalHours === "number" && st.chronologicalHours > 0
          ? st.chronologicalHours
          : deriveChronologicalHoursFromLegacyBlocks(st.maxWeeklyBlocks);
      const pieExtra =
        typeof st.piePedagogicalHours === "number" && st.piePedagogicalHours > 0
          ? st.piePedagogicalHours
          : 0;
      const maxPedHours = Math.max(
        0,
        getMineducMaxPedagogicalHours(chronoHours) - pieExtra
      );
      if (currentHours + slotHours > maxPedHours) return false;
      const check = validateAssignment(
        { ...data, entries: entriesSnapshot },
        {
          courseId: task.courseId,
          day,
          blockId,
          subjectId: task.subjectId,
          teacherId: task.teacherId,
          supportTeacherId: st.id,
        }
      );
      return !check.some(
        (v) =>
          v.code === "SUPPORT_TEACHER_UNAVAILABLE" ||
          v.code === "SUPPORT_TEACHER_CLASH" ||
          v.code === "SUPPORT_TEACHER_ROLE" ||
          v.code === "SUPPORT_TEACHER_NOT_ASSIGNED_TO_COURSE"
      );
    };

    if (canSupport(task.supportTeacherId)) {
      return task.supportTeacherId;
    }

    const altSupport = data.teachers.find(
      (t) =>
        t.role === "diferencial" &&
        t.subjectIds.includes(task.subjectId) &&
        isTeacherAssignedToCourse(t, task.courseId) &&
        canSupport(t.id)
    );
    return altSupport ? altSupport.id : null;
  };

  const courseHasWorkshopOnDay = (
    courseId: string,
    day: DayOfWeek,
    spec: TpSpecialtyType
  ): boolean => {
    const course = data.courses.find((c) => c.id === courseId);
    return workingEntries.some((e) => {
      if (e.courseId !== courseId || e.day !== day) return false;
      const s = data.subjects.find((sub) => sub.id === e.subjectId);
      return getSubjectWorkshopSpecialty(s, course) === spec;
    });
  };

  const homeroomTeacherByCourseId = new Map<string, Teacher>();
  for (const t of data.teachers) {
    if (t.homeroomCourseId) {
      homeroomTeacherByCourseId.set(t.homeroomCourseId, t);
    }
  }
  const courseByIdMap = new Map(data.courses.map((c) => [c.id, c]));
  const subjectByIdMap = new Map(data.subjects.map((s) => [s.id, s]));
  const wouldPairHomeroomSameDay = (
    task: (typeof tasks)[number],
    day: DayOfWeek
  ): boolean => {
    const hr = homeroomTeacherByCourseId.get(task.courseId);
    if (!hr) return false;
    if (
      rules.allowHomeroomSameDayWhenMultiSubjectTP &&
      isHomeroomMultiSubjectSpecialtyExempt(
        {
          subjects: data.subjects,
          requirements: data.requirements,
          entries: workingEntries,
        },
        courseByIdMap.get(task.courseId),
        hr
      )
    ) {
      return false;
    }
    if (task.isJefatura) {
      return workingEntries.some(
        (e) =>
          e.courseId === task.courseId &&
          e.day === day &&
          e.teacherId === hr.id &&
          !isJefaturaSubject(subjectByIdMap.get(e.subjectId))
      );
    }
    if (task.teacherId === hr.id) {
      return workingEntries.some(
        (e) =>
          e.courseId === task.courseId &&
          e.day === day &&
          isJefaturaSubject(subjectByIdMap.get(e.subjectId))
      );
    }
    return false;
  };
  const preferSeparateHomeroomDays = (
    task: (typeof tasks)[number],
    candidateDays: DayOfWeek[]
  ): DayOfWeek[] => {
    if (
      !rules.enforceHomeroomDaySeparation ||
      !rules.allowHomeroomMorningRegularAfternoonJefatura
    ) {
      return candidateDays;
    }
    const separate: DayOfWeek[] = [];
    const sameDayFallback: DayOfWeek[] = [];
    for (const d of candidateDays) {
      if (wouldPairHomeroomSameDay(task, d)) {
        sameDayFallback.push(d);
      } else {
        separate.push(d);
      }
    }
    return sameDayFallback.length > 0 && separate.length > 0
      ? [...separate, ...sameDayFallback]
      : candidateDays;
  };

  for (const task of tasks) {
    // Handle specialty all-hours-continuous tasks atomically on a single day
    if (task.continuousRule) {
      const cr = task.continuousRule;
      const candidateDays: DayOfWeek[] =
        cr.variant === "monday_morning_only" && rules.enforceSpecialtyTimeWindows
          ? ["lunes"]
          : [...days].sort((dA, dB) => {
              const countA = workingEntries.filter(
                (e) => e.courseId === task.courseId && e.day === dA
              ).length;
              const countB = workingEntries.filter(
                (e) => e.courseId === task.courseId && e.day === dB
              ).length;
              return countA - countB;
            });

      const tryPlaceSequenceList = (
        orderedDays: DayOfWeek[],
        seqOpts: {
          breakOnRecess: boolean;
          allowCrossLunch: boolean;
          morningOnly: boolean;
          afternoonOnly?: boolean;
          requireBreakSplit?: { beforeHours: number; afterHours: number };
        }
      ): boolean => {
        const finalDays = preferSeparateHomeroomDays(task, orderedDays);
        for (const day of finalDays) {
          let sequences = findContiguousBlockSequencesForDay(
            data.blocks,
            day,
            task.durationHours,
            {
              breakOnRecess: seqOpts.breakOnRecess,
              allowCrossLunch: seqOpts.allowCrossLunch,
              morningOnly: seqOpts.morningOnly,
              requireBreakSplit: seqOpts.requireBreakSplit,
            }
          );
          if (seqOpts.afternoonOnly) {
            sequences = sequences.filter((seq) =>
              seq.every((b) => isAfternoonBlock(data.blocks, b.id, day))
            );
          }
          for (const seq of sequences) {
            const occupied = seq.some((blk) =>
              workingEntries.some(
                (e) =>
                  e.courseId === task.courseId &&
                  e.day === day &&
                  e.blockId === blk.id
              )
            );
            if (occupied) continue;

            const tempEntries = [...workingEntries];
            const placedSeq: ScheduleEntry[] = [];
            let validAll = true;
            for (const blk of seq) {
              const supportId = pickSupportTeacherId(
                task,
                day,
                blk.id,
                tempEntries
              );
              const candidate: ScheduleEntry = {
                id: `ent-${task.courseId}-${day}-${blk.id}`,
                courseId: task.courseId,
                day,
                blockId: blk.id,
                subjectId: task.subjectId,
                teacherId: task.teacherId,
                ...(task.secondaryTeacherId
                  ? { secondaryTeacherId: task.secondaryTeacherId }
                  : {}),
                supportTeacherId: supportId,
                room: task.room,
                ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
              };
              const viols = validateAssignment(
                { ...data, entries: tempEntries },
                candidate
              ).filter((v) => v.severity === "error");
              if (viols.length > 0) {
                validAll = false;
                break;
              }
              tempEntries.push(candidate);
              placedSeq.push(candidate);
            }
            if (validAll && placedSeq.length === seq.length) {
              workingEntries.push(...placedSeq);
              placedCount += placedSeq.length;
              return true;
            }
          }
        }
        return false;
      };

      let placedContinuous = false;
      if (cr.variant === "continuous_break_split") {
        const beforeHrs = cr.splitBeforeHours ?? 2;
        const afterHrs = cr.splitAfterHours ?? 4;
        if (task.durationHours === beforeHrs + afterHrs) {
          placedContinuous = tryPlaceSequenceList(candidateDays, {
            breakOnRecess: false,
            allowCrossLunch: true,
            morningOnly: false,
            requireBreakSplit: { beforeHours: beforeHrs, afterHours: afterHrs },
          });
        }
        if (!placedContinuous) {
          placedContinuous = tryPlaceSequenceList(candidateDays, {
            breakOnRecess: false,
            allowCrossLunch: true,
            morningOnly: false,
          });
        }
      } else if (
        cr.variant === "morning_only" ||
        cr.variant === "monday_morning_only"
      ) {
        const enforceWindow = rules.enforceSpecialtyTimeWindows;
        placedContinuous = tryPlaceSequenceList(candidateDays, {
          breakOnRecess: true,
          allowCrossLunch: false,
          morningOnly: enforceWindow,
        });
        if (!placedContinuous) {
          placedContinuous = tryPlaceSequenceList(candidateDays, {
            breakOnRecess: false,
            allowCrossLunch: false,
            morningOnly: enforceWindow,
          });
        }
      } else if (cr.variant === "same_day_flexible") {
        // Prefer all hours contiguous on one day (e.g. 4h together on Tuesday),
        // then allow crossing recesses/lunch, and finally place flexibly (e.g. 2h morning + 2h afternoon)
        placedContinuous = tryPlaceSequenceList(candidateDays, {
          breakOnRecess: true,
          allowCrossLunch: false,
          morningOnly: false,
        });
        if (!placedContinuous) {
          placedContinuous = tryPlaceSequenceList(candidateDays, {
            breakOnRecess: false,
            allowCrossLunch: false,
            morningOnly: false,
          });
        }
        if (!placedContinuous) {
          placedContinuous = tryPlaceSequenceList(candidateDays, {
            breakOnRecess: false,
            allowCrossLunch: true,
            morningOnly: false,
          });
        }
        if (!placedContinuous) {
          let remainingFlexHours = task.durationHours;
          const orderedFlexDays = preferSeparateHomeroomDays(task, candidateDays);

          // First try placing 2h chunks (2x1h recess-free pairs or single 2h blocks)
          while (remainingFlexHours >= 2) {
            let chunkPlaced = false;
            if (usesOnlyOneHourBlocks) {
              for (const breakOnRecess of [true, false]) {
                for (const day of orderedFlexDays) {
                  const pairs = getConsecutiveClassBlockPairsForDay(
                    data.blocks,
                    day,
                    1,
                    { breakOnRecess }
                  );
                  for (const [bA, bB] of pairs) {
                    const busy = workingEntries.some(
                      (e) =>
                        e.courseId === task.courseId &&
                        e.day === day &&
                        (e.blockId === bA.id || e.blockId === bB.id)
                    );
                    if (busy) continue;
                    const candA: ScheduleEntry = {
                      id: `ent-${task.courseId}-${day}-${bA.id}`,
                      courseId: task.courseId,
                      day,
                      blockId: bA.id,
                      subjectId: task.subjectId,
                      teacherId: task.teacherId,
                      supportTeacherId: pickSupportTeacherId(task, day, bA.id),
                      room: task.room,
                    };
                    if (
                      validateAssignment({ ...data, entries: workingEntries }, candA).some(
                        (v) => v.severity === "error"
                      )
                    ) {
                      continue;
                    }
                    const withA = [...workingEntries, candA];
                    const candB: ScheduleEntry = {
                      id: `ent-${task.courseId}-${day}-${bB.id}`,
                      courseId: task.courseId,
                      day,
                      blockId: bB.id,
                      subjectId: task.subjectId,
                      teacherId: task.teacherId,
                      supportTeacherId: pickSupportTeacherId(task, day, bB.id, withA),
                      room: task.room,
                    };
                    if (
                      validateAssignment({ ...data, entries: withA }, candB).some(
                        (v) => v.severity === "error"
                      )
                    ) {
                      continue;
                    }
                    workingEntries.push(candA, candB);
                    placedCount += 2;
                    remainingFlexHours -= 2;
                    chunkPlaced = true;
                    break;
                  }
                  if (chunkPlaced) break;
                }
                if (chunkPlaced) break;
              }
            } else {
              for (const day of orderedFlexDays) {
                for (const blk of getEligibleBlocksForDuration(2)) {
                  if (!isBlockEnabledOnDay(blk, day)) continue;
                  const busy = workingEntries.some(
                    (e) =>
                      e.courseId === task.courseId &&
                      e.day === day &&
                      e.blockId === blk.id
                  );
                  if (busy) continue;
                  const cand: ScheduleEntry = {
                    id: `ent-${task.courseId}-${day}-${blk.id}`,
                    courseId: task.courseId,
                    day,
                    blockId: blk.id,
                    subjectId: task.subjectId,
                    teacherId: task.teacherId,
                    supportTeacherId: pickSupportTeacherId(task, day, blk.id),
                    room: task.room,
                  };
                  if (
                    !validateAssignment({ ...data, entries: workingEntries }, cand).some(
                      (v) => v.severity === "error"
                    )
                  ) {
                    workingEntries.push(cand);
                    placedCount += 1;
                    remainingFlexHours -= blk.pedagogicalHours;
                    chunkPlaced = true;
                    break;
                  }
                }
                if (chunkPlaced) break;
              }
            }
            if (!chunkPlaced) break;
          }

          // Place any remaining hours individually
          while (remainingFlexHours > 0) {
            let singlePlaced = false;
            const candidateBlocks =
              remainingFlexHours === 1
                ? getEligibleBlocksForDuration(1)
                : classBlocks;
            for (const day of orderedFlexDays) {
              for (const blk of candidateBlocks) {
                if (!isBlockEnabledOnDay(blk, day)) continue;
                if (blk.pedagogicalHours > remainingFlexHours) continue;
                const busy = workingEntries.some(
                  (e) =>
                    e.courseId === task.courseId &&
                    e.day === day &&
                    e.blockId === blk.id
                );
                if (busy) continue;
                const cand: ScheduleEntry = {
                  id: `ent-${task.courseId}-${day}-${blk.id}`,
                  courseId: task.courseId,
                  day,
                  blockId: blk.id,
                  subjectId: task.subjectId,
                  teacherId: task.teacherId,
                  supportTeacherId: pickSupportTeacherId(task, day, blk.id),
                  room: task.room,
                };
                if (
                  !validateAssignment({ ...data, entries: workingEntries }, cand).some(
                    (v) => v.severity === "error"
                  )
                ) {
                  workingEntries.push(cand);
                  placedCount += 1;
                  remainingFlexHours -= blk.pedagogicalHours;
                  singlePlaced = true;
                  break;
                }
              }
              if (singlePlaced) break;
            }
            if (!singlePlaced) break;
          }

          if (remainingFlexHours <= 0) {
            placedContinuous = true;
          } else {
            unplacedCount += Math.max(
              1,
              Math.ceil(remainingFlexHours / (usesOnlyOneHourBlocks ? 1 : 2))
            );
            failedTaskKeys.push(`${task.courseId}|${task.subjectId}`);
            continue;
          }
        }
      } else {
        // continuous_only
        if (task.preferAfternoon) {
          placedContinuous = tryPlaceSequenceList(candidateDays, {
            breakOnRecess: true,
            allowCrossLunch: false,
            morningOnly: false,
            afternoonOnly: true,
          });
          if (!placedContinuous) {
            placedContinuous = tryPlaceSequenceList(candidateDays, {
              breakOnRecess: false,
              allowCrossLunch: false,
              morningOnly: false,
              afternoonOnly: true,
            });
          }
        }
        if (!placedContinuous) {
          placedContinuous = tryPlaceSequenceList(candidateDays, {
            breakOnRecess: true,
            allowCrossLunch: false,
            morningOnly: false,
          });
        }
        if (!placedContinuous) {
          placedContinuous = tryPlaceSequenceList(candidateDays, {
            breakOnRecess: false,
            allowCrossLunch: false,
            morningOnly: false,
          });
        }
      }

      if (!placedContinuous) {
        unplacedCount += Math.max(
          1,
          Math.ceil(task.durationHours / (usesOnlyOneHourBlocks ? 1 : 2))
        );
        failedTaskKeys.push(`${task.courseId}|${task.subjectId}`);
      }
      continue;
    }

    // Handle 4-hour consecutive pairs (2x2h) AND 2-hour consecutive pairs when school uses 1-hour blocks only (2x1h)
    const isOneHourPairTask =
      task.durationHours === 2 && usesOnlyOneHourBlocks;

    if (task.durationHours === 4 || isOneHourPairTask) {
      const pairUnitHours = isOneHourPairTask ? 1 : 2;
      const preferredDays: DayOfWeek[] = task.isJefatura
        ? ["miercoles", "jueves", "martes", "viernes", "lunes"]
        : ["lunes", "martes", "miercoles", "jueves", "viernes"];
      const rankedDays = [...preferredDays].sort((dA, dB) => {
        // Prefer days that do NOT already have this subject so e.g. 5h spreads as 2 + 2 + 1 across distinct days
        const sameSubjA = workingEntries.some(
          (e) =>
            e.courseId === task.courseId &&
            e.day === dA &&
            e.subjectId === task.subjectId
        )
          ? 1
          : 0;
        const sameSubjB = workingEntries.some(
          (e) =>
            e.courseId === task.courseId &&
            e.day === dB &&
            e.subjectId === task.subjectId
        )
          ? 1
          : 0;
        if (sameSubjA !== sameSubjB) return sameSubjA - sameSubjB;
        const countA = workingEntries.filter(
          (e) => e.courseId === task.courseId && e.day === dA
        ).length;
        const countB = workingEntries.filter(
          (e) => e.courseId === task.courseId && e.day === dB
        ).length;
        return countA - countB;
      });

      const tryPlacePair = (afternoonOnly: boolean): boolean => {
        const orderedDays = preferSeparateHomeroomDays(task, rankedDays);
        for (const day of orderedDays) {
          const pairs = getConsecutiveClassBlockPairsForDay(
            data.blocks,
            day,
            pairUnitHours,
            { breakOnRecess: rules.preventRecessSplit && pairUnitHours === 1 }
          );
          const filteredPairs = afternoonOnly
            ? pairs.filter(
                ([bA, bB]) =>
                  isAfternoonBlock(data.blocks, bA.id, day) &&
                  isAfternoonBlock(data.blocks, bB.id, day)
              )
            : pairs;

          for (const [blockA, blockB] of filteredPairs) {
            const occupied = workingEntries.some(
              (e) =>
                e.courseId === task.courseId &&
                e.day === day &&
                (e.blockId === blockA.id || e.blockId === blockB.id)
            );
            if (occupied) continue;

            const supportA = pickSupportTeacherId(task, day, blockA.id);
            const candidateA: ScheduleEntry = {
              id: `ent-${task.courseId}-${day}-${blockA.id}`,
              courseId: task.courseId,
              day,
              blockId: blockA.id,
              subjectId: task.subjectId,
              teacherId: task.teacherId,
              ...(task.secondaryTeacherId
                ? { secondaryTeacherId: task.secondaryTeacherId }
                : {}),
              supportTeacherId: supportA,
              room: task.room,
              ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
            };
            const violA = validateAssignment(
              { ...data, entries: workingEntries },
              candidateA
            ).filter((v) => v.severity === "error");
            if (violA.length > 0) continue;

            const withA = [...workingEntries, candidateA];
            const supportB = pickSupportTeacherId(task, day, blockB.id, withA);
            const candidateB: ScheduleEntry = {
              id: `ent-${task.courseId}-${day}-${blockB.id}`,
              courseId: task.courseId,
              day,
              blockId: blockB.id,
              subjectId: task.subjectId,
              teacherId: task.teacherId,
              ...(task.secondaryTeacherId
                ? { secondaryTeacherId: task.secondaryTeacherId }
                : {}),
              supportTeacherId: supportB,
              room: task.room,
              ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
            };
            const violB = validateAssignment(
              { ...data, entries: withA },
              candidateB
            ).filter((v) => v.severity === "error");
            if (violB.length > 0) continue;

            workingEntries.push(candidateA, candidateB);
            placedCount += 2;
            return true;
          }
        }
        return false;
      };

      let placedPair = task.preferAfternoon ? tryPlacePair(true) : false;
      if (!placedPair) {
        placedPair = tryPlacePair(false);
      }
      // If no clean recess-free pair fits yet, try moving 1 single non-protected blocker out of a pair
      if (!placedPair && isOneHourPairTask) {
        outerPairRepair: for (const day of rankedDays) {
          const pairs = getConsecutiveClassBlockPairsForDay(
            data.blocks,
            day,
            pairUnitHours,
            { breakOnRecess: rules.preventRecessSplit && pairUnitHours === 1 }
          );
          for (const [blockA, blockB] of pairs) {
            const blockers = workingEntries
              .map((e, idx) => ({ e, idx }))
              .filter(
                ({ e }) =>
                  e.courseId === task.courseId &&
                  e.day === day &&
                  (e.blockId === blockA.id || e.blockId === blockB.id)
              );
            if (blockers.length !== 1) continue;
            const { e: blocker, idx: blockerIdx } = blockers[0];
            if (lockedEntryIds.has(blocker.id)) continue;
            const blockerSubj = data.subjects.find(
              (s) => s.id === blocker.subjectId
            );
            const blockerIsPaired = workingEntries.some(
              (other, i) =>
                i !== blockerIdx &&
                other.courseId === blocker.courseId &&
                other.day === blocker.day &&
                other.subjectId === blocker.subjectId
            );
            if (
              blockerSubj?.consecutiveHours ||
              isStrictSpecialtyContinuousRule(
                getSpecialtyContinuousRule(blockerSubj, rules)
              ) ||
              blockerIsPaired
            )
              continue;

            const withoutBlocker = workingEntries.filter(
              (_, i) => i !== blockerIdx
            );
            const candA: ScheduleEntry = {
              id: `ent-${task.courseId}-${day}-${blockA.id}`,
              courseId: task.courseId,
              day,
              blockId: blockA.id,
              subjectId: task.subjectId,
              teacherId: task.teacherId,
              ...(task.secondaryTeacherId
                ? { secondaryTeacherId: task.secondaryTeacherId }
                : {}),
              supportTeacherId: null,
              room: task.room,
              ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
            };
            if (
              validateAssignment({ ...data, entries: withoutBlocker }, candA).some(
                (v) => v.severity === "error"
              )
            ) {
              continue;
            }
            const withA = [...withoutBlocker, candA];
            const candB: ScheduleEntry = {
              id: `ent-${task.courseId}-${day}-${blockB.id}`,
              courseId: task.courseId,
              day,
              blockId: blockB.id,
              subjectId: task.subjectId,
              teacherId: task.teacherId,
              ...(task.secondaryTeacherId
                ? { secondaryTeacherId: task.secondaryTeacherId }
                : {}),
              supportTeacherId: null,
              room: task.room,
              ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
            };
            if (
              validateAssignment({ ...data, entries: withA }, candB).some(
                (v) => v.severity === "error"
              )
            ) {
              continue;
            }
            const withPair = [...withA, candB];
            for (const altDay of days) {
              for (const altBlock of oneHourBlocks) {
                if (!isBlockEnabledOnDay(altBlock, altDay)) continue;
                if (
                  withPair.some(
                    (e) =>
                      e.courseId === blocker.courseId &&
                      e.day === altDay &&
                      e.blockId === altBlock.id
                  )
                ) {
                  continue;
                }
                const movedBlocker: ScheduleEntry = {
                  ...blocker,
                  id: `ent-${blocker.courseId}-${altDay}-${altBlock.id}`,
                  day: altDay,
                  blockId: altBlock.id,
                };
                if (
                  !validateAssignment(
                    { ...data, entries: withPair },
                    movedBlocker
                  ).some((v) => v.severity === "error")
                ) {
                  workingEntries.splice(
                    0,
                    workingEntries.length,
                    ...withPair,
                    movedBlocker
                  );
                  placedCount += 2;
                  placedPair = true;
                  break outerPairRepair;
                }
              }
            }
          }
        }
      }
      if (placedPair) {
        continue;
      }
      if (task.durationHours === 4) {
        unplacedCount += 2;
        failedTaskKeys.push(`${task.courseId}|${task.subjectId}`);
        continue;
      }
      // For 1-hour-block schools, fall through to place 2 individual 1-hour blocks if no consecutive pair fits
      const singleFallbackCount = isOneHourPairTask ? 2 : 1;
      for (let sf = 0; sf < singleFallbackCount; sf++) {
        let fallbackPlaced = false;
        for (const day of rankedDays) {
          for (const block of oneHourBlocks) {
            if (!isBlockEnabledOnDay(block, day)) continue;
            if (
              workingEntries.some(
                (e) =>
                  e.courseId === task.courseId &&
                  e.day === day &&
                  e.blockId === block.id
              )
            ) {
              continue;
            }
            const candidate: ScheduleEntry = {
              id: `ent-${task.courseId}-${day}-${block.id}`,
              courseId: task.courseId,
              day,
              blockId: block.id,
              subjectId: task.subjectId,
              teacherId: task.teacherId,
              ...(task.secondaryTeacherId
                ? { secondaryTeacherId: task.secondaryTeacherId }
                : {}),
              supportTeacherId: pickSupportTeacherId(task, day, block.id),
              room: task.room,
              ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
            };
            const viol = validateAssignment(
              { ...data, entries: workingEntries },
              candidate
            ).filter((v) => v.severity === "error");
            if (viol.length === 0) {
              workingEntries.push(candidate);
              placedCount++;
              fallbackPlaced = true;
              break;
            }
          }
          if (fallbackPlaced) break;
        }
        if (!fallbackPlaced) {
          unplacedCount++;
          failedTaskKeys.push(`${task.courseId}|${task.subjectId}`);
        }
      }
      continue;
    }

    const eligibleBlocks = getEligibleBlocksForDuration(
      task.durationHours === 1 ? 1 : 2
    );
    const preferredDays: DayOfWeek[] = task.isJefatura
      ? ["miercoles", "jueves", ...days.filter((d) => d !== "miercoles" && d !== "jueves")]
      : days;

    // Balance daily load per course while preferring days that don't yet have this subject
    const rankedDays = [...preferredDays].sort((dA, dB) => {
      if (usesOnlyOneHourBlocks) {
        const sameSubjA = workingEntries.some(
          (e) =>
            e.courseId === task.courseId &&
            e.day === dA &&
            e.subjectId === task.subjectId
        )
          ? 1
          : 0;
        const sameSubjB = workingEntries.some(
          (e) =>
            e.courseId === task.courseId &&
            e.day === dB &&
            e.subjectId === task.subjectId
        )
          ? 1
          : 0;
        if (sameSubjA !== sameSubjB) return sameSubjA - sameSubjB;
      }
      const countA = workingEntries.filter(
        (e) => e.courseId === task.courseId && e.day === dA
      ).length;
      const countB = workingEntries.filter(
        (e) => e.courseId === task.courseId && e.day === dB
      ).length;
      return countA - countB;
    });

    const tryPlaceSingle = (
      candidateDays: DayOfWeek[],
      blockFilter?: (block: TimeBlock, day: DayOfWeek) => boolean
    ): boolean => {
      const orderedDays = preferSeparateHomeroomDays(task, candidateDays);
      for (const day of orderedDays) {
        const orderedBlocks = task.isJefatura
          ? [...eligibleBlocks].reverse()
          : eligibleBlocks;

        for (const block of orderedBlocks) {
          if (!isBlockEnabledOnDay(block, day)) continue;
          if (blockFilter && !blockFilter(block, day)) continue;
          const occupied = workingEntries.some(
            (e) =>
              e.courseId === task.courseId &&
              e.day === day &&
              e.blockId === block.id
          );
          if (occupied) continue;

          const supportId = pickSupportTeacherId(task, day, block.id);

          const candidate: ScheduleEntry = {
            id: `ent-${task.courseId}-${day}-${block.id}`,
            courseId: task.courseId,
            day,
            blockId: block.id,
            subjectId: task.subjectId,
            teacherId: task.teacherId,
            ...(task.secondaryTeacherId
              ? { secondaryTeacherId: task.secondaryTeacherId }
              : {}),
            supportTeacherId: supportId,
            room: task.room,
            ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
          };

          const violations = validateAssignment(
            { ...data, entries: workingEntries },
            candidate
          ).filter((v) => v.severity === "error");

          if (violations.length === 0) {
            workingEntries.push(candidate);
            placedCount++;
            return true;
          }
        }
      }
      return false;
    };

    let placed = false;

    if (task.preferAfternoon) {
      // 1. Prefer afternoon slots first
      placed = tryPlaceSingle(rankedDays, (blk, d) =>
        isAfternoonBlock(data.blocks, blk.id, d)
      );
      // 2. Fallback to morning slots, prioritizing days where this course already uses this workshop
      if (!placed) {
        const morningDays = task.workshopSpecialty
          ? [...rankedDays].sort((dA, dB) => {
              const hasA = courseHasWorkshopOnDay(
                task.courseId,
                dA,
                task.workshopSpecialty!
              )
                ? 0
                : 1;
              const hasB = courseHasWorkshopOnDay(
                task.courseId,
                dB,
                task.workshopSpecialty!
              )
                ? 0
                : 1;
              return hasA - hasB;
            })
          : rankedDays;
        placed = tryPlaceSingle(morningDays);
      }
    } else {
      placed = tryPlaceSingle(rankedDays);
    }

    if (!placed) {
      // Single-move relocation repair pass preserving block pedagogicalHours and consecutive pairs
      outerRepair: for (const day of rankedDays) {
        for (const block of eligibleBlocks) {
          if (!isBlockEnabledOnDay(block, day)) continue;
          const blockerIdx = workingEntries.findIndex(
            (e) =>
              e.courseId === task.courseId &&
              e.day === day &&
              e.blockId === block.id
          );
          if (blockerIdx === -1) continue;
          const blocker = workingEntries[blockerIdx];
          if (lockedEntryIds.has(blocker.id)) continue;
          const blockerSubject = data.subjects.find(
            (s) => s.id === blocker.subjectId
          );
          // Do not split consecutive-hour workshop pairs or grouped 2x1h pairs during single-slot repair
          const isPartOfOneHourPair =
            usesOnlyOneHourBlocks &&
            workingEntries.some(
              (e, i) =>
                i !== blockerIdx &&
                e.courseId === blocker.courseId &&
                e.day === blocker.day &&
                e.subjectId === blocker.subjectId
            );
          if (
            blockerSubject?.consecutiveHours ||
            isStrictSpecialtyContinuousRule(
              getSpecialtyContinuousRule(blockerSubject, rules)
            ) ||
            isPartOfOneHourPair
          )
            continue;

          const withoutBlocker = workingEntries.filter(
            (_, i) => i !== blockerIdx
          );

          const candidate: ScheduleEntry = {
            id: `ent-${task.courseId}-${day}-${block.id}`,
            courseId: task.courseId,
            day,
            blockId: block.id,
            subjectId: task.subjectId,
            teacherId: task.teacherId,
            ...(task.secondaryTeacherId
              ? { secondaryTeacherId: task.secondaryTeacherId }
              : {}),
            supportTeacherId: null,
            room: task.room,
            ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
          };

          const candViolations = validateAssignment(
            { ...data, entries: withoutBlocker },
            candidate
          ).filter((v) => v.severity === "error");
          if (candViolations.length > 0) continue;

          const blockerDuration = (blockHoursMap.get(blocker.blockId) ?? 2) as
            | 1
            | 2;
          const blockerEligibleBlocks =
            getEligibleBlocksForDuration(blockerDuration);

          const withCandidate = [...withoutBlocker, candidate];
          for (const altDay of days) {
            for (const altBlock of blockerEligibleBlocks) {
              if (!isBlockEnabledOnDay(altBlock, altDay)) continue;
              const altOccupied = withCandidate.some(
                (e) =>
                  e.courseId === blocker.courseId &&
                  e.day === altDay &&
                  e.blockId === altBlock.id
              );
              if (altOccupied) continue;
              const movedBlocker: ScheduleEntry = {
                ...blocker,
                id: `ent-${blocker.courseId}-${altDay}-${altBlock.id}`,
                day: altDay,
                blockId: altBlock.id,
              };
              const moveViolations = validateAssignment(
                { ...data, entries: withCandidate },
                movedBlocker
              ).filter((v) => v.severity === "error");
              if (moveViolations.length === 0) {
                workingEntries.splice(blockerIdx, 1, candidate, movedBlocker);
                placedCount++;
                placed = true;
                break outerRepair;
              }
            }
          }
        }
      }
    }

    if (!placed) {
      // Teacher-blocker relocation: when course slot is open but teacher is busy in another course
      outerTeacherRepair: for (const day of rankedDays) {
        for (const block of eligibleBlocks) {
          if (!isBlockEnabledOnDay(block, day)) continue;
          const courseBusy = workingEntries.some(
            (e) =>
              e.courseId === task.courseId &&
              e.day === day &&
              e.blockId === block.id
          );
          if (courseBusy) continue;
          const tBlockerIdx = workingEntries.findIndex(
            (e) =>
              e.day === day &&
              e.blockId === block.id &&
              (e.teacherId === task.teacherId ||
                e.secondaryTeacherId === task.teacherId ||
                (task.secondaryTeacherId &&
                  (e.teacherId === task.secondaryTeacherId ||
                    e.secondaryTeacherId === task.secondaryTeacherId)))
          );
          if (tBlockerIdx === -1) continue;
          const tBlocker = workingEntries[tBlockerIdx];
          if (lockedEntryIds.has(tBlocker.id)) continue;
          const tSubj = data.subjects.find((s) => s.id === tBlocker.subjectId);
          const tIsPaired =
            usesOnlyOneHourBlocks &&
            workingEntries.some(
              (e, i) =>
                i !== tBlockerIdx &&
                e.courseId === tBlocker.courseId &&
                e.day === tBlocker.day &&
                e.subjectId === tBlocker.subjectId
            );
          if (
            tSubj?.consecutiveHours ||
            isStrictSpecialtyContinuousRule(
              getSpecialtyContinuousRule(tSubj, rules)
            ) ||
            tIsPaired
          )
            continue;

          const withoutTBlocker = workingEntries.filter(
            (_, i) => i !== tBlockerIdx
          );
          const candidate: ScheduleEntry = {
            id: `ent-${task.courseId}-${day}-${block.id}`,
            courseId: task.courseId,
            day,
            blockId: block.id,
            subjectId: task.subjectId,
            teacherId: task.teacherId,
            ...(task.secondaryTeacherId
              ? { secondaryTeacherId: task.secondaryTeacherId }
              : {}),
            supportTeacherId: null,
            room: task.room,
            ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
          };
          if (
            validateAssignment(
              { ...data, entries: withoutTBlocker },
              candidate
            ).some((v) => v.severity === "error")
          ) {
            continue;
          }
          const withCand = [...withoutTBlocker, candidate];
          const tDur = (blockHoursMap.get(tBlocker.blockId) ?? 2) as 1 | 2;
          const tEligible = getEligibleBlocksForDuration(tDur);
          for (const altDay of days) {
            for (const altBlock of tEligible) {
              if (!isBlockEnabledOnDay(altBlock, altDay)) continue;
              if (
                withCand.some(
                  (e) =>
                    e.courseId === tBlocker.courseId &&
                    e.day === altDay &&
                    e.blockId === altBlock.id
                )
              ) {
                continue;
              }
              const movedT: ScheduleEntry = {
                ...tBlocker,
                id: `ent-${tBlocker.courseId}-${altDay}-${altBlock.id}`,
                day: altDay,
                blockId: altBlock.id,
              };
              if (
                !validateAssignment({ ...data, entries: withCand }, movedT).some(
                  (v) => v.severity === "error"
                )
              ) {
                workingEntries.splice(tBlockerIdx, 1, candidate, movedT);
                placedCount++;
                placed = true;
                break outerTeacherRepair;
              }
            }
          }
        }
      }
    }

    if (
      !placed &&
      !options.skipHeavySwap &&
      (!options.deadlineMs || Date.now() < options.deadlineMs)
    ) {
      // 2-step swap/relocation pass (augmenting path for saturated 1h/2h blocks)
      const isProtectedEntry = (idx: number): boolean => {
        const entry = workingEntries[idx];
        if (lockedEntryIds.has(entry.id)) return true;
        const subj = data.subjects.find((s) => s.id === entry.subjectId);
        if (rules.enforceConsecutiveHours && subj?.consecutiveHours) return true;
        if (isStrictSpecialtyContinuousRule(getSpecialtyContinuousRule(subj, rules))) {
          return true;
        }
        if (
          rules.enforceSameSubjectSameDay &&
          usesOnlyOneHourBlocks &&
          workingEntries.some(
            (e, i) =>
              i !== idx &&
              e.courseId === entry.courseId &&
              e.day === entry.day &&
              e.subjectId === entry.subjectId
          )
        ) {
          return true;
        }
        return false;
      };

      const isSameDuration = (entry: ScheduleEntry, targetBlock: TimeBlock) =>
        (blockHoursMap.get(entry.blockId) ?? 2) === targetBlock.pedagogicalHours;

      outerRepair2: for (const day of rankedDays) {
        if (options.deadlineMs && Date.now() >= options.deadlineMs) {
          break outerRepair2;
        }
        for (const block of eligibleBlocks) {
          if (!isBlockEnabledOnDay(block, day)) continue;
          const b1Idx = workingEntries.findIndex(
            (e) =>
              e.courseId === task.courseId &&
              e.day === day &&
              e.blockId === block.id
          );
          if (b1Idx === -1 || isProtectedEntry(b1Idx)) continue;
          const b1 = workingEntries[b1Idx];

          const candidate: ScheduleEntry = {
            id: `ent-${task.courseId}-${day}-${block.id}`,
            courseId: task.courseId,
            day,
            blockId: block.id,
            subjectId: task.subjectId,
            teacherId: task.teacherId,
            ...(task.secondaryTeacherId
              ? { secondaryTeacherId: task.secondaryTeacherId }
              : {}),
            supportTeacherId: null,
            room: task.room,
            ...(task.secondaryRoom ? { secondaryRoom: task.secondaryRoom } : {}),
          };

          const withoutB1 = workingEntries.filter((_, i) => i !== b1Idx);
          if (
            validateAssignment({ ...data, entries: withoutB1 }, candidate).some(
              (v) => v.severity === "error"
            )
          ) {
            continue;
          }
          const withCand = [...withoutB1, candidate];

          // Try moving b1 into another occupied slot (displacing b2), then move b2 to a free slot
          for (let b2OrigIdx = 0; b2OrigIdx < workingEntries.length; b2OrigIdx++) {
            if (b2OrigIdx === b1Idx || isProtectedEntry(b2OrigIdx)) continue;
            const b2 = workingEntries[b2OrigIdx];
            if (!isSameDuration(b1, classBlocks.find((cb) => cb.id === b2.blockId) ?? block)) {
              continue;
            }
            const b2InWithCandIdx = withCand.findIndex((e) => e.id === b2.id);
            if (b2InWithCandIdx === -1) continue;
            const withoutB2 = withCand.filter((_, i) => i !== b2InWithCandIdx);
            const movedB1: ScheduleEntry = {
              ...b1,
              id: `ent-${b1.courseId}-${b2.day}-${b2.blockId}`,
              day: b2.day,
              blockId: b2.blockId,
            };
            // Check course isn't already busy for b1 at b2's day/block
            if (
              withoutB2.some(
                (e) =>
                  e.courseId === b1.courseId &&
                  e.day === b2.day &&
                  e.blockId === b2.blockId
              )
            ) {
              continue;
            }
            if (
              validateAssignment({ ...data, entries: withoutB2 }, movedB1).some(
                (v) => v.severity === "error"
              )
            ) {
              continue;
            }

            const withMovedB1 = [...withoutB2, movedB1];
            const b2Duration = (blockHoursMap.get(b2.blockId) ?? 2) as 1 | 2;
            const b2EligibleBlocks = getEligibleBlocksForDuration(b2Duration);
            for (const freeDay of days) {
              for (const freeBlock of b2EligibleBlocks) {
                if (!isBlockEnabledOnDay(freeBlock, freeDay)) continue;
                if (
                  withMovedB1.some(
                    (e) =>
                      e.courseId === b2.courseId &&
                      e.day === freeDay &&
                      e.blockId === freeBlock.id
                  )
                ) {
                  continue;
                }
                const movedB2: ScheduleEntry = {
                  ...b2,
                  id: `ent-${b2.courseId}-${freeDay}-${freeBlock.id}`,
                  day: freeDay,
                  blockId: freeBlock.id,
                };
                if (
                  !validateAssignment(
                    { ...data, entries: withMovedB1 },
                    movedB2
                  ).some((v) => v.severity === "error")
                ) {
                  workingEntries.splice(
                    0,
                    workingEntries.length,
                    ...withMovedB1,
                    movedB2
                  );
                  placedCount++;
                  placed = true;
                  break outerRepair2;
                }
              }
            }
          }
        }
      }
    }

    if (!placed) {
      unplacedCount++;
      failedTaskKeys.push(`${task.courseId}|${task.subjectId}`);
    }
  }

  return {
    entries: workingEntries,
    unplacedCount,
    placedCount,
    failedTaskKeys: Array.from(new Set(failedTaskKeys)),
  };
}

/**
 * Sanitizes a user-entered course section label (e.g. "c", " 2°C ", "2º c", "B")
 * into a clean uppercase section letter/code (e.g. "C", "B").
 */
export function normalizeCourseSection(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/^[1-4]\s*[º°]?\s*(?:MEDIO\s*)?/, "")
    .replace(/[^A-ZÑ0-9]/g, "");
  return cleaned.slice(0, 2);
}

export function findCourseByGradeAndSection(
  courses: Course[],
  grade: Course["grade"],
  section: string,
  excludeCourseId?: string
): Course | undefined {
  const normalizedSec = normalizeCourseSection(section);
  if (!normalizedSec) return undefined;
  return courses.find(
    (c) =>
      c.id !== excludeCourseId &&
      c.grade === grade &&
      normalizeCourseSection(c.section || "") === normalizedSec
  );
}

export function generateUniqueCourseId(
  courses: Course[],
  grade: Course["grade"],
  section: string
): string {
  const normalizedSec = normalizeCourseSection(section) || "A";
  const baseId = `${grade}${normalizedSec}`;
  const usedIds = new Set(courses.map((c) => c.id));
  if (!usedIds.has(baseId)) return baseId;
  let suffix = 2;
  while (usedIds.has(`${baseId}-${suffix}`)) {
    suffix++;
  }
  return `${baseId}-${suffix}`;
}

export function getNextAvailableSectionForGrade(
  courses: Course[],
  grade: Course["grade"]
): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const used = new Set(
    courses
      .filter((c) => c.grade === grade)
      .map((c) => normalizeCourseSection(c.section || ""))
  );
  for (const ch of alphabet) {
    if (!used.has(ch)) return ch;
  }
  return "A";
}

/**
 * Returns a new array of courses sorted by grade level (1º–4º or 4º–1º)
 * and then alphabetically by normalized section letter.
 */
export function sortCoursesByLevel(
  courses: Course[],
  direction: "asc" | "desc" = "asc"
): Course[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...courses].sort((a, b) => {
    if (a.grade !== b.grade) {
      return (a.grade - b.grade) * factor;
    }
    const secA = normalizeCourseSection(a.section || "") || a.section;
    const secB = normalizeCourseSection(b.section || "") || b.section;
    const secCmp = secA.localeCompare(secB, "es", { numeric: true });
    if (secCmp !== 0) return secCmp;
    return a.name.localeCompare(b.name, "es", { numeric: true });
  });
}

/**
 * Adds a new course to SchoolData using semantic (grade, section) duplicate detection
 * rather than relying solely on course.id (prevents ghost collisions from previously edited courses).
 */
export function addCourseToSchoolData(
  data: SchoolData,
  input: {
    grade: Course["grade"];
    section: string;
    specialty: SpecialtyType;
    room: string;
  }
): { ok: true; data: SchoolData; course: Course } | { ok: false; error: string } {
  const section = normalizeCourseSection(input.section);
  if (!section) {
    return {
      ok: false,
      error: "Ingresa la letra o sección del curso (ej. A, B, C).",
    };
  }

  const duplicate = findCourseByGradeAndSection(data.courses, input.grade, section);
  if (duplicate) {
    return {
      ok: false,
      error: `El curso ${input.grade}º Medio ${section} ya existe en el establecimiento.`,
    };
  }

  const allowed = getAllowedSpecialtiesForGrade(input.grade);
  const specialty: SpecialtyType = allowed.includes(input.specialty)
    ? input.specialty
    : allowed[0];

  const id = generateUniqueCourseId(data.courses, input.grade, section);
  const course: Course = {
    id,
    name: `${input.grade}º Medio ${section}`,
    grade: input.grade,
    section,
    specialty,
    room: input.room.trim() || `Sala ${input.grade}07`,
  };

  const existingSubjectIds = new Set(data.subjects.map((s) => s.id));
  const rawBaseReqs =
    course.grade <= 2
      ? [
          { courseId: course.id, subjectId: "sub-len", weeklyHours: 6 },
          { courseId: course.id, subjectId: "sub-map", weeklyHours: 5 },
          { courseId: course.id, subjectId: "sub-ing", weeklyHours: 3 },
          { courseId: course.id, subjectId: "sub-mat", weeklyHours: 6 },
          { courseId: course.id, subjectId: "sub-his", weeklyHours: 4 },
          { courseId: course.id, subjectId: "sub-bio", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-fis", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-qui", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-tec", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-alf", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-art", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-efi", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-rel", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-ccu", weeklyHours: 1 },
          { courseId: course.id, subjectId: "sub-ori", weeklyHours: 1 },
        ]
      : [
          { courseId: course.id, subjectId: "sub-len", weeklyHours: 3 },
          { courseId: course.id, subjectId: "sub-map", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-ing", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-mat", weeklyHours: 3 },
          { courseId: course.id, subjectId: "sub-ciu", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-fil", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-ccp", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-efi", weeklyHours: 2 },
          { courseId: course.id, subjectId: "sub-rel", weeklyHours: 1 },
          { courseId: course.id, subjectId: "sub-ccu", weeklyHours: 1 },
        ];

  const baseReqs = rawBaseReqs.filter((r) => existingSubjectIds.has(r.subjectId));

  return {
    ok: true,
    course,
    data: {
      ...data,
      courses: sortCoursesByLevel([...data.courses, course], "asc"),
      requirements: [...data.requirements, ...baseReqs],
    },
  };
}

/**
 * Updates an existing course, validates against duplicate (grade, section),
 * and keeps course.id synchronized across requirements, entries, and teachers
 * whenever grade or section changes so old IDs never block new courses.
 */
export function updateCourseInSchoolData(
  data: SchoolData,
  updated: Course
): { ok: true; data: SchoolData; course: Course } | { ok: false; error: string } {
  const prevCourse = data.courses.find((c) => c.id === updated.id);
  if (!prevCourse) {
    return { ok: false, error: "No se encontró el curso a actualizar." };
  }

  const normalizedSection = normalizeCourseSection(updated.section);
  if (!normalizedSection) {
    return {
      ok: false,
      error: "Ingresa la letra o sección del curso (ej. A, B, C).",
    };
  }

  const duplicate = findCourseByGradeAndSection(
    data.courses,
    updated.grade,
    normalizedSection,
    prevCourse.id
  );
  if (duplicate) {
    return {
      ok: false,
      error: `Ya existe el curso ${updated.grade}º Medio ${normalizedSection} en el establecimiento.`,
    };
  }

  const allowed = getAllowedSpecialtiesForGrade(updated.grade);
  const normalizedSpecialty: SpecialtyType = allowed.includes(updated.specialty)
    ? updated.specialty
    : allowed[0];
  const normalizedRoom = updated.room.trim() || prevCourse.room;

  const preferredNextId = `${updated.grade}${normalizedSection}`;
  const otherIds = new Set(
    data.courses.filter((c) => c.id !== prevCourse.id).map((c) => c.id)
  );
  const nextId =
    preferredNextId === prevCourse.id || !otherIds.has(preferredNextId)
      ? preferredNextId
      : generateUniqueCourseId(
          data.courses.filter((c) => c.id !== prevCourse.id),
          updated.grade,
          normalizedSection
        );

  const idChanged = nextId !== prevCourse.id;
  const normalizedCourse: Course = {
    ...updated,
    id: nextId,
    section: normalizedSection,
    specialty: normalizedSpecialty,
    room: normalizedRoom,
    name: `${updated.grade}º Medio ${normalizedSection}`,
  };

  const prevLower = prevCourse.grade <= 2;
  const nextLower = normalizedCourse.grade <= 2;
  const gradeSwitchedJefatura = prevLower !== nextLower;

  const nextRequirements = data.requirements
    .filter((r) => {
      if (r.courseId !== prevCourse.id) return true;
      if (gradeSwitchedJefatura && !nextLower && r.subjectId === "sub-ori") {
        return false;
      }
      return true;
    })
    .map((r) => {
      if (r.courseId !== prevCourse.id) return r;
      return { ...r, courseId: nextId };
    });

  if (
    gradeSwitchedJefatura &&
    nextLower &&
    data.subjects.some((s) => s.id === "sub-ori") &&
    !nextRequirements.some(
      (r) => r.courseId === nextId && r.subjectId === "sub-ori"
    )
  ) {
    const homeroom = getHomeroomTeacherForCourse(data.teachers, prevCourse.id);
    nextRequirements.push({
      courseId: nextId,
      subjectId: "sub-ori",
      weeklyHours: 1,
      ...(homeroom ? { preferredTeacherId: homeroom.id } : {}),
    });
  }

  const nextEntries = data.entries
    .filter((e) => {
      if (e.courseId !== prevCourse.id) return true;
      if (gradeSwitchedJefatura && !nextLower && e.subjectId === "sub-ori") {
        return false;
      }
      return true;
    })
    .map((e) => {
      if (e.courseId !== prevCourse.id) return e;
      const nextEntryRoom =
        e.room === prevCourse.room ? normalizedRoom : e.room;
      return {
        ...e,
        courseId: nextId,
        room: nextEntryRoom,
      };
    });

  const nextTeachers = idChanged
    ? data.teachers.map((t) => ({
        ...t,
        homeroomCourseId:
          t.homeroomCourseId === prevCourse.id ? nextId : t.homeroomCourseId,
        courseIds: (t.courseIds ?? []).map((cid) =>
          cid === prevCourse.id ? nextId : cid
        ),
      }))
    : data.teachers;

  return {
    ok: true,
    course: normalizedCourse,
    data: {
      ...data,
      courses: sortCoursesByLevel(
        data.courses.map((c) =>
          c.id === prevCourse.id ? normalizedCourse : c
        ),
        "asc"
      ),
      requirements: nextRequirements,
      entries: nextEntries,
      teachers: nextTeachers,
    },
  };
}

/**
 * Deletes a course and cleans up all associated requirements, timetable entries,
 * teacher homeroom links, and teacher course assignments.
 * Returns `null` if the course does not exist or if it is the last remaining course.
 */
export function deleteCourseFromSchoolData(
  data: SchoolData,
  courseId: string
): SchoolData | null {
  if (data.courses.length <= 1) return null;
  if (!data.courses.some((c) => c.id === courseId)) return null;

  return {
    ...data,
    courses: data.courses.filter((c) => c.id !== courseId),
    requirements: data.requirements.filter((r) => r.courseId !== courseId),
    entries: data.entries.filter((e) => e.courseId !== courseId),
    teachers: data.teachers.map((t) => ({
      ...t,
      homeroomCourseId:
        t.homeroomCourseId === courseId ? null : t.homeroomCourseId,
      courseIds: (t.courseIds ?? []).filter((cid) => cid !== courseId),
    })),
  };
}
