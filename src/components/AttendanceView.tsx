import { Dispatch, SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Search,
  X,
} from "lucide-react";
import {
  AttendanceStatus,
  DailyAttendanceRecord,
  SchoolData,
  ViewSimulationState,
} from "../types/schedule";
import {
  AuthUser,
  fetchAttendanceRecords,
  saveAttendanceBatch,
} from "../utils/api";
import {
  computeCourseAttendanceStats,
  computeStudentAttendanceStats,
  formatMonthLabelEs,
  formatPercent,
  formatShortDateEs,
  getAllowedCoursesForAttendance,
  getLocalChileTodayIso,
  getMonthSchoolDays,
  isSchoolDayEditable,
  shiftMonthIso,
} from "../utils/attendanceRules";
import {
  exportMonthlyAttendancePDF,
  exportStudentAttendancePDF,
} from "../utils/attendanceExporters";
import { formatStudentFullName, getStudentsForCourse } from "../utils/gradesRules";
import { sortCoursesByLevel } from "../utils/schedulerRules";

interface AttendanceViewProps {
  data: SchoolData;
  currentUser: AuthUser;
  activeView: ViewSimulationState;
  attendanceRecords: DailyAttendanceRecord[];
  todayIso: string;
  onRecordsChanged: Dispatch<SetStateAction<DailyAttendanceRecord[]>>;
  onNotify: (msg: string) => void;
}

type AttendanceTab = "matriz" | "cursos" | "estudiantes";

