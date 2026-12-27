import { Dispatch, SetStateAction, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileSpreadsheet,
  HardDrive,
  HeartHandshake,
  UserCheck,
  Users,
} from "lucide-react";
import {
  ACADEMIC_EVENT_KIND_LABELS,
  AcademicCalendarEvent,
  AcademicCalendarSettings,
  DAYS_OF_WEEK,
  DayOfWeek,
  DailyAttendanceRecord,
  IndividualSupportAction,
  PersonalNote,
  SPECIALTY_LABELS,
  SUPPORT_ACTION_TYPE_LABELS,
  SchoolData,
  SpecialtyType,
  ViewSimulationState,
} from "../types/schedule";
import { AuthUser } from "../utils/api";
import {
  getCourseCoverageStats,
  getCurrentTimeInsertionIndex,
  getSortedBlocksForDay,
  sortCoursesByLevel,
} from "../utils/schedulerRules";
import {
  buildAtRiskStudentAlerts,
  computeCourseAttendanceStats,
  formatMonthLabelEs,
  formatPercent,
  formatShortDateEs,
  getAllowedCoursesForAttendance,
  getLocalChileTodayIso,
} from "../utils/attendanceRules";
import { formatStudentFullName } from "../utils/gradesRules";
import {
  exportCourseScheduleExcel,
  exportCourseSchedulePDF,
  exportTeacherScheduleExcel,
  exportTeacherSchedulePDF,
} from "../utils/exporters";
import { PersonalNotesBoard } from "./PersonalNotesBoard";

interface OverviewViewProps {
  data: SchoolData;
  currentUser: AuthUser;
  activeView: ViewSimulationState;
  lastSavedAt: string | null;
  tursoConfigured?: boolean;
  attendanceRecords?: DailyAttendanceRecord[];
  supportActions?: IndividualSupportAction[];
  personalNotes?: PersonalNote[];
  calendarSettings?: AcademicCalendarSettings;
  calendarEvents?: AcademicCalendarEvent[];
  todayIso?: string;
  onPersonalNotesChanged?: Dispatch<SetStateAction<PersonalNote[]>>;
  onToggleReminderStatus?: (action: IndividualSupportAction) => void;
  onNotify?: (msg: string) => void;
}

const BENTO_PALETTE: Array<{
  bg: string;
  text: string;
  motif: "pie" | "bars" | "cross" | "arc" | "orbit";
}> = [
  { bg: "bg-[#F66363]", text: "text-white", motif: "pie" },
  { bg: "bg-[#EAEF5E]", text: "text-[#111318]", motif: "bars" },
  { bg: "bg-[#74D1FA]", text: "text-[#111318]", motif: "cross" },
  { bg: "bg-[#9D7CF6]", text: "text-white", motif: "arc" },
  { bg: "bg-[#87E8A5]", text: "text-[#111318]", motif: "orbit" },
];

function getTodayWeekdayOrNull(date: Date): DayOfWeek | null {
  const jsDay = date.getDay();
  const map: Record<number, DayOfWeek> = {
    1: "lunes",
    2: "martes",
    3: "miercoles",
    4: "jueves",
    5: "viernes",
  };
  return map[jsDay] ?? null;
}

function getDefaultWeekday(): DayOfWeek {
  return getTodayWeekdayOrNull(new Date()) ?? "lunes";
}

function formatSavedLocal(iso: string | null): string {
  if (!iso) return "Guardado automático activo";
  try {
    return new Date(iso).toLocaleString("es-CL", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return "Guardado automático activo";
  }
}

function BentoMotif({
  motif,
}: {
  motif: "pie" | "bars" | "cross" | "arc" | "orbit";
}) {
  if (motif === "pie") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 80 80"
        className="absolute -right-2 -bottom-2 h-20 w-20 opacity-20 pointer-events-none"
      >
        <circle cx="44" cy="44" r="32" fill="currentColor" />
        <path
          d="M44 44 L44 12 A32 32 0 0 1 76 44 Z"
          fill="#111318"
          opacity="0.35"
        />
      </svg>
    );
  }
  if (motif === "bars") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 80 80"
        className="absolute -right-1 -bottom-1 h-20 w-20 opacity-15 pointer-events-none"
      >
        <rect x="16" y="42" width="12" height="32" rx="4" fill="currentColor" />
        <rect x="34" y="28" width="12" height="46" rx="4" fill="currentColor" />
        <rect x="52" y="16" width="12" height="58" rx="4" fill="currentColor" />
      </svg>
    );
  }
  if (motif === "cross") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 80 80"
        className="absolute -right-2 -bottom-2 h-20 w-20 opacity-15 pointer-events-none"
      >
        <rect x="34" y="14" width="16" height="54" rx="6" fill="currentColor" />
        <rect x="15" y="33" width="54" height="16" rx="6" fill="currentColor" />
      </svg>
    );
  }
  if (motif === "arc") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 80 80"
        className="absolute -right-3 -bottom-3 h-20 w-20 opacity-20 pointer-events-none"
      >
        <circle
          cx="44"
          cy="44"
          r="28"
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
        />
        <circle
          cx="44"
          cy="44"
          r="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
        />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 80 80"
      className="absolute -right-2 -bottom-2 h-20 w-20 opacity-18 pointer-events-none"
    >
      <ellipse
        cx="42"
        cy="42"
        rx="30"
        ry="12"
        transform="rotate(-32 42 42)"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
      />
      <ellipse
        cx="42"
        cy="42"
        rx="30"
        ry="12"
        transform="rotate(32 42 42)"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
      />
      <circle cx="42" cy="42" r="5" fill="currentColor" />
    </svg>
  );
}

