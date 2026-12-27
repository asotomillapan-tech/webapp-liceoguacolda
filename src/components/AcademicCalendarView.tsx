import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Plus,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import {
  ACADEMIC_EVENT_KIND_LABELS,
  AcademicCalendarEvent,
  AcademicCalendarEventKind,
  AcademicCalendarSettings,
} from "../types/schedule";
import {
  createAcademicCalendarEventApi,
  deleteAcademicCalendarEventApi,
  saveAcademicCalendarSettingsApi,
  updateAcademicCalendarEventApi,
} from "../utils/api";
import {
  formatMonthLabelEs,
  formatShortDateEs,
  getLocalChileTodayIso,
  shiftMonthIso,
} from "../utils/attendanceRules";

interface AcademicCalendarViewProps {
  settings: AcademicCalendarSettings;
  events: AcademicCalendarEvent[];
  canEdit: boolean;
  todayIso?: string;
  onCalendarChanged: (next: {
    settings: AcademicCalendarSettings;
    events: AcademicCalendarEvent[];
  }) => void;
  onNotify: (msg: string) => void;
}

type EventFilter = "todos" | AcademicCalendarEventKind;

const KIND_STYLE: Record<
  AcademicCalendarEventKind,
  { cellBg: string; text: string; shortLabel: string }
> = {
  sin_clases: {
    cellBg: "bg-[#FDF2F2] border-[#FECACA]",
    text: "text-[#991B1B]",
    shortLabel: "Sin clases",
  },
  cambio_actividades: {
    cellBg: "bg-[#FEF9E7] border-[#F3DF9A]",
    text: "text-[#92400E]",
    shortLabel: "Cambio act.",
  },
  hito: {
    cellBg: "bg-[#EFF8FF] border-[#BFE0FB]",
    text: "text-[#1E40AF]",
    shortLabel: "Hito",
  },
  reunion: {
    cellBg: "bg-[#F5F3FF] border-[#DDD6FE]",
    text: "text-[#5B21B6]",
    shortLabel: "Reunión",
  },
};

const WEEKDAY_HEADERS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function buildMonthGrid(monthIso: string): Array<{
  dateIso: string;
  dayNumber: number;
  inMonth: boolean;
  isWeekend: boolean;
}> {
  const [y, m] = monthIso.split("-").map(Number);
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const firstDow = firstDay.getUTCDay(); // 0=Sun..6=Sat
  const offset = firstDow === 0 ? 6 : firstDow - 1; // Monday-first offset
  const startGrid = new Date(Date.UTC(y, m - 1, 1 - offset));

  const cells: Array<{
    dateIso: string;
    dayNumber: number;
    inMonth: boolean;
    isWeekend: boolean;
  }> = [];

  for (let i = 0; i < 42; i++) {
    const dt = new Date(startGrid.getTime() + i * 86_400_000);
    const yr = dt.getUTCFullYear();
    const mo = dt.getUTCMonth() + 1;
    const da = dt.getUTCDate();
    const dow = dt.getUTCDay();
    const iso = `${yr}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}`;
    cells.push({
      dateIso: iso,
      dayNumber: da,
      inMonth: yr === y && mo === m,
      isWeekend: dow === 0 || dow === 6,
    });
  }
  return cells;
}

