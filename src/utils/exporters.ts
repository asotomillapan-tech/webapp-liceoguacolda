import type { jsPDF as JsPDFType } from "jspdf";
import {
  Course,
  DAYS_OF_WEEK,
  DayOfWeek,
  SPECIALTY_LABELS,
  ScheduleEntry,
  SchoolData,
  Subject,
  Teacher,
  getSubjectDivisionLabels,
  isDualDivisionSubject,
} from "../types/schedule";
import {
  getBlockScheduleForDay,
  getHomeroomTeacherForCourse,
  getTeacherAssignedBlocks,
  formatMinutesAsHoursMinutes,
  getTeacherMineducHoursBreakdown,
} from "./schedulerRules";
import {
  buildHourlyMatrixIntervals,
  findDayBlockAtInterval,
} from "./timelineLayout";

// Lazy-load heavy PDF & Excel libraries only when the user triggers a download
async function loadPdfTools() {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  return { jsPDF, autoTable };
}

async function loadXlsx() {
  return import("xlsx");
}

function formatDateCl(): string {
  return new Date().toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

export function sanitizeSpreadsheetCell(value: string): string {
  if (!value) return value;
  if (/^-\d+([.,]\d+)?$/.test(value)) return value;
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function sanitizeAoaForExcel(rows: string[][]): string[][] {
  return rows.map((row) => row.map((cell) => sanitizeSpreadsheetCell(cell)));
}

function sanitizeRecordsForExcel<T extends Record<string, string | number>>(
  rows: T[]
): T[] {
  return rows.map((row) => {
    const clean = { ...row };
    for (const key of Object.keys(clean) as Array<keyof T>) {
      const val = clean[key];
      if (typeof val === "string") {
        clean[key] = sanitizeSpreadsheetCell(val) as T[keyof T];
      }
    }
    return clean;
  });
}

export function getCourseExportFilename(
  course: Pick<Course, "grade" | "section">,
  ext: "pdf" | "xlsx"
): string {
  const safeCourse = `${course.grade}${course.section}`.replace(
    /[^a-zA-Z0-9]+/g,
    ""
  );
  return `Horario_${safeCourse}_Liceo_TP_Guacolda.${ext}`;
}

export function getTeacherExportFilename(
  teacher: Pick<Teacher, "name">,
  ext: "pdf" | "xlsx"
): string {
  const safeName = teacher.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `Horario_Docente_${safeName || "Profesor"}.${ext}`;
}

interface MatrixCellDescriptor {
  text: string;
  rowSpan: number;
  skip: boolean;
}

function buildMatrixWithMerges(
  data: SchoolData,
  resolveClassCell: (
    dayId: DayOfWeek,
    blockId: string,
    blockStart: string,
    blockEnd: string,
    spansMultipleRows: boolean
  ) => string
): {
  rows: string[][];
  cells: MatrixCellDescriptor[][];
} {
  const days = DAYS_OF_WEEK.map((d) => d.id);
  const intervals = buildHourlyMatrixIntervals(data.blocks, days);
  if (intervals.length === 0) {
    return { rows: [], cells: [] };
  }

  // First determine which block covers each (rowIdx, dayIdx)
  const placements = intervals.map((iv) =>
    days.map((dayId) =>
      findDayBlockAtInterval(data.blocks, dayId, iv.startMinute, iv.endMinute)
    )
  );

  const cells: MatrixCellDescriptor[][] = intervals.map((iv) => [
    { text: iv.label, rowSpan: 1, skip: false },
    ...days.map(() => ({ text: "Sin jornada", rowSpan: 1, skip: false })),
  ]);
  const rows: string[][] = intervals.map((iv) => [
    iv.label,
    ...days.map(() => "Sin jornada"),
  ]);

  for (let dIdx = 0; dIdx < days.length; dIdx++) {
    const dayId = days[dIdx];
    let r = 0;
    while (r < intervals.length) {
      const p = placements[r][dIdx];
      if (!p) {
        cells[r][dIdx + 1] = { text: "Sin jornada", rowSpan: 1, skip: false };
        rows[r][dIdx + 1] = "Sin jornada";
        r++;
        continue;
      }

      // Compute consecutive rows belonging to the exact same block instance on this day
      let span = 1;
      while (
        r + span < intervals.length &&
        placements[r + span][dIdx]?.block.id === p.block.id &&
        placements[r + span][dIdx]?.startMinute === p.startMinute &&
        placements[r + span][dIdx]?.endMinute === p.endMinute
      ) {
        span++;
      }

      const spansMultiple = span > 1;
      const timeRange = `${p.block.startTime} - ${p.block.endTime}`;
      let cellText = "";
      if (p.block.kind === "lunch") {
        cellText = spansMultiple ? `ALMUERZO\n${timeRange}` : "ALMUERZO";
      } else if (p.block.kind === "break") {
        cellText = spansMultiple ? `RECREO\n${timeRange}` : "RECREO";
      } else {
        cellText = resolveClassCell(
          dayId,
          p.block.id,
          p.block.startTime,
          p.block.endTime,
          spansMultiple
        );
      }

      cells[r][dIdx + 1] = { text: cellText, rowSpan: span, skip: false };
      rows[r][dIdx + 1] = cellText;
      for (let k = 1; k < span; k++) {
        cells[r + k][dIdx + 1] = { text: "", rowSpan: 1, skip: true };
        rows[r + k][dIdx + 1] =
          p.block.kind === "lunch"
            ? "ALMUERZO"
            : p.block.kind === "break"
              ? "RECREO"
              : `${timeRange} (cont.)`;
      }

      r += span;
    }
  }

  return { rows, cells };
}

function buildCourseMatrixCells(
  data: SchoolData,
  course: Course
): { rows: string[][]; cells: MatrixCellDescriptor[][] } {
  const subjectMap = new Map<string, Subject>(
    data.subjects.map((s) => [s.id, s])
  );
  const teacherMap = new Map<string, Teacher>(
    data.teachers.map((t) => [t.id, t])
  );
  const entryMap = new Map<string, ScheduleEntry>();
  for (const e of data.entries) {
    if (e.courseId === course.id) {
      entryMap.set(`${e.day}:${e.blockId}`, e);
    }
  }

  return buildMatrixWithMerges(
    data,
    (dayId, blockId, blockStart, blockEnd, spansMultiple) => {
      const entry = entryMap.get(`${dayId}:${blockId}`);
      if (!entry) {
        return spansMultiple ? `${blockStart} - ${blockEnd}\n—` : "—";
      }
      const subject = subjectMap.get(entry.subjectId);
      const teacher = teacherMap.get(entry.teacherId);
      const secondaryTeacher = entry.secondaryTeacherId
        ? teacherMap.get(entry.secondaryTeacherId)
        : undefined;
      const support = entry.supportTeacherId
        ? teacherMap.get(entry.supportTeacherId)
        : undefined;

      const lines: string[] = [];
      if (spansMultiple) {
        lines.push(`${blockStart} - ${blockEnd}`);
      }

      if (isDualDivisionSubject(subject)) {
        const [div1, div2] = getSubjectDivisionLabels(subject);
        lines.push(
          `${div1}: ${teacher?.name ?? entry.teacherId}${entry.room ? ` (${entry.room})` : ""}`,
          `${div2}: ${secondaryTeacher?.name ?? "Sin asignar"}${entry.secondaryRoom ? ` (${entry.secondaryRoom})` : ""}`
        );
      } else {
        lines.push(
          subject?.name ?? entry.subjectId,
          teacher?.name ?? entry.teacherId
        );
        if (support) {
          lines.push(`PIE: ${support.name}`);
        }
        if (entry.room) {
          lines.push(entry.room);
        }
      }
      return lines.join("\n");
    }
  );
}

function buildTeacherMatrixCells(
  data: SchoolData,
  teacher: Teacher
): { rows: string[][]; cells: MatrixCellDescriptor[][] } {
  const courseMap = new Map<string, Course>(
    data.courses.map((c) => [c.id, c])
  );
  const subjectMap = new Map<string, Subject>(
    data.subjects.map((s) => [s.id, s])
  );
  const entryMap = new Map<string, ScheduleEntry>();
  for (const e of data.entries) {
    if (
      e.teacherId === teacher.id ||
      e.secondaryTeacherId === teacher.id ||
      e.supportTeacherId === teacher.id
    ) {
      entryMap.set(`${e.day}:${e.blockId}`, e);
    }
  }

  return buildMatrixWithMerges(
    data,
    (dayId, blockId, blockStart, blockEnd, spansMultiple) => {
      const available = (teacher.availability[dayId] ?? []).includes(blockId);
      const entry = entryMap.get(`${dayId}:${blockId}`);

      if (!entry) {
        const status = available ? "Disponible" : "No asiste";
        return spansMultiple ? `${blockStart} - ${blockEnd}\n${status}` : status;
      }

      const course = courseMap.get(entry.courseId);
      const subject = subjectMap.get(entry.subjectId);
      const isSupport = entry.supportTeacherId === teacher.id;
      const isDual = isDualDivisionSubject(subject);
      const [div1, div2] = getSubjectDivisionLabels(subject);
      const isSecondary = isDual && entry.secondaryTeacherId === teacher.id;
      const room = isSecondary ? entry.secondaryRoom || entry.room : entry.room;

      const lines: string[] = [];
      if (spansMultiple) {
        lines.push(`${blockStart} - ${blockEnd}`);
      }
      lines.push(
        `${course?.name ?? entry.courseId} · ${subject?.code ?? ""}`,
        isDual ? (isSecondary ? div2 : div1) : (subject?.name ?? entry.subjectId),
        isSupport
          ? "Acompañamiento PIE"
          : isDual
            ? `División ${isSecondary ? "2" : "1"}`
            : "Docente Titular"
      );
      if (room) lines.push(room);
      return lines.join("\n");
    }
  );
}

/**
 * Chronological Day × Hour matrix rows (column 0 = "HH:MM - HH:MM").
 */
export function buildCourseMatrixRows(
  data: SchoolData,
  course: Course
): string[][] {
  return buildCourseMatrixCells(data, course).rows;
}

/**
 * Chronological Day × Hour matrix rows for a teacher (column 0 = "HH:MM - HH:MM").
 */
export function buildTeacherMatrixRows(
  data: SchoolData,
  teacher: Teacher
): string[][] {
  return buildTeacherMatrixCells(data, teacher).rows;
}

function buildExcelMerges(
  cells: MatrixCellDescriptor[][],
  rowOffset: number
): Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> {
  const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];
  for (let r = 0; r < cells.length; r++) {
    for (let c = 0; c < cells[r].length; c++) {
      const cell = cells[r][c];
      if (!cell.skip && cell.rowSpan > 1) {
        merges.push({
          s: { r: rowOffset + r, c },
          e: { r: rowOffset + r + cell.rowSpan - 1, c },
        });
      }
    }
  }
  return merges;
}

function renderPdfHeader(
  doc: JsPDFType,
  data: SchoolData,
  title: string,
  subtitle: string
) {
  doc.setFillColor(165, 0, 14);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 24, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(`${data.institutionName} · Comuna de ${data.commune}`, 14, 10.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(
    `Año Escolar ${data.academicYear} · Emitido el ${formatDateCl()}`,
    14,
    17.5
  );

  doc.setTextColor(17, 19, 24);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(title, 14, 33);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99);
  doc.text(subtitle, 14, 39);
}

function renderScheduleAutoTable(
  doc: JsPDFType,
  autoTable: Awaited<ReturnType<typeof loadPdfTools>>["autoTable"],
  cells: MatrixCellDescriptor[][],
  highlightUnavailable = false
) {
  const body = cells.map((row) =>
    row
      .filter((c) => !c.skip)
      .map((c) => ({
        content: c.text,
        rowSpan: c.rowSpan,
      }))
  );

  autoTable(doc, {
    startY: 44,
    head: [["Hora", ...DAYS_OF_WEEK.map((d) => d.label)]],
    body,
    theme: "grid",
    styles: {
      fontSize: 6.8,
      cellPadding: 1.8,
      valign: "middle",
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [17, 19, 24],
    },
    headStyles: {
      fillColor: [17, 19, 24],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 28, fontStyle: "bold", fillColor: [248, 250, 252], halign: "center" },
    },
    didParseCell(hookData) {
      if (hookData.section !== "body") return;
      const raw = hookData.cell.raw;
      const rawText =
        raw && typeof raw === "object" && "content" in raw
          ? String((raw as { content?: unknown }).content ?? "")
          : String(raw ?? "");
      if (
        rawText === "RECREO" ||
        rawText === "ALMUERZO" ||
        rawText.startsWith("RECREO\n") ||
        rawText.startsWith("ALMUERZO\n")
      ) {
        hookData.cell.styles.fillColor = [241, 245, 249];
        hookData.cell.styles.textColor = [100, 116, 139];
        hookData.cell.styles.halign = "center";
        hookData.cell.styles.fontStyle = "bold";
      } else if (
        rawText === "Sin jornada" ||
        (highlightUnavailable &&
          (rawText === "No asiste" || rawText.endsWith("\nNo asiste")))
      ) {
        hookData.cell.styles.fillColor = [248, 250, 252];
        hookData.cell.styles.textColor = [148, 163, 184];
        hookData.cell.styles.halign = "center";
      }
    },
  });
}

