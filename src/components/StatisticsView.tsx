import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
} from "lucide-react";
import {
  DailyAttendanceRecord,
  GradePeriod,
  SPECIALTY_LABELS,
  SchoolData,
  ViewSimulationState,
} from "../types/schedule";
import {
  computeCourseStatistics,
  computeGeneralStatistics,
  formatGrade,
  formatStudentFullName,
} from "../utils/gradesRules";
import {
  exportCourseStatsPDF,
  exportGeneralStatsPDF,
  exportStudentReportPDF,
} from "../utils/gradesExporters";
import { sortCoursesByLevel } from "../utils/schedulerRules";

interface StatisticsViewProps {
  data: SchoolData;
  activeView: ViewSimulationState;
  attendanceRecords?: DailyAttendanceRecord[];
  todayIso?: string;
}

export function StatisticsView({
  data,
  activeView,
  attendanceRecords = [],
  todayIso,
}: StatisticsViewProps) {
  const isAdmin =
    activeView.mode === "administrador" ||
    activeView.mode === "inspector_general" ||
    activeView.mode === "coordinador_convivencia";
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

  const [tab, setTab] = useState<"generales" | "curso">(
    isAdmin ? "generales" : "curso"
  );
  const [period, setPeriod] = useState<GradePeriod>("anual");
  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    activeTeacher?.homeroomCourseId ?? sortedCourses[0]?.id ?? ""
  );

  const effectiveCourseId = useMemo(() => {
    if (!isAdmin && activeTeacher?.homeroomCourseId) {
      return activeTeacher.homeroomCourseId;
    }
    if (sortedCourses.some((c) => c.id === selectedCourseId)) {
      return selectedCourseId;
    }
    return sortedCourses[0]?.id ?? "";
  }, [isAdmin, activeTeacher, sortedCourses, selectedCourseId]);

  const generalStats = useMemo(
    () => computeGeneralStatistics(data, period),
    [data, period]
  );

  const courseStats = useMemo(
    () =>
      effectiveCourseId
        ? computeCourseStatistics(data, effectiveCourseId, period)
        : null,
    [data, effectiveCourseId, period]
  );

  const activeCourse = data.courses.find((c) => c.id === effectiveCourseId);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && (
            <div
              role="tablist"
              aria-label="Tipo de estadística"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "generales"}
                onClick={() => setTab("generales")}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === "generales"
                    ? "bg-white text-[#111318] shadow-xs"
                    : "text-[#6B7280] hover:text-[#111318]"
                }`}
              >
                Generales del Liceo
              </button>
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
                Por Curso
              </button>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Periodo estadístico"
            className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#F3F4F6]"
          >
            {(
              [
                { id: "s1", label: "1º Sem." },
                { id: "s2", label: "2º Sem." },
                { id: "anual", label: "Anual" },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={period === p.id}
                onClick={() => setPeriod(p.id)}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  period === p.id
                    ? "bg-[#111318] text-white"
                    : "text-[#6B7280] hover:text-[#111318]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {tab === "curso" && (
            <select
              aria-label="Seleccionar curso"
              disabled={!isAdmin}
              value={effectiveCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              className="w-full sm:w-auto max-w-full min-w-0 min-h-[38px] rounded-xl bg-white border border-black/10 px-3 py-1.5 text-xs font-semibold text-[#111318] disabled:bg-[#F3F4F6] truncate"
            >
              {sortedCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {SPECIALTY_LABELS[c.specialty]}
                </option>
              ))}
            </select>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            if (tab === "generales") {
              void exportGeneralStatsPDF(data, period);
            } else if (effectiveCourseId) {
              void exportCourseStatsPDF(data, effectiveCourseId, period);
            }
          }}
          className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto min-h-[38px] px-4 py-2 rounded-xl bg-[#111318] hover:bg-[#262932] text-xs font-semibold text-white whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {tab === "generales" ? "Descargar PDF General" : "Descargar PDF Curso"}
          </span>
        </button>
      </div>

      {/* GENERAL STATISTICS */}
      {tab === "generales" && isAdmin && (
        <div className="space-y-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
            <KpiCard label="Estudiantes" value={String(generalStats.totalStudents)} sub={`${data.courses.length} cursos`} />
            <KpiCard
              label="Promedio general"
              value={formatGrade(generalStats.generalAverage)}
              sub="Truncado a la décima"
              tone={
                generalStats.generalAverage !== null && generalStats.generalAverage < 4.0
                  ? "danger"
                  : "neutral"
              }
            />
            <KpiCard
              label="En riesgo repitencia"
              value={String(generalStats.totalAtRisk)}
              sub="Decreto de Evaluación"
              tone={generalStats.totalAtRisk > 0 ? "warning" : "success"}
            />
            <KpiCard
              label="Reprueba automática"
              value={String(generalStats.totalAutoFail)}
              sub="3+ promedios bajo 4,0"
              tone={generalStats.totalAutoFail > 0 ? "danger" : "success"}
            />
            <KpiCard
              label="Notas < 4,0"
              value={String(generalStats.totalFailingGrades)}
              sub={`${generalStats.totalFailingAverages} promedios rojos`}
              tone={generalStats.totalFailingGrades > 0 ? "danger" : "neutral"}
            />
          </div>

          {/* Best vs Worst Subjects */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-black/8 bg-white p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-[#111318]">
                  Asignaturas con mejor rendimiento
                </h2>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Promedios más altos del establecimiento
                </p>
              </div>
              <div className="space-y-3">
                {generalStats.bestSubjects.slice(0, 6).map((s) => (
                  <SubjectBarRow
                    key={s.subjectId}
                    name={s.subjectName}
                    code={s.subjectCode}
                    value={s.average ?? 0}
                    meta={`${s.gradedStudentCount} eval.`}
                    barColor="#15803D"
                  />
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-black/8 bg-white p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-[#111318]">
                  Asignaturas con menor rendimiento
                </h2>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Prioridad para reforzamiento pedagógico
                </p>
              </div>
              <div className="space-y-3">
                {generalStats.worstSubjects.slice(0, 6).map((s) => (
                  <SubjectBarRow
                    key={s.subjectId}
                    name={s.subjectName}
                    code={s.subjectCode}
                    value={s.average ?? 0}
                    meta={`${s.failingAveragesCount} prom. < 4,0`}
                    barColor={
                      (s.average ?? 7) < 4.0 ? "#A5000E" : "#D97706"
                    }
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Subjects with most failing grades */}
          <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-black/8">
              <h2 className="text-sm font-bold text-[#111318]">
                Asignaturas con mayor cantidad de notas y promedios insuficientes (&lt; 4,0)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs min-w-[600px]">
                <thead>
                  <tr className="bg-[#F6F7F9] border-b border-black/8 text-[#4B5563] font-semibold">
                    <th className="px-5 py-3">Asignatura</th>
                    <th className="px-4 py-3 text-center">Promedio</th>
                    <th className="px-4 py-3 text-center">Notas &lt; 4,0</th>
                    <th className="px-4 py-3 text-center">Promedios &lt; 4,0</th>
                    <th className="px-4 py-3 text-right">Total notas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6">
                  {generalStats.mostFailingGradesSubjects.slice(0, 12).map((row) => (
                    <tr key={row.subjectId} className="hover:bg-[#F9FAFB]">
                      <td className="px-5 py-2.5 font-medium text-[#111318]">
                        {row.subjectName}{" "}
                        <span className="font-mono text-[11px] text-[#6B7280]">
                          · {row.subjectCode}
                        </span>
                      </td>
                      <td
                        className={`px-4 py-2.5 text-center font-mono tabular-nums font-bold ${
                          row.average !== null && row.average < 4.0
                            ? "text-[#A5000E]"
                            : "text-[#111318]"
                        }`}
                      >
                        {formatGrade(row.average)}
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono tabular-nums font-semibold text-[#A5000E]">
                        {row.failingGradesCount}
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono tabular-nums text-[#374151]">
                        {row.failingAveragesCount}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#6B7280]">
                        {row.totalGradesCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Course Comparison Table */}
          <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-black/8">
              <h2 className="text-sm font-bold text-[#111318]">
                Comparativa por curso
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs min-w-[640px]">
                <thead>
                  <tr className="bg-[#F6F7F9] border-b border-black/8 text-[#4B5563] font-semibold">
                    <th className="px-5 py-3">Curso</th>
                    <th className="px-4 py-3 text-center">Estudiantes</th>
                    <th className="px-4 py-3 text-center">Promedio</th>
                    <th className="px-4 py-3 text-center">Promovidos</th>
                    <th className="px-4 py-3 text-center">En riesgo</th>
                    <th className="px-4 py-3 text-center">Reprueba auto.</th>
                    <th className="px-4 py-3 text-right">Notas &lt; 4,0</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6">
                  {generalStats.courseSummaries.map((cs) => (
                    <tr
                      key={cs.courseId}
                      onClick={() => {
                        setSelectedCourseId(cs.courseId);
                        setTab("curso");
                      }}
                      className="hover:bg-[#F9FAFB] cursor-pointer"
                    >
                      <td className="px-5 py-2.5 font-semibold text-[#111318]">
                        {cs.courseName}
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono tabular-nums">
                        {cs.studentCount}
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono tabular-nums font-bold">
                        {formatGrade(cs.courseAverage)}
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono tabular-nums text-[#15803D]">
                        {cs.promotedCount}
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono tabular-nums font-semibold text-[#B45309]">
                        {cs.atRiskStudents.length}
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono tabular-nums font-semibold text-[#A5000E]">
                        {cs.autoFailStudents.length}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#374151]">
                        {cs.failingGradesTotal}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* COURSE STATISTICS */}
      {tab === "curso" && courseStats && activeCourse && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
            <KpiCard label="Estudiantes" value={String(courseStats.studentCount)} sub={activeCourse.name} />
            <KpiCard
              label="Promedio curso"
              value={formatGrade(courseStats.courseAverage)}
              sub="Truncado a la décima"
            />
            <KpiCard
              label="Promovidos / en norma"
              value={String(courseStats.promotedCount)}
              sub="Sin riesgo actual"
              tone="success"
            />
            <KpiCard
              label="En riesgo"
              value={String(courseStats.atRiskStudents.length)}
              sub="Requieren apoyo"
              tone={courseStats.atRiskStudents.length > 0 ? "warning" : "success"}
            />
            <KpiCard
              label="Notas < 4,0"
              value={String(courseStats.failingGradesTotal)}
              sub={`${courseStats.failingAveragesTotal} promedios rojos`}
              tone={courseStats.failingGradesTotal > 0 ? "danger" : "neutral"}
            />
          </div>

          {/* Students at risk of retention */}
          <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#111318]">
                  Estudiantes con riesgo de repitencia · {activeCourse.name}
                </h2>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Según Decreto de Evaluación (1 rojo ≥ 4,5 · 2 rojos ≥ 5,0 · 3+ rojos reprueba)
                </p>
              </div>
            </div>
            {courseStats.atRiskStudents.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[#15803D] flex items-center justify-center gap-2">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>No hay estudiantes con riesgo de repitencia en este curso.</span>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs min-w-[640px]">
                  <thead>
                    <tr className="bg-[#F6F7F9] border-b border-black/8 text-[#4B5563] font-semibold">
                      <th className="px-5 py-3">Estudiante</th>
                      <th className="px-4 py-3 text-center">Prom. Anual</th>
                      <th className="px-4 py-3 text-center">Rojos</th>
                      <th className="px-4 py-3">Situación</th>
                      <th className="px-5 py-3 text-right">Informe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/6">
                    {courseStats.atRiskStudents.map((s) => (
                      <tr key={s.student.id} className="hover:bg-[#F9FAFB]">
                        <td className="px-5 py-2.5 font-semibold text-[#111318]">
                          {formatStudentFullName(s.student)}
                        </td>
                        <td className="px-4 py-2.5 text-center font-mono tabular-nums font-bold">
                          {formatGrade(s.annualAverage)}
                        </td>
                        <td className="px-4 py-2.5 text-center font-mono tabular-nums font-bold text-[#A5000E]">
                          {s.redCount}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              s.risk.status === "reprobado_automatico"
                                ? "text-[#A5000E]"
                                : "text-[#B45309]"
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{s.risk.label}</span>
                          </span>
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void exportStudentReportPDF(
                                data,
                                activeCourse.id,
                                s.student.id,
                                attendanceRecords,
                                todayIso
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-medium text-[#111318]"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>PDF</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Best & Worst Subjects for Course */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-black/8 bg-white p-5 space-y-4">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[#111318]">
                  Mejor rendimiento en {activeCourse.name}
                </h2>
              </div>
              <div className="space-y-3">
                {courseStats.bestSubjects.slice(0, 6).map((s) => (
                  <SubjectBarRow
                    key={s.subjectId}
                    name={s.subjectName}
                    code={s.subjectCode}
                    value={s.average ?? 0}
                    meta={`${s.failingGradesCount} notas < 4,0`}
                    barColor="#15803D"
                  />
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-black/8 bg-white p-5 space-y-4">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[#111318]">
                  Menor rendimiento en {activeCourse.name}
                </h2>
              </div>
              <div className="space-y-3">
                {courseStats.worstSubjects.slice(0, 6).map((s) => (
                  <SubjectBarRow
                    key={s.subjectId}
                    name={s.subjectName}
                    code={s.subjectCode}
                    value={s.average ?? 0}
                    meta={`${s.failingAveragesCount} prom. < 4,0`}
                    barColor={(s.average ?? 7) < 4.0 ? "#A5000E" : "#D97706"}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "neutral" | "success" | "warning" | "danger";
}) {
  const valueClass =
    tone === "danger"
      ? "text-[#A5000E]"
      : tone === "warning"
        ? "text-[#B45309]"
        : tone === "success"
          ? "text-[#15803D]"
          : "text-[#111318]";

  return (
    <div className="rounded-2xl border border-black/8 bg-white p-4 flex flex-col justify-between gap-2">
      <span className="text-xs font-medium text-[#6B7280]">{label}</span>
      <span className={`font-display text-2xl font-bold tabular-nums ${valueClass}`}>
        {value}
      </span>
      <span className="text-[11px] text-[#6B7280]">{sub}</span>
    </div>
  );
}

function SubjectBarRow({
  name,
  code,
  value,
  meta,
  barColor,
}: {
  name: string;
  code: string;
  value: number;
  meta: string;
  barColor: string;
}) {
  // Scale 2.0..7.0 -> 0..100%
  const percent = Math.max(4, Math.min(100, ((value - 2.0) / 5.0) * 100));
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-[#111318] truncate">
          {name}{" "}
          <span className="font-mono text-[10px] text-[#9CA3AF]">{code}</span>
        </span>
        <span className="flex items-baseline gap-2 shrink-0">
          <span className="text-[11px] text-[#6B7280]">{meta}</span>
          <span className="font-mono tabular-nums font-bold text-[#111318]">
            {formatGrade(value)}
          </span>
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-[#F3F4F6] overflow-hidden">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${percent}%`, backgroundColor: barColor }}
        />
      </div>
    </div>
  );
}
