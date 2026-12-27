import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createInitialGuacoldaData } from "../data/seedGuacolda";
import {
  buildQuickTeacherProfile,
  findMatchingTeachers,
  normalizeTeacherName,
} from "./teacherMatch";

describe("Teacher name matching & quick creation", () => {
  const schoolData = createInitialGuacoldaData();

  it("normalizes accents, case, and Prof. prefix", () => {
    assert.equal(normalizeTeacherName("Prof. Ángel Soto"), "angel soto");
    assert.equal(normalizeTeacherName("  profesora MARÍA JOSÉ  "), "maria jose");
    assert.equal(normalizeTeacherName("Prof. Ed. Dif. Carmen López"), "carmen lopez");
  });

  it("matches existing teachers regardless of accents or Prof. prefix", () => {
    const sampleTeacher = {
      ...schoolData.teachers[0],
      id: "t-angel",
      name: "Prof. Ángel Soto",
    };
    const teachers = [...schoolData.teachers, sampleTeacher];

    const exact = findMatchingTeachers(teachers, "angel soto");
    assert.ok(exact.length > 0);
    assert.equal(exact[0].teacher.id, "t-angel");
    assert.equal(exact[0].exact, true);

    const partial = findMatchingTeachers(teachers, "Soto");
    assert.ok(partial.some((m) => m.teacher.id === "t-angel"));

    const none = findMatchingTeachers(teachers, "Zzzz Inexistente 999");
    assert.equal(none.length, 0);
  });

  it("builds valid quick teacher profiles for Asignatura and PIE", () => {
    const hrCourseId = schoolData.courses[0].id;
    const hrTeacher = buildQuickTeacherProfile({
      name: "Prof. Ángel Soto",
      role: "asignatura",
      homeroomCourseId: hrCourseId,
      blocks: schoolData.blocks,
    });

    assert.equal(hrTeacher.name, "Prof. Ángel Soto");
    assert.equal(hrTeacher.role, "asignatura");
    assert.equal(hrTeacher.homeroomCourseId, hrCourseId);
    assert.equal(hrTeacher.systemRole, "profesor_jefe");
    assert.ok(hrTeacher.availability.lunes.length > 0);

    const pieTeacher = buildQuickTeacherProfile({
      name: "Camila Ríos",
      role: "diferencial",
      homeroomCourseId: hrCourseId, // PIE cannot have homeroom
      blocks: schoolData.blocks,
    });

    assert.equal(pieTeacher.role, "diferencial");
    assert.equal(pieTeacher.homeroomCourseId, null);
    assert.equal(pieTeacher.systemRole, "docente");
  });
});
