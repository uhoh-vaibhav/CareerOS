const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const runDbTests = process.env.RUN_DB_TESTS === "true";

test("Database auth lifecycle integration test (register -> duplicate guard -> login -> me -> logout)", { skip: !runDbTests }, async () => {
  const { createApp } = require("../dist/app");
  const { prisma } = require("../dist/lib/prisma");

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const email = `ci-test-${randomUUID()}@careeros.local`;
  const password = "DevOpsCiPassword123!";
  let userId = null;

  try {
    // 1. Register
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, name: "CI Test User" }),
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.ok(regBody.token);
    assert.equal(regBody.user.email, email);
    assert.equal(regBody.user.role, "STUDENT");
    userId = regBody.user.id;

    // 2. Duplicate registration returns 409
    const dupRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, name: "CI Test User" }),
    });
    assert.equal(dupRes.status, 409);

    // 3. Login returns token
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.ok(loginBody.token);

    // 4. Authenticated /me returns user profile
    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.user.email, email);

    // 5. Logout succeeds
    const logoutRes = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(logoutRes.status, 200);
  } finally {
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    await prisma.$disconnect();
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
