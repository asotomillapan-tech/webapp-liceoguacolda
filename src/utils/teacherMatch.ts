import {
  DAYS_OF_WEEK,
  DayOfWeek,
  Teacher,
  TeacherRole,
  TimeBlock,
} from "../types/schedule";
import { getClassBlocksForDay } from "./schedulerRules";

export interface TeacherMatchResult {
  teacher: Teacher;
  exact: boolean;
  score: number;
}

/**
 * Normalizes a person/teacher name for accent-insensitive, case-insensitive,
 * prefix-insensitive comparison (e.g. "Prof. Ángel Soto" -> "angel soto").
 */
export function normalizeTeacherName(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(prof\.?|profesor|profesora|ed\.?|dif\.?|sr\.?|sra\.?|srta\.?)\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Finds existing teachers matching a typed account name.
 * Returns exact matches first, then partial/token matches ordered by relevance.
 */
export function findMatchingTeachers(
  teachers: Teacher[],
  query: string,
  limit = 4
): TeacherMatchResult[] {
  const normalizedQuery = normalizeTeacherName(query);
  if (normalizedQuery.length < 2) return [];

  const queryTokens = normalizedQuery.split(" ").filter((t) => t.length >= 2);
  if (queryTokens.length === 0) return [];

  const results: TeacherMatchResult[] = [];

  for (const teacher of teachers) {
    const normalizedTeacher = normalizeTeacherName(teacher.name);
    if (!normalizedTeacher) continue;

    if (normalizedTeacher === normalizedQuery) {
      results.push({ teacher, exact: true, score: 100 });
      continue;
    }

    if (
      normalizedTeacher.includes(normalizedQuery) ||
      normalizedQuery.includes(normalizedTeacher)
    ) {
      results.push({ teacher, exact: false, score: 80 });
      continue;
    }

    const teacherTokens = normalizedTeacher.split(" ");
    let matchedTokens = 0;
    for (const qt of queryTokens) {
      if (teacherTokens.some((tt) => tt.startsWith(qt) || qt.startsWith(tt))) {
        matchedTokens += 1;
      }
    }

    if (matchedTokens > 0) {
      const ratio = matchedTokens / Math.max(queryTokens.length, teacherTokens.length);
      const score = Math.round(40 + ratio * 35);
      if (matchedTokens === queryTokens.length || matchedTokens >= 2 || ratio >= 0.5) {
        results.push({ teacher, exact: false, score });
      }
    }
  }

  return results
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.teacher.name.localeCompare(b.teacher.name, "es-CL");
    })
    .slice(0, limit);
}

/**
 * Builds a complete Teacher profile from the minimal quick-create fields
 * (name, role asignatura|diferencial, optional homeroomCourseId).
 */
export function buildQuickTeacherProfile(params: {
  name: string;
  role: TeacherRole;
  homeroomCourseId: string | null;
  blocks: TimeBlock[];
}): Teacher {
  const trimmedName = params.name.trim();
  const availability = {} as Record<DayOfWeek, string[]>;
  for (const day of DAYS_OF_WEEK) {
    availability[day.id] = getClassBlocksForDay(params.blocks, day.id).map(
      (b) => b.id
    );
  }

  const homeroomId =
    params.role === "asignatura" && params.homeroomCourseId
      ? params.homeroomCourseId
      : null;

  const uniqueSuffix = `${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;

  return {
    id: `t-custom-${uniqueSuffix}`,
    name: trimmedName,
    email: "",
    role: params.role,
    systemRole: homeroomId ? "profesor_jefe" : "docente",
    subjectIds: [],
    courseIds: homeroomId ? [homeroomId] : [],
    homeroomCourseId: homeroomId,
    chronologicalHours: 44,
    maxWeeklyBlocks: 16,
    availability,
  };
}
