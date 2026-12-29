import assert from "node:assert/strict";
import test from "node:test";
import { createInitialGuacoldaData } from "../data/seedGuacolda";
import { TimeBlock } from "../types/schedule";
import {
  DEFAULT_SCHEDULING_RULES,
  SPECIALTY_CONTINUOUS_SUBJECT_CATALOG,
  analyzeSchedulingRuleImpacts,
  areBlocksConsecutiveOnDay,
  autoGenerateSchedule,
  findContiguousBlockSequencesForDay,
  getSpecialtyContinuousRule,
  isAfternoonBlock,
  matchesBreakSplitPattern,
  normalizeSchedulingRules,
  validateAssignment,
  validateFullSchedule,
} from "./schedulerRules";
import { normalizeSchoolData } from "./storage";

const ONE_HOUR_JEC_BLOCKS: TimeBlock[] = [
  { id: "h1", label: "H1", startTime: "08:00", endTime: "08:45", kind: "class", pedagogicalHours: 1, order: 1 },
  { id: "h2", label: "H2", startTime: "08:45", endTime: "09:30", kind: "class", pedagogicalHours: 1, order: 2 },
  { id: "r1", label: "Recreo 1", startTime: "09:30", endTime: "09:45", kind: "break", pedagogicalHours: 0, order: 3 },
  { id: "h3", label: "H3", startTime: "09:45", endTime: "10:30", kind: "class", pedagogicalHours: 1, order: 4 },
  { id: "h4", label: "H4", startTime: "10:30", endTime: "11:15", kind: "class", pedagogicalHours: 1, order: 5 },
  { id: "r2", label: "Recreo 2", startTime: "11:15", endTime: "11:30", kind: "break", pedagogicalHours: 0, order: 6 },
  { id: "h5", label: "H5", startTime: "11:30", endTime: "12:15", kind: "class", pedagogicalHours: 1, order: 7 },
  { id: "h6", label: "H6", startTime: "12:15", endTime: "13:00", kind: "class", pedagogicalHours: 1, order: 8 },
  { id: "alm", label: "Almuerzo", startTime: "13:00", endTime: "13:45", kind: "lunch", pedagogicalHours: 0, order: 9 },
  { id: "h7", label: "H7", startTime: "13:45", endTime: "14:30", kind: "class", pedagogicalHours: 1, order: 10 },
  { id: "h8", label: "H8", startTime: "14:30", endTime: "15:15", kind: "class", pedagogicalHours: 1, order: 11 },
  { id: "r3", label: "Recreo 3", startTime: "15:15", endTime: "15:30", kind: "break", pedagogicalHours: 0, order: 12 },
  { id: "h9", label: "H9", startTime: "15:30", endTime: "16:15", kind: "class", pedagogicalHours: 1, order: 13 },
  { id: "h10", label: "H10", startTime: "16:15", endTime: "17:00", kind: "class", pedagogicalHours: 1, order: 14 },
];

test("specialty continuous catalog covers all 13 subjects and matches legacy DB names without accents or flags", () => {
  assert.equal(SPECIALTY_CONTINUOUS_SUBJECT_CATALOG.length, 13);

  const continuousOnly = SPECIALTY_CONTINUOUS_SUBJECT_CATALOG.filter(
    (s) => s.variant === "continuous_only"
  );
  assert.equal(continuousOnly.length, 9);

  const legacySamples = [
    { id: "custom-1", name: "Cocina mapuche y fusión", expected: "continuous_only" },
    { id: "custom-2", name: "Higiene y bioseguridad del ambiente", expected: "continuous_only" },
    { id: "custom-3", name: "Aplicación de cuidados basicos", expected: "continuous_only" },
    { id: "custom-4", name: "Medicion y control de parametros basicos en salud", expected: "continuous_only" },
    { id: "custom-5", name: "Cocina chilena", expected: "continuous_only" },
    { id: "custom-6", name: "Tecnica basica de enfermeria", expected: "continuous_only" },
    { id: "custom-7", name: "Prevencion y control de infecciones intra hospitalarias", expected: "continuous_only" },
    { id: "custom-8", name: "expresion literaria y teatral", expected: "continuous_only" },
    { id: "custom-9", name: "actividades educativas para parvulos", expected: "continuous_only" },
    { id: "custom-10", name: "Elaboracion de alimentos de baja complejidad", expected: "morning_only" },
    { id: "custom-11", name: "Calculo de remuneración, finiquito y obligaciones laborales", expected: "monday_morning_only" },
    { id: "custom-12", name: "Innovacion y cocina internacional", expected: "continuous_break_split" },
    { id: "custom-13", name: "Medicina tradicional mapuche", expected: "same_day_flexible" },
  ];

  for (const sample of legacySamples) {
    const resolved = getSpecialtyContinuousRule(
      { id: sample.id, name: sample.name },
      DEFAULT_SCHEDULING_RULES
    );
    assert.ok(resolved, `Expected catalog match for "${sample.name}"`);
    assert.equal(resolved.variant, sample.expected);
    assert.equal(resolved.source, "catalog");
  }

  // Disabling the master rule turns off catalog resolution
  const disabled = getSpecialtyContinuousRule(
    { id: "sub-a4-rem", name: "Cálculo de remuneración" },
    { ...DEFAULT_SCHEDULING_RULES, enforceSpecialtyContinuousRules: false }
  );
  assert.equal(disabled, null);

  // Explicit opt-out on a Subject overrides catalog
  const optOut = getSpecialtyContinuousRule(
    { id: "sub-e3-bio", name: "Higiene y Bioseguridad del Ambiente", allHoursContinuous: false },
    DEFAULT_SCHEDULING_RULES
  );
  assert.equal(optOut, null);
});

