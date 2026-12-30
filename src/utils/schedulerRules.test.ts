import test from "node:test";
import assert from "node:assert/strict";
import { createInitialGuacoldaData } from "../data/seedGuacolda";
import {
  DEFAULT_SCHEDULING_RULES,
  addCourseToSchoolData,
  analyzeSchedulingRuleImpacts,
  applyMissingHourFix,
  areBlocksConsecutiveOnDay,
  autoGenerateSchedule,
  blockHasCustomDaySchedule,
  buildGuacoldaWeeklyScheduleBlocks,
  calculateMineducTeacherHoursBreakdown,
  calculateTeacherHoursBreakdown,
  deleteCourseFromSchoolData,
  diagnoseMissingScheduleHours,
  formatHoursDecimalEs,
  formatMinutesAsHoursMinutes,
  getBlockOrderForDay,
  getBlockScheduleForDay,
  getCourseCoverageStats,
  getCurrentTimeInsertionIndex,
  getDayTimeSpan,
  getDefaultRoomForSubject,
  getMineducMaxPedagogicalHours,
  getSortedBlocksForDay,
  getSubjectWorkshopSpecialty,
  getTeacherAssignedPedagogicalHours,
  getTeacherHoursBreakdown,
  getTeacherMineducHoursBreakdown,
  getTeacherScheduledBreakMinutes,
  hasDifferentDayBlockOrders,
  isAfternoonBlock,
  normalizeCourseSection,
  parseTimeToMinutes,
  partitionClassBlocksForDay,
  shiftTimeString,
  sortCoursesByLevel,
  syncTeachersAvailabilityWithBlocks,
  updateBlockDaySchedule,
  updateCourseInSchoolData,
  validateAssignment,
  validateFullSchedule,
} from "./schedulerRules";
import {
  migrateAddThirdYearParvulos,
  normalizeSchoolData,
  parseSchoolDataBackupJson,
} from "./storage";
import { getAllowedSpecialtiesForGrade } from "../types/schedule";

test("official Plan de Estudio Guacolda assigns exactly 42 pedagogical hours per course (20h General + 22h Especialidad in 3º–4º)", () => {
  const data = createInitialGuacoldaData();
  assert.equal(data.courses.length, 9);

  for (const course of data.courses) {
    const cov = getCourseCoverageStats(data, course.id);
    assert.equal(
      cov.totalRequired,
      42,
      `Expected ${course.name} to require 42 weekly hours, got ${cov.totalRequired}`
    );
    assert.equal(
      cov.totalAssigned,
      42,
      `Expected ${course.name} to have all 42 weekly hours placed, got ${cov.totalAssigned}`
    );
    assert.equal(cov.percent, 100, `Expected 100% coverage for ${course.name}`);

    if (course.grade >= 3) {
      assert.equal(
        cov.planGeneralHours,
        20,
        `Expected ${course.name} Plan General = 20h, got ${cov.planGeneralHours}`
      );
      assert.equal(
        cov.specialtyHours,
        22,
        `Expected ${course.name} Plan Especialidad = 22h, got ${cov.specialtyHours}`
      );
    }
  }
});

test("initial Guacolda auto-generated schedule places all 378 pedagogical hours with zero errors and zero over-capacity warnings", () => {
  const data = createInitialGuacoldaData();
  const blockHours = new Map(data.blocks.map((b) => [b.id, b.pedagogicalHours]));
  const totalPlacedHours = data.entries.reduce(
    (sum, e) => sum + (blockHours.get(e.blockId) ?? 0),
    0
  );
  assert.equal(
    totalPlacedHours,
    378,
    `Expected 378 total pedagogical hours across 9 courses, got ${totalPlacedHours}`
  );

  const violations = validateFullSchedule(data);
  const errors = violations.filter((v) => v.severity === "error");
  assert.equal(
    errors.length,
    0,
    `Expected 0 hard violations in seed schedule, found: ${errors.map((e) => e.message).join(" | ")}`
  );

  const warnings = violations.filter((v) => v.severity === "warning");
  assert.equal(
    warnings.length,
    0,
    `Expected 0 capacity warnings in seed schedule, found: ${warnings.map((w) => w.message).join(" | ")}`
  );
});

test("blocks assigning a teacher outside their registered availability", () => {
  const data = createInitialGuacoldaData();
  // Prof. Claudia Neculqueo (t-his-1) does NOT attend on Viernes
  const violations = validateAssignment(data, {
    courseId: "1A",
    day: "viernes",
    blockId: "b1",
    subjectId: "sub-his",
    teacherId: "t-his-1",
  });
  assert.ok(
    violations.some((v) => v.code === "TEACHER_UNAVAILABLE"),
    "Should reject teacher scheduled on unavailable day"
  );
});

test("blocks same teacher teaching same subject twice on same day to same course", () => {
  const data = createInitialGuacoldaData();
  data.entries = [
    {
      id: "e1",
      courseId: "1A",
      day: "lunes",
      blockId: "b1",
      subjectId: "sub-map",
      teacherId: "t-map-1",
    },
  ];

  const violations = validateAssignment(data, {
    courseId: "1A",
    day: "lunes",
    blockId: "b4",
    subjectId: "sub-map",
    teacherId: "t-map-1",
  });
  assert.ok(
    violations.some((v) => v.code === "SAME_SUBJECT_SAME_DAY"),
    "Should block same teacher teaching same subject twice same day to same course (even 2h + 1h)"
  );
});

test("blocks Profesor Jefe having Consejo de curso or Orientación (1º-2º) on same day they teach their subject", () => {
  const data = createInitialGuacoldaData();
  // Prof. Andrea Huenchumil (t-len-1) is Profesor Jefe of 1A and teaches Lenguaje (sub-len)
  data.entries = [
    {
      id: "e-len-mon",
      courseId: "1A",
      day: "lunes",
      blockId: "b1",
      subjectId: "sub-len",
      teacherId: "t-len-1",
    },
  ];

  // Default rules allow morning regular subject + afternoon Consejo de curso / Orientación (b5 is after lunch alm)
  const v1Flex = validateAssignment(data, {
    courseId: "1A",
    day: "lunes",
    blockId: "b5",
    subjectId: "sub-ccu",
    teacherId: "t-len-1",
  });
  assert.equal(
    v1Flex.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    false,
    "Should allow afternoon Consejo de curso when homeroom teacher teaches regular subject in the morning"
  );

  const v1OriFlex = validateAssignment(data, {
    courseId: "1A",
    day: "lunes",
    blockId: "b5",
    subjectId: "sub-ori",
    teacherId: "t-len-1",
  });
  assert.equal(
    v1OriFlex.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    false,
    "Should allow afternoon Orientación when homeroom teacher teaches regular subject in the morning"
  );

  // Same half-day (both morning) is still blocked under default rules
  const v1SameMorning = validateAssignment(data, {
    courseId: "1A",
    day: "lunes",
    blockId: "b2",
    subjectId: "sub-ccu",
    teacherId: "t-len-1",
  });
  assert.ok(
    v1SameMorning.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    "Should reject Consejo de curso in the morning when homeroom teacher teaches regular subject in the morning"
  );

  // Strict mode (flexibility disabled) rejects morning regular + afternoon Consejo/Orientación
  const strictData = {
    ...data,
    schedulingRules: {
      ...DEFAULT_SCHEDULING_RULES,
      allowHomeroomMorningRegularAfternoonJefatura: false,
    },
  };
  const v1Strict = validateAssignment(strictData, {
    courseId: "1A",
    day: "lunes",
    blockId: "b5",
    subjectId: "sub-ccu",
    teacherId: "t-len-1",
  });
  assert.ok(
    v1Strict.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    "Strict mode should reject Consejo de curso on same day homeroom teacher teaches their subject"
  );

  const v1OriStrict = validateAssignment(strictData, {
    courseId: "1A",
    day: "lunes",
    blockId: "b5",
    subjectId: "sub-ori",
    teacherId: "t-len-1",
  });
  assert.ok(
    v1OriStrict.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    "Strict mode should reject Orientación on same day homeroom teacher teaches their subject"
  );

  // Direction 2: Orientación exists on Martes afternoon (b5 is after lunch alm)
  data.entries = [
    {
      id: "e-ori-tue",
      courseId: "1A",
      day: "martes",
      blockId: "b5",
      subjectId: "sub-ori",
      teacherId: "t-len-1",
    },
  ];
  // Regular subject in morning (b1) is allowed under default flexibility
  const v2MorningOk = validateAssignment(data, {
    courseId: "1A",
    day: "martes",
    blockId: "b1",
    subjectId: "sub-len",
    teacherId: "t-len-1",
  });
  assert.equal(
    v2MorningOk.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    false,
    "Should allow homeroom teacher teaching regular subject in morning on same day as afternoon Orientación"
  );
  // Reversed order (Orientación in morning b1 + regular subject in afternoon b5) is blocked
  const v2AfternoonBlocked = validateAssignment(
    {
      ...data,
      entries: [
        {
          id: "e-ori-tue-am",
          courseId: "1A",
          day: "martes",
          blockId: "b1",
          subjectId: "sub-ori",
          teacherId: "t-len-1",
        },
      ],
    },
    {
      courseId: "1A",
      day: "martes",
      blockId: "b5",
      subjectId: "sub-len",
      teacherId: "t-len-1",
    }
  );
  assert.ok(
    v2AfternoonBlocked.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    "Should reject reversed order: Orientación in morning and regular subject in afternoon"
  );
  const v2Strict = validateAssignment(
    {
      ...data,
      schedulingRules: {
        ...DEFAULT_SCHEDULING_RULES,
        allowHomeroomMorningRegularAfternoonJefatura: false,
      },
    },
    {
      courseId: "1A",
      day: "martes",
      blockId: "b1",
      subjectId: "sub-len",
      teacherId: "t-len-1",
    }
  );
  assert.ok(
    v2Strict.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    "Strict mode should reject homeroom teacher teaching regular subject on same day as Orientación"
  );
});

test("blocks Profesor Jefe having Consejo de curso (3º-4º) on same day as TP module and rejects Orientación in 3º-4º", () => {
  const data = createInitialGuacoldaData();
  // Chef Carmen Nahuelpán (t-gas-1) is Profesor Jefe of 3A (Gastronomía)
  data.entries = [
    {
      id: "e-gas-wed",
      courseId: "3A",
      day: "miercoles",
      blockId: "b2",
      subjectId: "sub-g3-baj",
      teacherId: "t-gas-1",
    },
  ];

  // Default rules allow same-day Consejo de curso for 3º/4º Medio specialty Profesor Jefe
  // who teaches 2+ regular subjects to their course (even in the same morning!)
  const allowedMultiSubjectMorning = validateAssignment(data, {
    courseId: "3A",
    day: "miercoles",
    blockId: "b3",
    subjectId: "sub-ccu",
    teacherId: "t-gas-1",
  });
  assert.equal(
    allowedMultiSubjectMorning.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    false,
    "Should allow same-day morning Consejo de curso in 3º Medio specialty when Profesor Jefe teaches 2+ subjects to 3A"
  );

  // Strict mode (both flexibilities disabled) blocks same-day TP + Consejo
  const conflict = validateAssignment(
    {
      ...data,
      schedulingRules: {
        ...DEFAULT_SCHEDULING_RULES,
        allowHomeroomMorningRegularAfternoonJefatura: false,
        allowHomeroomSameDayWhenMultiSubjectTP: false,
      },
    },
    {
      courseId: "3A",
      day: "miercoles",
      blockId: "b5",
      subjectId: "sub-ccu",
      teacherId: "t-gas-1",
    }
  );
  assert.ok(
    conflict.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    "Should block Consejo de curso for 3º Medio on day homeroom teacher teaches TP subject when flexibilities are disabled"
  );

  // Orientación is only for 1º-2º Medio
  const wrongGrade = validateAssignment(data, {
    courseId: "3A",
    day: "jueves",
    blockId: "b4",
    subjectId: "sub-ori",
    teacherId: "t-gas-1",
  });
  assert.ok(
    wrongGrade.some((v) => v.code === "WRONG_JEFATURA_GRADE"),
    "Should reject Orientación for 3º Medio"
  );
});

test("validates Educación Diferencial (PIE) co-teaching clashes and availability", () => {
  const data = createInitialGuacoldaData();
  // Prof. Ed. Dif. Diego Marileo (t-pie-2) is unavailable on Viernes and supports 1A on Lunes b1
  data.entries = [
    {
      id: "e-pie-1",
      courseId: "1A",
      day: "lunes",
      blockId: "b1",
      subjectId: "sub-mat",
      teacherId: "t-mat-1",
      supportTeacherId: "t-pie-2",
    },
  ];

  const clash = validateAssignment(data, {
    courseId: "2A",
    day: "lunes",
    blockId: "b1",
    subjectId: "sub-bio",
    teacherId: "t-cie-1",
    supportTeacherId: "t-pie-2",
  });
  assert.ok(
    clash.some((v) => v.code === "SUPPORT_TEACHER_CLASH"),
    "Should block PIE differential teacher double-booked in same block"
  );

  const unavail = validateAssignment(data, {
    courseId: "2A",
    day: "viernes",
    blockId: "b1",
    subjectId: "sub-bio",
    teacherId: "t-cie-1",
    supportTeacherId: "t-pie-2",
  });
  assert.ok(
    unavail.some((v) => v.code === "SUPPORT_TEACHER_UNAVAILABLE"),
    "Should block PIE differential teacher on unavailable day"
  );
});

test("autoGenerateSchedule rebuilds all 9 Guacolda courses (odd-hour and even-hour subjects) with 0 unplaced and 0 errors", () => {
  const data = createInitialGuacoldaData();

  const grade3Specs = new Set(
    data.courses.filter((c) => c.grade === 3).map((c) => c.specialty)
  );
  assert.deepEqual(
    [...grade3Specs].sort(),
    ["atencion_enfermeria", "atencion_parvulos", "gastronomia_cocina"]
  );

  const grade4Specs = new Set(
    data.courses.filter((c) => c.grade === 4).map((c) => c.specialty)
  );
  assert.deepEqual(
    [...grade4Specs].sort(),
    [
      "administracion_rrhh",
      "atencion_enfermeria",
      "atencion_parvulos",
      "gastronomia_cocina",
    ]
  );

  data.entries = [];
  const res = autoGenerateSchedule(data);
  assert.equal(res.unplacedCount, 0, `Expected 0 unplaced blocks, got ${res.unplacedCount}`);
  const check = validateFullSchedule({ ...data, entries: res.entries }).filter(
    (v) => v.severity === "error"
  );
  assert.equal(check.length, 0);

  // Verify odd-hour subjects (Lengua Mapuche 5h in 1A, Religión 1h & Consejo 1h in 4C) use 1-hour blocks accurately
  const map1A = res.entries.filter((e) => e.courseId === "1A" && e.subjectId === "sub-map");
  assert.equal(map1A.length, 3, "Lengua Mapuche (5h) in 1A should occupy 3 sessions (2h + 2h + 1h)");
  assert.equal(new Set(map1A.map((e) => e.day)).size, 3, "Lengua Mapuche sessions must be on 3 distinct days");

  const rel4C = res.entries.filter((e) => e.courseId === "4C" && e.subjectId === "sub-rel");
  assert.equal(rel4C.length, 1);
  assert.equal(rel4C[0].blockId, "b4", "Religión (1h) in 4C should use the 1-hour block b4");

  const pieCount = res.entries.filter((e) => Boolean(e.supportTeacherId)).length;
  assert.ok(pieCount >= 18, `Expected at least 18 PIE accompanied blocks, got ${pieCount}`);
});