export function AttendanceView({
  data,
  currentUser,
  activeView,
  attendanceRecords,
  todayIso: initialTodayIso,
  onRecordsChanged,
  onNotify,
}: AttendanceViewProps) {
  const effectiveTodayIso = initialTodayIso || getLocalChileTodayIso();
  const currentMonthIso = effectiveTodayIso.slice(0, 7);

  const isRealInspectorPiso = currentUser.role === "inspector_piso";
  const isSimulatedInspectorPiso = activeView.mode === "inspector_piso";
  const canEdit = isRealInspectorPiso && isSimulatedInspectorPiso;

  const allowedCourses = useMemo(() => {
    const list = getAllowedCoursesForAttendance(
      data,
      activeView.mode,
      activeView.activeTeacherId,
      isRealInspectorPiso ? currentUser.assignedCourseIds : null
    );
    return sortCoursesByLevel(list, "asc");
  }, [data, activeView.mode, activeView.activeTeacherId, isRealInspectorPiso, currentUser.assignedCourseIds]);

  const [tab, setTab] = useState<AttendanceTab>("matriz");
  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    allowedCourses[0]?.id ?? ""
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthIso);
  const [mobileMode, setMobileMode] = useState<"dia" | "mes">("dia");
  const [mobileDateIso, setMobileDateIso] = useState<string>(() => {
    const days = getMonthSchoolDays(currentMonthIso);
    const exact = days.find((d) => d.dateIso === effectiveTodayIso);
    if (exact) return exact.dateIso;
    const past = [...days].reverse().find((d) => d.dateIso <= effectiveTodayIso);
    return past?.dateIso ?? days[0]?.dateIso ?? effectiveTodayIso;
  });
  const [searchStudent, setSearchStudent] = useState("");
  const [onlyLowAttendance, setOnlyLowAttendance] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowedCourses.some((c) => c.id === selectedCourseId)) {
      setSelectedCourseId(allowedCourses[0]?.id ?? "");
    }
  }, [allowedCourses, selectedCourseId]);

  const monthDays = useMemo(
    () => getMonthSchoolDays(selectedMonth),
    [selectedMonth]
  );

  useEffect(() => {
    if (monthDays.length === 0) return;
    if (!monthDays.some((d) => d.dateIso === mobileDateIso)) {
      const exact = monthDays.find((d) => d.dateIso === effectiveTodayIso);
      const past = [...monthDays].reverse().find((d) => d.dateIso <= effectiveTodayIso);
      setMobileDateIso(exact?.dateIso ?? past?.dateIso ?? monthDays[0].dateIso);
    }
  }, [monthDays, mobileDateIso, effectiveTodayIso]);

  const selectedYear = selectedMonth.slice(0, 4);

  const refreshAttendance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAttendanceRecords({
        year: selectedYear,
      });
      onRecordsChanged(res.records);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo cargar el registro de asistencia."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedYear, onRecordsChanged]);

  useEffect(() => {
    void refreshAttendance();
  }, [refreshAttendance]);

  const selectedCourse =
    allowedCourses.find((c) => c.id === selectedCourseId) ?? allowedCourses[0];

  const courseStudents = useMemo(
    () =>
      selectedCourse
        ? getStudentsForCourse(data.gradebook, selectedCourse.id)
        : [],
    [data.gradebook, selectedCourse]
  );

  // Fast lookup map: `${courseId}|${studentId}|${dateIso}` -> "P" | "A"
  const recordLookup = useMemo(() => {
    const map = new Map<string, AttendanceStatus>();
    for (const r of attendanceRecords) {
      map.set(`${r.courseId}|${r.studentId}|${r.dateIso}`, r.status);
    }
    return map;
  }, [attendanceRecords]);

  const applyBatchLocally = useCallback(
    (
      courseId: string,
      updates: Array<{
        studentId: string;
        dateIso: string;
        status: AttendanceStatus | null;
      }>
    ) => {
      const keySet = new Map<string, AttendanceStatus | null>();
      for (const u of updates) {
        keySet.set(`${courseId}|${u.studentId}|${u.dateIso}`, u.status);
      }
      const nowIso = new Date().toISOString();
      onRecordsChanged((prev) => {
        const next = prev.filter(
          (r) => !keySet.has(`${r.courseId}|${r.studentId}|${r.dateIso}`)
        );
        for (const u of updates) {
          if (u.status !== null) {
            next.push({
              courseId,
              studentId: u.studentId,
              dateIso: u.dateIso,
              status: u.status,
              recordedByUserId: currentUser.id,
              recordedByName: currentUser.name,
              updatedAt: nowIso,
            });
          }
        }
        return next;
      });
    },
    [currentUser.id, currentUser.name, onRecordsChanged]
  );

  const handleToggleCell = async (studentId: string, dateIso: string) => {
    if (!selectedCourse || !canEdit) return;
    if (!isSchoolDayEditable(dateIso, effectiveTodayIso, canEdit)) return;

    const current = recordLookup.get(
      `${selectedCourse.id}|${studentId}|${dateIso}`
    );
    const nextStatus: AttendanceStatus = current === "P" ? "A" : "P";
    const cellKey = `${studentId}|${dateIso}`;
    setSavingKey(cellKey);
    setError(null);

    applyBatchLocally(selectedCourse.id, [
      { studentId, dateIso, status: nextStatus },
    ]);

    try {
      await saveAttendanceBatch({
        courseId: selectedCourse.id,
        entries: [{ studentId, dateIso, status: nextStatus }],
      });
    } catch (err) {
      applyBatchLocally(selectedCourse.id, [
        { studentId, dateIso, status: current ?? null },
      ]);
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar el cambio de asistencia."
      );
    } finally {
      setSavingKey(null);
    }
  };

  const handleMarkAllDay = async (dateIso: string, status: AttendanceStatus) => {
    if (!selectedCourse || !canEdit || courseStudents.length === 0) return;
    if (!isSchoolDayEditable(dateIso, effectiveTodayIso, canEdit)) return;

    const previousEntries = courseStudents.map((s) => ({
      studentId: s.id,
      dateIso,
      status:
        recordLookup.get(`${selectedCourse.id}|${s.id}|${dateIso}`) ?? null,
    }));
    setSavingKey(`day|${dateIso}`);
    setError(null);

    const entries = courseStudents.map((s) => ({
      studentId: s.id,
      dateIso,
      status,
    }));
    applyBatchLocally(selectedCourse.id, entries);

    try {
      await saveAttendanceBatch({
        courseId: selectedCourse.id,
        entries,
      });
      onNotify(
        `${selectedCourse.name} · ${formatShortDateEs(dateIso)}: todos marcados como ${
          status === "P" ? "Presente" : "Ausente"
        }.`
      );
    } catch (err) {
      applyBatchLocally(selectedCourse.id, previousEntries);
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar la asistencia del día."
      );
    } finally {
      setSavingKey(null);
    }
  };

  const courseStatsList = useMemo(() => {
    return allowedCourses.map((course) => ({
      course,
      monthly: computeCourseAttendanceStats(
        attendanceRecords,
        data.gradebook?.students ?? [],
        course.id,
        effectiveTodayIso,
        selectedMonth
      ),
      annual: computeCourseAttendanceStats(
        attendanceRecords,
        data.gradebook?.students ?? [],
        course.id,
        effectiveTodayIso
      ),
    }));
  }, [
    allowedCourses,
    attendanceRecords,
    data.gradebook?.students,
    effectiveTodayIso,
    selectedMonth,
  ]);

  const completedTodayCount = useMemo(
    () => courseStatsList.filter((c) => c.monthly.isCompleteToday).length,
    [courseStatsList]
  );

  const studentSummaryRows = useMemo(() => {
    const query = searchStudent.trim().toLowerCase();
    const rows: Array<{
      course: (typeof allowedCourses)[number];
      student: (typeof courseStudents)[number];
      monthly: ReturnType<typeof computeStudentAttendanceStats>;
      annual: ReturnType<typeof computeStudentAttendanceStats>;
    }> = [];
    for (const course of allowedCourses) {
      const students = getStudentsForCourse(data.gradebook, course.id);
      for (const student of students) {
        const fullName = formatStudentFullName(student);
        if (
          query &&
          !fullName.toLowerCase().includes(query) &&
          !course.name.toLowerCase().includes(query)
        ) {
          continue;
        }
        const monthly = computeStudentAttendanceStats(attendanceRecords, student.id, {
          courseId: course.id,
          month: selectedMonth,
        });
        const annual = computeStudentAttendanceStats(attendanceRecords, student.id, {
          courseId: course.id,
        });
        if (onlyLowAttendance && !annual.isLowAttendance && !monthly.isLowAttendance) {
          continue;
        }
        rows.push({ course, student, monthly, annual });
      }
    }
    return rows;
  }, [
    allowedCourses,
    data.gradebook,
    attendanceRecords,
    selectedMonth,
    searchStudent,
    onlyLowAttendance,
  ]);

  const isMonthClosed = selectedMonth < currentMonthIso;
  const isMonthFuture = selectedMonth > currentMonthIso;
  const showSchoolOverview =
    activeView.mode === "administrador" ||
    activeView.mode === "inspector_general" ||
    activeView.mode === "inspector_piso" ||
    activeView.mode === "coordinador_convivencia";

  if (allowedCourses.length === 0) {
    return (
      <div className="rounded-2xl border border-black/8 bg-white p-8 text-center space-y-2">
        <CalendarDays className="h-7 w-7 mx-auto text-[#9CA3AF]" aria-hidden="true" />
        <h2 className="font-display text-base font-bold text-[#111318]">
          Sin cursos vinculados para asistencia
        </h2>
        <p className="text-xs text-[#6B7280] max-w-md mx-auto">
          No hay cursos asignados a tu perfil en este momento. Solicita a Administración
          vincular tu cuenta.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Vistas de asistencia"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] overflow-x-auto touch-scroll-x max-w-full"
        >
          {[
            { id: "matriz" as const, label: "Planilla mensual" },
            { id: "cursos" as const, label: "Por curso" },
            { id: "estudiantes" as const, label: "Por estudiante" },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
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

        <div className="flex flex-wrap items-center gap-2">
          {/* Month Switcher */}
          <div className="inline-flex items-center rounded-xl bg-[#F6F7F9] border border-black/8 overflow-hidden">
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthIso(m, -1))}
              aria-label="Mes anterior"
              className="h-10 w-9 flex items-center justify-center text-[#4B5563] hover:bg-black/5 transition-colors"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="px-3 text-xs font-semibold text-[#111318] tabular-nums whitespace-nowrap min-w-[128px] text-center">
              {formatMonthLabelEs(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthIso(m, 1))}
              aria-label="Mes siguiente"
              className="h-10 w-9 flex items-center justify-center text-[#4B5563] hover:bg-black/5 transition-colors"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {selectedCourse && tab === "matriz" && (
            <button
              type="button"
              onClick={() =>
                void exportMonthlyAttendancePDF(
                  data,
                  selectedCourse,
                  selectedMonth,
                  attendanceRecords
                )
              }
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#111318] hover:bg-[#262932] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PDF Planilla</span>
            </button>
          )}
        </div>
      </section>

      {/* Role & Status Line (clean unboxed metadata) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {canEdit ? (
            <span className="font-semibold text-[#15803D]">
              Edición habilitada · Inspector de Piso
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-semibold text-[#4B5563]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              {isSimulatedInspectorPiso && !isRealInspectorPiso
                ? "Vista previa de solo lectura (usa una cuenta Inspector de Piso para registrar)"
                : "Solo lectura"}
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span>Presente (✓) y Ausente (✕)</span>
          <span aria-hidden="true">·</span>
          <span>Alerta Decreto 67: bajo 85%</span>
          {(isMonthClosed || isMonthFuture) && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#B45309]">
                {isMonthClosed ? "Mes cerrado (solo lectura)" : "Mes futuro"}
              </span>
            </>
          )}
        </div>
        {showSchoolOverview && (
          <span className="font-mono tabular-nums text-[11px] font-semibold text-[#111318]">
            Hoy ({formatShortDateEs(effectiveTodayIso)}): {completedTodayCount}/
            {allowedCourses.length} cursos completos
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-4 py-3 flex items-center justify-between gap-2 text-xs font-medium text-[#991B1B]"
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Cerrar aviso"
            className="p-1 rounded-md hover:bg-[#FEE2E2]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* TAB 1: MONTHLY MATRIX */}
      {tab === "matriz" && selectedCourse && (
        <section className="rounded-2xl border border-black/8 bg-white overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-black/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0">
              <label htmlFor="attendance-course-select" className="sr-only">
                Seleccionar curso
              </label>
              <select
                id="attendance-course-select"
                value={selectedCourse.id}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="w-full sm:w-auto min-w-[200px] min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3.5 text-xs font-semibold text-[#111318] focus:border-[#111318] focus:outline-none"
              >
                {allowedCourses.map((c) => {
                  const st = courseStatsList.find((x) => x.course.id === c.id);
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {st?.monthly.isCompleteToday ? " · Completo hoy" : ""}
                    </option>
                  );
                })}
              </select>
              <p className="text-xs text-[#6B7280] tabular-nums">
                {courseStudents.length} estudiantes · {monthDays.length} días hábiles
              </p>
            </div>

            {/* Mobile toggle: Día actual vs Mes completo */}
            <div className="md:hidden inline-flex items-center p-1 rounded-xl bg-[#F3F4F6] self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setMobileMode("dia")}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  mobileMode === "dia"
                    ? "bg-white text-[#111318] shadow-xs"
                    : "text-[#6B7280]"
                }`}
              >
                Día actual
              </button>
              <button
                type="button"
                onClick={() => setMobileMode("mes")}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  mobileMode === "mes"
                    ? "bg-white text-[#111318] shadow-xs"
                    : "text-[#6B7280]"
                }`}
              >
                Mes completo
              </button>
            </div>
          </div>

          {courseStudents.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6B7280]">
              Este curso aún no tiene estudiantes en su nómina.
            </div>
          ) : (
            <>
              {/* MOBILE DAILY CHECK VIEW */}
              <div className={`${mobileMode === "dia" ? "md:hidden" : "hidden"} p-4 space-y-3`}>
                <div className="flex items-center justify-between gap-2">
                  <select
                    aria-label="Fecha del día"
                    value={mobileDateIso}
                    onChange={(e) => setMobileDateIso(e.target.value)}
                    className="flex-1 min-w-0 min-h-[42px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs font-semibold text-[#111318]"
                  >
                    {monthDays.map((d) => (
                      <option key={d.dateIso} value={d.dateIso}>
                        {d.weekdayLabel} {d.dayLabel}
                        {d.dateIso === effectiveTodayIso ? " (Hoy)" : ""}
                        {d.dateIso > effectiveTodayIso ? " (Futuro)" : ""}
                      </option>
                    ))}
                  </select>
                  {canEdit &&
                    isSchoolDayEditable(mobileDateIso, effectiveTodayIso, canEdit) && (
                      <button
                        type="button"
                        disabled={savingKey === `day|${mobileDateIso}`}
                        onClick={() => void handleMarkAllDay(mobileDateIso, "P")}
                        className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-[#111318] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60"
                      >
                        <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Todos ✓</span>
                      </button>
                    )}
                </div>

                <div className="divide-y divide-black/6 border border-black/8 rounded-xl overflow-hidden">
                  {courseStudents.map((student) => {
                    const status = recordLookup.get(
                      `${selectedCourse.id}|${student.id}|${mobileDateIso}`
                    );
                    const editable = isSchoolDayEditable(
                      mobileDateIso,
                      effectiveTodayIso,
                      canEdit
                    );
                    const st = computeStudentAttendanceStats(
                      attendanceRecords,
                      student.id,
                      { courseId: selectedCourse.id, month: selectedMonth }
                    );
                    return (
                      <div
                        key={student.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#111318] truncate">
                            {formatStudentFullName(student)}
                          </p>
                          <p className="text-[11px] text-[#6B7280] font-mono tabular-nums mt-0.5">
                            Mes: {st.presentCount}P · {st.absentCount}A ·{" "}
                            <span
                              className={
                                st.isLowAttendance
                                  ? "font-bold text-[#DC2626]"
                                  : "text-[#4B5563]"
                              }
                            >
                              {formatPercent(st.percent)}
                            </span>
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={!editable || savingKey === `${student.id}|${mobileDateIso}`}
                          onClick={() => void handleToggleCell(student.id, mobileDateIso)}
                          aria-label={`${formatStudentFullName(student)}: ${
                            status === "P"
                              ? "Presente"
                              : status === "A"
                                ? "Ausente"
                                : "Sin registrar"
                          }`}
                          className={`min-h-[44px] min-w-[92px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 disabled:opacity-60 ${
                            status === "P"
                              ? "bg-[#ECFDF5] text-[#15803D] border border-[#86EFAC]"
                              : status === "A"
                                ? "bg-[#FEF2F2] text-[#B91C1C] border border-[#FCA5A5]"
                                : "bg-[#F6F7F9] text-[#6B7280] border border-black/10"
                          }`}
                        >
                          {status === "P" ? (
                            <>
                              <Check className="h-4 w-4" aria-hidden="true" />
                              <span>Presente</span>
                            </>
                          ) : status === "A" ? (
                            <>
                              <X className="h-4 w-4" aria-hidden="true" />
                              <span>Ausente</span>
                            </>
                          ) : (
                            <span>Marcar</span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* DESKTOP/TABLET (AND MOBILE "Mes completo") MATRIX TABLE */}
              <div
                className={`${
                  mobileMode === "mes" ? "block" : "hidden md:block"
                } max-h-[68vh] overflow-auto touch-scroll-x`}
              >
                {loading && attendanceRecords.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#6B7280]">
                    Cargando planilla mensual...
                  </div>
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F6F7F9] border-b border-black/8 text-[#4B5563]">
                        <th className="sticky top-0 left-0 z-30 bg-[#F6F7F9] px-3 py-2.5 text-left font-semibold min-w-[190px] max-w-[230px] shadow-[1px_0_0_rgba(17,19,24,0.08)]">
                          Estudiante
                        </th>
                        {monthDays.map((day) => {
                          const isToday = day.dateIso === effectiveTodayIso;
                          const isEditable = isSchoolDayEditable(
                            day.dateIso,
                            effectiveTodayIso,
                            canEdit
                          );
                          const isFuture = day.dateIso > effectiveTodayIso;
                          return (
                            <th
                              key={day.dateIso}
                              className={`sticky top-0 z-20 px-0.5 py-1.5 text-center font-medium min-w-[34px] border-r border-black/5 ${
                                isToday
                                  ? "bg-[#FEF2F2] text-[#A5000E]"
                                  : isFuture
                                    ? "bg-[#F6F7F9] text-[#9CA3AF]"
                                    : "bg-[#F6F7F9] text-[#4B5563]"
                              }`}
                            >
                              <div className="flex flex-col items-center gap-0.5 leading-tight">
                                <span className="text-[10px]">{day.weekdayShort}</span>
                                <span className="font-mono text-[11px] font-bold tabular-nums">
                                  {day.dayLabel}
                                </span>
                                {isEditable && (
                                  <button
                                    type="button"
                                    title={`Marcar todos Presentes (${formatShortDateEs(day.dateIso)})`}
                                    aria-label={`Marcar todos presentes el ${day.dateIso}`}
                                    disabled={savingKey === `day|${day.dateIso}`}
                                    onClick={() => void handleMarkAllDay(day.dateIso, "P")}
                                    className="mt-0.5 h-5 w-5 rounded flex items-center justify-center hover:bg-black/10 text-[#15803D] transition-colors disabled:opacity-40"
                                  >
                                    <CheckCheck className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </th>
                          );
                        })}
                        <th className="sticky top-0 z-20 bg-[#F6F7F9] px-2 py-2 text-center font-semibold min-w-[38px] text-[#15803D] border-l border-black/8">
                          P
                        </th>
                        <th className="sticky top-0 z-20 bg-[#F6F7F9] px-2 py-2 text-center font-semibold min-w-[38px] text-[#DC2626]">
                          A
                        </th>
                        <th className="sticky top-0 z-20 bg-[#EFEFF2] px-2.5 py-2 text-right font-semibold min-w-[66px] text-[#111318]">
                          % Asist.
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/6">
                      {courseStudents.map((student) => {
                        const stats = computeStudentAttendanceStats(
                          attendanceRecords,
                          student.id,
                          { courseId: selectedCourse.id, month: selectedMonth }
                        );
                        return (
                          <tr
                            key={student.id}
                            className="group hover:bg-[#F9FAFB] transition-colors"
                          >
                            <td className="sticky left-0 z-10 bg-white group-hover:bg-[#F9FAFB] transition-colors px-3 py-2 font-medium text-[#111318] max-w-[230px] truncate shadow-[1px_0_0_rgba(17,19,24,0.08)]">
                              {formatStudentFullName(student)}
                            </td>
                            {monthDays.map((day) => {
                              const status = recordLookup.get(
                                `${selectedCourse.id}|${student.id}|${day.dateIso}`
                              );
                              const isToday = day.dateIso === effectiveTodayIso;
                              const isEditable = isSchoolDayEditable(
                                day.dateIso,
                                effectiveTodayIso,
                                canEdit
                              );
                              const isFuture = day.dateIso > effectiveTodayIso;
                              const isSaving =
                                savingKey === `${student.id}|${day.dateIso}`;

                              return (
                                <td
                                  key={day.dateIso}
                                  className={`p-0.5 text-center border-r border-black/5 ${
                                    isToday ? "bg-[#FEF2F2]/50" : ""
                                  }`}
                                >
                                  <button
                                    type="button"
                                    disabled={!isEditable || isSaving}
                                    onClick={() =>
                                      void handleToggleCell(student.id, day.dateIso)
                                    }
                                    aria-label={`${formatStudentFullName(student)} ${day.dateIso}: ${
                                      status === "P"
                                        ? "Presente"
                                        : status === "A"
                                          ? "Ausente"
                                          : "Sin registrar"
                                    }`}
                                    className={`h-7 w-7 mx-auto rounded-md flex items-center justify-center transition-colors disabled:cursor-default ${
                                      status === "P"
                                        ? "bg-[#ECFDF5] text-[#15803D] hover:bg-[#D1FAE5]"
                                        : status === "A"
                                          ? "bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2]"
                                          : isFuture
                                            ? "bg-transparent text-transparent"
                                            : isEditable
                                              ? "bg-[#F6F7F9] hover:bg-[#E5E7EB] text-transparent"
                                              : "bg-transparent text-[#D1D5DB]"
                                    }`}
                                  >
                                    {status === "P" ? (
                                      <Check className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
                                    ) : status === "A" ? (
                                      <X className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
                                    ) : (
                                      <span className="text-[10px]">·</span>
                                    )}
                                  </button>
                                </td>
                              );
                            })}
                            <td className="px-2 py-2 text-center font-mono tabular-nums font-semibold text-[#15803D] border-l border-black/8">
                              {stats.presentCount}
                            </td>
                            <td className="px-2 py-2 text-center font-mono tabular-nums font-semibold text-[#DC2626]">
                              {stats.absentCount}
                            </td>
                            <td
                              className={`px-2.5 py-2 text-right font-mono tabular-nums font-bold ${
                                stats.isLowAttendance
                                  ? "text-[#DC2626]"
                                  : stats.isWarning
                                    ? "text-[#D97706]"
                                    : "text-[#111318]"
                              }`}
                            >
                              {formatPercent(stats.percent)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 2: COURSE STATS */}
      {tab === "cursos" && (
        <section className="rounded-2xl border border-black/8 bg-white overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-black/8">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#111318]">
              Resumen de asistencia por curso
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Mes seleccionado: {formatMonthLabelEs(selectedMonth)} · Se destaca cualquier estudiante bajo 85%.
            </p>
          </div>
          <div className="max-h-[68vh] overflow-auto touch-scroll-x">
            <table className="w-full border-collapse text-xs min-w-[640px]">
              <thead>
                <tr className="bg-[#F6F7F9] border-b border-black/8 text-[#4B5563] font-semibold">
                  <th className="sticky top-0 left-0 z-30 bg-[#F6F7F9] px-5 py-3 text-left shadow-[1px_0_0_rgba(17,19,24,0.08)]">Curso</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-center">Estudiantes</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-center">Registro hoy</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">Presentes (mes)</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">Ausentes (mes)</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">% Mes</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">% Anual</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-5 py-3 text-right">Bajo 85%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6">
                {courseStatsList.map(({ course, monthly, annual }) => (
                  <tr
                    key={course.id}
                    className="group hover:bg-[#F9FAFB] cursor-pointer transition-colors"
                    onClick={() => {
                      setSelectedCourseId(course.id);
                      setTab("matriz");
                    }}
                  >
                    <td className="sticky left-0 z-10 bg-white group-hover:bg-[#F9FAFB] transition-colors px-5 py-3 font-semibold text-[#111318] shadow-[1px_0_0_rgba(17,19,24,0.08)]">
                      {course.name}
                    </td>
                    <td className="px-4 py-3 text-center font-mono tabular-nums text-[#4B5563]">
                      {monthly.totalStudents}
                    </td>
                    <td className="px-4 py-3 text-center font-mono tabular-nums">
                      <span
                        className={
                          monthly.isCompleteToday
                            ? "font-semibold text-[#15803D]"
                            : "text-[#6B7280]"
                        }
                      >
                        {monthly.registeredTodayCount}/{monthly.totalStudents}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#15803D]">
                      {monthly.presentTotal}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#DC2626]">
                      {monthly.absentTotal}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums font-bold ${
                        monthly.percent !== null && monthly.percent < 85
                          ? "text-[#DC2626]"
                          : "text-[#111318]"
                      }`}
                    >
                      {formatPercent(monthly.percent)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums font-semibold ${
                        annual.percent !== null && annual.percent < 85
                          ? "text-[#DC2626]"
                          : "text-[#4B5563]"
                      }`}
                    >
                      {formatPercent(annual.percent)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">
                      <span
                        className={
                          annual.lowAttendanceStudents > 0
                            ? "font-bold text-[#DC2626]"
                            : "text-[#6B7280]"
                        }
                      >
                        {annual.lowAttendanceStudents}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: STUDENT STATS */}
      {tab === "estudiantes" && (
        <section className="rounded-2xl border border-black/8 bg-white overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-black/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search
                className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchStudent}
                onChange={(e) => setSearchStudent(e.target.value)}
                placeholder="Buscar estudiante o curso..."
                className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 pl-9 pr-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setOnlyLowAttendance((v) => !v)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold border transition-colors self-start sm:self-auto whitespace-nowrap ${
                onlyLowAttendance
                  ? "bg-[#FDF2F2] border-[#FCA5A5] text-[#B91C1C]"
                  : "bg-white border-black/10 text-[#4B5563] hover:bg-[#F6F7F9]"
              }`}
            >
              {onlyLowAttendance ? "Mostrando solo bajo 85%" : "Filtrar bajo 85%"}
            </button>
          </div>

          <div className="max-h-[68vh] overflow-auto touch-scroll-x">
            <table className="w-full border-collapse text-xs min-w-[680px]">
              <thead>
                <tr className="bg-[#F6F7F9] border-b border-black/8 text-[#4B5563] font-semibold">
                  <th className="sticky top-0 left-0 z-30 bg-[#F6F7F9] px-5 py-3 text-left shadow-[1px_0_0_rgba(17,19,24,0.08)]">Estudiante</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-left">Curso</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">Presentes</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">Ausentes</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">% Mes</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-right">% Anual</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-4 py-3 text-left">Estado</th>
                  <th className="sticky top-0 z-20 bg-[#F6F7F9] px-5 py-3 text-right">Informe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6">
                {studentSummaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-[#6B7280]">
                      No se encontraron estudiantes con el filtro actual.
                    </td>
                  </tr>
                ) : (
                  studentSummaryRows.map(({ course, student, monthly, annual }) => (
                    <tr key={student.id} className="group hover:bg-[#F9FAFB] transition-colors">
                      <td className="sticky left-0 z-10 bg-white group-hover:bg-[#F9FAFB] transition-colors px-5 py-2.5 font-medium text-[#111318] shadow-[1px_0_0_rgba(17,19,24,0.08)]">
                        {formatStudentFullName(student)}
                      </td>
                      <td className="px-4 py-2.5 text-[#4B5563] whitespace-nowrap">
                        {course.name}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                        {annual.presentCount}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#DC2626]">
                        {annual.absentCount}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatPercent(monthly.percent)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums font-bold ${
                          annual.isLowAttendance
                            ? "text-[#DC2626]"
                            : annual.isWarning
                              ? "text-[#D97706]"
                              : "text-[#111318]"
                        }`}
                      >
                        {formatPercent(annual.percent)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {annual.totalDays === 0 ? (
                          <span className="text-[#9CA3AF]">Sin registros</span>
                        ) : annual.isLowAttendance ? (
                          <span className="font-semibold text-[#DC2626]">
                            Bajo 85%
                          </span>
                        ) : annual.isWarning ? (
                          <span className="font-semibold text-[#D97706]">
                            En observación
                          </span>
                        ) : (
                          <span className="font-semibold text-[#15803D]">
                            En norma
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            void exportStudentAttendancePDF(
                              data,
                              course,
                              student,
                              attendanceRecords
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/10 hover:bg-[#F3F4F6] text-[11px] font-semibold text-[#111318]"
                        >
                          <Download className="h-3 w-3" aria-hidden="true" />
                          <span>PDF</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
