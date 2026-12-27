import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

// Isolate test database in a temp folder before importing server modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "guacolda-notes-test-"));
process.env.LOCAL_DB_PATH = path.join(tmpDir, "test.db");
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

let getAuthStatus: typeof import("./auth.ts").getAuthStatus;
let createUserAccount: typeof import("./auth.ts").createUserAccount;
let listPersonalNotesForUser: typeof import("./personalNotes.ts").listPersonalNotesForUser;
let createPersonalNoteForUser: typeof import("./personalNotes.ts").createPersonalNoteForUser;
let updatePersonalNoteForUser: typeof import("./personalNotes.ts").updatePersonalNoteForUser;
let deletePersonalNoteForUser: typeof import("./personalNotes.ts").deletePersonalNoteForUser;
let userAId = "";
let userBId = "";

before(async () => {
  const authMod = await import("./auth.ts");
  const notesMod = await import("./personalNotes.ts");
  getAuthStatus = authMod.getAuthStatus;
  createUserAccount = authMod.createUserAccount;
  listPersonalNotesForUser = notesMod.listPersonalNotesForUser;
  createPersonalNoteForUser = notesMod.createPersonalNoteForUser;
  updatePersonalNoteForUser = notesMod.updatePersonalNoteForUser;
  deletePersonalNoteForUser = notesMod.deletePersonalNoteForUser;

  const userA = await createUserAccount({
    email: "docente.a@liceoguacolda.cl",
    name: "Prof. Ana Test",
    password: "password123",
    role: "docente",
    linkedTeacherId: null,
  });
  const userB = await createUserAccount({
    email: "docente.b@liceoguacolda.cl",
    name: "Prof. Bruno Test",
    password: "password123",
    role: "profesor_jefe",
    linkedTeacherId: null,
  });
  userAId = userA.id;
  userBId = userB.id;
});

after(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
});

describe("Auth status privacy", () => {
  it("never exposes any admin email in getAuthStatus()", async () => {
    const status = await getAuthStatus();
    assert.equal("suggestedAdminEmail" in status, false);
    const serialized = JSON.stringify(status);
    assert.equal(serialized.includes("@"), false);
  });
});

describe("Personal Notes CRUD & strict per-user isolation", () => {
  it("creates, lists, updates, and deletes notes strictly for their owner", async () => {
    const created = await createPersonalNoteForUser({
      userId: userAId,
      title: "Revisar evaluaciones 2ºA",
      content: "Traer pauta impresa el martes",
      color: "amber",
      dueDate: "2026-05-12",
      pinned: true,
    });

    assert.equal(created.userId, userAId);
    assert.equal(created.color, "amber");
    assert.equal(created.dueDate, "2026-05-12");
    assert.equal(created.pinned, true);
    assert.equal(created.completed, false);

    // User A sees the note; User B does NOT
    const listA = await listPersonalNotesForUser(userAId);
    const listB = await listPersonalNotesForUser(userBId);
    assert.equal(listA.length, 1);
    assert.equal(listA[0].id, created.id);
    assert.equal(listB.length, 0);

    // User B cannot update or delete User A's note
    const crossUpdate = await updatePersonalNoteForUser(userBId, created.id, {
      title: "Intento no autorizado",
    });
    assert.equal(crossUpdate, null);

    const crossDelete = await deletePersonalNoteForUser(userBId, created.id);
    assert.equal(crossDelete, false);

    // User A can update and complete their own note
    const updated = await updatePersonalNoteForUser(userAId, created.id, {
      completed: true,
      color: "sage",
      dueDate: null,
    });
    assert.ok(updated);
    assert.equal(updated.completed, true);
    assert.equal(updated.color, "sage");
    assert.equal(updated.dueDate, null);

    // User A can delete their own note
    const deleted = await deletePersonalNoteForUser(userAId, created.id);
    assert.equal(deleted, true);
    assert.equal((await listPersonalNotesForUser(userAId)).length, 0);
  });

  it("rejects invalid colors, empty titles, and malformed due dates", async () => {
    await assert.rejects(
      () =>
        createPersonalNoteForUser({
          userId: userAId,
          title: "Nota mala",
          color: "neon-invalid" as never,
        }),
      /Color de nota no válido/
    );

    await assert.rejects(
      () =>
        createPersonalNoteForUser({
          userId: userAId,
          title: "Fecha mala",
          dueDate: "12/05/2026",
        }),
      /YYYY-MM-DD/
    );

    await assert.rejects(
      () =>
        createPersonalNoteForUser({
          userId: userAId,
          title: "   ",
        }),
      /título es obligatorio/
    );
  });
});