test("blocks Profesor Jefe of 4ºC (Administración RR.HH.) and 4ºD (Atención de Párvulos) having Consejo de curso on specialty class day", () => {
  const data = createInitialGuacoldaData();
  data.entries = [
    {
      id: "e-adm-lun",
      courseId: "4C",
      day: "lunes",
      blockId: "b1",
      subjectId: "sub-a4-rem",
      teacherId: "t-adm-1",
    },
    {
      id: "e-par-mar",
      courseId: "4D",
      day: "martes",
      blockId: "b1",
      subjectId: "sub-p4-act",
      teacherId: "t-par-1",
    },
  ];

  // With default rules: 4ºC & 4ºD specialty homeroom teachers teach 2+ subjects to their course,
  // so Consejo de curso is allowed on the same day (even in morning b2!)
  const v4CFlex = validateAssignment(data, {
    courseId: "4C",
    day: "lunes",
    blockId: "b2",
    subjectId: "sub-ccu",
    teacherId: "t-adm-1",
  });
  assert.equal(v4CFlex.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"), false);

  const v4DFlex = validateAssignment(data, {
    courseId: "4D",
    day: "martes",
    blockId: "b2",
    subjectId: "sub-ccu",
    teacherId: "t-par-1",
  });
  assert.equal(v4DFlex.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"), false);

  // With strict mode (both flexibilities disabled): blocked
  const strictData = {
    ...data,
    schedulingRules: {
      ...DEFAULT_SCHEDULING_RULES,
      allowHomeroomMorningRegularAfternoonJefatura: false,
      allowHomeroomSameDayWhenMultiSubjectTP: false,
    },
  };
  const v4C = validateAssignment(strictData, {
    courseId: "4C",
    day: "lunes",
    blockId: "b5",
    subjectId: "sub-ccu",
    teacherId: "t-adm-1",
  });
  assert.ok(v4C.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"));

  const v4D = validateAssignment(strictData, {
    courseId: "4D",
    day: "martes",
    blockId: "b5",
    subjectId: "sub-ccu",
    teacherId: "t-par-1",
  });
  assert.ok(v4D.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"));
});

test("includes multi-plan official intercultural and transversal TP modules", () => {
  const data = createInitialGuacoldaData();

  const intercultural = data.subjects.find((s) => s.id === "sub-tp-int");
  assert.ok(intercultural, "Interculturalidad y Desarrollo must be in catalog");
  assert.deepEqual(
    [...intercultural.planTypes].sort(),
    ["administracion_rrhh", "atencion_parvulos", "gastronomia_cocina"]
  );

  const culturaMapuche = data.subjects.find((s) => s.id === "sub-tp-csm");
  assert.ok(culturaMapuche, "Cultura y Sociedad Mapuche must be in catalog");
  assert.deepEqual(
    [...culturaMapuche.planTypes].sort(),
    ["administracion_rrhh", "atencion_parvulos"]
  );

  const emprendimiento = data.subjects.find((s) => s.id === "sub-tp-emp");
  assert.ok(emprendimiento, "Emprendimiento y Empleabilidad must be in catalog");
  assert.equal(emprendimiento.planTypes.length, 4);
});

test("blocks assigning a teacher or PIE support teacher to a course outside their assigned courseIds", () => {
  const data = createInitialGuacoldaData();
  data.entries = [];

  // Prof. Javiera Quidel (t-len-2) is assigned only to 4º Medio ["4A", "4B", "4C", "4D"]
  const vTitular = validateAssignment(data, {
    courseId: "1A",
    day: "lunes",
    blockId: "b1",
    subjectId: "sub-len",
    teacherId: "t-len-2",
  });
  assert.ok(
    vTitular.some((v) => v.code === "TEACHER_NOT_ASSIGNED_TO_COURSE"),
    "Should block titular teacher assigned to a course outside courseIds"
  );

  // Prof. Ed. Dif. Valentina Huaiquil (t-pie-3) is assigned to 3º y 4º Medio only (not 1A)
  const vSupport = validateAssignment(data, {
    courseId: "1A",
    day: "lunes",
    blockId: "b1",
    subjectId: "sub-len",
    teacherId: "t-len-1",
    supportTeacherId: "t-pie-3",
  });
  assert.ok(
    vSupport.some((v) => v.code === "SUPPORT_TEACHER_NOT_ASSIGNED_TO_COURSE"),
    "Should block PIE differential teacher assigned to a course outside courseIds"
  );
});

test("parseSchoolDataBackupJson validates valid backups, migrates legacy fields, and rejects corrupt JSON", () => {
  const seed = createInitialGuacoldaData();
  const roundTrip = parseSchoolDataBackupJson(JSON.stringify(seed));
  assert.ok(roundTrip, "Valid SchoolData JSON should parse cleanly");
  assert.equal(roundTrip.courses.length, seed.courses.length);
  assert.equal(roundTrip.entries.length, seed.entries.length);

  // Legacy migration: planType -> planTypes, weeklyBlocks -> weeklyHours, missing courseIds
  const legacyPayload = {
    blocks: seed.blocks,
    courses: seed.courses,
    subjects: [{ id: "s1", code: "MAT", name: "Matemática", planType: "plan_general", accentColor: "#0E4D64" }],
    teachers: [{ id: "t1", name: "Prof. Test", email: "t@liceo.cl", role: "asignatura", subjectIds: ["s1"], homeroomCourseId: null, maxWeeklyBlocks: 12, availability: { lunes: [], martes: [], miercoles: [], jueves: [], viernes: [] } }],
    requirements: [{ courseId: "1A", subjectId: "s1", weeklyBlocks: 3 }],
    entries: [],
  };
  const migrated = normalizeSchoolData(legacyPayload);
  assert.ok(migrated, "Legacy backup should normalize without errors");
  assert.deepEqual(migrated.subjects[0].planTypes, ["plan_general"]);
  assert.equal(migrated.requirements[0].weeklyHours, 6);
  assert.deepEqual(migrated.teachers[0].courseIds, []);

  assert.equal(parseSchoolDataBackupJson("{not valid json"), null);
  assert.equal(normalizeSchoolData({ courses: [] }), null);
});

test("parseTimeToMinutes and getCurrentTimeInsertionIndex accurately position the live timeline clock", () => {
  assert.equal(parseTimeToMinutes("08:30"), 510);
  assert.equal(parseTimeToMinutes("23:59"), 1439);
  assert.equal(parseTimeToMinutes("25:00"), null);
  assert.equal(parseTimeToMinutes("invalid"), null);

  const seed = createInitialGuacoldaData();
  const blocks = [...seed.blocks].sort((a, b) => a.order - b.order);

  // Outside school day window -> null (no spurious line before 08:30 or after last block)
  assert.equal(getCurrentTimeInsertionIndex(blocks, 7 * 60 + 30), null);
  assert.equal(getCurrentTimeInsertionIndex(blocks, 20 * 60), null);

  // During first block (09:00 = 540) -> right before index 1 (first recess at 10:00)
  assert.equal(getCurrentTimeInsertionIndex(blocks, 9 * 60), 1);

  // Mid-day at 10:15 (start of b2) -> right before the next block after b2
  const b2Index = blocks.findIndex((b) => b.id === "b2");
  assert.equal(getCurrentTimeInsertionIndex(blocks, 10 * 60 + 15), b2Index + 1);

  // During last block -> sortedBlocks.length
  const lastStart = parseTimeToMinutes(blocks[blocks.length - 1].startTime)!;
  assert.equal(getCurrentTimeInsertionIndex(blocks, lastStart + 5), blocks.length);
});

test("normalizeSchoolData rejects empty blocks/courses and repairs missing teacher availability or invalid roles", () => {
  const seed = createInitialGuacoldaData();
  const expectedClassIds = seed.blocks
    .filter((b) => b.kind === "class")
    .map((b) => b.id);

  assert.equal(
    normalizeSchoolData({ ...seed, blocks: [] }),
    null,
    "Should reject payload with empty blocks"
  );
  assert.equal(
    normalizeSchoolData({ ...seed, courses: [] }),
    null,
    "Should reject payload with empty courses"
  );

  const repaired = normalizeSchoolData({
    blocks: seed.blocks,
    courses: seed.courses,
    subjects: seed.subjects,
    teachers: [
      {
        id: "t-repair",
        name: "Prof. Reparado",
        email: "r@liceo.cl",
        role: "unknown-role",
        subjectIds: ["sub-len", 123],
        maxWeeklyBlocks: 0,
        availability: { lunes: ["b1"] }, // missing martes..viernes
      },
    ],
    requirements: [],
    entries: [],
  });

  assert.ok(repaired, "Should repair partially malformed teacher record");
  assert.equal(repaired.teachers.length, 1);
  assert.equal(repaired.teachers[0].role, "asignatura");
  assert.deepEqual(repaired.teachers[0].subjectIds, ["sub-len"]);
  assert.equal(repaired.teachers[0].maxWeeklyBlocks, 16);
  assert.deepEqual(repaired.teachers[0].availability.lunes, ["b1"]);
  assert.deepEqual(repaired.teachers[0].availability.martes, expectedClassIds);
  assert.deepEqual(repaired.teachers[0].availability.viernes, expectedClassIds);
});

test("deleteCourseFromSchoolData cascades cleanly across requirements, entries, and teachers and blocks deleting the last course", () => {
  const seed = createInitialGuacoldaData();
  const afterDelete = deleteCourseFromSchoolData(seed, "4D");
  assert.ok(afterDelete, "Should delete existing course 4D");
  assert.equal(afterDelete.courses.length, seed.courses.length - 1);
  assert.ok(!afterDelete.courses.some((c) => c.id === "4D"));
  assert.ok(!afterDelete.requirements.some((r) => r.courseId === "4D"));
  assert.ok(!afterDelete.entries.some((e) => e.courseId === "4D"));

  const formerHomeroom = afterDelete.teachers.find((t) => t.id === "t-par-1");
  assert.ok(formerHomeroom);
  assert.equal(formerHomeroom.homeroomCourseId, null);
  assert.ok(!formerHomeroom.courseIds.includes("4D"));
  assert.ok(
    afterDelete.teachers.every((t) => !t.courseIds.includes("4D")),
    "No teacher should retain deleted courseId"
  );

  const errors = validateFullSchedule(afterDelete).filter(
    (v) => v.severity === "error"
  );
  assert.equal(errors.length, 0, "Remaining schedule should stay valid");
  assert.ok(normalizeSchoolData(afterDelete), "Result should remain normalizable");

  // Unknown course id returns null
  assert.equal(deleteCourseFromSchoolData(seed, "NO_EXISTE"), null);

  // Refuses deleting the last remaining course
  const singleCourseData = { ...seed, courses: [seed.courses[0]] };
  assert.equal(
    deleteCourseFromSchoolData(singleCourseData, seed.courses[0].id),
    null,
    "Should block deleting the last remaining course"
  );
});

test("per-day bell schedule helpers resolve independent weekday times, shifts, and spans", () => {
  const seed = createInitialGuacoldaData();
  const b1 = seed.blocks.find((b) => b.id === "b1")!;
  const b6 = seed.blocks.find((b) => b.id === "b6")!;

  assert.equal(blockHasCustomDaySchedule(b1), false);
  assert.deepEqual(getBlockScheduleForDay(b1, "lunes"), {
    startTime: "08:00",
    endTime: "09:30",
    enabled: true,
  });

  // Shift Monday start to 08:30 without affecting Tuesday..Friday
  const customB1 = updateBlockDaySchedule(b1, "lunes", {
    startTime: "08:30",
    endTime: "10:00",
  });
  assert.equal(blockHasCustomDaySchedule(customB1), true);
  assert.equal(getBlockScheduleForDay(customB1, "lunes").startTime, "08:30");
  assert.equal(getBlockScheduleForDay(customB1, "martes").startTime, "08:00");

  // Disable b6 on Viernes (early exit)
  const customB6 = updateBlockDaySchedule(b6, "viernes", { enabled: false });
  const customBlocks = seed.blocks.map((b) =>
    b.id === "b1" ? customB1 : b.id === "b6" ? customB6 : b
  );

  const mondayBlocks = getSortedBlocksForDay(customBlocks, "lunes");
  const fridayBlocks = getSortedBlocksForDay(customBlocks, "viernes");
  assert.equal(mondayBlocks[0].startTime, "08:30");
  assert.ok(mondayBlocks.some((b) => b.id === "b6"));
  assert.ok(!fridayBlocks.some((b) => b.id === "b6"));

  const monSpan = getDayTimeSpan(customBlocks, "lunes")!;
  const friSpan = getDayTimeSpan(customBlocks, "viernes")!;
  assert.equal(monSpan.startTime, "08:30");
  assert.equal(friSpan.startTime, "08:00");
  assert.ok(friSpan.pedagogicalHours < monSpan.pedagogicalHours);

  assert.equal(shiftTimeString("08:30", -15), "08:15");
  assert.equal(shiftTimeString("17:25", 15), "17:40");
  assert.equal(shiftTimeString("00:05", -15), null);
  assert.equal(shiftTimeString("23:50", 15), null);
});

test("validateAssignment and autoGenerateSchedule respect disabled weekday blocks and normalizeSchoolData preserves daySchedules", () => {
  const seed = createInitialGuacoldaData();
  const customBlocks = seed.blocks.map((b) =>
    b.id === "b6"
      ? updateBlockDaySchedule(b, "viernes", { enabled: false })
      : b.id === "b1"
        ? updateBlockDaySchedule(b, "viernes", {
            startTime: "09:00",
            endTime: "10:30",
          })
        : b
  );

  const dataWithCustomBell = { ...seed, blocks: customBlocks, entries: [] };

  // Direct assignment onto disabled Friday b6 must fail with BLOCK_DISABLED_ON_DAY
  const violations = validateAssignment(dataWithCustomBell, {
    courseId: "1A",
    day: "viernes",
    blockId: "b6",
    subjectId: "sub-len",
    teacherId: "t-len-1",
  });
  assert.ok(
    violations.some((v) => v.code === "BLOCK_DISABLED_ON_DAY"),
    "Should reject scheduling onto a block disabled on Viernes"
  );

  // Auto-generator must never place any class on viernes b6
  const generated = autoGenerateSchedule(dataWithCustomBell);
  assert.equal(
    generated.entries.some((e) => e.day === "viernes" && e.blockId === "b6"),
    false,
    "autoGenerateSchedule must skip disabled day-blocks"
  );
  const fullErrors = validateFullSchedule({
    ...dataWithCustomBell,
    entries: generated.entries,
  }).filter((v) => v.severity === "error");
  assert.equal(fullErrors.length, 0);

  // Storage normalization preserves valid daySchedules and strips malformed day keys
  const rawWithBadKey = {
    ...dataWithCustomBell,
    blocks: customBlocks.map((b) =>
      b.id === "b1"
        ? {
            ...b,
            daySchedules: {
              ...(b.daySchedules ?? {}),
              domingo: { startTime: "10:00", endTime: "11:00", enabled: true },
            },
          }
        : b
    ),
  };
  const normalized = normalizeSchoolData(rawWithBadKey);
  assert.ok(normalized);
  const normB1 = normalized.blocks.find((b) => b.id === "b1")!;
  const normB6 = normalized.blocks.find((b) => b.id === "b6")!;
  assert.equal(getBlockScheduleForDay(normB1, "viernes").startTime, "09:00");
  assert.equal(getBlockScheduleForDay(normB6, "viernes").enabled, false);
  assert.equal(
    "domingo" in (normB1.daySchedules ?? {}),
    false,
    "Invalid weekday key should be stripped during normalization"
  );
});

test("Gastronomía 4h/6h practical workshops are scheduled in consecutive afternoon blocks and 3ºA/4ºA never share a workshop day", () => {
  const data = createInitialGuacoldaData();
  const blockHours = new Map(data.blocks.map((b) => [b.id, b.pedagogicalHours]));
  const subjectMap = new Map(data.subjects.map((s) => [s.id, s]));
  const courseMap = new Map(data.courses.map((c) => [c.id, c]));

  const gasWorkshopSubjects = [
    { courseId: "3A", subjectId: "sub-g3-baj" },
    { courseId: "3A", subjectId: "sub-g3-map" },
    { courseId: "4A", subjectId: "sub-g4-chi" },
    { courseId: "4A", subjectId: "sub-g4-int" },
  ];

  for (const { courseId, subjectId } of gasWorkshopSubjects) {
    const entries = data.entries.filter(
      (e) => e.courseId === courseId && e.subjectId === subjectId
    );
    const uniqueDays = new Set(entries.map((e) => e.day));
    assert.equal(
      uniqueDays.size,
      1,
      `Expected ${courseId} ${subjectId} to place all continuous hours on a single day, got ${Array.from(uniqueDays).join(",")}`
    );
    const day = entries[0].day;
    const blockIds = entries.map((e) => e.blockId);

    if (subjectId === "sub-g3-baj") {
      // Morning-only continuous rule
      assert.ok(
        entries.every((e) => !isAfternoonBlock(data.blocks, e.blockId, e.day)),
        "Expected 3A sub-g3-baj to be scheduled exclusively in the morning"
      );
      assert.equal(
        areBlocksConsecutiveOnDay(data.blocks, day, blockIds),
        true,
        `Expected 3A sub-g3-baj on ${day} to be consecutive`
      );
    } else if (subjectId === "sub-g4-int") {
      // Continuous crossing break/lunch allowed
      assert.equal(
        areBlocksConsecutiveOnDay(data.blocks, day, blockIds, {
          breakOnRecess: false,
          allowCrossLunch: true,
        }),
        true,
        `Expected 4A sub-g4-int on ${day} to be contiguous across break/lunch`
      );
    } else if (subjectId === "sub-g3-map") {
      const afternoonHours = entries
        .filter((e) => isAfternoonBlock(data.blocks, e.blockId, e.day))
        .reduce((sum, e) => sum + (blockHours.get(e.blockId) ?? 0), 0);
      assert.ok(
        afternoonHours >= 4,
        `Expected 3A sub-g3-map to have >= 4 afternoon workshop hours, got ${afternoonHours}`
      );
      assert.equal(
        areBlocksConsecutiveOnDay(data.blocks, day, blockIds),
        true,
        `Expected 3A sub-g3-map on ${day} to be consecutive`
      );
    } else {
      // sub-g4-chi: 6h continuous on one day
      assert.equal(
        areBlocksConsecutiveOnDay(data.blocks, day, blockIds),
        true,
        `Expected ${courseId} ${subjectId} on ${day} to be consecutive, got ${blockIds.join(",")}`
      );
    }
  }

  // 3ºA and 4ºA Gastronomía workshop days must be completely disjoint
  const days3A = new Set(
    data.entries
      .filter((e) => {
        if (e.courseId !== "3A") return false;
        return (
          getSubjectWorkshopSpecialty(
            subjectMap.get(e.subjectId),
            courseMap.get("3A")
          ) === "gastronomia_cocina"
        );
      })
      .map((e) => e.day)
  );
  const days4A = new Set(
    data.entries
      .filter((e) => {
        if (e.courseId !== "4A") return false;
        return (
          getSubjectWorkshopSpecialty(
            subjectMap.get(e.subjectId),
            courseMap.get("4A")
          ) === "gastronomia_cocina"
        );
      })
      .map((e) => e.day)
  );
  assert.ok(days3A.size >= 2, "3ºA should have at least 2 kitchen workshop days");
  assert.ok(days4A.size >= 2, "4ºA should have at least 2 kitchen workshop days");
  for (const day of days3A) {
    assert.equal(
      days4A.has(day),
      false,
      `3ºA and 4ºA Gastronomía workshops must not share day ${day}`
    );
  }
});

test("Enfermería 3ºB and 4ºB practical workshops never clash in the same block and consecutive modules group cleanly", () => {
  const data = createInitialGuacoldaData();
  const subjectMap = new Map(data.subjects.map((s) => [s.id, s]));
  const courseMap = new Map(data.courses.map((c) => [c.id, c]));

  const slots3B = new Set(
    data.entries
      .filter(
        (e) =>
          e.courseId === "3B" &&
          getSubjectWorkshopSpecialty(
            subjectMap.get(e.subjectId),
            courseMap.get("3B")
          ) === "atencion_enfermeria"
      )
      .map((e) => `${e.day}|${e.blockId}`)
  );
  const slots4B = new Set(
    data.entries
      .filter(
        (e) =>
          e.courseId === "4B" &&
          getSubjectWorkshopSpecialty(
            subjectMap.get(e.subjectId),
            courseMap.get("4B")
          ) === "atencion_enfermeria"
      )
      .map((e) => `${e.day}|${e.blockId}`)
  );
  assert.ok(slots3B.size >= 5, "3ºB should have Enfermería workshop blocks");
  assert.ok(slots4B.size >= 8, "4ºB should have Enfermería workshop blocks");
  for (const slot of slots3B) {
    assert.equal(
      slots4B.has(slot),
      false,
      `3ºB and 4ºB Enfermería workshops must not overlap on ${slot}`
    );
  }
});

test("validateAssignment enforces GASTRONOMIA_WORKSHOP_SAME_DAY, WORKSHOP_CLASH, CONSECUTIVE_HOURS_SPLIT, and WORKSHOP_AFTERNOON_REQUIRED", () => {
  const data = createInitialGuacoldaData();
  data.entries = [];

  // 1. Gastronomía same-day separation across 3ºA and 4ºA (different teachers and different blocks!)
  data.entries.push({
    id: "g-3a-lun",
    courseId: "3A",
    day: "lunes",
    blockId: "b5",
    subjectId: "sub-g3-map", // t-int-1
    teacherId: "t-int-1",
  });
  const gasSameDay = validateAssignment(data, {
    courseId: "4A",
    day: "lunes",
    blockId: "b1", // different block & different teacher!
    subjectId: "sub-g4-int", // t-gas-2
    teacherId: "t-gas-2",
  });
  assert.ok(
    gasSameDay.some((v) => v.code === "GASTRONOMIA_WORKSHOP_SAME_DAY"),
    "Should reject 4ºA Gastronomía workshop on same day as 3ºA workshop even in another block"
  );

  // 2. Enfermería same-block workshop clash across 3ºB and 4ºB (different teachers t-enf-1 vs t-enf-2!)
  data.entries = [
    {
      id: "e-3b-mar-b1",
      courseId: "3B",
      day: "martes",
      blockId: "b1",
      subjectId: "sub-e3-cui", // t-enf-1, usesSpecialtyWorkshop: true
      teacherId: "t-enf-1",
    },
  ];
  const enfClash = validateAssignment(data, {
    courseId: "4B",
    day: "martes",
    blockId: "b1",
    subjectId: "sub-e4-urg", // t-enf-2, usesSpecialtyWorkshop: true
    teacherId: "t-enf-2",
  });
  assert.ok(
    enfClash.some((v) => v.code === "WORKSHOP_CLASH"),
    "Should reject 3ºB and 4ºB sharing Sala Simulación Enfermería in the same block"
  );
  // Same day, different block IS allowed for Enfermería
  const enfOtherBlock = validateAssignment(data, {
    courseId: "4B",
    day: "martes",
    blockId: "b2",
    subjectId: "sub-e4-urg",
    teacherId: "t-enf-2",
  });
  assert.equal(
    enfOtherBlock.filter((v) => v.severity === "error").length,
    0,
    "Enfermería 3ºB and 4ºB may use the workshop on the same day in non-overlapping blocks"
  );

  // 3. Consecutive hours & morning-only window for sub-g3-baj: b1 + b2 allowed, b1 + b5 rejected
  data.entries = [
    {
      id: "e-con-1",
      courseId: "3A",
      day: "miercoles",
      blockId: "b1",
      subjectId: "sub-g3-baj", // consecutiveHours + morning_only
      teacherId: "t-gas-1",
    },
  ];
  const adjacentOk = validateAssignment(data, {
    courseId: "3A",
    day: "miercoles",
    blockId: "b2",
    subjectId: "sub-g3-baj",
    teacherId: "t-gas-1",
  });
  assert.equal(
    adjacentOk.filter((v) => v.severity === "error").length,
    0,
    "Morning-only consecutive module should allow adjacent morning blocks b1 + b2 on the same day"
  );
  const splitErr = validateAssignment(data, {
    courseId: "3A",
    day: "miercoles",
    blockId: "b5",
    subjectId: "sub-g3-baj",
    teacherId: "t-gas-1",
  });
  assert.ok(
    splitErr.some((v) => v.code === "CONSECUTIVE_HOURS_SPLIT"),
    "Consecutive module must reject non-adjacent blocks (b1 and b5) on the same day"
  );
  assert.ok(
    splitErr.some((v) => v.code === "SPECIALTY_TIME_WINDOW"),
    "Morning-only module must reject afternoon block b5"
  );

  // 4. Afternoon preference warning when a 4h preferAfternoon workshop is only scheduled in the morning
  data.entries = [
    {
      id: "g-morn-1",
      courseId: "3A",
      day: "lunes",
      blockId: "b1",
      subjectId: "sub-g3-map",
      teacherId: "t-int-1",
    },
    {
      id: "g-morn-2",
      courseId: "3A",
      day: "lunes",
      blockId: "b2",
      subjectId: "sub-g3-map",
      teacherId: "t-int-1",
    },
  ];
  const fullCheck = validateFullSchedule(data);
  assert.ok(
    fullCheck.some(
      (v) =>
        v.code === "WORKSHOP_AFTERNOON_REQUIRED" && v.severity === "warning"
    ),
    "Should emit WORKSHOP_AFTERNOON_REQUIRED warning if preferAfternoon workshop is placed only in morning"
  );

  // 5. Room assignment & storage normalization preserve workshop & continuous flags
  const course3A = data.courses.find((c) => c.id === "3A")!;
  const practicalSubj = data.subjects.find((s) => s.id === "sub-g3-baj")!;
  const mapucheSubj = data.subjects.find((s) => s.id === "sub-g3-map")!;
  const theorySubj = data.subjects.find((s) => s.id === "sub-g3-hig")!;
  assert.equal(
    getDefaultRoomForSubject(practicalSubj, course3A),
    "Taller Gastronomía"
  );
  assert.equal(getDefaultRoomForSubject(theorySubj, course3A), course3A.room);

  const normalized = normalizeSchoolData(data);
  assert.ok(normalized);
  const normPractical = normalized.subjects.find((s) => s.id === "sub-g3-baj")!;
  assert.equal(normPractical.usesSpecialtyWorkshop, true);
  assert.equal(normPractical.consecutiveHours, true);
  assert.equal(normPractical.allHoursContinuous, true);
  assert.equal(normPractical.continuousVariant, "morning_only");
  const normMapuche = normalized.subjects.find((s) => s.id === "sub-g3-map")!;
  assert.equal(normMapuche.preferAfternoon, true);
  assert.equal(normMapuche.continuousVariant, "continuous_only");
  assert.ok(mapucheSubj);
});

test("calculateTeacherHoursBreakdown splits 65% pedagogical / 35% non-teaching with selectable rounding priority", () => {
  // Exact user example: 10 chronological hours -> 6,5 / 3,5
  const tenPed = calculateTeacherHoursBreakdown(10, "pedagogical");
  assert.equal(tenPed.rawPedagogicalHours, 6.5);
  assert.equal(tenPed.rawNonTeachingHours, 3.5);
  assert.equal(tenPed.pedagogicalHours, 7);
  assert.equal(tenPed.nonTeachingHours, 3);
  assert.equal(formatHoursDecimalEs(tenPed.rawPedagogicalHours), "6,5");
  assert.equal(formatHoursDecimalEs(tenPed.rawNonTeachingHours), "3,5");

  const tenNon = calculateTeacherHoursBreakdown(10, "non_teaching");
  assert.equal(tenNon.pedagogicalHours, 6);
  assert.equal(tenNon.nonTeachingHours, 4);

  // Exact multiples of 20 (no decimal drift)
  for (const exact of [20, 40]) {
    const a = calculateTeacherHoursBreakdown(exact, "pedagogical");
    const b = calculateTeacherHoursBreakdown(exact, "non_teaching");
    assert.equal(a.pedagogicalHours, (exact * 65) / 100);
    assert.equal(a.nonTeachingHours, (exact * 35) / 100);
    assert.equal(b.pedagogicalHours, a.pedagogicalHours);
    assert.equal(b.nonTeachingHours, a.nonTeachingHours);
  }

  // Standard 44h contract (28,6 / 15,4)
  const fullPed = calculateTeacherHoursBreakdown(44, "pedagogical");
  assert.equal(fullPed.pedagogicalHours, 29);
  assert.equal(fullPed.nonTeachingHours, 15);
  const fullNon = calculateTeacherHoursBreakdown(44, "non_teaching");
  assert.equal(fullNon.pedagogicalHours, 28);
  assert.equal(fullNon.nonTeachingHours, 16);

  // Invariant: pedagogical + nonTeaching ALWAYS equals chronologicalHours across 1..60
  for (let h = 1; h <= 60; h++) {
    const p = calculateTeacherHoursBreakdown(h, "pedagogical");
    const n = calculateTeacherHoursBreakdown(h, "non_teaching");
    assert.equal(p.pedagogicalHours + p.nonTeachingHours, h);
    assert.equal(n.pedagogicalHours + n.nonTeachingHours, h);
    assert.ok(p.pedagogicalHours >= n.pedagogicalHours);
    assert.ok(n.nonTeachingHours >= p.nonTeachingHours);
  }
});

test("official MINEDUC calculation converts 40m blocks, subtracts breaks and PIE from contract, and matches Ley 20.903 table", () => {
  // Official MINEDUC Ley 20.903 65/35 table key anchors
  assert.equal(getMineducMaxPedagogicalHours(44), 38);
  assert.equal(getMineducMaxPedagogicalHours(43), 37);
  assert.equal(getMineducMaxPedagogicalHours(42), 36);
  assert.equal(getMineducMaxPedagogicalHours(41), 35);
  assert.equal(getMineducMaxPedagogicalHours(40), 35);
  assert.equal(getMineducMaxPedagogicalHours(33), 29);
  assert.equal(getMineducMaxPedagogicalHours(30), 26);
  assert.equal(getMineducMaxPedagogicalHours(23), 20);
  assert.equal(getMineducMaxPedagogicalHours(15), 13);
  assert.equal(getMineducMaxPedagogicalHours(10), 8);
  assert.equal(getMineducMaxPedagogicalHours(8), 7);
  assert.equal(getMineducMaxPedagogicalHours(1), 0);

  // 44h contract (2640m), 38 hrs ped. × 40m (1520m = 25h 20m), 3h 00m breaks (180m) -> 940m (15h 40m) non-teaching
  const ex = calculateMineducTeacherHoursBreakdown({
    chronologicalHours: 44,
    lectivasHours: 38,
    pieHours: 0,
    breakMinutes: 180,
  });
  assert.equal(ex.totalLectivasHours, 38);
  assert.equal(ex.lectivasMinutes, 1520);
  assert.equal(formatMinutesAsHoursMinutes(ex.lectivasMinutes), "25h 20m");
  assert.equal(formatMinutesAsHoursMinutes(ex.breakMinutes), "3h 00m");
  assert.equal(ex.nonTeachingMinutes, 940);
  assert.equal(formatMinutesAsHoursMinutes(ex.nonTeachingMinutes), "15h 40m");
  assert.equal(ex.exceedsMineducMax, false);
  assert.equal(ex.hasNegativeNonTeaching, false);

  // Regular teacher with PIE hours included inside lectivas: 40 × 40m = 1600m (26h 40m)
  const withPie = calculateMineducTeacherHoursBreakdown({
    chronologicalHours: 44,
    lectivasHours: 36,
    pieHours: 4,
    breakMinutes: 120,
  });
  assert.equal(withPie.totalLectivasHours, 40);
  assert.equal(formatMinutesAsHoursMinutes(withPie.lectivasMinutes), "26h 40m");
  assert.equal(formatMinutesAsHoursMinutes(withPie.nonTeachingMinutes), "15h 20m");
  assert.equal(withPie.exceedsMineducMax, true);
  assert.equal(withPie.hasNegativeNonTeaching, false);

  // Negative non-teaching detection: 10h contract (600m) - (16 × 40m + 20m = 660m) = -60m (-1h 00m)
  const negative = calculateMineducTeacherHoursBreakdown({
    chronologicalHours: 10,
    lectivasHours: 16,
    pieHours: 0,
    breakMinutes: 20,
  });
  assert.equal(negative.hasNegativeNonTeaching, true);
  assert.equal(formatMinutesAsHoursMinutes(negative.nonTeachingMinutes), "-1h 00m");
});

test("getTeacherScheduledBreakMinutes counts only break blocks between assigned classes, excludes lunch, and honors per-day schedules", () => {
  const data = createInitialGuacoldaData();
  // Customize r1 on martes from 10m to 20m (09:30-09:50)
  const customBlocks = data.blocks.map((b) =>
    b.id === "r1" ? updateBlockDaySchedule(b, "martes", { startTime: "09:30", endTime: "09:50", enabled: true }) : b
  );
  // Lunes: b1 and b2 -> includes r1 (10m) only
  // Martes: b1 and b5 -> includes r1 (20m) + r2 (15m) = 35m, strictly EXCLUDES alm (45m lunch)
  // Miercoles: only b1 -> 0m
  const testEntries = [
    { id: "e1", courseId: "1A", day: "lunes" as const, blockId: "b1", subjectId: "sub-len", teacherId: "t-len-1" },
    { id: "e2", courseId: "1A", day: "lunes" as const, blockId: "b2", subjectId: "sub-len", teacherId: "t-len-1" },
    { id: "e3", courseId: "1A", day: "martes" as const, blockId: "b1", subjectId: "sub-len", teacherId: "t-len-1" },
    { id: "e4", courseId: "1A", day: "martes" as const, blockId: "b5", subjectId: "sub-len", teacherId: "t-len-1" },
    { id: "e5", courseId: "1A", day: "miercoles" as const, blockId: "b1", subjectId: "sub-len", teacherId: "t-len-1" },
  ];

  const breaks = getTeacherScheduledBreakMinutes(testEntries, customBlocks, "t-len-1");
  assert.equal(breaks.byDay.lunes, 10);
  assert.equal(breaks.byDay.martes, 35);
  assert.equal(breaks.byDay.miercoles, 0);
  assert.equal(breaks.totalMinutes, 45);
});

test("validateFullSchedule warns when lectivas + PIE exceed official MINEDUC max and storage persists new fields", () => {
  const data = createInitialGuacoldaData();
  // t-rel-2 on 10h contract (MINEDUC max = 8 hrs ped.)
  // 4 classes = 7 hrs ped. (within max 8)
  const testEntries = [
    { id: "c1", courseId: "4A", day: "lunes" as const, blockId: "b1", subjectId: "sub-rel", teacherId: "t-rel-2" },
    { id: "c2", courseId: "4B", day: "martes" as const, blockId: "b1", subjectId: "sub-rel", teacherId: "t-rel-2" },
    { id: "c3", courseId: "4C", day: "miercoles" as const, blockId: "b1", subjectId: "sub-rel", teacherId: "t-rel-2" },
    { id: "c4", courseId: "4D", day: "jueves" as const, blockId: "b4", subjectId: "sub-rel", teacherId: "t-rel-2" },
  ];
  assert.equal(
    getTeacherAssignedPedagogicalHours(testEntries, data.blocks, "t-rel-2"),
    7
  );

  const withinCap = {
    ...data,
    entries: testEntries,
    teachers: data.teachers.map((t) =>
      t.id === "t-rel-2"
        ? { ...t, chronologicalHours: 10, lectivasHours: undefined, piePedagogicalHours: 1 }
        : t
    ),
  };
  assert.equal(
    validateFullSchedule(withinCap).some(
      (v) => v.code === "TEACHER_OVER_CAPACITY" && v.teacherId === "t-rel-2"
    ),
    false,
    "7 aula + 1 PIE = 8 hrs ped. should fit within official MINEDUC max of 8 for 10h contract"
  );

  const overCap = {
    ...data,
    entries: testEntries,
    teachers: data.teachers.map((t) =>
      t.id === "t-rel-2"
        ? { ...t, chronologicalHours: 10, lectivasHours: 7, piePedagogicalHours: 2 }
        : t
    ),
  };
  const warnings = validateFullSchedule(overCap).filter(
    (v) => v.code === "TEACHER_OVER_CAPACITY" && v.teacherId === "t-rel-2"
  );
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].severity, "warning");
  assert.match(warnings[0].message, /9 hrs pedagógicas lectivas/);
  assert.match(warnings[0].message, /máximo oficial MINEDUC de 8 hrs/);

  // Storage preserves lectivasHours & piePedagogicalHours
  const normalized = normalizeSchoolData(overCap);
  assert.ok(normalized);
  const normTeacher = normalized.teachers.find((t) => t.id === "t-rel-2")!;
  assert.equal(normTeacher.chronologicalHours, 10);
  assert.equal(normTeacher.lectivasHours, 7);
  assert.equal(normTeacher.piePedagogicalHours, 2);
  const normBreakdown = getTeacherMineducHoursBreakdown(
    normTeacher,
    normalized.entries,
    normalized.blocks
  );
  assert.equal(normBreakdown.totalLectivasHours, 9);
  assert.equal(normBreakdown.exceedsMineducMax, true);
});

test("3º Medio D Atención de Párvulos matches official Plan de Estudio 2021, avoids workshop clashes with 4ºD, and migrates legacy caches cleanly", () => {
  assert.ok(getAllowedSpecialtiesForGrade(3).includes("atencion_parvulos"));

  const data = createInitialGuacoldaData();
  const course3D = data.courses.find((c) => c.id === "3D");
  assert.ok(course3D, "Expected 3º Medio D course");
  assert.equal(course3D.name, "3º Medio D");
  assert.equal(course3D.section, "D");
  assert.equal(course3D.grade, 3);
  assert.equal(course3D.specialty, "atencion_parvulos");
  assert.equal(course3D.room, "Sala 207");

  // Official Plan de Estudio 2021 (page 3): 20h General + 22h Especialidad = 42h
  const expectedHours: Record<string, number> = {
    "sub-len": 3,
    "sub-map": 2,
    "sub-ing": 2,
    "sub-mat": 3,
    "sub-ciu": 2,
    "sub-fil": 2,
    "sub-ccp": 2,
    "sub-efi": 2,
    "sub-rel": 1,
    "sub-ccu": 1,
    "sub-p3-mat": 6,
    "sub-p3-mus": 4,
    "sub-p3-fam": 2,
    "sub-p3-rec": 4,
    "sub-p3-sal": 4,
    "sub-tp-csm": 2,
  };
  const reqs3D = data.requirements.filter((r) => r.courseId === "3D");
  assert.equal(reqs3D.length, Object.keys(expectedHours).length);
  for (const [subjId, hrs] of Object.entries(expectedHours)) {
    const req = reqs3D.find((r) => r.subjectId === subjId);
    assert.ok(req, `Missing requirement ${subjId} for 3D`);
    assert.equal(req.weeklyHours, hrs, `Expected ${hrs}h for ${subjId} in 3D`);
  }

  // Sala Taller Párvulos exclusivity between 3D (sub-p3-mat) and 4D (sub-p4-act, sub-p4-hig)
  const workshopEntries3D = data.entries.filter(
    (e) => e.courseId === "3D" && e.subjectId === "sub-p3-mat"
  );
  const workshopEntries4D = data.entries.filter(
    (e) =>
      e.courseId === "4D" &&
      (e.subjectId === "sub-p4-act" || e.subjectId === "sub-p4-hig")
  );
  assert.ok(workshopEntries3D.length > 0);
  assert.ok(workshopEntries4D.length > 0);
  const slots4D = new Set(workshopEntries4D.map((e) => `${e.day}|${e.blockId}`));
  for (const entry3D of workshopEntries3D) {
    assert.equal(
      slots4D.has(`${entry3D.day}|${entry3D.blockId}`),
      false,
      `3ºD and 4ºD collided in Sala Taller Párvulos at ${entry3D.day} ${entry3D.blockId}`
    );
  }

  // Non-destructive migration from an existing 8-course snapshot
  const legacy8 = deleteCourseFromSchoolData(data, "3D");
  assert.ok(legacy8);
  assert.equal(legacy8.courses.length, 8);
  const migrated = migrateAddThirdYearParvulos(legacy8);
  assert.equal(migrated.changed, true);
  assert.equal(migrated.data.courses.length, 9);
  assert.equal(getCourseCoverageStats(migrated.data, "3D").percent, 100);
  // Running again is a no-op
  const secondPass = migrateAddThirdYearParvulos(migrated.data);
  assert.equal(secondPass.changed, false);

  // In-place rename migration from a legacy cached 3C Atención de Párvulos snapshot
  const legacyWith3C = {
    ...data,
    courses: data.courses.map((c) =>
      c.id === "3D" ? { ...c, id: "3C", name: "3º Medio C", section: "C" } : c
    ),
    teachers: data.teachers.map((t) => ({
      ...t,
      courseIds: t.courseIds.map((cid) => (cid === "3D" ? "3C" : cid)),
      homeroomCourseId: t.homeroomCourseId === "3D" ? "3C" : t.homeroomCourseId,
    })),
    requirements: data.requirements.map((r) =>
      r.courseId === "3D" ? { ...r, courseId: "3C" } : r
    ),
    entries: data.entries.map((e) =>
      e.courseId === "3D" ? { ...e, courseId: "3C" } : e
    ),
  };
  const renamed = migrateAddThirdYearParvulos(legacyWith3C);
  assert.equal(renamed.changed, true);
  assert.equal(renamed.data.courses.some((c) => c.id === "3C"), false);
  const renamedCourse = renamed.data.courses.find((c) => c.id === "3D");
  assert.ok(renamedCourse);
  assert.equal(renamedCourse.name, "3º Medio D");
  assert.equal(renamedCourse.section, "D");
  assert.equal(getCourseCoverageStats(renamed.data, "3D").percent, 100);
  assert.equal(
    renamed.data.teachers.find((t) => t.id === "t-par-2")?.homeroomCourseId,
    "3D"
  );
});

test("course section normalization and add/update handle 2°C, stale IDs, duplicates, and cascading ID renames", () => {
  // Sanitization of full labels and messy inputs
  assert.equal(normalizeCourseSection("c"), "C");
  assert.equal(normalizeCourseSection("2°C"), "C");
  assert.equal(normalizeCourseSection(" 2º c "), "C");
  assert.equal(normalizeCourseSection("2C"), "C");
  assert.equal(normalizeCourseSection("2º Medio C"), "C");
  assert.equal(normalizeCourseSection("2°"), "");
  assert.equal(normalizeCourseSection("---"), "");

  const seed = createInitialGuacoldaData();

  // Adding 2º Medio C with raw input "2°C" works cleanly with 42h official Plan General
  const added = addCourseToSchoolData(seed, {
    grade: 2,
    section: "2°C",
    specialty: "gastronomia_cocina", // ignored/forced to plan_general for 2º Medio
    room: "Sala 207",
  });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  assert.equal(added.course.id, "2C");
  assert.equal(added.course.name, "2º Medio C");
  assert.equal(added.course.section, "C");
  assert.equal(added.course.specialty, "plan_general");
  assert.equal(getCourseCoverageStats(added.data, "2C").totalRequired, 42);

  // Duplicate semantic (grade, section) rejected even with different formatting
  const dup = addCourseToSchoolData(added.data, {
    grade: 2,
    section: " c ",
    specialty: "plan_general",
    room: "Sala 208",
  });
  assert.equal(dup.ok, false);

  // Stale ghost ID scenario: another course still has id "2C" but was edited to 2º Medio B
  const withStaleGhostId = {
    ...seed,
    courses: [
      ...seed.courses,
      {
        id: "2C",
        name: "2º Medio B",
        grade: 2 as const,
        section: "B",
        specialty: "plan_general" as const,
        room: "Sala 206",
      },
    ],
  };
  const createdDespiteGhost = addCourseToSchoolData(withStaleGhostId, {
    grade: 2,
    section: "2°C",
    specialty: "plan_general",
    room: "Sala 207",
  });
  assert.equal(createdDespiteGhost.ok, true);
  if (!createdDespiteGhost.ok) return;
  assert.equal(createdDespiteGhost.course.name, "2º Medio C");
  assert.equal(createdDespiteGhost.course.id, "2C-2");

  // Editing ghost course syncs ID to "2B" and cascades across requirements, entries, and teachers
  const withGhostRefs = {
    ...withStaleGhostId,
    requirements: [
      ...withStaleGhostId.requirements,
      { courseId: "2C", subjectId: "sub-len", weeklyHours: 6 },
    ],
    entries: [
      ...withStaleGhostId.entries,
      {
        id: "ghost-entry",
        courseId: "2C",
        day: "lunes" as const,
        blockId: "b1",
        subjectId: "sub-len",
        teacherId: "t-len-1",
        room: "Sala 206",
      },
    ],
    teachers: withStaleGhostId.teachers.map((t) =>
      t.id === "t-len-1"
        ? { ...t, courseIds: [...t.courseIds, "2C"], homeroomCourseId: "2C" }
        : t
    ),
  };
  const editedGhost = updateCourseInSchoolData(withGhostRefs, {
    id: "2C",
    name: "2º Medio B",
    grade: 2,
    section: "B",
    specialty: "plan_general",
    room: "Sala 209",
  });
  assert.equal(editedGhost.ok, true);
  if (!editedGhost.ok) return;
  assert.equal(editedGhost.course.id, "2B");
  assert.ok(editedGhost.data.requirements.some((r) => r.courseId === "2B"));
  assert.ok(!editedGhost.data.requirements.some((r) => r.courseId === "2C"));
  const movedEntry = editedGhost.data.entries.find((e) => e.id === "ghost-entry");
  assert.equal(movedEntry?.courseId, "2B");
  assert.equal(movedEntry?.room, "Sala 209");
  const movedTeacher = editedGhost.data.teachers.find((t) => t.id === "t-len-1");
  assert.equal(movedTeacher?.homeroomCourseId, "2B");
  assert.ok(movedTeacher?.courseIds.includes("2B"));
  assert.ok(!movedTeacher?.courseIds.includes("2C"));

  // Now "2C" is free again for a fresh 2º Medio C
  const fresh2C = addCourseToSchoolData(editedGhost.data, {
    grade: 2,
    section: "C",
    specialty: "plan_general",
    room: "Sala 207",
  });
  assert.equal(fresh2C.ok, true);
  if (!fresh2C.ok) return;
  assert.equal(fresh2C.course.id, "2C");

  // Editing a course into an existing (grade, section) must fail
  const collideEdit = updateCourseInSchoolData(fresh2C.data, {
    ...fresh2C.course,
    grade: 2,
    section: "A",
  });
  assert.equal(collideEdit.ok, false);
});

test("normalizeSchoolData repairs malformed courses, deduplicates IDs/requirements, and migrateAddThirdYearParvulos avoids colliding with custom 3D", () => {
  const seed = createInitialGuacoldaData();

  const dirty = {
    ...seed,
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1, section: "A", specialty: "plan_general", room: "Sala 101" },
      { id: "1A", name: "", grade: 99, section: "2°C", specialty: "gastronomia_cocina", room: "" },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-len", weeklyHours: 6 },
      { courseId: "1A", subjectId: "sub-len", weeklyHours: 4 }, // duplicate
      { courseId: "ORPHAN", subjectId: "sub-len", weeklyHours: 2 },
    ],
    entries: [
      { id: "e-ok", courseId: "1A", day: "lunes", blockId: "b1", subjectId: "sub-len", teacherId: "t-len-1" },
      { id: "e-orphan", courseId: "ORPHAN", day: "lunes", blockId: "b2", subjectId: "sub-len", teacherId: "t-len-1" },
    ],
    teachers: [
      {
        ...seed.teachers[0],
        homeroomCourseId: "ORPHAN",
      },
    ],
  };

  const normalized = normalizeSchoolData(dirty);
  assert.ok(normalized);
  assert.equal(normalized.courses.length, 2);
  assert.notEqual(normalized.courses[0].id, normalized.courses[1].id);
  assert.equal(normalized.courses[1].grade, 1);
  assert.equal(normalized.courses[1].section, "C");
  assert.equal(normalized.courses[1].specialty, "plan_general");
  assert.equal(normalized.courses[1].room, "Sala 101");
  assert.equal(normalized.courses[1].name, "1º Medio C");
  assert.equal(normalized.requirements.length, 1);
  assert.equal(normalized.entries.length, 1);
  assert.equal(normalized.teachers[0].homeroomCourseId, null);

  // Pre-existing custom 3D of another specialty must not collide when adding 3º Medio Párvulos
  const withoutParv3 = deleteCourseFromSchoolData(seed, "3D")!;
  const withCustom3D = {
    ...withoutParv3,
    courses: [
      ...withoutParv3.courses,
      {
        id: "3D",
        name: "3º Medio D",
        grade: 3 as const,
        section: "D",
        specialty: "atencion_enfermeria" as const,
        room: "Sala 210",
      },
    ],
  };
  const migrated = migrateAddThirdYearParvulos(withCustom3D);
  assert.equal(migrated.changed, true);
  const ids = migrated.data.courses.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, "All course IDs must stay unique after migration");
  const parvCourse = migrated.data.courses.find(
    (c) => c.grade === 3 && c.specialty === "atencion_parvulos"
  );
  assert.ok(parvCourse);
  assert.notEqual(parvCourse.id, "3D");
  assert.equal(getCourseCoverageStats(migrated.data, parvCourse.id).totalRequired, 42);
});

