import {
  AlertTriangle,
  Lock,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  JefaturaPairMode,
  SchedulingRuleKey,
  SchedulingRulesConfig,
} from "../types/schedule";
import {
  DEFAULT_SCHEDULING_RULES,
  SPECIALTY_CONTINUOUS_SUBJECT_CATALOG,
  SchedulingRuleImpact,
} from "../utils/schedulerRules";

interface SchedulingRulesPanelProps {
  rules: SchedulingRulesConfig;
  impacts: SchedulingRuleImpact[];
  isGenerating?: boolean;
  onChangeRules: (next: SchedulingRulesConfig) => void;
  onResetRules: () => void;
  onReorganize: () => void;
  onClose: () => void;
}

const CATEGORY_LABELS: Record<SchedulingRuleImpact["category"], string> = {
  docentes: "Docentes",
  asignaturas: "Asignaturas",
  jefatura: "Jefatura",
  talleres: "Talleres TP",
};

const JEFATURA_MODE_OPTIONS: Array<{ value: JefaturaPairMode; label: string }> = [
  {
    value: "adjacent_or_separate_days",
    label: "Seguidas (sin recreo/almuerzo) o días distintos",
  },
  {
    value: "separate_days_only",
    label: "Solo días separados",
  },
  {
    value: "adjacent_same_day_only",
    label: "Solo seguidas el mismo día",
  },
  {
    value: "flexible",
    label: "Flexible (permitir mismo día con recreo o separación)",
  },
];

const BOOL_FIELD_BY_RULE_KEY: Partial<
  Record<SchedulingRuleKey, keyof SchedulingRulesConfig>
> = {
  teacherAvailability: "enforceTeacherAvailability",
  teacherCourseAssignment: "enforceTeacherCourseAssignment",
  sameSubjectSameDay: "enforceSameSubjectSameDay",
  consecutiveHours: "enforceConsecutiveHours",
  specialtyContinuousRules: "enforceSpecialtyContinuousRules",
  homeroomDaySeparation: "enforceHomeroomDaySeparation",
  specialtyWorkshopExclusivity: "enforceWorkshopExclusivity",
  gastronomiaSameDaySeparation: "enforceGastronomiaSameDaySeparation",
  dualDivisionDistinct: "enforceDualDivisionDistinct",
  pieSupportConstraints: "enforcePieSupportConstraints",
  teacherCapacityWarning: "warnTeacherOverCapacity",
};

