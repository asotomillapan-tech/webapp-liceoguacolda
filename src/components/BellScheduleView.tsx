import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Clock,
  Copy,
  Download,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  BlockKind,
  DAYS_OF_WEEK,
  DayBlockSchedule,
  DayOfWeek,
  SchoolData,
  TimeBlock,
} from "../types/schedule";
import {
  getAllBlocksSortedForDay,
  getBlockOrderForDay,
  getBlockScheduleForDay,
  getDayTimeSpan,
  getSortedBlocks,
  isBlockEnabledOnDay,
  parseTimeToMinutes,
  shiftTimeString,
  updateBlockDaySchedule,
} from "../utils/schedulerRules";
import {
  getBellScheduleExportFilename,
  parseBellScheduleImportJson,
  serializeBellScheduleBackup,
} from "../utils/bellScheduleBackup";

interface BellScheduleViewProps {
  data: SchoolData;
  onUpdateBlocks: (blocks: TimeBlock[]) => void;
}

const KIND_LABELS: Record<BlockKind, string> = {
  class: "Bloque de clase",
  break: "Recreo",
  lunch: "Almuerzo",
};

function isDayDifferentFromMonday(blocks: TimeBlock[], day: DayOfWeek): boolean {
  if (day === "lunes") return false;
  return blocks.some((block) => {
    const mon = getBlockScheduleForDay(block, "lunes");
    const cur = getBlockScheduleForDay(block, day);
    const monOrder = getBlockOrderForDay(block, "lunes");
    const curOrder = getBlockOrderForDay(block, day);
    return (
      mon.enabled !== cur.enabled ||
      mon.startTime !== cur.startTime ||
      mon.endTime !== cur.endTime ||
      monOrder !== curOrder
    );
  });
}