function countEffectiveSchoolDays(
  startDate: string,
  endDate: string,
  events: AcademicCalendarEvent[]
): number {
  if (!startDate || !endDate || startDate > endDate) return 0;
  const noClassDays = new Set<string>();
  for (const ev of events) {
    if (ev.kind !== "sin_clases") continue;
    const [sy, sm, sd] = ev.startDate.split("-").map(Number);
    const [ey, em, ed] = ev.endDate.split("-").map(Number);
    const cur = new Date(Date.UTC(sy, sm - 1, sd));
    const end = new Date(Date.UTC(ey, em - 1, ed));
    while (cur <= end) {
      noClassDays.add(cur.toISOString().slice(0, 10));
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  }
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  let count = 0;
  let guard = 0;
  while (cur <= end && guard < 400) {
    const dow = cur.getUTCDay();
    const iso = cur.toISOString().slice(0, 10);
    if (dow >= 1 && dow <= 5 && !noClassDays.has(iso)) {
      count += 1;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard += 1;
  }
  return count;
}

function formatDateRangeEs(startDate: string, endDate: string): string {
  if (startDate === endDate) return formatShortDateEs(startDate);
  return `${formatShortDateEs(startDate)} – ${formatShortDateEs(endDate)}`;
}

export function AcademicCalendarView({
  settings,
  events,
  canEdit,
  todayIso,
  onCalendarChanged,
  onNotify,
}: AcademicCalendarViewProps) {
  const [searchParams] = useSearchParams();
  const requestedDate = searchParams.get("date");
  const validRequestedDate =
    requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
      ? requestedDate
      : null;

  const effectiveToday = todayIso || getLocalChileTodayIso();
  const initialDate = validRequestedDate || effectiveToday;
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    initialDate.slice(0, 7)
  );
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [filterKind, setFilterKind] = useState<EventFilter>("todos");

  useEffect(() => {
    if (!validRequestedDate) return;
    setSelectedDate(validRequestedDate);
    setSelectedMonth(validRequestedDate.slice(0, 7));
  }, [validRequestedDate]);

  // Settings editor modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [startDateInput, setStartDateInput] = useState(settings.startDate);
  const [endDateInput, setEndDateInput] = useState(settings.endDate);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Event editor modal
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AcademicCalendarEvent | null>(
    null
  );
  const [evStartDate, setEvStartDate] = useState(effectiveToday);
  const [evEndDate, setEvEndDate] = useState(effectiveToday);
  const [evKind, setEvKind] = useState<AcademicCalendarEventKind>("sin_clases");
  const [evTitle, setEvTitle] = useState("");
  const [evDescription, setEvDescription] = useState("");
  const [evNotifyAll, setEvNotifyAll] = useState(true);
  const [savingEvent, setSavingEvent] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);

  const monthCells = useMemo(
    () => buildMonthGrid(selectedMonth),
    [selectedMonth]
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, AcademicCalendarEvent[]>();
    for (const ev of events) {
      const [sy, sm, sd] = ev.startDate.split("-").map(Number);
      const [ey, em, ed] = ev.endDate.split("-").map(Number);
      const cur = new Date(Date.UTC(sy, sm - 1, sd));
      const end = new Date(Date.UTC(ey, em - 1, ed));
      let guard = 0;
      while (cur <= end && guard < 120) {
        const iso = cur.toISOString().slice(0, 10);
        const list = map.get(iso) ?? [];
        list.push(ev);
        map.set(iso, list);
        cur.setUTCDate(cur.getUTCDate() + 1);
        guard += 1;
      }
    }
    return map;
  }, [events]);

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedDate) ?? [],
    [eventsByDate, selectedDate]
  );

  const effectiveSchoolDays = useMemo(
    () => countEffectiveSchoolDays(settings.startDate, settings.endDate, events),
    [settings.startDate, settings.endDate, events]
  );

  const filteredEvents = useMemo(() => {
    const list =
      filterKind === "todos"
        ? events
        : events.filter((e) => e.kind === filterKind);
    return [...list].sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [events, filterKind]);

  const noClassCount = useMemo(
    () => events.filter((e) => e.kind === "sin_clases").length,
    [events]
  );
  const activityChangeCount = useMemo(
    () => events.filter((e) => e.kind === "cambio_actividades").length,
    [events]
  );

  const openSettingsEditor = () => {
    setStartDateInput(settings.startDate);
    setEndDateInput(settings.endDate);
    setSettingsError(null);
    setSettingsOpen(true);
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsError(null);
    if (!startDateInput || !endDateInput || startDateInput >= endDateInput) {
      setSettingsError(
        "El día de ingreso debe ser anterior al día de término del año escolar."
      );
      return;
    }
    setSavingSettings(true);
    try {
      const updated = await saveAcademicCalendarSettingsApi({
        academicYear: settings.academicYear,
        startDate: startDateInput,
        endDate: endDateInput,
      });
      onCalendarChanged({ settings: updated, events });
      setSettingsOpen(false);
      onNotify("Fechas de ingreso y término del año escolar actualizadas.");
    } catch (err) {
      setSettingsError(
        err instanceof Error
          ? err.message
          : "No se pudieron guardar las fechas del año escolar."
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const openCreateEventModal = (dateIso?: string) => {
    const target = dateIso || selectedDate || effectiveToday;
    setEditingEvent(null);
    setEvStartDate(target);
    setEvEndDate(target);
    setEvKind("sin_clases");
    setEvTitle("");
    setEvDescription("");
    setEvNotifyAll(true);
    setEventError(null);
    setEventModalOpen(true);
  };

  const openEditEventModal = (ev: AcademicCalendarEvent) => {
    setEditingEvent(ev);
    setEvStartDate(ev.startDate);
    setEvEndDate(ev.endDate);
    setEvKind(ev.kind);
    setEvTitle(ev.title);
    setEvDescription(ev.description);
    setEvNotifyAll(ev.notifyAll);
    setEventError(null);
    setEventModalOpen(true);
  };

  const handleSaveEvent = async (e: FormEvent) => {
    e.preventDefault();
    setEventError(null);
    const cleanTitle = evTitle.trim();
    if (cleanTitle.length < 2) {
      setEventError("Ingresa un título para el evento.");
      return;
    }
    const finalEnd = evEndDate && evEndDate >= evStartDate ? evEndDate : evStartDate;
    setSavingEvent(true);
    try {
      if (editingEvent) {
        const updated = await updateAcademicCalendarEventApi(editingEvent.id, {
          startDate: evStartDate,
          endDate: finalEnd,
          kind: evKind,
          title: cleanTitle,
          description: evDescription.trim(),
          notifyAll: evNotifyAll,
        });
        onCalendarChanged({
          settings,
          events: events.map((x) => (x.id === updated.id ? updated : x)),
        });
        onNotify("Evento del calendario actualizado.");
      } else {
        const created = await createAcademicCalendarEventApi({
          academicYear: settings.academicYear,
          startDate: evStartDate,
          endDate: finalEnd,
          kind: evKind,
          title: cleanTitle,
          description: evDescription.trim(),
          notifyAll: evNotifyAll,
        });
        onCalendarChanged({
          settings,
          events: [...events.filter((x) => x.id !== created.id), created],
        });
        onNotify("Evento agregado al calendario académico.");
      }
      setEventModalOpen(false);
    } catch (err) {
      setEventError(
        err instanceof Error ? err.message : "No se pudo guardar el evento."
      );
    } finally {
      setSavingEvent(false);
    }
  };

  const handleDeleteEvent = async (ev: AcademicCalendarEvent) => {
    const prev = events;
    onCalendarChanged({
      settings,
      events: events.filter((x) => x.id !== ev.id),
    });
    try {
      await deleteAcademicCalendarEventApi(ev.id);
      onNotify(`Evento "${ev.title}" eliminado del calendario.`);
    } catch (err) {
      onCalendarChanged({ settings, events: prev });
      onNotify(
        err instanceof Error ? err.message : "No se pudo eliminar el evento."
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Academic Year Summary & Admin Actions */}
      <section className="rounded-[24px] bg-white border border-black/8 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#111318]">
              Calendario Escolar {settings.academicYear}
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Fechas oficiales de ingreso, término, días sin clases y cambios de actividades
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={openSettingsEditor}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
              >
                <Settings2 className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                <span>Fechas del año</span>
              </button>
              <button
                type="button"
                onClick={() => openCreateEventModal()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Agregar evento</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-2xl bg-[#F6F7F9] px-4 py-3">
            <p className="text-[11px] font-medium text-[#6B7280]">Ingreso año escolar</p>
            <p className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#15803D] mt-1">
              {formatShortDateEs(settings.startDate)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F7F9] px-4 py-3">
            <p className="text-[11px] font-medium text-[#6B7280]">Término año escolar</p>
            <p className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#A5000E] mt-1">
              {formatShortDateEs(settings.endDate)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F7F9] px-4 py-3">
            <p className="text-[11px] font-medium text-[#6B7280]">Días de clases efectivos</p>
            <p className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#111318] mt-1">
              {effectiveSchoolDays} días
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F7F9] px-4 py-3">
            <p className="text-[11px] font-medium text-[#6B7280]">Fechas especiales</p>
            <p className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#111318] mt-1">
              {noClassCount} sin clases · {activityChangeCount} cambios
            </p>
          </div>
        </div>
      </section>

      {/* Main Split: Interactive Monthly Grid + Selected Day & Agenda */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Monthly Calendar */}
        <section className="lg:col-span-7 rounded-[24px] bg-white border border-black/8 overflow-hidden">
          <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between gap-3">
            <div className="inline-flex items-center rounded-xl bg-[#F6F7F9] border border-black/8 overflow-hidden">
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthIso(m, -1))}
                aria-label="Mes anterior"
                className="h-9 w-9 flex items-center justify-center text-[#4B5563] hover:bg-black/5"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="px-3 text-xs sm:text-sm font-bold text-[#111318] min-w-[136px] text-center">
                {formatMonthLabelEs(selectedMonth)}
              </span>
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthIso(m, 1))}
                aria-label="Mes siguiente"
                className="h-9 w-9 flex items-center justify-center text-[#4B5563] hover:bg-black/5"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedMonth(effectiveToday.slice(0, 7));
                setSelectedDate(effectiveToday);
              }}
              className="min-h-[36px] px-3 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] whitespace-nowrap"
            >
              Hoy
            </button>
          </div>

          <div className="p-3 sm:p-4">
            <div className="grid grid-cols-7 gap-1 mb-1.5">
              {WEEKDAY_HEADERS.map((label) => (
                <div
                  key={label}
                  className="text-center text-[11px] font-semibold text-[#6B7280] py-1"
                >
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {monthCells.map((cell) => {
                const dayEvents = eventsByDate.get(cell.dateIso) ?? [];
                const isToday = cell.dateIso === effectiveToday;
                const isSelected = cell.dateIso === selectedDate;
                const isStart = cell.dateIso === settings.startDate;
                const isEnd = cell.dateIso === settings.endDate;
                const isOutsideYear =
                  cell.dateIso < settings.startDate ||
                  cell.dateIso > settings.endDate;
                const primaryEv = dayEvents[0];
                const style = primaryEv ? KIND_STYLE[primaryEv.kind] : null;

                return (
                  <button
                    key={cell.dateIso}
                    type="button"
                    onClick={() => setSelectedDate(cell.dateIso)}
                    className={`min-h-[60px] sm:min-h-[72px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition-colors ${
                      isSelected
                        ? "border-[#111318] ring-1 ring-[#111318]"
                        : style
                          ? style.cellBg
                          : isStart
                            ? "bg-[#ECFDF5] border-[#86EFAC]"
                            : isEnd
                              ? "bg-[#FDF2F2] border-[#FCA5A5]"
                              : "border-black/6 hover:bg-[#F9FAFB]"
                    } ${!cell.inMonth ? "opacity-40" : isOutsideYear && !primaryEv ? "bg-[#F9FAFB]/70 text-[#9CA3AF]" : ""}`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`font-mono tabular-nums text-xs font-bold leading-none ${
                          isToday
                            ? "bg-[#111318] text-white px-1.5 py-0.5 rounded-md"
                            : cell.isWeekend
                              ? "text-[#9CA3AF]"
                              : "text-[#111318]"
                        }`}
                      >
                        {cell.dayNumber}
                      </span>
                      {dayEvents.length > 1 && (
                        <span className="font-mono text-[10px] font-bold text-[#6B7280]">
                          +{dayEvents.length - 1}
                        </span>
                      )}
                    </div>

                    <div className="space-y-0.5 overflow-hidden">
                      {isStart && (
                        <p className="text-[10px] font-bold text-[#15803D] truncate leading-tight">
                          Ingreso
                        </p>
                      )}
                      {isEnd && (
                        <p className="text-[10px] font-bold text-[#A5000E] truncate leading-tight">
                          Término
                        </p>
                      )}
                      {primaryEv && style && (
                        <p
                          className={`text-[10px] font-semibold truncate leading-tight ${style.text}`}
                        >
                          {primaryEv.title}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Clean unboxed legend */}
            <div className="mt-4 pt-3 border-t border-black/6 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6B7280]">
              <span className="font-semibold text-[#15803D]">Ingreso año</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#991B1B]">Sin clases / Feriado</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#92400E]">Cambio de actividades</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#1E40AF]">Hito / Reunión</span>
            </div>
          </div>
        </section>

        {/* Right Column: Selected Day Detail + Full Agenda */}
        <div className="lg:col-span-5 space-y-5">
          {/* Selected Day Card */}
          <section className="rounded-[24px] bg-white border border-black/8 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-[#6B7280]">
                  Día seleccionado
                </p>
                <h3 className="font-display text-base font-bold text-[#111318]">
                  {formatShortDateEs(selectedDate)}
                </h3>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openCreateEventModal(selectedDate)}
                  className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-xl bg-[#111318] hover:bg-[#262932] text-white text-xs font-semibold whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Registrar en este día</span>
                </button>
              )}
            </div>

            {selectedDate === settings.startDate && (
              <p className="text-xs font-semibold text-[#15803D] bg-[#ECFDF5] border border-[#BBF7D0] rounded-xl px-3.5 py-2.5">
                Día oficial de ingreso al año escolar {settings.academicYear}.
              </p>
            )}
            {selectedDate === settings.endDate && (
              <p className="text-xs font-semibold text-[#991B1B] bg-[#FDF2F2] border border-[#FECACA] rounded-xl px-3.5 py-2.5">
                Día oficial de término del año escolar {settings.academicYear}.
              </p>
            )}

            {selectedDayEvents.length === 0 ? (
              <p className="text-xs text-[#6B7280]">
                {selectedDate < settings.startDate || selectedDate > settings.endDate
                  ? "Fecha fuera del período lectivo configurado."
                  : "Jornada escolar regular sin modificaciones registradas."}
              </p>
            ) : (
              <div className="space-y-2.5">
                {selectedDayEvents.map((ev) => {
                  const st = KIND_STYLE[ev.kind];
                  return (
                    <div
                      key={ev.id}
                      className={`rounded-2xl border p-3.5 space-y-1.5 ${st.cellBg}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className={`text-[11px] font-semibold ${st.text}`}>
                            {ACADEMIC_EVENT_KIND_LABELS[ev.kind]} ·{" "}
                            <span className="font-mono tabular-nums">
                              {formatDateRangeEs(ev.startDate, ev.endDate)}
                            </span>
                          </p>
                          <p className="text-sm font-bold text-[#111318] mt-0.5">
                            {ev.title}
                          </p>
                        </div>
                        {canEdit && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditEventModal(ev)}
                              aria-label={`Editar ${ev.title}`}
                              className="p-1.5 rounded-lg text-[#4B5563] hover:bg-white/70"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteEvent(ev)}
                              aria-label={`Eliminar ${ev.title}`}
                              className="p-1.5 rounded-lg text-[#4B5563] hover:text-[#A5000E] hover:bg-white/70"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                      {ev.description && (
                        <p className="text-xs text-[#374151] leading-relaxed">
                          {ev.description}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Agenda List with Interactive Filter Tabs */}
          <section className="rounded-[24px] bg-white border border-black/8 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[#111318]">
                Agenda del año escolar
              </h3>
              <span className="font-mono tabular-nums text-xs text-[#6B7280]">
                {filteredEvents.length} evento{filteredEvents.length === 1 ? "" : "s"}
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Filtrar eventos del calendario"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] overflow-x-auto max-w-full"
            >
              {(
                [
                  { id: "todos", label: "Todos" },
                  { id: "sin_clases", label: "Sin clases" },
                  { id: "cambio_actividades", label: "Cambio act." },
                  { id: "hito", label: "Hitos" },
                  { id: "reunion", label: "Reuniones" },
                ] as const
              ).map((tab) => {
                const active = filterKind === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilterKind(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? "bg-white text-[#111318] shadow-xs"
                        : "text-[#6B7280] hover:text-[#111318]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {filteredEvents.length === 0 ? (
              <div className="rounded-2xl bg-[#F6F7F9] border border-dashed border-black/10 px-4 py-7 text-center space-y-2">
                <CalendarDays className="h-6 w-6 mx-auto text-[#9CA3AF]" aria-hidden="true" />
                <p className="text-xs text-[#6B7280]">
                  No hay eventos registrados en esta categoría.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/6 max-h-[380px] overflow-y-auto pr-1">
                {filteredEvents.map((ev) => {
                  const st = KIND_STYLE[ev.kind];
                  return (
                    <div
                      key={ev.id}
                      className="py-3 flex items-start justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMonth(ev.startDate.slice(0, 7));
                          setSelectedDate(ev.startDate);
                        }}
                        className="text-left min-w-0 flex-1 hover:opacity-80 transition-opacity"
                      >
                        <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#6B7280]">
                          <span className="font-mono tabular-nums font-semibold text-[#111318]">
                            {formatDateRangeEs(ev.startDate, ev.endDate)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold ${st.text}`}>
                            {ACADEMIC_EVENT_KIND_LABELS[ev.kind]}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-[#111318] mt-0.5 truncate">
                          {ev.title}
                        </p>
                        {ev.description && (
                          <p className="text-[11px] text-[#6B7280] line-clamp-2 mt-0.5">
                            {ev.description}
                          </p>
                        )}
                      </button>

                      {canEdit && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditEventModal(ev)}
                            aria-label={`Editar ${ev.title}`}
                            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111318] hover:bg-[#F3F4F6]"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteEvent(ev)}
                            aria-label={`Eliminar ${ev.title}`}
                            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#A5000E] hover:bg-[#FDF2F2]"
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
        </div>
      </div>

      {/* Modal: Admin Configure School Year Start & End */}
      {settingsOpen && canEdit && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cal-settings-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleSaveSettings}
            className="w-full max-w-md rounded-2xl bg-white border border-black/8 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
              <h3 id="cal-settings-title" className="font-display text-base font-bold text-[#111318]">
                Fechas del Año Escolar {settings.academicYear}
              </h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {settingsError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-3.5 py-2.5 text-[#991B1B] font-medium flex items-center gap-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{settingsError}</span>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="cal-start-date" className="font-semibold text-[#111318] block">
                  Día de ingreso al año escolar
                </label>
                <input
                  id="cal-start-date"
                  type="date"
                  required
                  value={startDateInput}
                  onChange={(e) => setStartDateInput(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="cal-end-date" className="font-semibold text-[#111318] block">
                  Día de término del año escolar
                </label>
                <input
                  id="cal-end-date"
                  type="date"
                  required
                  value={endDateInput}
                  onChange={(e) => setEndDateInput(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#F6F7F9] border-t border-black/8 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[38px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-white text-xs font-semibold disabled:opacity-60"
              >
                {savingSettings ? "Guardando..." : "Guardar fechas"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Admin Create / Edit Calendar Event */}
      {eventModalOpen && canEdit && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cal-event-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEventModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleSaveEvent}
            className="w-full max-w-md rounded-2xl bg-white border border-black/8 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
              <h3 id="cal-event-title" className="font-display text-base font-bold text-[#111318]">
                {editingEvent ? "Modificar evento del calendario" : "Nuevo evento escolar"}
              </h3>
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {eventError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-3.5 py-2.5 text-[#991B1B] font-medium flex items-center gap-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{eventError}</span>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="ev-kind" className="font-semibold text-[#111318] block">
                  Tipo de jornada / evento
                </label>
                <select
                  id="ev-kind"
                  value={evKind}
                  onChange={(e) => setEvKind(e.target.value as AcademicCalendarEventKind)}
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs font-medium text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                >
                  {(
                    Object.keys(ACADEMIC_EVENT_KIND_LABELS) as AcademicCalendarEventKind[]
                  ).map((k) => (
                    <option key={k} value={k}>
                      {ACADEMIC_EVENT_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="ev-start" className="font-semibold text-[#111318] block">
                    Fecha inicio
                  </label>
                  <input
                    id="ev-start"
                    type="date"
                    required
                    value={evStartDate}
                    onChange={(e) => {
                      setEvStartDate(e.target.value);
                      if (!evEndDate || evEndDate < e.target.value) {
                        setEvEndDate(e.target.value);
                      }
                    }}
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="ev-end" className="font-semibold text-[#111318] block">
                    Fecha término
                  </label>
                  <input
                    id="ev-end"
                    type="date"
                    required
                    min={evStartDate}
                    value={evEndDate}
                    onChange={(e) => setEvEndDate(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="ev-title" className="font-semibold text-[#111318] block">
                  Título
                </label>
                <input
                  id="ev-title"
                  type="text"
                  required
                  maxLength={140}
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder="Ej: Vacaciones de Invierno, Cambio de actividades Wiñol Tripantu..."
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="ev-desc" className="font-semibold text-[#111318] block">
                  Observaciones (opcional)
                </label>
                <textarea
                  id="ev-desc"
                  rows={3}
                  maxLength={1000}
                  value={evDescription}
                  onChange={(e) => setEvDescription(e.target.value)}
                  placeholder="Detalle de horarios especiales, actividades o indicaciones..."
                  className="w-full rounded-xl bg-[#F6F7F9] border border-black/10 p-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none resize-none"
                />
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-[#374151]">
                <input
                  type="checkbox"
                  checked={evNotifyAll}
                  onChange={(e) => setEvNotifyAll(e.target.checked)}
                  className="h-4 w-4 accent-[#A5000E]"
                />
                <span>Activar alerta automática para todos los roles al acercarse la fecha</span>
              </label>
            </div>

            <div className="px-5 py-3.5 bg-[#F6F7F9] border-t border-black/8 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEvent}
                className="min-h-[38px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-white text-xs font-semibold disabled:opacity-60"
              >
                {savingEvent
                  ? "Guardando..."
                  : editingEvent
                    ? "Guardar cambios"
                    : "Agregar al calendario"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
