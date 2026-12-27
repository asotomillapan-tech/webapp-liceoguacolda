import type { jsPDF as JsPDFType } from "jspdf";
import {
  Course,
  DailyAttendanceRecord,
  GradePeriod,
  SPECIALTY_LABELS,
  SchoolData,
  Student,
  Subject,
} from "../types/schedule";
import {
  computeStudentAttendanceStats,
  formatPercent,
  getLocalChileTodayIso,
} from "./attendanceRules";
import {
  calculateSemesterSubjectAverage,
  computeCourseStatistics,
  computeGeneralStatistics,
  formatGrade,
  formatStudentFullName,
  getColumnConfig,
  getCourseSummaries,
  getGradebook,
  getStudentsForCourse,
  makeGradeKey,
  buildGradeLookup,
  calculateAnnualSubjectAverage,
} from "./gradesRules";
import { getHomeroomTeacherForCourse } from "./schedulerRules";

async function loadPdfTools() {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  return { jsPDF, autoTable };
}

function formatDateCl(): string {
  return new Date().toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function safeSlug(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function periodLabel(period: GradePeriod): string {
  if (period === "s1") return "1º Semestre";
  if (period === "s2") return "2º Semestre";
  return "Anual";
}

function drawInstitutionalHeader(
  doc: JsPDFType,
  title: string,
  subtitle: string
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  // Crimson accent bar at top
  doc.setFillColor(165, 0, 14);
  doc.rect(0, 0, pageWidth, 8, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(165, 0, 14);
  doc.text(
    "LICEO INTERCULTURAL TÉCNICO PROFESIONAL GUACOLDA · CHOL-CHOL",
    14,
    18
  );

  doc.setFontSize(14);
  doc.setTextColor(17, 19, 24);
  doc.text(title, 14, 26);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text(`${subtitle}  ·  Emitido el ${formatDateCl()}`, 14, 32);

  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.3);
  doc.line(14, 35, pageWidth - 14, 35);
}

function drawFooter(doc: JsPDFType) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(156, 163, 175);
    doc.text(
      "Intranet Liceo Guacolda · Sistema de Calificaciones (Truncado a la décima)",
      14,
      pageHeight - 8
    );
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, pageHeight - 8, {
      align: "right",
    });
  }
}