function formatTeacherPdfSubtitle(data: SchoolData, teacher: Teacher): string {
  const breakdown = getTeacherMineducHoursBreakdown(
    teacher,
    data.entries,
    data.blocks
  );
  const roleLabel =
    teacher.role === "diferencial"
      ? "Profesor/a de Educación Diferencial (PIE)"
      : "Profesor/a de Asignatura";
  const homeroomCourse = teacher.homeroomCourseId
    ? data.courses.find((c) => c.id === teacher.homeroomCourseId)
    : undefined;
  const pieNote =
    breakdown.pieHours > 0
      ? ` (${breakdown.lectivasHours} aula + ${breakdown.pieHours} PIE)`
      : "";
  return `${roleLabel}${homeroomCourse ? `  ·  Jefatura: ${homeroomCourse.name}` : ""}  ·  Lectivas: ${breakdown.totalLectivasHours}/${breakdown.mineducMaxPedagogicalHours} hrs ped.${pieNote}  ·  Recreos: ${formatMinutesAsHoursMinutes(breakdown.breakMinutes)}  ·  No lectivas: ${formatMinutesAsHoursMinutes(breakdown.nonTeachingMinutes)}  ·  Contrato: ${breakdown.chronologicalHours}h`;
}

export async function exportCourseSchedulePDF(
  data: SchoolData,
  courseId: string
): Promise<void> {
  const course = data.courses.find((c) => c.id === courseId);
  if (!course) return;

  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const homeroom = getHomeroomTeacherForCourse(data.teachers, course.id);
  const subtitle = `${SPECIALTY_LABELS[course.specialty]}  ·  Sala base: ${course.room}  ·  Profesor Jefe: ${homeroom?.name ?? "Sin asignar"}`;

  renderPdfHeader(doc, data, `Horario de Clases — ${course.name}`, subtitle);
  renderScheduleAutoTable(
    doc,
    autoTable,
    buildCourseMatrixCells(data, course).cells
  );
  doc.save(getCourseExportFilename(course, "pdf"));
}

