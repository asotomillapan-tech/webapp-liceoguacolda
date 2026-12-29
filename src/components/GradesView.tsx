import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Lock,
  LockOpen,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  DailyAttendanceRecord,
  GradePeriod,
  SPECIALTY_LABELS,
  SchoolData,
  SemesterNumber,
  Student,
  Subject,
  ViewSimulationState,
  getSubjectDivisionLabels,
  isDualDivisionSubject,
  isSpecialtySubject,
} from "../types/schedule";
import {
  computeStudentAttendanceStats,
  formatPercent,
  getLocalChileTodayIso,
} from "../utils/attendanceRules";
import {
  StudentCourseSummary,
  buildGradeLookup,
  calculateAnnualSubjectAverage,
  calculateSemesterSubjectAverage,
  canEditCourseSubject,
  canViewCourseSummary,
  formatGrade,
  formatStudentFullName,
  getColumnConfig,
  getCourseSummaries,
  getGradebook,
  getOrderedSubjectsForCourse,
  getStudentDivision,
  getStudentsForCourse,
  getTeacherDivisionForSubject,
  getTeacherTaughtPairs,
  isColumnLocked,
  makeGradeKey,
  parseBulkStudentsText,
  parseGradeInput,
} from "../utils/gradesRules";
import {
  exportCourseGradesSummaryPDF,
  exportStudentReportPDF,
  exportSubjectGradeSheetPDF,
} from "../utils/gradesExporters";
import { sortCoursesByLevel } from "../utils/schedulerRules";

interface GradesViewProps {
  data: SchoolData;
  activeView: ViewSimulationState;
  attendanceRecords?: DailyAttendanceRecord[];
  todayIso?: string;
  onSetGrade: (
    studentId: string,
    courseId: string,
    subjectId: string,
    semester: SemesterNumber,
    slotIndex: number,
    value: number | null
  ) => void;
  onAddColumn: (courseId: string, subjectId: string, semester: SemesterNumber) => void;
  onRemoveLastEmptyColumn: (
    courseId: string,
    subjectId: string,
    semester: SemesterNumber
  ) => void;
  onToggleColumnLock: (
    courseId: string,
    subjectId: string,
    semester: SemesterNumber,
    slotIndex: number
  ) => void;
  onMoveCourseSubject: (
    courseId: string,
    subjectId: string,
    direction: "up" | "down"
  ) => void;
  onResetCourseSubjectOrder: (courseId: string) => void;
  onSaveStudent: (student: Student) => void;
  onDeleteStudent: (studentId: string) => void;
  onBulkAddStudents: (
    courseId: string,
    parsed: Array<{ apellidoPaterno: string; apellidoMaterno: string; nombres: string }>
  ) => void;
  onSetStudentDivision?: (
    courseId: string,
    subjectId: string,
    studentId: string,
    division: 0 | 1 | null
  ) => void;
  onSplitCourseEvenly?: (courseId: string, subjectId: string) => void;
}

type GradesTab = "asignatura" | "curso" | "nomina";

function RiskStatusCell({ summary }: { summary: StudentCourseSummary }) {
  const { risk } = summary;
  if (risk.status === "sin_notas") {
    return <span className="text-xs text-[#9CA3AF]">Sin notas</span>;
  }
  if (risk.status === "reprobado_automatico") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#A5000E] whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{risk.shortLabel}</span>
      </span>
    );
  }
  if (risk.isAtRisk) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309] whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{risk.shortLabel}</span>
      </span>
    );
  }
  if (risk.status === "promovido_obs") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#374151] whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D] shrink-0" aria-hidden="true" />
        <span>{risk.shortLabel}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] whitespace-nowrap">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{risk.shortLabel}</span>
    </span>
  );
}