export async function exportStudentReportPDF(
  data: SchoolData,
  courseId: string,
  studentId: string,
  attendanceRecords: DailyAttendanceRecord[] = [],
  asOfDateIso?: string
): Promise<void> {
  const course = data.courses.find((c) => c.id === courseId);
  const gb = getGradebook(data);
  const student = gb.students.find((s) => s.id === studentId);
  if (!course || !student) return;

  const issuanceDateIso = asOfDateIso || getLocalChileTodayIso();
  const attendanceStats = computeStudentAttendanceStats(
    attendanceRecords,
    student.id,
    { courseId: course.id, untilDateIso: issuanceDateIso }
  );

  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
  const homeroom = getHomeroomTeacherForCourse(data.teachers, course.id);
  const { subjects, summaries } = getCourseSummaries(data, courseId, "anual");
  const summary = summaries.find((s) => s.student.id === studentId);
  if (!summary) return;

  drawInstitutionalHeader(
    doc,
    "Informe Individual de Calificaciones",
    `${formatStudentFullName(student)}  ·  ${course.name} (${SPECIALTY_LABELS[course.specialty]})`
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(55, 65, 81);
  doc.text(
    `Profesor(a) Jefe: ${homeroom?.name ?? "Sin asignar"}   ·   Año académico: ${data.academicYear}`,
    14,
    41
  );

  const lookup = buildGradeLookup(gb);
  const rows = subjects.map((subj) => {
    const entry = summary.subjects.find((x) => x.subjectId === subj.id);
    const s1Cols = getColumnConfig(gb, courseId, subj.id, 1).count;
    const s2Cols = getColumnConfig(gb, courseId, subj.id, 2).count;
    const s1Notes: string[] = [];
    for (let i = 0; i < s1Cols; i++) {
      const v = lookup.get(makeGradeKey(student.id, courseId, subj.id, 1, i));
      if (v !== undefined) s1Notes.push(formatGrade(v));
    }
    const s2Notes: string[] = [];
    for (let i = 0; i < s2Cols; i++) {
      const v = lookup.get(makeGradeKey(student.id, courseId, subj.id, 2, i));
      if (v !== undefined) s2Notes.push(formatGrade(v));
    }
    const finalLabel =
      entry?.value !== null && entry?.value !== undefined
        ? entry.isPartialS1
          ? `${formatGrade(entry.value)} *`
          : formatGrade(entry.value)
        : "—";

    return [
      subj.name,
      s1Notes.join("  ") || "—",
      formatGrade(entry?.s1),
      s2Notes.join("  ") || "—",
      formatGrade(entry?.s2),
      finalLabel,
    ];
  });

  autoTable(doc, {
    startY: 46,
    head: [["Asignatura", "Notas S1", "Prom. S1", "Notas S2", "Prom. S2", "Final"]],
    body: rows,
    theme: "grid",
    headStyles: {
      fillColor: [17, 19, 24],
      textColor: [255, 255, 255],
      fontSize: 8.5,
      halign: "center",
    },
    styles: {
      fontSize: 8,
      cellPadding: 2.6,
      textColor: [17, 19, 24],
      valign: "middle",
    },
    columnStyles: {
      0: { halign: "left", cellWidth: 58 },
      1: { halign: "center", cellWidth: 34 },
      2: { halign: "center", cellWidth: 18, fontStyle: "bold" },
      3: { halign: "center", cellWidth: 34 },
      4: { halign: "center", cellWidth: 18, fontStyle: "bold" },
      5: { halign: "center", cellWidth: 20, fontStyle: "bold" },
    },
    didParseCell: (hookData) => {
      if (hookData.section === "body" && [2, 4, 5].includes(hookData.column.index)) {
        const raw = String(hookData.cell.raw ?? "").replace(",", ".").replace("*", "").trim();
        const num = Number.parseFloat(raw);
        if (Number.isFinite(num) && num < 4.0) {
          hookData.cell.styles.textColor = [185, 28, 28];
        }
      }
    },
  });

  const rawFinalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? 150;
  const pageHeight = doc.internal.pageSize.getHeight();
  const neededHeight = summary.hasPartialS1Only ? 78 : 72;
  let summaryTopY = rawFinalY + 6;
  if (summaryTopY + neededHeight > pageHeight - 14) {
    doc.addPage();
    summaryTopY = 20;
  }

  doc.setFillColor(246, 247, 249);
  doc.roundedRect(14, summaryTopY, 188, 36, 2, 2, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(17, 19, 24);
  doc.text(
    `Promedio General Final: ${formatGrade(summary.annualAverage)}${
      summary.hasPartialS1Only ? "  (Parcial S1)" : ""
    }`,
    19,
    summaryTopY + 8
  );

  // Attendance percentage up to issuance date
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  if (attendanceStats.totalDays === 0) {
    doc.setTextColor(75, 85, 99);
    doc.text(
      `Asistencia acumulada al ${formatDateCl()}: Sin registros`,
      19,
      summaryTopY + 15
    );
  } else {
    doc.setTextColor(
      attendanceStats.isLowAttendance ? 185 : 21,
      attendanceStats.isLowAttendance ? 28 : 128,
      attendanceStats.isLowAttendance ? 28 : 61
    );
    const attDetail = `${attendanceStats.presentCount} presentes de ${attendanceStats.totalDays} días registrados${
      attendanceStats.isLowAttendance ? " · Bajo mínimo 85% (Decreto 67)" : ""
    }`;
    doc.text(
      `Asistencia al ${formatDateCl()}: ${formatPercent(attendanceStats.percent)}  (${attDetail})`,
      19,
      summaryTopY + 15
    );
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(
    summary.risk.isAtRisk ? 185 : 21,
    summary.risk.isAtRisk ? 28 : 128,
    summary.risk.isAtRisk ? 28 : 61
  );
  doc.text(
    `Situación Decreto de Evaluación: ${summary.risk.label}`,
    19,
    summaryTopY + 23
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(75, 85, 99);
  doc.text(summary.risk.detail, 19, summaryTopY + 29);

  if (summary.hasPartialS1Only) {
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text(
      "* Promedio anual provisorio calculado con el promedio truncado del 1º Semestre.",
      14,
      summaryTopY + 41
    );
  }

  // Signature lines positioned safely below the summary card
  const sigY = Math.min(pageHeight - 20, summaryTopY + (summary.hasPartialS1Only ? 60 : 56));
  doc.setDrawColor(156, 163, 175);
  doc.line(25, sigY, 85, sigY);
  doc.line(125, sigY, 185, sigY);
  doc.setFontSize(8);
  doc.setTextColor(75, 85, 99);
  doc.text(homeroom?.name ?? "Profesor(a) Jefe", 55, sigY + 5, { align: "center" });
  doc.text("Jefatura UTP / Dirección", 155, sigY + 5, { align: "center" });

  drawFooter(doc);
  doc.save(
    `Informe_Notas_${safeSlug(student.apellidoPaterno)}_${safeSlug(course.name)}.pdf`
  );
}

export async function exportCourseGradesSummaryPDF(
  data: SchoolData,
  courseId: string,
  period: GradePeriod
): Promise<void> {
  const course = data.courses.find((c) => c.id === courseId);
  if (!course) return;
  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "letter" });
  const homeroom = getHomeroomTeacherForCourse(data.teachers, course.id);
  const { subjects, summaries } = getCourseSummaries(data, courseId, period);

  drawInstitutionalHeader(
    doc,
    `Resumen de Calificaciones — ${course.name} (${periodLabel(period)})`,
    `${SPECIALTY_LABELS[course.specialty]}  ·  Prof. Jefe: ${homeroom?.name ?? "Sin asignar"}`
  );

  const head = [
    [
      "Estudiante",
      ...subjects.map((s) => s.code),
      "Prom.",
      "Rojos",
      "Estado",
    ],
  ];

  const body = summaries.map((s) => [
    formatStudentFullName(s.student),
    ...s.subjects.map((entry) => formatGrade(entry.value)),
    formatGrade(s.periodAverage),
    String(s.redCount),
    s.risk.shortLabel,
  ]);

  autoTable(doc, {
    startY: 40,
    head,
    body,
    theme: "grid",
    headStyles: {
      fillColor: [17, 19, 24],
      textColor: [255, 255, 255],
      fontSize: 7.2,
      halign: "center",
    },
    styles: {
      fontSize: 7,
      cellPadding: 1.8,
      textColor: [17, 19, 24],
      halign: "center",
    },
    columnStyles: {
      0: { halign: "left", cellWidth: 52 },
    },
    didParseCell: (hookData) => {
      if (hookData.section !== "body") return;
      const lastIdx = head[0].length - 1;
      if (hookData.column.index >= 1 && hookData.column.index <= lastIdx - 2) {
        const raw = String(hookData.cell.raw ?? "").replace(",", ".");
        const num = Number.parseFloat(raw);
        if (Number.isFinite(num) && num < 4.0) {
          hookData.cell.styles.textColor = [185, 28, 28];
          hookData.cell.styles.fontStyle = "bold";
        }
      }
      if (hookData.column.index === lastIdx) {
        const text = String(hookData.cell.raw ?? "");
        if (text.includes("Riesgo") || text.includes("Reprueba")) {
          hookData.cell.styles.textColor = [185, 28, 28];
          hookData.cell.styles.fontStyle = "bold";
        }
      }
    },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? 140;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(75, 85, 99);
  const legend = subjects.map((s) => `${s.code}: ${s.name}`).join("  ·  ");
  const wrapped = doc.splitTextToSize(legend, 250);
  doc.text(wrapped, 14, Math.min(198, finalY + 6));

  drawFooter(doc);
  doc.save(`Resumen_Notas_${safeSlug(course.name)}_${period}.pdf`);
}

export async function exportSubjectGradeSheetPDF(
  data: SchoolData,
  course: Course,
  subject: Subject
): Promise<void> {
  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "letter" });
  const gb = getGradebook(data);
  const students = getStudentsForCourse(gb, course.id);
  const lookup = buildGradeLookup(gb);
  const s1Count = getColumnConfig(gb, course.id, subject.id, 1).count;
  const s2Count = getColumnConfig(gb, course.id, subject.id, 2).count;

  drawInstitutionalHeader(
    doc,
    `Planilla de Calificaciones — ${subject.name} (${course.name})`,
    `${SPECIALTY_LABELS[course.specialty]}  ·  Año ${data.academicYear}`
  );

  const head = [
    [
      "Estudiante",
      ...Array.from({ length: s1Count }, (_, i) => `S1 N${i + 1}`),
      "P. S1",
      ...Array.from({ length: s2Count }, (_, i) => `S2 N${i + 1}`),
      "P. S2",
      "Final",
    ],
  ];

  const body = students.map((st: Student) => {
    const s1Notes = Array.from({ length: s1Count }, (_, i) =>
      formatGrade(lookup.get(makeGradeKey(st.id, course.id, subject.id, 1, i)))
    );
    const s2Notes = Array.from({ length: s2Count }, (_, i) =>
      formatGrade(lookup.get(makeGradeKey(st.id, course.id, subject.id, 2, i)))
    );
    const p1 = calculateSemesterSubjectAverage(gb, st.id, course.id, subject.id, 1, lookup);
    const p2 = calculateSemesterSubjectAverage(gb, st.id, course.id, subject.id, 2, lookup);
    const ann = calculateAnnualSubjectAverage(gb, st.id, course.id, subject.id, lookup);
    return [
      formatStudentFullName(st),
      ...s1Notes,
      formatGrade(p1),
      ...s2Notes,
      formatGrade(p2),
      formatGrade(ann.value),
    ];
  });

  autoTable(doc, {
    startY: 40,
    head,
    body,
    theme: "grid",
    headStyles: {
      fillColor: [17, 19, 24],
      textColor: [255, 255, 255],
      fontSize: 7.5,
      halign: "center",
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      textColor: [17, 19, 24],
      halign: "center",
    },
    columnStyles: {
      0: { halign: "left", cellWidth: 64 },
    },
    didParseCell: (hookData) => {
      if (hookData.section === "body" && hookData.column.index >= 1) {
        const raw = String(hookData.cell.raw ?? "").replace(",", ".");
        const num = Number.parseFloat(raw);
        if (Number.isFinite(num) && num < 4.0) {
          hookData.cell.styles.textColor = [185, 28, 28];
          hookData.cell.styles.fontStyle = "bold";
        }
      }
    },
  });

  drawFooter(doc);
  doc.save(
    `Planilla_${safeSlug(subject.name)}_${safeSlug(course.name)}.pdf`
  );
}

export async function exportGeneralStatsPDF(
  data: SchoolData,
  period: GradePeriod
): Promise<void> {
  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
  const stats = computeGeneralStatistics(data, period);

  drawInstitutionalHeader(
    doc,
    `Estadísticas Generales de Rendimiento (${periodLabel(period)})`,
    `Año académico ${data.academicYear}  ·  ${data.courses.length} cursos  ·  ${stats.totalStudents} estudiantes`
  );

  autoTable(doc, {
    startY: 41,
    head: [["Estudiantes", "Prom. General", "En Riesgo", "Reprueba Auto.", "Notas < 4,0", "Prom. < 4,0"]],
    body: [[
      String(stats.totalStudents),
      formatGrade(stats.generalAverage),
      String(stats.totalAtRisk),
      String(stats.totalAutoFail),
      String(stats.totalFailingGrades),
      String(stats.totalFailingAverages),
    ]],
    theme: "grid",
    headStyles: { fillColor: [165, 0, 14], textColor: [255, 255, 255], fontSize: 8, halign: "center" },
    styles: { fontSize: 10, fontStyle: "bold", halign: "center", textColor: [17, 19, 24] },
  });

  const y1 =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? 60;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(17, 19, 24);
  doc.text("Rendimiento por Asignatura (ordenado por mayor cantidad de notas < 4,0)", 14, y1 + 9);

  autoTable(doc, {
    startY: y1 + 12,
    head: [["Asignatura", "Código", "Promedio", "Notas < 4,0", "Promedios < 4,0", "Evaluados"]],
    body: stats.mostFailingGradesSubjects.slice(0, 18).map((s) => [
      s.subjectName,
      s.subjectCode,
      formatGrade(s.average),
      String(s.failingGradesCount),
      String(s.failingAveragesCount),
      String(s.gradedStudentCount),
    ]),
    theme: "grid",
    headStyles: { fillColor: [17, 19, 24], textColor: [255, 255, 255], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.2 },
    columnStyles: {
      2: { halign: "center", fontStyle: "bold" },
      3: { halign: "center" },
      4: { halign: "center" },
      5: { halign: "center" },
    },
  });

  const y2 =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? 150;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Resumen por Curso", 14, y2 + 9);

  autoTable(doc, {
    startY: y2 + 12,
    head: [["Curso", "Estudiantes", "Promedio", "En Riesgo", "Reprueba Auto.", "Notas < 4,0"]],
    body: stats.courseSummaries.map((c) => [
      c.courseName,
      String(c.studentCount),
      formatGrade(c.courseAverage),
      String(c.atRiskStudents.length),
      String(c.autoFailStudents.length),
      String(c.failingGradesTotal),
    ]),
    theme: "grid",
    headStyles: { fillColor: [17, 19, 24], textColor: [255, 255, 255], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.2, halign: "center" },
    columnStyles: { 0: { halign: "left" } },
  });

  drawFooter(doc);
  doc.save(`Estadisticas_Generales_Guacolda_${period}.pdf`);
}

export async function exportCourseStatsPDF(
  data: SchoolData,
  courseId: string,
  period: GradePeriod
): Promise<void> {
  const course = data.courses.find((c) => c.id === courseId);
  if (!course) return;
  const { jsPDF, autoTable } = await loadPdfTools();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
  const stats = computeCourseStatistics(data, courseId, period);
  const homeroom = getHomeroomTeacherForCourse(data.teachers, course.id);

  drawInstitutionalHeader(
    doc,
    `Estadísticas del Curso — ${course.name} (${periodLabel(period)})`,
    `${SPECIALTY_LABELS[course.specialty]}  ·  Prof. Jefe: ${homeroom?.name ?? "Sin asignar"}`
  );

  autoTable(doc, {
    startY: 41,
    head: [["Estudiantes", "Promedio Curso", "Promovidos", "En Riesgo", "Reprueba Auto.", "Notas < 4,0"]],
    body: [[
      String(stats.studentCount),
      formatGrade(stats.courseAverage),
      String(stats.promotedCount),
      String(stats.atRiskStudents.length),
      String(stats.autoFailStudents.length),
      String(stats.failingGradesTotal),
    ]],
    theme: "grid",
    headStyles: { fillColor: [165, 0, 14], textColor: [255, 255, 255], fontSize: 8, halign: "center" },
    styles: { fontSize: 10, fontStyle: "bold", halign: "center", textColor: [17, 19, 24] },
  });

  const y1 =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? 60;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(17, 19, 24);
  doc.text("Estudiantes con Riesgo de Repitencia (Decreto de Evaluación)", 14, y1 + 9);

  if (stats.atRiskStudents.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(21, 128, 61);
    doc.text("No hay estudiantes con riesgo de repitencia en este curso.", 14, y1 + 16);
  } else {
    autoTable(doc, {
      startY: y1 + 12,
      head: [["Estudiante", "Prom. Anual", "Rojos", "Situación"]],
      body: stats.atRiskStudents.map((s) => [
        formatStudentFullName(s.student),
        formatGrade(s.annualAverage),
        String(s.redCount),
        s.risk.label,
      ]),
      theme: "grid",
      headStyles: { fillColor: [185, 28, 28], textColor: [255, 255, 255], fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.2 },
      columnStyles: { 1: { halign: "center", fontStyle: "bold" }, 2: { halign: "center" } },
    });
  }

  const y2 =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? y1 + 22;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(17, 19, 24);
  doc.text("Rendimiento por Asignatura", 14, y2 + 9);

  autoTable(doc, {
    startY: y2 + 12,
    head: [["Asignatura", "Promedio", "Notas < 4,0", "Promedios < 4,0"]],
    body: stats.bestSubjects.map((s) => [
      s.subjectName,
      formatGrade(s.average),
      String(s.failingGradesCount),
      String(s.failingAveragesCount),
    ]),
    theme: "grid",
    headStyles: { fillColor: [17, 19, 24], textColor: [255, 255, 255], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.2 },
    columnStyles: {
      1: { halign: "center", fontStyle: "bold" },
      2: { halign: "center" },
      3: { halign: "center" },
    },
  });

  drawFooter(doc);
  doc.save(`Estadisticas_${safeSlug(course.name)}_${period}.pdf`);
}