export async function exportCourseScheduleExcel(
  data: SchoolData,
  courseId: string
): Promise<void> {
  await exportSchoolWorkbookExcel(data, { courseId });
}

export async function exportAllCoursesPDF(data: SchoolData): Promise<void> {
  if (data.courses.length === 0) return;
  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

  data.courses.forEach((course, index) => {
    if (index > 0) doc.addPage();
    const homeroom = getHomeroomTeacherForCourse(data.teachers, course.id);
    const subtitle = `${SPECIALTY_LABELS[course.specialty]}  ·  Sala base: ${course.room}  ·  Profesor Jefe: ${homeroom?.name ?? "Sin asignar"}`;
    renderPdfHeader(doc, data, `Horario de Clases — ${course.name}`, subtitle);
    renderScheduleAutoTable(
      doc,
      autoTable,
      buildCourseMatrixCells(data, course).cells
    );
  });

  doc.save("Horarios_Todos_Los_Cursos_Liceo_TP_Guacolda.pdf");
}

export async function exportTeacherSchedulePDF(
  data: SchoolData,
  teacherId: string
): Promise<void> {
  const teacher = data.teachers.find((t) => t.id === teacherId);
  if (!teacher) return;

  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  renderPdfHeader(
    doc,
    data,
    `Horario Docente — ${teacher.name}`,
    formatTeacherPdfSubtitle(data, teacher)
  );
  renderScheduleAutoTable(
    doc,
    autoTable,
    buildTeacherMatrixCells(data, teacher).cells,
    true
  );
  doc.save(getTeacherExportFilename(teacher, "pdf"));
}

