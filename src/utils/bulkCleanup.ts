import type { GradebookData, SchoolData } from "../types/schedule";

export type BulkDeleteEntityType = "teachers" | "students" | "courses";

export interface BulkDeleteImpactSummary {
  entityType: BulkDeleteEntityType;
  targetCount: number;
  removedEntriesCount: number;
  removedRequirementsCount: number;
  removedStudentsCount: number;
  removedGradesCount: number;
  clearedSupportLinksCount: number;
  clearedHomeroomsCount: number;
}

export interface BulkDeleteResult {
  data: SchoolData;
  deletedIds: string[];
  removedStudentIds: string[];
  impact: BulkDeleteImpactSummary;
}

function getSafeGradebook(data: SchoolData): GradebookData {
  return (
    data.gradebook ?? {
      students: [],
      columns: [],
      grades: [],
      subjectOrderByCourse: {},
    }
  );
}

/**
 * Computes the exact cascade impact and returns a new SchoolData without the selected
 * teachers, students, or courses (and all dependent entries, requirements, grades, etc.).
 * Pure function shared by client preview and server-authoritative persistence.
 */
export function bulkDeleteFromSchoolData(
  data: SchoolData,
  entityType: BulkDeleteEntityType,
  rawIds: ReadonlyArray<string>
): BulkDeleteResult {
  const idSet = new Set(
    rawIds.map((id) => String(id).trim()).filter((id) => id.length > 0)
  );
  const gb = getSafeGradebook(data);

  if (entityType === "teachers") {
    const existingIds = data.teachers
      .filter((t) => idSet.has(t.id))
      .map((t) => t.id);
    const deleteSet = new Set(existingIds);

    let removedEntriesCount = 0;
    let clearedSupportLinksCount = 0;
    const nextEntries = data.entries
      .filter((e) => {
        if (deleteSet.has(e.teacherId)) {
          removedEntriesCount += 1;
          return false;
        }
        return true;
      })
      .map((e) => {
        if (e.supportTeacherId && deleteSet.has(e.supportTeacherId)) {
          clearedSupportLinksCount += 1;
          return { ...e, supportTeacherId: null };
        }
        return e;
      });

    const nextRequirements = data.requirements.map((r) => ({
      ...r,
      preferredTeacherId:
        r.preferredTeacherId && deleteSet.has(r.preferredTeacherId)
          ? undefined
          : r.preferredTeacherId,
      supportTeacherId:
        r.supportTeacherId && deleteSet.has(r.supportTeacherId)
          ? undefined
          : r.supportTeacherId,
    }));

    const nextData: SchoolData = {
      ...data,
      teachers: data.teachers.filter((t) => !deleteSet.has(t.id)),
      entries: nextEntries,
      requirements: nextRequirements,
    };

    return {
      data: nextData,
      deletedIds: existingIds,
      removedStudentIds: [],
      impact: {
        entityType,
        targetCount: existingIds.length,
        removedEntriesCount,
        removedRequirementsCount: 0,
        removedStudentsCount: 0,
        removedGradesCount: 0,
        clearedSupportLinksCount,
        clearedHomeroomsCount: 0,
      },
    };
  }

  if (entityType === "students") {
    const existingIds = gb.students
      .filter((s) => idSet.has(s.id))
      .map((s) => s.id);
    const deleteSet = new Set(existingIds);

    const nextStudents = gb.students.filter((s) => !deleteSet.has(s.id));
    let removedGradesCount = 0;
    const nextGrades = gb.grades.filter((g) => {
      if (deleteSet.has(g.studentId)) {
        removedGradesCount += 1;
        return false;
      }
      return true;
    });

    const nextData: SchoolData = {
      ...data,
      gradebook: {
        ...gb,
        students: nextStudents,
        grades: nextGrades,
      },
    };

    return {
      data: nextData,
      deletedIds: existingIds,
      removedStudentIds: existingIds,
      impact: {
        entityType,
        targetCount: existingIds.length,
        removedEntriesCount: 0,
        removedRequirementsCount: 0,
        removedStudentsCount: existingIds.length,
        removedGradesCount,
        clearedSupportLinksCount: 0,
        clearedHomeroomsCount: 0,
      },
    };
  }

  // entityType === "courses"
  const existingIds = data.courses
    .filter((c) => idSet.has(c.id))
    .map((c) => c.id);
  const deleteSet = new Set(existingIds);

  let removedEntriesCount = 0;
  const nextEntries = data.entries.filter((e) => {
    if (deleteSet.has(e.courseId)) {
      removedEntriesCount += 1;
      return false;
    }
    return true;
  });

  let removedRequirementsCount = 0;
  const nextRequirements = data.requirements.filter((r) => {
    if (deleteSet.has(r.courseId)) {
      removedRequirementsCount += 1;
      return false;
    }
    return true;
  });

  let clearedHomeroomsCount = 0;
  const nextTeachers = data.teachers.map((t) => {
    const clearHr = Boolean(t.homeroomCourseId && deleteSet.has(t.homeroomCourseId));
    if (clearHr) clearedHomeroomsCount += 1;
    return {
      ...t,
      homeroomCourseId: clearHr ? null : t.homeroomCourseId,
      courseIds: (t.courseIds ?? []).filter((cid) => !deleteSet.has(cid)),
    };
  });

  const removedStudentIds = gb.students
    .filter((s) => deleteSet.has(s.courseId))
    .map((s) => s.id);
  const removedStudentSet = new Set(removedStudentIds);
  const nextStudents = gb.students.filter((s) => !deleteSet.has(s.courseId));

  let removedGradesCount = 0;
  const nextGrades = gb.grades.filter((g) => {
    if (deleteSet.has(g.courseId) || removedStudentSet.has(g.studentId)) {
      removedGradesCount += 1;
      return false;
    }
    return true;
  });

  const nextColumns = gb.columns.filter((col) => !deleteSet.has(col.courseId));

  const nextOrderByCourse: Record<string, string[]> = {};
  for (const [courseId, order] of Object.entries(gb.subjectOrderByCourse ?? {})) {
    if (!deleteSet.has(courseId)) {
      nextOrderByCourse[courseId] = order;
    }
  }

  const nextData: SchoolData = {
    ...data,
    courses: data.courses.filter((c) => !deleteSet.has(c.id)),
    requirements: nextRequirements,
    entries: nextEntries,
    teachers: nextTeachers,
    gradebook: {
      students: nextStudents,
      columns: nextColumns,
      grades: nextGrades,
      subjectOrderByCourse: nextOrderByCourse,
    },
  };

  return {
    data: nextData,
    deletedIds: existingIds,
    removedStudentIds,
    impact: {
      entityType,
      targetCount: existingIds.length,
      removedEntriesCount,
      removedRequirementsCount,
      removedStudentsCount: removedStudentIds.length,
      removedGradesCount,
      clearedSupportLinksCount: 0,
      clearedHomeroomsCount,
    },
  };
}
