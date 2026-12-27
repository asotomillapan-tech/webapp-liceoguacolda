import { Dispatch, FormEvent, SetStateAction, useMemo, useState } from "react";
import {
  CalendarClock,
  Check,
  Edit3,
  Pin,
  Plus,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { PersonalNote, PersonalNoteColor } from "../types/schedule";
import {
  createPersonalNoteApi,
  deletePersonalNoteApi,
  updatePersonalNoteApi,
} from "../utils/api";
import { formatShortDateEs, getLocalChileTodayIso } from "../utils/attendanceRules";

interface PersonalNotesBoardProps {
  notes: PersonalNote[];
  todayIso?: string;
  isSimulatingOtherRole?: boolean;
  onNotesChanged: Dispatch<SetStateAction<PersonalNote[]>>;
  onNotify: (msg: string) => void;
}

const NOTE_PALETTE: Record<
  PersonalNoteColor,
  { label: string; bg: string; border: string; swatch: string }
> = {
  ivory: {
    label: "Neutro",
    bg: "bg-[#F6F7F9]",
    border: "border-black/8",
    swatch: "bg-[#E5E7EB]",
  },
  amber: {
    label: "Ámbar",
    bg: "bg-[#FEF9E7]",
    border: "border-[#F3DF9A]",
    swatch: "bg-[#F59E0B]",
  },
  sky: {
    label: "Cielo",
    bg: "bg-[#EFF8FF]",
    border: "border-[#BFE0FB]",
    swatch: "bg-[#38BDF8]",
  },
  sage: {
    label: "Salvia",
    bg: "bg-[#ECFDF3]",
    border: "border-[#B6ECCD]",
    swatch: "bg-[#34D399]",
  },
  lavender: {
    label: "Lavanda",
    bg: "bg-[#F5F3FF]",
    border: "border-[#DDD6FE]",
    swatch: "bg-[#A78BFA]",
  },
  crimson: {
    label: "Guacolda",
    bg: "bg-[#FDF2F2]",
    border: "border-[#F8CACA]",
    swatch: "bg-[#A5000E]",
  },
};

const COLOR_ORDER: PersonalNoteColor[] = [
  "ivory",
  "amber",
  "sky",
  "sage",
  "lavender",
  "crimson",
];

type NotesFilter = "todas" | "recordatorios" | "completadas";

function sortNotes(list: PersonalNote[]): PersonalNote[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function PersonalNotesBoard({
  notes,
  todayIso,
  isSimulatingOtherRole = false,
  onNotesChanged,
  onNotify,
}: PersonalNotesBoardProps) {
  const effectiveToday = todayIso || getLocalChileTodayIso();
  const [filter, setFilter] = useState<NotesFilter>("todas");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<PersonalNote | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [color, setColor] = useState<PersonalNoteColor>("amber");
  const [dueDate, setDueDate] = useState("");
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const sortedNotes = useMemo(() => sortNotes(notes), [notes]);

  const filteredNotes = useMemo(() => {
    if (filter === "recordatorios") {
      return sortedNotes.filter((n) => Boolean(n.dueDate) && !n.completed);
    }
    if (filter === "completadas") {
      return sortedNotes.filter((n) => n.completed);
    }
    return sortedNotes.filter((n) => !n.completed);
  }, [sortedNotes, filter]);

  const pendingRemindersCount = useMemo(
    () => notes.filter((n) => Boolean(n.dueDate) && !n.completed).length,
    [notes]
  );

  const openCreateModal = (withReminderDate = false) => {
    setEditingNote(null);
    setTitle("");
    setContent("");
    setColor(withReminderDate ? "crimson" : "amber");
    setDueDate(withReminderDate ? effectiveToday : "");
    setPinned(false);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (note: PersonalNote) => {
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setColor(note.color);
    setDueDate(note.dueDate ?? "");
    setPinned(note.pinned);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError("Escribe un título para guardar la nota.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editingNote) {
        const updated = await updatePersonalNoteApi(editingNote.id, {
          title: cleanTitle,
          content: content.trim(),
          color,
          dueDate: dueDate || null,
          pinned,
        });
        onNotesChanged((prev) =>
          prev.map((n) => (n.id === updated.id ? updated : n))
        );
        onNotify("Nota actualizada.");
      } else {
        const created = await createPersonalNoteApi({
          title: cleanTitle,
          content: content.trim(),
          color,
          dueDate: dueDate || null,
          pinned,
        });
        onNotesChanged((prev) => [
          created,
          ...prev.filter((n) => n.id !== created.id),
        ]);
        onNotify(dueDate ? "Recordatorio personal guardado." : "Nota personal guardada.");
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "No se pudo guardar la nota."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCompleted = async (note: PersonalNote) => {
    const nextCompleted = !note.completed;
    onNotesChanged((prev) =>
      prev.map((n) => (n.id === note.id ? { ...n, completed: nextCompleted } : n))
    );
    try {
      const updated = await updatePersonalNoteApi(note.id, {
        completed: nextCompleted,
      });
      onNotesChanged((prev) =>
        prev.map((n) => (n.id === updated.id ? updated : n))
      );
    } catch (err) {
      onNotesChanged((prev) =>
        prev.map((n) =>
          n.id === note.id ? { ...n, completed: note.completed } : n
        )
      );
      onNotify(
        err instanceof Error ? err.message : "No se pudo actualizar la nota."
      );
    }
  };

  const handleTogglePinned = async (note: PersonalNote) => {
    const nextPinned = !note.pinned;
    onNotesChanged((prev) =>
      prev.map((n) => (n.id === note.id ? { ...n, pinned: nextPinned } : n))
    );
    try {
      const updated = await updatePersonalNoteApi(note.id, {
        pinned: nextPinned,
      });
      onNotesChanged((prev) =>
        prev.map((n) => (n.id === updated.id ? updated : n))
      );
    } catch (err) {
      onNotesChanged((prev) =>
        prev.map((n) => (n.id === note.id ? { ...n, pinned: note.pinned } : n))
      );
      onNotify(
        err instanceof Error ? err.message : "No se pudo fijar la nota."
      );
    }
  };

  const handleDelete = async (note: PersonalNote) => {
    onNotesChanged((prev) => prev.filter((n) => n.id !== note.id));
    try {
      await deletePersonalNoteApi(note.id);
      onNotify("Nota eliminada.");
    } catch (err) {
      onNotesChanged((prev) =>
        prev.some((n) => n.id === note.id) ? prev : [note, ...prev]
      );
      onNotify(
        err instanceof Error ? err.message : "No se pudo eliminar la nota."
      );
    }
  };

  return (
    <section
      aria-label="Notas y recordatorios personales"
      className="rounded-[24px] sm:rounded-[26px] bg-white border border-black/8 p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-[#111318]">
            Mis notas y recordatorios
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Espacio personal privado ·{" "}
            <span className="tabular-nums">
              {pendingRemindersCount === 0
                ? "Sin recordatorios pendientes"
                : `${pendingRemindersCount} recordatorio${pendingRemindersCount === 1 ? "" : "s"} pendiente${pendingRemindersCount === 1 ? "" : "s"}`}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openCreateModal(true)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] transition-colors whitespace-nowrap"
          >
            <CalendarClock className="h-3.5 w-3.5 text-[#A5000E]" aria-hidden="true" />
            <span>Recordatorio</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal(false)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#111318] hover:bg-[#262932] text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nueva nota</span>
          </button>
        </div>
      </div>

      {isSimulatingOtherRole && (
        <p className="text-[11px] text-[#6B7280] bg-[#F6F7F9] rounded-xl px-3.5 py-2">
          Vista previa activa: las notas mostradas pertenecen a tu cuenta de Administrador (cada usuario ve solo sus propias notas al iniciar sesión).
        </p>
      )}

      {/* Filter Bar */}
      <div
        role="tablist"
        aria-label="Filtrar notas personales"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6]"
      >
        {(
          [
            { id: "todas", label: "Activas" },
            { id: "recordatorios", label: "Con fecha" },
            { id: "completadas", label: "Realizadas" },
          ] as const
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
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

      {/* Notes Grid */}
      {filteredNotes.length === 0 ? (
        <div className="rounded-2xl bg-[#F6F7F9] border border-dashed border-black/10 px-5 py-8 text-center space-y-2.5">
          <StickyNote className="h-6 w-6 mx-auto text-[#9CA3AF]" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#374151]">
              {filter === "completadas"
                ? "Aún no tienes notas o recordatorios marcados como realizados."
                : filter === "recordatorios"
                  ? "No tienes recordatorios programados pendientes."
                  : "Tu tablero personal está vacío."}
            </p>
            <p className="text-[11px] text-[#6B7280]">
              Crea apuntes de clases, fechas de pruebas, citaciones o pendientes personales con color.
            </p>
          </div>
          {filter !== "completadas" && (
            <button
              type="button"
              onClick={() => openCreateModal(filter === "recordatorios")}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-xl bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {filter === "recordatorios"
                  ? "Programar primer recordatorio"
                  : "Crear primera nota"}
              </span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredNotes.map((note) => {
            const theme = NOTE_PALETTE[note.color] ?? NOTE_PALETTE.ivory;
            const isOverdue =
              Boolean(note.dueDate) && !note.completed && note.dueDate! < effectiveToday;
            const isToday =
              Boolean(note.dueDate) && !note.completed && note.dueDate === effectiveToday;

            return (
              <article
                key={note.id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-colors ${theme.bg} ${theme.border} ${
                  note.completed ? "opacity-75" : ""
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleCompleted(note)}
                        aria-label={
                          note.completed
                            ? `Marcar "${note.title}" como pendiente`
                            : `Marcar "${note.title}" como realizada`
                        }
                        className={`mt-0.5 h-4.5 w-4.5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          note.completed
                            ? "bg-[#15803D] border-[#15803D] text-white"
                            : "bg-white border-black/25 hover:border-[#111318]"
                        }`}
                      >
                        {note.completed && <Check className="h-3 w-3" aria-hidden="true" />}
                      </button>
                      <h3
                        className={`text-sm font-bold leading-snug break-words ${
                          note.completed
                            ? "line-through text-[#6B7280]"
                            : "text-[#111318]"
                        }`}
                      >
                        {note.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTogglePinned(note)}
                        aria-label={note.pinned ? "Desfijar nota" : "Fijar nota arriba"}
                        className={`p-1.5 rounded-lg transition-colors ${
                          note.pinned
                            ? "text-[#A5000E] bg-white/80"
                            : "text-[#6B7280] hover:text-[#111318] hover:bg-white/60"
                        }`}
                      >
                        <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(note)}
                        aria-label={`Editar "${note.title}"`}
                        className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111318] hover:bg-white/60 transition-colors"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(note)}
                        aria-label={`Eliminar "${note.title}"`}
                        className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#A5000E] hover:bg-white/60 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {note.content && (
                    <p className="text-xs text-[#374151] leading-relaxed whitespace-pre-line break-words pl-6">
                      {note.content}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pl-6 pt-1 text-[11px]">
                  {note.dueDate ? (
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        note.completed
                          ? "text-[#15803D]"
                          : isOverdue
                            ? "text-[#A5000E]"
                            : isToday
                              ? "text-[#B45309]"
                              : "text-[#4B5563]"
                      }`}
                    >
                      {note.completed
                        ? `Realizada · ${formatShortDateEs(note.dueDate)}`
                        : isOverdue
                          ? `Vencido · ${formatShortDateEs(note.dueDate)}`
                          : isToday
                            ? "Para hoy"
                            : `Programado · ${formatShortDateEs(note.dueDate)}`}
                    </span>
                  ) : (
                    <span className="text-[#6B7280]">Nota personal</span>
                  )}
                  {note.pinned && (
                    <span className="font-semibold text-[#A5000E]">Fijada</span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Note Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="personal-note-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-2xl bg-white border border-black/8 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
              <h3
                id="personal-note-modal-title"
                className="font-display text-base font-bold text-[#111318]"
              >
                {editingNote ? "Editar nota personal" : "Nueva nota o recordatorio"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-3.5 py-2.5 text-[#991B1B] font-medium"
                >
                  {formError}
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="note-title" className="font-semibold text-[#111318] block">
                  Título
                </label>
                <input
                  id="note-title"
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej: Prueba Lenguaje 2ºA, Reunión apoderados..."
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="note-content" className="font-semibold text-[#111318] block">
                  Detalle (opcional)
                </label>
                <textarea
                  id="note-content"
                  rows={3}
                  maxLength={1500}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Apuntes, lista de materiales o temas a recordar..."
                  className="w-full rounded-xl bg-[#F6F7F9] border border-black/10 p-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="note-due-date" className="font-semibold text-[#111318] block">
                    Fecha recordatorio (opcional)
                  </label>
                  <input
                    id="note-due-date"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <span className="font-semibold text-[#111318] block">Color</span>
                  <div className="flex items-center gap-2 min-h-[40px]">
                    {COLOR_ORDER.map((c) => {
                      const active = color === c;
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setColor(c)}
                          title={NOTE_PALETTE[c].label}
                          aria-label={`Color ${NOTE_PALETTE[c].label}`}
                          className={`h-7 w-7 rounded-full flex items-center justify-center transition-transform ${NOTE_PALETTE[c].swatch} ${
                            active
                              ? "ring-2 ring-offset-2 ring-[#111318] scale-105"
                              : "opacity-80 hover:opacity-100"
                          }`}
                        >
                          {active && (
                            <Check
                              className={`h-3.5 w-3.5 ${
                                c === "ivory" ? "text-[#111318]" : "text-white"
                              }`}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-[#374151]">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="h-4 w-4 accent-[#A5000E]"
                />
                <span>Fijar arriba en mi Resumen</span>
              </label>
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
                disabled={saving}
                className="min-h-[38px] px-4 rounded-xl bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932] disabled:opacity-60"
              >
                {saving ? "Guardando..." : editingNote ? "Guardar cambios" : "Guardar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
