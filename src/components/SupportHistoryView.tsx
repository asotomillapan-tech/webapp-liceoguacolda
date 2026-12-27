import { FormEvent, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ClipboardPlus,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  DailyAttendanceRecord,
  IndividualSupportAction,
  SUPPORT_ACTION_TYPE_LABELS,
  SUPPORT_TRIGGER_LABELS,
  SYSTEM_ROLE_LABELS,
  SchoolData,
  SupportActionStatus,
  SupportActionType,
  SupportTriggerReason,
  ViewSimulationState,
} from "../types/schedule";
import {
  AuthUser,
  createSupportActionApi,
  deleteSupportActionApi,
  updateSupportActionApi,
} from "../utils/api";
import {
  buildAtRiskStudentAlerts,
  formatPercent,
  formatShortDateEs,
  getLocalChileTodayIso,
} from "../utils/attendanceRules";
import {
  formatGrade,
  formatStudentFullName,
  getStudentsForCourse,
} from "../utils/gradesRules";
import { sortCoursesByLevel } from "../utils/schedulerRules";

interface SupportHistoryViewProps {
  data: SchoolData;
  currentUser: AuthUser;
  activeView: ViewSimulationState;
  attendanceRecords: DailyAttendanceRecord[];
  supportActions: IndividualSupportAction[];
  todayIso: string;
  onActionsChanged: (next: IndividualSupportAction[]) => void;
  onNotify: (msg: string) => void;
}

type SupportTab = "alertas" | "historial";