export async function exportTeacherScheduleExcel(
  data: SchoolData,
  teacherId: string
): Promise<void> {
  await exportSchoolWorkbookExcel(data, { teacherId });
}

export async function exportAllTeachersPDF(data: SchoolData): Promise<void> {
  if (data.teachers.length === 0) return;
  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

  data.teachers.forEach((teacher, index) => {
    if (index > 0) doc.addPage();
    renderPdfHeader(
      doc,
      data,
      `Horario Docente — ${teacher.name}`,
      formatTeacherPdfSubtitle(data, teacher)
    );
    renderScheduleAutoTable(
      doc,
      autoTable,
      buildTeacherMatrixCells(data, teacher).cells,
      true
    );
  });

  doc.save("Horarios_Todos_Los_Profesores_Liceo_TP_Guacolda.pdf");
}

export async function exportSchoolWorkbookExcel(
  data: SchoolData,
  options?: { courseId?: string; teacherId?: string }
): Promise<void> {
  const XLSX = await loadXlsx();
  const wb = XLSX.utils.book_new();
  const scheduleCols = [
    { wch: 20 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
  ];

  if (options?.courseId) {
    const course = data.courses.find((c) => c.id === options.courseId);
    if (!course) return;
    const homeroom = getHomeroomTeacherForCourse(data.teachers, course.id);
    const matrix = buildCourseMatrixCells(data, course);
    const aoa: string[][] = [
      [`${data.institutionName} · Comuna de ${data.commune}`],
      [
        `Horario ${course.name}`,
        SPECIALTY_LABELS[course.specialty],
        `Profesor Jefe: ${homeroom?.name ?? "Sin asignar"}`,
      ],
      [],
      ["Hora", ...DAYS_OF_WEEK.map((d) => d.label)],
      ...matrix.cells.map((row) => row.map((c) => (c.skip ? "" : c.text))),
    ];
    const ws = XLSX.utils.aoa_to_sheet(sanitizeAoaForExcel(aoa));
    ws["!cols"] = scheduleCols;
    const merges = buildExcelMerges(matrix.cells, 4);
    if (merges.length > 0) ws["!merges"] = merges;
    const safeCourse = `${course.grade}${course.section}`.replace(
      /[^a-zA-Z0-9]+/g,
      ""
    );
    XLSX.utils.book_append_sheet(wb, ws, (safeCourse || "Curso").slice(0, 31));
    XLSX.writeFile(wb, getCourseExportFilename(course, "xlsx"));
    return;
  }

  if (options?.teacherId) {
    const teacher = data.teachers.find((t) => t.id === options.teacherId);
    if (!teacher) return;
    const homeroom = teacher.homeroomCourseId
      ? data.courses.find((c) => c.id === teacher.homeroomCourseId)?.name
      : null;
    const matrix = buildTeacherMatrixCells(data, teacher);
    const aoa: string[][] = [
      [`${data.institutionName} · Comuna de ${data.commune}`],
      [
        `Horario Docente: ${teacher.name}`,
        teacher.role === "diferencial"
          ? "Educación Diferencial (PIE)"
          : "Profesor de Asignatura",
        homeroom ? `Jefatura: ${homeroom}` : "",
      ],
      [],
      ["Hora", ...DAYS_OF_WEEK.map((d) => d.label)],
      ...matrix.cells.map((row) => row.map((c) => (c.skip ? "" : c.text))),
    ];
    const ws = XLSX.utils.aoa_to_sheet(sanitizeAoaForExcel(aoa));
    ws["!cols"] = scheduleCols;
    const merges = buildExcelMerges(matrix.cells, 4);
    if (merges.length > 0) ws["!merges"] = merges;
    XLSX.utils.book_append_sheet(wb, ws, "Horario_Docente");
    XLSX.writeFile(wb, getTeacherExportFilename(teacher, "xlsx"));
    return;
  }

  const courseMap = new Map(data.courses.map((c) => [c.id, c]));
  const subjectMap = new Map(data.subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(data.teachers.map((t) => [t.id, t]));
  const blockMap = new Map(data.blocks.map((b) => [b.id, b]));
  const dayMap = new Map(DAYS_OF_WEEK.map((d) => [d.id, d.label]));

  // 1) Resumen Docente y Carga Horaria
  const summaryRows = data.teachers.map((t) => {
    const assigned = getTeacherAssignedBlocks(data.entries, t.id);
    const totalAvail = DAYS_OF_WEEK.reduce(
      (sum, d) => sum + (t.availability[d.id]?.length ?? 0),
      0
    );
    const homeroom = t.homeroomCourseId
      ? courseMap.get(t.homeroomCourseId)?.name ?? ""
      : "—";
    const subjectsList = t.subjectIds
      .map((sid) => subjectMap.get(sid)?.name ?? sid)
      .join(", ");
    const coursesList = (t.courseIds ?? [])
      .map((cid) => courseMap.get(cid)?.name ?? cid)
      .join(", ");
    const breakdown = getTeacherMineducHoursBreakdown(
      t,
      data.entries,
      data.blocks
    );
    const estadoMineduc = breakdown.hasNegativeNonTeaching
      ? "Déficit no lectivo"
      : breakdown.exceedsMineducMax
        ? "Sobre tope MINEDUC"
        : "Conforme";
    return {
      Docente: t.name,
      Tipo:
        t.role === "diferencial"
          ? "Educación Diferencial (PIE)"
          : "Profesor de Asignatura",
      Jefatura: homeroom,
      "Cursos Asignados": coursesList || "Todos los cursos",
      Asignaturas: subjectsList,
      "Contrato (Hrs Cron.)": breakdown.chronologicalHours,
      "Lectivas Aula (40m)": breakdown.lectivasHours,
      "Horas PIE (40m)": breakdown.pieHours,
      "Total Lectivas (40m)": breakdown.totalLectivasHours,
      "Máx. Oficial MINEDUC": breakdown.mineducMaxPedagogicalHours,
      "Tiempo Lectivo": formatMinutesAsHoursMinutes(breakdown.lectivasMinutes),
      "Recreos (Horario)": formatMinutesAsHoursMinutes(breakdown.breakMinutes),
      "No Lectivas": formatMinutesAsHoursMinutes(breakdown.nonTeachingMinutes),
      "Estado MINEDUC": estadoMineduc,
      "Bloques Asignados": assigned.length,
      "Bloques Disponibles": totalAvail,
      Observaciones: t.notes ?? "",
    };
  });
  const wsSummary = XLSX.utils.json_to_sheet(sanitizeRecordsForExcel(summaryRows));
  wsSummary["!cols"] = [
    { wch: 28 },
    { wch: 26 },
    { wch: 16 },
    { wch: 30 },
    { wch: 42 },
    { wch: 18 },
    { wch: 18 },
    { wch: 15 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 20 },
    { wch: 18 },
    { wch: 20 },
    { wch: 40 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, "Resumen_Docentes");

  // 2) One sheet per course
  for (const course of data.courses) {
    const homeroom = getHomeroomTeacherForCourse(data.teachers, course.id);
    const matrix = buildCourseMatrixCells(data, course);
    const aoa: string[][] = [
      [`${data.institutionName} · Comuna de ${data.commune}`],
      [
        course.name,
        SPECIALTY_LABELS[course.specialty],
        `Profesor Jefe: ${homeroom?.name ?? "Sin asignar"}`,
      ],
      [],
      ["Hora", ...DAYS_OF_WEEK.map((d) => d.label)],
      ...matrix.cells.map((row) => row.map((c) => (c.skip ? "" : c.text))),
    ];
    const ws = XLSX.utils.aoa_to_sheet(sanitizeAoaForExcel(aoa));
    ws["!cols"] = scheduleCols;
    const merges = buildExcelMerges(matrix.cells, 4);
    if (merges.length > 0) ws["!merges"] = merges;
    const safeSheet = `Curso_${course.grade}${course.section}`.replace(
      /[^a-zA-Z0-9_]+/g,
      ""
    );
    XLSX.utils.book_append_sheet(wb, ws, safeSheet.slice(0, 31));
  }

  // 3) Flat master table for pivot tables
  const masterRows = data.entries.map((e) => {
    const course = courseMap.get(e.courseId);
    const block = blockMap.get(e.blockId);
    const subject = subjectMap.get(e.subjectId);
    const teacher = teacherMap.get(e.teacherId);
    const secondaryTeacher = e.secondaryTeacherId
      ? teacherMap.get(e.secondaryTeacherId)
      : undefined;
    const support = e.supportTeacherId
      ? teacherMap.get(e.supportTeacherId)
      : undefined;
    const daySched = block ? getBlockScheduleForDay(block, e.day) : null;
    return {
      Curso: course?.name ?? e.courseId,
      Especialidad: course ? SPECIALTY_LABELS[course.specialty] : "",
      Día: dayMap.get(e.day) ?? e.day,
      Bloque: block?.label ?? e.blockId,
      Horario: daySched ? `${daySched.startTime} - ${daySched.endTime}` : "",
      "Hrs Ped.": block?.pedagogicalHours ?? 2,
      Asignatura: subject?.name ?? e.subjectId,
      "Profesor Titular": teacher?.name ?? e.teacherId,
      "Prof. División 2": secondaryTeacher?.name ?? "—",
      "Ed. Diferencial (PIE)": support?.name ?? "—",
      Sala: e.room ?? "",
      "Sala División 2": e.secondaryRoom ?? "—",
    };
  });
  const wsMaster = XLSX.utils.json_to_sheet(sanitizeRecordsForExcel(masterRows));
  wsMaster["!cols"] = [
    { wch: 15 },
    { wch: 32 },
    { wch: 12 },
    { wch: 12 },
    { wch: 15 },
    { wch: 10 },
    { wch: 34 },
    { wch: 26 },
    { wch: 26 },
    { wch: 26 },
    { wch: 22 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMaster, "Base_Consolidada");

  XLSX.writeFile(
    wb,
    `Horarios_Consolidado_Liceo_TP_Guacolda_${data.academicYear}.xlsx`
  );
}
