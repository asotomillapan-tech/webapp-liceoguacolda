import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  GraduationCap,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  SchoolData,
  SystemRole,
  ViewSimulationState,
} from "../types/schedule";
import { getTeacherTaughtPairs } from "../utils/gradesRules";
import { sortCoursesByLevel } from "../utils/schedulerRules";

interface SettingsViewProps {
  data: SchoolData;
  activeView: ViewSimulationState;
  onChangeView: (next: ViewSimulationState) => void;
}

export function SettingsView({
  data,
  activeView,
  onChangeView,
}: SettingsViewProps) {
  const navigate = useNavigate();

  const homeroomTeachers = useMemo(
    () => data.teachers.filter((t) => Boolean(t.homeroomCourseId)),
    [data.teachers]
  );
  const classroomTeachers = useMemo(
    () => data.teachers.filter((t) => t.role === "asignatura"),
    [data.teachers]
  );
  const sortedCourses = useMemo(
    () => sortCoursesByLevel(data.courses, "asc"),
    [data.courses]
  );

  const [selectedDocenteId, setSelectedDocenteId] = useState<string>(
    activeView.mode === "docente" && activeView.activeTeacherId
      ? activeView.activeTeacherId
      : classroomTeachers.find((t) => !t.homeroomCourseId)?.id ??
          classroomTeachers[0]?.id ??
          ""
  );

  const [selectedJefeId, setSelectedJefeId] = useState<string>(
    activeView.mode === "profesor_jefe" && activeView.activeTeacherId
      ? activeView.activeTeacherId
      : homeroomTeachers[0]?.id ?? ""
  );

  const [quickCourseId, setQuickCourseId] = useState<string>(
    sortedCourses[0]?.id ?? ""
  );

  const activateMode = (mode: SystemRole) => {
    if (mode === "administrador") {
      onChangeView({ mode: "administrador", activeTeacherId: null });
      return;
    }
    if (mode === "docente") {
      const targetId =
        selectedDocenteId ||
        classroomTeachers.find((t) => !t.homeroomCourseId)?.id ||
        data.teachers[0]?.id ||
        null;
      onChangeView({ mode: "docente", activeTeacherId: targetId });
      return;
    }
    const targetId = selectedJefeId || homeroomTeachers[0]?.id || null;
    onChangeView({ mode: "profesor_jefe", activeTeacherId: targetId });
  };

  const roleCards: Array<{
    id: SystemRole;
    title: string;
    subtitle: string;
    description: string;
    icon: typeof ShieldCheck;
  }> = [
    {
      id: "administrador",
      title: "Administrador",
      subtitle: "UTP · Dirección",
      description:
        "Acceso total a horarios, notas, bloqueo de columnas, orden de asignaturas, nómina y estadísticas.",
      icon: ShieldCheck,
    },
    {
      id: "docente",
      title: "Docente de Aula",
      subtitle: "Sin jefatura",
      description:
        "Edita notas solo en los cursos y asignaturas que imparte y consulta su horario personal.",
      icon: User,
    },
    {
      id: "profesor_jefe",
      title: "Profesor Jefe",
      subtitle: "Con jefatura de curso",
      description:
        "Edita notas de sus asignaturas, ve los promedios de su jefatura (solo lectura) y ambos horarios.",
      icon: GraduationCap,
    },
  ];

  const previewDocente = data.teachers.find((t) => t.id === selectedDocenteId);
  const previewDocentePairs = useMemo(
    () => (previewDocente ? getTeacherTaughtPairs(data, previewDocente.id) : []),
    [data, previewDocente]
  );

  const previewJefe = data.teachers.find((t) => t.id === selectedJefeId);
  const previewJefeCourse = previewJefe?.homeroomCourseId
    ? data.courses.find((c) => c.id === previewJefe.homeroomCourseId)
    : undefined;

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="rounded-2xl border border-black/8 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
              <h2 className="text-base font-bold text-[#111318]">
                Vista (modo de prueba)
              </h2>
            </div>
            <p className="text-xs text-[#6B7280] mt-1 max-w-2xl">
              Cambia temporalmente el rol activo para probar exactamente qué verá cada Docente,
              Profesor Jefe o Administrador. En esta etapa de prueba todos los modos tienen acceso abierto.
            </p>
          </div>
          {activeView.mode !== "administrador" && (
            <button
              type="button"
              onClick={() => activateMode("administrador")}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932] whitespace-nowrap"
            >
              Volver a Administrador
            </button>
          )}
        </div>

        {/* Role Selector Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {roleCards.map((card) => {
            const Icon = card.icon;
            const active = activeView.mode === card.id;
            const disabled = card.id === "profesor_jefe" && homeroomTeachers.length === 0;
            return (
              <button
                key={card.id}
                type="button"
                disabled={disabled}
                onClick={() => activateMode(card.id)}
                className={`text-left rounded-2xl p-4 border transition-all flex flex-col justify-between gap-3 disabled:opacity-50 ${
                  active
                    ? "border-[#111318] bg-[#F6F7F9]"
                    : "border-black/8 bg-white hover:bg-[#F9FAFB]"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Icon
                      className={`h-5 w-5 ${active ? "text-[#A5000E]" : "text-[#6B7280]"}`}
                      aria-hidden="true"
                    />
                    {active && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111318]">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                        Activa
                      </span>
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#111318]">{card.title}</h3>
                    <p className="text-[11px] text-[#6B7280]">{card.subtitle}</p>
                  </div>
                </div>
                <p className="text-xs text-[#4B5563] leading-relaxed">
                  {card.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Specific Teacher Selection for Simulation */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-black/6">
          <div className="space-y-2">
            <label
              htmlFor="vista-docente-select"
              className="block text-xs font-semibold text-[#111318]"
            >
              Simular como Docente de Aula
            </label>
            <div className="flex items-center gap-2">
              <select
                id="vista-docente-select"
                value={selectedDocenteId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedDocenteId(nextId);
                  if (activeView.mode === "docente") {
                    onChangeView({ mode: "docente", activeTeacherId: nextId });
                  }
                }}
                className="flex-1 min-h-[40px] rounded-xl bg-white border border-black/15 px-3 py-2 text-xs font-medium text-[#111318] focus:border-[#111318] focus:outline-none"
              >
                {data.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.homeroomCourseId ? " (tiene jefatura)" : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!selectedDocenteId) return;
                  onChangeView({ mode: "docente", activeTeacherId: selectedDocenteId });
                  navigate("/notas");
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] whitespace-nowrap"
              >
                Probar
              </button>
            </div>
            <p className="text-[11px] text-[#6B7280]">
              {previewDocente
                ? `${previewDocentePairs.length} cursos/asignaturas impartidas vinculadas.`
                : "Selecciona un docente para previsualizar."}
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="vista-jefe-select"
              className="block text-xs font-semibold text-[#111318]"
            >
              Simular como Profesor Jefe
            </label>
            <div className="flex items-center gap-2">
              <select
                id="vista-jefe-select"
                disabled={homeroomTeachers.length === 0}
                value={selectedJefeId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedJefeId(nextId);
                  if (activeView.mode === "profesor_jefe") {
                    onChangeView({ mode: "profesor_jefe", activeTeacherId: nextId });
                  }
                }}
                className="flex-1 min-h-[40px] rounded-xl bg-white border border-black/15 px-3 py-2 text-xs font-medium text-[#111318] disabled:bg-[#F3F4F6] focus:border-[#111318] focus:outline-none"
              >
                {homeroomTeachers.length === 0 ? (
                  <option value="">Sin profesores jefe asignados</option>
                ) : (
                  homeroomTeachers.map((t) => {
                    const hrCourse = data.courses.find((c) => c.id === t.homeroomCourseId);
                    return (
                      <option key={t.id} value={t.id}>
                        {t.name} · Jefatura {hrCourse?.name ?? t.homeroomCourseId}
                      </option>
                    );
                  })
                )}
              </select>
              <button
                type="button"
                disabled={!selectedJefeId}
                onClick={() => {
                  if (!selectedJefeId) return;
                  onChangeView({
                    mode: "profesor_jefe",
                    activeTeacherId: selectedJefeId,
                  });
                  navigate("/notas?tab=curso");
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] disabled:opacity-40 whitespace-nowrap"
              >
                Probar
              </button>
            </div>
            <p className="text-[11px] text-[#6B7280]">
              {previewJefeCourse
                ? `Verá promedios y horario de ${previewJefeCourse.name} en solo lectura.`
                : "Asigna jefaturas en la sección Profesores."}
            </p>
          </div>
        </div>
      </div>

      {/* Quick Admin Summary Jumps */}
      <div className="rounded-2xl border border-black/8 bg-white p-6 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-[#111318]">
            Accesos rápidos de supervisión (Administrador)
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Abre directamente el resumen de notas o estadísticas por curso
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Curso para inspección rápida"
            value={quickCourseId}
            onChange={(e) => setQuickCourseId(e.target.value)}
            className="min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/8 px-3.5 py-2 text-xs font-semibold text-[#111318]"
          >
            {sortedCourses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => navigate(`/notas?tab=curso&course=${encodeURIComponent(quickCourseId)}`)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318]"
          >
            <span>Resumen de notas</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => navigate(`/notas?tab=asignatura&course=${encodeURIComponent(quickCourseId)}`)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318]"
          >
            <span>Planillas por asignatura</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => navigate("/estadisticas")}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318]"
          >
            <span>Estadísticas generales</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Permissions Overview Table */}
      <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-black/8">
          <h2 className="text-sm font-bold text-[#111318]">
            Matriz de permisos por rol
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs min-w-[560px]">
            <thead>
              <tr className="bg-[#F6F7F9] border-b border-black/8 text-[#4B5563] font-semibold">
                <th className="px-5 py-3">Capacidad</th>
                <th className="px-4 py-3 text-center">Docente</th>
                <th className="px-4 py-3 text-center">Profesor Jefe</th>
                <th className="px-4 py-3 text-center">Administrador</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6 text-[#374151]">
              <tr>
                <td className="px-5 py-2.5">Editar notas de sus asignaturas</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#15803D]">Sí</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#15803D]">Sí</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#15803D]">Todas</td>
              </tr>
              <tr>
                <td className="px-5 py-2.5">Ver promedios del curso de jefatura</td>
                <td className="px-4 py-2.5 text-center text-[#9CA3AF]">No</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#111318]">Lectura</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#15803D]">Todos</td>
              </tr>
              <tr>
                <td className="px-5 py-2.5">Horario personal / jefatura / general</td>
                <td className="px-4 py-2.5 text-center">Personal</td>
                <td className="px-4 py-2.5 text-center">Personal + Jefatura</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#15803D]">Edición total</td>
              </tr>
              <tr>
                <td className="px-5 py-2.5">Bloquear columnas, orden y nómina</td>
                <td className="px-4 py-2.5 text-center text-[#9CA3AF]">No</td>
                <td className="px-4 py-2.5 text-center text-[#9CA3AF]">No</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#15803D]">Sí</td>
              </tr>
              <tr>
                <td className="px-5 py-2.5">Estadísticas generales y por curso</td>
                <td className="px-4 py-2.5 text-center text-[#9CA3AF]">No</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#111318]">Su curso</td>
                <td className="px-4 py-2.5 text-center font-semibold text-[#15803D]">Todas</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