test("all 12 specialty continuous subjects are placed atomically and comply with their rules in default seed", () => {
  const data = createInitialGuacoldaData();
  const blockHours = new Map(data.blocks.map((b) => [b.id, b.pedagogicalHours]));

  const checks: Array<{ courseId: string; subjectId: string; variant: string }> = [
    { courseId: "3A", subjectId: "sub-g3-map", variant: "continuous_only" },
    { courseId: "3B", subjectId: "sub-e3-bio", variant: "continuous_only" },
    { courseId: "3B", subjectId: "sub-e3-cui", variant: "continuous_only" },
    { courseId: "3B", subjectId: "sub-e3-par", variant: "continuous_only" },
    { courseId: "4A", subjectId: "sub-g4-chi", variant: "continuous_only" },
    { courseId: "4B", subjectId: "sub-e4-pni", variant: "continuous_only" },
    { courseId: "4B", subjectId: "sub-e4-iih", variant: "continuous_only" },
    { courseId: "4D", subjectId: "sub-p4-lit", variant: "continuous_only" },
    { courseId: "4D", subjectId: "sub-p4-act", variant: "continuous_only" },
    { courseId: "3A", subjectId: "sub-g3-baj", variant: "morning_only" },
    { courseId: "4C", subjectId: "sub-a4-rem", variant: "monday_morning_only" },
    { courseId: "4A", subjectId: "sub-g4-int", variant: "continuous_break_split" },
  ];

  for (const check of checks) {
    const req = data.requirements.find(
      (r) => r.courseId === check.courseId && r.subjectId === check.subjectId
    );
    assert.ok(req, `Missing requirement for ${check.courseId} ${check.subjectId}`);

    const entries = data.entries.filter(
      (e) => e.courseId === check.courseId && e.subjectId === check.subjectId
    );
    const totalHours = entries.reduce(
      (sum, e) => sum + (blockHours.get(e.blockId) ?? 0),
      0
    );
    assert.equal(
      totalHours,
      req.weeklyHours,
      `Expected ${check.courseId} ${check.subjectId} to place all ${req.weeklyHours}h, got ${totalHours}h`
    );

    const uniqueDays = Array.from(new Set(entries.map((e) => e.day)));
    assert.equal(
      uniqueDays.length,
      1,
      `Expected ${check.courseId} ${check.subjectId} on 1 single day, got ${uniqueDays.join(",")}`
    );
    const day = uniqueDays[0];
    const blockIds = entries.map((e) => e.blockId);

    if (check.variant === "monday_morning_only") {
      assert.equal(day, "lunes");
      assert.ok(entries.every((e) => !isAfternoonBlock(data.blocks, e.blockId, e.day)));
      assert.equal(areBlocksConsecutiveOnDay(data.blocks, day, blockIds), true);
    } else if (check.variant === "morning_only") {
      assert.ok(entries.every((e) => !isAfternoonBlock(data.blocks, e.blockId, e.day)));
      assert.equal(areBlocksConsecutiveOnDay(data.blocks, day, blockIds), true);
    } else if (check.variant === "continuous_break_split") {
      assert.equal(
        areBlocksConsecutiveOnDay(data.blocks, day, blockIds, {
          breakOnRecess: false,
          allowCrossLunch: true,
        }),
        true
      );
      assert.equal(
        matchesBreakSplitPattern(data.blocks, day, blockIds, 2, 4),
        true,
        `Expected 4A sub-g4-int to follow 2h+4h break-split pattern, got ${day} ${blockIds.join(",")}`
      );
    } else {
      assert.equal(areBlocksConsecutiveOnDay(data.blocks, day, blockIds), true);
    }
  }
});