export function OverviewView({
  data,
  currentUser,
  activeView,
  lastSavedAt,
  tursoConfigured = false,
  attendanceRecords = [],
  supportActions = [],
  personalNotes = [],
  calendarSettings,
  calendarEvents = [],
  todayIso,
  onPersonalNotesChanged,
  onToggleReminderStatus,
  onNotify,
}: OverviewViewProps) {
  const navigate = useNavigate();
  const role = activeView.mode;
  const isRealAdmin = currentUser.role === "administrador";
  const isAdminView = role === "administrador";
  const isDocente = role === "docente";
  const isProfesorJefe = role === "profesor_jefe";
  const isInspectorPiso = role === "inspector_piso";
  const isInspectorGeneral = role === "inspector_general";
  const isConvivencia = role === "coordinador_convivencia";
  const isSimulating = isRealAdmin && role !== "administrador";

  const canViewSupportReminders =
    isAdminView || isConvivencia || isProfesorJefe;
  const canToggleRealSupport =
    currentUser.role === "administrador" ||
    currentUser.role === "coordinador_convivencia" ||
    currentUser.role === "profesor_jefe";

  const effectiveTodayIso = todayIso || getLocalChileTodayIso();
  const currentMonthIso = effectiveTodayIso.slice(0, 7);

  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(() =>
    getDefaultWeekday()
  );

  // Role-restricted course pool for course-based roles
  const allowedCourses = useMemo(() => {
    const raw = getAllowedCoursesForAttendance(
      data,
      role,
      activeView.activeTeacherId,
      isRealAdmin && role === "inspector_piso"
        ? null
        : currentUser.assignedCourseIds
    );
    return sortCoursesByLevel(raw, "asc");
  }, [data, role, activeView.activeTeacherId, isRealAdmin, currentUser.assignedCourseIds]);

  const sortedAllCourses = useMemo(
    () => sortCoursesByLevel(data.courses, "asc"),
    [data.courses]
  );

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    allowedCourses[0]?.id ?? sortedAllCourses[0]?.id ?? ""
  );
  const [quickTeacherId, setQuickTeacherId] = useState<string>(
    data.teachers[0]?.id ?? ""
  );
  // For Profesor Jefe: switch between "personal" (my classes) and "jefatura" (my homeroom course)
  const [teacherTimelineMode, setTeacherTimelineMode] = useState<
    "personal" | "jefatura"
  >("personal");

  const activeTeacher = useMemo(
    () =>
      activeView.activeTeacherId
        ? data.teachers.find((t) => t.id === activeView.activeTeacherId) ?? null
        : null,
    [data.teachers, activeView.activeTeacherId]
  );

  const homeroomCourse = useMemo(
    () =>
      isProfesorJefe && activeTeacher?.homeroomCourseId
        ? data.courses.find((c) => c.id === activeTeacher.homeroomCourseId) ?? null
        : null,
    [isProfesorJefe, activeTeacher, data.courses]
  );

  useEffect(() => {
    if (isDocente || (isProfesorJefe && !homeroomCourse)) {
      setTeacherTimelineMode("personal");
    }
  }, [isDocente, isProfesorJefe, homeroomCourse]);

  // Ensure selectedCourseId stays within allowedCourses
  const courseListForSelector = isAdminView ? sortedAllCourses : allowedCourses;
  const selectedCourse =
    courseListForSelector.find((c) => c.id === selectedCourseId) ??
    courseListForSelector[0];
  const selectedTeacher =
    data.teachers.find((t) => t.id === quickTeacherId) ?? data.teachers[0];

  const sortedBlocks = useMemo(
    () => getSortedBlocksForDay(data.blocks, selectedDay),
    [data.blocks, selectedDay]
  );

  const courseCoverage = useMemo(
    () =>
      isAdminView && selectedCourse
        ? getCourseCoverageStats(data, selectedCourse.id)
        : null,
    [isAdminView, data, selectedCourse]
  );

  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const todayWeekday = getTodayWeekdayOrNull(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowTimeLabel = now.toLocaleTimeString("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const liveClockInsertionIndex = useMemo(() => {
    if (todayWeekday !== selectedDay) return null;
    return getCurrentTimeInsertionIndex(sortedBlocks, nowMinutes);
  }, [todayWeekday, selectedDay, sortedBlocks, nowMinutes]);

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

  // Map for course-based daily view (Admin, Inspectors, Convivencia, or Profesor Jefe in Jefatura tab)
  const activeCourseForTimeline = isProfesorJefe
    ? homeroomCourse
    : selectedCourse;

  const dayCourseEntryByBlockId = useMemo(() => {
    const map = new Map<string, SchoolData["entries"][number]>();
    if (!activeCourseForTimeline) return map;
    for (const entry of data.entries) {
      if (
        entry.courseId === activeCourseForTimeline.id &&
        entry.day === selectedDay
      ) {
        map.set(entry.blockId, entry);
      }
    }
    return map;
  }, [data.entries, activeCourseForTimeline, selectedDay]);

  // Map for personal teacher daily view (Docente or Profesor Jefe in Mi Horario tab)
  const dayTeacherEntryByBlockId = useMemo(() => {
    const map = new Map<string, SchoolData["entries"][number]>();
    if (!activeTeacher) return map;
    for (const entry of data.entries) {
      if (
        entry.day === selectedDay &&
        (entry.teacherId === activeTeacher.id ||
          entry.supportTeacherId === activeTeacher.id)
      ) {
        map.set(entry.blockId, entry);
      }
    }
    return map;
  }, [data.entries, activeTeacher, selectedDay]);

  const studentMap = useMemo(
    () => new Map((data.gradebook?.students ?? []).map((s) => [s.id, s])),
    [data.gradebook?.students]
  );

  const pendingReminders = useMemo(() => {
    if (!canViewSupportReminders) return [];
    return supportActions
      .filter((a) => {
        if (a.status !== "pendiente") return false;
        if (isProfesorJefe) {
          return Boolean(homeroomCourse && a.courseId === homeroomCourse.id);
        }
        return true;
      })
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }, [canViewSupportReminders, supportActions, isProfesorJefe, homeroomCourse]);

  const overdueRemindersCount = useMemo(
    () =>
      pendingReminders.filter((a) => a.scheduledDate < effectiveTodayIso).length,
    [pendingReminders, effectiveTodayIso]
  );

  // Attendance stats for Inspector de Piso & Inspector General
  const students = data.gradebook?.students ?? [];
  const attendanceCourseStats = useMemo(() => {
    if (!isInspectorPiso && !isInspectorGeneral) return [];
    const targetCourses = isInspectorPiso ? allowedCourses : sortedAllCourses;
    return targetCourses.map((course) => ({
      course,
      stats: computeCourseAttendanceStats(
        attendanceRecords,
        students,
        course.id,
        effectiveTodayIso,
        currentMonthIso
      ),
    }));
  }, [
    isInspectorPiso,
    isInspectorGeneral,
    allowedCourses,
    sortedAllCourses,
    attendanceRecords,
    students,
    effectiveTodayIso,
    currentMonthIso,
  ]);

  const schoolAttendanceAggregate = useMemo(() => {
    if (!isInspectorGeneral && !isInspectorPiso) return null;
    let present = 0;
    let total = 0;
    let completedToday = 0;
    let lowStudents = 0;
    for (const item of attendanceCourseStats) {
      present += item.stats.presentTotal;
      total += item.stats.totalRecords;
      if (item.stats.isCompleteToday) completedToday += 1;
      lowStudents += item.stats.lowAttendanceStudents;
    }
    const percent =
      total > 0 ? Math.floor(((present / total) * 100) * 10 + 1e-9) / 10 : null;
    return {
      percent,
      completedToday,
      totalCourses: attendanceCourseStats.length,
      lowStudents,
    };
  }, [isInspectorGeneral, isInspectorPiso, attendanceCourseStats]);

  // At-risk student alerts for Coordinador de Convivencia
  const convivenciaAlerts = useMemo(() => {
    if (!isConvivencia) return [];
    return buildAtRiskStudentAlerts(data, attendanceRecords, null);
  }, [isConvivencia, data, attendanceRecords]);

  // Specialty Bento cards — ONLY computed/shown for Administrador
  const specialtyCards = useMemo(() => {
    if (!isAdminView) return [];
    const specs: Array<{
      specialty: SpecialtyType;
      title: string;
      subtitle: string;
      bg: string;
      text: string;
      motif: "pie" | "bars" | "cross" | "arc" | "orbit";
    }> = [
      {
        specialty: "plan_general",
        title: "Plan General",
        subtitle: "1º y 2º Medio",
        ...BENTO_PALETTE[0],
      },
      {
        specialty: "gastronomia_cocina",
        title: "Gastronomía",
        subtitle: "Cocina · 3º y 4º",
        ...BENTO_PALETTE[1],
      },
      {
        specialty: "atencion_enfermeria",
        title: "Enfermería",
        subtitle: "At. Enfermería · 3º y 4º",
        ...BENTO_PALETTE[2],
      },
      {
        specialty: "administracion_rrhh",
        title: "Adm. RR.HH.",
        subtitle: "4º Medio TP",
        ...BENTO_PALETTE[3],
      },
      {
        specialty: "atencion_parvulos",
        title: "At. Párvulos",
        subtitle: "Párvulos · 3º y 4º",
        ...BENTO_PALETTE[4],
      },
    ];

    return specs.map((spec) => {
      const matchingCourses = data.courses.filter(
        (c) => c.specialty === spec.specialty
      );
      const totalAssignedHours = matchingCourses.reduce((sum, c) => {
        const cov = getCourseCoverageStats(data, c.id);
        return sum + cov.totalAssigned;
      }, 0);
      return {
        ...spec,
        courses: matchingCourses,
        firstCourseId: matchingCourses[0]?.id ?? data.courses[0]?.id ?? "",
        totalAssignedHours,
      };
    });
  }, [isAdminView, data]);

  const handleSafeNotesChanged = onPersonalNotesChanged ?? (() => {});
  const handleSafeNotify = onNotify ?? (() => {});

  const upcomingCalendarEvents = useMemo(
    () =>
      calendarEvents
        .filter((ev) => ev.endDate >= effectiveTodayIso)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .slice(0, 4),
    [calendarEvents, effectiveTodayIso]
  );

  const renderAcademicCalendarCard = () => (
    <div className="rounded-[24px] sm:rounded-[26px] bg-white border border-black/8 p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[#FDF2F2] text-[#A5000E] flex items-center justify-center shrink-0">
            <CalendarDays className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-bold text-[#111318]">
              Calendario Escolar {calendarSettings?.academicYear ?? data.academicYear}
            </h3>
            <p className="text-[11px] text-[#6B7280] font-mono tabular-nums truncate">
              {calendarSettings
                ? `Ingreso ${formatShortDateEs(calendarSettings.startDate)} · Término ${formatShortDateEs(calendarSettings.endDate)}`
                : "Fechas institucionales, días sin clases y cambios de actividades"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate("/calendario")}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#111318] text-white text-[11px] font-semibold hover:bg-[#262932] transition-colors whitespace-nowrap shrink-0"
        >
          <span>{isAdminView ? "Gestionar" : "Ver calendario"}</span>
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>

      {upcomingCalendarEvents.length === 0 ? (
        <p className="text-xs text-[#6B7280] rounded-2xl bg-[#F6F7F9] px-4 py-3">
          No hay días sin clases ni cambios de actividades próximos registrados.
        </p>
      ) : (
        <ul className="divide-y divide-black/6 rounded-2xl border border-black/8 overflow-hidden bg-[#FCFCFD]">
          {upcomingCalendarEvents.map((ev) => {
            const isActiveToday =
              ev.startDate <= effectiveTodayIso && ev.endDate >= effectiveTodayIso;
            const rangeText =
              ev.startDate === ev.endDate
                ? formatShortDateEs(ev.startDate)
                : `${formatShortDateEs(ev.startDate)} – ${formatShortDateEs(ev.endDate)}`;
            const badgeColor =
              ev.kind === "sin_clases"
                ? "text-[#A5000E]"
                : ev.kind === "cambio_actividades"
                  ? "text-[#B45309]"
                  : ev.kind === "reunion"
                    ? "text-[#5B21B6]"
                    : "text-[#1D4ED8]";
            return (
              <li
                key={ev.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-[#111318] truncate">{ev.title}</p>
                  <p className={`text-[11px] font-semibold truncate ${badgeColor}`}>
                    {ACADEMIC_EVENT_KIND_LABELS[ev.kind]}
                    {ev.description ? ` · ${ev.description}` : ""}
                  </p>
                </div>
                <span className="font-mono text-[11px] font-semibold text-[#4B5563] tabular-nums whitespace-nowrap shrink-0">
                  {isActiveToday ? "Hoy" : rangeText}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const renderDayTabs = () => (
    <div
      role="tablist"
      aria-label="Día de la semana"
      className="flex sm:inline-flex w-full sm:w-auto items-center justify-between p-1 rounded-xl bg-[#F3F4F6]"
    >
      {DAYS_OF_WEEK.map((d) => {
        const active = selectedDay === d.id;
        return (
          <button
            key={d.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setSelectedDay(d.id)}
            className={`relative flex-1 sm:flex-initial px-2.5 py-1.5 text-[11px] font-semibold rounded-lg transition-colors text-center ${
              active ? "text-white" : "text-[#6B7280] hover:text-[#111318]"
            }`}
          >
            {active && (
              <motion.span
                layoutId="overview-day-pill"
                transition={{ type: "spring", stiffness: 480, damping: 36 }}
                className="absolute inset-0 rounded-lg bg-[#111318]"
              />
            )}
            <span className="relative z-10">{d.short}</span>
          </button>
        );
      })}
    </div>
  );

  const renderSupportRemindersCard = () => {
    if (!canViewSupportReminders) return null;
    return (
      <div className="rounded-[24px] sm:rounded-[26px] bg-white border border-black/8 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-[#FDF2F2] text-[#A5000E] flex items-center justify-center shrink-0">
              <CalendarClock className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-bold text-[#111318]">
                {isProfesorJefe && homeroomCourse
                  ? `Seguimiento · ${homeroomCourse.name}`
                  : "Recordatorios de seguimiento"}
              </h3>
              <p className="text-[11px] text-[#6B7280]">
                {pendingReminders.length === 0
                  ? "Sin entrevistas ni acciones pendientes"
                  : `${pendingReminders.length} pendiente${pendingReminders.length === 1 ? "" : "s"}${
                      overdueRemindersCount > 0
                        ? ` · ${overdueRemindersCount} vencida${overdueRemindersCount === 1 ? "" : "s"}`
                        : ""
                    }`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/seguimiento")}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#111318] text-white text-[11px] font-semibold hover:bg-[#262932] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Ver historial</span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        {pendingReminders.length === 0 ? (
          <div className="rounded-2xl bg-[#F6F7F9] px-4 py-4 text-xs text-[#6B7280] flex flex-wrap items-center justify-between gap-2">
            <span>
              No hay entrevistas o acciones individuales pendientes por realizar.
            </span>
            <button
              type="button"
              onClick={() => navigate("/seguimiento")}
              className="font-semibold text-[#111318] underline hover:opacity-75 whitespace-nowrap"
            >
              Revisar alertas
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-black/6 rounded-2xl border border-black/8 overflow-hidden bg-[#FCFCFD]">
            {pendingReminders.slice(0, 5).map((item) => {
              const student = studentMap.get(item.studentId);
              const courseName =
                courseMap.get(item.courseId)?.name ?? item.courseId;
              const isOverdue = item.scheduledDate < effectiveTodayIso;
              const isToday = item.scheduledDate === effectiveTodayIso;
              return (
                <li
                  key={item.id}
                  className="px-3.5 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-bold text-[#111318] truncate">
                        {student ? formatStudentFullName(student) : "Estudiante"}
                      </span>
                      <span className="text-[11px] font-mono text-[#6B7280]">
                        {courseName}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#4B5563] truncate">
                      {SUPPORT_ACTION_TYPE_LABELS[item.actionType]} · {item.summary}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                    <span
                      className={`text-[11px] font-mono font-semibold tabular-nums whitespace-nowrap ${
                        isOverdue
                          ? "text-[#A5000E]"
                          : isToday
                            ? "text-[#B45309]"
                            : "text-[#4B5563]"
                      }`}
                    >
                      {isOverdue
                        ? `Vencida · ${formatShortDateEs(item.scheduledDate)}`
                        : isToday
                          ? "Hoy"
                          : formatShortDateEs(item.scheduledDate)}
                    </span>
                    {canToggleRealSupport && onToggleReminderStatus && (
                      <button
                        type="button"
                        onClick={() => onToggleReminderStatus(item)}
                        className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg border border-black/10 bg-white hover:bg-[#ECFDF5] hover:border-[#A7F3D0] hover:text-[#15803D] text-[11px] font-semibold text-[#111318] transition-colors whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Realizada</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  // =========================================================================
  // TEACHER / PROFESOR JEFE DEDICATED OVERVIEW
  // Strictly personal schedule (+ homeroom course for Profesor Jefe),
  // own PDF/Excel downloads only, personal notes/reminders, zero Turso status.
  // =========================================================================
  if (isDocente || isProfesorJefe) {
    const showingHomeroom =
      isProfesorJefe && teacherTimelineMode === "jefatura" && Boolean(homeroomCourse);

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left Column: Strictly My Personal Schedule (and Homeroom Course for Profesor Jefe) */}
        <section
          aria-label="Mi jornada diaria"
          className="lg:col-span-5 space-y-4"
        >
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isProfesorJefe && homeroomCourse ? (
                <div
                  role="tablist"
                  aria-label="Tipo de horario"
                  className="inline-flex items-center p-1 rounded-xl bg-[#F3F4F6]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!showingHomeroom}
                    onClick={() => setTeacherTimelineMode("personal")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      !showingHomeroom
                        ? "bg-white text-[#111318] shadow-xs"
                        : "text-[#6B7280] hover:text-[#111318]"
                    }`}
                  >
                    Mi horario
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={showingHomeroom}
                    onClick={() => setTeacherTimelineMode("jefatura")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      showingHomeroom
                        ? "bg-white text-[#111318] shadow-xs"
                        : "text-[#6B7280] hover:text-[#111318]"
                    }`}
                  >
                    Jefatura {homeroomCourse.name}
                  </button>
                </div>
              ) : (
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-[#111318] truncate">
                    Mi horario diario
                  </h2>
                  {activeTeacher && (
                    <p className="text-xs text-[#6B7280] truncate">
                      {activeTeacher.name}
                    </p>
                  )}
                </div>
              )}

              {renderDayTabs()}
            </div>

            {/* Strictly Self / Homeroom Download Bar (NEVER other teachers) */}
            {(activeTeacher || showingHomeroom) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F6F7F9] px-3.5 py-2.5">
                <span className="text-xs font-semibold text-[#374151] truncate">
                  {showingHomeroom && homeroomCourse
                    ? `Horario ${homeroomCourse.name}`
                    : activeTeacher
                      ? activeTeacher.name
                      : "Mi horario"}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (showingHomeroom && homeroomCourse) {
                        exportCourseSchedulePDF(data, homeroomCourse.id);
                      } else if (activeTeacher) {
                        exportTeacherSchedulePDF(data, activeTeacher.id);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg bg-[#111318] text-white text-[11px] font-semibold hover:bg-[#262932] transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (showingHomeroom && homeroomCourse) {
                        exportCourseScheduleExcel(data, homeroomCourse.id);
                      } else if (activeTeacher) {
                        exportTeacherScheduleExcel(data, activeTeacher.id);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg bg-white border border-black/10 text-[#111318] text-[11px] font-semibold hover:bg-black/5 transition-colors whitespace-nowrap"
                  >
                    <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                    <span>Excel</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {!activeTeacher ? (
            <div className="rounded-2xl bg-[#F6F7F9] border border-dashed border-black/12 p-6 text-center space-y-1.5">
              <p className="text-xs font-semibold text-[#111318]">
                Tu cuenta aún no está vinculada a un profesor del horario.
              </p>
              <p className="text-[11px] text-[#6B7280]">
                Solicita a Coordinación Técnico Pedagógica que asocie tu perfil docente en Cuentas.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {sortedBlocks.map((block, index) => {
                const entry =
                  block.kind === "class"
                    ? showingHomeroom
                      ? dayCourseEntryByBlockId.get(block.id)
                      : dayTeacherEntryByBlockId.get(block.id)
                    : undefined;

                const subject = entry ? subjectMap.get(entry.subjectId) : undefined;
                const entryCourse = entry ? courseMap.get(entry.courseId) : undefined;
                const entryTeacher = entry ? teacherMap.get(entry.teacherId) : undefined;
                const isSupportRole =
                  !showingHomeroom &&
                  Boolean(entry && entry.supportTeacherId === activeTeacher.id);

                return (
                  <div key={block.id} className="space-y-2">
                    {liveClockInsertionIndex === index && (
                      <div className="flex items-center gap-3 py-0.5">
                        <span className="w-12 text-right font-mono text-[11px] font-bold text-[#111318] tabular-nums shrink-0">
                          {nowTimeLabel}
                        </span>
                        <div className="flex-1 flex items-center">
                          <span className="h-2 w-2 rounded-full bg-[#111318] -mr-0.5 shrink-0" />
                          <div className="h-[2px] w-full bg-[#111318]" />
                        </div>
                      </div>
                    )}

                    <div className="flex items-stretch gap-3">
                      <div className="w-12 pt-2 text-right font-mono text-[11px] text-[#9CA3AF] tabular-nums shrink-0">
                        {block.startTime}
                      </div>

                      {block.kind !== "class" ? (
                        <div className="flex-1 rounded-2xl bg-diagonal-hatch border border-black/5 px-4 py-2.5 flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#6B7280]">
                            {block.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                            {block.startTime} – {block.endTime}
                          </span>
                        </div>
                      ) : entry && subject ? (
                        <button
                          type="button"
                          onClick={() => navigate("/horarios")}
                          className="group relative flex-1 text-left rounded-2xl bg-[#F7F8FA] hover:bg-[#F1F3F6] transition-colors overflow-hidden pl-4 pr-3.5 py-3 border border-black/[0.04]"
                        >
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-2 bottom-2 w-[3.5px] rounded-r-full"
                            style={{
                              backgroundColor: subject.accentColor ?? "#111318",
                            }}
                          />
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                                {block.startTime} – {block.endTime} ·{" "}
                                {block.pedagogicalHours} hrs ped.
                              </p>
                              <p className="font-display text-sm font-bold text-[#111318] mt-0.5 leading-snug truncate">
                                {showingHomeroom
                                  ? subject.name
                                  : `${entryCourse?.name ?? entry.courseId} · ${subject.name}`}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-[#6B7280]">
                                <span className="truncate">
                                  {showingHomeroom
                                    ? entryTeacher?.name ?? "Docente"
                                    : isSupportRole
                                      ? "Apoyo PIE en aula"
                                      : "Clase titular"}
                                </span>
                                {entry.room && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-semibold text-[#111318]">
                                      {entry.room}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                            <span className="font-mono text-[11px] font-semibold text-[#525866] shrink-0">
                              {subject.code}
                            </span>
                          </div>
                        </button>
                      ) : (
                        <div className="flex-1 rounded-2xl bg-[#FAFAFB] border border-dashed border-black/8 px-4 py-2.5 flex items-center justify-between">
                          <div>
                            <p className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                              {block.startTime} – {block.endTime}
                            </p>
                            <p className="text-xs text-[#9CA3AF] mt-0.5">
                              {showingHomeroom
                                ? "Sin clase asignada"
                                : "Hora libre / no lectiva"}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {liveClockInsertionIndex === sortedBlocks.length &&
                sortedBlocks.length > 0 && (
                  <div className="flex items-center gap-3 py-0.5">
                    <span className="w-12 text-right font-mono text-[11px] font-bold text-[#111318] tabular-nums shrink-0">
                      {nowTimeLabel}
                    </span>
                    <div className="flex-1 flex items-center">
                      <span className="h-2 w-2 rounded-full bg-[#111318] -mr-0.5 shrink-0" />
                      <div className="h-[2px] w-full bg-[#111318]" />
                    </div>
                  </div>
                )}
            </div>
          )}
        </section>

        {/* Right Column: Personal Customizable Notes & Reminders (+ Homeroom Seguimiento for Profesor Jefe) */}
        <section className="lg:col-span-7 space-y-5">
          <PersonalNotesBoard
            notes={personalNotes}
            todayIso={effectiveTodayIso}
            isSimulatingOtherRole={isSimulating}
            onNotesChanged={handleSafeNotesChanged}
            onNotify={handleSafeNotify}
          />

          {isProfesorJefe && renderSupportRemindersCard()}

          {renderAcademicCalendarCard()}

          {/* Compact Role-Scoped Quick Actions (Zero Turso Status) */}
          <div className="rounded-[24px] bg-[#F6F7F9] p-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[#4B5563]">
              Accesos directos
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate("/horarios")}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-white border border-black/8 hover:bg-black/5 text-xs font-semibold text-[#111318] whitespace-nowrap"
              >
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Horario semanal</span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/notas")}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-xs font-semibold text-white whitespace-nowrap"
              >
                <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Notas</span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/asistencia")}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-white border border-black/8 hover:bg-black/5 text-xs font-semibold text-[#111318] whitespace-nowrap"
              >
                <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Asistencia</span>
              </button>
              {isProfesorJefe && (
                <button
                  type="button"
                  onClick={() => navigate("/seguimiento")}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-white border border-black/8 hover:bg-black/5 text-xs font-semibold text-[#111318] whitespace-nowrap"
                >
                  <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Seguimiento</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // INSPECTOR DE PISO / INSPECTOR GENERAL / COORDINADOR DE CONVIVENCIA
  // Role-focused operational dashboard + personal notes, zero Turso status.
  // =========================================================================
  if (isInspectorPiso || isInspectorGeneral || isConvivencia) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left Column: Operational Alerts (Convivencia) or Assigned Course Daily Schedule */}
        <section className="lg:col-span-5 space-y-5">
          {isConvivencia && (
            <div className="rounded-[24px] sm:rounded-[26px] bg-white border border-black/8 p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
                    <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm sm:text-base font-bold text-[#111318]">
                      Alertas prioritarias
                    </h2>
                    <p className="text-[11px] text-[#6B7280] tabular-nums">
                      {convivenciaAlerts.length} estudiante
                      {convivenciaAlerts.length === 1 ? "" : "s"} bajo 85% o en riesgo Decreto 67
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/seguimiento")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#111318] text-white text-[11px] font-semibold hover:bg-[#262932] whitespace-nowrap shrink-0"
                >
                  <span>Gestionar</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>

              {convivenciaAlerts.length === 0 ? (
                <p className="text-xs text-[#6B7280] bg-[#F6F7F9] rounded-2xl px-4 py-4">
                  No se detectan estudiantes bajo 85% de asistencia ni en riesgo de repitencia.
                </p>
              ) : (
                <ul className="divide-y divide-black/6 rounded-2xl border border-black/8 overflow-hidden bg-[#FCFCFD]">
                  {convivenciaAlerts.slice(0, 6).map((alert) => (
                    <li
                      key={alert.student.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#111318] truncate">
                          {formatStudentFullName(alert.student)}
                        </p>
                        <p className="text-[11px] text-[#6B7280] truncate">
                          {alert.course.name}
                          {alert.attendancePercent !== null
                            ? ` · Asistencia ${formatPercent(alert.attendancePercent)}`
                            : ""}
                          {alert.triggerReason === "riesgo_repitencia" ||
                          alert.triggerReason === "ambos"
                            ? " · Riesgo Decreto 67"
                            : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate("/seguimiento")}
                        className="text-[11px] font-semibold text-[#A5000E] hover:underline whitespace-nowrap shrink-0"
                      >
                        Registrar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Read-only Daily Course Schedule for locating courses/teachers */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="overview-ops-course" className="sr-only">
                Seleccionar curso
              </label>
              <select
                id="overview-ops-course"
                value={selectedCourse?.id ?? ""}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="w-full sm:w-auto max-w-full min-h-[38px] rounded-xl bg-[#F3F4F6] pl-3.5 pr-8 py-1.5 text-xs font-semibold text-[#111318] border border-transparent focus:border-[#111318]/25 focus:outline-none truncate"
              >
                {courseListForSelector.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {SPECIALTY_LABELS[c.specialty]}
                  </option>
                ))}
              </select>
              {renderDayTabs()}
            </div>

            <div className="space-y-2">
              {sortedBlocks.map((block, index) => {
                const entry =
                  block.kind === "class"
                    ? dayCourseEntryByBlockId.get(block.id)
                    : undefined;
                const subject = entry ? subjectMap.get(entry.subjectId) : undefined;
                const teacher = entry ? teacherMap.get(entry.teacherId) : undefined;

                return (
                  <div key={block.id} className="space-y-2">
                    {liveClockInsertionIndex === index && (
                      <div className="flex items-center gap-3 py-0.5">
                        <span className="w-12 text-right font-mono text-[11px] font-bold text-[#111318] tabular-nums shrink-0">
                          {nowTimeLabel}
                        </span>
                        <div className="flex-1 flex items-center">
                          <span className="h-2 w-2 rounded-full bg-[#111318] -mr-0.5 shrink-0" />
                          <div className="h-[2px] w-full bg-[#111318]" />
                        </div>
                      </div>
                    )}

                    <div className="flex items-stretch gap-3">
                      <div className="w-12 pt-2 text-right font-mono text-[11px] text-[#9CA3AF] tabular-nums shrink-0">
                        {block.startTime}
                      </div>
                      {block.kind !== "class" ? (
                        <div className="flex-1 rounded-2xl bg-diagonal-hatch border border-black/5 px-4 py-2 flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#6B7280]">
                            {block.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                            {block.startTime} – {block.endTime}
                          </span>
                        </div>
                      ) : (
                        <div className="relative flex-1 rounded-2xl bg-[#F7F8FA] overflow-hidden pl-4 pr-3.5 py-2.5 border border-black/[0.04]">
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-2 bottom-2 w-[3.5px] rounded-r-full"
                            style={{
                              backgroundColor: subject?.accentColor ?? "#D1D5DB",
                            }}
                          />
                          {entry && subject ? (
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                                  {block.startTime} – {block.endTime}
                                </p>
                                <p className="font-display text-sm font-bold text-[#111318] mt-0.5 truncate">
                                  {subject.name}
                                </p>
                                <p className="text-xs text-[#6B7280] mt-0.5 truncate">
                                  {teacher?.name ?? "Sin docente"}
                                  {entry.room ? ` · ${entry.room}` : ""}
                                </p>
                              </div>
                              <span className="font-mono text-[11px] font-semibold text-[#525866] shrink-0">
                                {subject.code}
                              </span>
                            </div>
                          ) : (
                            <p className="text-xs text-[#9CA3AF] py-1">
                              Sin clase programada
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right Column: Role-Specific Operational Summary + Personal Notes */}
        <section className="lg:col-span-7 space-y-5">
          {(isInspectorPiso || isInspectorGeneral) && schoolAttendanceAggregate && (
            <div className="rounded-[24px] sm:rounded-[26px] bg-white border border-black/8 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-[#111318]">
                    {isInspectorPiso
                      ? "Asistencia de mis cursos hoy"
                      : "Supervisión de asistencia del liceo"}
                  </h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    {formatMonthLabelEs(currentMonthIso)} · Registro diario (Presente / Ausente)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/asistencia")}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isInspectorPiso ? "Pasar lista" : "Ver planillas"}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-[#F6F7F9] p-3.5">
                  <p className="text-[11px] text-[#6B7280] font-medium">
                    Cursos hoy
                  </p>
                  <p className="font-display text-xl font-bold text-[#111318] mt-1 tabular-nums">
                    {schoolAttendanceAggregate.completedToday}/
                    {schoolAttendanceAggregate.totalCourses}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F6F7F9] p-3.5">
                  <p className="text-[11px] text-[#6B7280] font-medium">
                    Asistencia mes
                  </p>
                  <p className="font-display text-xl font-bold text-[#111318] mt-1 tabular-nums">
                    {formatPercent(schoolAttendanceAggregate.percent)}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F6F7F9] p-3.5">
                  <p className="text-[11px] text-[#6B7280] font-medium">
                    Bajo 85%
                  </p>
                  <p
                    className={`font-display text-xl font-bold mt-1 tabular-nums ${
                      schoolAttendanceAggregate.lowStudents > 0
                        ? "text-[#A5000E]"
                        : "text-[#15803D]"
                    }`}
                  >
                    {schoolAttendanceAggregate.lowStudents}
                  </p>
                </div>
              </div>

              {isInspectorPiso && attendanceCourseStats.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {attendanceCourseStats.map(({ course, stats }) => (
                    <button
                      key={course.id}
                      type="button"
                      onClick={() =>
                        navigate(
                          `/asistencia?course=${encodeURIComponent(course.id)}`
                        )
                      }
                      className="text-left rounded-2xl border border-black/8 bg-[#FCFCFD] hover:bg-[#F3F4F6] px-3.5 py-3 flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#111318] truncate">
                          {course.name}
                        </p>
                        <p className="text-[11px] text-[#6B7280] tabular-nums">
                          Hoy: {stats.registeredTodayCount}/{stats.totalStudents} · Mes:{" "}
                          {formatPercent(stats.percent)}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          stats.isCompleteToday
                            ? "text-[#15803D]"
                            : "text-[#B45309]"
                        }`}
                      >
                        {stats.isCompleteToday ? "Listo" : "Pendiente"}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {isInspectorGeneral && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate("/estadisticas")}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] text-xs font-semibold text-[#111318]"
                  >
                    <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Estadísticas generales</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate("/horarios")}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] text-xs font-semibold text-[#111318]"
                  >
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Consultar horarios</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {isConvivencia && renderSupportRemindersCard()}

          <PersonalNotesBoard
            notes={personalNotes}
            todayIso={effectiveTodayIso}
            isSimulatingOtherRole={isSimulating}
            onNotesChanged={handleSafeNotesChanged}
            onNotify={handleSafeNotify}
          />

          {renderAcademicCalendarCard()}
        </section>
      </div>
    );
  }

  // =========================================================================
  // ADMINISTRADOR FULL INSTITUTIONAL OVERVIEW
  // =========================================================================
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
      {/* Left Column: Daily Course Schedule Timeline */}
      <section aria-label="Jornada diaria" className="lg:col-span-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="overview-course" className="sr-only">
            Seleccionar curso para vista diaria
          </label>
          <select
            id="overview-course"
            value={selectedCourse?.id ?? ""}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="w-full sm:w-auto max-w-full min-h-[38px] rounded-xl bg-[#F3F4F6] pl-3.5 pr-8 py-1.5 text-xs font-semibold text-[#111318] border border-transparent focus:border-[#111318]/25 focus:outline-none truncate"
          >
            {sortedAllCourses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {SPECIALTY_LABELS[c.specialty]}
              </option>
            ))}
          </select>

          {renderDayTabs()}
        </div>

        <div className="space-y-2.5">
          {sortedBlocks.length === 0 && (
            <div className="rounded-2xl bg-[#F6F7F9] border border-dashed border-black/10 px-4 py-8 text-center">
              <p className="text-xs font-semibold text-[#4B5563]">
                Sin bloques activos configurados para este día.
              </p>
              <button
                type="button"
                onClick={() => navigate("/jornada")}
                className="mt-2 text-xs font-semibold text-[#111318] underline hover:opacity-75"
              >
                Configurar jornada diaria
              </button>
            </div>
          )}
          {sortedBlocks.map((block, index) => {
            const entry =
              block.kind === "class"
                ? dayCourseEntryByBlockId.get(block.id)
                : undefined;

            const subject = entry ? subjectMap.get(entry.subjectId) : undefined;
            const teacher = entry ? teacherMap.get(entry.teacherId) : undefined;
            const support = entry?.supportTeacherId
              ? teacherMap.get(entry.supportTeacherId)
              : undefined;

            return (
              <div key={block.id} className="space-y-2">
                {liveClockInsertionIndex === index && (
                  <div className="flex items-center gap-3 py-0.5">
                    <span className="w-12 text-right font-mono text-[11px] font-bold text-[#111318] tabular-nums shrink-0">
                      {nowTimeLabel}
                    </span>
                    <div className="flex-1 flex items-center">
                      <span className="h-2 w-2 rounded-full bg-[#111318] -mr-0.5 shrink-0" />
                      <div className="h-[2px] w-full bg-[#111318]" />
                    </div>
                  </div>
                )}

                <div className="flex items-stretch gap-3">
                  <div className="w-12 pt-2 text-right font-mono text-[11px] text-[#9CA3AF] tabular-nums shrink-0">
                    {block.startTime}
                  </div>

                  {block.kind !== "class" ? (
                    <div className="flex-1 rounded-2xl bg-diagonal-hatch border border-black/5 px-4 py-2.5 flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#6B7280]">
                        {block.label}
                      </span>
                      <span className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                        {block.startTime} – {block.endTime}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          selectedCourse
                            ? `/horarios?course=${encodeURIComponent(
                                selectedCourse.id
                              )}`
                            : "/horarios"
                        )
                      }
                      className="group relative flex-1 text-left rounded-2xl bg-[#F7F8FA] hover:bg-[#F1F3F6] transition-colors overflow-hidden pl-4 pr-3.5 py-3 border border-black/[0.04]"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2 bottom-2 w-[3.5px] rounded-r-full"
                        style={{
                          backgroundColor: subject?.accentColor ?? "#D1D5DB",
                        }}
                      />

                      {entry && subject ? (
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                              {block.startTime} – {block.endTime} ·{" "}
                              {block.pedagogicalHours} hrs ped.
                            </p>
                            <p className="font-display text-sm font-bold text-[#111318] mt-0.5 leading-snug truncate">
                              {subject.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-[#6B7280]">
                              <span className="truncate">
                                {teacher?.name ?? "Docente por asignar"}
                              </span>
                              {entry.room && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#4B5563]">
                                    {entry.room}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="font-mono text-[11px] font-semibold text-[#525866]">
                              {subject.code}
                            </span>
                            {support && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#92400E]">
                                <UserCheck
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                PIE
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between py-1">
                          <div>
                            <p className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                              {block.startTime} – {block.endTime}
                            </p>
                            <p className="text-xs font-medium text-[#9CA3AF] mt-0.5">
                              Bloque libre · Tocar para asignar
                            </p>
                          </div>
                          <ArrowRight
                            className="h-3.5 w-3.5 text-[#9CA3AF] group-hover:translate-x-0.5 transition-transform"
                            aria-hidden="true"
                          />
                        </div>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {liveClockInsertionIndex === sortedBlocks.length &&
            sortedBlocks.length > 0 && (
              <div className="flex items-center gap-3 py-0.5">
                <span className="w-12 text-right font-mono text-[11px] font-bold text-[#111318] tabular-nums shrink-0">
                  {nowTimeLabel}
                </span>
                <div className="flex-1 flex items-center">
                  <span className="h-2 w-2 rounded-full bg-[#111318] -mr-0.5 shrink-0" />
                  <div className="h-[2px] w-full bg-[#111318]" />
                </div>
              </div>
            )}
        </div>
      </section>

      {/* Right Column: Bento Specialties + Plan 42h + Teacher Downloads + Seguimiento + Notes + Turso */}
      <section className="lg:col-span-7 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {specialtyCards.map((card) => (
            <motion.button
              key={card.specialty}
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.985 }}
              transition={{ duration: 0.15 }}
              onClick={() =>
                navigate(
                  `/horarios?course=${encodeURIComponent(card.firstCourseId)}`
                )
              }
              className={`relative overflow-hidden text-left rounded-[26px] p-4 sm:p-5 min-h-[144px] flex flex-col justify-between ${card.bg} ${card.text}`}
            >
              <div>
                <p className="text-[11px] font-medium opacity-75">
                  {card.subtitle}
                </p>
                <h2 className="font-display text-lg sm:text-[19px] font-bold leading-tight mt-1">
                  {card.title}
                </h2>
              </div>

              <div className="relative z-10 flex items-center gap-1.5 text-xs font-medium opacity-90">
                <span className="tabular-nums">
                  {card.courses.length}{" "}
                  {card.courses.length === 1 ? "curso" : "cursos"}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {card.totalAssignedHours} hrs
                </span>
              </div>

              <BentoMotif motif={card.motif} />
            </motion.button>
          ))}

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.985 }}
            transition={{ duration: 0.15 }}
            onClick={() => navigate("/asignaturas")}
            className="rounded-[26px] bg-[#F3F4F6] hover:bg-[#EAECEF] transition-colors p-4 sm:p-5 min-h-[144px] flex flex-col items-center justify-center text-center"
          >
            <span className="font-display text-2xl font-bold text-[#111318]">
              ✳
            </span>
            <p className="font-display text-sm font-bold text-[#111318] mt-1.5 tabular-nums">
              +{data.subjects.length} asignaturas
            </p>
            <p className="text-[11px] text-[#6B7280] mt-0.5 tabular-nums">
              {data.teachers.length} docentes · {data.courses.length} cursos
            </p>
          </motion.button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-[26px] bg-[#F6F7F9] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#111318]">
                  Plan 42 horas
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  {selectedCourse?.name ?? "Curso"} · Cobertura semanal
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  navigate(
                    selectedCourse
                      ? `/horarios?course=${encodeURIComponent(
                          selectedCourse.id
                        )}`
                      : "/horarios"
                  )
                }
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#111318] text-white text-[11px] font-semibold hover:bg-[#262932] transition-colors shrink-0"
              >
                <span>Ver</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-medium text-[#6B7280]">
                  {courseCoverage
                    ? `${courseCoverage.totalSupported} bloques con PIE`
                    : "Sin datos"}
                </span>
                <span className="font-display text-2xl font-bold text-[#111318] tabular-nums">
                  {courseCoverage
                    ? `${courseCoverage.totalAssigned}/${courseCoverage.totalRequired}`
                    : "0/42"}
                </span>
              </div>

              <div className="h-9 w-full rounded-2xl bg-[#E5E7EB] overflow-hidden p-1">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{
                    width: `${Math.min(100, courseCoverage?.percent ?? 0)}%`,
                  }}
                  transition={{ duration: 0.45, ease: "easeOut" }}
                  className="h-full rounded-xl bg-[#111318]"
                />
              </div>

              {selectedCourse && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      exportCourseSchedulePDF(data, selectedCourse.id)
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-white border border-black/8 text-xs font-semibold text-[#111318] hover:bg-black/5 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>PDF {selectedCourse.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportCourseScheduleExcel(data, selectedCourse.id)
                    }
                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-white border border-black/8 text-xs font-semibold text-[#111318] hover:bg-black/5 transition-colors whitespace-nowrap"
                  >
                    <FileSpreadsheet
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    />
                    <span>Excel</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-[26px] bg-[#F6F7F9] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#111318]">
                  Horario por Profesor
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Descarga directa en PDF o Excel
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/reportes")}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-black/8 text-[#111318] text-[11px] font-semibold hover:bg-black/5 transition-colors shrink-0"
              >
                <span>Todos</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5">
              <label htmlFor="overview-quick-teacher" className="sr-only">
                Seleccionar profesor para descargar horario
              </label>
              <select
                id="overview-quick-teacher"
                value={selectedTeacher?.id ?? ""}
                onChange={(e) => setQuickTeacherId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl bg-white border border-black/8 px-3 py-2 text-xs font-semibold text-[#111318] focus:border-[#111318] focus:outline-none truncate"
              >
                {data.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.role === "diferencial" ? "PIE" : "Asignatura"})
                  </option>
                ))}
              </select>

              {selectedTeacher && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      exportTeacherSchedulePDF(data, selectedTeacher.id)
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932] transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>PDF Docente</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportTeacherScheduleExcel(data, selectedTeacher.id)
                    }
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-black/8 text-xs font-semibold text-[#111318] hover:bg-black/5 transition-colors whitespace-nowrap"
                  >
                    <FileSpreadsheet
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    />
                    <span>Excel</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {renderSupportRemindersCard()}

        <PersonalNotesBoard
          notes={personalNotes}
          todayIso={effectiveTodayIso}
          isSimulatingOtherRole={false}
          onNotesChanged={handleSafeNotesChanged}
          onNotify={handleSafeNotify}
        />

        {renderAcademicCalendarCard()}

        {/* Turso Cloud Persistence Strip — Strictly Admin Only */}
        <div className="rounded-[24px] sm:rounded-[26px] bg-white border border-black/8 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <HardDrive
              className="h-5 w-5 text-[#111318] shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#111318]">
                {tursoConfigured
                  ? "Sincronizado con Turso Cloud"
                  : "Guardado activo (listo para Turso)"}
              </p>
              <p className="text-xs text-[#6B7280] font-mono tabular-nums truncate">
                {formatSavedLocal(lastSavedAt)} · Sesión protegida
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => navigate("/asistencia")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-xs font-semibold text-white transition-colors whitespace-nowrap flex-1 sm:flex-none"
            >
              <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Asistencia</span>
            </button>
            <button
              type="button"
              onClick={() => navigate("/seguimiento")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap flex-1 sm:flex-none"
            >
              <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Seguimiento</span>
            </button>
            <button
              type="button"
              onClick={() => navigate("/notas")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap flex-1 sm:flex-none"
            >
              <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Notas</span>
            </button>
            <button
              type="button"
              onClick={() => navigate("/estadisticas")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap flex-1 sm:flex-none"
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Estadísticas</span>
            </button>
            <button
              type="button"
              onClick={() => navigate("/profesores")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Profesores</span>
            </button>
            <button
              type="button"
              onClick={() => navigate("/asignaturas")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Asignaturas</span>
            </button>
            <button
              type="button"
              onClick={() => navigate("/jornada")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Jornada</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
