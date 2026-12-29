import test from "node:test";
import assert from "node:assert/strict";
import { restoreVercelApiUrl } from "./vercelEntry.ts";

test("restoreVercelApiUrl restores rewritten Vercel /api/index?__api_path=... URLs while preserving query params", () => {
  assert.equal(
    restoreVercelApiUrl("/api/index?__api_path=auth/status"),
    "/api/auth/status"
  );
  assert.equal(
    restoreVercelApiUrl("/api/index?__api_path=school-data&sinceVersion=12&fresh=1"),
    "/api/school-data?sinceVersion=12&fresh=1"
  );
  assert.equal(
    restoreVercelApiUrl("/api?__api_path=/admin/users/usr-1"),
    "/api/admin/users/usr-1"
  );
  // Already-preserved URLs pass through unchanged
  assert.equal(
    restoreVercelApiUrl("/api/auth/status?foo=bar"),
    "/api/auth/status?foo=bar"
  );
  assert.equal(restoreVercelApiUrl(undefined), "/api");
});