test("validateAssignment enforces morning_only, monday_morning_only, single-day continuity, and 2h+4h break-split warning", () => {
  const base = createInitialGuacoldaData();

  // 1. sub-a4-rem (monday_morning_only): lunes b1+b2 OK, martes b1 rejected, lunes b5 rejected
  const remData = {
    ...base,
    entries: [
      {
        id: "r1",
        courseId: "4C",
        day: "lunes" as const,
        blockId: "b1",
        subjectId: "sub-a4-rem",
        teacherId: "t-adm-1",
      },
    ],
  };
  assert.equal(
    validateAssignment(remData, {
      courseId: "4C",
      day: "lunes",
      blockId: "b2",
      subjectId: "sub-a4-rem",
      teacherId: "t-adm-1",
    }).filter((v) => v.severity === "error").length,
    0
  );
  assert.ok(
    validateAssignment({ ...base, entries: [] }, {
      courseId: "4C",
      day: "martes",
      blockId: "b1",
      subjectId: "sub-a4-rem",
      teacherId: "t-adm-1",
    }).some((v) => v.code === "SPECIALTY_TIME_WINDOW")
  );
  assert.ok(
    validateAssignment({ ...base, entries: [] }, {
      courseId: "4C",
      day: "lunes",
      blockId: "b5",
      subjectId: "sub-a4-rem",
      teacherId: "t-adm-1",
    }).some((v) => v.code === "SPECIALTY_TIME_WINDOW")
  );

  // 2. Split across different days rejected for continuous_only (sub-e3-bio)
  const bioData = {
    ...base,
    entries: [
      {
        id: "bio1",
        courseId: "3B",
        day: "lunes" as const,
        blockId: "b1",
        subjectId: "sub-e3-bio",
        teacherId: "t-enf-2",
      },
    ],
  };
  assert.ok(
    validateAssignment(bioData, {
      courseId: "3B",
      day: "martes",
      blockId: "b1",
      subjectId: "sub-e3-bio",
      teacherId: "t-enf-2",
    }).some((v) => v.code === "CONSECUTIVE_HOURS_SPLIT")
  );

  // 3. sub-g4-int: b1 | r1 | b2, b3 matches 2h+4h and crosses recess/lunch cleanly
  const intValidData = {
    ...base,
    entries: [
      { id: "i1", courseId: "4A", day: "jueves" as const, blockId: "b1", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "i2", courseId: "4A", day: "jueves" as const, blockId: "b2", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "i3", courseId: "4A", day: "jueves" as const, blockId: "b3", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
    ],
  };
  assert.equal(matchesBreakSplitPattern(base.blocks, "jueves", ["b1", "b2", "b3"], 2, 4), true);
  assert.equal(
    validateAssignment(intValidData, intValidData.entries[2]).filter((v) => v.severity === "error").length,
    0
  );
  // In DEFAULT_BLOCKS, b4 (1h) sits between b3 and alm so b3,b5,b6 skips b4 and must be false
  assert.equal(matchesBreakSplitPattern(base.blocks, "jueves", ["b3", "b5", "b6"], 2, 4), false);
  // Across lunch directly (no skipped class block) in 1h JEC: h5, h6 | alm | h7, h8, h9, h10 matches 2h+4h
  assert.equal(
    matchesBreakSplitPattern(ONE_HOUR_JEC_BLOCKS, "jueves", ["h5", "h6", "h7", "h8", "h9", "h10"], 2, 4),
    true
  );

  // Contiguous 6h crossing recess as 4h before (b1+b2) + 2h after (b3) warns SPECIALTY_TIME_WINDOW
  const intWrongSplit = {
    ...base,
    entries: [
      { id: "iw1", courseId: "4A", day: "jueves" as const, blockId: "b1", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "iw2", courseId: "4A", day: "jueves" as const, blockId: "b2", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "iw3", courseId: "4A", day: "jueves" as const, blockId: "b3", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
    ],
  };
  assert.equal(
    validateAssignment(intWrongSplit, intWrongSplit.entries[2]).filter((v) => v.severity === "error").length,
    0
  );
  // Wait: b1 | r1 | b2 | r2 | b3 actually has BOTH r1 (2h + 4h!) AND r2 (4h + 2h!), so verify a true non-(2+4) sequence on 1h blocks:
  // h3, h4 | r2 | h5, h6 | alm | h7, h8 has 2h+4h via r2; h7, h8 | r3 | h9, h10 is only 4h; b2, b3, b4 is 5h.
  const wrongLunchSplitData = {
    ...base,
    blocks: ONE_HOUR_JEC_BLOCKS,
    teachers: base.teachers.map((t) =>
      t.id === "t-gas-2"
        ? {
            ...t,
            availability: {
              ...t.availability,
              jueves: ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10"],
            },
          }
        : t
    ),
    entries: [
      { id: "wl1", courseId: "4A", day: "jueves" as const, blockId: "h3", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "wl2", courseId: "4A", day: "jueves" as const, blockId: "h4", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "wl3", courseId: "4A", day: "jueves" as const, blockId: "h5", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "wl4", courseId: "4A", day: "jueves" as const, blockId: "h6", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "wl5", courseId: "4A", day: "jueves" as const, blockId: "h7", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
      { id: "wl6", courseId: "4A", day: "jueves" as const, blockId: "h8", subjectId: "sub-g4-int", teacherId: "t-gas-2" },
    ],
  };
  // Use custom 1h schedule with single 3h+3h break divider to assert warning fires when NOT 2+4
  const threeThreeBlocks: TimeBlock[] = [
    { id: "x1", label: "X1", startTime: "08:00", endTime: "08:45", kind: "class", pedagogicalHours: 1, order: 1 },
    { id: "x2", label: "X2", startTime: "08:45", endTime: "09:30", kind: "class", pedagogicalHours: 1, order: 2 },
    { id: "x3", label: "X3", startTime: "09:30", endTime: "10:15", kind: "class", pedagogicalHours: 1, order: 3 },
    { id: "xr", label: "Recreo", startTime: "10:15", endTime: "10:30", kind: "break", pedagogicalHours: 0, order: 4 },
    { id: "x4", label: "X4", startTime: "10:30", endTime: "11:15", kind: "class", pedagogicalHours: 1, order: 5 },
    { id: "x5", label: "X5", startTime: "11:15", endTime: "12:00", kind: "class", pedagogicalHours: 1, order: 6 },
    { id: "x6", label: "X6", startTime: "12:00", endTime: "12:45", kind: "class", pedagogicalHours: 1, order: 7 },
  ];
  const threeThreeData = {
    ...wrongLunchSplitData,
    blocks: threeThreeBlocks,
    teachers: base.teachers.map((t) =>
      t.id === "t-gas-2"
        ? {
            ...t,
            availability: {
              ...t.availability,
              jueves: ["x1", "x2", "x3", "x4", "x5", "x6"],
            },
          }
        : t
    ),
    entries: ["x1", "x2", "x3", "x4", "x5", "x6"].map((blockId, idx) => ({
      id: `tt-${idx}`,
      courseId: "4A",
      day: "jueves" as const,
      blockId,
      subjectId: "sub-g4-int",
      teacherId: "t-gas-2",
    })),
  };
  assert.ok(
    validateFullSchedule(threeThreeData).some(
      (v) => v.code === "SPECIALTY_TIME_WINDOW" && v.severity === "warning"
    )
  );
});

test("1-hour block JEC schedule allows 4h/6h specialty continuous subjects to override max-2h/day and cross recesses", () => {
  const base = createInitialGuacoldaData();
  const data1h = {
    ...base,
    blocks: ONE_HOUR_JEC_BLOCKS,
    teachers: base.teachers.map((t) => ({
      ...t,
      availability: {
        lunes: ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10"],
        martes: ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10"],
        miercoles: ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10"],
        jueves: ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10"],
        viernes: ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10"],
      },
    })),
    entries: [
      { id: "c1", courseId: "3B", day: "lunes" as const, blockId: "h1", subjectId: "sub-e3-cui", teacherId: "t-enf-1" },
      { id: "c2", courseId: "3B", day: "lunes" as const, blockId: "h2", subjectId: "sub-e3-cui", teacherId: "t-enf-1" },
      { id: "c3", courseId: "3B", day: "lunes" as const, blockId: "h3", subjectId: "sub-e3-cui", teacherId: "t-enf-1" },
      { id: "c4", courseId: "3B", day: "lunes" as const, blockId: "h4", subjectId: "sub-e3-cui", teacherId: "t-enf-1" },
      { id: "c5", courseId: "3B", day: "lunes" as const, blockId: "h5", subjectId: "sub-e3-cui", teacherId: "t-enf-1" },
    ],
  };

  // Adding the 6th contiguous 1h block must NOT trigger SAME_SUBJECT_SAME_DAY or CONSECUTIVE_HOURS_SPLIT
  const viols6 = validateAssignment(data1h, {
    courseId: "3B",
    day: "lunes",
    blockId: "h6",
    subjectId: "sub-e3-cui",
    teacherId: "t-enf-1",
  });
  assert.equal(
    viols6.filter((v) => v.severity === "error").length,
    0,
    `Expected 6th contiguous 1h block of sub-e3-cui to be valid, got: ${viols6.map((v) => `${v.code}:${v.message}`).join(" | ")}`
  );

  // findContiguousBlockSequencesForDay finds exact 2h+4h break-split sequence on 1h JEC schedule
  const splitSeqs = findContiguousBlockSequencesForDay(ONE_HOUR_JEC_BLOCKS, "lunes", 6, {
    allowCrossLunch: true,
    breakOnRecess: false,
    requireBreakSplit: { beforeHours: 2, afterHours: 4 },
  });
  assert.ok(splitSeqs.length > 0);
  assert.deepEqual(
    splitSeqs[0].map((b) => b.id),
    ["h1", "h2", "h3", "h4", "h5", "h6"]
  );

  // Auto-generating a 1-course 1h schedule with sub-g4-int places all 6h on one day in 2h+4h pattern
  const singleCourseData = {
    ...data1h,
    courses: data1h.courses.filter((c) => c.id === "4A"),
    requirements: data1h.requirements.filter((r) => r.courseId === "4A" && r.subjectId === "sub-g4-int"),
    entries: [],
  };
  const gen = autoGenerateSchedule(singleCourseData);
  assert.equal(gen.unplacedCount, 0);
  assert.equal(gen.entries.length, 6);
  const placedDay = gen.entries[0].day;
  assert.ok(gen.entries.every((e) => e.day === placedDay));
  assert.equal(
    matchesBreakSplitPattern(
      ONE_HOUR_JEC_BLOCKS,
      placedDay,
      gen.entries.map((e) => e.blockId),
      2,
      4
    ),
    true
  );
});

test("scheduling rules normalization, storage persistence, and impact summary include specialtyContinuousRules", () => {
  const norm = normalizeSchedulingRules({
    enforceSpecialtyContinuousRules: false,
    enforceSpecialtyTimeWindows: false,
    enforceInnovacionBreakSplitPattern: true,
  });
  assert.equal(norm.enforceSpecialtyContinuousRules, false);
  assert.equal(norm.enforceSpecialtyTimeWindows, false);
  assert.equal(norm.enforceInnovacionBreakSplitPattern, true);

  const data = createInitialGuacoldaData();
  const normalized = normalizeSchoolData(data);
  assert.ok(normalized);
  const intSubj = normalized.subjects.find((s) => s.id === "sub-g4-int")!;
  assert.equal(intSubj.allHoursContinuous, true);
  assert.equal(intSubj.continuousVariant, "continuous_break_split");
  assert.equal(intSubj.continuousSplitBeforeHours, 2);
  assert.equal(intSubj.continuousSplitAfterHours, 4);

  const medMapSubj = normalized.subjects.find((s) => s.id === "sub-e4-map")!;
  assert.equal(medMapSubj.allHoursContinuous, true);
  assert.equal(medMapSubj.continuousVariant, "same_day_flexible");

  const impacts = analyzeSchedulingRuleImpacts(data);
  const specImpact = impacts.find((i) => i.key === "specialtyContinuousRules");
  assert.ok(specImpact, "Expected specialtyContinuousRules impact card");
  assert.equal(specImpact.enabled, true);
  assert.equal(specImpact.category, "talleres");
});

test("Medicina Tradicional Mapuche omits max-2h/day and allows 4h together or split flexibly on Tuesday-only availability", () => {
  const base = createInitialGuacoldaData();

  // Teacher only available on Tuesday (martes)
  const tuesdayOnlyTeachers = base.teachers.map((t) =>
    t.id === "t-int-1"
      ? {
          ...t,
          availability: {
            lunes: [],
            martes: ["b1", "b2", "b3", "b4", "b5", "b6"],
            miercoles: [],
            jueves: [],
            viernes: [],
          },
        }
      : t
  );

  // 1. Validation allows 4h together (b1 + b2) AND split morning+afternoon (b1 + b5) on Tuesday
  const withMorning = {
    ...base,
    teachers: tuesdayOnlyTeachers,
    entries: [
      {
        id: "mm-1",
        courseId: "4B",
        day: "martes" as const,
        blockId: "b1",
        subjectId: "sub-e4-map",
        teacherId: "t-int-1",
      },
    ],
  };
  assert.equal(
    validateAssignment(withMorning, {
      courseId: "4B",
      day: "martes",
      blockId: "b2",
      subjectId: "sub-e4-map",
      teacherId: "t-int-1",
    }).filter((v) => v.severity === "error").length,
    0,
    "Should allow 4h together (b1+b2) for Medicina Tradicional Mapuche"
  );
  assert.equal(
    validateAssignment(withMorning, {
      courseId: "4B",
      day: "martes",
      blockId: "b5",
      subjectId: "sub-e4-map",
      teacherId: "t-int-1",
    }).filter((v) => v.severity === "error").length,
    0,
    "Should allow flexible 2h morning + 2h afternoon (b1+b5) on Tuesday without SAME_SUBJECT_SAME_DAY or CONSECUTIVE_HOURS_SPLIT"
  );

  // 2. Auto-scheduler places all 4h on Tuesday even when contiguous blocks are blocked by other classes
  const blockedMiddleData = {
    ...base,
    courses: base.courses.filter((c) => c.id === "4B"),
    teachers: tuesdayOnlyTeachers,
    requirements: base.requirements.filter(
      (r) => r.courseId === "4B" && r.subjectId === "sub-e4-map"
    ),
    entries: [
      // Block b2, b3, b6 so only b1 (morning) and b5 (afternoon) are free on Tuesday
      {
        id: "lock-b2",
        courseId: "4B",
        day: "martes" as const,
        blockId: "b2",
        subjectId: "sub-len",
        teacherId: "t-len-2",
      },
      {
        id: "lock-b3",
        courseId: "4B",
        day: "martes" as const,
        blockId: "b3",
        subjectId: "sub-mat",
        teacherId: "t-mat-2",
      },
      {
        id: "lock-b6",
        courseId: "4B",
        day: "martes" as const,
        blockId: "b6",
        subjectId: "sub-ing",
        teacherId: "t-ing-1",
      },
    ],
  };
  const genFlex = autoGenerateSchedule(blockedMiddleData, {
    keepExisting: true,
  });
  assert.equal(genFlex.unplacedCount, 0);
  const placedMap = genFlex.entries.filter((e) => e.subjectId === "sub-e4-map");
  assert.equal(placedMap.length, 2);
  assert.ok(placedMap.every((e) => e.day === "martes"));
  assert.deepEqual(
    placedMap.map((e) => e.blockId).sort(),
    ["b1", "b5"]
  );
  assert.equal(
    validateFullSchedule({ ...blockedMiddleData, entries: genFlex.entries }).filter(
      (v) => v.severity === "error"
    ).length,
    0
  );

  // 3. Also works in 1-hour-block JEC schedule (omits max-2h/day and allows 2h morning + 2h afternoon on Tuesday)
  const data1h = {
    ...base,
    blocks: ONE_HOUR_JEC_BLOCKS,
    teachers: base.teachers.map((t) =>
      t.id === "t-int-1"
        ? {
            ...t,
            availability: {
              lunes: [],
              martes: ["h1", "h2", "h7", "h8"],
              miercoles: [],
              jueves: [],
              viernes: [],
            },
          }
        : t
    ),
    courses: base.courses.filter((c) => c.id === "4B"),
    requirements: base.requirements.filter(
      (r) => r.courseId === "4B" && r.subjectId === "sub-e4-map"
    ),
    entries: [],
  };
  const gen1h = autoGenerateSchedule(data1h);
  assert.equal(gen1h.unplacedCount, 0);
  assert.equal(gen1h.entries.length, 4);
  assert.ok(gen1h.entries.every((e) => e.day === "martes"));
  assert.equal(
    validateFullSchedule({ ...data1h, entries: gen1h.entries }).filter(
      (v) => v.severity === "error"
    ).length,
    0
  );
});
