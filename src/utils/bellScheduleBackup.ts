import {
  BlockKind,
  DAYS_OF_WEEK,
  DayBlockSchedule,
  DayOfWeek,
  SchoolData,
  TimeBlock,
} from "../types/schedule";
import { getSortedBlocks, parseTimeToMinutes } from "./schedulerRules";

export const BELL_SCHEDULE_BACKUP_TYPE = "guacolda_jornada_escolar";
export const BELL_SCHEDULE_BACKUP_VERSION = 1;
const MAX_IMPORT_BYTES = 512 * 1024;
const MAX_BLOCKS_COUNT = 60;

export interface BellScheduleBackupPayload {
  type: typeof BELL_SCHEDULE_BACKUP_TYPE;
  version: typeof BELL_SCHEDULE_BACKUP_VERSION;
  exportedAt: string;
  institutionName?: string;
  academicYear?: number;
  blocks: TimeBlock[];
}

const VALID_KINDS = new Set<BlockKind>(["class", "break", "lunch"]);
const VALID_DAYS = new Set<DayOfWeek>(DAYS_OF_WEEK.map((d) => d.id));
const HH_MM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidTimeString(raw: unknown): raw is string {
  return (
    typeof raw === "string" &&
    HH_MM_PATTERN.test(raw) &&
    parseTimeToMinutes(raw) !== null
  );
}

export function getBellScheduleExportFilename(academicYear?: number): string {
  const year =
    typeof academicYear === "number" && Number.isFinite(academicYear)
      ? Math.round(academicYear)
      : new Date().getFullYear();
  return `Jornada_Escolar_Liceo_TP_Guacolda_${year}.json`;
}

export function buildBellScheduleBackupPayload(
  data: Pick<SchoolData, "blocks" | "institutionName" | "academicYear">
): BellScheduleBackupPayload {
  return {
    type: BELL_SCHEDULE_BACKUP_TYPE,
    version: BELL_SCHEDULE_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    institutionName: data.institutionName,
    academicYear: data.academicYear,
    blocks: getSortedBlocks(data.blocks),
  };
}

export function serializeBellScheduleBackup(
  data: Pick<SchoolData, "blocks" | "institutionName" | "academicYear">
): string {
  return JSON.stringify(buildBellScheduleBackupPayload(data), null, 2);
}

export type ParseBellScheduleResult =
  | { ok: true; blocks: TimeBlock[]; warnings: string[] }
  | { ok: false; error: string };

