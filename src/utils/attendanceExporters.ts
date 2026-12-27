import {
  Course,
  DailyAttendanceRecord,
  SchoolData,
  Student,
} from "../types/schedule";
import {
  computeStudentAttendanceStats,
  formatMonthLabelEs,
  formatPercent,
  getMonthSchoolDays,
} from "./attendanceRules";
import { formatStudentFullName, getStudentsForCourse } from "./gradesRules";

async function loadPdfLibs() {
  const [{ jsPDF }, autoTableMod] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const autoTable = autoTableMod.default;
  return { jsPDF, autoTable };
}

function addFooter(
  doc: InstanceType<typeof import("jspdf").jsPDF>,
  pageWidth: number,
  pageHeight: number
) {
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 126, 138);
    doc.text(
      `Intranet Liceo Guacolda · Chol-Chol · Asistencia oficial (P/A)`,
      14,
      pageHeight - 8
    );
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, pageHeight - 8, {
      align: "right",
    });
  }
}

export async function exportMonthlyAttendancePDF(
  data: SchoolData,
  course: Course,
  monthIso: string,
  records: DailyAttendanceRecord[]
): Promise<void> {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const days = getMonthSchoolDays(monthIso);
  const students = getStudentsForCourse(data.gradebook, course.id);
  const lookup = new Map<string, "P" | "A">();
  for (const r of records) {
    if (r.courseId === course.id && r.dateIso.startsWith(monthIso)) {
      lookup.set(`${r.studentId}|${r.dateIso}`, r.status);
    }
  }

  doc.setFontSize(13);
  doc.setTextColor(17, 19, 24);
  doc.text(
    `Planilla Mensual de Asistencia · ${course.name}`,
    14,
    14
  );
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text(
    `${data.institutionName} · ${formatMonthLabelEs(monthIso)} · P = Presente · A = Ausente`,
    14,
    20
  );

  const head = [
    [
      "Estudiante",
      ...days.map((d) => `${d.weekdayShort}\n${d.dayLabel}`),
      "P",
      "A",
      "% Asist.",
    ],
  ];

  const body = students.map((student) => {
    const stats = computeStudentAttendanceStats(records, student.id, {
      courseId: course.id,
      month: monthIso,
    });
    return [
      formatStudentFullName(student),
      ...days.map((d) => lookup.get(`${student.id}|${d.dateIso}`) ?? ""),
      String(stats.presentCount),
      String(stats.absentCount),
      formatPercent(stats.percent),
    ];
  });

  autoTable(doc, {
    startY: 25,
    head,
    body,
    theme: "grid",
    styles: {
      fontSize: 6.8,
      cellPadding: 1.5,
      textColor: [17, 19, 24],
      halign: "center",
      valign: "middle",
    },
    headStyles: {
      fillColor: [17, 19, 24],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 6.5,
    },
    columnStyles: {
      0: { halign: "left", cellWidth: 52 },
    },
    didParseCell: (hookData) => {
      if (hookData.section === "body") {
        const text = String(hookData.cell.raw ?? "");
        if (text === "A") {
          hookData.cell.styles.textColor = [185, 28, 28];
          hookData.cell.styles.fontStyle = "bold";
          hookData.cell.styles.fillColor = [254, 242, 242];
        } else if (text === "P") {
          hookData.cell.styles.textColor = [21, 128, 61];
        }
        if (hookData.column.index === head[0].length - 1) {
          const rawNum = parseFloat(text.replace(",", ".").replace("%", ""));
          if (!Number.isNaN(rawNum) && rawNum < 85) {
            hookData.cell.styles.textColor = [185, 28, 28];
            hookData.cell.styles.fontStyle = "bold";
          }
        }
      }
    },
    margin: { left: 10, right: 10, bottom: 14 },
  });

  addFooter(doc, doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight());
  doc.save(`Asistencia_${course.name.replace(/\s+/g, "_")}_${monthIso}.pdf`);
}

export async function exportStudentAttendancePDF(
  data: SchoolData,
  course: Course,
  student: Student,
  records: DailyAttendanceRecord[]
): Promise<void> {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const studentRecords = records
    .filter((r) => r.studentId === student.id && r.courseId === course.id)
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  const totalStats = computeStudentAttendanceStats(records, student.id, {
    courseId: course.id,
  });

  doc.setFontSize(14);
  doc.setTextColor(17, 19, 24);
  doc.text("Informe Individual de Asistencia", 14, 18);
  doc.setFontSize(10);
  doc.setTextColor(75, 85, 99);
  doc.text(`Estudiante: ${formatStudentFullName(student)}`, 14, 26);
  doc.text(`Curso: ${course.name} · Año ${data.academicYear}`, 14, 32);
  doc.text(
    `Resumen anual: ${totalStats.presentCount} presentes · ${totalStats.absentCount} ausentes · Asistencia: ${formatPercent(totalStats.percent)}${totalStats.isLowAttendance ? " (Bajo 85% — Decreto 67)" : ""}`,
    14,
    38
  );

  // Group by month
  const months = Array.from(
    new Set(studentRecords.map((r) => r.dateIso.slice(0, 7)))
  ).sort();

  const summaryRows = months.map((m) => {
    const st = computeStudentAttendanceStats(records, student.id, {
      courseId: course.id,
      month: m,
    });
    return [
      formatMonthLabelEs(m),
      String(st.presentCount),
      String(st.absentCount),
      String(st.totalDays),
      formatPercent(st.percent),
      st.isLowAttendance ? "Bajo 85%" : "En norma",
    ];
  });

  autoTable(doc, {
    startY: 45,
    head: [["Mes", "Presentes", "Ausentes", "Días reg.", "% Asist.", "Estado"]],
    body:
      summaryRows.length > 0
        ? summaryRows
        : [["Sin registros todavía", "0", "0", "0", "—", "—"]],
    theme: "striped",
    headStyles: { fillColor: [17, 19, 24], textColor: [255, 255, 255] },
    styles: { fontSize: 9, halign: "center" },
    columnStyles: { 0: { halign: "left" } },
    margin: { left: 14, right: 14 },
  });

  const absences = studentRecords.filter((r) => r.status === "A");
  if (absences.length > 0) {
    const nextY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 90) + 10;
    doc.setFontSize(11);
    doc.setTextColor(17, 19, 24);
    doc.text("Detalle de inasistencias registradas", 14, nextY);

    autoTable(doc, {
      startY: nextY + 4,
      head: [["Fecha", "Registrado por"]],
      body: absences.map((r) => [r.dateIso, r.recordedByName]),
      theme: "grid",
      headStyles: { fillColor: [165, 0, 14], textColor: [255, 255, 255] },
      styles: { fontSize: 8.5 },
      margin: { left: 14, right: 14 },
    });
  }

  addFooter(doc, doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight());
  doc.save(
    `Asistencia_${student.apellidoPaterno}_${course.name.replace(/\s+/g, "_")}.pdf`
  );
}
