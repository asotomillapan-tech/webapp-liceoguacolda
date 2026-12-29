import test from "node:test";
import assert from "node:assert/strict";
import { restoreVercelApiUrl } from "./vercelEntry.ts";

test("restoreVercelApiUrl preserves native /api/* paths and restores Vercel rewritten URLs", () => {
  assert.equal(
    restoreVercelApiUrl("/api/auth/status"),
    "/api/auth/status"
  );
  assert.equal(
    restoreVercelApiUrl("/api/school-data?sinceVersion=12&fresh=1"),
    "/api/school-data?sinceVersion=12&fresh=1"
  );
  assert.equal(
    restoreVercelApiUrl("/api/index?__api_path=auth/status"),
    "/api/auth/status"
  );
  assert.equal(
    restoreVercelApiUrl("/api/index?__api_path=school-data&sinceVersion=4&fresh=1"),
    "/api/school-data?sinceVersion=4&fresh=1"
  );
  assert.equal(
    restoreVercelApiUrl("/api/index?__api_path=admin/users/usr-1"),
    "/api/admin/users/usr-1"
  );
  assert.equal(
    restoreVercelApiUrl("/api/index", {
      "x-vercel-original-url": "/api/auth/status?check=1",
    }),
    "/api/auth/status?check=1"
  );
  assert.equal(restoreVercelApiUrl(undefined), "/api");
});
