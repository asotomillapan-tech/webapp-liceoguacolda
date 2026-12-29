import { FormEvent, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  History,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { ScheduleBackup, ScheduleEntry } from "../types/schedule";
import {
  MAX_SCHEDULE_BACKUPS,
  computeScheduleEntriesSignature,
  formatBackupExportFilename,
} from "../utils/scheduleBackups";

interface ScheduleBackupsPanelProps {
  backups: ScheduleBackup[];
  currentEntries: ScheduleEntry[];
  isGenerating?: boolean;
  onCreateBackup: (label?: string) => void;
  onRestoreBackup: (
    backupId: string,
    options?: { restoreRules?: boolean }
  ) => void;
  onDeleteBackup: (backupId: string) => void;
  onClose: () => void;
}

function formatDateTimeCL(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("es-CL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function triggerJsonDownload(backup: ScheduleBackup): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = formatBackupExportFilename(backup);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ScheduleBackupsPanel({
  backups,
  currentEntries,
  isGenerating = false,
  onCreateBackup,
  onRestoreBackup,
  onDeleteBackup,
  onClose,
}: ScheduleBackupsPanelProps) {
  const [labelInput, setLabelInput] = useState("");
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [restoreRulesChecked, setRestoreRulesChecked] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const currentSignature = useMemo(
    () => computeScheduleEntriesSignature(currentEntries),
    [currentEntries]
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onCreateBackup(labelInput.trim() || undefined);
    setLabelInput("");
  };

  return (
    <section
      aria-label="Copias de seguridad de horarios"
      className="rounded-2xl bg-white border border-black/10 shadow-[0_2px_10px_rgba(17,19,24,0.05)] p-4 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <History
              className="h-4 w-4 text-[#0E4D64] shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-bold text-[#111318]">
              Copias de seguridad de horarios ({backups.length}/
              {MAX_SCHEDULE_BACKUPS})
            </h2>
          </div>
          <p className="text-xs text-[#6B7280]">
            Guarda un punto seguro antes de editar. Al reorganizar, completar,
            limpiar un curso o restaurar, también se crea un respaldo automático
            sin afectar notas, asistencia ni bloques de campana.
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar panel de copias de seguridad"
          className="inline-flex items-center justify-center h-8 w-8 rounded-lg text-[#6B7280] hover:text-[#111318] hover:bg-black/5 transition-colors"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Create Manual Safe Point Form */}
      <form
        onSubmit={handleSubmit}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-xl bg-[#F6F7F9] border border-black/6 p-2.5"
      >
        <label htmlFor="schedule-backup-label" className="sr-only">
          Nombre o nota de la copia de seguridad
        </label>
        <input
          id="schedule-backup-label"
          type="text"
          value={labelInput}
          onChange={(e) => setLabelInput(e.target.value)}
          maxLength={120}
          placeholder="Nota opcional (ej. Horario estable antes de ajustar 3º Medio)"
          className="flex-1 min-h-[38px] rounded-lg border border-black/10 bg-white px-3 py-1.5 text-xs text-[#111318] placeholder:text-[#9CA3AF] focus:border-[#0E4D64] focus:outline-none"
        />
        <button
          type="submit"
          disabled={isGenerating}
          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#111318] hover:bg-[#262932] disabled:opacity-60 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors whitespace-nowrap"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Guardar copia actual</span>
        </button>
      </form>

      {/* Saved Backups List */}
      {backups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-black/12 bg-[#FAFAFB] px-4 py-6 text-center space-y-1">
          <p className="text-xs font-semibold text-[#374151]">
            Aún no hay copias de seguridad guardadas
          </p>
          <p className="text-[11px] text-[#6B7280]">
            Presiona &ldquo;Guardar copia actual&rdquo; para crear tu primer
            punto seguro antes de realizar cambios en los horarios.
          </p>
        </div>
      ) : (
        <ul className="space-y-2 max-h-[360px] overflow-y-auto pr-0.5">
          {backups.map((backup) => {
            const isSameAsLive =
              computeScheduleEntriesSignature(backup.entries) ===
              currentSignature;
            const isConfirmingRestore = confirmRestoreId === backup.id;
            const isConfirmingDelete = confirmDeleteId === backup.id;

            return (
              <li
                key={backup.id}
                className="rounded-xl border border-black/8 bg-[#FAFAFB] px-3.5 py-3 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-[#111318] break-words">
                        {backup.label}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                          backup.kind === "manual"
                            ? "bg-[#E6F2F5] text-[#0E4D64]"
                            : "bg-black/6 text-[#4B5563]"
                        }`}
                      >
                        {backup.kind === "manual" ? "Manual" : "Automático"}
                      </span>
                      {isSameAsLive && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#14532D]">
                          <CheckCircle2
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                          Igual al actual
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6B7280]">
                      <span className="font-mono tabular-nums">
                        {formatDateTimeCL(backup.createdAt)}
                      </span>
                      {backup.createdBy && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{backup.createdBy}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#374151] font-medium">
                        {backup.summary.entriesCount} bloques (
                        {backup.summary.assignedPedagogicalHours}/
                        {backup.summary.requiredPedagogicalHours} hrs ped.)
                      </span>
                      <span aria-hidden="true">·</span>
                      {backup.summary.conflictCount === 0 ? (
                        <span className="inline-flex items-center gap-1 text-[#14532D] font-medium">
                          <CheckCircle2
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                          Sin conflictos
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#B91C1C] font-medium tabular-nums">
                          <AlertTriangle
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                          {backup.summary.conflictCount} conflicto
                          {backup.summary.conflictCount === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Row Actions */}
                  {!isConfirmingRestore && !isConfirmingDelete && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setRestoreRulesChecked(
                            Boolean(backup.schedulingRules)
                          );
                          setConfirmRestoreId(backup.id);
                        }}
                        aria-label={`Restaurar copia "${backup.label}"`}
                        className="inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 rounded-lg bg-white hover:bg-[#0E4D64] hover:text-white hover:border-[#0E4D64] disabled:opacity-50 text-[11px] font-semibold text-[#111318] border border-black/12 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Restaurar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerJsonDownload(backup)}
                        aria-label={`Descargar copia "${backup.label}" en JSON`}
                        title="Descargar archivo JSON de respaldo"
                        className="inline-flex items-center justify-center h-[30px] w-[30px] rounded-lg bg-white border border-black/10 text-[#4B5563] hover:text-[#111318] hover:bg-black/5 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmRestoreId(null);
                          setConfirmDeleteId(backup.id);
                        }}
                        aria-label={`Eliminar copia "${backup.label}"`}
                        className="inline-flex items-center justify-center h-[30px] w-[30px] rounded-lg bg-white border border-black/10 text-[#6B7280] hover:text-[#B91C1C] hover:border-[#FECACA] transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Inline Restore Confirmation */}
                {isConfirmingRestore && (
                  <div className="rounded-lg bg-white border border-[#0E4D64]/25 p-2.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-[#111318]">
                        ¿Restaurar los horarios a este punto seguro? Se guardará
                        automáticamente una copia del horario actual por si
                        deseas revertir.
                      </p>
                      {backup.schedulingRules && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#374151] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={restoreRulesChecked}
                            onChange={(e) =>
                              setRestoreRulesChecked(e.target.checked)
                            }
                            className="h-3.5 w-3.5 rounded border-black/25 accent-[#0E4D64]"
                          />
                          <span>
                            Restaurar también las reglas de horario guardadas en
                            esta copia
                          </span>
                        </label>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onRestoreBackup(backup.id, {
                            restoreRules: restoreRulesChecked,
                          });
                          setConfirmRestoreId(null);
                        }}
                        className="min-h-[30px] px-3 py-1 rounded-lg bg-[#0E4D64] hover:bg-[#0B3D50] text-[11px] font-semibold text-white transition-colors whitespace-nowrap"
                      >
                        Confirmar restauración
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreId(null)}
                        className="min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#6B7280] hover:text-[#111318] transition-colors"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Delete Confirmation */}
                {isConfirmingDelete && (
                  <div className="rounded-lg bg-[#FDF2F2] border border-[#FECACA] p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-[#991B1B]">
                      ¿Eliminar esta copia de seguridad? Esta acción no modifica
                      el horario actual.
                    </p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteBackup(backup.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[30px] px-3 py-1 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-[11px] font-semibold text-white transition-colors whitespace-nowrap"
                      >
                        Confirmar eliminación
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#6B7280] hover:text-[#111318] transition-colors"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