export function parseBellScheduleImportJson(
  rawJson: string
): ParseBellScheduleResult {
  if (typeof rawJson !== "string" || !rawJson.trim()) {
    return { ok: false, error: "El archivo está vacío." };
  }
  if (rawJson.length > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: "El archivo es demasiado grande (máximo 512 KB).",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      error: "El archivo no contiene un formato JSON válido.",
    };
  }

  let rawBlocks: unknown = null;
  if (Array.isArray(parsed)) {
    rawBlocks = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.blocks)) {
      rawBlocks = obj.blocks;
    } else if (
      obj.data &&
      typeof obj.data === "object" &&
      Array.isArray((obj.data as Record<string, unknown>).blocks)
    ) {
      rawBlocks = (obj.data as Record<string, unknown>).blocks;
    }
  }

  if (!Array.isArray(rawBlocks) || rawBlocks.length === 0) {
    return {
      ok: false,
      error:
        "No se encontró una lista válida de bloques en el archivo seleccionado.",
    };
  }

  if (rawBlocks.length > MAX_BLOCKS_COUNT) {
    return {
      ok: false,
      error: `El archivo supera el máximo permitido (${MAX_BLOCKS_COUNT} bloques).`,
    };
  }

  const seenIds = new Set<string>();
  const warnings: string[] = [];
  const validBlocks: TimeBlock[] = [];

  for (let i = 0; i < rawBlocks.length; i++) {
    const item = rawBlocks[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return {
        ok: false,
        error: `El elemento #${i + 1} del archivo no es un bloque válido.`,
      };
    }

    const raw = item as Record<string, unknown>;
    const rawId = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!rawId || rawId.length > 80) {
      return {
        ok: false,
        error: `El bloque #${i + 1} no tiene un identificador válido.`,
      };
    }
    if (seenIds.has(rawId)) {
      warnings.push(`Se omitió un bloque duplicado con ID "${rawId}".`);
      continue;
    }

    const label = typeof raw.label === "string" ? raw.label.trim() : "";
    if (!label || label.length > 80) {
      return {
        ok: false,
        error: `El bloque "${rawId}" no tiene un nombre válido.`,
      };
    }

    const kind = raw.kind as BlockKind;
    if (!VALID_KINDS.has(kind)) {
      return {
        ok: false,
        error: `El bloque "${label}" tiene un tipo no reconocido.`,
      };
    }

    if (!isValidTimeString(raw.startTime) || !isValidTimeString(raw.endTime)) {
      return {
        ok: false,
        error: `El bloque "${label}" tiene horas inválidas (usa formato HH:MM).`,
      };
    }

    const globalStart = parseTimeToMinutes(raw.startTime)!;
    const globalEnd = parseTimeToMinutes(raw.endTime)!;
    if (globalStart >= globalEnd) {
      return {
        ok: false,
        error: `En el bloque "${label}", la hora de término debe ser posterior a la de inicio.`,
      };
    }

    const rawOrder = raw.order;
    const order =
      typeof rawOrder === "number" &&
      Number.isFinite(rawOrder) &&
      rawOrder > 0
        ? Math.round(rawOrder)
        : i + 1;

    let pedagogicalHours = 0;
    if (kind === "class") {
      const rawPed = raw.pedagogicalHours;
      pedagogicalHours =
        typeof rawPed === "number" && Number.isFinite(rawPed)
          ? Math.min(12, Math.max(1, Math.round(rawPed)))
          : 2;
    }

    let cleanDaySchedules: Partial<Record<DayOfWeek, DayBlockSchedule>> | undefined;
    if (raw.daySchedules && typeof raw.daySchedules === "object" && !Array.isArray(raw.daySchedules)) {
      const next: Partial<Record<DayOfWeek, DayBlockSchedule>> = {};
      for (const [dayKey, dayRaw] of Object.entries(
        raw.daySchedules as Record<string, unknown>
      )) {
        if (!VALID_DAYS.has(dayKey as DayOfWeek)) continue;
        if (!dayRaw || typeof dayRaw !== "object" || Array.isArray(dayRaw)) continue;
        const entry = dayRaw as Record<string, unknown>;
        const startTime = isValidTimeString(entry.startTime)
          ? entry.startTime
          : raw.startTime;
        const endTime = isValidTimeString(entry.endTime)
          ? entry.endTime
          : raw.endTime;
        const dStart = parseTimeToMinutes(startTime)!;
        const dEnd = parseTimeToMinutes(endTime)!;
        if (dStart >= dEnd) {
          return {
            ok: false,
            error: `En el bloque "${label}" (${dayKey}), la hora de término debe ser posterior a la de inicio.`,
          };
        }
        const dayOrder =
          typeof entry.order === "number" &&
          Number.isFinite(entry.order) &&
          entry.order > 0
            ? Math.round(entry.order)
            : undefined;
        next[dayKey as DayOfWeek] = {
          startTime,
          endTime,
          enabled: entry.enabled === false ? false : true,
          ...(dayOrder !== undefined ? { order: dayOrder } : {}),
        };
      }
      if (Object.keys(next).length > 0) {
        cleanDaySchedules = next;
      }
    }

    seenIds.add(rawId);
    validBlocks.push({
      id: rawId,
      label,
      startTime: raw.startTime,
      endTime: raw.endTime,
      kind,
      pedagogicalHours,
      order,
      ...(cleanDaySchedules ? { daySchedules: cleanDaySchedules } : {}),
    });
  }

  const classCount = validBlocks.filter((b) => b.kind === "class").length;
  if (classCount === 0) {
    return {
      ok: false,
      error: "La jornada importada debe incluir al menos un bloque de clase.",
    };
  }

  const normalized = getSortedBlocks(validBlocks).map((b, idx) => ({
    ...b,
    order: idx + 1,
  }));

  return { ok: true, blocks: normalized, warnings };
}
