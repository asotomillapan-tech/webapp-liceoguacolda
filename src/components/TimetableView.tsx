import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  History,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  Course,
  DAYS_OF_WEEK,
  DayOfWeek,
  RuleViolation,
  SPECIALTY_LABELS,
  ScheduleEntry,
  SchedulingRulesConfig,
  SchoolData,
  TimeBlock,
  ViewSimulationState,
  getSubjectDivisionLabels,
  isDualDivisionSubject,
} from "../types/schedule";
import {
  DEFAULT_SCHEDULING_RULES,
  MissingHourFixAction,
  analyzeSchedulingRuleImpacts,
  diagnoseMissingScheduleHours,
  getClassBlocksForDay,
  getCourseCoverageStats,
  getEffectiveSchedulingRules,
  getHomeroomTeacherForCourse,
  formatMinutesAsHoursMinutes,
  getTeacherMineducHoursBreakdown,
  isBlockEnabledOnDay,
  validateFullSchedule,
} from "../utils/schedulerRules";
import {
  exportCourseScheduleExcel,
  exportCourseSchedulePDF,
  exportTeacherScheduleExcel,
  exportTeacherSchedulePDF,
} from "../utils/exporters";
import { SlotEditorModal } from "./SlotEditorModal";
import { TeacherHourlyTimeline } from "./TeacherHourlyTimeline";
import { SchedulingRulesPanel } from "./SchedulingRulesPanel";
import { ScheduleBackupsPanel } from "./ScheduleBackupsPanel";

interface TimetableViewProps {
  data: SchoolData;
  violations?: RuleViolation[];
  activeView?: ViewSimulationState;
  assignedCourseIds?: string[] | null;
  onSaveEntry: (entry: ScheduleEntry) => void;
  onDeleteEntry: (entryId: string) => void;
  onAutoGenerate: (mode: "fill" | "rebuild") => void;
  isGenerating?: boolean;
  onApplyMissingHourFix?: (action: MissingHourFixAction) => void;
  onUpdateSchedulingRules?: (rules: SchedulingRulesConfig) => void;
  onCreateBackup?: (label?: string) => void;
  onRestoreBackup?: (
    backupId: string,
    options?: { restoreRules?: boolean }
  ) => void;
  onDeleteBackup?: (backupId: string) => void;
  onClearCourse: (courseId: string) => void;
}