export function SchedulingRulesPanel({
  rules,
  impacts,
  isGenerating = false,
  onChangeRules,
  onResetRules,
  onReorganize,
  onClose,
}: SchedulingRulesPanelProps) {
  const activeCount = impacts.filter((r) => r.enabled).length;
  const conflictingRules = impacts.filter(
    (r) => r.blockingPendingCount > 0 || r.activeErrorCount > 0
  );

  // Float rules that are actively generating conflicts or blocking pending hours to the top
  const sortedImpacts = [...impacts].sort((a, b) => {
    const aScore = a.blockingPendingCount * 10 + a.activeErrorCount * 5;
    const bScore = b.blockingPendingCount * 10 + b.activeErrorCount * 5;
    if (bScore !== aScore) return bScore - aScore;
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    return a.title.localeCompare(b.title, "es");
  });

  const handleToggleRule = (impact: SchedulingRuleImpact) => {
    if (impact.key === "jefaturaPairRule") {
      onChangeRules({
        ...rules,
        jefaturaPairMode:
          rules.jefaturaPairMode === "flexible"
            ? DEFAULT_SCHEDULING_RULES.jefaturaPairMode
            : "flexible",
      });
      return;
    }
    const field = BOOL_FIELD_BY_RULE_KEY[impact.key];
    if (!field) return;
    onChangeRules({
      ...rules,
      [field]: !rules[field],
    });
  };

  return (
    <section
      aria-label="Reglas activas de programación de horarios"
      className="rounded-2xl bg-white border border-black/10 shadow-[0_2px_10px_rgba(17,19,24,0.05)] p-4 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal
              className="h-4 w-4 text-[#0E4D64] shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-bold text-[#111318]">
              Reglas de horarios ({activeCount}/{impacts.length} activas)
            </h2>
            {conflictingRules.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                {conflictingRules.length}{" "}
                {conflictingRules.length === 1
                  ? "regla con bloqueos o conflictos"
                  : "reglas con bloqueos o conflictos"}
              </span>
            ) : (
              <span className="text-[11px] font-medium text-[#0E4D64]">
                Sin reglas bloqueando horas pendientes
              </span>
            )}
          </div>
          <p className="text-xs text-[#6B7280]">
            Enciende, apaga o ajusta cada regla. Las que impiden completar el horario se destacan primero.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onResetRules}
            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-lg bg-[#F9FAFB] hover:bg-black/5 border border-black/10 text-[11px] font-semibold text-[#374151] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Restaurar</span>
          </button>
          <button
            type="button"
            disabled={isGenerating}
            onClick={onReorganize}
            className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg bg-[#0E4D64] hover:bg-[#0B3D50] disabled:opacity-60 disabled:cursor-not-allowed text-[11px] font-semibold text-white transition-colors whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3 w-3 ${isGenerating ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>
              {isGenerating ? "Reorganizando…" : "Reorganizar con estas reglas"}
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de reglas"
            className="inline-flex items-center justify-center h-8 w-8 rounded-lg text-[#6B7280] hover:bg-black/5 hover:text-[#111318] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid gap-2.5 md:grid-cols-2">
        {sortedImpacts.map((impact) => {
          const hasImpact =
            impact.blockingPendingCount > 0 || impact.activeErrorCount > 0;
          return (
            <div
              key={impact.key}
              className={`rounded-xl border p-3 flex flex-col gap-2 transition-colors ${
                hasImpact
                  ? "bg-[#FFFBEB] border-[#FCD34D]"
                  : impact.enabled
                    ? "bg-[#FAFAFA] border-black/8"
                    : "bg-[#F3F4F6]/60 border-black/6 opacity-80"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#6B7280]">
                      {CATEGORY_LABELS[impact.category]}
                    </span>
                    <span className="text-xs font-bold text-[#111318]">
                      {impact.title}
                    </span>
                  </div>
                  <p className="text-[11px] leading-snug text-[#4B5563]">
                    {impact.description}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={impact.enabled}
                  aria-label={`${impact.enabled ? "Desactivar" : "Activar"} regla: ${impact.title}`}
                  onClick={() => handleToggleRule(impact)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0E4D64] ${
                    impact.enabled ? "bg-[#0E4D64]" : "bg-[#D1D5DB]"
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-sm bg-white transition-transform ${
                      impact.enabled ? "translate-x-4.5" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>

              {/* Impact badge */}
              {hasImpact && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#92400E]">
                  {impact.blockingPendingCount > 0 && (
                    <span className="font-semibold">
                      Bloquea {impact.blockingPendingCount}{" "}
                      {impact.blockingPendingCount === 1
                        ? "asignatura pendiente"
                        : "asignaturas pendientes"}{" "}
                      ({impact.blockingSlotCount} blq.)
                    </span>
                  )}
                  {impact.activeErrorCount > 0 && (
                    <span className="font-semibold">
                      {impact.activeErrorCount}{" "}
                      {impact.activeErrorCount === 1
                        ? "aviso/conflicto activo"
                        : "avisos/conflictos activos"}
                    </span>
                  )}
                  {impact.affectedCourses.length > 0 && (
                    <span className="text-[#78350F]">
                      {impact.affectedCourses.join(", ")}
                    </span>
                  )}
                </div>
              )}

              {/* Parameter controls for configurable rules */}
              {impact.key === "sameSubjectSameDay" && impact.enabled && (
                <div className="pt-1.5 border-t border-black/8 flex flex-wrap items-center gap-3 text-[11px] text-[#374151]">
                  <label className="inline-flex items-center gap-1.5 font-medium">
                    <span>Máx. horas/día (bloques 1h):</span>
                    <select
                      value={rules.maxSameSubjectHoursPerDay}
                      onChange={(e) =>
                        onChangeRules({
                          ...rules,
                          maxSameSubjectHoursPerDay: Number(e.target.value),
                        })
                      }
                      className="rounded-md border border-black/15 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111318]"
                    >
                      <option value={1}>1 hora</option>
                      <option value={2}>2 horas</option>
                      <option value={3}>3 horas</option>
                      <option value={4}>4 horas</option>
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rules.preventRecessSplit}
                      onChange={(e) =>
                        onChangeRules({
                          ...rules,
                          preventRecessSplit: e.target.checked,
                        })
                      }
                      className="h-3.5 w-3.5 accent-[#0E4D64] rounded"
                    />
                    <span>Evitar corte por recreo</span>
                  </label>
                </div>
              )}

              {impact.key === "homeroomDaySeparation" && impact.enabled && (
                <div className="pt-1.5 border-t border-black/8 flex flex-col gap-1.5 text-[11px] text-[#374151]">
                  <label className="inline-flex items-start gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rules.allowHomeroomSameDayWhenMultiSubjectTP}
                      onChange={(e) =>
                        onChangeRules({
                          ...rules,
                          allowHomeroomSameDayWhenMultiSubjectTP:
                            e.target.checked,
                        })
                      }
                      className="mt-0.5 h-3.5 w-3.5 accent-[#0E4D64] rounded shrink-0"
                    />
                    <span>
                      Permitir en 3º y 4º Medio (especialidades) cuando el Profesor Jefe imparte 2 o más asignaturas al mismo curso
                    </span>
                  </label>
                  <label className="inline-flex items-start gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rules.allowHomeroomMorningRegularAfternoonJefatura}
                      onChange={(e) =>
                        onChangeRules({
                          ...rules,
                          allowHomeroomMorningRegularAfternoonJefatura:
                            e.target.checked,
                        })
                      }
                      className="mt-0.5 h-3.5 w-3.5 accent-[#0E4D64] rounded shrink-0"
                    />
                    <span>
                      Permitir como respaldo: asignatura en la mañana y Consejo/Orientación en la tarde
                    </span>
                  </label>
                </div>
              )}

              {impact.key === "specialtyContinuousRules" && impact.enabled && (
                <div className="pt-1.5 border-t border-black/8 flex flex-col gap-2 text-[11px] text-[#374151]">
                  <label className="inline-flex items-start gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rules.enforceSpecialtyTimeWindows}
                      onChange={(e) =>
                        onChangeRules({
                          ...rules,
                          enforceSpecialtyTimeWindows: e.target.checked,
                        })
                      }
                      className="mt-0.5 h-3.5 w-3.5 accent-[#0E4D64] rounded shrink-0"
                    />
                    <span>
                      Exigir franjas especiales (Baja Complejidad solo en la mañana; Remuneraciones solo lunes en la mañana)
                    </span>
                  </label>
                  <label className="inline-flex items-start gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rules.enforceInnovacionBreakSplitPattern}
                      onChange={(e) =>
                        onChangeRules({
                          ...rules,
                          enforceInnovacionBreakSplitPattern: e.target.checked,
                        })
                      }
                      className="mt-0.5 h-3.5 w-3.5 accent-[#0E4D64] rounded shrink-0"
                    />
                    <span>
                      Verificar patrón 2 h antes + 4 h después de recreo o almuerzo en Innovación y Cocina Internacional
                    </span>
                  </label>
                  <details className="rounded-lg bg-white/70 border border-black/8 px-2.5 py-1.5">
                    <summary className="cursor-pointer font-semibold text-[#0E4D64] select-none">
                      Ver las {SPECIALTY_CONTINUOUS_SUBJECT_CATALOG.length} asignaturas incluidas
                    </summary>
                    <div className="mt-2 space-y-1.5 text-[10.5px] leading-snug text-[#4B5563]">
                      <div>
                        <strong className="text-[#111318]">
                          Únicamente continuas (9):
                        </strong>{" "}
                        {SPECIALTY_CONTINUOUS_SUBJECT_CATALOG.filter(
                          (item) => item.variant === "continuous_only"
                        )
                          .map((item) => item.label)
                          .join(" · ")}
                      </div>
                      <div>
                        <strong className="text-[#111318]">
                          Con variante especial (3):
                        </strong>{" "}
                        Baja Complejidad (solo mañanas) · Cálculo de remuneración (solo lunes mañana) · Innovación y Cocina Internacional (continuas con corte 2 h + 4 h en recreo/almuerzo)
                      </div>
                      <div>
                        <strong className="text-[#111318]">
                          Flexibles en el mismo día (1):
                        </strong>{" "}
                        Medicina Tradicional Mapuche (omite máx. 2 h/día; permite 4 h juntas o repartidas el mismo día, ej. solo martes)
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {impact.key === "jefaturaPairRule" && (
                <div className="pt-1.5 border-t border-black/8 flex flex-wrap items-center gap-2 text-[11px] text-[#374151]">
                  <label className="flex flex-wrap items-center gap-1.5 font-medium w-full">
                    <span>Modalidad:</span>
                    <select
                      value={rules.jefaturaPairMode}
                      onChange={(e) =>
                        onChangeRules({
                          ...rules,
                          jefaturaPairMode: e.target.value as JefaturaPairMode,
                        })
                      }
                      className="flex-1 min-w-[200px] rounded-md border border-black/15 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111318]"
                    >
                      {JEFATURA_MODE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-start gap-2 rounded-xl bg-[#F9FAFB] border border-black/6 px-3 py-2 text-[11px] text-[#6B7280]">
        <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          <strong className="font-semibold text-[#374151]">
            Reglas estructurales siempre activas:
          </strong>{" "}
          un mismo docente no puede dictar dos cursos en el mismo bloque y no se asignan clases en bloques deshabilitados de la jornada.
        </span>
      </div>
    </section>
  );
}