export function SupportHistoryView({
  data,
  currentUser,
  activeView,
  attendanceRecords,
  supportActions,
  todayIso,
  onActionsChanged,
  onNotify,
}: SupportHistoryViewProps) {
  const effectiveTodayIso = todayIso || getLocalChileTodayIso();
  const effectiveRole = activeView.mode;
  const isFullSchoolAccess =
    effectiveRole === "administrador" ||
    effectiveRole === "coordinador_convivencia";
  const isHomeroomTeacher = effectiveRole === "profesor_jefe";
  const canAccess = isFullSchoolAccess || isHomeroomTeacher;

  const canMutateReal =
    currentUser.role === "administrador" ||
    currentUser.role === "coordinador_convivencia" ||
    currentUser.role === "profesor_jefe";

  const linkedTeacher = useMemo(
    () =>
      activeView.activeTeacherId
        ? data.teachers.find((t) => t.id === activeView.activeTeacherId) ?? null
        : null,
    [data.teachers, activeView.activeTeacherId]
  );

  const homeroomCourseId = linkedTeacher?.homeroomCourseId ?? null;
  const scopeCourseIds: string[] | null = useMemo(() => {
    if (isFullSchoolAccess) return null;
    if (isHomeroomTeacher) return homeroomCourseId ? [homeroomCourseId] : [];
    return [];
  }, [isFullSchoolAccess, isHomeroomTeacher, homeroomCourseId]);

  const availableCourses = useMemo(() => {
    const sorted = sortCoursesByLevel(data.courses, "asc");
    if (scopeCourseIds === null) return sorted;
    const set = new Set(scopeCourseIds);
    return sorted.filter((c) => set.has(c.id));
  }, [data.courses, scopeCourseIds]);

  const [tab, setTab] = useState<SupportTab>("alertas");
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [reasonFilter, setReasonFilter] = useState<
    "all" | "ambos" | "riesgo_repitencia" | "inasistencia_alta"
  >("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | SupportActionStatus
  >("all");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAction, setEditingAction] =
    useState<IndividualSupportAction | null>(null);
  const [formCourseId, setFormCourseId] = useState<string>("");
  const [formStudentId, setFormStudentId] = useState<string>("");
  const [formType, setFormType] = useState<SupportActionType>(
    "entrevista_apoderado"
  );
  const [formTrigger, setFormTrigger] =
    useState<SupportTriggerReason>("inasistencia_alta");
  const [formDate, setFormDate] = useState<string>(effectiveTodayIso);
  const [formStatus, setFormStatus] =
    useState<SupportActionStatus>("pendiente");
  const [formSummary, setFormSummary] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] =
    useState<IndividualSupportAction | null>(null);

  const courseMap = useMemo(
    () => new Map(data.courses.map((c) => [c.id, c])),
    [data.courses]
  );
  const studentMap = useMemo(
    () => new Map((data.gradebook?.students ?? []).map((s) => [s.id, s])),
    [data.gradebook?.students]
  );

  const alerts = useMemo(
    () => buildAtRiskStudentAlerts(data, attendanceRecords, scopeCourseIds),
    [data, attendanceRecords, scopeCourseIds]
  );

  const filteredAlerts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return alerts.filter((a) => {
      if (courseFilter !== "all" && a.course.id !== courseFilter) return false;
      if (reasonFilter !== "all" && a.triggerReason !== reasonFilter) return false;
      if (
        q &&
        !formatStudentFullName(a.student).toLowerCase().includes(q) &&
        !a.course.name.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [alerts, courseFilter, reasonFilter, search]);

  const filteredActions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const allowedSet = scopeCourseIds ? new Set(scopeCourseIds) : null;
    return supportActions
      .filter((a) => {
        if (allowedSet && !allowedSet.has(a.courseId)) return false;
        if (courseFilter !== "all" && a.courseId !== courseFilter) return false;
        if (statusFilter !== "all" && a.status !== statusFilter) return false;
        if (q) {
          const student = studentMap.get(a.studentId);
          const studentName = student
            ? formatStudentFullName(student).toLowerCase()
            : "";
          const courseName = (courseMap.get(a.courseId)?.name ?? "").toLowerCase();
          if (
            !studentName.includes(q) &&
            !courseName.includes(q) &&
            !a.summary.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === "pendiente" ? -1 : 1;
        return a.scheduledDate.localeCompare(b.scheduledDate);
      });
  }, [
    supportActions,
    scopeCourseIds,
    courseFilter,
    statusFilter,
    search,
    studentMap,
    courseMap,
  ]);

  const formStudents = useMemo(
    () => (formCourseId ? getStudentsForCourse(data.gradebook, formCourseId) : []),
    [data.gradebook, formCourseId]
  );

  const pendingCount = useMemo(
    () => filteredActions.filter((a) => a.status === "pendiente").length,
    [filteredActions]
  );

  const openCreateModal = (preset?: {
    courseId?: string;
    studentId?: string;
    triggerReason?: SupportTriggerReason;
  }) => {
    const initialCourseId =
      preset?.courseId || availableCourses[0]?.id || "";
    const students = getStudentsForCourse(data.gradebook, initialCourseId);
    setEditingAction(null);
    setFormCourseId(initialCourseId);
    setFormStudentId(preset?.studentId || students[0]?.id || "");
    setFormType("entrevista_apoderado");
    setFormTrigger(preset?.triggerReason || "preventivo");
    setFormDate(effectiveTodayIso);
    setFormStatus("pendiente");
    setFormSummary("");
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (action: IndividualSupportAction) => {
    setEditingAction(action);
    setFormCourseId(action.courseId);
    setFormStudentId(action.studentId);
    setFormType(action.actionType);
    setFormTrigger(action.triggerReason);
    setFormDate(action.scheduledDate);
    setFormStatus(action.status);
    setFormSummary(action.summary);
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canMutateReal) return;
    setSubmitting(true);
    setError(null);
    try {
      if (editingAction) {
        const updated = await updateSupportActionApi(editingAction.id, {
          actionType: formType,
          triggerReason: formTrigger,
          scheduledDate: formDate,
          status: formStatus,
          summary: formSummary,
        });
        onActionsChanged(
          supportActions.map((a) => (a.id === updated.id ? updated : a))
        );
        onNotify("Registro actualizado en el historial.");
      } else {
        const created = await createSupportActionApi({
          courseId: formCourseId,
          studentId: formStudentId,
          actionType: formType,
          triggerReason: formTrigger,
          scheduledDate: formDate,
          status: formStatus,
          summary: formSummary,
        });
        onActionsChanged([created, ...supportActions]);
        onNotify("Acción guardada y agregada como recordatorio en Resumen.");
      }
      setModalOpen(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar el registro."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (action: IndividualSupportAction) => {
    if (!canMutateReal) return;
    const nextStatus: SupportActionStatus =
      action.status === "pendiente" ? "realizada" : "pendiente";
    setError(null);
    try {
      const updated = await updateSupportActionApi(action.id, {
        status: nextStatus,
      });
      onActionsChanged(
        supportActions.map((a) => (a.id === updated.id ? updated : a))
      );
      onNotify(
        nextStatus === "realizada"
          ? "Entrevista marcada como realizada."
          : "Recordatorio reabierto como pendiente."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el estado."
      );
    }
  };

  const handleDelete = async (action: IndividualSupportAction) => {
    if (!canMutateReal) return;
    setError(null);
    try {
      await deleteSupportActionApi(action.id);
      onActionsChanged(supportActions.filter((a) => a.id !== action.id));
      setConfirmDelete(null);
      onNotify("Registro eliminado del historial.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo eliminar el registro."
      );
    }
  };

  if (!canAccess) {
    return (
      <div className="rounded-2xl border border-black/8 bg-white p-8 text-center space-y-2">
        <ShieldCheck className="h-7 w-7 mx-auto text-[#A5000E]" aria-hidden="true" />
        <h2 className="font-display text-base font-bold text-[#111318]">
          Acceso restringido
        </h2>
        <p className="text-xs text-[#6B7280] max-w-md mx-auto">
          El Historial de Trabajo Individualizado está disponible para Coordinación de
          Convivencia Educativa, Profesores Jefes (su curso) y Administración.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Secciones de seguimiento"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "alertas"}
            onClick={() => setTab("alertas")}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === "alertas"
                ? "bg-white text-[#111318] shadow-xs"
                : "text-[#6B7280] hover:text-[#111318]"
            }`}
          >
            Alertas sugeridas ({alerts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "historial"}
            onClick={() => setTab("historial")}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === "historial"
                ? "bg-white text-[#111318] shadow-xs"
                : "text-[#6B7280] hover:text-[#111318]"
            }`}
          >
            Historial ({supportActions.length})
          </button>
        </div>

        <button
          type="button"
          disabled={!canMutateReal || availableCourses.length === 0}
          onClick={() => openCreateModal()}
          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Registrar acción</span>
        </button>
      </div>

      {/* Scope Metadata */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B7280]">
        <span className="font-semibold text-[#111318]">
          {isFullSchoolAccess
            ? "Alcance: Todo el establecimiento"
            : `Alcance: Jefatura ${availableCourses[0]?.name ?? "sin curso asignado"}`}
        </span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{pendingCount} recordatorios pendientes</span>
        <span aria-hidden="true">·</span>
        <span>Criterios: riesgo de repitencia y asistencia bajo 85%</span>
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
            aria-label="Cerrar error"
            className="p-1 rounded-md hover:bg-[#FEE2E2]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Search & Filter Row */}
      <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search
            className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar estudiante, curso o acuerdo..."
            className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 pl-9 pr-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
          />
        </div>

        {isFullSchoolAccess && (
          <select
            aria-label="Filtrar por curso"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="min-h-[40px] rounded-xl bg-white border border-black/10 px-3 text-xs font-medium text-[#111318]"
          >
            <option value="all">Todos los cursos</option>
            {availableCourses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}

        {tab === "alertas" ? (
          <select
            aria-label="Filtrar por motivo"
            value={reasonFilter}
            onChange={(e) =>
              setReasonFilter(e.target.value as typeof reasonFilter)
            }
            className="min-h-[40px] rounded-xl bg-white border border-black/10 px-3 text-xs font-medium text-[#111318]"
          >
            <option value="all">Todas las alertas</option>
            <option value="ambos">Repitencia y bajo 85%</option>
            <option value="riesgo_repitencia">Solo riesgo de repitencia</option>
            <option value="inasistencia_alta">Solo bajo 85%</option>
          </select>
        ) : (
          <select
            aria-label="Filtrar por estado"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as typeof statusFilter)
            }
            className="min-h-[40px] rounded-xl bg-white border border-black/10 px-3 text-xs font-medium text-[#111318]"
          >
            <option value="all">Todos los estados</option>
            <option value="pendiente">Pendientes</option>
            <option value="realizada">Realizadas</option>
          </select>
        )}
      </div>

      {/* TAB 1: SUGGESTED ALERTS */}
      {tab === "alertas" && (
        <section className="rounded-2xl border border-black/8 bg-white overflow-hidden">
          {filteredAlerts.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <CheckCircle2
                className="h-7 w-7 mx-auto text-[#15803D]"
                aria-hidden="true"
              />
              <h3 className="font-display text-sm font-bold text-[#111318]">
                Sin estudiantes en alerta para este filtro
              </h3>
              <p className="text-xs text-[#6B7280] max-w-md mx-auto">
                Cuando un estudiante presente riesgo de repitencia o asistencia inferior
                a 85%, aparecerá automáticamente aquí para registrar entrevistas o acuerdos.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/6">
              {filteredAlerts.map((alert) => {
                const countActions = supportActions.filter(
                  (a) => a.studentId === alert.student.id
                ).length;
                return (
                  <div
                    key={alert.student.id}
                    className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F9FAFB] transition-colors"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-bold text-[#111318]">
                          {formatStudentFullName(alert.student)}
                        </span>
                        <span className="text-xs text-[#6B7280]">·</span>
                        <span className="text-xs font-semibold text-[#4B5563]">
                          {alert.course.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span
                          className={`font-semibold ${
                            alert.triggerReason === "ambos"
                              ? "text-[#A5000E]"
                              : alert.triggerReason === "riesgo_repitencia"
                                ? "text-[#DC2626]"
                                : "text-[#B45309]"
                          }`}
                        >
                          {SUPPORT_TRIGGER_LABELS[alert.triggerReason]}
                        </span>
                        {alert.annualAverage !== null && (
                          <>
                            <span className="text-[#D1D5DB]">·</span>
                            <span className="font-mono tabular-nums text-[#4B5563]">
                              Prom: {formatGrade(alert.annualAverage)} ({alert.redCount}{" "}
                              rojo{alert.redCount === 1 ? "" : "s"})
                            </span>
                          </>
                        )}
                        {alert.totalAttendanceDays > 0 && (
                          <>
                            <span className="text-[#D1D5DB]">·</span>
                            <span className="font-mono tabular-nums text-[#4B5563]">
                              Asist: {formatPercent(alert.attendancePercent)} (
                              {alert.absentDays} aus.)
                            </span>
                          </>
                        )}
                        <span className="text-[#D1D5DB]">·</span>
                        <span className="text-[#6B7280] tabular-nums">
                          {countActions} acción{countActions === 1 ? "" : "es"} reg.
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!canMutateReal}
                      onClick={() =>
                        openCreateModal({
                          courseId: alert.course.id,
                          studentId: alert.student.id,
                          triggerReason: alert.triggerReason,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#111318] hover:bg-[#262932] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                    >
                      <ClipboardPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Registrar acción</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: COMPLETE HISTORY */}
      {tab === "historial" && (
        <section className="rounded-2xl border border-black/8 bg-white overflow-hidden">
          {filteredActions.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <CalendarClock
                className="h-7 w-7 mx-auto text-[#9CA3AF]"
                aria-hidden="true"
              />
              <h3 className="font-display text-sm font-bold text-[#111318]">
                Sin acciones registradas todavía
              </h3>
              <p className="text-xs text-[#6B7280] max-w-md mx-auto">
                Registra entrevistas con estudiantes o apoderados para mantener
                trazabilidad y ver los recordatorios en Resumen.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/6">
              {filteredActions.map((action) => {
                const student = studentMap.get(action.studentId);
                const course = courseMap.get(action.courseId);
                const isOverdue =
                  action.status === "pendiente" &&
                  action.scheduledDate < effectiveTodayIso;
                const isToday =
                  action.status === "pendiente" &&
                  action.scheduledDate === effectiveTodayIso;
                return (
                  <div
                    key={action.id}
                    className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-start justify-between gap-3 hover:bg-[#F9FAFB]"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span
                          className={`font-bold ${
                            action.status === "realizada"
                              ? "text-[#15803D]"
                              : isOverdue
                                ? "text-[#DC2626]"
                                : isToday
                                  ? "text-[#A5000E]"
                                  : "text-[#B45309]"
                          }`}
                        >
                          {action.status === "realizada"
                            ? "Realizada"
                            : isOverdue
                              ? "Vencida"
                              : isToday
                                ? "Hoy"
                                : "Pendiente"}
                        </span>
                        <span className="text-[#D1D5DB]">·</span>
                        <span className="font-mono tabular-nums font-semibold text-[#111318]">
                          {formatShortDateEs(action.scheduledDate)}
                        </span>
                        <span className="text-[#D1D5DB]">·</span>
                        <span className="font-semibold text-[#4B5563]">
                          {SUPPORT_ACTION_TYPE_LABELS[action.actionType]}
                        </span>
                      </div>

                      <p className="text-sm font-bold text-[#111318]">
                        {student
                          ? formatStudentFullName(student)
                          : "Estudiante"}
                        <span className="ml-2 text-xs font-medium text-[#6B7280]">
                          {course?.name ?? action.courseId}
                        </span>
                      </p>

                      <p className="text-xs text-[#374151] leading-relaxed whitespace-pre-wrap">
                        {action.summary}
                      </p>

                      <p className="text-[11px] text-[#6B7280]">
                        {SUPPORT_TRIGGER_LABELS[action.triggerReason]} · Registrado por{" "}
                        {action.authorName} ({SYSTEM_ROLE_LABELS[action.authorRole]})
                      </p>
                    </div>

                    {canMutateReal && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(action)}
                          className="min-h-[34px] px-3 rounded-lg border border-black/10 bg-white hover:bg-[#F3F4F6] text-[11px] font-semibold text-[#111318] whitespace-nowrap"
                        >
                          {action.status === "pendiente"
                            ? "Marcar realizada"
                            : "Reabrir"}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(action)}
                          className="min-h-[34px] px-3 rounded-lg border border-black/10 bg-white hover:bg-[#F3F4F6] text-[11px] font-semibold text-[#4B5563]"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(action)}
                          aria-label="Eliminar registro"
                          className="h-[34px] w-[34px] rounded-lg flex items-center justify-center text-[#9CA3AF] hover:text-[#A5000E] hover:bg-[#FDF2F2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* CREATE / EDIT MODAL */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="support-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="w-full max-w-lg rounded-2xl bg-white border border-black/8 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
              <h3
                id="support-modal-title"
                className="font-display text-base font-bold text-[#111318]"
              >
                {editingAction
                  ? "Editar registro individualizado"
                  : "Registrar acción o entrevista"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Cerrar modal"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="sup-course" className="font-semibold text-[#111318]">
                    Curso
                  </label>
                  <select
                    id="sup-course"
                    required
                    disabled={Boolean(editingAction) || availableCourses.length <= 1}
                    value={formCourseId}
                    onChange={(e) => {
                      const nextCourse = e.target.value;
                      setFormCourseId(nextCourse);
                      const nextStudents = getStudentsForCourse(
                        data.gradebook,
                        nextCourse
                      );
                      setFormStudentId(nextStudents[0]?.id ?? "");
                    }}
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 disabled:opacity-70"
                  >
                    {availableCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sup-student" className="font-semibold text-[#111318]">
                    Estudiante
                  </label>
                  <select
                    id="sup-student"
                    required
                    disabled={Boolean(editingAction)}
                    value={formStudentId}
                    onChange={(e) => setFormStudentId(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 disabled:opacity-70"
                  >
                    {formStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatStudentFullName(s)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="sup-type" className="font-semibold text-[#111318]">
                    Tipo de acción
                  </label>
                  <select
                    id="sup-type"
                    value={formType}
                    onChange={(e) =>
                      setFormType(e.target.value as SupportActionType)
                    }
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3"
                  >
                    {Object.entries(SUPPORT_ACTION_TYPE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sup-reason" className="font-semibold text-[#111318]">
                    Motivo
                  </label>
                  <select
                    id="sup-reason"
                    value={formTrigger}
                    onChange={(e) =>
                      setFormTrigger(e.target.value as SupportTriggerReason)
                    }
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3"
                  >
                    {Object.entries(SUPPORT_TRIGGER_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="sup-date" className="font-semibold text-[#111318]">
                    Fecha programada / realizada
                  </label>
                  <input
                    id="sup-date"
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="sup-status" className="font-semibold text-[#111318]">
                    Estado
                  </label>
                  <select
                    id="sup-status"
                    value={formStatus}
                    onChange={(e) =>
                      setFormStatus(e.target.value as SupportActionStatus)
                    }
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3"
                  >
                    <option value="pendiente">Pendiente (recordatorio en Resumen)</option>
                    <option value="realizada">Realizada</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="sup-summary" className="font-semibold text-[#111318]">
                  Sugerencia, observación o acuerdos
                </label>
                <textarea
                  id="sup-summary"
                  required
                  minLength={3}
                  maxLength={1500}
                  rows={4}
                  value={formSummary}
                  onChange={(e) => setFormSummary(e.target.value)}
                  placeholder="Ej.: Citación a entrevista con apoderado para revisar inasistencias del mes y acordar plan de apoyo."
                  className="w-full rounded-xl bg-[#F6F7F9] border border-black/10 p-3 text-xs focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#F6F7F9] border-t border-black/8 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[38px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] disabled:opacity-60 text-white text-xs font-semibold"
              >
                {submitting
                  ? "Guardando..."
                  : editingAction
                    ? "Guardar cambios"
                    : "Guardar acción"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CONFIRM MODAL */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDelete(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-black/8 shadow-2xl p-5 space-y-4 text-xs">
            <h3 className="font-display text-sm font-bold text-[#111318]">
              Eliminar registro
            </h3>
            <p className="text-[#4B5563] leading-relaxed">
              ¿Eliminar definitivamente esta acción del Historial de Trabajo Individualizado?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="min-h-[36px] px-3.5 rounded-xl border border-black/10 bg-white font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(confirmDelete)}
                className="min-h-[36px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-white font-semibold"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