test("sortCoursesByLevel orders courses by grade level and section letter in both directions", () => {
  const unordered = [
    { id: "1A", name: "1º Medio A", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
    { id: "2A", name: "2º Medio A", grade: 2 as const, section: "A", specialty: "plan_general" as const, room: "Sala 102" },
    { id: "3B", name: "3º Medio B", grade: 3 as const, section: "B", specialty: "gastronomia_cocina" as const, room: "Sala 201" },
    { id: "3C", name: "3º Medio C", grade: 3 as const, section: "C", specialty: "atencion_enfermeria" as const, room: "Sala 202" },
    { id: "4A", name: "4º Medio A", grade: 4 as const, section: "A", specialty: "administracion_rrhh" as const, room: "Sala 203" },
    { id: "4B", name: "4º Medio B", grade: 4 as const, section: "B", specialty: "gastronomia_cocina" as const, room: "Sala 204" },
    { id: "4C", name: "4º Medio C", grade: 4 as const, section: "C", specialty: "atencion_enfermeria" as const, room: "Sala 205" },
    { id: "4D", name: "4º Medio D", grade: 4 as const, section: "D", specialty: "atencion_parvulos" as const, room: "Sala 206" },
    { id: "1B", name: "1º Medio B", grade: 1 as const, section: "B", specialty: "plan_general" as const, room: "Sala 103" },
    { id: "1C", name: "1º Medio C", grade: 1 as const, section: "C", specialty: "plan_general" as const, room: "Sala 104" },
    { id: "2B", name: "2º Medio B", grade: 2 as const, section: "B", specialty: "plan_general" as const, room: "Sala 105" },
    { id: "2C", name: "2º Medio C", grade: 2 as const, section: "C", specialty: "plan_general" as const, room: "Sala 106" },
    { id: "3D", name: "3º Medio D", grade: 3 as const, section: "D", specialty: "atencion_parvulos" as const, room: "Sala 207" },
  ];

  assert.deepEqual(
    sortCoursesByLevel(unordered, "asc").map((c) => c.id),
    ["1A", "1B", "1C", "2A", "2B", "2C", "3B", "3C", "3D", "4A", "4B", "4C", "4D"]
  );
  assert.deepEqual(
    sortCoursesByLevel(unordered, "desc").map((c) => c.id),
    ["4A", "4B", "4C", "4D", "3B", "3C", "3D", "2A", "2B", "2C", "1A", "1B", "1C"]
  );
});

test("partitionClassBlocksForDay splits morning and afternoon dynamically beyond 3 blocks based on lunch and day enablement", () => {
  const seed = createInitialGuacoldaData();
  const extendedBlocks = [
    ...seed.blocks.slice(0, 6),
    {
      id: "b-prelunch",
      label: "Bloque 4B",
      startTime: "13:00",
      endTime: "13:40",
      kind: "class" as const,
      pedagogicalHours: 1,
      order: 6.5,
    },
    ...seed.blocks.slice(6),
    {
      id: "b7",
      label: "Bloque 7",
      startTime: "17:30",
      endTime: "18:10",
      kind: "class" as const,
      pedagogicalHours: 1,
      order: 10,
    },
    {
      id: "b8",
      label: "Bloque 8",
      startTime: "18:15",
      endTime: "18:55",
      kind: "class" as const,
      pedagogicalHours: 1,
      order: 11,
      daySchedules: {
        lunes: { startTime: "18:15", endTime: "18:55", enabled: true },
        martes: { startTime: "18:15", endTime: "18:55", enabled: false },
      },
    },
  ];

  const monday = partitionClassBlocksForDay(extendedBlocks, "lunes");
  assert.deepEqual(
    monday.morning.map((b) => b.id),
    ["b1", "b2", "b3", "b4", "b-prelunch"]
  );
  assert.deepEqual(
    monday.afternoon.map((b) => b.id),
    ["b5", "b6", "b7", "b8"]
  );
  assert.equal(monday.all.length, 9);

  const tuesday = partitionClassBlocksForDay(extendedBlocks, "martes");
  assert.equal(
    tuesday.all.some((b) => b.id === "b8"),
    false,
    "Disabled Tuesday block must be excluded from Tuesday partition"
  );
  assert.deepEqual(
    tuesday.afternoon.map((b) => b.id),
    ["b5", "b6", "b7"]
  );
});

test("syncTeachersAvailabilityWithBlocks activates new blocks only on days where teacher already has attendance", () => {
  const seed = createInitialGuacoldaData();
  const baseTeacher = seed.teachers[0];
  const partialTeacher = {
    ...baseTeacher,
    id: "t-partial",
    availability: {
      lunes: ["b1", "b2", "b3"],
      martes: ["b1"],
      miercoles: [],
      jueves: ["b5", "b6"],
      viernes: [],
    },
  };

  const nextBlocks = [
    ...seed.blocks,
    {
      id: "b7",
      label: "Bloque 7",
      startTime: "17:30",
      endTime: "18:10",
      kind: "class" as const,
      pedagogicalHours: 1,
      order: 10,
      daySchedules: {
        lunes: { startTime: "17:30", endTime: "18:10", enabled: true },
        martes: { startTime: "17:30", endTime: "18:10", enabled: false },
        miercoles: { startTime: "17:30", endTime: "18:10", enabled: true },
        jueves: { startTime: "17:30", endTime: "18:10", enabled: true },
        viernes: { startTime: "17:30", endTime: "18:10", enabled: true },
      },
    },
  ];

  const [synced] = syncTeachersAvailabilityWithBlocks(seed.blocks, nextBlocks, [
    partialTeacher,
  ]);
  assert.deepEqual(synced.availability.lunes, ["b1", "b2", "b3", "b7"]);
  assert.deepEqual(
    synced.availability.martes,
    ["b1"],
    "New block disabled on martes must not be added on martes"
  );
  assert.deepEqual(
    synced.availability.miercoles,
    [],
    "Teacher with no Wednesday attendance must remain empty on Wednesday"
  );
  assert.deepEqual(synced.availability.jueves, ["b5", "b6", "b7"]);
  assert.deepEqual(synced.availability.viernes, []);
});

test("buildGuacoldaWeeklyScheduleBlocks supports independent per-day sequences, lunch placement, and preserves per-day order on normalization", () => {
  const blocks = buildGuacoldaWeeklyScheduleBlocks();

  assert.equal(hasDifferentDayBlockOrders(blocks), true);

  // Lunes starts 09:55: B1, R1, B2, Almuerzo, B3, R3, B4
  const lun = getSortedBlocksForDay(blocks, "lunes");
  assert.equal(lun[0].startTime, "09:55");
  assert.deepEqual(
    lun.map((b) => b.id),
    ["b1", "r1", "b2", "alm", "b3", "r3", "b4"]
  );
  const lunPart = partitionClassBlocksForDay(blocks, "lunes");
  assert.deepEqual(lunPart.morning.map((b) => b.id), ["b1", "b2"]);
  assert.deepEqual(lunPart.afternoon.map((b) => b.id), ["b3", "b4"]);

  // Martes & Miércoles start 08:15: B1, R1, B2, R2, B3, Almuerzo, B4, R3, B5
  for (const day of ["martes", "miercoles"] as const) {
    const dayBlocks = getSortedBlocksForDay(blocks, day);
    assert.equal(dayBlocks[0].startTime, "08:15");
    assert.deepEqual(
      dayBlocks.map((b) => b.id),
      ["b1", "r1", "b2", "r2", "b3", "alm", "b4", "r3", "b5"]
    );
    const part = partitionClassBlocksForDay(blocks, day);
    assert.deepEqual(part.morning.map((b) => b.id), ["b1", "b2", "b3"]);
    assert.deepEqual(part.afternoon.map((b) => b.id), ["b4", "b5"]);
  }

  // Jueves starts 08:15: B1, R1, B2, R2, B3, Almuerzo, B4
  const jue = getSortedBlocksForDay(blocks, "jueves");
  assert.equal(jue[0].startTime, "08:15");
  assert.deepEqual(
    jue.map((b) => b.id),
    ["b1", "r1", "b2", "r2", "b3", "alm", "b4"]
  );
  const juePart = partitionClassBlocksForDay(blocks, "jueves");
  assert.deepEqual(juePart.morning.map((b) => b.id), ["b1", "b2", "b3"]);
  assert.deepEqual(juePart.afternoon.map((b) => b.id), ["b4"]);

  // Viernes starts 08:15: B1, R1, B2, R2, B3 (no lunch, no B4/B5)
  const vie = getSortedBlocksForDay(blocks, "viernes");
  assert.equal(vie[0].startTime, "08:15");
  assert.deepEqual(
    vie.map((b) => b.id),
    ["b1", "r1", "b2", "r2", "b3"]
  );
  const viePart = partitionClassBlocksForDay(blocks, "viernes");
  assert.deepEqual(viePart.morning.map((b) => b.id), ["b1", "b2", "b3"]);
  assert.deepEqual(viePart.afternoon.map((b) => b.id), []);

  // Editing Friday leaves Monday–Thursday untouched
  const edited = blocks.map((b) =>
    b.id === "b3"
      ? updateBlockDaySchedule(b, "viernes", { startTime: "11:30", endTime: "12:50" })
      : b
  );
  assert.equal(getBlockScheduleForDay(edited.find((b) => b.id === "b3")!, "viernes").startTime, "11:30");
  assert.equal(getBlockScheduleForDay(edited.find((b) => b.id === "b3")!, "lunes").startTime, "13:35");
  assert.equal(getBlockScheduleForDay(edited.find((b) => b.id === "b3")!, "jueves").startTime, "11:25");

  // Normalization preserves per-day order
  const seed = createInitialGuacoldaData();
  const normalized = normalizeSchoolData({ ...seed, blocks: edited });
  assert.ok(normalized);
  const normAlm = normalized.blocks.find((b) => b.id === "alm")!;
  assert.equal(getBlockOrderForDay(normAlm, "lunes"), 4);
  assert.equal(getBlockOrderForDay(normAlm, "martes"), 6);
});

test("getTeacherScheduledBreakMinutes honors per-day block order and hasDifferentDayBlockOrders checks all day pairs", () => {
  const blocks = buildGuacoldaWeeklyScheduleBlocks();
  // Lunes order: b1, r1, b2, alm, b3, r3, b4
  // Martes order: b1, r1, b2, r2, b3, alm, b4, r3, b5
  const r2Mar = getBlockScheduleForDay(blocks.find((b) => b.id === "r2")!, "martes");
  const r3Lun = getBlockScheduleForDay(blocks.find((b) => b.id === "r3")!, "lunes");
  const expectedR2Mar =
    parseTimeToMinutes(r2Mar.endTime)! - parseTimeToMinutes(r2Mar.startTime)!;
  const expectedR3Lun =
    parseTimeToMinutes(r3Lun.endTime)! - parseTimeToMinutes(r3Lun.startTime)!;

  const entries = [
    // On Lunes: b2 -> alm -> b3 (no recess between b2 and b3!)
    { id: "l1", courseId: "3A", day: "lunes" as const, blockId: "b2", subjectId: "s1", teacherId: "t1" },
    { id: "l2", courseId: "3A", day: "lunes" as const, blockId: "b3", subjectId: "s1", teacherId: "t1" },
    // On Lunes: b3 -> r3 -> b4 (should include r3!)
    { id: "l3", courseId: "3A", day: "lunes" as const, blockId: "b4", subjectId: "s1", teacherId: "t1" },
    // On Martes: b2 -> r2 -> b3 (should include r2, NOT r3!)
    { id: "m1", courseId: "3A", day: "martes" as const, blockId: "b2", subjectId: "s1", teacherId: "t1" },
    { id: "m2", courseId: "3A", day: "martes" as const, blockId: "b3", subjectId: "s1", teacherId: "t1" },
  ];

  const calc = getTeacherScheduledBreakMinutes(entries, blocks, "t1");
  assert.equal(calc.byDay.lunes, expectedR3Lun);
  assert.equal(calc.byDay.martes, expectedR2Mar);
  assert.equal(calc.totalMinutes, expectedR3Lun + expectedR2Mar);

  // Pairwise order check: disable b1 on Lunes, swap b1 & b2 only on Miercoles
  const base = createInitialGuacoldaData().blocks.slice(0, 3); // b1, r1, b2
  const mutated = base.map((b) => {
    if (b.id === "b1") {
      return {
        ...b,
        daySchedules: {
          lunes: { startTime: b.startTime, endTime: b.endTime, enabled: false, order: 1 },
          martes: { startTime: b.startTime, endTime: b.endTime, enabled: true, order: 1 },
          miercoles: { startTime: b.startTime, endTime: b.endTime, enabled: true, order: 3 },
        },
      };
    }
    if (b.id === "b2") {
      return {
        ...b,
        daySchedules: {
          lunes: { startTime: b.startTime, endTime: b.endTime, enabled: true, order: 3 },
          martes: { startTime: b.startTime, endTime: b.endTime, enabled: true, order: 3 },
          miercoles: { startTime: b.startTime, endTime: b.endTime, enabled: true, order: 1 },
        },
      };
    }
    return b;
  });
  assert.equal(hasDifferentDayBlockOrders(mutated), true);
});

test("autoGenerateSchedule groups 5h subject into consecutive 2+2+1 pairs when only 1-hour blocks exist", () => {
  const days = ["lunes", "martes", "miercoles", "jueves", "viernes"] as const;
  const oneHourBlocks = [
    { id: "h1", order: 1, label: "H1", kind: "class" as const, startTime: "08:15", endTime: "09:00", pedagogicalHours: 1 },
    { id: "h2", order: 2, label: "H2", kind: "class" as const, startTime: "09:00", endTime: "09:45", pedagogicalHours: 1 },
    { id: "h3", order: 3, label: "H3", kind: "class" as const, startTime: "10:00", endTime: "10:45", pedagogicalHours: 1 },
    { id: "h4", order: 4, label: "H4", kind: "class" as const, startTime: "10:45", endTime: "11:30", pedagogicalHours: 1 },
  ];
  const fullAvail = Object.fromEntries(days.map((d) => [d, oneHourBlocks.map((b) => b.id)])) as Record<(typeof days)[number], string[]>;

  const syntheticData = {
    institutionName: "Test School",
    commune: "Cholchol",
    academicYear: 2026,
    blocks: oneHourBlocks,
    courses: [
      { id: "1A", name: "1ºA", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
    ],
    subjects: [
      {
        id: "sub-mat",
        name: "Matemática",
        code: "MAT",
        planTypes: ["plan_general" as const],
        accentColor: "#2563EB",
      },
    ],
    teachers: [
      {
        id: "t-mat",
        name: "Prof. Mat",
        email: "mat@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-mat"],
        courseIds: ["1A"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 30,
        availability: fullAvail,
      },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-mat", weeklyHours: 5, preferredTeacherId: "t-mat" },
    ],
    entries: [],
  };

  const result = autoGenerateSchedule(syntheticData);
  const matEntries = result.entries.filter((e) => e.subjectId === "sub-mat");
  assert.equal(matEntries.length, 5);

  const byDay = new Map<string, string[]>();
  for (const e of matEntries) {
    byDay.set(e.day, [...(byDay.get(e.day) ?? []), e.blockId]);
  }
  const counts = Array.from(byDay.values())
    .map((arr) => arr.length)
    .sort((a, b) => b - a);
  assert.deepEqual(counts, [2, 2, 1], `Expected 2+2+1 grouping, got ${counts.join("+")}`);

  for (const [day, blockIds] of byDay.entries()) {
    if (blockIds.length === 2) {
      assert.equal(
        areBlocksConsecutiveOnDay(oneHourBlocks, day as (typeof days)[number], blockIds),
        true,
        `Expected consecutive 1h pair on ${day}, got ${blockIds.join(",")}`
      );
    }
  }
});

test("dual-division Artes auto-schedules simultaneously in distinct rooms and rejects same teacher, same room, or secondary teacher clash", () => {
  const days = ["lunes", "martes", "miercoles", "jueves", "viernes"] as const;
  const blocks = [
    { id: "b1", order: 1, label: "B1", kind: "class" as const, startTime: "08:15", endTime: "09:45", pedagogicalHours: 2 },
    { id: "b2", order: 2, label: "B2", kind: "class" as const, startTime: "10:00", endTime: "11:30", pedagogicalHours: 2 },
  ];
  const fullAvail = Object.fromEntries(days.map((d) => [d, ["b1", "b2"]])) as Record<(typeof days)[number], string[]>;

  const artData = {
    institutionName: "Test School",
    commune: "Cholchol",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "1A", name: "1ºA", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
      { id: "1B", name: "1ºB", grade: 1 as const, section: "B", specialty: "plan_general" as const, room: "Sala 102" },
    ],
    subjects: [
      {
        id: "sub-art",
        name: "Artes",
        code: "ART",
        planTypes: ["plan_general" as const],
        accentColor: "#9333EA",
        isDualDivision: true,
        divisionLabels: ["Artes Visuales", "Música"] as [string, string],
      },
    ],
    teachers: [
      {
        id: "t-vis",
        name: "Prof. Visuales",
        email: "vis@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-art"],
        courseIds: ["1A"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 20,
        availability: fullAvail,
      },
      {
        id: "t-mus",
        name: "Prof. Música",
        email: "mus@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-art"],
        courseIds: ["1A", "1B"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 20,
        availability: fullAvail,
      },
    ],
    requirements: [
      {
        courseId: "1A",
        subjectId: "sub-art",
        weeklyHours: 2,
        preferredTeacherId: "t-vis",
        secondaryTeacherId: "t-mus",
        room: "Sala Artes",
        secondaryRoom: "Sala Música",
      },
    ],
    entries: [],
  };

  // Auto-generate assigns both teachers and rooms on one simultaneous entry
  const generated = autoGenerateSchedule(artData);
  const artEntries = generated.entries.filter((e) => e.subjectId === "sub-art");
  assert.equal(artEntries.length, 1);
  assert.equal(artEntries[0].teacherId, "t-vis");
  assert.equal(artEntries[0].secondaryTeacherId, "t-mus");
  assert.equal(artEntries[0].room, "Sala Artes");
  assert.equal(artEntries[0].secondaryRoom, "Sala Música");

  // Same teacher for both divisions -> DUAL_DIVISION_SAME_TEACHER
  const sameTeacherV = validateAssignment(artData, {
    courseId: "1A",
    day: "lunes",
    blockId: "b1",
    subjectId: "sub-art",
    teacherId: "t-vis",
    secondaryTeacherId: "t-vis",
    room: "Sala Artes",
    secondaryRoom: "Sala Música",
  });
  assert.ok(sameTeacherV.some((v) => v.code === "DUAL_DIVISION_SAME_TEACHER"));

  // Same room for both divisions -> DUAL_DIVISION_SAME_ROOM
  const sameRoomV = validateAssignment(artData, {
    courseId: "1A",
    day: "lunes",
    blockId: "b1",
    subjectId: "sub-art",
    teacherId: "t-vis",
    secondaryTeacherId: "t-mus",
    room: "Sala Artes",
    secondaryRoom: "Sala Artes",
  });
  assert.ok(sameRoomV.some((v) => v.code === "DUAL_DIVISION_SAME_ROOM"));

  // Secondary teacher clash in another course -> SECONDARY_TEACHER_CLASH
  const clashData = {
    ...artData,
    entries: [
      {
        id: "other",
        courseId: "1B",
        day: "lunes" as const,
        blockId: "b1",
        subjectId: "sub-art",
        teacherId: "t-mus",
        room: "Sala 102",
      },
    ],
  };
  const clashV = validateAssignment(clashData, {
    courseId: "1A",
    day: "lunes",
    blockId: "b1",
    subjectId: "sub-art",
    teacherId: "t-vis",
    secondaryTeacherId: "t-mus",
    room: "Sala Artes",
    secondaryRoom: "Sala Música",
  });
  assert.ok(clashV.some((v) => v.code === "SECONDARY_TEACHER_CLASH"));
});

test("teacher.subjectDivisions is sanitized on normalize and autoGenerateSchedule pairs Artes Visuales (0) and Música (1) teachers automatically", () => {
  const days = ["lunes", "martes", "miercoles", "jueves", "viernes"] as const;
  const blocks = [
    { id: "b1", order: 1, label: "B1", kind: "class" as const, startTime: "08:15", endTime: "09:45", pedagogicalHours: 2 },
  ];
  const fullAvail = Object.fromEntries(days.map((d) => [d, ["b1"]])) as Record<(typeof days)[number], string[]>;

  const rawData = {
    institutionName: "Test School",
    commune: "Cholchol",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "1A", name: "1ºA", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
    ],
    subjects: [
      {
        id: "sub-art",
        name: "Artes",
        code: "ART",
        planTypes: ["plan_general" as const],
        accentColor: "#9333EA",
        isDualDivision: true,
        divisionLabels: ["Artes Visuales", "Música"] as [string, string],
      },
    ],
    teachers: [
      {
        id: "t-mus",
        name: "Prof. Música",
        email: "mus@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-art"],
        subjectDivisions: { "sub-art": 1 as const, "sub-ghost": 0 as const },
        courseIds: ["1A"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 20,
        availability: fullAvail,
      },
      {
        id: "t-vis",
        name: "Prof. Visuales",
        email: "vis@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-art"],
        subjectDivisions: { "sub-art": 0 as const, "sub-bad": 2 as never },
        courseIds: ["1A"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 20,
        availability: fullAvail,
      },
      {
        id: "t-invalid",
        name: "Prof. Inválido",
        email: "inv@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-art"],
        subjectDivisions: { "sub-art": 99 as never },
        courseIds: [],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 20,
        availability: fullAvail,
      },
    ],
    requirements: [
      {
        courseId: "1A",
        subjectId: "sub-art",
        weeklyHours: 2,
        room: "Sala Artes",
        secondaryRoom: "Sala Música",
      },
    ],
    entries: [],
  };

  const normalized = normalizeSchoolData(rawData);
  assert.ok(normalized);
  assert.deepEqual(normalized.teachers.find((t) => t.id === "t-mus")?.subjectDivisions, { "sub-art": 1 });
  assert.deepEqual(normalized.teachers.find((t) => t.id === "t-vis")?.subjectDivisions, { "sub-art": 0 });
  assert.equal(normalized.teachers.find((t) => t.id === "t-invalid")?.subjectDivisions, undefined);

  // Even though t-mus appears before t-vis, autoGenerateSchedule must pick t-vis (0) as primary and t-mus (1) as secondary
  const generated = autoGenerateSchedule(normalized);
  assert.equal(generated.unplacedCount, 0);
  const artEntries = generated.entries.filter((e) => e.subjectId === "sub-art");
  assert.equal(artEntries.length, 1);
  assert.equal(artEntries[0].teacherId, "t-vis");
  assert.equal(artEntries[0].secondaryTeacherId, "t-mus");
});

