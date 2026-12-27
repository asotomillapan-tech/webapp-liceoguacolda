import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

// Isolate SQLite test DB before dynamically importing server modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "guacolda-push-"));
process.env.LOCAL_DB_PATH = path.join(tmpDir, "test.db");
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.ADMIN_PASSWORD;
delete process.env.VAPID_PUBLIC_KEY;
delete process.env.VAPID_PRIVATE_KEY;

test("validatePushSubscriptionInput enforces HTTPS, blocks SSRF hosts, and validates keys", async () => {
  const { validatePushSubscriptionInput } = await import("./webPush.ts");

  const valid = validatePushSubscriptionInput({
    endpoint: "https://fcm.googleapis.com/fcm/send/sample-token-1234567890",
    keys: {
      p256dh:
        "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      auth: "tBHItJI5svbpez7KI4CCXg",
    },
  });
  assert.ok(valid);
  assert.equal(
    valid.endpoint,
    "https://fcm.googleapis.com/fcm/send/sample-token-1234567890"
  );

  // Reject HTTP
  assert.equal(
    validatePushSubscriptionInput({
      endpoint: "http://fcm.googleapis.com/fcm/send/abc1234567890",
      keys: {
        p256dh:
          "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
        auth: "tBHItJI5svbpez7KI4CCXg",
      },
    }),
    null
  );

  // Reject loopback / private SSRF hosts
  for (const badHost of [
    "https://localhost/push/123456789012345",
    "https://127.0.0.1/push/123456789012345",
    "https://169.254.169.254/latest/meta-data",
    "https://192.168.1.10/push/123456789012345",
    "https://10.0.0.5/push/123456789012345",
  ]) {
    assert.equal(
      validatePushSubscriptionInput({
        endpoint: badHost,
        keys: {
          p256dh:
            "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
          auth: "tBHItJI5svbpez7KI4CCXg",
        },
      }),
      null,
      `Expected ${badHost} to be rejected`
    );
  }

  // Reject invalid keys
  assert.equal(
    validatePushSubscriptionInput({
      endpoint: "https://fcm.googleapis.com/fcm/send/sample-token-1234567890",
      keys: { p256dh: "short", auth: "bad" },
    }),
    null
  );
});

test("Web Push endpoints persist VAPID key pair, subscribe/unsubscribe devices, and require auth", async () => {
  const { createApiApp } = await import("./app.ts");
  const { attachRealtimeServer } = await import("./realtime.ts");
  const { resetVapidCacheForTests } = await import("./webPush.ts");

  resetVapidCacheForTests();

  const app = createApiApp();
  const server = http.createServer(app);
  const wss = attachRealtimeServer(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated request blocked
    const unauth = await fetch(`${baseUrl}/api/push/vapid-public-key`);
    assert.equal(unauth.status, 401);

    // 2. Bootstrap admin account
    const bootRes = await fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "admin-push@liceoguacolda.cl",
        name: "Admin Push",
        password: "PasswordSegura123!",
      }),
    });
    assert.equal(bootRes.status, 201);
    const { token } = (await bootRes.json()) as { token: string };
    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };

    // 3. VAPID public key auto-generates and stays stable across cache resets
    const keyRes1 = await fetch(`${baseUrl}/api/push/vapid-public-key`, {
      headers: authHeaders,
    });
    assert.equal(keyRes1.status, 200);
    const keyBody1 = (await keyRes1.json()) as {
      publicKey: string;
      subscribedCount: number;
    };
    assert.ok(keyBody1.publicKey.length > 40);
    assert.equal(keyBody1.subscribedCount, 0);

    resetVapidCacheForTests();
    const keyRes2 = await fetch(`${baseUrl}/api/push/vapid-public-key`, {
      headers: authHeaders,
    });
    const keyBody2 = (await keyRes2.json()) as { publicKey: string };
    assert.equal(keyBody2.publicKey, keyBody1.publicKey);

    // 4. Subscribe rejects SSRF endpoint
    const badSub = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        subscription: {
          endpoint: "https://127.0.0.1/evil-endpoint-123456",
          keys: {
            p256dh:
              "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
            auth: "tBHItJI5svbpez7KI4CCXg",
          },
        },
      }),
    });
    assert.equal(badSub.status, 400);

    // 5. Subscribe valid HTTPS push endpoint
    const endpoint = "https://fcm.googleapis.com/fcm/send/guacolda-device-001";
    const subRes = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        subscription: {
          endpoint,
          keys: {
            p256dh:
              "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
            auth: "tBHItJI5svbpez7KI4CCXg",
          },
        },
      }),
    });
    assert.equal(subRes.status, 201);
    const subBody = (await subRes.json()) as {
      ok: boolean;
      subscribedCount: number;
    };
    assert.equal(subBody.ok, true);
    assert.equal(subBody.subscribedCount, 1);

    // 6. Unsubscribe cleans up device
    const unsubRes = await fetch(`${baseUrl}/api/push/unsubscribe`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ endpoint }),
    });
    assert.equal(unsubRes.status, 200);
    const unsubBody = (await unsubRes.json()) as {
      ok: boolean;
      subscribedCount: number;
    };
    assert.equal(unsubBody.ok, true);
    assert.equal(unsubBody.subscribedCount, 0);
  } finally {
    wss.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetVapidCacheForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
