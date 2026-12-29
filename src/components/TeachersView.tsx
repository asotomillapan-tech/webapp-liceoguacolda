import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarCheck2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  DAYS_OF_WEEK,
  DayOfWeek,
  SPECIALTY_LABELS,
  SYSTEM_ROLE_LABELS,
  SchoolData,
  SystemRole,
  Teacher,
  TeacherRole,
  getSubjectDivisionLabels,
  getTeacherSubjectDivision,
  isDualDivisionSubject,
  subjectMatchesPlan,
} from "../types/schedule";
import { getEffectiveSystemRole } from "../utils/gradesRules";
import {
  MINEDUC_65_35_MAX_PED_HOURS,
  PEDAGOGICAL_HOUR_MINUTES,
  blockHasCustomDaySchedule,
  formatMinutesAsHoursMinutes,
  getBlockScheduleForDay,
  getClassBlocks,
  getClassBlocksForDay,
  getTeacherMineducHoursBreakdown,
  isAfternoonBlock,
  isBlockEnabledOnDay,
  partitionClassBlocksForDay,
} from "../utils/schedulerRules";
import { exportTeacherSchedulePDF } from "../utils/exporters";
import { TeacherHourlyTimeline } from "./TeacherHourlyTimeline";

interface TeachersViewProps {
  data: SchoolData;
  onSaveTeacher: (teacher: Teacher) => void;
  onDeleteTeacher: (teacherId: string) => void;
}