export function BellScheduleView({
  data,
  onUpdateBlocks,
}: BellScheduleViewProps) {
  const sortedGlobal = useMemo(() => getSortedBlocks(data.blocks), [data.blocks]);
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>("lunes");
  const sortedForSelectedDay = useMemo(
    () => getAllBlocksSortedForDay(sortedGlobal, selectedDay),
    [sortedGlobal, selectedDay]
  );
  const [copySourceDay, setCopySourceDay] = useState<DayOfWeek>("lunes");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmApplyWeek, setConfirmApplyWeek] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    filename: string;
    blocks: TimeBlock[];
    warnings: string[];
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [newLabel, setNewLabel] = useState("Bloque 6");
  const [newStart, setNewStart] = useState("15:05");
  const [newEnd, setNewEnd] = useState("16:25");
  const [newKind, setNewKind] = useState<BlockKind>("class");
  const [newPedHours, setNewPedHours] = useState(2);
  const [newOnlySelectedDay, setNewOnlySelectedDay] = useState(true);
  const [blockError, setBlockError] = useState<string | null>(null);

  const selectedDayInfo =
    DAYS_OF_WEEK.find((d) => d.id === selectedDay) ?? DAYS_OF_WEEK[0];

  const classBlocks = sortedGlobal.filter((b) => b.kind === "class");

  const daySpans = useMemo(
    () =>
      DAYS_OF_WEEK.map((d) => ({
        day: d,
        span: getDayTimeSpan(sortedGlobal, d.id),
        differsFromMonday: isDayDifferentFromMonday(sortedGlobal, d.id),
      })),
    [sortedGlobal]
  );

  const selectedSpan =
    daySpans.find((d) => d.day.id === selectedDay)?.span ?? null;

  const totalWeeklyPedHours = daySpans.reduce(
    (sum, d) => sum + (d.span?.pedagogicalHours ?? 0),
    0
  );

  const totalActiveClassSlotsInWeek = useMemo(() => {
    let count = 0;
    for (const day of DAYS_OF_WEEK) {
      for (const blk of classBlocks) {
        if (isBlockEnabledOnDay(blk, day.id)) count++;
      }
    }
    return count;
  }, [classBlocks]);

  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showInlineFeedback = (message: string) => {
    setFeedback(message);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null;
      setFeedback((prev) => (prev === message ? null : prev));
    }, 4000);
  };

  const updateBlockGlobal = (id: string, patch: Partial<TimeBlock>) => {
    const updated = sortedGlobal.map((b) =>
      b.id === id ? { ...b, ...patch } : b
    );
    onUpdateBlocks(updated);
  };

  const updateBlockForSelectedDay = (
    id: string,
    patch: Partial<DayBlockSchedule>
  ) => {
    const target = sortedGlobal.find((b) => b.id === id);
    if (!target) return;

    if (
      patch.enabled === false &&
      target.kind === "class" &&
      isBlockEnabledOnDay(target, selectedDay) &&
      totalActiveClassSlotsInWeek <= 1
    ) {
      setBlockError(
        "Debe mantenerse al menos un bloque lectivo activo en la semana."
      );
      return;
    }

    setBlockError(null);
    const updated = sortedGlobal.map((b) =>
      b.id === id ? updateBlockDaySchedule(b, selectedDay, patch) : b
    );
    onUpdateBlocks(updated);
  };

  const handleShiftSelectedDay = (deltaMinutes: number) => {
    const activeBlocks = sortedGlobal.filter((b) =>
      isBlockEnabledOnDay(b, selectedDay)
    );
    if (activeBlocks.length === 0) return;

    const shiftedMap = new Map<string, { startTime: string; endTime: string }>();
    for (const block of activeBlocks) {
      const sched = getBlockScheduleForDay(block, selectedDay);
      const nextStart = shiftTimeString(sched.startTime, deltaMinutes);
      const nextEnd = shiftTimeString(sched.endTime, deltaMinutes);
      if (!nextStart || !nextEnd) {
        setBlockError(
          "No es posible desplazar fuera del rango diario permitido (00:00 a 23:59)."
        );
        return;
      }
      const startMin = parseTimeToMinutes(nextStart);
      const endMin = parseTimeToMinutes(nextEnd);
      if (
        startMin === null ||
        endMin === null ||
        startMin < 6 * 60 ||
        endMin > 22 * 60 + 30
      ) {
        setBlockError(
          "El desplazamiento excede el rango escolar recomendado (06:00 a 22:30)."
        );
        return;
      }
      shiftedMap.set(block.id, { startTime: nextStart, endTime: nextEnd });
    }

    setBlockError(null);
    const updated = sortedGlobal.map((b) => {
      const shifted = shiftedMap.get(b.id);
      if (!shifted) return b;
      return updateBlockDaySchedule(b, selectedDay, {
        startTime: shifted.startTime,
        endTime: shifted.endTime,
      });
    });
    onUpdateBlocks(updated);
    const sign = deltaMinutes > 0 ? `+${deltaMinutes}` : `${deltaMinutes}`;
    showInlineFeedback(
      `Jornada del ${selectedDayInfo.label} desplazada ${sign} min.`
    );
  };

  const handleCopyFromDay = (sourceDay: DayOfWeek) => {
    if (sourceDay === selectedDay) return;
    const updated = sortedGlobal.map((b) => {
      const src = getBlockScheduleForDay(b, sourceDay);
      const srcOrder = getBlockOrderForDay(b, sourceDay);
      return updateBlockDaySchedule(b, selectedDay, {
        startTime: src.startTime,
        endTime: src.endTime,
        enabled: src.enabled,
        order: srcOrder,
      });
    });

    const remainingActiveClassSlots = DAYS_OF_WEEK.reduce(
      (sum, d) =>
        sum +
        updated.filter(
          (b) => b.kind === "class" && isBlockEnabledOnDay(b, d.id)
        ).length,
      0
    );
    if (remainingActiveClassSlots < 1) {
      setBlockError(
        "No se puede copiar porque dejaría la semana sin bloques lectivos activos."
      );
      return;
    }

    setBlockError(null);
    onUpdateBlocks(updated);
    const srcLabel =
      DAYS_OF_WEEK.find((d) => d.id === sourceDay)?.label ?? sourceDay;
    showInlineFeedback(
      `Jornada y orden de ${srcLabel} copiados al día ${selectedDayInfo.label}.`
    );
  };

  const handleApplySelectedDayToWeek = () => {
    const activeClassOnSelected = classBlocks.filter((b) =>
      isBlockEnabledOnDay(b, selectedDay)
    );
    if (activeClassOnSelected.length === 0) {
      setBlockError(
        `El día ${selectedDayInfo.label} no tiene bloques lectivos activos para aplicar a toda la semana.`
      );
      setConfirmApplyWeek(false);
      return;
    }

    setBlockError(null);
    const dayOrdered = getAllBlocksSortedForDay(sortedGlobal, selectedDay);
    const updated = dayOrdered.map((b, idx) => {
      const src = getBlockScheduleForDay(b, selectedDay);
      const newOrder = idx + 1;
      if (src.enabled) {
        const { daySchedules: _cleared, ...rest } = b;
        return {
          ...rest,
          order: newOrder,
          startTime: src.startTime,
          endTime: src.endTime,
        };
      }
      const allDisabled: Partial<Record<DayOfWeek, DayBlockSchedule>> = {};
      for (const d of DAYS_OF_WEEK) {
        allDisabled[d.id] = {
          startTime: src.startTime,
          endTime: src.endTime,
          enabled: false,
          order: newOrder,
        };
      }
      return {
        ...b,
        order: newOrder,
        startTime: src.startTime,
        endTime: src.endTime,
        daySchedules: allDisabled,
      };
    });
    setConfirmApplyWeek(false);
    onUpdateBlocks(updated);
    showInlineFeedback(
      `Jornada de ${selectedDayInfo.label} aplicada de Lunes a Viernes.`
    );
  };

  const handleExportSchedule = () => {
    setBlockError(null);
    const json = serializeBellScheduleBackup(data);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = getBellScheduleExportFilename(data.academicYear);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showInlineFeedback(
      `Jornada exportada (${sortedGlobal.length} bloques con horarios Lun–Vie).`
    );
  };

  const handleImportFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBlockError(null);
    setConfirmApplyWeek(false);
    try {
      const text = await file.text();
      const result = parseBellScheduleImportJson(text);
      if (!result.ok) {
        setPendingImport(null);
        setBlockError(result.error);
        return;
      }
      setPendingImport({
        filename: file.name,
        blocks: result.blocks,
        warnings: result.warnings,
      });
    } catch {
      setPendingImport(null);
      setBlockError("No se pudo leer el archivo seleccionado.");
    }
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    const count = pendingImport.blocks.length;
    onUpdateBlocks(pendingImport.blocks);
    setPendingImport(null);
    setBlockError(null);
    showInlineFeedback(
      `Jornada importada correctamente (${count} bloques aplicados).`
    );
  };

  const moveBlockForSelectedDay = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sortedForSelectedDay.length) return;
    const reordered = [...sortedForSelectedDay];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    const orderById = new Map(reordered.map((b, i) => [b.id, i + 1]));

    const updated = sortedGlobal.map((b) => {
      const nextOrder = orderById.get(b.id);
      if (nextOrder === undefined) return b;
      return updateBlockDaySchedule(b, selectedDay, { order: nextOrder });
    });
    onUpdateBlocks(updated);
  };

  const handleSortSelectedDayByTime = () => {
    const sortedByTime = [...sortedForSelectedDay].sort((a, b) => {
      const sa = getBlockScheduleForDay(a, selectedDay);
      const sb = getBlockScheduleForDay(b, selectedDay);
      if (sa.enabled !== sb.enabled) return sa.enabled ? -1 : 1;
      const ma = parseTimeToMinutes(sa.startTime) ?? 9999;
      const mb = parseTimeToMinutes(sb.startTime) ?? 9999;
      if (ma !== mb) return ma - mb;
      return (
        getBlockOrderForDay(a, selectedDay) -
        getBlockOrderForDay(b, selectedDay)
      );
    });
    const orderById = new Map(sortedByTime.map((b, i) => [b.id, i + 1]));
    const updated = sortedGlobal.map((b) =>
      updateBlockDaySchedule(b, selectedDay, {
        order: orderById.get(b.id) ?? getBlockOrderForDay(b, selectedDay),
      })
    );
    onUpdateBlocks(updated);
    showInlineFeedback(
      `Bloques del ${selectedDayInfo.label} ordenados cronológicamente.`
    );
  };

  const removeBlock = (id: string) => {
    const target = sortedGlobal.find((b) => b.id === id);
    if (target?.kind === "class" && classBlocks.length <= 1) {
      return;
    }
    const remaining = sortedGlobal.filter((b) => b.id !== id);
    const dayOrderMaps = new Map<DayOfWeek, Map<string, number>>();
    for (const d of DAYS_OF_WEEK) {
      const sortedDay = [...remaining].sort((a, b) => {
        const diff = getBlockOrderForDay(a, d.id) - getBlockOrderForDay(b, d.id);
        return diff !== 0 ? diff : a.order - b.order;
      });
      dayOrderMaps.set(
        d.id,
        new Map(sortedDay.map((b, i) => [b.id, i + 1]))
      );
    }

    const filtered = remaining.map((b, i) => {
      const nextDaySchedules: Partial<Record<DayOfWeek, DayBlockSchedule>> = {
        ...b.daySchedules,
      };
      for (const d of DAYS_OF_WEEK) {
        const existing = b.daySchedules?.[d.id];
        if (!existing) continue;
        const compacted = dayOrderMaps.get(d.id)?.get(b.id);
        if (compacted !== undefined) {
          nextDaySchedules[d.id] = { ...existing, order: compacted };
        }
      }
      return {
        ...b,
        order: i + 1,
        ...(b.daySchedules ? { daySchedules: nextDaySchedules } : {}),
      };
    });
    onUpdateBlocks(filtered);
  };

  const handleAddBlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim() || !newStart || !newEnd) {
      setBlockError("Completa el nombre, hora de inicio y hora de término.");
      return;
    }
    const startMin = parseTimeToMinutes(newStart);
    const endMin = parseTimeToMinutes(newEnd);
    if (startMin === null || endMin === null || startMin >= endMin) {
      setBlockError(
        "La hora de término debe ser posterior a la hora de inicio."
      );
      return;
    }
    setBlockError(null);

    const nextGlobalOrder = sortedGlobal.length + 1;
    const daySchedules: Partial<Record<DayOfWeek, DayBlockSchedule>> = {};
    for (const d of DAYS_OF_WEEK) {
      const nextDayOrder =
        sortedGlobal.reduce(
          (max, b) => Math.max(max, getBlockOrderForDay(b, d.id)),
          0
        ) + 1;
      daySchedules[d.id] = {
        startTime: newStart,
        endTime: newEnd,
        enabled: newOnlySelectedDay ? d.id === selectedDay : true,
        order: nextDayOrder,
      };
    }

    const block: TimeBlock = {
      id: `blk-${Date.now()}`,
      label: newLabel.trim(),
      startTime: newStart,
      endTime: newEnd,
      kind: newKind,
      pedagogicalHours: newKind === "class" ? Math.max(1, newPedHours) : 0,
      order: nextGlobalOrder,
      daySchedules,
    };
    onUpdateBlocks([...sortedGlobal, block]);
    setNewLabel(`Bloque ${classBlocks.length + 2}`);
    showInlineFeedback(
      newOnlySelectedDay
        ? `${block.label} agregado solo para el día ${selectedDayInfo.label}.`
        : `${block.label} agregado de Lunes a Viernes.`
    );
  };

  const otherDays = DAYS_OF_WEEK.filter((d) => d.id !== selectedDay);
  const effectiveCopySource =
    copySourceDay === selectedDay ? otherDays[0].id : copySourceDay;

  return (
    <div className="space-y-6">
      {/* Summary Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-bold text-[#111318]">
            Configuración de Jornada Escolar por Día (JEC)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Ajusta la hora de entrada, salida, bloques lectivos y pausas de forma independiente para cada día de la semana.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono tabular-nums">
          <span>
            {selectedDayInfo.label}:{" "}
            <strong className="text-[#111318]">
              {selectedSpan
                ? `${selectedSpan.startTime}–${selectedSpan.endTime}`
                : "Sin jornada"}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span>
            {selectedSpan?.pedagogicalHours ?? 0} hrs ped. ({selectedDayInfo.short})
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-semibold text-[#111318]">
            {totalWeeklyPedHours} hrs ped./semana
          </span>
        </div>
      </div>

      {/* Weekday Tabs with Entry/Exit Summary */}
      <div
        role="tablist"
        aria-label="Seleccionar día para configurar jornada"
        className="grid grid-cols-2 sm:grid-cols-5 gap-2.5"
      >
        {daySpans.map(({ day, span, differsFromMonday }) => {
          const active = selectedDay === day.id;
          return (
            <button
              key={day.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSelectedDay(day.id);
                setBlockError(null);
                setConfirmApplyWeek(false);
              }}
              className={`text-left rounded-2xl border px-3.5 py-3 transition-all ${
                active
                  ? "bg-[#111318] border-[#111318] text-white shadow-sm"
                  : "bg-white border-slate-200 text-[#111318] hover:border-slate-300 hover:bg-[#F6F7F9]"
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-bold">{day.label}</span>
                {differsFromMonday && (
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                      active
                        ? "bg-white/15 text-white"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    Distinto
                  </span>
                )}
              </div>
              <p
                className={`font-mono text-xs tabular-nums mt-1.5 ${
                  active ? "text-white/90" : "text-slate-700"
                }`}
              >
                {span ? `${span.startTime} – ${span.endTime}` : "Sin jornada"}
              </p>
              <p
                className={`text-[11px] tabular-nums mt-0.5 ${
                  active ? "text-white/65" : "text-slate-500"
                }`}
              >
                {span
                  ? `${span.classBlockCount} blq. · ${span.pedagogicalHours} hrs ped.`
                  : "0 bloques activos"}
              </p>
            </button>
          );
        })}
      </div>

      {/* Selected Day Actions Strip */}
      <div className="bg-[#F6F7F9] border border-black/6 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#111318]">
          <Clock className="h-4 w-4 text-[#6B7280] shrink-0" aria-hidden="true" />
          <span>
            Editando bloques del{" "}
            <strong className="font-bold">{selectedDayInfo.label}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl bg-white border border-black/8 overflow-hidden">
            <button
              type="button"
              onClick={() => handleShiftSelectedDay(-15)}
              aria-label={`Adelantar 15 minutos toda la jornada del ${selectedDayInfo.label}`}
              className="px-2.5 py-1.5 text-xs font-semibold text-[#111318] hover:bg-slate-100 transition-colors font-mono tabular-nums"
            >
              -15 min
            </button>
            <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
            <button
              type="button"
              onClick={() => handleShiftSelectedDay(15)}
              aria-label={`Retrasar 15 minutos toda la jornada del ${selectedDayInfo.label}`}
              className="px-2.5 py-1.5 text-xs font-semibold text-[#111318] hover:bg-slate-100 transition-colors font-mono tabular-nums"
            >
              +15 min
            </button>
          </div>

          <div className="inline-flex items-center gap-1.5 bg-white border border-black/8 rounded-xl px-2.5 py-1">
            <label
              htmlFor="copy-day-source"
              className="text-[11px] text-slate-500 whitespace-nowrap"
            >
              Copiar de:
            </label>
            <select
              id="copy-day-source"
              value={effectiveCopySource}
              onChange={(e) => setCopySourceDay(e.target.value as DayOfWeek)}
              className="bg-transparent text-xs font-semibold text-[#111318] focus:outline-none"
            >
              {otherDays.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleCopyFromDay(effectiveCopySource)}
              className="px-2 py-0.5 rounded-lg bg-[#F3F4F6] hover:bg-[#E5E7EB] text-[11px] font-semibold text-[#111318] transition-colors"
            >
              Copiar
            </button>
          </div>

          <button
            type="button"
            onClick={handleSortSelectedDayByTime}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-black/8 hover:bg-black/5 text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
          >
            <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ordenar por hora</span>
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFileChange}
            className="sr-only"
            aria-label="Seleccionar archivo JSON de jornada escolar"
          />

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-black/8 hover:bg-black/5 text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Importar jornada</span>
          </button>

          <button
            type="button"
            onClick={handleExportSchedule}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111318] hover:bg-[#262932] text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exportar jornada</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setConfirmApplyWeek((v) => !v);
              setPendingImport(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-black/8 hover:bg-black/5 text-xs font-medium text-slate-600 hover:text-[#111318] transition-colors whitespace-nowrap"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Copiar {selectedDayInfo.label} a toda la semana</span>
          </button>
        </div>
      </div>

      {/* Inline Confirmation: Apply Selected Day to Entire Week */}
      {confirmApplyWeek && (
        <div
          role="alertdialog"
          aria-label="Confirmar copia a toda la semana"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
        >
          <p className="leading-snug">
            ¿Reemplazar <strong>Lunes a Viernes</strong> con la jornada de{" "}
            <strong>
              {selectedDayInfo.label} ({selectedSpan?.classBlockCount ?? 0} blq.)
            </strong>
            ? Los demás días perderán sus horarios y bloques propios.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmApplyWeek(false)}
              className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100/60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleApplySelectedDayToWeek}
              className="px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold hover:bg-amber-800"
            >
              Sí, sobrescribir semana
            </button>
          </div>
        </div>
      )}

      {/* Inline Confirmation: Import Bell Schedule JSON */}
      {pendingImport && (
        <div
          role="alertdialog"
          aria-label="Confirmar importación de jornada escolar"
          className="rounded-2xl border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3.5 text-xs text-slate-800 space-y-2.5"
        >
          <p className="font-bold text-[#111318]">
            Confirmar importación desde{" "}
            <span className="font-mono text-[11px]">{pendingImport.filename}</span>
          </p>
          <p className="text-[11px] text-slate-600">
            Se reemplazarán los bloques actuales por{" "}
            <strong>
              {pendingImport.blocks.length} bloques (
              {pendingImport.blocks.filter((b) => b.kind === "class").length} de clase,{" "}
              {pendingImport.blocks.filter((b) => b.kind !== "class").length} pausas)
            </strong>{" "}
            conservando el horario y orden individual de cada día:
          </p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1 text-[11px] font-mono tabular-nums text-slate-600">
            {DAYS_OF_WEEK.map((d) => {
              const span = getDayTimeSpan(pendingImport.blocks, d.id);
              return (
                <li key={d.id}>
                  <strong className="font-sans text-[#111318]">{d.label}:</strong>{" "}
                  {span
                    ? `${span.startTime}–${span.endTime} (${span.classBlockCount} blq.)`
                    : "Sin jornada"}
                </li>
              );
            })}
          </ul>
          {pendingImport.warnings.length > 0 && (
            <ul className="list-disc pl-5 text-[11px] text-amber-800 space-y-0.5">
              {pendingImport.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPendingImport(null)}
              className="px-3 py-1.5 rounded-lg bg-white border border-black/10 text-[#374151] font-semibold hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              className="px-3 py-1.5 rounded-lg bg-[#111318] text-white font-semibold hover:bg-[#262932]"
            >
              Aplicar jornada importada
            </button>
          </div>
        </div>
      )}

      {/* Inline Feedback or Validation Error */}
      {feedback && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900"
        >
          <Check className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      )}

      {blockError && (
        <p
          role="alert"
          className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5"
        >
          {blockError}
        </p>
      )}

      {/* Blocks Table for Selected Day */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3 w-20">Orden</th>
                <th className="px-4 py-3 w-28">Activo ({selectedDayInfo.short})</th>
                <th className="px-4 py-3">Nombre del bloque</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Inicio ({selectedDayInfo.short})</th>
                <th className="px-4 py-3">Término ({selectedDayInfo.short})</th>
                <th className="px-4 py-3 w-24">Hrs Ped.</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {sortedForSelectedDay.map((block, index) => {
                const daySched = getBlockScheduleForDay(block, selectedDay);
                const startMin = parseTimeToMinutes(daySched.startTime);
                const endMin = parseTimeToMinutes(daySched.endTime);
                const invalidRange =
                  daySched.enabled &&
                  (startMin === null || endMin === null || startMin >= endMin);
                const isLastActiveClass =
                  block.kind === "class" &&
                  daySched.enabled &&
                  totalActiveClassSlotsInWeek <= 1;

                return (
                  <tr
                    key={block.id}
                    className={
                      !daySched.enabled
                        ? "bg-slate-50/90 opacity-65"
                        : block.kind !== "class"
                          ? "bg-slate-50/50"
                          : "hover:bg-slate-50/50"
                    }
                  >
                    <td className="px-4 py-2.5">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => moveBlockForSelectedDay(index, -1)}
                          aria-label={`Subir ${block.label} el ${selectedDayInfo.label}`}
                          className="p-1 rounded text-slate-500 hover:bg-slate-200/70 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === sortedForSelectedDay.length - 1}
                          onClick={() => moveBlockForSelectedDay(index, 1)}
                          aria-label={`Bajar ${block.label} el ${selectedDayInfo.label}`}
                          className="p-1 rounded text-slate-500 hover:bg-slate-200/70 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={daySched.enabled}
                          disabled={isLastActiveClass}
                          onChange={(e) =>
                            updateBlockForSelectedDay(block.id, {
                              enabled: e.target.checked,
                            })
                          }
                          aria-label={`Habilitar ${block.label} el ${selectedDayInfo.label}`}
                          className="h-4 w-4 rounded border-slate-300 text-[#111318] focus:ring-[#111318] disabled:opacity-40"
                        />
                        <span
                          className={`text-[11px] font-semibold ${
                            daySched.enabled ? "text-emerald-700" : "text-slate-400"
                          }`}
                        >
                          {daySched.enabled ? "Activo" : "Libre"}
                        </span>
                      </label>
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="text"
                        aria-label={`Nombre de ${block.label}`}
                        value={block.label}
                        onChange={(e) =>
                          updateBlockGlobal(block.id, { label: e.target.value })
                        }
                        className="w-40 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        aria-label={`Tipo de ${block.label}`}
                        value={block.kind}
                        onChange={(e) => {
                          const kind = e.target.value as BlockKind;
                          updateBlockGlobal(block.id, {
                            kind,
                            pedagogicalHours:
                              kind === "class"
                                ? Math.max(1, block.pedagogicalHours || 2)
                                : 0,
                          });
                        }}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800"
                      >
                        {(Object.keys(KIND_LABELS) as BlockKind[]).map((k) => (
                          <option key={k} value={k}>
                            {KIND_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="time"
                        disabled={!daySched.enabled}
                        aria-label={`Hora de inicio de ${block.label} el ${selectedDayInfo.label}`}
                        value={daySched.startTime}
                        onChange={(e) =>
                          updateBlockForSelectedDay(block.id, {
                            startTime: e.target.value,
                          })
                        }
                        className={`rounded border px-2 py-1 text-xs font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-400 ${
                          invalidRange
                            ? "border-amber-400 bg-amber-50 text-amber-900"
                            : "border-slate-300 bg-white text-slate-900"
                        }`}
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          disabled={!daySched.enabled}
                          aria-label={`Hora de término de ${block.label} el ${selectedDayInfo.label}`}
                          value={daySched.endTime}
                          onChange={(e) =>
                            updateBlockForSelectedDay(block.id, {
                              endTime: e.target.value,
                            })
                          }
                          className={`rounded border px-2 py-1 text-xs font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-400 ${
                            invalidRange
                              ? "border-amber-400 bg-amber-50 text-amber-900"
                              : "border-slate-300 bg-white text-slate-900"
                          }`}
                        />
                        {invalidRange && (
                          <span className="text-[10px] font-semibold text-amber-700 whitespace-nowrap">
                            Revisar rango
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      {block.kind === "class" ? (
                        <input
                          type="number"
                          min={1}
                          max={4}
                          aria-label={`Horas pedagógicas de ${block.label}`}
                          value={block.pedagogicalHours}
                          onChange={(e) =>
                            updateBlockGlobal(block.id, {
                              pedagogicalHours: Math.max(
                                1,
                                Number(e.target.value) || 1
                              ),
                            })
                          }
                          className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono tabular-nums text-slate-900"
                        />
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={
                          block.kind === "class" && classBlocks.length <= 1
                        }
                        onClick={() => removeBlock(block.id)}
                        aria-label={
                          block.kind === "class" && classBlocks.length <= 1
                            ? "Debe mantenerse al menos un bloque de clase"
                            : `Eliminar ${block.label}`
                        }
                        title={
                          block.kind === "class" && classBlocks.length <= 1
                            ? "Debe mantenerse al menos un bloque de clase"
                            : undefined
                        }
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md disabled:opacity-30 disabled:pointer-events-none"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 text-[11px] text-slate-500">
          El orden, estado activo y horas de inicio/término se guardan de forma independiente para{" "}
          <strong className="text-slate-700">{selectedDayInfo.label}</strong> y no modifican el resto de la semana. Al desactivar un bloque de clase en un día, solo se liberan las clases de ese día.
        </div>
      </div>

      {/* Add New Time Block */}
      <form
        onSubmit={handleAddBlock}
        className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#111318]">
            Agregar bloque horario o pausa
          </h3>
          <div className="inline-flex items-center p-1 rounded-xl bg-[#F3F4F6] text-[11px]">
            <button
              type="button"
              onClick={() => setNewOnlySelectedDay(true)}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                newOnlySelectedDay
                  ? "bg-white text-[#111318] shadow-xs"
                  : "text-[#6B7280] hover:text-[#111318]"
              }`}
            >
              Solo {selectedDayInfo.label}
            </button>
            <button
              type="button"
              onClick={() => setNewOnlySelectedDay(false)}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                !newOnlySelectedDay
                  ? "bg-white text-[#111318] shadow-xs"
                  : "text-[#6B7280] hover:text-[#111318]"
              }`}
            >
              Toda la semana
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
          <div>
            <label
              htmlFor="new-blk-label"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Nombre
            </label>
            <input
              id="new-blk-label"
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>
          <div>
            <label
              htmlFor="new-blk-kind"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Tipo
            </label>
            <select
              id="new-blk-kind"
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as BlockKind)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              <option value="class">Bloque de clase</option>
              <option value="break">Recreo</option>
              <option value="lunch">Almuerzo</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="new-blk-start"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Inicio
            </label>
            <input
              id="new-blk-start"
              type="time"
              value={newStart}
              onChange={(e) => setNewStart(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label
              htmlFor="new-blk-end"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Término
            </label>
            <input
              id="new-blk-end"
              type="time"
              value={newEnd}
              onChange={(e) => setNewEnd(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label
              htmlFor="new-blk-hrs"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Hrs Ped.
            </label>
            <input
              id="new-blk-hrs"
              type="number"
              min={1}
              max={4}
              disabled={newKind !== "class"}
              value={newKind === "class" ? newPedHours : 0}
              onChange={(e) =>
                setNewPedHours(Math.max(1, Number(e.target.value) || 1))
              }
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums disabled:bg-slate-100"
            />
          </div>
          <div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#111318] rounded-xl hover:bg-[#262932]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Agregar</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