export function GradesView({
  data,
  activeView,
  attendanceRecords = [],
  todayIso,
  onSetGrade,
  onAddColumn,
  onRemoveLastEmptyColumn,
  onToggleColumnLock,
  onMoveCourseSubject,
  onResetCourseSubjectOrder,
  onSaveStudent,
  onDeleteStudent,
  onBulkAddStudents,
  onSetStudentDivision,
  onSplitCourseEvenly,
}: GradesViewProps) {
  const [searchParams] = useSearchParams();
  const isAdmin = activeView.mode === "administrador";
  const isHomeroomTeacher = activeView.mode === "profesor_jefe";
  const activeTeacher = useMemo(
    () =>
      activeView.activeTeacherId
        ? data.teachers.find((t) => t.id === activeView.activeTeacherId) ?? null
        : null,
    [data.teachers, activeView.activeTeacherId]
  );

  const sortedCourses = useMemo(
    () => sortCoursesByLevel(data.courses, "asc"),
    [data.courses]
  );

  const taughtPairs = useMemo(() => {
    if (isAdmin || !activeTeacher) return [];
    return getTeacherTaughtPairs(data, activeTeacher.id);
  }, [isAdmin, activeTeacher, data]);

  const availableCoursesForSubjectTab = useMemo(() => {
    if (isAdmin) return sortedCourses;
    const allowedIds = new Set(taughtPairs.map((p) => p.courseId));
    return sortedCourses.filter((c) => allowedIds.has(c.id));
  }, [isAdmin, sortedCourses, taughtPairs]);

  const canAccessCourseTab = isAdmin || (isHomeroomTeacher && Boolean(activeTeacher?.homeroomCourseId));

  const [tab, setTab] = useState<GradesTab>(() => {
    const t = searchParams.get("tab");
    if (t === "curso" && canAccessCourseTab) return "curso";
    if (t === "nomina" && isAdmin) return "nomina";
    return "asignatura";
  });

  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => {
    const paramCourse = searchParams.get("course");
    if (paramCourse && data.courses.some((c) => c.id === paramCourse)) {
      return paramCourse;
    }
    return sortedCourses[0]?.id ?? "";
  });

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(() => {
    return searchParams.get("subject") ?? "";
  });

  const [semester, setSemester] = useState<SemesterNumber>(1);
  const [coursePeriod, setCoursePeriod] = useState<GradePeriod>("anual");
  const [studentSearch, setStudentSearch] = useState("");
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [inspectStudent, setInspectStudent] = useState<StudentCourseSummary | null>(null);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<string | null>(null);
  const [divisionFilter, setDivisionFilter] = useState<"all" | "0" | "1" | "unassigned">("all");

  // Sync URL params if navigated from Config -> Vista shortcuts
  useEffect(() => {
    const paramTab = searchParams.get("tab");
    const paramCourse = searchParams.get("course");
    const paramSubject = searchParams.get("subject");
    if (paramCourse && data.courses.some((c) => c.id === paramCourse)) {
      setSelectedCourseId(paramCourse);
    }
    if (paramSubject) setSelectedSubjectId(paramSubject);
    if (paramTab === "curso" && canAccessCourseTab) setTab("curso");
    else if (paramTab === "nomina" && isAdmin) setTab("nomina");
    else if (paramTab === "asignatura") setTab("asignatura");
  }, [searchParams, data.courses, canAccessCourseTab, isAdmin]);

  // Enforce allowed tabs when role changes
  useEffect(() => {
    if (tab === "nomina" && !isAdmin) {
      setTab("asignatura");
    } else if (tab === "curso" && !canAccessCourseTab) {
      setTab("asignatura");
    }
  }, [tab, isAdmin, canAccessCourseTab]);

  // Keep selectedCourseId valid for the current role and tab
  const effectiveCourseId = useMemo(() => {
    if (tab === "curso" && isHomeroomTeacher && activeTeacher?.homeroomCourseId) {
      return activeTeacher.homeroomCourseId;
    }
    if (tab === "asignatura" && !isAdmin) {
      if (availableCoursesForSubjectTab.some((c) => c.id === selectedCourseId)) {
        return selectedCourseId;
      }
      return availableCoursesForSubjectTab[0]?.id ?? "";
    }
    if (sortedCourses.some((c) => c.id === selectedCourseId)) {
      return selectedCourseId;
    }
    return sortedCourses[0]?.id ?? "";
  }, [
    tab,
    isAdmin,
    isHomeroomTeacher,
    activeTeacher,
    availableCoursesForSubjectTab,
    sortedCourses,
    selectedCourseId,
  ]);

  const effectiveCourse = useMemo(
    () => data.courses.find((c) => c.id === effectiveCourseId) ?? null,
    [data.courses, effectiveCourseId]
  );

  const courseSubjects = useMemo(
    () => (effectiveCourseId ? getOrderedSubjectsForCourse(data, effectiveCourseId) : []),
    [data, effectiveCourseId]
  );

  const availableSubjectsForCourse = useMemo(() => {
    if (isAdmin) return courseSubjects;
    const allowedIds = new Set(
      taughtPairs
        .filter((p) => p.courseId === effectiveCourseId)
        .map((p) => p.subjectId)
    );
    return courseSubjects.filter((s) => allowedIds.has(s.id));
  }, [isAdmin, courseSubjects, taughtPairs, effectiveCourseId]);

  const effectiveSubject: Subject | null = useMemo(() => {
    if (availableSubjectsForCourse.some((s) => s.id === selectedSubjectId)) {
      return availableSubjectsForCourse.find((s) => s.id === selectedSubjectId) ?? null;
    }
    return availableSubjectsForCourse[0] ?? null;
  }, [availableSubjectsForCourse, selectedSubjectId]);

  const gradebook = useMemo(() => getGradebook(data), [data]);
  const lookup = useMemo(() => buildGradeLookup(gradebook), [gradebook]);

  const isDualSubject = Boolean(effectiveSubject && isDualDivisionSubject(effectiveSubject));
  const [div1Label, div2Label] = useMemo(
    () => getSubjectDivisionLabels(effectiveSubject ?? undefined),
    [effectiveSubject]
  );

  const teacherDivision = useMemo<0 | 1 | "both" | null>(() => {
    if (isAdmin) return "both";
    if (!activeTeacher || !effectiveCourse || !effectiveSubject) return null;
    return getTeacherDivisionForSubject(
      data,
      activeTeacher.id,
      effectiveCourse.id,
      effectiveSubject.id
    );
  }, [isAdmin, activeTeacher, data, effectiveCourse, effectiveSubject]);

  useEffect(() => {
    setDivisionFilter("all");
  }, [effectiveCourseId, effectiveSubject?.id]);

  const allCourseStudents = useMemo(
    () => (effectiveCourseId ? getStudentsForCourse(gradebook, effectiveCourseId) : []),
    [gradebook, effectiveCourseId]
  );

  const divisionCounts = useMemo(() => {
    if (!isDualSubject || !effectiveCourse || !effectiveSubject) {
      return { div0: 0, div1: 0, unassigned: 0 };
    }
    let div0 = 0;
    let div1 = 0;
    let unassigned = 0;
    for (const st of allCourseStudents) {
      const d = getStudentDivision(gradebook, effectiveCourse.id, effectiveSubject.id, st.id);
      if (d === 0) div0 += 1;
      else if (d === 1) div1 += 1;
      else unassigned += 1;
    }
    return { div0, div1, unassigned };
  }, [isDualSubject, effectiveCourse, effectiveSubject, allCourseStudents, gradebook]);

  const courseStudents = useMemo(() => {
    if (!isDualSubject || !effectiveCourse || !effectiveSubject) {
      return allCourseStudents;
    }
    if (!isAdmin && (teacherDivision === 0 || teacherDivision === 1)) {
      return allCourseStudents.filter(
        (st) =>
          getStudentDivision(gradebook, effectiveCourse.id, effectiveSubject.id, st.id) ===
          teacherDivision
      );
    }
    if (isAdmin && divisionFilter !== "all") {
      return allCourseStudents.filter((st) => {
        const d = getStudentDivision(gradebook, effectiveCourse.id, effectiveSubject.id, st.id);
        if (divisionFilter === "unassigned") return d === null;
        return String(d) === divisionFilter;
      });
    }
    return allCourseStudents;
  }, [
    isDualSubject,
    effectiveCourse,
    effectiveSubject,
    allCourseStudents,
    isAdmin,
    teacherDivision,
    gradebook,
    divisionFilter,
  ]);

  const filteredStudents = useMemo(() => {
    if (!studentSearch.trim()) return courseStudents;
    const q = studentSearch.toLowerCase().trim();
    return courseStudents.filter((st) =>
      formatStudentFullName(st).toLowerCase().includes(q)
    );
  }, [courseStudents, studentSearch]);

  const colConfig = useMemo(() => {
    if (!effectiveCourseId || !effectiveSubject) return { count: 1, lockedIndices: [] };
    return getColumnConfig(gradebook, effectiveCourseId, effectiveSubject.id, semester);
  }, [gradebook, effectiveCourseId, effectiveSubject, semester]);

  const canEditActiveSubject = Boolean(
    effectiveCourseId &&
      effectiveSubject &&
      canEditCourseSubject(data, activeView, effectiveCourseId, effectiveSubject.id)
  );

  const courseSummaryData = useMemo(() => {
    if (!effectiveCourseId || !canViewCourseSummary(data, activeView, effectiveCourseId)) {
      return { subjects: [] as Subject[], summaries: [] as StudentCourseSummary[] };
    }
    return getCourseSummaries(data, effectiveCourseId, coursePeriod);
  }, [data, activeView, effectiveCourseId, coursePeriod]);

  const filteredSummaries = useMemo(() => {
    if (!studentSearch.trim()) return courseSummaryData.summaries;
    const q = studentSearch.toLowerCase().trim();
    return courseSummaryData.summaries.filter((s) =>
      formatStudentFullName(s.student).toLowerCase().includes(q)
    );
  }, [courseSummaryData.summaries, studentSearch]);

  // Keep inspected student summary fresh after any grade update
  const activeInspectedSummary = useMemo(() => {
    if (!inspectStudent) return null;
    return (
      courseSummaryData.summaries.find(
        (s) => s.student.id === inspectStudent.student.id
      ) ?? null
    );
  }, [inspectStudent, courseSummaryData.summaries]);

  return (
    <div className="space-y-5">
      {/* Top Tabs & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Secciones de calificaciones"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] max-w-full overflow-x-auto touch-scroll-x"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "asignatura"}
            onClick={() => setTab("asignatura")}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === "asignatura"
                ? "bg-white text-[#111318] shadow-xs"
                : "text-[#6B7280] hover:text-[#111318]"
            }`}
          >
            Por Asignatura
          </button>

          {canAccessCourseTab && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "curso"}
              onClick={() => setTab("curso")}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === "curso"
                  ? "bg-white text-[#111318] shadow-xs"
                  : "text-[#6B7280] hover:text-[#111318]"
              }`}
            >
              {isAdmin ? "Por Curso" : "Mi Jefatura (Promedios)"}
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "nomina"}
              onClick={() => setTab("nomina")}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === "nomina"
                  ? "bg-white text-[#111318] shadow-xs"
                  : "text-[#6B7280] hover:text-[#111318]"
              }`}
            >
              Nómina de Estudiantes
            </button>
          )}
        </div>

        {/* Context Action Button */}
        <div className="flex flex-wrap items-center gap-2">
          {tab === "asignatura" && effectiveCourse && effectiveSubject && (
            <button
              type="button"
              onClick={() =>
                void exportSubjectGradeSheetPDF(data, effectiveCourse, effectiveSubject)
              }
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PDF Planilla</span>
            </button>
          )}

          {tab === "curso" && effectiveCourse && (
            <>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowOrderModal(true)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Orden columnas</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void exportCourseGradesSummaryPDF(data, effectiveCourse.id, coursePeriod)
                }
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl bg-[#111318] hover:bg-[#262932] text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>PDF Curso</span>
              </button>
            </>
          )}

          {tab === "nomina" && isAdmin && effectiveCourse && (
            <>
              <button
                type="button"
                onClick={() => setShowBulkModal(true)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
              >
                <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pegar lista</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setEditingStudent({
                    id: `st-${effectiveCourse.id}-${Date.now()}`,
                    courseId: effectiveCourse.id,
                    apellidoPaterno: "",
                    apellidoMaterno: "",
                    nombres: "",
                  })
                }
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl bg-[#111318] hover:bg-[#262932] text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Agregar estudiante</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl bg-[#F6F7F9] p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row flex-wrap sm:items-center gap-2.5 min-w-0">
          {/* Course selector */}
          <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
            <label htmlFor="grades-course-select" className="text-xs font-semibold text-[#4B5563] shrink-0">
              Curso
            </label>
            <select
              id="grades-course-select"
              disabled={tab === "curso" && !isAdmin}
              value={effectiveCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setStudentSearch("");
              }}
              className="flex-1 sm:flex-initial min-w-0 w-full sm:w-auto max-w-full min-h-[38px] rounded-xl bg-white border border-black/10 px-3 py-1.5 text-xs font-semibold text-[#111318] disabled:bg-[#EAECEF] disabled:text-[#6B7280] focus:border-[#111318] focus:outline-none truncate"
            >
              {(tab === "asignatura" ? availableCoursesForSubjectTab : sortedCourses).map(
                (c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {SPECIALTY_LABELS[c.specialty]}
                  </option>
                )
              )}
            </select>
          </div>

          {/* Subject selector (only in Asignatura tab) */}
          {tab === "asignatura" && (
            <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
              <label htmlFor="grades-subject-select" className="text-xs font-semibold text-[#4B5563] shrink-0">
                Asignatura
              </label>
              <select
                id="grades-subject-select"
                value={effectiveSubject?.id ?? ""}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                className="flex-1 sm:flex-initial min-w-0 w-full sm:max-w-[260px] min-h-[38px] rounded-xl bg-white border border-black/10 px-3 py-1.5 text-xs font-semibold text-[#111318] focus:border-[#111318] focus:outline-none truncate"
              >
                {availableSubjectsForCourse.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Semester selector (Asignatura tab) */}
          {tab === "asignatura" && (
            <div
              role="tablist"
              aria-label="Semestre"
              className="inline-flex items-center p-0.5 rounded-xl bg-white border border-black/8"
            >
              {([1, 2] as SemesterNumber[]).map((sem) => (
                <button
                  key={sem}
                  type="button"
                  role="tab"
                  aria-selected={semester === sem}
                  onClick={() => setSemester(sem)}
                  className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    semester === sem
                      ? "bg-[#111318] text-white"
                      : "text-[#6B7280] hover:text-[#111318]"
                  }`}
                >
                  {sem}º Semestre
                </button>
              ))}
            </div>
          )}

          {/* Period selector (Curso tab) */}
          {tab === "curso" && (
            <div
              role="tablist"
              aria-label="Periodo del resumen"
              className="inline-flex items-center p-0.5 rounded-xl bg-white border border-black/8"
            >
              {(
                [
                  { id: "s1", label: "1º Semestre" },
                  { id: "s2", label: "2º Semestre" },
                  { id: "anual", label: "Anual" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={coursePeriod === p.id}
                  onClick={() => setCoursePeriod(p.id)}
                  className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    coursePeriod === p.id
                      ? "bg-[#111318] text-white"
                      : "text-[#6B7280] hover:text-[#111318]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Search input */}
        <div className="relative w-full lg:w-auto">
          <Search
            className="h-3.5 w-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <label htmlFor="grades-student-search" className="sr-only">
            Buscar estudiante
          </label>
          <input
            id="grades-student-search"
            type="text"
            value={studentSearch}
            onChange={(e) => setStudentSearch(e.target.value)}
            placeholder="Buscar estudiante..."
            className="min-h-[36px] w-full lg:w-56 pl-8 pr-3 py-1.5 rounded-xl bg-white border border-black/10 text-xs text-[#111318] placeholder:text-[#9CA3AF] focus:border-[#111318] focus:outline-none"
          />
        </div>
      </div>

      {/* Inline grade validation error */}
      {gradeError && (
        <div
          role="alert"
          className="rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#991B1B]"
        >
          <span>{gradeError}</span>
          <button
            type="button"
            onClick={() => setGradeError(null)}
            className="p-1 hover:bg-[#FEE2E2] rounded-md"
            aria-label="Cerrar aviso"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* TAB 1: POR ASIGNATURA */}
      {tab === "asignatura" && (
        <section className="space-y-3">
          {!effectiveCourse || !effectiveSubject ? (
            <div className="rounded-2xl border border-dashed border-black/12 bg-[#F6F7F9] px-6 py-12 text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#111318]">
                Sin asignaturas asignadas para este perfil docente
              </p>
              <p className="text-xs text-[#6B7280]">
                El Administrador debe vincular cursos y asignaturas al profesor en Profesores u Horarios.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#111318]">
                    {effectiveSubject.name} · {effectiveCourse.name}
                  </span>
                  {isDualSubject && !isAdmin && (teacherDivision === 0 || teacherDivision === 1) && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#EEF2FF] text-[#3730A3] font-semibold">
                      División: {teacherDivision === 0 ? div1Label : div2Label}
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {courseStudents.length} estudiantes
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Escala 2,0 a 7,0 · Promedio truncado a la décima
                  </span>
                </div>

                {canEditActiveSubject && (
                  <div className="flex items-center gap-2">
                    {isAdmin && colConfig.count > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onRemoveLastEmptyColumn(
                            effectiveCourse.id,
                            effectiveSubject.id,
                            semester
                          )
                        }
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-medium text-[#4B5563] transition-colors whitespace-nowrap"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Quitar última vacía</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onAddColumn(effectiveCourse.id, effectiveSubject.id, semester)
                      }
                      className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg bg-[#111318] hover:bg-[#262932] text-xs font-semibold text-white transition-colors whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Agregar nota</span>
                    </button>
                  </div>
                )}
              </div>

              {isDualSubject && isAdmin && (
                <div className="rounded-xl bg-[#F6F7F9] border border-black/8 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#111318]">
                      Dividir curso:
                    </span>
                    <div className="inline-flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: "all", label: `Todos (${allCourseStudents.length})` },
                          { id: "0", label: `${div1Label} (${divisionCounts.div0})` },
                          { id: "1", label: `${div2Label} (${divisionCounts.div1})` },
                          ...(divisionCounts.unassigned > 0
                            ? [{ id: "unassigned" as const, label: `Sin asignar (${divisionCounts.unassigned})` }]
                            : []),
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDivisionFilter(opt.id)}
                          className={`min-h-[30px] px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                            divisionFilter === opt.id
                              ? "bg-[#111318] text-white"
                              : "bg-white border border-black/10 text-[#4B5563] hover:text-[#111318]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {onSplitCourseEvenly && allCourseStudents.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSplitCourseEvenly(effectiveCourse.id, effectiveSubject.id)
                      }
                      className="min-h-[30px] px-3 py-1 rounded-lg bg-white border border-black/12 hover:bg-[#EFEFF2] font-semibold text-[#111318] transition-colors whitespace-nowrap"
                    >
                      Mitad y mitad
                    </button>
                  )}
                </div>
              )}

              <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
                <div className="max-h-[68vh] overflow-auto touch-scroll-x">
                  <table className="w-full border-collapse text-left min-w-[640px]">
                    <thead>
                      <tr className="bg-[#F6F7F9] border-b border-black/8 text-xs font-semibold text-[#4B5563]">
                        <th className="sticky top-0 left-0 z-30 bg-[#F6F7F9] px-3 sm:px-4 py-3 min-w-[155px] sm:min-w-[240px] shadow-[1px_0_0_rgba(17,19,24,0.08)]">
                          Estudiante
                        </th>
                        {Array.from({ length: colConfig.count }, (_, idx) => {
                          const locked = isColumnLocked(
                            gradebook,
                            effectiveCourse.id,
                            effectiveSubject.id,
                            semester,
                            idx
                          );
                          const hasAnyGradeInCol = courseStudents.some((st) =>
                            lookup.has(
                              makeGradeKey(
                                st.id,
                                effectiveCourse.id,
                                effectiveSubject.id,
                                semester,
                                idx
                              )
                            )
                          );
                          return (
                            <th
                              key={idx}
                              className="sticky top-0 z-20 bg-[#F6F7F9] px-2.5 py-2.5 text-center min-w-[96px] border-l border-black/6"
                            >
                              <div className="flex items-center justify-center gap-1.5">
                                <span className="whitespace-nowrap">
                                  Nota {idx + 1}
                                </span>
                                {isAdmin ? (
                                  <button
                                    type="button"
                                    disabled={!hasAnyGradeInCol && !locked}
                                    onClick={() =>
                                      onToggleColumnLock(
                                        effectiveCourse.id,
                                        effectiveSubject.id,
                                        semester,
                                        idx
                                      )
                                    }
                                    title={
                                      locked
                                        ? "Desbloquear columna"
                                        : hasAnyGradeInCol
                                          ? "Bloquear modificación de esta columna"
                                          : "Ingresa notas para bloquear esta columna"
                                    }
                                    aria-label={
                                      locked
                                        ? `Desbloquear Nota ${idx + 1}`
                                        : `Bloquear Nota ${idx + 1}`
                                    }
                                    className={`p-1 rounded-md transition-colors disabled:opacity-35 ${
                                      locked
                                        ? "text-[#A5000E] bg-[#FDF2F2] hover:bg-[#FCE5E5]"
                                        : "text-[#6B7280] hover:text-[#111318] hover:bg-black/6"
                                    }`}
                                  >
                                    {locked ? (
                                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                    ) : (
                                      <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                ) : locked ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#A5000E]"
                                    title="Columna bloqueada por Administración"
                                  >
                                    <Lock className="h-3 w-3" aria-hidden="true" />
                                  </span>
                                ) : null}
                              </div>
                            </th>
                          );
                        })}
                        <th className="sticky top-0 z-20 bg-[#F6F7F9] px-3 py-3 text-center min-w-[82px] border-l border-black/8">
                          Prom. S1
                        </th>
                        <th className="sticky top-0 z-20 bg-[#F6F7F9] px-3 py-3 text-center min-w-[82px] border-l border-black/6">
                          Prom. S2
                        </th>
                        <th className="sticky top-0 z-20 px-3 py-3 text-center min-w-[92px] border-l border-black/8 bg-[#EFEFF2] text-[#111318]">
                          Prom. Final
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/6 text-xs">
                      {filteredStudents.length === 0 ? (
                        <tr>
                          <td
                            colSpan={colConfig.count + 4}
                            className="px-4 py-10 text-center text-[#6B7280]"
                          >
                            {allCourseStudents.length === 0
                              ? "No hay estudiantes registrados en este curso."
                              : isDualSubject && !isAdmin && (teacherDivision === 0 || teacherDivision === 1) && courseStudents.length === 0
                                ? `Administración aún no ha dividido este curso entre ${div1Label} y ${div2Label}.`
                                : "No hay coincidencias con el filtro o la búsqueda."}
                          </td>
                        </tr>
                      ) : (
                        filteredStudents.map((student) => {
                          const p1 = calculateSemesterSubjectAverage(
                            gradebook,
                            student.id,
                            effectiveCourse.id,
                            effectiveSubject.id,
                            1,
                            lookup
                          );
                          const p2 = calculateSemesterSubjectAverage(
                            gradebook,
                            student.id,
                            effectiveCourse.id,
                            effectiveSubject.id,
                            2,
                            lookup
                          );
                          const annual = calculateAnnualSubjectAverage(
                            gradebook,
                            student.id,
                            effectiveCourse.id,
                            effectiveSubject.id,
                            lookup
                          );

                          return (
                            <tr key={student.id} className="group hover:bg-[#F9FAFB] transition-colors">
                              <td className="sticky left-0 z-10 bg-white group-hover:bg-[#F9FAFB] transition-colors px-3 sm:px-4 py-2.5 text-[11.5px] sm:text-xs font-medium text-[#111318] max-w-[165px] sm:max-w-none shadow-[1px_0_0_rgba(17,19,24,0.08)]">
                                <div className="flex items-center justify-between gap-2 min-w-0">
                                  <span className="truncate sm:whitespace-nowrap">
                                    {formatStudentFullName(student)}
                                  </span>
                                  {isDualSubject && isAdmin && onSetStudentDivision && (() => {
                                    const assignedDiv = getStudentDivision(
                                      gradebook,
                                      effectiveCourse.id,
                                      effectiveSubject.id,
                                      student.id
                                    );
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextDiv: 0 | 1 = assignedDiv === 0 ? 1 : 0;
                                          onSetStudentDivision(
                                            effectiveCourse.id,
                                            effectiveSubject.id,
                                            student.id,
                                            nextDiv
                                          );
                                        }}
                                        title={`Cambiar división (${assignedDiv === 0 ? div1Label : assignedDiv === 1 ? div2Label : "Sin asignar"})`}
                                        className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors whitespace-nowrap ${
                                          assignedDiv === 0
                                            ? "bg-[#EEF2FF] text-[#3730A3] hover:bg-[#E0E7FF]"
                                            : assignedDiv === 1
                                              ? "bg-[#ECFDF5] text-[#047857] hover:bg-[#D1FAE5]"
                                              : "bg-[#F3F4F6] text-[#6B7280] hover:bg-[#E5E7EB]"
                                        }`}
                                      >
                                        {assignedDiv === 0
                                          ? div1Label.replace(/^Artes\s+/i, "")
                                          : assignedDiv === 1
                                            ? div2Label.replace(/^Artes\s+/i, "")
                                            : "Asignar"}
                                      </button>
                                    );
                                  })()}
                                </div>
                              </td>
                              {Array.from({ length: colConfig.count }, (_, idx) => {
                                const val = lookup.get(
                                  makeGradeKey(
                                    student.id,
                                    effectiveCourse.id,
                                    effectiveSubject.id,
                                    semester,
                                    idx
                                  )
                                );
                                const locked = isColumnLocked(
                                  gradebook,
                                  effectiveCourse.id,
                                  effectiveSubject.id,
                                  semester,
                                  idx
                                );
                                const isReadOnly =
                                  !canEditActiveSubject || locked;

                                return (
                                  <td
                                    key={idx}
                                    className="px-2 py-1.5 text-center border-l border-black/6"
                                  >
                                    <GradeInputCell
                                      value={val ?? null}
                                      disabled={isReadOnly}
                                      locked={locked}
                                      ariaLabel={`Nota ${idx + 1} de ${formatStudentFullName(
                                        student
                                      )}`}
                                      onCommit={(nextVal) => {
                                        setGradeError(null);
                                        onSetGrade(
                                          student.id,
                                          effectiveCourse.id,
                                          effectiveSubject.id,
                                          semester,
                                          idx,
                                          nextVal
                                        );
                                      }}
                                      onInvalid={(msg) => setGradeError(msg)}
                                    />
                                  </td>
                                );
                              })}
                              <td
                                className={`px-3 py-2.5 text-center font-mono tabular-nums font-semibold border-l border-black/8 ${
                                  p1 !== null && p1 < 4.0
                                    ? "text-[#A5000E]"
                                    : "text-[#111318]"
                                }`}
                              >
                                {formatGrade(p1)}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-center font-mono tabular-nums font-semibold border-l border-black/6 ${
                                  p2 !== null && p2 < 4.0
                                    ? "text-[#A5000E]"
                                    : "text-[#111318]"
                                }`}
                              >
                                {formatGrade(p2)}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-center font-mono tabular-nums font-bold border-l border-black/8 bg-[#F6F7F9] ${
                                  annual.value !== null && annual.value < 4.0
                                    ? "text-[#A5000E]"
                                    : "text-[#111318]"
                                }`}
                              >
                                <span>{formatGrade(annual.value)}</span>
                                {annual.isPartialS1 && (
                                  <span
                                    title="Promedio anual provisorio basado solo en 1º Semestre"
                                    className="block text-[10px] font-sans font-normal text-[#6B7280]"
                                  >
                                    Parcial S1
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 2: POR CURSO (RESUMEN) */}
      {tab === "curso" && effectiveCourse && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#111318]">
                {effectiveCourse.name} ·{" "}
                {coursePeriod === "s1"
                  ? "1º Semestre"
                  : coursePeriod === "s2"
                    ? "2º Semestre"
                    : "Resumen Anual"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {courseSummaryData.summaries.length} estudiantes ordenados A→Z
              </span>
              <span aria-hidden="true">·</span>
              <span>Plan Común primero, luego Especialidad TP</span>
              {!isAdmin && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#4B5563]">
                    Vista solo lectura (Jefatura)
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-[#6B7280]">
              Toca un estudiante para ver su detalle y descargar informe PDF
            </p>
          </div>

          <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
            <div className="max-h-[68vh] overflow-auto touch-scroll-x">
              <table className="w-full border-collapse text-left min-w-[780px]">
                <thead>
                  <tr className="bg-[#F6F7F9] border-b border-black/8 text-[11px] font-semibold text-[#4B5563]">
                    <th className="sticky top-0 left-0 z-30 bg-[#F6F7F9] px-2.5 sm:px-3 py-2.5 min-w-[138px] sm:min-w-[195px] shadow-[1px_0_0_rgba(17,19,24,0.08)]">
                      Estudiante
                    </th>
                    {courseSummaryData.subjects.map((subj) => (
                      <th
                        key={subj.id}
                        title={subj.name}
                        className="sticky top-0 z-20 bg-[#F6F7F9] px-1.5 py-2 text-center min-w-[46px] border-l border-black/6"
                      >
                        <span className="block font-mono text-[11px] text-[#111318]">
                          {subj.code}
                        </span>
                        <span className="block text-[9.5px] font-normal text-[#6B7280] max-w-[48px] truncate mx-auto">
                          {isSpecialtySubject(subj) ? "TP" : "Común"}
                        </span>
                      </th>
                    ))}
                    <th className="sticky top-0 z-20 px-2 py-2.5 text-center min-w-[64px] border-l border-black/8 bg-[#EFEFF2] text-[#111318]">
                      Prom.
                    </th>
                    <th className="sticky top-0 z-20 bg-[#F6F7F9] px-2.5 py-2.5 text-left min-w-[138px] border-l border-black/8">
                      Estado
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6 text-xs">
                  {filteredSummaries.length === 0 ? (
                    <tr>
                      <td
                        colSpan={courseSummaryData.subjects.length + 3}
                        className="px-4 py-10 text-center text-[#6B7280]"
                      >
                        No hay estudiantes para mostrar en este curso.
                      </td>
                    </tr>
                  ) : (
                    filteredSummaries.map((summary) => (
                      <tr
                        key={summary.student.id}
                        onClick={() => setInspectStudent(summary)}
                        className="group hover:bg-[#F9FAFB] cursor-pointer transition-colors"
                      >
                        <td className="sticky left-0 z-10 bg-white group-hover:bg-[#F9FAFB] transition-colors px-2.5 sm:px-3 py-2.5 text-[11px] sm:text-[11.5px] font-medium text-[#111318] max-w-[148px] sm:max-w-none truncate sm:whitespace-nowrap shadow-[1px_0_0_rgba(17,19,24,0.08)]">
                          {formatStudentFullName(summary.student)}
                        </td>
                        {summary.subjects.map((entry) => (
                          <td
                            key={entry.subjectId}
                            className={`px-1 py-2.5 text-center text-[11.5px] font-mono tabular-nums border-l border-black/6 ${
                              entry.value !== null && entry.value < 4.0
                                ? "text-[#A5000E] font-bold bg-[#FDF2F2]/60"
                                : "text-[#111318]"
                            }`}
                          >
                            {formatGrade(entry.value)}
                          </td>
                        ))}
                        <td
                          className={`px-2 py-2.5 text-center text-[11.5px] font-mono tabular-nums font-bold border-l border-black/8 bg-[#F6F7F9] ${
                            summary.periodAverage !== null &&
                            summary.periodAverage < 4.0
                              ? "text-[#A5000E]"
                              : "text-[#111318]"
                          }`}
                        >
                          {formatGrade(summary.periodAverage)}
                        </td>
                        <td className="px-2.5 py-2.5 border-l border-black/8 whitespace-nowrap">
                          <RiskStatusCell summary={summary} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Subject Code Legend */}
          {courseSummaryData.subjects.length > 0 && (
            <div className="text-[11px] text-[#6B7280] leading-relaxed">
              {courseSummaryData.subjects.map((s, idx) => (
                <span key={s.id}>
                  {idx > 0 && <span className="mx-1.5 text-black/20">·</span>}
                  <strong className="font-mono text-[#111318]">{s.code}</strong>{" "}
                  {s.name}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: NÓMINA DE ESTUDIANTES (ADMIN) */}
      {tab === "nomina" && isAdmin && effectiveCourse && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
            <span>
              <strong className="text-[#111318]">{effectiveCourse.name}</strong> ·{" "}
              <span className="tabular-nums">{courseStudents.length}</span> estudiantes
              registrados (orden alfabético por apellidos)
            </span>
          </div>

          <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
            <div className="max-h-[68vh] overflow-auto touch-scroll-x">
              <table className="w-full border-collapse text-left min-w-[600px]">
                <thead>
                  <tr className="bg-[#F6F7F9] border-b border-black/8 text-xs font-semibold text-[#4B5563]">
                    <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 w-12 text-center">#</th>
                    <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3">Apellido Paterno</th>
                    <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3">Apellido Materno</th>
                    <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3">Nombres</th>
                    <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6 text-xs">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-[#6B7280]">
                        <Users className="h-5 w-5 mx-auto mb-2 text-[#9CA3AF]" aria-hidden="true" />
                        No hay estudiantes en este curso todavía. Agrega uno manualmente o pega una lista.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((st, idx) => (
                      <tr key={st.id} className="hover:bg-[#F9FAFB]">
                        <td className="px-4 py-2.5 text-center font-mono tabular-nums text-[#9CA3AF]">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-[#111318]">
                          {st.apellidoPaterno}
                        </td>
                        <td className="px-4 py-2.5 text-[#374151]">
                          {st.apellidoMaterno || "—"}
                        </td>
                        <td className="px-4 py-2.5 text-[#111318]">{st.nombres}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingStudent(st)}
                              aria-label={`Editar a ${formatStudentFullName(st)}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#374151] hover:bg-[#F3F4F6]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Editar</span>
                            </button>
                            {confirmDeleteStudentId === st.id ? (
                              <span className="inline-flex items-center gap-1 pl-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteStudent(st.id);
                                    setConfirmDeleteStudentId(null);
                                  }}
                                  className="px-2 py-1 rounded-md bg-[#A5000E] text-white text-[11px] font-semibold"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteStudentId(null)}
                                  className="text-[11px] text-[#6B7280] px-1"
                                >
                                  Cancelar
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStudentId(st.id)}
                                aria-label={`Eliminar a ${formatStudentFullName(st)}`}
                                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#A5000E] hover:bg-[#FDF2F2]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Modal: Order Course Subject Columns (Admin) */}
      {showOrderModal && effectiveCourse && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowOrderModal(false);
          }}
        >
          <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-2xl bg-white border border-black/10 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
              <div>
                <h2 id="order-modal-title" className="text-base font-bold text-[#111318]">
                  Orden de asignaturas · {effectiveCourse.name}
                </h2>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Personaliza el orden de las columnas en el resumen por curso y PDF
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOrderModal(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg hover:bg-[#F3F4F6] text-[#6B7280]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-black/6">
              {courseSubjects.map((subj, idx) => (
                <div
                  key={subj.id}
                  className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#111318] truncate">
                      {subj.name}
                    </p>
                    <p className="text-[11px] text-[#6B7280]">
                      <span className="font-mono">{subj.code}</span> ·{" "}
                      {isSpecialtySubject(subj) ? "Especialidad TP" : "Plan Común"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() =>
                        onMoveCourseSubject(effectiveCourse.id, subj.id, "up")
                      }
                      aria-label={`Subir ${subj.name}`}
                      className="p-1.5 rounded-lg border border-black/10 hover:bg-[#F6F7F9] disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === courseSubjects.length - 1}
                      onClick={() =>
                        onMoveCourseSubject(effectiveCourse.id, subj.id, "down")
                      }
                      aria-label={`Bajar ${subj.name}`}
                      className="p-1.5 rounded-lg border border-black/10 hover:bg-[#F6F7F9] disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="px-5 py-3.5 border-t border-black/8 flex items-center justify-between bg-[#F6F7F9]">
              <button
                type="button"
                onClick={() => onResetCourseSubjectOrder(effectiveCourse.id)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B5563] hover:text-[#111318]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restablecer (Común → TP)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowOrderModal(false)}
                className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#111318] text-white text-xs font-semibold"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Student Detail & Individual PDF Report */}
      {activeInspectedSummary && effectiveCourse && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-report-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectStudent(null);
          }}
        >
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white border border-black/10 shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-black/8 flex items-start justify-between gap-3">
              <div>
                <h2 id="student-report-title" className="text-base font-bold text-[#111318]">
                  {formatStudentFullName(activeInspectedSummary.student)}
                </h2>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  {effectiveCourse.name} · Promedio anual{" "}
                  <strong className="font-mono text-[#111318]">
                    {formatGrade(activeInspectedSummary.annualAverage)}
                  </strong>
                  {activeInspectedSummary.hasPartialS1Only ? " (Parcial S1)" : ""} ·{" "}
                  <RiskStatusCell summary={activeInspectedSummary} />
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectStudent(null)}
                aria-label="Cerrar ficha"
                className="p-1.5 rounded-lg hover:bg-[#F3F4F6] text-[#6B7280]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {(() => {
                const asOfIso = todayIso || getLocalChileTodayIso();
                const att = computeStudentAttendanceStats(
                  attendanceRecords,
                  activeInspectedSummary.student.id,
                  { courseId: effectiveCourse.id, untilDateIso: asOfIso }
                );
                return (
                  <div className="rounded-xl bg-[#F6F7F9] px-4 py-3 text-xs text-[#374151] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span>{activeInspectedSummary.risk.detail}</span>
                    <span
                      className={`font-mono tabular-nums font-semibold whitespace-nowrap ${
                        att.totalDays === 0
                          ? "text-[#6B7280]"
                          : att.isLowAttendance
                            ? "text-[#A5000E]"
                            : "text-[#15803D]"
                      }`}
                    >
                      Asistencia a la fecha:{" "}
                      {att.totalDays === 0
                        ? "Sin registros"
                        : `${formatPercent(att.percent)} (${att.presentCount}/${att.totalDays})`}
                    </span>
                  </div>
                );
              })()}
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-black/10 text-[#4B5563]">
                    <th className="py-2 text-left font-semibold">Asignatura</th>
                    <th className="py-2 text-center font-semibold">S1</th>
                    <th className="py-2 text-center font-semibold">S2</th>
                    <th className="py-2 text-center font-semibold">Final</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6">
                  {activeInspectedSummary.subjects.map((entry) => {
                    const subj = data.subjects.find((s) => s.id === entry.subjectId);
                    return (
                      <tr key={entry.subjectId}>
                        <td className="py-2 font-medium text-[#111318]">
                          {subj?.name ?? entry.subjectId}
                        </td>
                        <td
                          className={`py-2 text-center font-mono tabular-nums ${
                            entry.s1 !== null && entry.s1 < 4.0
                              ? "text-[#A5000E] font-bold"
                              : ""
                          }`}
                        >
                          {formatGrade(entry.s1)}
                        </td>
                        <td
                          className={`py-2 text-center font-mono tabular-nums ${
                            entry.s2 !== null && entry.s2 < 4.0
                              ? "text-[#A5000E] font-bold"
                              : ""
                          }`}
                        >
                          {formatGrade(entry.s2)}
                        </td>
                        <td
                          className={`py-2 text-center font-mono tabular-nums font-bold ${
                            entry.value !== null && entry.value < 4.0
                              ? "text-[#A5000E]"
                              : "text-[#111318]"
                          }`}
                        >
                          {formatGrade(entry.value)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-6 py-3.5 border-t border-black/8 flex items-center justify-end gap-2 bg-[#F6F7F9]">
              <button
                type="button"
                onClick={() => setInspectStudent(null)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#111318]"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() =>
                  void exportStudentReportPDF(
                    data,
                    effectiveCourse.id,
                    activeInspectedSummary.student.id,
                    attendanceRecords,
                    todayIso
                  )
                }
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Descargar PDF Estudiante</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Student */}
      {editingStudent && (
        <StudentEditorModal
          student={editingStudent}
          onSave={(saved) => {
            onSaveStudent(saved);
            setEditingStudent(null);
          }}
          onClose={() => setEditingStudent(null)}
        />
      )}

      {/* Modal: Bulk Paste Students */}
      {showBulkModal && effectiveCourse && (
        <BulkStudentsModal
          courseName={effectiveCourse.name}
          onImport={(parsed) => {
            onBulkAddStudents(effectiveCourse.id, parsed);
            setShowBulkModal(false);
          }}
          onClose={() => setShowBulkModal(false)}
        />
      )}
    </div>
  );
}

interface GradeInputCellProps {
  value: number | null;
  disabled: boolean;
  locked: boolean;
  ariaLabel: string;
  onCommit: (value: number | null) => void;
  onInvalid: (msg: string) => void;
}

function GradeInputCell({
  value,
  disabled,
  locked,
  ariaLabel,
  onCommit,
  onInvalid,
}: GradeInputCellProps) {
  const [draft, setDraft] = useState<string>(value === null ? "" : formatGrade(value));

  useEffect(() => {
    setDraft(value === null ? "" : formatGrade(value));
  }, [value]);

  const commit = () => {
    const parsed = parseGradeInput(draft);
    if (parsed.ok === false) {
      onInvalid(parsed.error);
      setDraft(value === null ? "" : formatGrade(value));
      return;
    }
    if (parsed.value !== value) {
      onCommit(parsed.value);
    }
    setDraft(parsed.value === null ? "" : formatGrade(parsed.value));
  };

  const isFailing = value !== null && value < 4.0;

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      disabled={disabled}
      value={draft}
      placeholder="—"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={`w-16 h-9 rounded-lg text-center font-mono tabular-nums text-xs font-semibold border transition-colors focus:outline-none focus:ring-2 focus:ring-[#111318]/20 ${
        disabled
          ? locked
            ? "bg-[#FDF2F2]/60 border-[#FECACA]/70 text-[#6B7280] cursor-not-allowed"
            : "bg-[#F6F7F9] border-transparent text-[#4B5563] cursor-not-allowed"
          : isFailing
            ? "bg-[#FDF2F2] border-[#FCA5A5] text-[#A5000E] focus:border-[#A5000E]"
            : "bg-white border-black/10 text-[#111318] focus:border-[#111318]"
      }`}
    />
  );
}

function StudentEditorModal({
  student,
  onSave,
  onClose,
}: {
  student: Student;
  onSave: (st: Student) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Student>(student);
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.apellidoPaterno.trim() || !form.nombres.trim()) {
      setError("Debes ingresar al menos el apellido paterno y los nombres.");
      return;
    }
    onSave({
      ...form,
      apellidoPaterno: form.apellidoPaterno.trim(),
      apellidoMaterno: form.apellidoMaterno.trim(),
      nombres: form.nombres.trim(),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white border border-black/10 shadow-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#111318]">
            {student.apellidoPaterno ? "Editar estudiante" : "Nuevo estudiante"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg hover:bg-[#F3F4F6] text-[#6B7280]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 space-y-3.5">
          {error && (
            <p role="alert" className="text-xs text-[#A5000E] bg-[#FDF2F2] px-3 py-2 rounded-lg">
              {error}
            </p>
          )}
          <div>
            <label htmlFor="st-paterno" className="block text-xs font-semibold text-[#374151] mb-1">
              Apellido paterno
            </label>
            <input
              id="st-paterno"
              type="text"
              required
              value={form.apellidoPaterno}
              onChange={(e) => setForm({ ...form, apellidoPaterno: e.target.value })}
              className="w-full min-h-[40px] rounded-xl border border-black/15 px-3 py-2 text-sm focus:border-[#111318] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="st-materno" className="block text-xs font-semibold text-[#374151] mb-1">
              Apellido materno
            </label>
            <input
              id="st-materno"
              type="text"
              value={form.apellidoMaterno}
              onChange={(e) => setForm({ ...form, apellidoMaterno: e.target.value })}
              className="w-full min-h-[40px] rounded-xl border border-black/15 px-3 py-2 text-sm focus:border-[#111318] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="st-nombres" className="block text-xs font-semibold text-[#374151] mb-1">
              Nombres (1, 2 o 3)
            </label>
            <input
              id="st-nombres"
              type="text"
              required
              value={form.nombres}
              onChange={(e) => setForm({ ...form, nombres: e.target.value })}
              className="w-full min-h-[40px] rounded-xl border border-black/15 px-3 py-2 text-sm focus:border-[#111318] focus:outline-none"
            />
          </div>
        </div>
        <div className="px-5 py-3.5 border-t border-black/8 bg-[#F6F7F9] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 rounded-xl border border-black/10 bg-white text-xs font-semibold"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#111318] text-white text-xs font-semibold"
          >
            Guardar
          </button>
        </div>
      </form>
    </div>
  );
}

function BulkStudentsModal({
  courseName,
  onImport,
  onClose,
}: {
  courseName: string;
  onImport: (
    parsed: Array<{ apellidoPaterno: string; apellidoMaterno: string; nombres: string }>
  ) => void;
  onClose: () => void;
}) {
  const [rawText, setRawText] = useState("");
  const preview = useMemo(() => parseBulkStudentsText(rawText), [rawText]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-white border border-black/10 shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#111318]">
              Pegar lista de estudiantes · {courseName}
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Un estudiante por línea: <span className="font-mono">Apellido1 Apellido2, Nombres</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg hover:bg-[#F3F4F6] text-[#6B7280]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <textarea
            rows={6}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={"Aguilera Soto, Camila Sofía\nCatrileo Melinao, Benjamín Andrés\nRojas Muñoz, Valentina Paz"}
            className="w-full rounded-xl border border-black/15 p-3 text-xs font-mono focus:border-[#111318] focus:outline-none"
          />
          {preview.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#111318]">
                Vista previa ({preview.length} estudiantes detectados)
              </p>
              <div className="max-h-40 overflow-y-auto rounded-xl border border-black/8 divide-y divide-black/6 text-xs">
                {preview.map((item, idx) => (
                  <div key={idx} className="px-3 py-1.5 flex justify-between gap-2">
                    <span className="font-medium text-[#111318]">
                      {item.apellidoPaterno} {item.apellidoMaterno}
                    </span>
                    <span className="text-[#4B5563]">{item.nombres}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="px-5 py-3.5 border-t border-black/8 bg-[#F6F7F9] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 rounded-xl border border-black/10 bg-white text-xs font-semibold"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={preview.length === 0}
            onClick={() => onImport(preview)}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#111318] disabled:opacity-40 text-white text-xs font-semibold"
          >
            Importar {preview.length > 0 ? `(${preview.length})` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}