export function TeachersView({
  data,
  onSaveTeacher,
  onDeleteTeacher,
}: TeachersViewProps) {
  const [roleFilter, setRoleFilter] = useState<"all" | TeacherRole>("all");
  const [search, setSearch] = useState("");
  const [editingTeacher, setEditingTeacher] = useState<Teacher | null>(null);
  const [previewTeacher, setPreviewTeacher] = useState<Teacher | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const classBlocks = useMemo(() => getClassBlocks(data.blocks), [data.blocks]);

  const filteredTeachers = useMemo(() => {
    return data.teachers.filter((t) => {
      if (roleFilter !== "all" && t.role !== roleFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const subjNames = t.subjectIds
          .map((id) => {
            const subj = data.subjects.find((s) => s.id === id);
            if (!subj) return "";
            if (!isDualDivisionSubject(subj)) return subj.name;
            const div = getTeacherSubjectDivision(t, id);
            const [d1, d2] = getSubjectDivisionLabels(subj);
            const suffix =
              div === 0 ? ` ${d1}` : div === 1 ? ` ${d2}` : div === "both" ? ` ${d1} ${d2}` : "";
            return `${subj.name}${suffix}`;
          })
          .join(" ")
          .toLowerCase();
        const courseNames = (t.courseIds ?? [])
          .map((cid) => data.courses.find((c) => c.id === cid)?.name ?? "")
          .join(" ")
          .toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          t.email.toLowerCase().includes(q) ||
          subjNames.includes(q) ||
          courseNames.includes(q)
        );
      }
      return true;
    });
  }, [data.teachers, data.subjects, data.courses, roleFilter, search]);

  const asignaturaCount = data.teachers.filter(
    (t) => t.role === "asignatura"
  ).length;
  const diferencialCount = data.teachers.filter(
    (t) => t.role === "diferencial"
  ).length;

  const openNewTeacher = (role: TeacherRole = "asignatura") => {
    const idsForDay = (day: DayOfWeek) =>
      getClassBlocksForDay(data.blocks, day).map((b) => b.id);
    setIsCreating(true);
    setEditingTeacher({
      id: `t-${Date.now()}`,
      name: "",
      email: "",
      role,
      subjectIds: [],
      courseIds: [],
      homeroomCourseId: null,
      chronologicalHours: 44,
      piePedagogicalHours: 0,
      maxWeeklyBlocks: 19,
      availability: {
        lunes: idsForDay("lunes"),
        martes: idsForDay("martes"),
        miercoles: idsForDay("miercoles"),
        jueves: idsForDay("jueves"),
        viernes: idsForDay("viernes"),
      },
      notes: "",
    });
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label="Filtrar docentes por tipo"
            className="inline-flex items-center p-1 bg-slate-100 rounded-md"
          >
            <button
              type="button"
              role="tab"
              aria-selected={roleFilter === "all"}
              onClick={() => setRoleFilter("all")}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                roleFilter === "all"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Todos ({data.teachers.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleFilter === "asignatura"}
              onClick={() => setRoleFilter("asignatura")}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                roleFilter === "asignatura"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Asignatura ({asignaturaCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleFilter === "diferencial"}
              onClick={() => setRoleFilter("diferencial")}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                roleFilter === "diferencial"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Ed. Diferencial PIE ({diferencialCount})
            </button>
          </div>

          <div className="relative">
            <Search
              className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="search-teachers" className="sr-only">
              Buscar profesor o asignatura
            </label>
            <input
              id="search-teachers"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar docente, curso o asignatura..."
              className="pl-8 pr-3 py-1.5 w-64 max-w-full rounded-md border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0E4D64] focus:outline-none focus:ring-2 focus:ring-[#0E4D64]/20"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            openNewTeacher(roleFilter === "diferencial" ? "diferencial" : "asignatura")
          }
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-[#111318] rounded-xl hover:bg-[#262932] transition-colors whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Nuevo profesor</span>
        </button>
      </div>

      {/* Teachers Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[920px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">Docente</th>
                <th className="px-4 py-3">Tipo y Jefatura</th>
                <th className="px-4 py-3">Cursos asignados</th>
                <th className="px-4 py-3">Asignaturas impartidas / acompañadas</th>
                <th className="px-4 py-3">Disponibilidad semanal</th>
                <th className="px-4 py-3 text-right">Carga actual</th>
                <th className="px-5 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredTeachers.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-10 text-center text-slate-500"
                  >
                    No se encontraron profesores con el filtro aplicado.
                  </td>
                </tr>
              ) : (
                filteredTeachers.map((teacher) => {
                  const hoursBreakdown = getTeacherMineducHoursBreakdown(
                    teacher,
                    data.entries,
                    data.blocks
                  );
                  const maxAvail = DAYS_OF_WEEK.reduce(
                    (sum, d) =>
                      sum + getClassBlocksForDay(data.blocks, d.id).length,
                    0
                  );
                  const availCount = DAYS_OF_WEEK.reduce((sum, d) => {
                    const enabledIds = new Set(
                      getClassBlocksForDay(data.blocks, d.id).map((b) => b.id)
                    );
                    const count = (teacher.availability[d.id] ?? []).filter(
                      (id) => enabledIds.has(id)
                    ).length;
                    return sum + count;
                  }, 0);
                  const activeDays = DAYS_OF_WEEK.filter(
                    (d) => (teacher.availability[d.id]?.length ?? 0) > 0
                  )
                    .map((d) => d.short)
                    .join(" · ");
                  const homeroomCourse = teacher.homeroomCourseId
                    ? data.courses.find(
                        (c) => c.id === teacher.homeroomCourseId
                      )
                    : undefined;
                  const subjectNames = teacher.subjectIds
                    .map((sid) => {
                      const subj = data.subjects.find((s) => s.id === sid);
                      if (!subj) return sid;
                      if (!isDualDivisionSubject(subj)) return subj.name;
                      const div = getTeacherSubjectDivision(teacher, sid);
                      const [d1, d2] = getSubjectDivisionLabels(subj);
                      if (div === 0) return `${subj.name} (${d1})`;
                      if (div === 1) return `${subj.name} (${d2})`;
                      if (div === "both") return `${subj.name} (${d1} y ${d2})`;
                      return subj.name;
                    })
                    .join(", ");
                  const rawCourseIds = teacher.courseIds ?? [];
                  const assignedCourseNames = rawCourseIds
                    .map((cid) => data.courses.find((c) => c.id === cid)?.name)
                    .filter((name): name is string => Boolean(name))
                    .join(" · ");
                  const courseDisplayLabel =
                    assignedCourseNames ||
                    (rawCourseIds.length === 0
                      ? "Todos los cursos"
                      : "Sin cursos vigentes");

                  return (
                    <tr key={teacher.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 align-top">
                        <p className="font-semibold text-slate-900">
                          {teacher.name}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {teacher.email}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p
                          className={`font-medium ${
                            teacher.role === "diferencial"
                              ? "text-amber-800"
                              : "text-slate-800"
                          }`}
                        >
                          {teacher.role === "diferencial"
                            ? "Educación Diferencial (PIE)"
                            : "Profesor de Asignatura"}
                        </p>
                        {homeroomCourse && (
                          <p className="text-[11px] text-[#0E4D64] font-medium mt-0.5">
                            Profesor Jefe · {homeroomCourse.name}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Rol: {SYSTEM_ROLE_LABELS[getEffectiveSystemRole(teacher)]}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top max-w-[200px]">
                        <p className="text-slate-700 leading-relaxed">
                          {courseDisplayLabel}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top max-w-[240px]">
                        <p className="text-slate-700 leading-relaxed">
                          {subjectNames || "Sin asignaturas vinculadas"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-mono tabular-nums text-slate-800">
                          {availCount} / {maxAvail} bloques
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {activeDays || "Sin asistencia registrada"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={
                            hoursBreakdown.hasNegativeNonTeaching
                              ? "text-red-700 font-bold"
                              : hoursBreakdown.exceedsMineducMax
                                ? "text-amber-700 font-bold"
                                : "text-slate-800"
                          }
                        >
                          {hoursBreakdown.totalLectivasHours} /{" "}
                          {hoursBreakdown.mineducMaxPedagogicalHours} hrs ped.
                        </span>
                        <p className="text-[11px] text-slate-500 font-sans mt-0.5">
                          {hoursBreakdown.chronologicalHours}h cron. · Rec.{" "}
                          {formatMinutesAsHoursMinutes(
                            hoursBreakdown.breakMinutes
                          )}
                        </p>
                        <p
                          className={`text-[11px] font-sans mt-0.5 ${
                            hoursBreakdown.hasNegativeNonTeaching
                              ? "text-red-700 font-semibold"
                              : hoursBreakdown.exceedsMineducMax
                                ? "text-amber-700 font-semibold"
                                : "text-slate-400"
                          }`}
                        >
                          {hoursBreakdown.pieHours > 0
                            ? `${hoursBreakdown.lectivasHours} aula + ${hoursBreakdown.pieHours} PIE · `
                            : ""}
                          No lect.{" "}
                          {formatMinutesAsHoursMinutes(
                            hoursBreakdown.nonTeachingMinutes
                          )}
                        </p>
                        {hoursBreakdown.exceedsMineducMax && (
                          <p className="text-[10px] font-sans font-semibold text-amber-700 mt-0.5">
                            Sobre tope MINEDUC
                          </p>
                        )}
                        {!hoursBreakdown.exceedsMineducMax &&
                          hoursBreakdown.hasNegativeNonTeaching && (
                            <p className="text-[10px] font-sans font-semibold text-red-700 mt-0.5">
                              Déficit no lectivo
                            </p>
                          )}
                      </td>
                      <td className="px-5 py-3.5 align-top text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewTeacher(teacher)}
                            aria-label={`Ver horario por hora de ${teacher.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0E4D64] hover:bg-[#EDF5F7] rounded-md transition-colors whitespace-nowrap"
                          >
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Horario</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              exportTeacherSchedulePDF(data, teacher.id)
                            }
                            aria-label={`Descargar horario de ${teacher.name} en PDF`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const currentBreakdown =
                                getTeacherMineducHoursBreakdown(
                                  teacher,
                                  data.entries,
                                  data.blocks
                                );
                              setIsCreating(false);
                              setEditingTeacher({
                                ...teacher,
                                chronologicalHours:
                                  currentBreakdown.chronologicalHours,
                                piePedagogicalHours: currentBreakdown.pieHours,
                                subjectIds: [...teacher.subjectIds],
                                ...(teacher.subjectDivisions
                                  ? { subjectDivisions: { ...teacher.subjectDivisions } }
                                  : {}),
                                courseIds: [...(teacher.courseIds ?? [])],
                                availability: {
                                  lunes: [...(teacher.availability.lunes ?? [])],
                                  martes: [...(teacher.availability.martes ?? [])],
                                  miercoles: [
                                    ...(teacher.availability.miercoles ?? []),
                                  ],
                                  jueves: [...(teacher.availability.jueves ?? [])],
                                  viernes: [
                                    ...(teacher.availability.viernes ?? []),
                                  ],
                                },
                              });
                            }}
                            aria-label={`Editar perfil, cursos y disponibilidad de ${teacher.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Editar</span>
                          </button>
                          {confirmDeleteId === teacher.id ? (
                            <span className="inline-flex items-center gap-1.5 pl-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteTeacher(teacher.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2 py-1 rounded bg-[#B91C1C] text-white text-[11px] font-semibold hover:bg-[#991B1B]"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[11px] text-slate-500 hover:text-slate-900"
                              >
                                Cancelar
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(teacher.id)}
                              aria-label={`Eliminar a ${teacher.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Teacher Editor & Availability Modal */}
      {editingTeacher && (
        <TeacherEditorModal
          data={data}
          teacher={editingTeacher}
          isCreating={isCreating}
          onSave={(saved) => {
            onSaveTeacher(saved);
            setEditingTeacher(null);
            setIsCreating(false);
          }}
          onClose={() => {
            setEditingTeacher(null);
            setIsCreating(false);
          }}
        />
      )}

      {/* Teacher Hourly Schedule Preview Modal */}
      {previewTeacher && (
        <TeacherSchedulePreviewModal
          data={data}
          teacher={previewTeacher}
          onClose={() => setPreviewTeacher(null)}
        />
      )}
    </div>
  );
}

function TeacherSchedulePreviewModal({
  data,
  teacher,
  onClose,
}: {
  data: SchoolData;
  teacher: Teacher;
  onClose: () => void;
}) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const entryMap = useMemo(() => {
    const map = new Map<string, (typeof data.entries)[number]>();
    for (const entry of data.entries) {
      if (
        entry.teacherId === teacher.id ||
        entry.supportTeacherId === teacher.id ||
        entry.secondaryTeacherId === teacher.id
      ) {
        map.set(`${entry.day}|${entry.blockId}`, entry);
      }
    }
    return map;
  }, [data.entries, teacher.id]);

  const courseMap = useMemo(
    () => new Map(data.courses.map((c) => [c.id, c])),
    [data.courses]
  );
  const subjectMap = useMemo(
    () => new Map(data.subjects.map((s) => [s.id, s])),
    [data.subjects]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Horario por hora de ${teacher.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">
              Horario semanal por hora — {teacher.name}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Bloques distribuidos según el horario real guardado para cada día (Lunes a Viernes).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => exportTeacherSchedulePDF(data, teacher.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Descargar PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar horario"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 bg-[#FAFAFB]">
          <TeacherHourlyTimeline
            mode="schedule"
            data={data}
            teacher={teacher}
            entryMap={entryMap}
            courseMap={courseMap}
            subjectMap={subjectMap}
          />
        </div>
      </div>
    </div>
  );
}

interface TeacherEditorModalProps {
  data: SchoolData;
  teacher: Teacher;
  isCreating: boolean;
  onSave: (teacher: Teacher) => void;
  onClose: () => void;
}

function TeacherEditorModal({
  data,
  teacher,
  isCreating,
  onSave,
  onClose,
}: TeacherEditorModalProps) {
  const [form, setForm] = useState<Teacher>(teacher);
  const [error, setError] = useState<string>("");
  const [showMineducTable, setShowMineducTable] = useState(false);
  const [availabilityView, setAvailabilityView] = useState<"hourly" | "blocks">(
    "hourly"
  );
  const tableScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const classBlocks = useMemo(() => getClassBlocks(data.blocks), [data.blocks]);
  const firstAfternoonBlockId = useMemo(() => {
    const lunch = [...data.blocks]
      .sort((a, b) => a.order - b.order)
      .find((b) => b.kind === "lunch");
    if (lunch) {
      return classBlocks.find((b) => b.order > lunch.order)?.id ?? null;
    }
    return (
      classBlocks.find((b) =>
        DAYS_OF_WEEK.some(
          (d) =>
            isBlockEnabledOnDay(b, d.id) &&
            isAfternoonBlock(data.blocks, b.id, d.id)
        )
      )?.id ?? null
    );
  }, [classBlocks, data.blocks]);

  const toggleSubject = (subjectId: string) => {
    setForm((prev) => {
      const removing = prev.subjectIds.includes(subjectId);
      const nextSubjectIds = removing
        ? prev.subjectIds.filter((id) => id !== subjectId)
        : [...prev.subjectIds, subjectId];
      let nextDivs = prev.subjectDivisions ? { ...prev.subjectDivisions } : undefined;
      if (removing && nextDivs && subjectId in nextDivs) {
        delete nextDivs[subjectId];
        if (Object.keys(nextDivs).length === 0) nextDivs = undefined;
      }
      return {
        ...prev,
        subjectIds: nextSubjectIds,
        subjectDivisions: nextDivs,
      };
    });
  };

  const setSubjectDivision = (subjectId: string, value: 0 | 1 | "both") => {
    setForm((prev) => ({
      ...prev,
      subjectDivisions: {
        ...(prev.subjectDivisions ?? {}),
        [subjectId]: value,
      },
    }));
  };

  const toggleCourse = (courseId: string) => {
    setForm((prev) => ({
      ...prev,
      courseIds: prev.courseIds.includes(courseId)
        ? prev.courseIds.filter((id) => id !== courseId)
        : [...prev.courseIds, courseId],
    }));
  };

  const setCoursePreset = (mode: "all" | "general" | "tp" | "none") => {
    if (mode === "all") {
      setForm((prev) => ({ ...prev, courseIds: data.courses.map((c) => c.id) }));
    } else if (mode === "general") {
      setForm((prev) => ({
        ...prev,
        courseIds: data.courses.filter((c) => c.grade <= 2).map((c) => c.id),
      }));
    } else if (mode === "tp") {
      setForm((prev) => ({
        ...prev,
        courseIds: data.courses.filter((c) => c.grade >= 3).map((c) => c.id),
      }));
    } else {
      setForm((prev) => ({ ...prev, courseIds: [] }));
    }
  };

  const toggleBlock = (day: DayOfWeek, blockId: string) => {
    setForm((prev) => {
      const current = prev.availability[day] ?? [];
      const next = current.includes(blockId)
        ? current.filter((id) => id !== blockId)
        : Array.from(new Set([...current, blockId]));
      return {
        ...prev,
        availability: {
          ...prev.availability,
          [day]: next,
        },
      };
    });
  };

  const setDayAvailability = (
    day: DayOfWeek,
    mode: "all" | "morning" | "afternoon" | "none"
  ) => {
    const partition = partitionClassBlocksForDay(data.blocks, day);
    const next =
      mode === "all"
        ? partition.all.map((b) => b.id)
        : mode === "morning"
          ? partition.morning.map((b) => b.id)
          : mode === "afternoon"
            ? partition.afternoon.map((b) => b.id)
            : [];
    setForm((prev) => ({
      ...prev,
      availability: {
        ...prev.availability,
        [day]: next,
      },
    }));
  };

  const scrollMatrixBy = (delta: number) => {
    tableScrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  const hoursBreakdown = useMemo(
    () => getTeacherMineducHoursBreakdown(form, data.entries, data.blocks),
    [form, data.entries, data.blocks]
  );

  const breakDaysSummary = useMemo(
    () =>
      DAYS_OF_WEEK.filter((d) => hoursBreakdown.breakMinutesByDay[d.id] > 0)
        .map((d) => `${d.short} ${hoursBreakdown.breakMinutesByDay[d.id]}m`)
        .join(" · "),
    [hoursBreakdown.breakMinutesByDay]
  );

  const updateContractHours = (rawValue: string) => {
    const parsed = parseInt(rawValue, 10);
    const safeHours = Number.isFinite(parsed)
      ? Math.max(1, Math.min(60, parsed))
      : 1;
    setForm((prev) => ({
      ...prev,
      chronologicalHours: safeHours,
    }));
  };

  const updateLectivasHours = (rawValue: string) => {
    if (rawValue.trim() === "") {
      setForm((prev) => ({ ...prev, lectivasHours: undefined }));
      return;
    }
    const parsed = parseInt(rawValue, 10);
    const safeLectivas = Number.isFinite(parsed)
      ? Math.max(0, Math.min(80, parsed))
      : 0;
    setForm((prev) => ({
      ...prev,
      lectivasHours: safeLectivas,
    }));
  };

  const updatePieHours = (rawValue: string) => {
    const parsed = parseInt(rawValue, 10);
    const safePie = Number.isFinite(parsed)
      ? Math.max(0, Math.min(60, parsed))
      : 0;
    setForm((prev) => ({
      ...prev,
      piePedagogicalHours: safePie,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError("Debe ingresar el nombre del profesor.");
      return;
    }
    setError("");
    const { lectivasHours, subjectDivisions, ...rest } = form;
    const cleanedDivisions: Record<string, 0 | 1 | "both"> = {};
    if (form.role === "asignatura" && subjectDivisions) {
      for (const sid of form.subjectIds) {
        const val = subjectDivisions[sid];
        if (val === 0 || val === 1 || val === "both") {
          cleanedDivisions[sid] = val;
        }
      }
    }
    onSave({
      ...rest,
      name: form.name.trim(),
      email: form.email.trim() || "docente@liceoguacolda.cl",
      chronologicalHours: hoursBreakdown.chronologicalHours,
      ...(lectivasHours !== undefined ? { lectivasHours } : {}),
      ...(Object.keys(cleanedDivisions).length > 0
        ? { subjectDivisions: cleanedDivisions }
        : {}),
      piePedagogicalHours: hoursBreakdown.pieHours,
      maxWeeklyBlocks: Math.max(
        1,
        Math.ceil(hoursBreakdown.mineducMaxPedagogicalHours / 2)
      ),
      homeroomCourseId:
        form.role === "diferencial" ? null : form.homeroomCourseId,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="teacher-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2
              id="teacher-modal-title"
              className="text-base font-bold text-slate-900"
            >
              {isCreating ? "Registrar nuevo profesor" : `Editar docente — ${teacher.name}`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Defina rol docente, asignaturas vinculadas, jefatura y bloques de asistencia semanal
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar editor de profesor"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <p
              role="alert"
              className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2"
            >
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="teacher-name"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Nombre completo
              </label>
              <input
                id="teacher-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej. Prof. Carla Melinao"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E4D64] focus:outline-none focus:ring-2 focus:ring-[#0E4D64]/20"
              />
            </div>

            <div>
              <label
                htmlFor="teacher-email"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Correo institucional
              </label>
              <input
                id="teacher-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="nombre@liceoguacolda.cl"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E4D64] focus:outline-none focus:ring-2 focus:ring-[#0E4D64]/20"
              />
            </div>

            <div>
              <label
                htmlFor="teacher-role"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Tipo de profesor
              </label>
              <select
                id="teacher-role"
                value={form.role}
                onChange={(e) => {
                  const nextRole = e.target.value as TeacherRole;
                  setForm({
                    ...form,
                    role: nextRole,
                    homeroomCourseId:
                      nextRole === "diferencial" ? null : form.homeroomCourseId,
                  });
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E4D64] focus:outline-none focus:ring-2 focus:ring-[#0E4D64]/20"
              >
                <option value="asignatura">
                  Profesor de Asignatura (horario tradicional)
                </option>
                <option value="diferencial">
                  Profesor de Educación Diferencial (acompañamiento PIE)
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="teacher-homeroom"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Profesor Jefe de
              </label>
              <select
                id="teacher-homeroom"
                disabled={form.role === "diferencial"}
                value={form.homeroomCourseId ?? ""}
                onChange={(e) => {
                  const nextHr = e.target.value || null;
                  setForm((prev) => ({
                    ...prev,
                    homeroomCourseId: nextHr,
                    systemRole:
                      prev.systemRole === "administrador"
                        ? "administrador"
                        : nextHr
                          ? "profesor_jefe"
                          : "docente",
                    courseIds:
                      nextHr &&
                      prev.courseIds.length > 0 &&
                      !prev.courseIds.includes(nextHr)
                        ? [...prev.courseIds, nextHr]
                        : prev.courseIds,
                  }));
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#0E4D64] focus:outline-none"
              >
                <option value="">Sin jefatura</option>
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="teacher-system-role"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Rol de acceso (sistema de notas)
              </label>
              <select
                id="teacher-system-role"
                value={form.systemRole ?? getEffectiveSystemRole(form)}
                onChange={(e) => {
                  const nextSys = e.target.value as SystemRole;
                  setForm((prev) => ({
                    ...prev,
                    systemRole: nextSys,
                  }));
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E4D64] focus:outline-none focus:ring-2 focus:ring-[#0E4D64]/20"
              >
                <option value="docente">
                  Docente (Docente de aula sin jefatura)
                </option>
                <option value="profesor_jefe">
                  Profesor Jefe (Docente de aula con jefatura)
                </option>
                <option value="administrador">
                  Administrador (UTP / Dirección / Gestión total)
                </option>
              </select>
            </div>
          </div>

          {/* Official MINEDUC Contract Hours (40 min blocks + PIE + inter-class breaks) */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-800">
                  Carga horaria contractual (tabla oficial MINEDUC · bloques de 40 min)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  No lectivas = contrato − (horas lectivas × 40m + recreos entre clases asignadas). Almuerzo excluido.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMineducTable((prev) => !prev)}
                aria-expanded={showMineducTable}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E4D64] hover:underline whitespace-nowrap shrink-0"
              >
                <span>
                  {showMineducTable
                    ? "Ocultar tabla MINEDUC"
                    : "Ver tabla oficial MINEDUC"}
                </span>
                {showMineducTable ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="teacher-chrono-hours"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Horas por contrato (cron.)
                </label>
                <input
                  id="teacher-chrono-hours"
                  type="number"
                  min={1}
                  max={60}
                  value={hoursBreakdown.chronologicalHours}
                  onChange={(e) => updateContractHours(e.target.value)}
                  className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#0E4D64] focus:outline-none focus:ring-2 focus:ring-[#0E4D64]/20"
                />
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <label
                    htmlFor="teacher-lectivas-hours"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Lectivas aula (40 min)
                  </label>
                  {form.lectivasHours !== undefined && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          lectivasHours: undefined,
                        }))
                      }
                      className="text-[10px] font-semibold text-[#0E4D64] hover:underline whitespace-nowrap"
                    >
                      Usar horario ({hoursBreakdown.scheduledClassHours})
                    </button>
                  )}
                </div>
                <input
                  id="teacher-lectivas-hours"
                  type="number"
                  min={0}
                  max={80}
                  value={hoursBreakdown.lectivasHours}
                  onChange={(e) => updateLectivasHours(e.target.value)}
                  className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#0E4D64] focus:outline-none focus:ring-2 focus:ring-[#0E4D64]/20"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  {form.lectivasHours === undefined
                    ? `Desde horario actual (${hoursBreakdown.scheduledClassHours} hrs ped.)`
                    : `En horario actual: ${hoursBreakdown.scheduledClassHours} hrs ped.`}
                </p>
              </div>

              <div>
                <label
                  htmlFor="teacher-pie-hours"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Horas PIE (40 min)
                </label>
                <input
                  id="teacher-pie-hours"
                  type="number"
                  min={0}
                  max={60}
                  value={hoursBreakdown.pieHours}
                  onChange={(e) => updatePieHours(e.target.value)}
                  className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#0E4D64] focus:outline-none focus:ring-2 focus:ring-[#0E4D64]/20"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  {form.role === "diferencial"
                    ? "Horas PIE adicionales (si corresponde)"
                    : "Se suman a las horas lectivas"}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="rounded-md bg-white border border-slate-200 px-3 py-2.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Lectivas totales
                </span>
                <span
                  data-testid="mineduc-lectivas-total"
                  className={`block text-sm font-bold font-mono tabular-nums mt-0.5 ${
                    hoursBreakdown.exceedsMineducMax
                      ? "text-amber-700"
                      : "text-[#0E4D64]"
                  }`}
                >
                  {formatMinutesAsHoursMinutes(hoursBreakdown.lectivasMinutes)}
                </span>
                <span className="block text-[10px] text-slate-500 font-mono tabular-nums mt-0.5">
                  {hoursBreakdown.totalLectivasHours} hrs ped.
                  {hoursBreakdown.pieHours > 0
                    ? ` (${hoursBreakdown.lectivasHours}+${hoursBreakdown.pieHours} PIE)`
                    : ""}
                </span>
              </div>

              <div className="rounded-md bg-white border border-slate-200 px-3 py-2.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Recreos (horario)
                </span>
                <span
                  data-testid="mineduc-breaks-total"
                  className="block text-sm font-bold font-mono tabular-nums text-slate-800 mt-0.5"
                >
                  {formatMinutesAsHoursMinutes(hoursBreakdown.breakMinutes)}
                </span>
                <span className="block text-[10px] text-slate-500 mt-0.5">
                  {breakDaysSummary || "Sin recreos intermedios"}
                </span>
              </div>

              <div className="rounded-md bg-white border border-slate-200 px-3 py-2.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Horas no lectivas
                </span>
                <span
                  data-testid="mineduc-nonteaching-total"
                  className={`block text-sm font-bold font-mono tabular-nums mt-0.5 ${
                    hoursBreakdown.hasNegativeNonTeaching
                      ? "text-red-700"
                      : "text-slate-900"
                  }`}
                >
                  {formatMinutesAsHoursMinutes(
                    hoursBreakdown.nonTeachingMinutes
                  )}
                </span>
                <span className="block text-[10px] text-slate-500 mt-0.5">
                  {hoursBreakdown.hasNegativeNonTeaching
                    ? "Excede horas de contrato"
                    : "Diferencia disponible"}
                </span>
              </div>

              <div className="rounded-md bg-white border border-slate-200 px-3 py-2.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Máx. oficial MINEDUC
                </span>
                <span
                  data-testid="mineduc-max-cap"
                  className="block text-sm font-bold font-mono tabular-nums text-slate-800 mt-0.5"
                >
                  {hoursBreakdown.mineducMaxPedagogicalHours} hrs ped.
                </span>
                <span className="block text-[10px] text-slate-500 font-mono tabular-nums mt-0.5">
                  {formatMinutesAsHoursMinutes(
                    hoursBreakdown.mineducMaxPedagogicalHours *
                      PEDAGOGICAL_HOUR_MINUTES
                  )}{" "}
                  en {hoursBreakdown.chronologicalHours}h
                </span>
              </div>
            </div>

            {hoursBreakdown.exceedsMineducMax && (
              <div
                role="status"
                data-testid="mineduc-warning-max"
                className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
              >
                <AlertTriangle
                  className="h-4 w-4 shrink-0 mt-0.5 text-amber-700"
                  aria-hidden="true"
                />
                <p>
                  <strong className="font-semibold">
                    Advertencia MINEDUC:
                  </strong>{" "}
                  las {hoursBreakdown.totalLectivasHours} hrs pedagógicas lectivas
                  {hoursBreakdown.pieHours > 0
                    ? ` (${hoursBreakdown.lectivasHours} aula + ${hoursBreakdown.pieHours} PIE)`
                    : ""}{" "}
                  superan el máximo oficial de{" "}
                  {hoursBreakdown.mineducMaxPedagogicalHours} hrs para un
                  contrato de {hoursBreakdown.chronologicalHours} hrs. Puedes
                  guardar igualmente.
                </p>
              </div>
            )}

            {hoursBreakdown.hasNegativeNonTeaching && (
              <div
                role="status"
                data-testid="mineduc-warning-negative"
                className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900"
              >
                <AlertTriangle
                  className="h-4 w-4 shrink-0 mt-0.5 text-red-700"
                  aria-hidden="true"
                />
                <p>
                  <strong className="font-semibold">
                    Déficit de horas no lectivas:
                  </strong>{" "}
                  la suma de clases (
                  {formatMinutesAsHoursMinutes(hoursBreakdown.lectivasMinutes)})
                  y recreos (
                  {formatMinutesAsHoursMinutes(hoursBreakdown.breakMinutes)})
                  supera el contrato de {hoursBreakdown.chronologicalHours}h en{" "}
                  {formatMinutesAsHoursMinutes(
                    Math.abs(hoursBreakdown.nonTeachingMinutes)
                  )}
                  .
                </p>
              </div>
            )}

            {showMineducTable && (
              <div className="border border-slate-200 rounded-md bg-white overflow-hidden">
                <div className="max-h-52 overflow-y-auto">
                  <table className="w-full text-[11px] border-collapse">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-1.5 text-left font-semibold">
                          Contrato (cron.)
                        </th>
                        <th className="px-3 py-1.5 text-right font-semibold">
                          Máx. lectivas (40 min)
                        </th>
                        <th className="px-3 py-1.5 text-right font-semibold">
                          Tiempo aula (cron.)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {Array.from({ length: 44 }, (_, i) => 44 - i).map(
                        (contractH) => {
                          const maxPed = MINEDUC_65_35_MAX_PED_HOURS[contractH];
                          const isCurrent =
                            contractH === hoursBreakdown.chronologicalHours;
                          return (
                            <tr
                              key={contractH}
                              className={
                                isCurrent
                                  ? "bg-[#EDF5F7] text-[#0E4D64] font-semibold"
                                  : "text-slate-700"
                              }
                            >
                              <td className="px-3 py-1 text-left">
                                {contractH} h
                                {isCurrent ? " (actual)" : ""}
                              </td>
                              <td className="px-3 py-1 text-right">
                                {maxPed} hrs ped.
                              </td>
                              <td className="px-3 py-1 text-right">
                                {formatMinutesAsHoursMinutes(
                                  maxPed * PEDAGOGICAL_HOUR_MINUTES
                                )}
                              </td>
                            </tr>
                          );
                        }
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Assigned Courses */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <p className="text-xs font-semibold text-slate-700">
                {form.role === "diferencial"
                  ? "Cursos donde realiza acompañamiento (PIE)"
                  : "Cursos a los que imparte clases"}
              </p>
              <div className="inline-flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCoursePreset("all")}
                  className="text-[#0E4D64] hover:underline"
                >
                  Todos
                </button>
                <span className="text-slate-300">/</span>
                <button
                  type="button"
                  onClick={() => setCoursePreset("general")}
                  className="text-slate-600 hover:underline"
                >
                  1º y 2º
                </button>
                <span className="text-slate-300">/</span>
                <button
                  type="button"
                  onClick={() => setCoursePreset("tp")}
                  className="text-slate-600 hover:underline"
                >
                  3º y 4º TP
                </button>
                <span className="text-slate-300">/</span>
                <button
                  type="button"
                  onClick={() => setCoursePreset("none")}
                  className="text-slate-500 hover:text-red-700 hover:underline"
                >
                  Limpiar
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border border-slate-200 rounded-md p-3 bg-slate-50/50">
              {data.courses.map((course) => {
                const checked = form.courseIds.includes(course.id);
                const isHomeroom = form.homeroomCourseId === course.id;
                return (
                  <label
                    key={course.id}
                    className="flex items-center gap-2 text-xs text-slate-700 py-1 px-1.5 rounded hover:bg-white cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCourse(course.id)}
                      className="rounded border-slate-300 text-[#0E4D64] focus:ring-[#0E4D64]"
                    />
                    <span className="font-semibold text-slate-900 whitespace-nowrap">
                      {course.name}
                    </span>
                    <span className="text-[11px] text-slate-500 truncate">
                      {SPECIALTY_LABELS[course.specialty]}
                    </span>
                    {isHomeroom && (
                      <span className="text-[10px] font-semibold text-[#0E4D64] ml-auto shrink-0">
                        Jefatura
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {form.courseIds.length > 0
                ? `${form.courseIds.length} curso${form.courseIds.length === 1 ? "" : "s"} asignado${form.courseIds.length === 1 ? "" : "s"} — el horario validará que no se asigne a otros cursos.`
                : "Sin selección específica: el docente queda habilitado para cualquier curso."}
            </p>
          </div>

          {/* Assigned Subjects */}
          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">
              {form.role === "diferencial"
                ? "Asignaturas en las que realiza acompañamiento (co-docencia PIE)"
                : "Asignaturas o módulos TP que imparte"}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border border-slate-200 rounded-md p-3 bg-slate-50/50 max-h-56 overflow-y-auto">
              {data.subjects
                .filter((s) =>
                  form.role === "diferencial"
                    ? !subjectMatchesPlan(s, "jefatura")
                    : true
                )
                .map((subj) => {
                  const checked = form.subjectIds.includes(subj.id);
                  const isDual =
                    form.role === "asignatura" && isDualDivisionSubject(subj);
                  const [div1Label, div2Label] = getSubjectDivisionLabels(subj);
                  const selectedDiv = getTeacherSubjectDivision(form, subj.id);
                  return (
                    <div
                      key={subj.id}
                      className={`rounded px-1.5 py-1 transition-colors ${
                        checked && isDual ? "bg-white border border-slate-200 sm:col-span-2" : "hover:bg-white"
                      }`}
                    >
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSubject(subj.id)}
                          className="rounded border-slate-300 text-[#0E4D64] focus:ring-[#0E4D64]"
                        />
                        <span className="font-mono text-[10px] text-slate-500">
                          {subj.code}
                        </span>
                        <span className="truncate font-medium text-slate-800">
                          {subj.name}
                        </span>
                      </label>
                      {checked && isDual && (
                        <div className="mt-2 ml-6 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 mr-1">
                            División que imparte:
                          </span>
                          {(
                            [
                              { value: 0 as const, label: div1Label },
                              { value: 1 as const, label: div2Label },
                              { value: "both" as const, label: "Ambas" },
                            ]
                          ).map((opt) => (
                            <button
                              key={String(opt.value)}
                              type="button"
                              aria-pressed={selectedDiv === opt.value}
                              onClick={() => setSubjectDivision(subj.id, opt.value)}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                                selectedDiv === opt.value
                                  ? "bg-[#111318] border-[#111318] text-white"
                                  : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Interactive Availability Matrix */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarCheck2
                  className="h-4 w-4 text-[#0E4D64] shrink-0"
                  aria-hidden="true"
                />
                <p className="text-xs font-semibold text-slate-800">
                  Disponibilidad horaria semanal (cuándo asiste al establecimiento)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <div
                  role="tablist"
                  aria-label="Modo de visualización de disponibilidad"
                  className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={availabilityView === "hourly"}
                    onClick={() => setAvailabilityView("hourly")}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      availabilityView === "hourly"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Por hora
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={availabilityView === "blocks"}
                    onClick={() => setAvailabilityView("blocks")}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      availabilityView === "blocks"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Por bloque
                  </button>
                </div>
                <span className="font-mono tabular-nums">
                  {classBlocks.length} bloque{classBlocks.length === 1 ? "" : "s"} lectivo{classBlocks.length === 1 ? "" : "s"}
                </span>
                {availabilityView === "blocks" && (
                  <div className="hidden md:inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => scrollMatrixBy(-240)}
                      aria-label="Desplazar bloques hacia la izquierda"
                      className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollMatrixBy(240)}
                      aria-label="Desplazar bloques hacia la derecha"
                      className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    >
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {availabilityView === "hourly" ? (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-500">
                  Haz clic en cada bloque para alternar asistencia (<strong className="text-[#0E4D64]">Asiste</strong> / <strong>No</strong>). Los bloques aparecen ubicados según su hora real de cada día.
                </p>
                <TeacherHourlyTimeline
                  mode="availability"
                  data={data}
                  teacher={form}
                  onToggleBlock={toggleBlock}
                  onSetDayAvailability={setDayAvailability}
                />
              </div>
            ) : (
            <>
            {/* Mobile (< md): Day cards with full wrapping block grid (zero horizontal clipping) */}
            <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
              {DAYS_OF_WEEK.map((day) => {
                const dayList = form.availability[day.id] ?? [];
                const partition = partitionClassBlocksForDay(data.blocks, day.id);
                const enabledSet = new Set(partition.all.map((b) => b.id));
                const activeCount = dayList.filter((id) => enabledSet.has(id)).length;
                const disabledOnDay = classBlocks.filter(
                  (b) => !enabledSet.has(b.id)
                );

                return (
                  <div key={day.id} className="p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {day.label}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500">
                          {activeCount} / {partition.all.length} bloques
                        </span>
                      </div>
                      <div className="inline-flex flex-wrap items-center gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setDayAvailability(day.id, "all")}
                          className="px-1.5 py-1 rounded text-[#0E4D64] font-semibold hover:bg-[#EDF5F7]"
                        >
                          Todo
                        </button>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setDayAvailability(day.id, "morning")}
                          className="px-1.5 py-1 rounded text-slate-700 font-medium hover:bg-slate-100"
                        >
                          Mañana
                        </button>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setDayAvailability(day.id, "afternoon")}
                          className="px-1.5 py-1 rounded text-slate-700 font-medium hover:bg-slate-100"
                        >
                          Tarde
                        </button>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setDayAvailability(day.id, "none")}
                          className="px-1.5 py-1 rounded text-slate-500 font-medium hover:text-red-700 hover:bg-red-50"
                        >
                          Ninguno
                        </button>
                      </div>
                    </div>

                    {partition.all.length === 0 ? (
                      <p className="text-[11px] text-slate-400 py-1">
                        Sin jornada lectiva configurada para este día.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {partition.morning.length > 0 && (
                          <div className="space-y-1.5">
                            {partition.afternoon.length > 0 && (
                              <span className="block text-[10px] font-semibold text-slate-500">
                                Jornada mañana
                              </span>
                            )}
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {partition.morning.map((block) => {
                                const sched = getBlockScheduleForDay(block, day.id);
                                const active = dayList.includes(block.id);
                                return (
                                  <button
                                    key={block.id}
                                    type="button"
                                    onClick={() => toggleBlock(day.id, block.id)}
                                    aria-pressed={active}
                                    aria-label={`${day.label} ${block.label}: ${
                                      active ? "disponible" : "no disponible"
                                    }`}
                                    className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-1.5 ${
                                      active
                                        ? "bg-[#EDF5F7] border-[#0E4D64]/45 text-[#0E4D64]"
                                        : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100"
                                    }`}
                                  >
                                    <span className="min-w-0">
                                      <span className="block text-xs font-semibold truncate">
                                        {block.label}
                                      </span>
                                      <span className="block font-mono tabular-nums text-[10px] opacity-75">
                                        {sched.startTime}
                                      </span>
                                    </span>
                                    <span className="text-[11px] font-bold shrink-0">
                                      {active ? "Asiste" : "No"}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {partition.afternoon.length > 0 && (
                          <div className="space-y-1.5 pt-2 border-t border-dashed border-slate-200">
                            {partition.morning.length > 0 && (
                              <span className="block text-[10px] font-semibold text-slate-500">
                                Jornada tarde (post-almuerzo)
                              </span>
                            )}
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {partition.afternoon.map((block) => {
                                const sched = getBlockScheduleForDay(block, day.id);
                                const active = dayList.includes(block.id);
                                return (
                                  <button
                                    key={block.id}
                                    type="button"
                                    onClick={() => toggleBlock(day.id, block.id)}
                                    aria-pressed={active}
                                    aria-label={`${day.label} ${block.label}: ${
                                      active ? "disponible" : "no disponible"
                                    }`}
                                    className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-1.5 ${
                                      active
                                        ? "bg-[#EDF5F7] border-[#0E4D64]/45 text-[#0E4D64]"
                                        : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100"
                                    }`}
                                  >
                                    <span className="min-w-0">
                                      <span className="block text-xs font-semibold truncate">
                                        {block.label}
                                      </span>
                                      <span className="block font-mono tabular-nums text-[10px] opacity-75">
                                        {sched.startTime}
                                      </span>
                                    </span>
                                    <span className="text-[11px] font-bold shrink-0">
                                      {active ? "Asiste" : "No"}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {disabledOnDay.length > 0 && (
                          <p className="text-[10px] text-slate-400">
                            Sin jornada este día:{" "}
                            {disabledOnDay.map((b) => b.label).join(", ")}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* PC / Tablet (>= md): Wide horizontal table with sticky Día & Atajo columns */}
            <div
              ref={tableScrollRef}
              className="hidden md:block border border-slate-200 rounded-xl overflow-x-auto touch-scroll-x bg-white"
            >
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="sticky left-0 z-20 bg-slate-50 px-3 py-2.5 text-left font-semibold text-slate-700 border-r border-slate-200 whitespace-nowrap">
                      Día
                    </th>
                    {classBlocks.map((b) => {
                      const custom = blockHasCustomDaySchedule(b);
                      const firstEnabledDay =
                        DAYS_OF_WEEK.find((d) => isBlockEnabledOnDay(b, d.id))
                          ?.id ?? "lunes";
                      const refSched = getBlockScheduleForDay(b, firstEnabledDay);
                      const isAfternoonSplit = firstAfternoonBlockId === b.id;
                      return (
                        <th
                          key={b.id}
                          className={`min-w-[84px] px-2 py-2.5 text-center font-semibold text-slate-700 whitespace-nowrap ${
                            isAfternoonSplit
                              ? "border-l-2 border-slate-300"
                              : ""
                          }`}
                        >
                          <div className="truncate max-w-[110px] mx-auto" title={b.label}>
                            {b.label}
                          </div>
                          <div className="font-mono text-[10px] font-normal text-slate-400 tabular-nums">
                            {custom ? "Según día" : refSched.startTime}
                          </div>
                        </th>
                      );
                    })}
                    <th className="sticky right-0 z-20 bg-slate-50 px-3 py-2.5 text-right font-semibold text-slate-700 border-l border-slate-200 whitespace-nowrap">
                      Atajo
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {DAYS_OF_WEEK.map((day) => {
                    const dayList = form.availability[day.id] ?? [];
                    return (
                      <tr key={day.id} className="group hover:bg-slate-50/40">
                        <td className="sticky left-0 z-10 bg-white group-hover:bg-slate-50 px-3 py-2 font-semibold text-slate-800 border-r border-slate-200 whitespace-nowrap">
                          {day.label}
                        </td>
                        {classBlocks.map((block) => {
                          const isAfternoonSplit =
                            firstAfternoonBlockId === block.id;
                          const enabledOnDay = isBlockEnabledOnDay(
                            block,
                            day.id
                          );
                          if (!enabledOnDay) {
                            return (
                              <td
                                key={block.id}
                                className={`px-1.5 py-1.5 text-center ${
                                  isAfternoonSplit
                                    ? "border-l-2 border-slate-300"
                                    : ""
                                }`}
                              >
                                <div className="w-full min-h-[40px] py-2 px-1.5 rounded text-[10px] font-medium bg-slate-50 border border-dashed border-slate-200 text-slate-400 flex items-center justify-center whitespace-nowrap">
                                  Sin jornada
                                </div>
                              </td>
                            );
                          }
                          const active = dayList.includes(block.id);
                          const daySched = getBlockScheduleForDay(block, day.id);
                          return (
                            <td
                              key={block.id}
                              className={`px-1.5 py-1.5 text-center ${
                                isAfternoonSplit
                                  ? "border-l-2 border-slate-300"
                                  : ""
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleBlock(day.id, block.id)}
                                aria-pressed={active}
                                aria-label={`${day.label} ${block.label} (${daySched.startTime}–${daySched.endTime}): ${
                                  active ? "disponible" : "no disponible"
                                }`}
                                className={`w-full min-h-[44px] py-1.5 px-2 rounded text-xs font-medium border transition-colors whitespace-nowrap flex flex-col items-center justify-center ${
                                  active
                                    ? "bg-[#EDF5F7] border-[#0E4D64]/40 text-[#0E4D64]"
                                    : "bg-slate-100 border-slate-200 text-slate-400 hover:bg-slate-200/70"
                                }`}
                              >
                                <span className="leading-tight">
                                  {active ? "Asiste" : "No"}
                                </span>
                                <span className="font-mono text-[9px] tabular-nums opacity-75 leading-tight mt-0.5">
                                  {daySched.startTime}–{daySched.endTime}
                                </span>
                              </button>
                            </td>
                          );
                        })}
                        <td className="sticky right-0 z-10 bg-white group-hover:bg-slate-50 px-3 py-2 text-right border-l border-slate-200 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setDayAvailability(day.id, "all")}
                              className="text-[#0E4D64] font-semibold hover:underline"
                            >
                              Todo
                            </button>
                            <span className="text-slate-300">/</span>
                            <button
                              type="button"
                              onClick={() =>
                                setDayAvailability(day.id, "morning")
                              }
                              className="text-slate-600 hover:underline"
                            >
                              Mañana
                            </button>
                            <span className="text-slate-300">/</span>
                            <button
                              type="button"
                              onClick={() =>
                                setDayAvailability(day.id, "afternoon")
                              }
                              className="text-slate-600 hover:underline"
                            >
                              Tarde
                            </button>
                            <span className="text-slate-300">/</span>
                            <button
                              type="button"
                              onClick={() => setDayAvailability(day.id, "none")}
                              className="text-slate-500 hover:text-red-700 hover:underline"
                            >
                              Ninguno
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
            )}
          </div>

          <div>
            <label
              htmlFor="teacher-notes"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Observaciones de jornada o contrato
            </label>
            <input
              id="teacher-notes"
              type="text"
              value={form.notes ?? ""}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Ej. Comparte horas en otro establecimiento los miércoles"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E4D64] focus:outline-none"
            />
          </div>
          </div>

          <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[#111318] rounded-xl hover:bg-[#262932]"
            >
              Guardar profesor
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
