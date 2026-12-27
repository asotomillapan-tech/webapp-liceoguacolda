import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BookOpen,
  CheckSquare,
  GraduationCap,
  Search,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { SPECIALTY_LABELS, SchoolData } from "../types/schedule";
import { AuthUser, AdminBulkDeleteResponse, bulkDeleteAdminEntitiesApi } from "../utils/api";
import {
  BulkDeleteEntityType,
  bulkDeleteFromSchoolData,
} from "../utils/bulkCleanup";
import { formatStudentFullName, sortStudentsAlphabetically } from "../utils/gradesRules";
import { sortCoursesByLevel } from "../utils/schedulerRules";

interface AdminBulkCleanupPanelProps {
  data: SchoolData;
  users: AuthUser[];
  onBulkDeleted: (result: AdminBulkDeleteResponse) => void;
}

type TeacherFilter = "todos" | "asignatura" | "diferencial" | "sin_cuenta";
type CourseFilter = "todos" | "1" | "2" | "3" | "4" | "tp";

const TAB_LABELS: Record<BulkDeleteEntityType, string> = {
  teachers: "Profesores",
  students: "Alumnos",
  courses: "Cursos",
};

export function AdminBulkCleanupPanel({
  data,
  users,
  onBulkDeleted,
}: AdminBulkCleanupPanelProps) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<BulkDeleteEntityType>("teachers");
  const [search, setSearch] = useState("");
  const [teacherFilter, setTeacherFilter] = useState<TeacherFilter>("todos");
  const [studentCourseFilter, setStudentCourseFilter] = useState<string>("todos");
  const [courseFilter, setCourseFilter] = useState<CourseFilter>("todos");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [safetyAck, setSafetyAck] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const sortedCourses = useMemo(
    () => sortCoursesByLevel(data.courses, "asc"),
    [data.courses]
  );
  const courseMap = useMemo(
    () => new Map(data.courses.map((c) => [c.id, c])),
    [data.courses]
  );
  const allStudents = useMemo(
    () => sortStudentsAlphabetically(data.gradebook?.students ?? []),
    [data.gradebook?.students]
  );

  const linkedTeacherIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const u of users) {
      if (u.linkedTeacherId) set.add(u.linkedTeacherId);
    }
    return set;
  }, [users]);

  const teacherBlocksCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of data.entries) {
      map.set(e.teacherId, (map.get(e.teacherId) ?? 0) + 1);
      if (e.supportTeacherId) {
        map.set(e.supportTeacherId, (map.get(e.supportTeacherId) ?? 0) + 1);
      }
    }
    return map;
  }, [data.entries]);

  const studentGradesCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const g of data.gradebook?.grades ?? []) {
      if (g.value !== null) {
        map.set(g.studentId, (map.get(g.studentId) ?? 0) + 1);
      }
    }
    return map;
  }, [data.gradebook?.grades]);

  const courseStudentsCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allStudents) {
      map.set(s.courseId, (map.get(s.courseId) ?? 0) + 1);
    }
    return map;
  }, [allStudents]);

  const courseBlocksCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of data.entries) {
      map.set(e.courseId, (map.get(e.courseId) ?? 0) + 1);
    }
    return map;
  }, [data.entries]);

  const normalizedQuery = search.trim().toLowerCase();

  const filteredTeachers = useMemo(() => {
    return [...data.teachers]
      .sort((a, b) => a.name.localeCompare(b.name, "es-CL", { sensitivity: "base" }))
      .filter((t) => {
        if (teacherFilter === "asignatura" && t.role !== "asignatura") return false;
        if (teacherFilter === "diferencial" && t.role !== "diferencial") return false;
        if (teacherFilter === "sin_cuenta" && linkedTeacherIdSet.has(t.id)) return false;
        if (!normalizedQuery) return true;
        const hrName = t.homeroomCourseId
          ? courseMap.get(t.homeroomCourseId)?.name ?? ""
          : "";
        return (
          t.name.toLowerCase().includes(normalizedQuery) ||
          t.email.toLowerCase().includes(normalizedQuery) ||
          hrName.toLowerCase().includes(normalizedQuery)
        );
      });
  }, [data.teachers, teacherFilter, linkedTeacherIdSet, normalizedQuery, courseMap]);

  const filteredStudents = useMemo(() => {
    return allStudents.filter((s) => {
      if (studentCourseFilter !== "todos" && s.courseId !== studentCourseFilter) {
        return false;
      }
      if (!normalizedQuery) return true;
      const fullName = formatStudentFullName(s).toLowerCase();
      const cName = (courseMap.get(s.courseId)?.name ?? "").toLowerCase();
      return fullName.includes(normalizedQuery) || cName.includes(normalizedQuery);
    });
  }, [allStudents, studentCourseFilter, normalizedQuery, courseMap]);

  const filteredCourses = useMemo(() => {
    return sortedCourses.filter((c) => {
      if (courseFilter === "1" && c.grade !== 1) return false;
      if (courseFilter === "2" && c.grade !== 2) return false;
      if (courseFilter === "3" && c.grade !== 3) return false;
      if (courseFilter === "4" && c.grade !== 4) return false;
      if (courseFilter === "tp" && c.specialty === "plan_general") return false;
      if (!normalizedQuery) return true;
      return (
        c.name.toLowerCase().includes(normalizedQuery) ||
        SPECIALTY_LABELS[c.specialty].toLowerCase().includes(normalizedQuery) ||
        c.room.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [sortedCourses, courseFilter, normalizedQuery]);

  const visibleIds = useMemo(() => {
    if (activeTab === "teachers") return filteredTeachers.map((t) => t.id);
    if (activeTab === "students") return filteredStudents.map((s) => s.id);
    return filteredCourses.map((c) => c.id);
  }, [activeTab, filteredTeachers, filteredStudents, filteredCourses]);

  const allTabIds = useMemo(() => {
    if (activeTab === "teachers") return data.teachers.map((t) => t.id);
    if (activeTab === "students") return allStudents.map((s) => s.id);
    return sortedCourses.map((c) => c.id);
  }, [activeTab, data.teachers, allStudents, sortedCourses]);

  const switchTab = (next: BulkDeleteEntityType) => {
    setActiveTab(next);
    setSearch("");
    setSelectedIds(new Set());
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of visibleIds) next.add(id);
      return next;
    });
  };

  const selectAllInTab = () => {
    setSelectedIds(new Set(allTabIds));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const validSelectedIds = useMemo(() => {
    const validSet = new Set(allTabIds);
    return Array.from(selectedIds).filter((id) => validSet.has(id));
  }, [selectedIds, allTabIds]);

  const impactPreview = useMemo(() => {
    if (validSelectedIds.length === 0) return null;
    return bulkDeleteFromSchoolData(data, activeTab, validSelectedIds).impact;
  }, [data, activeTab, validSelectedIds]);

  const affectedAccountsCount = useMemo(() => {
    if (validSelectedIds.length === 0) return 0;
    const set = new Set(validSelectedIds);
    if (activeTab === "teachers") {
      return users.filter((u) => u.linkedTeacherId && set.has(u.linkedTeacherId))
        .length;
    }
    if (activeTab === "courses") {
      return users.filter(
        (u) =>
          Array.isArray(u.assignedCourseIds) &&
          u.assignedCourseIds.some((cid) => set.has(cid))
      ).length;
    }
    return 0;
  }, [activeTab, users, validSelectedIds]);

  const openConfirmModal = () => {
    if (validSelectedIds.length === 0) return;
    setErrorMsg(null);
    setSafetyAck(false);
    setConfirmOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (validSelectedIds.length === 0 || !safetyAck || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await bulkDeleteAdminEntitiesApi(activeTab, validSelectedIds);
      setConfirmOpen(false);
      setSelectedIds(new Set());
      setSafetyAck(false);
      onBulkDeleted(res);

      const deletedLabel =
        activeTab === "teachers"
          ? `${res.deletedIds.length} profesor${res.deletedIds.length === 1 ? "" : "es"}`
          : activeTab === "students"
            ? `${res.deletedIds.length} alumno${res.deletedIds.length === 1 ? "" : "s"}`
            : `${res.deletedIds.length} curso${res.deletedIds.length === 1 ? "" : "s"}`;
      const extras: string[] = [];
      if (res.impact.removedStudentsCount > 0 && activeTab === "courses") {
        extras.push(`${res.impact.removedStudentsCount} alumnos`);
      }
      if (res.impact.removedEntriesCount > 0) {
        extras.push(`${res.impact.removedEntriesCount} bloques de horario`);
      }
      if (res.relatedAttendanceDeleted > 0) {
        extras.push(`${res.relatedAttendanceDeleted} registros de asistencia`);
      }
      if (res.relatedSupportDeleted > 0) {
        extras.push(`${res.relatedSupportDeleted} acciones de seguimiento`);
      }
      if (res.unlinkedAccountsCount > 0) {
        extras.push(`${res.unlinkedAccountsCount} cuenta(s) desvinculada(s)`);
      }

      setSuccessMsg(
        extras.length > 0
          ? `Eliminados ${deletedLabel} (${extras.join(", ")}).`
          : `Eliminados ${deletedLabel} correctamente.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "No se pudo completar la eliminación masiva."
      );
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="bulk-cleanup-heading"
      className="rounded-2xl border border-black/8 bg-white overflow-hidden"
    >
      {/* Header */}
      <div className="p-5 sm:p-6 border-b border-black/8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Trash2 className="h-4 w-4 text-[#A5000E] shrink-0" aria-hidden="true" />
            <h2
              id="bulk-cleanup-heading"
              className="font-display text-base font-bold text-[#111318]"
            >
              Limpieza masiva de datos de prueba
            </h2>
          </div>
          <p className="text-xs text-[#6B7280] leading-relaxed">
            Elimina grupos completos de profesores, alumnos o cursos junto con sus horarios, notas, asistencia y seguimiento asociados en tiempo real.
          </p>
        </div>

        {/* Segmented Entity Tabs */}
        <div
          role="tablist"
          aria-label="Grupo de datos a limpiar"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] shrink-0 self-start sm:self-center"
        >
          {(
            [
              { id: "teachers", count: data.teachers.length, icon: Users },
              { id: "students", count: allStudents.length, icon: GraduationCap },
              { id: "courses", count: sortedCourses.length, icon: BookOpen },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(tab.id)}
                className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-white text-[#111318] shadow-xs"
                    : "text-[#4B5563] hover:text-[#111318]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{TAB_LABELS[tab.id]}</span>
                <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Feedback Banners */}
      {errorMsg && (
        <div
          role="alert"
          className="mx-5 sm:mx-6 mt-4 rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#991B1B]"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Cerrar error"
            className="p-1 rounded-md hover:bg-[#FEE2E2]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="mx-5 sm:mx-6 mt-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#065F46]"
        >
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            aria-label="Cerrar aviso"
            className="p-1 rounded-md hover:bg-[#D1FAE5]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Toolbar: Search + Group Filter + Bulk Selection Controls */}
      <div className="px-5 sm:px-6 pt-4 pb-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0 max-w-sm">
            <Search
              className="h-3.5 w-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === "teachers"
                  ? "Buscar profesor o jefatura..."
                  : activeTab === "students"
                    ? "Buscar alumno o curso..."
                    : "Buscar curso, sala o especialidad..."
              }
              aria-label="Filtrar elementos"
              className="w-full min-h-[38px] rounded-xl bg-[#F6F7F9] border border-black/10 pl-8 pr-3 text-xs text-[#111318] placeholder:text-[#9CA3AF] focus:bg-white focus:border-[#111318] focus:outline-none"
            />
          </div>

          {activeTab === "teachers" && (
            <select
              aria-label="Filtrar profesores por grupo"
              value={teacherFilter}
              onChange={(e) => setTeacherFilter(e.target.value as TeacherFilter)}
              className="min-h-[38px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs font-medium text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
            >
              <option value="todos">Todos los profesores ({data.teachers.length})</option>
              <option value="asignatura">Solo Asignatura</option>
              <option value="diferencial">Solo Educación Diferencial (PIE)</option>
              <option value="sin_cuenta">Sin cuenta de usuario vinculada</option>
            </select>
          )}

          {activeTab === "students" && (
            <select
              aria-label="Filtrar alumnos por curso"
              value={studentCourseFilter}
              onChange={(e) => setStudentCourseFilter(e.target.value)}
              className="min-h-[38px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs font-medium text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
            >
              <option value="todos">Todos los cursos ({allStudents.length})</option>
              {sortedCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({courseStudentsCountMap.get(c.id) ?? 0})
                </option>
              ))}
            </select>
          )}

          {activeTab === "courses" && (
            <select
              aria-label="Filtrar cursos por nivel"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value as CourseFilter)}
              className="min-h-[38px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs font-medium text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
            >
              <option value="todos">Todos los niveles ({sortedCourses.length})</option>
              <option value="1">Solo 1º Medio</option>
              <option value="2">Solo 2º Medio</option>
              <option value="3">Solo 3º Medio</option>
              <option value="4">Solo 4º Medio</option>
              <option value="tp">Solo Especialidades TP (3º y 4º)</option>
            </select>
          )}
        </div>

        {/* Selection Quick Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {visibleIds.length > 0 && (
            <button
              type="button"
              onClick={allVisibleSelected ? clearSelection : selectVisible}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] whitespace-nowrap"
            >
              {allVisibleSelected ? (
                <CheckSquare className="h-3.5 w-3.5 text-[#A5000E]" aria-hidden="true" />
              ) : (
                <Square className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
              )}
              <span>
                {allVisibleSelected
                  ? "Quitar selección"
                  : `Seleccionar visibles (${visibleIds.length})`}
              </span>
            </button>
          )}

          {allTabIds.length > 0 && validSelectedIds.length < allTabIds.length && (
            <button
              type="button"
              onClick={selectAllInTab}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[#FECACA] bg-[#FDF2F2] hover:bg-[#FEE2E2] text-xs font-semibold text-[#991B1B] whitespace-nowrap"
            >
              <span>Seleccionar todos ({allTabIds.length})</span>
            </button>
          )}

          {validSelectedIds.length > 0 && (
            <button
              type="button"
              onClick={clearSelection}
              className="text-xs font-medium text-[#6B7280] hover:text-[#111318] px-2 py-1 whitespace-nowrap"
            >
              Limpiar
            </button>
          )}
        </div>
      </div>

      {/* Data Table / Selection List */}
      <div className="border-t border-black/8 max-h-[360px] overflow-y-auto">
        {allTabIds.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-2">
            <p className="text-xs font-semibold text-[#111318]">
              {activeTab === "teachers"
                ? "No hay profesores registrados en el catálogo."
                : activeTab === "students"
                  ? "No hay alumnos registrados en la nómina."
                  : "No hay cursos registrados en el establecimiento."}
            </p>
            <p className="text-[11px] text-[#6B7280]">
              Ya puedes comenzar a cargar los datos reales desde el módulo correspondiente.
            </p>
            <button
              type="button"
              onClick={() =>
                navigate(
                  activeTab === "teachers"
                    ? "/profesores"
                    : activeTab === "students"
                      ? "/notas"
                      : "/asignaturas"
                )
              }
              className="mt-1 inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-xl bg-[#111318] hover:bg-[#262932] text-white text-xs font-semibold"
            >
              <span>
                {activeTab === "teachers"
                  ? "Ir a Profesores"
                  : activeTab === "students"
                    ? "Ir a Nómina y Notas"
                    : "Ir a Cursos y Asignaturas"}
              </span>
            </button>
          </div>
        ) : visibleIds.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[#6B7280]">
            No hay coincidencias con el filtro actual.
          </div>
        ) : (
          <ul className="divide-y divide-black/6 text-xs">
            {activeTab === "teachers" &&
              filteredTeachers.map((t) => {
                const checked = selectedIds.has(t.id);
                const blocksCount = teacherBlocksCountMap.get(t.id) ?? 0;
                const hrCourse = t.homeroomCourseId
                  ? courseMap.get(t.homeroomCourseId)?.name ?? t.homeroomCourseId
                  : null;
                const hasAccount = linkedTeacherIdSet.has(t.id);
                return (
                  <li key={t.id}>
                    <label className="flex items-center justify-between gap-3 px-5 sm:px-6 py-2.5 hover:bg-[#F9FAFB] cursor-pointer select-none">
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleId(t.id)}
                          className="h-4 w-4 accent-[#A5000E] shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#111318] truncate">
                            {t.name}
                          </p>
                          <p className="text-[11px] text-[#6B7280] truncate">
                            {t.role === "diferencial" ? "PIE" : "Asignatura"}
                            {hrCourse ? ` · Jefatura ${hrCourse}` : ""}
                            {hasAccount ? " · Con cuenta vinculada" : " · Sin cuenta"}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#6B7280] tabular-nums whitespace-nowrap shrink-0">
                        {blocksCount} bloq.
                      </span>
                    </label>
                  </li>
                );
              })}

            {activeTab === "students" &&
              filteredStudents.map((s) => {
                const checked = selectedIds.has(s.id);
                const cName = courseMap.get(s.courseId)?.name ?? s.courseId;
                const gradesCount = studentGradesCountMap.get(s.id) ?? 0;
                return (
                  <li key={s.id}>
                    <label className="flex items-center justify-between gap-3 px-5 sm:px-6 py-2.5 hover:bg-[#F9FAFB] cursor-pointer select-none">
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleId(s.id)}
                          className="h-4 w-4 accent-[#A5000E] shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#111318] truncate">
                            {formatStudentFullName(s)}
                          </p>
                          <p className="text-[11px] text-[#6B7280] truncate">
                            {cName}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#6B7280] tabular-nums whitespace-nowrap shrink-0">
                        {gradesCount} nota{gradesCount === 1 ? "" : "s"}
                      </span>
                    </label>
                  </li>
                );
              })}

            {activeTab === "courses" &&
              filteredCourses.map((c) => {
                const checked = selectedIds.has(c.id);
                const studentsCount = courseStudentsCountMap.get(c.id) ?? 0;
                const blocksCount = courseBlocksCountMap.get(c.id) ?? 0;
                return (
                  <li key={c.id}>
                    <label className="flex items-center justify-between gap-3 px-5 sm:px-6 py-2.5 hover:bg-[#F9FAFB] cursor-pointer select-none">
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleId(c.id)}
                          className="h-4 w-4 accent-[#A5000E] shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#111318] truncate">
                            {c.name}
                          </p>
                          <p className="text-[11px] text-[#6B7280] truncate">
                            {SPECIALTY_LABELS[c.specialty]} · {c.room}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#6B7280] tabular-nums whitespace-nowrap shrink-0">
                        {studentsCount} alum. · {blocksCount} bloq.
                      </span>
                    </label>
                  </li>
                );
              })}
          </ul>
        )}
      </div>

      {/* Action Footer */}
      <div className="px-5 sm:px-6 py-3.5 bg-[#F6F7F9] border-t border-black/8 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#4B5563] tabular-nums">
          {validSelectedIds.length === 0 ? (
            <span>Selecciona los elementos o usa los botones de grupo para limpiar.</span>
          ) : (
            <span>
              <strong className="font-bold text-[#111318]">
                {validSelectedIds.length}
              </strong>{" "}
              de {allTabIds.length}{" "}
              {TAB_LABELS[activeTab].toLowerCase()} seleccionado
              {validSelectedIds.length === 1 ? "" : "s"}
            </span>
          )}
        </p>

        <button
          type="button"
          disabled={validSelectedIds.length === 0 || submitting}
          onClick={openConfirmModal}
          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            Eliminar grupo seleccionado ({validSelectedIds.length})
          </span>
        </button>
      </div>

      {/* Cascade Impact Confirmation Modal */}
      {confirmOpen && impactPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-delete-confirm-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setConfirmOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-black/8 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle
                  className="h-4 w-4 text-[#A5000E] shrink-0"
                  aria-hidden="true"
                />
                <h3
                  id="bulk-delete-confirm-title"
                  className="font-display text-sm font-bold text-[#111318] truncate"
                >
                  Confirmar eliminación masiva
                </h3>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-[#374151]">
              <p className="leading-relaxed">
                Estás a punto de eliminar definitivamente{" "}
                <strong className="text-[#111318] tabular-nums">
                  {impactPreview.targetCount}{" "}
                  {activeTab === "teachers"
                    ? impactPreview.targetCount === 1
                      ? "profesor"
                      : "profesores"
                    : activeTab === "students"
                      ? impactPreview.targetCount === 1
                        ? "alumno"
                        : "alumnos"
                      : impactPreview.targetCount === 1
                        ? "curso"
                        : "cursos"}
                </strong>
                . Esta operación limpia también los registros dependientes en Turso:
              </p>

              <ul className="rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-4 py-3 space-y-1.5 text-[11px] text-[#7F1D1D] tabular-nums">
                {activeTab === "teachers" && (
                  <>
                    <li>
                      · {impactPreview.removedEntriesCount} bloque(s) de horario titular serán liberados.
                    </li>
                    {impactPreview.clearedSupportLinksCount > 0 && (
                      <li>
                        · {impactPreview.clearedSupportLinksCount} asignación(es) de apoyo PIE serán removidas.
                      </li>
                    )}
                    {affectedAccountsCount > 0 && (
                      <li>
                        · {affectedAccountsCount} cuenta(s) de usuario quedarán sin profesor vinculado (no se eliminan las cuentas).
                      </li>
                    )}
                  </>
                )}

                {activeTab === "students" && (
                  <>
                    <li>
                      · {impactPreview.removedGradesCount} calificación(es) registrada(s) serán eliminadas.
                    </li>
                    <li>
                      · Todos los registros de asistencia diaria e historial de seguimiento de estos alumnos serán eliminados.
                    </li>
                  </>
                )}

                {activeTab === "courses" && (
                  <>
                    <li>
                      · {impactPreview.removedStudentsCount} alumno(s) matriculado(s) y {impactPreview.removedGradesCount} nota(s) serán eliminados.
                    </li>
                    <li>
                      · {impactPreview.removedEntriesCount} bloque(s) de horario y {impactPreview.removedRequirementsCount} asignación(es) de plan serán removidos.
                    </li>
                    <li>
                      · Se eliminará toda la asistencia diaria y seguimiento de estos cursos
                      {affectedAccountsCount > 0
                        ? ` y se actualizarán ${affectedAccountsCount} cuenta(s) de Inspector de Piso`
                        : ""}
                      .
                    </li>
                  </>
                )}
              </ul>

              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={safetyAck}
                  onChange={(e) => setSafetyAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#A5000E] shrink-0"
                />
                <span className="text-[11px] font-medium text-[#111318] leading-snug">
                  Entiendo que esta acción es permanente y eliminará los datos seleccionados para todos los usuarios.
                </span>
              </label>
            </div>

            <div className="px-5 py-3.5 bg-[#F6F7F9] border-t border-black/8 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!safetyAck || submitting}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[38px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] disabled:opacity-45 text-white text-xs font-semibold transition-colors"
              >
                {submitting ? "Eliminando..." : "Eliminar definitivamente"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
