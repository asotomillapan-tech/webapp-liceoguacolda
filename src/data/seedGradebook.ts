import {
  GradeRecord,
  GradebookData,
  SchoolData,
  Student,
} from "../types/schedule";
import { getOrderedSubjectsForCourse, truncateToTenth } from "../utils/gradesRules";

const SAMPLE_NAMES: Array<{
  apellidoPaterno: string;
  apellidoMaterno: string;
  nombres: string;
}> = [
  { apellidoPaterno: "Aguilera", apellidoMaterno: "Soto", nombres: "Camila Sofía" },
  { apellidoPaterno: "Antinao", apellidoMaterno: "Catrileo", nombres: "Benjamín Andrés" },
  { apellidoPaterno: "Barra", apellidoMaterno: "Muñoz", nombres: "Valentina Paz" },
  { apellidoPaterno: "Bustamante", apellidoMaterno: "Rojas", nombres: "Matías Ignacio" },
  { apellidoPaterno: "Catrileo", apellidoMaterno: "Melinao", nombres: "Fernanda Belén" },
  { apellidoPaterno: "Colihuinca", apellidoMaterno: "Painequeo", nombres: "Diego Alonso" },
  { apellidoPaterno: "Curiqueo", apellidoMaterno: "Llanquileo", nombres: "Antonia Emilia" },
  { apellidoPaterno: "Fuentes", apellidoMaterno: "Morales", nombres: "Joaquín Alejandro" },
  { apellidoPaterno: "González", apellidoMaterno: "Vargas", nombres: "Martina Isabel" },
  { apellidoPaterno: "Huichacura", apellidoMaterno: "Nahuelpán", nombres: "Tomás Eduardo" },
  { apellidoPaterno: "Melinao", apellidoMaterno: "Quilaqueo", nombres: "Constanza Andrea" },
  { apellidoPaterno: "Millapan", apellidoMaterno: "Sandoval", nombres: "Lucas Gabriel" },
];

// Deterministic pseudo-random helper so sample data is identical on every load
function seededUnit(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

function clampGrade(val: number): number {
  const clamped = Math.max(2.0, Math.min(7.0, val));
  return truncateToTenth(clamped);
}

/**
 * Generates realistic sample rosters and grades for testing ("alumnos de prueba"):
 * - Every subject starts with 1 visible column per semester (Nota 1), matching the HUD rule.
 * - First 4 courses (or courses with index % 2 === 0) include both S1 and S2 Nota 1 grades
 *   so annual truncation is demonstrated immediately.
 * - Remaining courses include S1 Nota 1 only so the partial-S1 annual fallback is demonstrated.
 * - Deterministic profiles per student index ensure the Decree of Evaluation covers:
 *   0 rojos (Promovido), 1 rojo >= 4.5 (En norma), 1 rojo < 4.5 (Riesgo),
 *   2 rojos < 5.0 (Riesgo), and 3+ rojos (Reprueba automático).
 */
export function createSampleGradebook(data: SchoolData): GradebookData {
  const students: Student[] = [];
  const grades: GradeRecord[] = [];

  data.courses.forEach((course, cIdx) => {
    // Exclude non-academic "Consejo de Curso" subjects from initial sample grades
    const subjects = getOrderedSubjectsForCourse(data, course.id).filter(
      (s) => !s.jefaturaKind
    );
    const hasSecondSemester = cIdx % 2 === 0;

    // Take 10 students per course with slight rotation so courses feel distinct
    const courseStudentCount = 10;
    for (let sIdx = 0; sIdx < courseStudentCount; sIdx++) {
      const template = SAMPLE_NAMES[(sIdx + cIdx) % SAMPLE_NAMES.length];
      const studentId = `st-${course.id}-${String(sIdx + 1).padStart(2, "0")}`;
      students.push({
        id: studentId,
        courseId: course.id,
        apellidoPaterno: template.apellidoPaterno,
        apellidoMaterno: template.apellidoMaterno,
        nombres: template.nombres,
      });

      // Target academic profile per student slot
      let profileBase = 5.4;
      let forcedRedCount = 0;
      if (sIdx === 0) {
        profileBase = 6.3;
        forcedRedCount = 0;
      } else if (sIdx === 1) {
        // 1 rojo with strong general average (>= 4.5) -> En norma
        profileBase = 5.5;
        forcedRedCount = 1;
      } else if (sIdx === 2) {
        // 1 rojo with lower average (< 4.5) -> Riesgo
        profileBase = 4.2;
        forcedRedCount = 1;
      } else if (sIdx === 3) {
        // 2 rojos with average < 5.0 -> Riesgo
        profileBase = 4.6;
        forcedRedCount = 2;
      } else if (sIdx === 4 && cIdx < 4) {
        // 3 rojos -> Reprueba automático (in a subset of courses for realistic distribution)
        profileBase = 4.4;
        forcedRedCount = 3;
      } else {
        profileBase = 4.9 + (sIdx % 4) * 0.4;
        forcedRedCount = 0;
      }

      subjects.forEach((subj, subjIdx) => {
        const seedBase = (cIdx + 1) * 1000 + (sIdx + 1) * 97 + (subjIdx + 1) * 17;
        const jitter1 = (seededUnit(seedBase) - 0.5) * 1.1;
        const jitter2 = (seededUnit(seedBase + 53) - 0.5) * 1.0;

        let s1Val: number;
        let s2Val: number;
        if (subjIdx < forcedRedCount) {
          // Force failing average in the first N subjects
          s1Val = clampGrade(3.0 + seededUnit(seedBase + 7) * 0.8);
          s2Val = clampGrade(3.1 + seededUnit(seedBase + 19) * 0.7);
        } else {
          // Keep slightly harder distribution for Math/Science/English so rankings look natural
          const difficultyOffset = /matem|f[ií]sica|qu[ií]m|ingl/i.test(subj.name)
            ? -0.35
            : /artes|educaci[oó]n f|gastron|p[aá]rvul/i.test(subj.name)
              ? 0.35
              : 0;
          s1Val = clampGrade(profileBase + difficultyOffset + jitter1);
          s2Val = clampGrade(profileBase + difficultyOffset + jitter2);
          if (forcedRedCount > 0 && s1Val < 4.1) s1Val = 4.3;
          if (forcedRedCount > 0 && s2Val < 4.1) s2Val = 4.2;
        }

        grades.push({
          studentId,
          courseId: course.id,
          subjectId: subj.id,
          semester: 1,
          slotIndex: 0,
          value: s1Val,
        });

        if (hasSecondSemester) {
          grades.push({
            studentId,
            courseId: course.id,
            subjectId: subj.id,
            semester: 2,
            slotIndex: 0,
            value: s2Val,
          });
        }
      });
    }
  });

  return {
    students,
    columns: [],
    grades,
    subjectOrderByCourse: {},
  };
}