export function TimetableView({
  data,
  violations,
  activeView,
  assignedCourseIds = null,
  onSaveEntry,
  onDeleteEntry,
  onAutoGenerate,
  isGenerating = false,
  onApplyMissingHourFix,
  onUpdateSchedulingRules,
  onCreateBackup,
  onRestoreBackup,
  onDeleteBackup,
  onClearCourse,
}: TimetableViewProps) {
  const mode = activeView?.mode ?? "administrador";
  const isAdmin = mode === "administrador";
  const isTeacherOnly = mode === "docente";
  const isHomeroomTeacher = mode === "profesor_jefe";
  const isInspectorPiso = mode === "inspector_piso";
  const isCourseOnlyStaff =
    mode === "inspector_piso" ||
    mode === "inspector_general" ||
    mode === "coordinador_convivencia";

  const simulatedTeacher = useMemo(
    () =>
      (isTeacherOnly || isHomeroomTeacher) && activeView?.activeTeacherId
        ? data.teachers.find((t) => t.id === activeView.activeTeacherId) ?? null
        : null,
    [isTeacherOnly, isHomeroomTeacher, activeView, data.teachers]
  );
  const simulatedHomeroomCourseId = simulatedTeacher?.homeroomCourseId ?? null;

  const allowedCourses = useMemo(() => {
    if (isTeacherOnly) return [];
    if (isHomeroomTeacher) {
      if (!simulatedHomeroomCourseId) return [];
      const hr = data.courses.find((c) => c.id === simulatedHomeroomCourseId);
      return hr ? [hr] : [];
    }
    if (isInspectorPiso && assignedCourseIds && assignedCourseIds.length > 0) {
      const allowedSet = new Set(assignedCourseIds);
      return data.courses.filter((c) => allowedSet.has(c.id));
    }
    return data.courses;
  }, [
    isTeacherOnly,
    isHomeroomTeacher,
    simulatedHomeroomCourseId,
    isInspectorPiso,
    assignedCourseIds,
    data.courses,
  ]);

  const canSwitchCourses =
    isAdmin || (isCourseOnlyStaff && allowedCourses.length > 1);
  const canShowModeTabs =
    isAdmin || (isHomeroomTeacher && Boolean(simulatedHomeroomCourseId));

  const [searchParams] = useSearchParams();
  const [granularity, setGranularity] = useState<"week" | "day">("week");
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>("lunes");

  const [viewMode, setViewMode] = useState<"course" | "teacher">(() => {
    if (isTeacherOnly) return "teacher";
    if (isCourseOnlyStaff) return "course";
    if (isHomeroomTeacher) {
      const paramCourse = searchParams.get("course");
      if (paramCourse && paramCourse === simulatedHomeroomCourseId) {
        return "course";
      }
      return "teacher";
    }
    const paramTeacher = searchParams.get("teacher");
    if (paramTeacher && data.teachers.some((t) => t.id === paramTeacher)) {
      return "teacher";
    }
    return "course";
  });

  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => {
    const paramCourse = searchParams.get("course");
    if (paramCourse && allowedCourses.some((c) => c.id === paramCourse)) {
      return paramCourse;
    }
    return allowedCourses[0]?.id ?? "";
  });

  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(() => {
    if (isTeacherOnly || isHomeroomTeacher) {
      return simulatedTeacher?.id ?? "";
    }
    const paramTeacher = searchParams.get("teacher");
    if (paramTeacher && data.teachers.some((t) => t.id === paramTeacher)) {
      return paramTeacher;
    }
    return data.teachers[0]?.id ?? "";
  });

  const [editingSlot, setEditingSlot] = useState<{
    course: Course;
    day: DayOfWeek;
    block: TimeBlock;
    existingEntry?: ScheduleEntry;
  } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [expandAllMissing, setExpandAllMissing] = useState(false);
  const [showRulesPanel, setShowRulesPanel] = useState(
    () => searchParams.get("panel") === "reglas"
  );
  const [showBackupsPanel, setShowBackupsPanel] = useState(
    () => searchParams.get("panel") === "respaldos"
  );
  const scheduleBackups = data.scheduleBackups ?? [];

  const effectiveRules = useMemo(
    () => getEffectiveSchedulingRules(data.schedulingRules),
    [data.schedulingRules]
  );

  const missingDiagnostics = useMemo(
    () => (isAdmin ? diagnoseMissingScheduleHours(data) : []),
    [isAdmin, data]
  );

  const ruleImpacts = useMemo(
    () =>
      isAdmin
        ? analyzeSchedulingRuleImpacts(data, missingDiagnostics, violations)
        : [],
    [isAdmin, data, missingDiagnostics, violations]
  );

  const conflictingRulesCount = useMemo(
    () =>
      ruleImpacts.filter(
        (r) => r.blockingPendingCount > 0 || r.activeErrorCount > 0
      ).length,
    [ruleImpacts]
  );

  // Strictly show missing hours ONLY for the active course or teacher (never on complete courses)
  const visibleMissingDiagnostics = useMemo(() => {
    if (viewMode === "course") {
      if (!selectedCourseId) return [];
      return missingDiagnostics.filter(
        (item) => item.courseId === selectedCourseId
      );
    }
    if (!selectedTeacherId) return [];
    return missingDiagnostics.filter(
      (item) =>
        item.teacherId === selectedTeacherId ||
        item.secondaryTeacherId === selectedTeacherId
    );
  }, [missingDiagnostics, viewMode, selectedCourseId, selectedTeacherId]);

  const totalVisibleMissingHours = useMemo(
    () =>
      visibleMissingDiagnostics.reduce(
        (sum, item) => sum + item.missingHours,
        0
      ),
    [visibleMissingDiagnostics]
  );

  const allowedCoursesRef = useRef(allowedCourses);
  allowedCoursesRef.current = allowedCourses;
  const teachersRef = useRef(data.teachers);
  teachersRef.current = data.teachers;

  useEffect(() => {
    if (isTeacherOnly) {
      setViewMode("teacher");
      setSelectedTeacherId(simulatedTeacher?.id ?? "");
      return;
    }
    if (isHomeroomTeacher) {
      setSelectedTeacherId(simulatedTeacher?.id ?? "");
      if (simulatedHomeroomCourseId) {
        setSelectedCourseId(simulatedHomeroomCourseId);
        const paramCourse = searchParams.get("course");
        if (paramCourse === simulatedHomeroomCourseId) {
          setViewMode("course");
        }
      } else {
        setViewMode("teacher");
      }
      return;
    }
    if (isCourseOnlyStaff) {
      setViewMode("course");
      const paramCourse = searchParams.get("course");
      if (
        paramCourse &&
        allowedCoursesRef.current.some((c) => c.id === paramCourse)
      ) {
        setSelectedCourseId(paramCourse);
      } else if (
        !allowedCoursesRef.current.some((c) => c.id === selectedCourseId)
      ) {
        setSelectedCourseId(allowedCoursesRef.current[0]?.id ?? "");
      }
      return;
    }
    const paramCourse = searchParams.get("course");
    const paramTeacher = searchParams.get("teacher");
    const paramPanel = searchParams.get("panel");
    if (paramPanel === "reglas") {
      setShowRulesPanel(true);
    }
    if (
      paramTeacher &&
      teachersRef.current.some((t) => t.id === paramTeacher)
    ) {
      setSelectedTeacherId(paramTeacher);
      setViewMode("teacher");
    } else if (
      paramCourse &&
      allowedCoursesRef.current.some((c) => c.id === paramCourse)
    ) {
      setSelectedCourseId(paramCourse);
      setViewMode("course");
    }
  }, [
    searchParams,
    isTeacherOnly,
    isHomeroomTeacher,
    isCourseOnlyStaff,
    simulatedTeacher,
    simulatedHomeroomCourseId,
    selectedCourseId,
    allowedCourses,
  ]);

  const allViolations = useMemo(
    () => violations ?? validateFullSchedule(data),
    [violations, data]
  );
  const hardViolations = useMemo(
    () => allViolations.filter((v) => v.severity === "error"),
    [allViolations]
  );
  const violationEntryIds = useMemo(() => {
    const ids = new Set<string>();
    for (const v of hardViolations) {
      if (v.entryId) ids.add(v.entryId);
    }
    return ids;
  }, [hardViolations]);

  const subjectMap = useMemo(
    () => new Map(data.subjects.map((s) => [s.id, s])),
    [data.subjects]
  );
  const teacherMap = useMemo(
    () => new Map(data.teachers.map((t) => [t.id, t])),
    [data.teachers]
  );
  const courseMap = useMemo(
    () => new Map(data.courses.map((c) => [c.id, c])),
    [data.courses]
  );

  const selectedCourse =
    allowedCourses.find((c) => c.id === selectedCourseId) ??
    allowedCourses[0] ??
    null;
  const selectedTeacher =
    isTeacherOnly || isHomeroomTeacher
      ? simulatedTeacher
      : isAdmin
        ? teacherMap.get(selectedTeacherId) ?? data.teachers[0] ?? null
        : null;

  const courseEntryMap = useMemo(() => {
    const map = new Map<string, ScheduleEntry>();
    if (!selectedCourse) return map;
    for (const entry of data.entries) {
      if (entry.courseId === selectedCourse.id) {
        map.set(`${entry.day}|${entry.blockId}`, entry);
      }
    }
    return map;
  }, [data.entries, selectedCourse]);

  const teacherEntryMap = useMemo(() => {
    const map = new Map<string, ScheduleEntry>();
    if (!selectedTeacher) return map;
    for (const entry of data.entries) {
      if (
        entry.teacherId === selectedTeacher.id ||
        entry.secondaryTeacherId === selectedTeacher.id ||
        entry.supportTeacherId === selectedTeacher.id
      ) {
        map.set(`${entry.day}|${entry.blockId}`, entry);
      }
    }
    return map;
  }, [data.entries, selectedTeacher]);

  const stepCourse = (delta: -1 | 1) => {
    if (allowedCourses.length <= 1 || !selectedCourse) return;
    const idx = allowedCourses.findIndex((c) => c.id === selectedCourse.id);
    const nextIdx =
      (idx + delta + allowedCourses.length) % allowedCourses.length;
    setSelectedCourseId(allowedCourses[nextIdx].id);
    setConfirmClear(false);
  };

  const stepTeacher = (delta: -1 | 1) => {
    if (!isAdmin || data.teachers.length <= 1 || !selectedTeacher) return;
    const idx = data.teachers.findIndex((t) => t.id === selectedTeacher.id);
    const nextIdx = (idx + delta + data.teachers.length) % data.teachers.length;
    setSelectedTeacherId(data.teachers[nextIdx].id);
  };

  const courseCoverage = useMemo(
    () =>
      selectedCourse
        ? getCourseCoverageStats(data, selectedCourse.id)
        : null,
    [data, selectedCourse]
  );

  const homeroomTeacher = selectedCourse
    ? getHomeroomTeacherForCourse(data.teachers, selectedCourse.id)
    : undefined;

  const teacherHoursBreakdown = useMemo(
    () =>
      selectedTeacher
        ? getTeacherMineducHoursBreakdown(
            selectedTeacher,
            data.entries,
            data.blocks
          )
        : null,
    [selectedTeacher, data.entries, data.blocks]
  );

  const teacherAvailableTotal = useMemo(() => {
    if (!selectedTeacher) return 0;
    return DAYS_OF_WEEK.reduce(
      (sum, d) => sum + (selectedTeacher.availability[d.id]?.length ?? 0),
      0
    );
  }, [selectedTeacher]);

  const visibleDays = useMemo(
    () =>
      granularity === "day"
        ? DAYS_OF_WEEK.filter((d) => d.id === selectedDay)
        : DAYS_OF_WEEK,
    [granularity, selectedDay]
  );

  const handleOpenCellEditor = (day: DayOfWeek, block: TimeBlock) => {
    if (!isAdmin) return;
    if (block.kind !== "class" || !isBlockEnabledOnDay(block, day)) return;
    const slotKey = `${day}|${block.id}`;
    if (viewMode === "course" && selectedCourse) {
      const existing = courseEntryMap.get(slotKey);
      setEditingSlot({
        course: selectedCourse,
        day,
        block,
        existingEntry: existing,
      });
    } else if (viewMode === "teacher" && selectedTeacher) {
      const existing = teacherEntryMap.get(slotKey);
      if (existing) {
        const course = courseMap.get(existing.courseId);
        if (course) {
          setEditingSlot({
            course,
            day,
            block,
            existingEntry: existing,
          });
        }
      }
    }
  };

  const handleQuickCreateSlot = () => {
    if (!selectedCourse) return;

    for (const day of DAYS_OF_WEEK) {
      const dayClassBlocks = getClassBlocksForDay(data.blocks, day.id);
      for (const block of dayClassBlocks) {
        const occupied = data.entries.some(
          (e) =>
            e.courseId === selectedCourse.id &&
            e.day === day.id &&
            e.blockId === block.id
        );
        if (!occupied) {
          const baseBlock =
            data.blocks.find((b) => b.id === block.id) ?? block;
          setEditingSlot({
            course: selectedCourse,
            day: day.id,
            block: baseBlock,
          });
          return;
        }
      }
    }

    for (const day of DAYS_OF_WEEK) {
      const dayClassBlocks = getClassBlocksForDay(data.blocks, day.id);
      if (dayClassBlocks.length > 0) {
        const firstBlock =
          data.blocks.find((b) => b.id === dayClassBlocks[0].id) ??
          dayClassBlocks[0];
        const existing = data.entries.find(
          (e) =>
            e.courseId === selectedCourse.id &&
            e.day === day.id &&
            e.blockId === firstBlock.id
        );
        setEditingSlot({
          course: selectedCourse,
          day: day.id,
          block: firstBlock,
          existingEntry: existing,
        });
        return;
      }
    }
  };

  const activeDownloadTargetLabel =
    viewMode === "course"
      ? selectedCourse?.name ?? "curso"
      : selectedTeacher?.name ?? "profesor";

  return (
    <div className="space-y-6">
      {/* Top Control Bar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Day / Week + Mode Tabs */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="tablist"
              aria-label="Escala temporal"
              className="inline-flex items-center p-1 rounded-2xl bg-[#F3F4F6]"
            >
              {(
                [
                  { id: "day", label: "Día" },
                  { id: "week", label: "Semana" },
                ] as const
              ).map((item) => {
                const active = granularity === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setGranularity(item.id)}
                    className={`relative min-h-[36px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? "text-white"
                        : "text-[#4B5563] hover:text-[#111318]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="timetable-granularity-pill"
                        transition={{
                          type: "spring",
                          stiffness: 480,
                          damping: 36,
                        }}
                        className="absolute inset-0 rounded-xl bg-[#111318]"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {canShowModeTabs && (
              <div
                role="tablist"
                aria-label="Modo de visualización del horario"
                className="inline-flex items-center p-1 rounded-2xl bg-[#F3F4F6]"
              >
                {(
                  isHomeroomTeacher && simulatedHomeroomCourseId
                    ? ([
                        { id: "teacher", label: "Mi Horario" },
                        { id: "course", label: "Horario Jefatura" },
                      ] as const)
                    : ([
                        { id: "course", label: "Por Curso" },
                        { id: "teacher", label: "Por Profesor" },
                      ] as const)
                ).map((item) => {
                  const active = viewMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setViewMode(item.id);
                        setConfirmClear(false);
                      }}
                      className={`relative min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? "bg-white text-[#111318] shadow-xs"
                          : "text-[#6B7280] hover:text-[#111318]"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Center: Stepper Selector */}
          <div className="flex items-center gap-1.5 min-w-0 max-w-full">
            {viewMode === "course" && selectedCourse && canSwitchCourses && (
              <>
                <button
                  type="button"
                  onClick={() => stepCourse(-1)}
                  aria-label="Curso anterior"
                  className="h-10 w-10 rounded-xl border border-black/8 bg-white hover:bg-[#F6F7F9] flex items-center justify-center text-[#111318] shrink-0"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <label htmlFor="select-course" className="sr-only">
                  Seleccionar curso
                </label>
                <select
                  id="select-course"
                  value={selectedCourse.id}
                  onChange={(e) => {
                    setSelectedCourseId(e.target.value);
                    setConfirmClear(false);
                  }}
                  className="min-h-[40px] max-w-[260px] sm:max-w-xs truncate rounded-xl border border-transparent hover:border-black/10 bg-[#F6F7F9] px-3.5 py-1.5 text-sm font-semibold text-[#111318] focus:border-[#111318] focus:bg-white focus:outline-none"
                >
                  {allowedCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {SPECIALTY_LABELS[c.specialty]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => stepCourse(1)}
                  aria-label="Curso siguiente"
                  className="h-10 w-10 rounded-xl border border-black/8 bg-white hover:bg-[#F6F7F9] flex items-center justify-center text-[#111318] shrink-0"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            )}

            {viewMode === "teacher" && selectedTeacher && isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => stepTeacher(-1)}
                  aria-label="Profesor anterior"
                  className="h-10 w-10 rounded-xl border border-black/8 bg-white hover:bg-[#F6F7F9] flex items-center justify-center text-[#111318] shrink-0"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <label htmlFor="select-teacher" className="sr-only">
                  Seleccionar profesor
                </label>
                <select
                  id="select-teacher"
                  value={selectedTeacher.id}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  className="min-h-[40px] max-w-[260px] sm:max-w-xs truncate rounded-xl border border-transparent hover:border-black/10 bg-[#F6F7F9] px-3.5 py-1.5 text-sm font-semibold text-[#111318] focus:border-[#111318] focus:bg-white focus:outline-none"
                >
                  <optgroup label="Profesores de Asignatura">
                    {data.teachers
                      .filter((t) => t.role === "asignatura")
                      .map((t) => {
                        const hrName = t.homeroomCourseId
                          ? data.courses.find(
                              (c) => c.id === t.homeroomCourseId
                            )?.name ?? t.homeroomCourseId
                          : null;
                        return (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {hrName ? ` (Jefatura ${hrName})` : ""}
                          </option>
                        );
                      })}
                  </optgroup>
                  <optgroup label="Educación Diferencial (PIE)">
                    {data.teachers
                      .filter((t) => t.role === "diferencial")
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </optgroup>
                </select>
                <button
                  type="button"
                  onClick={() => stepTeacher(1)}
                  aria-label="Profesor siguiente"
                  className="h-10 w-10 rounded-xl border border-black/8 bg-white hover:bg-[#F6F7F9] flex items-center justify-center text-[#111318] shrink-0"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          {/* Right: Primary CTAs */}
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && onUpdateSchedulingRules && (
              <button
                type="button"
                aria-expanded={showRulesPanel}
                onClick={() => setShowRulesPanel((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap ${
                  showRulesPanel
                    ? "bg-[#0E4D64] text-white border-[#0E4D64]"
                    : conflictingRulesCount > 0
                      ? "bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]"
                      : "bg-white hover:bg-[#F6F7F9] text-[#111318] border-black/12"
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                <span>
                  Reglas de horario
                  {conflictingRulesCount > 0
                    ? ` (${conflictingRulesCount})`
                    : ""}
                </span>
              </button>
            )}
            {isAdmin && onCreateBackup && onRestoreBackup && onDeleteBackup && (
              <button
                type="button"
                aria-expanded={showBackupsPanel}
                onClick={() => setShowBackupsPanel((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap ${
                  showBackupsPanel
                    ? "bg-[#0E4D64] text-white border-[#0E4D64]"
                    : "bg-white hover:bg-[#F6F7F9] text-[#111318] border-black/12"
                }`}
              >
                <History className="h-4 w-4" aria-hidden="true" />
                <span>
                  Respaldos
                  {scheduleBackups.length > 0
                    ? ` (${scheduleBackups.length})`
                    : ""}
                </span>
              </button>
            )}
            {viewMode === "course" && isAdmin ? (
              <button
                type="button"
                onClick={handleQuickCreateSlot}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#111318] text-white text-xs sm:text-sm font-semibold hover:bg-[#262932] transition-colors whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Asignar bloque</span>
              </button>
            ) : (
              viewMode === "teacher" &&
              selectedTeacher && (
                <button
                  type="button"
                  onClick={() =>
                    exportTeacherSchedulePDF(data, selectedTeacher.id)
                  }
                  aria-label={`Descargar horario de ${selectedTeacher.name} en PDF`}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#111318] text-white text-xs sm:text-sm font-semibold hover:bg-[#262932] transition-colors whitespace-nowrap"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isAdmin ? "Descargar PDF Docente" : "Descargar Mi Horario PDF"}
                  </span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Day selector strip when in "Día" mode */}
        {granularity === "day" && (
          <div className="flex items-center gap-1.5 overflow-x-auto touch-scroll-x">
            {DAYS_OF_WEEK.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedDay(d.id)}
                className={`min-h-[36px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  selectedDay === d.id
                    ? "bg-[#111318] text-white"
                    : "bg-[#F6F7F9] text-[#4B5563] hover:text-[#111318]"
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}

        {/* Secondary Action & Context Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F6F7F9] px-4 py-3 text-xs text-[#4B5563]">
          {viewMode === "course" && selectedCourse && courseCoverage ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-bold text-[#111318]">
                {selectedCourse.name}
              </span>
              <span aria-hidden="true" className="text-black/20">
                ·
              </span>
              <span>
                Prof. Jefe:{" "}
                <strong className="font-semibold text-[#111318]">
                  {homeroomTeacher?.name ?? "Sin asignar"}
                </strong>
              </span>
              {isAdmin && (
                <>
                  <span aria-hidden="true" className="text-black/20">
                    ·
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#111318]">
                    {courseCoverage.totalAssigned}/{courseCoverage.totalRequired}{" "}
                    hrs ped. ({courseCoverage.percent}%)
                  </span>
                  <span aria-hidden="true" className="text-black/20">
                    ·
                  </span>
                  {hardViolations.length === 0 ? (
                    <span className="inline-flex items-center gap-1 text-[#14532D] font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Sin conflictos
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#B91C1C] font-semibold tabular-nums">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      {hardViolations.length} conflicto
                      {hardViolations.length > 1 ? "s" : ""}
                    </span>
                  )}
                </>
              )}
            </div>
          ) : selectedTeacher ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-bold text-[#111318]">
                {selectedTeacher.name}
              </span>
              <span aria-hidden="true" className="text-black/20">
                ·
              </span>
              <span>
                {selectedTeacher.role === "diferencial"
                  ? "Educación Diferencial (PIE)"
                  : "Profesor de Asignatura"}
              </span>
              <span aria-hidden="true" className="text-black/20">
                ·
              </span>
              {teacherHoursBreakdown && (
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    teacherHoursBreakdown.hasNegativeNonTeaching
                      ? "text-red-700"
                      : teacherHoursBreakdown.exceedsMineducMax
                        ? "text-amber-700"
                        : "text-[#111318]"
                  }`}
                >
                  {teacherHoursBreakdown.totalLectivasHours}/
                  {teacherHoursBreakdown.mineducMaxPedagogicalHours} hrs ped.
                  {teacherHoursBreakdown.pieHours > 0
                    ? ` (${teacherHoursBreakdown.lectivasHours}+${teacherHoursBreakdown.pieHours} PIE)`
                    : ""}{" "}
                  · {teacherHoursBreakdown.chronologicalHours}h cron. · Rec.{" "}
                  {formatMinutesAsHoursMinutes(
                    teacherHoursBreakdown.breakMinutes
                  )}{" "}
                  · No lect.{" "}
                  {formatMinutesAsHoursMinutes(
                    teacherHoursBreakdown.nonTeachingMinutes
                  )}{" "}
                  · {teacherAvailableTotal} blq. disp.
                  {teacherHoursBreakdown.exceedsMineducMax
                    ? " · Sobre tope MINEDUC"
                    : teacherHoursBreakdown.hasNegativeNonTeaching
                      ? " · Déficit no lectivo"
                      : ""}
                </span>
              )}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onAutoGenerate("fill")}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-xl bg-white hover:bg-black/5 disabled:opacity-60 disabled:cursor-not-allowed text-xs font-semibold text-[#111318] border border-black/8 transition-colors whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isGenerating ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>{isGenerating ? "Reorganizando…" : "Completar"}</span>
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onAutoGenerate("rebuild")}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-xl bg-white hover:bg-black/5 disabled:opacity-60 disabled:cursor-not-allowed text-xs font-semibold text-[#111318] border border-black/8 transition-colors whitespace-nowrap"
                >
                  {isGenerating ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isGenerating ? "Reorganizando…" : "Reorganizar"}</span>
                </button>
              </>
            )}

            {((viewMode === "course" && selectedCourse) ||
              (viewMode === "teacher" && selectedTeacher)) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (viewMode === "course" && selectedCourse) {
                      exportCourseSchedulePDF(data, selectedCourse.id);
                    } else if (viewMode === "teacher" && selectedTeacher) {
                      exportTeacherSchedulePDF(data, selectedTeacher.id);
                    }
                  }}
                  aria-label={`Descargar horario de ${activeDownloadTargetLabel} en PDF`}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-xl bg-white hover:bg-black/5 text-xs font-semibold text-[#111318] border border-black/8 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Descargar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (viewMode === "course" && selectedCourse) {
                      exportCourseScheduleExcel(data, selectedCourse.id);
                    } else if (viewMode === "teacher" && selectedTeacher) {
                      exportTeacherScheduleExcel(data, selectedTeacher.id);
                    }
                  }}
                  aria-label={`Descargar horario de ${activeDownloadTargetLabel} en Excel`}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-xl bg-white hover:bg-black/5 text-xs font-semibold text-[#111318] border border-black/8 transition-colors whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Excel</span>
                </button>
              </>
            )}

            {isAdmin &&
              viewMode === "course" &&
              selectedCourse &&
              (confirmClear ? (
                <span className="inline-flex items-center gap-1.5 pl-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClearCourse(selectedCourse.id);
                      setConfirmClear(false);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#B91C1C] text-white font-semibold"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-[#6B7280] hover:text-[#111318]"
                  >
                    Cancelar
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  aria-label="Limpiar horario del curso"
                  className="inline-flex items-center justify-center h-[34px] w-[34px] rounded-xl bg-white border border-black/8 text-[#6B7280] hover:text-[#B91C1C] hover:border-[#FECACA] transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ))}
          </div>
        </div>
      </div>

      {/* Conflict Alert Panel (Admin only) */}
      {isAdmin && hardViolations.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FDF2F2] border border-[#FECACA] p-4 space-y-1.5"
        >
          <p className="text-xs font-bold text-[#991B1B]">
            Conflictos detectados en el horario actual
          </p>
          <ul className="space-y-1 text-xs text-[#B91C1C] list-disc pl-5">
            {hardViolations.slice(0, 6).map((v, idx) => (
              <li key={`${v.code}-${idx}`}>{v.message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Configurable Scheduling Rules Panel (Admin only) */}
      {isAdmin && showRulesPanel && onUpdateSchedulingRules && (
        <SchedulingRulesPanel
          rules={effectiveRules}
          impacts={ruleImpacts}
          isGenerating={isGenerating}
          onChangeRules={onUpdateSchedulingRules}
          onResetRules={() =>
            onUpdateSchedulingRules({ ...DEFAULT_SCHEDULING_RULES })
          }
          onReorganize={() => onAutoGenerate("rebuild")}
          onClose={() => setShowRulesPanel(false)}
        />
      )}

      {/* Schedule Backups / Safe Points Panel (Admin only) */}
      {isAdmin &&
        showBackupsPanel &&
        onCreateBackup &&
        onRestoreBackup &&
        onDeleteBackup && (
          <ScheduleBackupsPanel
            backups={scheduleBackups}
            currentEntries={data.entries}
            isGenerating={isGenerating}
            onCreateBackup={onCreateBackup}
            onRestoreBackup={onRestoreBackup}
            onDeleteBackup={onDeleteBackup}
            onClose={() => setShowBackupsPanel(false)}
          />
        )}

      {/* Missing Hours Diagnostic Panel (Admin only, strictly when active course/teacher has missing hours) */}
      {isAdmin && visibleMissingDiagnostics.length > 0 && (
        <section
          aria-label="Diagnóstico de horas sin asignar"
          className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#92400E]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Horas pendientes por asignar ({totalVisibleMissingHours} h en{" "}
                  {visibleMissingDiagnostics.length}{" "}
                  {visibleMissingDiagnostics.length === 1
                    ? "asignatura"
                    : "asignaturas"}
                  )
                </span>
              </p>
              <p className="text-[11px] text-[#78350F]">
                Motivos y sugerencias verificadas que no generan nuevos conflictos de horario.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {(expandAllMissing
              ? visibleMissingDiagnostics
              : visibleMissingDiagnostics.slice(0, 4)
            ).map((item) => {
              const isCurrentCourse =
                viewMode === "course" && selectedCourseId === item.courseId;
              return (
                <div
                  key={`${item.courseId}|${item.subjectId}`}
                  className="rounded-xl bg-white/90 border border-[#FCD34D]/60 p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-bold text-[#111318]">
                        {item.courseName} · {item.subjectName}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#B45309] tabular-nums">
                        {item.assignedHours}/{item.requiredHours} h (faltan{" "}
                        {item.missingHours} h)
                      </span>
                      {item.teacherName && (
                        <span className="text-[11px] text-[#6B7280]">
                          {item.teacherName}
                          {item.secondaryTeacherName
                            ? ` / ${item.secondaryTeacherName}`
                            : ""}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!isCurrentCourse && (
                        <button
                          type="button"
                          onClick={() => {
                            setViewMode("course");
                            setSelectedCourseId(item.courseId);
                          }}
                          className="text-[11px] font-semibold text-[#0E4D64] hover:underline whitespace-nowrap"
                        >
                          Ir al curso
                        </button>
                      )}
                      {item.recommendedFix && onApplyMissingHourFix ? (
                        <button
                          type="button"
                          onClick={() =>
                            onApplyMissingHourFix(item.recommendedFix!)
                          }
                          title={item.recommendedFix.description}
                          className="inline-flex items-center gap-1.5 min-h-[30px] px-2.5 py-1 rounded-lg bg-[#0E4D64] hover:bg-[#0B3D50] text-white text-[11px] font-semibold transition-colors whitespace-nowrap"
                        >
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Aplicar cambio sugerido</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isGenerating}
                          onClick={() => onAutoGenerate("rebuild")}
                          className="inline-flex items-center gap-1.5 min-h-[30px] px-2.5 py-1 rounded-lg bg-white hover:bg-[#FEF3C7] disabled:opacity-60 border border-[#F59E0B]/50 text-[#92400E] text-[11px] font-semibold transition-colors whitespace-nowrap"
                        >
                          <RefreshCw
                            className={`h-3 w-3 shrink-0 ${isGenerating ? "animate-spin" : ""}`}
                            aria-hidden="true"
                          />
                          <span>Reorganizar horario</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-0.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#92400E]">
                        Por qué no se asignó
                      </p>
                      <ul className="space-y-0.5 text-[11px] text-[#78350F] list-disc pl-4">
                        {item.reasons.map((reason, idx) => (
                          <li key={idx}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="space-y-0.5">
                      <p
                        className={`text-[10px] font-semibold uppercase tracking-wide ${
                          item.recommendedFix
                            ? "text-[#0E4D64]"
                            : "text-[#6B7280]"
                        }`}
                      >
                        {item.recommendedFix
                          ? "Sugerencia aplicable sin conflictos"
                          : "Sin cambio automático posible (requiere ajuste manual)"}
                      </p>
                      <ul className="space-y-0.5 text-[11px] text-[#1F2937] list-disc pl-4">
                        {item.suggestions.map((tip, idx) => (
                          <li key={idx}>{tip}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {visibleMissingDiagnostics.length > 4 && (
            <button
              type="button"
              onClick={() => setExpandAllMissing((v) => !v)}
              className="text-[11px] font-semibold text-[#92400E] hover:underline"
            >
              {expandAllMissing
                ? "Mostrar menos"
                : `Ver ${visibleMissingDiagnostics.length - 4} pendientes más`}
            </button>
          )}
        </section>
      )}

      {/* Unlinked Teacher Empty State */}
      {(isTeacherOnly || isHomeroomTeacher) &&
      viewMode === "teacher" &&
      !selectedTeacher ? (
        <div className="rounded-2xl border border-black/8 bg-[#F9FAFB] p-8 text-center space-y-1.5">
          <p className="font-display text-sm font-bold text-[#111318]">
            Tu cuenta aún no está vinculada a un perfil docente
          </p>
          <p className="text-xs text-[#6B7280] max-w-md mx-auto">
            Solicita al Administrador que vincule tu cuenta con tu perfil en el horario para ver y descargar tus clases semanales.
          </p>
        </div>
      ) : viewMode === "teacher" && selectedTeacher ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F6F7F9] border border-black/6 text-[11px] text-[#4B5563]">
            <span>
              Vista distribuida por hora real según la jornada guardada de cada día. El desfase de entrada y salida es visible entre columnas.
            </span>
            <span className="font-mono text-[10px] text-[#6B7280] tabular-nums whitespace-nowrap">
              {granularity === "week" ? "Lunes a Viernes" : visibleDays[0]?.label}
            </span>
          </div>
          <TeacherHourlyTimeline
            mode="schedule"
            data={data}
            teacher={selectedTeacher}
            visibleDays={visibleDays}
            entryMap={teacherEntryMap}
            courseMap={courseMap}
            subjectMap={subjectMap}
            interactive={isAdmin}
            onSelectClassBlock={(day, block) => handleOpenCellEditor(day, block)}
          />
        </div>
      ) : viewMode === "course" && selectedCourse ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F6F7F9] border border-black/6 text-[11px] text-[#4B5563]">
            <span>
              Cronograma ordenado por hora real (Días × Horas) según la jornada guardada de cada día.
            </span>
            <span className="font-mono text-[10px] text-[#6B7280] tabular-nums whitespace-nowrap">
              {granularity === "week" ? "Lunes a Viernes" : visibleDays[0]?.label}
            </span>
          </div>
          <TeacherHourlyTimeline
            mode="course"
            data={data}
            course={selectedCourse}
            visibleDays={visibleDays}
            entryMap={courseEntryMap}
            subjectMap={subjectMap}
            teacherMap={teacherMap}
            violationEntryIds={violationEntryIds}
            interactive={isAdmin}
            onSelectClassBlock={(day, block) => handleOpenCellEditor(day, block)}
          />
        </div>
      ) : null}

      {/* Course Curriculum Coverage Breakdown (Admin only) */}
      {isAdmin && viewMode === "course" && selectedCourse && courseCoverage && (
        <div className="rounded-3xl bg-white border border-black/8 overflow-hidden">
          <div className="px-5 py-4 border-b border-black/6 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#111318]">
                Cobertura semanal — {selectedCourse.name}
              </h3>
              <p className="text-xs text-[#6B7280]">
                Horas pedagógicas asignadas versus plan de estudios oficial (42
                hrs)
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-[#111318] tabular-nums">
              {selectedCourse.grade >= 3
                ? `General ${courseCoverage.planGeneralHours}h + TP ${courseCoverage.specialtyHours}h · `
                : ""}
              {courseCoverage.totalAssigned} / {courseCoverage.totalRequired}{" "}
              hrs
            </span>
          </div>
          <div className="overflow-x-auto touch-scroll-x">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F6F7F9] text-xs font-semibold text-[#6B7280]">
                  <th className="px-5 py-3">Asignatura / Módulo</th>
                  <th className="px-4 py-3">Docente</th>
                  <th className="px-4 py-3">PIE</th>
                  <th className="px-4 py-3 text-right">Horas</th>
                  <th className="px-5 py-3 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6 text-xs">
                {courseCoverage.items.map((item) => {
                  const teacher = data.teachers.find(
                    (t) => t.id === item.requirement.preferredTeacherId
                  );
                  const secondaryTeacher = item.requirement.secondaryTeacherId
                    ? data.teachers.find(
                        (t) => t.id === item.requirement.secondaryTeacherId
                      )
                    : undefined;
                  const isDual = isDualDivisionSubject(item.subject);
                  const [div1Label, div2Label] = getSubjectDivisionLabels(item.subject);
                  const support = item.requirement.supportTeacherId
                    ? data.teachers.find(
                        (t) => t.id === item.requirement.supportTeacherId
                      )
                    : undefined;
                  const complete = item.assigned >= item.required;
                  return (
                    <tr
                      key={item.requirement.subjectId}
                      className="hover:bg-[#FAFAFB]"
                    >
                      <td className="px-5 py-3 font-medium text-[#111318]">
                        <span className="font-mono text-[11px] text-[#6B7280] mr-2">
                          {item.subject?.code}
                        </span>
                        {item.subject?.name}
                      </td>
                      <td className="px-4 py-3 text-[#4B5563]">
                        {isDual ? (
                          <div className="space-y-0.5 text-[11px]">
                            <p>
                              <span className="font-semibold text-[#111318]">
                                {div1Label}:
                              </span>{" "}
                              {teacher?.name ?? "Sin asignar"}
                            </p>
                            <p>
                              <span className="font-semibold text-[#111318]">
                                {div2Label}:
                              </span>{" "}
                              {secondaryTeacher?.name ?? "Sin asignar"}
                            </p>
                          </div>
                        ) : (
                          teacher?.name ?? "Sin asignar"
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#4B5563]">
                        {support ? (
                          <span className="text-[#92400E] font-medium">
                            {support.name} ({item.supportedCount} blq.)
                          </span>
                        ) : (
                          <span className="text-[#9CA3AF]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#111318]">
                        {item.assigned} / {item.required} h
                      </td>
                      <td className="px-5 py-3 text-right font-semibold">
                        {complete ? (
                          <span className="text-[#14532D]">Completo</span>
                        ) : (
                          <span className="text-[#92400E]">
                            Faltan {item.remaining} h
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editingSlot && (
        <SlotEditorModal
          data={data}
          course={editingSlot.course}
          day={editingSlot.day}
          block={editingSlot.block}
          existingEntry={editingSlot.existingEntry}
          onSave={(entry) => {
            onSaveEntry(entry);
            setEditingSlot(null);
          }}
          onDelete={(entryId) => {
            onDeleteEntry(entryId);
            setEditingSlot(null);
          }}
          onClose={() => setEditingSlot(null)}
        />
      )}
    </div>
  );
}