test("1-hour block grouping and validation never split a subject across a recess (recreo)", () => {
  const days = ["lunes", "martes", "miercoles", "jueves", "viernes"] as const;
  const mondayBlocks = [
    { id: "h1", order: 1, label: "H1", kind: "class" as const, startTime: "09:55", endTime: "10:35", pedagogicalHours: 1 },
    { id: "h2", order: 2, label: "H2", kind: "class" as const, startTime: "10:35", endTime: "11:15", pedagogicalHours: 1 },
    { id: "r1", order: 3, label: "Recreo", kind: "break" as const, startTime: "11:15", endTime: "11:25", pedagogicalHours: 0 },
    { id: "h3", order: 4, label: "H3", kind: "class" as const, startTime: "11:25", endTime: "12:05", pedagogicalHours: 1 },
    { id: "h4", order: 5, label: "H4", kind: "class" as const, startTime: "12:05", endTime: "12:45", pedagogicalHours: 1 },
    { id: "alm", order: 6, label: "Almuerzo", kind: "lunch" as const, startTime: "12:45", endTime: "13:35", pedagogicalHours: 0 },
  ];
  const mondayOnlyAvail = {
    lunes: ["h1", "h2", "h3", "h4"],
    martes: [],
    miercoles: [],
    jueves: [],
    viernes: [],
  };

  assert.equal(areBlocksConsecutiveOnDay(mondayBlocks, "lunes", ["h1", "h2"], { breakOnRecess: true }), true);
  assert.equal(areBlocksConsecutiveOnDay(mondayBlocks, "lunes", ["h3", "h4"], { breakOnRecess: true }), true);
  assert.equal(areBlocksConsecutiveOnDay(mondayBlocks, "lunes", ["h2", "h3"], { breakOnRecess: true }), false);

  const schoolData = {
    institutionName: "Test School",
    commune: "Cholchol",
    academicYear: 2026,
    blocks: mondayBlocks,
    courses: [
      { id: "1A", name: "1ºA", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
    ],
    subjects: [
      { id: "sub-efi", name: "Educación Física", code: "EFI", planTypes: ["plan_general" as const], accentColor: "#0D9488" },
      { id: "sub-art", name: "Artes", code: "ART", planTypes: ["plan_general" as const], accentColor: "#BE123C", isDualDivision: true, divisionLabels: ["Artes Visuales", "Música"] as [string, string] },
      { id: "sub-map", name: "Lengua Mapuche", code: "MAP", planTypes: ["plan_general" as const], accentColor: "#0F766E" },
    ],
    teachers: [
      { id: "t-efi", name: "Prof. EFI", email: "efi@test.cl", role: "asignatura" as const, subjectIds: ["sub-efi"], courseIds: ["1A"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 20, availability: mondayOnlyAvail },
      { id: "t-vis", name: "Prof. Visuales", email: "vis@test.cl", role: "asignatura" as const, subjectIds: ["sub-art"], subjectDivisions: { "sub-art": 0 as const }, courseIds: ["1A"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 20, availability: mondayOnlyAvail },
      { id: "t-mus", name: "Prof. Música", email: "mus@test.cl", role: "asignatura" as const, subjectIds: ["sub-art"], subjectDivisions: { "sub-art": 1 as const }, courseIds: ["1A"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 20, availability: mondayOnlyAvail },
      { id: "t-map", name: "Prof. MAP", email: "map@test.cl", role: "asignatura" as const, subjectIds: ["sub-map"], courseIds: ["1A"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 20, availability: mondayOnlyAvail },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-efi", weeklyHours: 1, preferredTeacherId: "t-efi" },
      { courseId: "1A", subjectId: "sub-art", weeklyHours: 2, preferredTeacherId: "t-vis", secondaryTeacherId: "t-mus", room: "Sala 101", secondaryRoom: "Sala de Música" },
      { courseId: "1A", subjectId: "sub-map", weeklyHours: 1, preferredTeacherId: "t-map" },
    ],
    entries: [],
  };

  // Manual assignment splitting Artes across recess (h2 + r1 + h3) must be rejected
  const splitCheck = validateAssignment(
    {
      ...schoolData,
      entries: [
        { id: "a1", courseId: "1A", day: "lunes", blockId: "h2", subjectId: "sub-art", teacherId: "t-vis", secondaryTeacherId: "t-mus", room: "Sala 101", secondaryRoom: "Sala de Música" },
      ],
    },
    {
      courseId: "1A",
      day: "lunes",
      blockId: "h3",
      subjectId: "sub-art",
      teacherId: "t-vis",
      secondaryTeacherId: "t-mus",
      room: "Sala 101",
      secondaryRoom: "Sala de Música",
    }
  );
  assert.ok(splitCheck.some((v) => v.code === "SAME_SUBJECT_SAME_DAY" && /recreo/i.test(v.message)));

  // Auto-generation must place both hours of Artes together either [h1, h2] or [h3, h4]
  const generated = autoGenerateSchedule(schoolData);
  assert.equal(generated.unplacedCount, 0);
  const artIds = generated.entries
    .filter((e) => e.subjectId === "sub-art")
    .map((e) => e.blockId)
    .sort();
  assert.ok(
    (artIds[0] === "h1" && artIds[1] === "h2") ||
      (artIds[0] === "h3" && artIds[1] === "h4"),
    `Expected Artes grouped before or after recess, got ${artIds.join(",")}`
  );
  // Suppress unused variable lint notice for days
  assert.equal(days.length, 5);
});

test("legacy sub-cco (Consejo de curso/Orientación) migrates cleanly into separate 1h sub-ccu and 1h sub-ori taught by Profesor Jefe", () => {
  const seed = createInitialGuacoldaData();
  const customMondayBlocks = seed.blocks.map((b) =>
    b.id === "b1"
      ? updateBlockDaySchedule(b, "lunes", { startTime: "09:55", endTime: "10:35", enabled: true })
      : b
  );
  const legacyPayload = {
    ...seed,
    blocks: customMondayBlocks,
    subjects: [
      ...seed.subjects.filter((s) => s.id !== "sub-ori"),
      {
        id: "sub-cco",
        code: "CCO",
        name: "Consejo de curso/Orientación",
        planTypes: ["jefatura" as const],
        jefaturaKind: "consejo_y_orientacion" as const,
        accentColor: "#475569",
      },
    ],
    teachers: seed.teachers.map((t) =>
      t.id === "t-len-1"
        ? { ...t, subjectIds: ["sub-len", "sub-cco"] }
        : t
    ),
    requirements: [
      ...seed.requirements.filter(
        (r) => !(r.courseId === "1A" && (r.subjectId === "sub-ccu" || r.subjectId === "sub-ori"))
      ),
      { courseId: "1A", subjectId: "sub-cco", weeklyHours: 2, preferredTeacherId: "t-len-1" },
    ],
    entries: [
      { id: "leg-1", courseId: "1A", day: "lunes" as const, blockId: "b4", subjectId: "sub-cco", teacherId: "t-len-1" },
      { id: "leg-2", courseId: "1A", day: "martes" as const, blockId: "b4", subjectId: "sub-cco", teacherId: "t-len-1" },
    ],
  };

  const normalized = normalizeSchoolData(legacyPayload);
  assert.ok(normalized);

  // Bell-schedule block hours stay untouched
  const normB1 = normalized.blocks.find((b) => b.id === "b1")!;
  assert.equal(getBlockScheduleForDay(normB1, "lunes").startTime, "09:55");

  // sub-cco removed, sub-ccu & sub-ori exist
  assert.equal(normalized.subjects.some((s) => s.id === "sub-cco"), false);
  assert.ok(normalized.subjects.some((s) => s.id === "sub-ccu" && s.jefaturaKind === "consejo_curso"));
  assert.ok(normalized.subjects.some((s) => s.id === "sub-ori" && s.jefaturaKind === "orientacion"));

  // Homeroom teacher has both subjects
  const homeroom = normalized.teachers.find((t) => t.id === "t-len-1")!;
  assert.ok(homeroom.subjectIds.includes("sub-ccu"));
  assert.ok(homeroom.subjectIds.includes("sub-ori"));
  assert.equal(homeroom.subjectIds.includes("sub-cco"), false);

  // 1A requirements split into 1h Consejo de curso + 1h Orientación with Profesor Jefe
  const ccuReq = normalized.requirements.find((r) => r.courseId === "1A" && r.subjectId === "sub-ccu");
  const oriReq = normalized.requirements.find((r) => r.courseId === "1A" && r.subjectId === "sub-ori");
  assert.equal(ccuReq?.weeklyHours, 1);
  assert.equal(ccuReq?.preferredTeacherId, "t-len-1");
  assert.equal(oriReq?.weeklyHours, 1);
  assert.equal(oriReq?.preferredTeacherId, "t-len-1");

  // Two existing 1h entries map cleanly to sub-ccu and sub-ori
  assert.equal(normalized.entries.find((e) => e.id === "leg-1")?.subjectId, "sub-ccu");
  assert.equal(normalized.entries.find((e) => e.id === "leg-2")?.subjectId, "sub-ori");

  // autoGenerateSchedule places both for 1A & 2A with homeroom teachers and 0 errors
  const regen = autoGenerateSchedule({ ...normalized, entries: [] });
  assert.equal(regen.unplacedCount, 0);
  const errors = validateFullSchedule({ ...normalized, entries: regen.entries }).filter((v) => v.severity === "error");
  assert.equal(errors.length, 0);
  assert.equal(regen.entries.find((e) => e.courseId === "1A" && e.subjectId === "sub-ccu")?.teacherId, "t-len-1");
  assert.equal(regen.entries.find((e) => e.courseId === "1A" && e.subjectId === "sub-ori")?.teacherId, "t-len-1");
  assert.equal(regen.entries.find((e) => e.courseId === "2A" && e.subjectId === "sub-ccu")?.teacherId, "t-mat-1");
  assert.equal(regen.entries.find((e) => e.courseId === "2A" && e.subjectId === "sub-ori")?.teacherId, "t-mat-1");

  // For 1º and 2º Medio, Consejo de curso and Orientación must either be on
  // different days OR consecutively on the same day without recess/lunch in between.
  for (const cid of ["1A", "2A"] as const) {
    const ccu = regen.entries.find((e) => e.courseId === cid && e.subjectId === "sub-ccu")!;
    const ori = regen.entries.find((e) => e.courseId === cid && e.subjectId === "sub-ori")!;
    assert.ok(ccu && ori);
    if (ccu.day === ori.day) {
      assert.equal(
        areBlocksConsecutiveOnDay(normalized.blocks, ccu.day, [ccu.blockId, ori.blockId], {
          breakOnRecess: true,
        }),
        true,
        `${cid} same-day Consejo de curso and Orientación must be consecutive without recess/lunch`
      );
    }
  }

  // Test explicit 1h-block schedule with recess & lunch for the 2 allowed options
  const dayBlocks = [
    { id: "h1", order: 1, label: "H1", kind: "class" as const, startTime: "08:15", endTime: "08:55", pedagogicalHours: 1 },
    { id: "h2", order: 2, label: "H2", kind: "class" as const, startTime: "08:55", endTime: "09:35", pedagogicalHours: 1 },
    { id: "r1", order: 3, label: "Recreo", kind: "break" as const, startTime: "09:35", endTime: "09:50", pedagogicalHours: 0 },
    { id: "h3", order: 4, label: "H3", kind: "class" as const, startTime: "09:50", endTime: "10:30", pedagogicalHours: 1 },
    { id: "lu", order: 5, label: "Almuerzo", kind: "lunch" as const, startTime: "10:30", endTime: "11:15", pedagogicalHours: 0 },
    { id: "h4", order: 6, label: "H4", kind: "class" as const, startTime: "11:15", endTime: "11:55", pedagogicalHours: 1 },
  ];
  const ruleData = {
    ...normalized,
    blocks: dayBlocks,
    teachers: normalized.teachers.map((t) =>
      t.id === "t-len-1"
        ? {
            ...t,
            availability: {
              lunes: ["h1", "h2", "h3", "h4"],
              martes: ["h1", "h2", "h3", "h4"],
              miercoles: ["h1", "h2", "h3", "h4"],
              jueves: ["h1", "h2", "h3", "h4"],
              viernes: ["h1", "h2", "h3", "h4"],
            },
          }
        : t
    ),
  };

  // Option 1 (valid): same day, consecutive with NO recess/lunch in between (h1 + h2)
  const adjacentOk = validateAssignment(
    {
      ...ruleData,
      entries: [
        { id: "c1", courseId: "1A", day: "miercoles", blockId: "h1", subjectId: "sub-ccu", teacherId: "t-len-1" },
      ],
    },
    { courseId: "1A", day: "miercoles", blockId: "h2", subjectId: "sub-ori", teacherId: "t-len-1" }
  );
  assert.equal(
    adjacentOk.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    false,
    "Adjacent recess/lunch-free Consejo de curso + Orientación should be allowed for 1º Medio"
  );

  // Invalid: same day, separated by recess (h2 + h3)
  const recessSplit = validateAssignment(
    {
      ...ruleData,
      entries: [
        { id: "c1", courseId: "1A", day: "miercoles", blockId: "h2", subjectId: "sub-ccu", teacherId: "t-len-1" },
      ],
    },
    { courseId: "1A", day: "miercoles", blockId: "h3", subjectId: "sub-ori", teacherId: "t-len-1" }
  );
  assert.ok(
    recessSplit.some(
      (v) => v.code === "HOMEROOM_CONSEJO_CONFLICT" && /seguidas/i.test(v.message)
    ),
    "Should reject Consejo de curso and Orientación separated by a recess"
  );

  // Invalid: same day, separated by lunch (h3 + h4)
  const lunchSplit = validateAssignment(
    {
      ...ruleData,
      entries: [
        { id: "c1", courseId: "1A", day: "miercoles", blockId: "h3", subjectId: "sub-ccu", teacherId: "t-len-1" },
      ],
    },
    { courseId: "1A", day: "miercoles", blockId: "h4", subjectId: "sub-ori", teacherId: "t-len-1" }
  );
  assert.ok(
    lunchSplit.some(
      (v) => v.code === "HOMEROOM_CONSEJO_CONFLICT" && /almuerzo/i.test(v.message)
    ),
    "Should reject Consejo de curso and Orientación separated by lunch"
  );

  // Option 2 (valid): different days
  const differentDayOk = validateAssignment(
    {
      ...ruleData,
      entries: [
        { id: "c1", courseId: "1A", day: "miercoles", blockId: "h1", subjectId: "sub-ccu", teacherId: "t-len-1" },
      ],
    },
    { courseId: "1A", day: "jueves", blockId: "h3", subjectId: "sub-ori", teacherId: "t-len-1" }
  );
  assert.equal(
    differentDayOk.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    false,
    "Different-day Consejo de curso and Orientación should be allowed"
  );
});

test("diagnoseMissingScheduleHours identifies why hours remain unplaced and returns concrete Spanish suggestions", () => {
  const mondayBlocks = [
    { id: "h1", order: 1, label: "H1", kind: "class" as const, startTime: "09:55", endTime: "10:35", pedagogicalHours: 1 },
    { id: "h2", order: 2, label: "H2", kind: "class" as const, startTime: "10:35", endTime: "11:15", pedagogicalHours: 1 },
    { id: "r1", order: 3, label: "Recreo", kind: "break" as const, startTime: "11:15", endTime: "11:25", pedagogicalHours: 0 },
    { id: "h3", order: 4, label: "H3", kind: "class" as const, startTime: "11:25", endTime: "12:05", pedagogicalHours: 1 },
    { id: "h4", order: 5, label: "H4", kind: "class" as const, startTime: "12:05", endTime: "12:45", pedagogicalHours: 1 },
  ];
  const mondayAvail = { lunes: ["h1", "h2", "h3", "h4"], martes: [], miercoles: [], jueves: [], viernes: [] };
  const base = {
    institutionName: "Test",
    commune: "Cholchol",
    academicYear: 2026,
    blocks: mondayBlocks,
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
    ],
    subjects: [
      { id: "sub-ccu", name: "Consejo de curso", code: "CCU", planTypes: ["jefatura" as const], jefaturaKind: "consejo_curso" as const, accentColor: "#475569" },
      { id: "sub-ori", name: "Orientación", code: "ORI", planTypes: ["jefatura" as const], jefaturaKind: "orientacion" as const, accentColor: "#64748B" },
      { id: "sub-mus", name: "Música", code: "MUS", planTypes: ["plan_general" as const], accentColor: "#7C3AED" },
      { id: "sub-his", name: "Historia", code: "HIS", planTypes: ["plan_general" as const], accentColor: "#B45309" },
    ],
    teachers: [
      { id: "t-jefe", name: "Prof. Jefe", email: "j@test.cl", role: "asignatura" as const, subjectIds: ["sub-ccu", "sub-ori"], courseIds: ["1A"], homeroomCourseId: "1A", chronologicalHours: 44, maxWeeklyBlocks: 20, availability: mondayAvail },
      { id: "t-his", name: "Prof. Historia", email: "h@test.cl", role: "asignatura" as const, subjectIds: ["sub-his"], courseIds: ["1A"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 20, availability: mondayAvail },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-ccu", weeklyHours: 1, preferredTeacherId: "t-jefe" },
      { courseId: "1A", subjectId: "sub-ori", weeklyHours: 1, preferredTeacherId: "t-jefe" },
      { courseId: "1A", subjectId: "sub-mus", weeklyHours: 1 },
    ],
    entries: [
      // h1 occupied by Historia, h2 occupied by Consejo de curso => remaining h3/h4 are after recess!
      { id: "e-his", courseId: "1A", day: "lunes" as const, blockId: "h1", subjectId: "sub-his", teacherId: "t-his" },
      { id: "e-ccu", courseId: "1A", day: "lunes" as const, blockId: "h2", subjectId: "sub-ccu", teacherId: "t-jefe" },
    ],
  };

  const diag = diagnoseMissingScheduleHours(base);
  const oriDiag = diag.find((d) => d.subjectId === "sub-ori");
  assert.ok(oriDiag, "Expected Orientación diagnostic");
  assert.equal(oriDiag.missingHours, 1);
  assert.ok(oriDiag.reasons.some((r) => /jefatura|seguidas|días separados/i.test(r)));
  assert.ok(oriDiag.suggestions.length > 0);

  const musDiag = diag.find((d) => d.subjectId === "sub-mus");
  assert.ok(musDiag, "Expected missing-teacher diagnostic for Música");
  assert.ok(musDiag.reasons.some((r) => /docente/i.test(r)));
  assert.ok(musDiag.suggestions.some((s) => /Asignaturas|profesor/i.test(s)));
});

test("autoGenerateSchedule retries and reorganizes a tightly constrained 1h-block schedule with recesses, Artes, and separate Consejo de curso/Orientación", () => {
  const days = ["lunes", "martes", "miercoles", "jueves", "viernes"] as const;
  const blocks = [
    { id: "h1", order: 1, label: "H1", kind: "class" as const, startTime: "08:15", endTime: "08:55", pedagogicalHours: 1 },
    { id: "h2", order: 2, label: "H2", kind: "class" as const, startTime: "08:55", endTime: "09:35", pedagogicalHours: 1 },
    { id: "r1", order: 3, label: "Recreo", kind: "break" as const, startTime: "09:35", endTime: "09:50", pedagogicalHours: 0 },
    { id: "h3", order: 4, label: "H3", kind: "class" as const, startTime: "09:50", endTime: "10:30", pedagogicalHours: 1 },
    { id: "h4", order: 5, label: "H4", kind: "class" as const, startTime: "10:30", endTime: "11:10", pedagogicalHours: 1 },
  ];
  const fullAvail = Object.fromEntries(days.map((d) => [d, ["h1", "h2", "h3", "h4"]])) as Record<(typeof days)[number], string[]>;
  // Short Friday for homeroom teacher: only 3 days of Math + 2 days of CCU/ORI => exact 5/5 day saturation!
  const constrainedData = {
    institutionName: "Test School",
    commune: "Cholchol",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
      { id: "1B", name: "1º Medio B", grade: 1 as const, section: "B", specialty: "plan_general" as const, room: "Sala 102" },
    ],
    subjects: [
      { id: "sub-mat", name: "Matemática", code: "MAT", planTypes: ["plan_general" as const], accentColor: "#2563EB" },
      { id: "sub-art", name: "Artes", code: "ART", planTypes: ["plan_general" as const], accentColor: "#BE123C", isDualDivision: true, divisionLabels: ["Artes Visuales", "Música"] as [string, string] },
      { id: "sub-efi", name: "Educación Física", code: "EFI", planTypes: ["plan_general" as const], accentColor: "#0D9488" },
      { id: "sub-ccu", name: "Consejo de curso", code: "CCU", planTypes: ["jefatura" as const], jefaturaKind: "consejo_curso" as const, accentColor: "#475569" },
      { id: "sub-ori", name: "Orientación", code: "ORI", planTypes: ["jefatura" as const], jefaturaKind: "orientacion" as const, accentColor: "#64748B" },
    ],
    teachers: [
      { id: "t-mat", name: "Prof. Mat", email: "m@t.cl", role: "asignatura" as const, subjectIds: ["sub-mat", "sub-ccu", "sub-ori"], courseIds: ["1A", "1B"], homeroomCourseId: "1A", chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
      { id: "t-vis", name: "Prof. Vis", email: "v@t.cl", role: "asignatura" as const, subjectIds: ["sub-art"], subjectDivisions: { "sub-art": 0 as const }, courseIds: ["1A", "1B"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
      { id: "t-mus", name: "Prof. Mus", email: "u@t.cl", role: "asignatura" as const, subjectIds: ["sub-art"], subjectDivisions: { "sub-art": 1 as const }, courseIds: ["1A", "1B"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
      { id: "t-efi", name: "Prof. EFI", email: "e@t.cl", role: "asignatura" as const, subjectIds: ["sub-efi", "sub-ccu", "sub-ori"], courseIds: ["1A", "1B"], homeroomCourseId: "1B", chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-mat", weeklyHours: 6, preferredTeacherId: "t-mat" },
      { courseId: "1A", subjectId: "sub-art", weeklyHours: 2, preferredTeacherId: "t-vis", secondaryTeacherId: "t-mus", room: "Sala Artes", secondaryRoom: "Sala Música" },
      { courseId: "1A", subjectId: "sub-efi", weeklyHours: 2, preferredTeacherId: "t-efi" },
      { courseId: "1A", subjectId: "sub-ccu", weeklyHours: 1, preferredTeacherId: "t-mat" },
      { courseId: "1A", subjectId: "sub-ori", weeklyHours: 1, preferredTeacherId: "t-mat" },
      { courseId: "1B", subjectId: "sub-mat", weeklyHours: 6, preferredTeacherId: "t-mat" },
      { courseId: "1B", subjectId: "sub-art", weeklyHours: 2, preferredTeacherId: "t-vis", secondaryTeacherId: "t-mus", room: "Sala Artes", secondaryRoom: "Sala Música" },
      { courseId: "1B", subjectId: "sub-efi", weeklyHours: 2, preferredTeacherId: "t-efi" },
      { courseId: "1B", subjectId: "sub-ccu", weeklyHours: 1, preferredTeacherId: "t-efi" },
      { courseId: "1B", subjectId: "sub-ori", weeklyHours: 1, preferredTeacherId: "t-efi" },
    ],
    entries: [],
  };

  const result = autoGenerateSchedule(constrainedData);
  assert.equal(result.unplacedCount, 0, `Expected 0 unplaced, got ${result.unplacedCount}`);
  assert.equal(
    validateFullSchedule({ ...constrainedData, entries: result.entries }).filter((v) => v.severity === "error").length,
    0
  );
  assert.equal(diagnoseMissingScheduleHours({ ...constrainedData, entries: result.entries }).length, 0);
});

test("autoGenerateSchedule multi-phase solver respects budgets, preserves locked entries, and solves tight 4-course schedules", () => {
  const days = ["lunes", "martes", "miercoles", "jueves", "viernes"] as const;
  const blocks = [
    { id: "h1", order: 1, label: "H1", kind: "class" as const, startTime: "08:15", endTime: "08:55", pedagogicalHours: 1 },
    { id: "h2", order: 2, label: "H2", kind: "class" as const, startTime: "08:55", endTime: "09:35", pedagogicalHours: 1 },
    { id: "r1", order: 3, label: "Recreo", kind: "break" as const, startTime: "09:35", endTime: "09:50", pedagogicalHours: 0 },
    { id: "h3", order: 4, label: "H3", kind: "class" as const, startTime: "09:50", endTime: "10:30", pedagogicalHours: 1 },
    { id: "h4", order: 5, label: "H4", kind: "class" as const, startTime: "10:30", endTime: "11:10", pedagogicalHours: 1 },
  ];
  const fullAvail = Object.fromEntries(days.map((d) => [d, ["h1", "h2", "h3", "h4"]])) as Record<(typeof days)[number], string[]>;
  const tightData = {
    institutionName: "Test School",
    commune: "Cholchol",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
      { id: "1B", name: "1º Medio B", grade: 1 as const, section: "B", specialty: "plan_general" as const, room: "Sala 102" },
      { id: "2A", name: "2º Medio A", grade: 2 as const, section: "A", specialty: "plan_general" as const, room: "Sala 201" },
      { id: "2B", name: "2º Medio B", grade: 2 as const, section: "B", specialty: "plan_general" as const, room: "Sala 202" },
    ],
    subjects: [
      { id: "sub-mat", name: "Matemática", code: "MAT", planTypes: ["plan_general" as const], accentColor: "#2563EB" },
      { id: "sub-len", name: "Lenguaje", code: "LEN", planTypes: ["plan_general" as const], accentColor: "#7C3AED" },
      { id: "sub-art", name: "Artes", code: "ART", planTypes: ["plan_general" as const], accentColor: "#BE123C", isDualDivision: true, divisionLabels: ["Artes Visuales", "Música"] as [string, string] },
      { id: "sub-efi", name: "Educación Física", code: "EFI", planTypes: ["plan_general" as const], accentColor: "#0D9488" },
      { id: "sub-ccu", name: "Consejo de curso", code: "CCU", planTypes: ["jefatura" as const], jefaturaKind: "consejo_curso" as const, accentColor: "#475569" },
      { id: "sub-ori", name: "Orientación", code: "ORI", planTypes: ["jefatura" as const], jefaturaKind: "orientacion" as const, accentColor: "#64748B" },
    ],
    teachers: [
      { id: "t-mat", name: "Prof. Mat", email: "m@t.cl", role: "asignatura" as const, subjectIds: ["sub-mat", "sub-ccu", "sub-ori"], courseIds: ["1A", "1B", "2A", "2B"], homeroomCourseId: "1A", chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
      { id: "t-len", name: "Prof. Len", email: "l@t.cl", role: "asignatura" as const, subjectIds: ["sub-len", "sub-ccu", "sub-ori"], courseIds: ["1A", "1B", "2A", "2B"], homeroomCourseId: "1B", chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
      { id: "t-vis", name: "Prof. Vis", email: "v@t.cl", role: "asignatura" as const, subjectIds: ["sub-art"], subjectDivisions: { "sub-art": 0 as const }, courseIds: ["1A", "1B", "2A", "2B"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
      { id: "t-mus", name: "Prof. Mus", email: "u@t.cl", role: "asignatura" as const, subjectIds: ["sub-art"], subjectDivisions: { "sub-art": 1 as const }, courseIds: ["1A", "1B", "2A", "2B"], homeroomCourseId: null, chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
      { id: "t-efi", name: "Prof. EFI", email: "e@t.cl", role: "asignatura" as const, subjectIds: ["sub-efi", "sub-ccu", "sub-ori"], courseIds: ["1A", "1B", "2A", "2B"], homeroomCourseId: "2A", chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
      { id: "t-j2b", name: "Prof. J2B", email: "j@t.cl", role: "asignatura" as const, subjectIds: ["sub-ccu", "sub-ori"], courseIds: ["2B"], homeroomCourseId: "2B", chronologicalHours: 44, maxWeeklyBlocks: 30, availability: fullAvail },
    ],
    requirements: [
      ...(["1A", "1B", "2A", "2B"] as const).flatMap((courseId) => [
        { courseId, subjectId: "sub-mat", weeklyHours: 4, preferredTeacherId: "t-mat" },
        { courseId, subjectId: "sub-len", weeklyHours: 4, preferredTeacherId: "t-len" },
        { courseId, subjectId: "sub-art", weeklyHours: 2, preferredTeacherId: "t-vis", secondaryTeacherId: "t-mus", room: "Sala Artes", secondaryRoom: "Sala Música" },
        { courseId, subjectId: "sub-efi", weeklyHours: 2, preferredTeacherId: "t-efi" },
        {
          courseId,
          subjectId: "sub-ccu",
          weeklyHours: 1,
          preferredTeacherId:
            courseId === "1A" ? "t-mat" : courseId === "1B" ? "t-len" : courseId === "2A" ? "t-efi" : "t-j2b",
        },
        {
          courseId,
          subjectId: "sub-ori",
          weeklyHours: 1,
          preferredTeacherId:
            courseId === "1A" ? "t-mat" : courseId === "1B" ? "t-len" : courseId === "2A" ? "t-efi" : "t-j2b",
        },
      ]),
    ],
    entries: [],
  };

  // 1. Full rebuild succeeds with zero errors & zero missing hours
  const rebuilt = autoGenerateSchedule(tightData, { timeBudgetMs: 4000, maxAttempts: 80 });
  assert.equal(rebuilt.unplacedCount, 0, `Expected 0 unplaced, got ${rebuilt.unplacedCount}`);
  assert.equal(
    validateFullSchedule({ ...tightData, entries: rebuilt.entries }).filter((v) => v.severity === "error").length,
    0
  );

  // 2. keepExisting preserves pre-existing locked entries verbatim
  const lockedEntry = {
    id: "ent-1A-lunes-h1",
    courseId: "1A",
    day: "lunes" as const,
    blockId: "h1",
    subjectId: "sub-efi",
    teacherId: "t-efi",
    supportTeacherId: null,
    room: "Sala 101",
  };
  const filled = autoGenerateSchedule(
    { ...tightData, entries: [lockedEntry] },
    { keepExisting: true, timeBudgetMs: 3000, maxAttempts: 60 }
  );
  assert.ok(
    filled.entries.some(
      (e) =>
        e.id === lockedEntry.id &&
        e.day === lockedEntry.day &&
        e.blockId === lockedEntry.blockId &&
        e.subjectId === lockedEntry.subjectId &&
        e.teacherId === lockedEntry.teacherId
    ),
    "Locked entry must stay untouched when keepExisting is true"
  );

  // 3. Infeasible case triggers multi-attempt search and honors maxAttempts / timeBudgetMs
  const infeasibleData = {
    ...tightData,
    teachers: tightData.teachers.map((t) =>
      t.id === "t-efi"
        ? {
            ...t,
            availability: { lunes: ["h1"], martes: [], miercoles: [], jueves: [], viernes: [] },
          }
        : t
    ),
  };
  const bounded = autoGenerateSchedule(infeasibleData, {
    maxAttempts: 24,
    timeBudgetMs: 1500,
  });
  assert.ok(bounded.unplacedCount > 0);
  assert.ok((bounded.attempts ?? 0) > 8, `Expected multi-phase retries (>8), got ${bounded.attempts}`);
  assert.ok((bounded.attempts ?? 0) <= 24, `Expected attempts <= 24, got ${bounded.attempts}`);
});

test("diagnoseMissingScheduleHours produces verified conflict-free one-click fixes and respects teacher capacity", () => {
  const days = ["lunes", "martes", "miercoles", "jueves", "viernes"] as const;
  const blocks = [
    { id: "h1", order: 1, label: "H1", kind: "class" as const, startTime: "08:15", endTime: "08:55", pedagogicalHours: 1 },
    { id: "h2", order: 2, label: "H2", kind: "class" as const, startTime: "08:55", endTime: "09:35", pedagogicalHours: 1 },
  ];
  const fullAvail = Object.fromEntries(days.map((d) => [d, ["h1", "h2"]])) as Record<(typeof days)[number], string[]>;
  const baseData = {
    institutionName: "Test School",
    commune: "Cholchol",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
      { id: "1B", name: "1º Medio B", grade: 1 as const, section: "B", specialty: "plan_general" as const, room: "Sala 102" },
    ],
    subjects: [
      { id: "sub-mat", name: "Matemática", code: "MAT", planTypes: ["plan_general" as const], accentColor: "#2563EB" },
      { id: "sub-len", name: "Lenguaje", code: "LEN", planTypes: ["plan_general" as const], accentColor: "#7C3AED" },
    ],
    teachers: [
      {
        id: "t-mat",
        name: "Prof. Mat",
        email: "m@t.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-mat"],
        courseIds: ["1A", "1B"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 30,
        availability: {
          lunes: ["h1"],
          martes: [],
          miercoles: [],
          jueves: [],
          viernes: [],
        },
      },
      {
        id: "t-len",
        name: "Prof. Len",
        email: "l@t.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-len"],
        courseIds: ["1A", "1B"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 30,
        availability: fullAvail,
      },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-mat", weeklyHours: 1, preferredTeacherId: "t-mat" },
      { courseId: "1B", subjectId: "sub-mat", weeklyHours: 1, preferredTeacherId: "t-mat" },
    ],
    entries: [
      {
        id: "ent-1B-lunes-h1",
        courseId: "1B",
        day: "lunes" as const,
        blockId: "h1",
        subjectId: "sub-mat",
        teacherId: "t-mat",
        supportTeacherId: null,
        room: "Sala 102",
      },
    ],
  };

  // Case 1: t-mat is only available Monday h1 (occupied in 1B). Teacher availability MUST ONLY be
  // edited from Gestión, so diagnostics must NEVER propose changing availability as a fix or suggestion.
  const diags1 = diagnoseMissingScheduleHours(baseData);
  const mat1A = diags1.find((d) => d.courseId === "1A" && d.subjectId === "sub-mat");
  assert.ok(mat1A, "Expected missing hour diagnosis for 1A Matemática");
  assert.equal(
    mat1A.recommendedFix,
    undefined,
    "Must NEVER suggest an automatic fix that modifies teacher availability"
  );
  assert.ok(
    mat1A.suggestions.every((s) => !/disponibilidad/i.test(s)),
    `Suggestions must not propose modifying teacher availability, got: ${mat1A.suggestions.join(" | ")}`
  );

  // Case 2: t-mat is available Monday h1 & h2, and 1B occupies h1 while 1A has another class at h2 => relocate_and_place resolves clash with 0 errors and never touches teacher availability.
  const clashData = {
    ...baseData,
    teachers: baseData.teachers.map((t) =>
      t.id === "t-mat"
        ? { ...t, availability: { lunes: ["h1", "h2"], martes: [], miercoles: [], jueves: [], viernes: [] } }
        : t
    ),
    entries: [
      ...baseData.entries,
      {
        id: "ent-1A-lunes-h2",
        courseId: "1A",
        day: "lunes" as const,
        blockId: "h2",
        subjectId: "sub-len",
        teacherId: "t-len",
        supportTeacherId: null,
        room: "Sala 101",
      },
    ],
  };
  const diags2 = diagnoseMissingScheduleHours(clashData);
  const matClash = diags2.find((d) => d.courseId === "1A" && d.subjectId === "sub-mat");
  assert.ok(matClash?.recommendedFix, "Expected relocation fix for teacher clash");
  assert.equal(matClash!.recommendedFix!.kind, "relocate_and_place");
  const after2 = applyMissingHourFix(clashData, matClash!.recommendedFix!);
  assert.equal(validateFullSchedule(after2).filter((v) => v.severity === "error").length, 0);
  assert.equal(diagnoseMissingScheduleHours(after2).length, 0);
  assert.deepEqual(
    after2.teachers.map((t) => t.availability),
    clashData.teachers.map((t) => t.availability),
    "applyMissingHourFix must never mutate teacher availability"
  );

  // Case 3: When teacher is already at MINEDUC max capacity, do NOT recommend unlocking availability.
  const cappedData = {
    ...baseData,
    teachers: baseData.teachers.map((t) =>
      t.id === "t-mat" ? { ...t, chronologicalHours: 1, maxWeeklyBlocks: 1 } : t
    ),
  };
  const diags3 = diagnoseMissingScheduleHours(cappedData);
  const matCapped = diags3.find((d) => d.courseId === "1A" && d.subjectId === "sub-mat");
  assert.ok(matCapped);
  assert.equal(
    matCapped!.recommendedFix,
    undefined,
    "Must not suggest granting availability when teacher would exceed MINEDUC max hours"
  );
  assert.ok(
    matCapped!.suggestions.some((s) => /tope|otro docente/i.test(s)),
    `Expected capacity-aware suggestion, got: ${matCapped!.suggestions.join(" | ")}`
  );
  assert.ok(
    matCapped!.suggestions.every((s) => !/disponibilidad/i.test(s)),
    `Capacity suggestions must not mention availability, got: ${matCapped!.suggestions.join(" | ")}`
  );

  // Case 4: Dual-division secondary teacher unavailable must never suggest modifying availability.
  const dualData = {
    ...baseData,
    subjects: [
      ...baseData.subjects,
      {
        id: "sub-art",
        name: "Artes Visuales / Música",
        code: "ART",
        planTypes: ["plan_general" as const],
        accentColor: "#DB2777",
        dualDivision: true,
        divisionLabels: ["Artes Visuales", "Música"] as [string, string],
      },
    ],
    teachers: [
      ...baseData.teachers,
      {
        id: "t-vis",
        name: "Prof. Artes",
        email: "vis@t.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-art"],
        subjectDivisions: { "sub-art": 0 as const },
        courseIds: ["1A"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 30,
        availability: fullAvail,
      },
      {
        id: "t-mus",
        name: "Prof. Música",
        email: "mus@t.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-art"],
        subjectDivisions: { "sub-art": 1 as const },
        courseIds: ["1A"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 30,
        availability: {
          lunes: [],
          martes: [],
          miercoles: [],
          jueves: [],
          viernes: [],
        },
      },
    ],
    requirements: [
      {
        courseId: "1A",
        subjectId: "sub-art",
        weeklyHours: 1,
        preferredTeacherId: "t-vis",
        secondaryTeacherId: "t-mus",
      },
    ],
    entries: [],
  };
  const diags4 = diagnoseMissingScheduleHours(dualData);
  const artDiag = diags4.find((d) => d.courseId === "1A" && d.subjectId === "sub-art");
  assert.ok(artDiag, "Expected missing hour diagnosis for dual-division Artes");
  assert.equal(artDiag.recommendedFix, undefined, "Must never suggest modifying secondary teacher availability");
  assert.ok(
    artDiag.suggestions.every((s) => !/disponibilidad/i.test(s)),
    `Dual-division suggestions must not mention modifying availability, got: ${artDiag.suggestions.join(" | ")}`
  );
});

test("configurable schedulingRules toggle/modify behavior, persist cleanly, and analyzeSchedulingRuleImpacts flags blocking rules", () => {
  const days = ["lunes", "martes", "miercoles", "jueves", "viernes"] as const;
  const blocks = [
    { id: "h1", order: 1, label: "H1", kind: "class" as const, startTime: "08:15", endTime: "08:55", pedagogicalHours: 1 },
    { id: "h2", order: 2, label: "H2", kind: "class" as const, startTime: "08:55", endTime: "09:35", pedagogicalHours: 1 },
    { id: "r1", order: 3, label: "Recreo", kind: "break" as const, startTime: "09:35", endTime: "09:50", pedagogicalHours: 0 },
    { id: "h3", order: 4, label: "H3", kind: "class" as const, startTime: "09:50", endTime: "10:30", pedagogicalHours: 1 },
    { id: "h4", order: 5, label: "H4", kind: "class" as const, startTime: "10:30", endTime: "11:10", pedagogicalHours: 1 },
  ];
  const fullAvail = Object.fromEntries(days.map((d) => [d, ["h1", "h2", "h3", "h4"]])) as Record<(typeof days)[number], string[]>;
  const data = {
    institutionName: "Test School",
    commune: "Cholchol",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
    ],
    subjects: [
      { id: "sub-mat", name: "Matemática", code: "MAT", planTypes: ["plan_general" as const], accentColor: "#2563EB" },
      { id: "sub-ccu", name: "Consejo de curso", code: "CCU", planTypes: ["jefatura" as const], jefaturaKind: "consejo_curso" as const, accentColor: "#475569" },
      { id: "sub-ori", name: "Orientación", code: "ORI", planTypes: ["jefatura" as const], jefaturaKind: "orientacion" as const, accentColor: "#64748B" },
    ],
    teachers: [
      {
        id: "t-mat",
        name: "Prof. Mat",
        email: "m@t.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-mat", "sub-ccu", "sub-ori"],
        courseIds: ["1A"],
        homeroomCourseId: "1A",
        chronologicalHours: 44,
        maxWeeklyBlocks: 30,
        availability: { lunes: [], martes: [], miercoles: [], jueves: [], viernes: [] },
      },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-mat", weeklyHours: 1, preferredTeacherId: "t-mat" },
    ],
    entries: [],
  };

  // 1. Default rules block teacher availability and analyzeSchedulingRuleImpacts reports it
  const impacts = analyzeSchedulingRuleImpacts(data);
  const availImpact = impacts.find((i) => i.key === "teacherAvailability")!;
  assert.equal(availImpact.enabled, true);
  assert.equal(availImpact.blockingPendingCount, 1);
  assert.ok(availImpact.blockingSlotCount > 0);
  assert.ok(availImpact.affectedCourses.includes("1º Medio A"));

  // 2. Disabling enforceTeacherAvailability removes TEACHER_UNAVAILABLE error
  const availOff = {
    ...data,
    schedulingRules: {
      ...DEFAULT_SCHEDULING_RULES,
      enforceTeacherAvailability: false,
    },
  };
  assert.equal(
    validateAssignment(availOff, {
      courseId: "1A",
      day: "lunes",
      blockId: "h1",
      subjectId: "sub-mat",
      teacherId: "t-mat",
    }).filter((v) => v.code === "TEACHER_UNAVAILABLE").length,
    0
  );

  // 3. Modifying maxSameSubjectHoursPerDay and preventRecessSplit changes validation immediately
  const matData = {
    ...data,
    teachers: [{ ...data.teachers[0], availability: fullAvail }],
    entries: [
      { id: "e1", courseId: "1A", day: "lunes" as const, blockId: "h1", subjectId: "sub-mat", teacherId: "t-mat" },
      { id: "e2", courseId: "1A", day: "lunes" as const, blockId: "h2", subjectId: "sub-mat", teacherId: "t-mat" },
    ],
  };
  assert.ok(
    validateAssignment(matData, {
      courseId: "1A",
      day: "lunes",
      blockId: "h3",
      subjectId: "sub-mat",
      teacherId: "t-mat",
    }).some((v) => v.code === "SAME_SUBJECT_SAME_DAY")
  );
  const allowThreeNoRecessRule = {
    ...matData,
    schedulingRules: {
      ...DEFAULT_SCHEDULING_RULES,
      maxSameSubjectHoursPerDay: 3,
      preventRecessSplit: false,
    },
  };
  assert.equal(
    validateAssignment(allowThreeNoRecessRule, {
      courseId: "1A",
      day: "lunes",
      blockId: "h3",
      subjectId: "sub-mat",
      teacherId: "t-mat",
    }).some((v) => v.code === "SAME_SUBJECT_SAME_DAY"),
    false
  );

  // 4. jefaturaPairMode = "separate_days_only" rejects adjacent 1º Medio pair; "flexible" allows recess split
  const jefData = {
    ...matData,
    entries: [
      { id: "c1", courseId: "1A", day: "lunes" as const, blockId: "h1", subjectId: "sub-ccu", teacherId: "t-mat" },
    ],
  };
  assert.ok(
    validateAssignment(
      {
        ...jefData,
        schedulingRules: { ...DEFAULT_SCHEDULING_RULES, jefaturaPairMode: "separate_days_only" },
      },
      { courseId: "1A", day: "lunes", blockId: "h2", subjectId: "sub-ori", teacherId: "t-mat" }
    ).some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT")
  );
  assert.equal(
    validateAssignment(
      {
        ...jefData,
        schedulingRules: { ...DEFAULT_SCHEDULING_RULES, jefaturaPairMode: "flexible" },
      },
      { courseId: "1A", day: "lunes", blockId: "h3", subjectId: "sub-ori", teacherId: "t-mat" }
    ).some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    false
  );

  // 5. normalizeSchoolData persists and clamps schedulingRules safely
  const normalized = normalizeSchoolData({
    ...data,
    schedulingRules: {
      ...DEFAULT_SCHEDULING_RULES,
      maxSameSubjectHoursPerDay: 99,
      preventRecessSplit: false,
      allowHomeroomMorningRegularAfternoonJefatura: false,
      allowHomeroomSameDayWhenMultiSubjectTP: false,
    },
  });
  assert.ok(normalized?.schedulingRules);
  assert.equal(normalized!.schedulingRules!.maxSameSubjectHoursPerDay, 4);
  assert.equal(normalized!.schedulingRules!.preventRecessSplit, false);
  assert.equal(
    normalized!.schedulingRules!.allowHomeroomMorningRegularAfternoonJefatura,
    false
  );
  assert.equal(
    normalized!.schedulingRules!.allowHomeroomSameDayWhenMultiSubjectTP,
    false
  );
});

test("3º/4º Medio specialty homeroom rule exempts 2+ regular subjects only, keeping 1-subject TP and 1º/2º Medio protected", () => {
  const mkDayAv = (ids: string[]) => ({
    lunes: [...ids],
    martes: [...ids],
    miercoles: [...ids],
    jueves: [...ids],
    viernes: [...ids],
  });
  const blocks = [
    { id: "h1", label: "1ª", startTime: "08:00", endTime: "08:45", kind: "class" as const, order: 1, pedagogicalHours: 1 },
    { id: "h2", label: "2ª", startTime: "08:45", endTime: "09:30", kind: "class" as const, order: 2, pedagogicalHours: 1 },
  ];
  const subjects = [
    { id: "sub-m1", name: "Módulo TP 1", code: "TP1", category: "gastronomia_cocina" as const, planTypes: ["gastronomia_cocina" as const], accentColor: "#0E4D64", usesSpecialtyWorkshop: false, consecutiveHours: false },
    { id: "sub-m2", name: "Módulo TP 2", code: "TP2", category: "gastronomia_cocina" as const, planTypes: ["gastronomia_cocina" as const], accentColor: "#0E4D64", usesSpecialtyWorkshop: false, consecutiveHours: false },
    { id: "sub-len", name: "Lenguaje", code: "LEN", category: "plan_general" as const, planTypes: ["plan_general" as const], accentColor: "#0E4D64", usesSpecialtyWorkshop: false, consecutiveHours: false },
    { id: "sub-his", name: "Historia", code: "HIS", category: "plan_general" as const, planTypes: ["plan_general" as const], accentColor: "#0E4D64", usesSpecialtyWorkshop: false, consecutiveHours: false },
    { id: "sub-ccu", name: "Consejo de curso", code: "CCU", category: "jefatura" as const, planTypes: ["jefatura" as const], jefaturaKind: "consejo_curso" as const, accentColor: "#2563EB", usesSpecialtyWorkshop: false, consecutiveHours: false },
  ];

  // 1) 3º Medio specialty Profesor Jefe with ONLY 1 regular subject -> still blocked on same morning
  const singleSubjectTpData = {
    institutionName: "Test School",
    commune: "Test",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "3A", name: "3º Medio A", grade: 3 as const, section: "A", specialty: "gastronomia_cocina" as const, room: "Sala 3A", accentColor: "#0E4D64" },
    ],
    subjects,
    teachers: [
      {
        id: "t-tp",
        name: "Prof. TP",
        email: "tp@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-m1", "sub-m2", "sub-ccu"],
        courseIds: ["3A"],
        homeroomCourseId: "3A",
        chronologicalHours: 44,
        maxWeeklyBlocks: 20,
        availability: mkDayAv(["h1", "h2"]),
      },
    ],
    requirements: [
      { courseId: "3A", subjectId: "sub-m1", weeklyHours: 2, preferredTeacherId: "t-tp" },
      { courseId: "3A", subjectId: "sub-ccu", weeklyHours: 1, preferredTeacherId: "t-tp" },
    ],
    entries: [
      { id: "e-m1", courseId: "3A", day: "lunes" as const, blockId: "h1", subjectId: "sub-m1", teacherId: "t-tp" },
    ],
  };
  const singleTpViol = validateAssignment(singleSubjectTpData, {
    courseId: "3A",
    day: "lunes",
    blockId: "h2",
    subjectId: "sub-ccu",
    teacherId: "t-tp",
  });
  assert.ok(
    singleTpViol.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    "3º Medio Profesor Jefe with only 1 regular subject must still trigger HOMEROOM_CONSEJO_CONFLICT on same morning"
  );

  // 2) Same 3º Medio Profesor Jefe now teaching 2 regular subjects to 3A -> ALLOWED same day!
  const multiSubjectTpData = {
    ...singleSubjectTpData,
    requirements: [
      ...singleSubjectTpData.requirements,
      { courseId: "3A", subjectId: "sub-m2", weeklyHours: 2, preferredTeacherId: "t-tp" },
    ],
  };
  const multiTpViol = validateAssignment(multiSubjectTpData, {
    courseId: "3A",
    day: "lunes",
    blockId: "h2",
    subjectId: "sub-ccu",
    teacherId: "t-tp",
  });
  assert.equal(
    multiTpViol.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    false,
    "3º Medio specialty Profesor Jefe with 2+ regular subjects must be allowed Consejo de curso on the same day"
  );

  // 3) 1º Medio (plan general) Profesor Jefe teaching 2 regular subjects -> NOT exempted by TP rule
  const firstGradeMultiData = {
    institutionName: "Test School",
    commune: "Test",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 1A", accentColor: "#0E4D64" },
    ],
    subjects,
    teachers: [
      {
        id: "t-pg",
        name: "Prof. PG",
        email: "pg@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-len", "sub-his", "sub-ccu"],
        courseIds: ["1A"],
        homeroomCourseId: "1A",
        chronologicalHours: 44,
        maxWeeklyBlocks: 20,
        availability: mkDayAv(["h1", "h2"]),
      },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-len", weeklyHours: 2, preferredTeacherId: "t-pg" },
      { courseId: "1A", subjectId: "sub-his", weeklyHours: 2, preferredTeacherId: "t-pg" },
      { courseId: "1A", subjectId: "sub-ccu", weeklyHours: 1, preferredTeacherId: "t-pg" },
    ],
    entries: [
      { id: "e-len", courseId: "1A", day: "lunes" as const, blockId: "h1", subjectId: "sub-len", teacherId: "t-pg" },
    ],
  };
  const pgViol = validateAssignment(firstGradeMultiData, {
    courseId: "1A",
    day: "lunes",
    blockId: "h2",
    subjectId: "sub-ccu",
    teacherId: "t-pg",
  });
  assert.ok(
    pgViol.some((v) => v.code === "HOMEROOM_CONSEJO_CONFLICT"),
    "1º Medio plan general must NOT be exempted by the 3º/4º specialty multi-subject rule"
  );
});

test("autoGenerateSchedule prioritizes separate days for Profesor Jefe and falls back to morning-regular + afternoon-jefatura when needed", () => {
  const mkDayAv = (days: Array<"lunes" | "martes">, ids: string[]) => ({
    lunes: days.includes("lunes") ? [...ids] : [],
    martes: days.includes("martes") ? [...ids] : [],
    miercoles: [],
    jueves: [],
    viernes: [],
  });
  const baseData = {
    institutionName: "Test School",
    commune: "Test",
    academicYear: 2026,
    blocks: [
      { id: "h1", label: "1ª", startTime: "08:00", endTime: "08:45", kind: "class" as const, order: 1, pedagogicalHours: 1 },
      { id: "alm", label: "Almuerzo", startTime: "12:30", endTime: "13:30", kind: "lunch" as const, order: 2, pedagogicalHours: 0 },
      { id: "h4", label: "4ª", startTime: "13:30", endTime: "14:15", kind: "class" as const, order: 3, pedagogicalHours: 1 },
      { id: "h5", label: "5ª", startTime: "14:15", endTime: "15:00", kind: "class" as const, order: 4, pedagogicalHours: 1 },
    ],
    courses: [
      {
        id: "1A",
        name: "1º Medio A",
        grade: 1 as const,
        section: "A",
        specialty: "plan_general" as const,
        room: "Sala 1A",
        accentColor: "#0E4D64",
      },
    ],
    subjects: [
      { id: "sub-len", name: "Lenguaje", code: "LEN", category: "plan_general" as const, planTypes: ["plan_general" as const], accentColor: "#0E4D64", usesSpecialtyWorkshop: false, consecutiveHours: false },
      { id: "sub-ccu", name: "Consejo de curso", code: "CCU", category: "jefatura" as const, planTypes: ["jefatura" as const], jefaturaKind: "consejo_curso" as const, accentColor: "#2563EB", usesSpecialtyWorkshop: false, consecutiveHours: false },
      { id: "sub-ori", name: "Orientación", code: "ORI", category: "jefatura" as const, planTypes: ["jefatura" as const], jefaturaKind: "orientacion" as const, accentColor: "#059669", usesSpecialtyWorkshop: false, consecutiveHours: false },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-len", weeklyHours: 1, preferredTeacherId: "t-hr" },
      { courseId: "1A", subjectId: "sub-ccu", weeklyHours: 1, preferredTeacherId: "t-hr" },
      { courseId: "1A", subjectId: "sub-ori", weeklyHours: 1, preferredTeacherId: "t-hr" },
    ],
    entries: [],
  };

  // Case 1: Both lunes and martes available -> must separate regular Lenguaje from Consejo/Orientación
  const twoDaysResult = autoGenerateSchedule(
    {
      ...baseData,
      teachers: [
        {
          id: "t-hr",
          name: "Prof. Jefe",
          email: "jefe@test.cl",
          role: "asignatura",
          subjectIds: ["sub-len", "sub-ccu", "sub-ori"],
          courseIds: ["1A"],
          homeroomCourseId: "1A",
          chronologicalHours: 44,
          maxWeeklyBlocks: 20,
          availability: mkDayAv(["lunes", "martes"], ["h1", "h4", "h5"]),
        },
      ],
    },
    { keepExisting: false, maxAttempts: 12, timeBudgetMs: 1000 }
  );
  assert.equal(twoDaysResult.unplacedCount, 0);
  const lenEntry1 = twoDaysResult.entries.find((e) => e.subjectId === "sub-len")!;
  const jefEntries1 = twoDaysResult.entries.filter((e) => e.subjectId !== "sub-len");
  assert.ok(
    jefEntries1.every((e) => e.day !== lenEntry1.day),
    "Should prioritize putting regular subject and Consejo/Orientación on separate days when possible"
  );

  // Case 2: Only lunes available -> falls back to morning regular (h1) + afternoon Consejo & Orientación (h4, h5)
  const oneDayResult = autoGenerateSchedule(
    {
      ...baseData,
      teachers: [
        {
          id: "t-hr",
          name: "Prof. Jefe",
          email: "jefe@test.cl",
          role: "asignatura",
          subjectIds: ["sub-len", "sub-ccu", "sub-ori"],
          courseIds: ["1A"],
          homeroomCourseId: "1A",
          chronologicalHours: 44,
          maxWeeklyBlocks: 20,
          availability: mkDayAv(["lunes"], ["h1", "h4", "h5"]),
        },
      ],
    },
    { keepExisting: false, maxAttempts: 12, timeBudgetMs: 1000 }
  );
  assert.equal(oneDayResult.unplacedCount, 0);
  const lenEntry2 = oneDayResult.entries.find((e) => e.subjectId === "sub-len")!;
  const ccuEntry2 = oneDayResult.entries.find((e) => e.subjectId === "sub-ccu")!;
  const oriEntry2 = oneDayResult.entries.find((e) => e.subjectId === "sub-ori")!;
  assert.equal(lenEntry2.blockId, "h1", "Regular subject must go in morning block");
  assert.ok(
    (ccuEntry2.blockId === "h4" || ccuEntry2.blockId === "h5") &&
      (oriEntry2.blockId === "h4" || oriEntry2.blockId === "h5"),
    "Consejo de curso and Orientación must go in afternoon blocks"
  );
});

test("diagnoseMissingScheduleHours finds a verified conflict-free swap inside a 100%-full other course for teacher clashes", () => {
  // Monday has h1 and h2 (1h each).
  // 1A is 100% FULL: h1 = Carmen (Mapuche), h2 = Ana (Historia).
  // 1B has h2 = Pedro (Matemática, ONLY available on h2!), h1 = EMPTY.
  // 1B needs Carmen (Mapuche). Relocating Pedro inside 1B is impossible, and 1A has 0 empty slots.
  // Only swapping Carmen <-> Ana inside 1A frees h1 for Carmen in 1B with zero conflicts!
  const blocks = [
    { id: "h1", label: "H1", startTime: "08:00", endTime: "08:40", order: 1, kind: "class" as const, pedagogicalHours: 1 },
    { id: "h2", label: "H2", startTime: "08:40", endTime: "09:20", order: 2, kind: "class" as const, pedagogicalHours: 1 },
  ];
  const fullMon = { lunes: ["h1", "h2"], martes: [], miercoles: [], jueves: [], viernes: [] };
  const onlyH2 = { lunes: ["h2"], martes: [], miercoles: [], jueves: [], viernes: [] };
  const data = {
    institutionName: "Liceo Test",
    commune: "Cholchol",
    academicYear: 2026,
    blocks,
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1 as const, section: "A", specialty: "plan_general" as const, room: "Sala 101" },
      { id: "1B", name: "1º Medio B", grade: 1 as const, section: "B", specialty: "plan_general" as const, room: "Sala 102" },
    ],
    subjects: [
      { id: "sub-map", name: "Lengua Mapuche", code: "MAP", planTypes: ["plan_general" as const], accentColor: "#0E4D64" },
      { id: "sub-his", name: "Historia", code: "HIS", planTypes: ["plan_general" as const], accentColor: "#B45309" },
      { id: "sub-mat", name: "Matemática", code: "MAT", planTypes: ["plan_general" as const], accentColor: "#1D4ED8" },
    ],
    teachers: [
      {
        id: "t-carmen",
        name: "Carmen Sanvodal",
        email: "carmen@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-map"],
        courseIds: ["1A", "1B"],
        chronologicalHours: 44,
        maxWeeklyBlocks: 10,
        availability: fullMon,
        homeroomCourseId: null,
      },
      {
        id: "t-ana",
        name: "Ana Torres",
        email: "ana@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-his"],
        courseIds: ["1A"],
        chronologicalHours: 44,
        maxWeeklyBlocks: 10,
        availability: fullMon,
        homeroomCourseId: null,
      },
      {
        id: "t-pedro",
        name: "Pedro Soto",
        email: "pedro@test.cl",
        role: "asignatura" as const,
        subjectIds: ["sub-mat"],
        courseIds: ["1B"],
        chronologicalHours: 44,
        maxWeeklyBlocks: 10,
        availability: onlyH2,
        homeroomCourseId: null,
      },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-map", weeklyHours: 1, preferredTeacherId: "t-carmen" },
      { courseId: "1A", subjectId: "sub-his", weeklyHours: 1, preferredTeacherId: "t-ana" },
      { courseId: "1B", subjectId: "sub-map", weeklyHours: 1, preferredTeacherId: "t-carmen" },
      { courseId: "1B", subjectId: "sub-mat", weeklyHours: 1, preferredTeacherId: "t-pedro" },
    ],
    entries: [
      { id: "a-h1", courseId: "1A", day: "lunes" as const, blockId: "h1", subjectId: "sub-map", teacherId: "t-carmen" },
      { id: "a-h2", courseId: "1A", day: "lunes" as const, blockId: "h2", subjectId: "sub-his", teacherId: "t-ana" },
      { id: "b-h2", courseId: "1B", day: "lunes" as const, blockId: "h2", subjectId: "sub-mat", teacherId: "t-pedro" },
    ],
  };

  const diags = diagnoseMissingScheduleHours(data);
  const target = diags.find((d) => d.courseId === "1B" && d.subjectId === "sub-map");
  assert.ok(target, "Expected missing hour diagnostic for 1º Medio B · Lengua Mapuche");
  assert.ok(target!.recommendedFix, "Expected verified conflict-free swap_and_place fix even when 1A is full");
  assert.equal(target!.recommendedFix!.kind, "swap_and_place");

  const next = applyMissingHourFix(data, target!.recommendedFix!);
  assert.equal(next.entries.length, 4);
  assert.equal(validateFullSchedule(next).filter((v) => v.severity === "error").length, 0);
  assert.equal(diagnoseMissingScheduleHours(next).length, 0);
});
