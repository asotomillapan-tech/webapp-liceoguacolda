import test from "node:test";
import assert from "node:assert/strict";
import { extractApiErrorMessage } from "./api";

test("extractApiErrorMessage returns string errors cleanly and never [object Object]", () => {
  assert.equal(
    extractApiErrorMessage({ error: "Credenciales inválidas." }, 401),
    "Credenciales inválidas."
  );

  // Vercel structured 500 error object
  const vercel500 = extractApiErrorMessage(
    {
      error: {
        code: "500",
        message: "A server error has occurred",
      },
    },
    500
  );
  assert.ok(!vercel500.includes("[object Object]"));
  assert.match(vercel500, /500|servidor/i);

  // Vercel FUNCTION_INVOCATION_FAILED object
  const vercelCrash = extractApiErrorMessage(
    {
      error: {
        code: "FUNCTION_INVOCATION_FAILED",
        message: "Function crashed",
      },
    },
    500
  );
  assert.ok(!vercelCrash.includes("[object Object]"));
  assert.match(vercelCrash, /TURSO_DATABASE_URL|Vercel/i);

  // Vercel 404 object
  const vercel404 = extractApiErrorMessage(
    {
      error: {
        code: "NOT_FOUND",
        message: "The page could not be found.",
      },
    },
    404
  );
  assert.ok(!vercel404.includes("[object Object]"));
  assert.match(vercel404, /\/api/i);

  // Empty object fallback
  const emptyErr = extractApiErrorMessage({ error: {} }, 502);
  assert.ok(!emptyErr.includes("[object Object]"));
  assert.match(emptyErr, /502/);

  // Top-level message property
  assert.equal(
    extractApiErrorMessage({ message: "Servicio temporalmente saturado." }, 503),
    "Servicio temporalmente saturado."
  );
});
