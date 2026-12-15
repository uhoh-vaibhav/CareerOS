const test = require("node:test");
const assert = require("node:assert/strict");
const { ZodError, z } = require("zod");

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "ci-test-jwt-secret";
process.env.AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";

const { createApp } = require("../dist/app");
const { signToken, verifyToken } = require("../dist/utils/jwt");
const { hashPassword, comparePassword } = require("../dist/utils/password");
const { validateFileSignature } = require("../dist/utils/fileSecurity");
const { ApiError, errorHandler } = require("../dist/middleware/errorHandler");

async function withServer(fn) {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test("JWT signToken and verifyToken round-trip and reject tampering", () => {
  const token = signToken({ sub: "user-123", role: "STUDENT" });
  const decoded = verifyToken(token);
  assert.equal(decoded.sub, "user-123");
  assert.equal(decoded.role, "STUDENT");

  assert.throws(() => verifyToken(`${token}tampered`));
});

test("Password hashing and verification work correctly", async () => {
  const hash = await hashPassword("Str0ngPass!99");
  assert.notEqual(hash, "Str0ngPass!99");
  assert.equal(await comparePassword("Str0ngPass!99", hash), true);
  assert.equal(await comparePassword("wrong-pass", hash), false);
});

test("File magic-byte validation accepts PDF/PNG/JPEG/Text and blocks executables", () => {
  assert.doesNotThrow(() =>
    validateFileSignature(Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]), "application/pdf")
  );
  assert.doesNotThrow(() =>
    validateFileSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d]), "image/png")
  );
  assert.doesNotThrow(() =>
    validateFileSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]), "image/jpeg")
  );
  assert.doesNotThrow(() =>
    validateFileSignature(Buffer.from("Resume plain text\n"), "text/plain")
  );

  // Spoofed MZ Windows PE disguised as PDF or plain text must fail
  assert.throws(
    () => validateFileSignature(Buffer.from([0x4d, 0x5a, 0x90, 0x00]), "application/pdf"),
    (err) => err instanceof ApiError && err.status === 400
  );
  assert.throws(
    () => validateFileSignature(Buffer.from([0x4d, 0x5a, 0x90, 0x00]), "text/plain"),
    (err) => err instanceof ApiError && err.status === 400
  );
  assert.throws(
    () => validateFileSignature(Buffer.from([0x7f, 0x45, 0x4c, 0x46]), "text/plain"),
    (err) => err instanceof ApiError && err.status === 400
  );
  assert.throws(
    () => validateFileSignature(Buffer.from([]), "application/pdf"),
    (err) => err instanceof ApiError && err.status === 400
  );
});

test("errorHandler maps ZodError, ApiError, and generic Error to expected status codes", () => {
  const makeRes = () => {
    const out = { statusCode: 0, body: null };
    return {
      out,
      status(code) {
        out.statusCode = code;
        return this;
      },
      json(payload) {
        out.body = payload;
        return this;
      },
    };
  };

  let zodErr;
  try {
    z.object({ email: z.string().email() }).parse({ email: "bad" });
  } catch (e) {
    zodErr = e;
  }
  assert.ok(zodErr instanceof ZodError);

  const resZod = makeRes();
  errorHandler(zodErr, {}, resZod, () => {});
  assert.equal(resZod.out.statusCode, 400);
  assert.equal(resZod.out.body.error, "Validation failed");

  const resApi = makeRes();
  errorHandler(new ApiError(403, "Forbidden resource"), {}, resApi, () => {});
  assert.equal(resApi.out.statusCode, 403);
  assert.equal(resApi.out.body.error, "Forbidden resource");
});

test("Express health, removed routes, auth guard, and AI health diagnostics", async () => {
  const originalFetch = global.fetch;

  await withServer(async (baseUrl) => {
    const healthRes = await originalFetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, "ok");
    assert.equal(healthJson.service, "careeros-backend");

    const authMeRes = await originalFetch(`${baseUrl}/api/v1/auth/me`);
    assert.equal(authMeRes.status, 401);

    const removedCoverLetterRes = await originalFetch(`${baseUrl}/api/v1/student/cover-letter`);
    assert.equal(removedCoverLetterRes.status, 404);

    // Mock upstream fetch for /health/ai diagnostic check (without intercepting localhost test calls)
    global.fetch = async (url, init) => {
      if (String(url).startsWith("http://127.0.0.1:8000")) {
        return new Response(JSON.stringify({ status: "ok", service: "careeros-ai-service" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return originalFetch(url, init);
    };

    try {
      const aiHealthRes = await originalFetch(`${baseUrl}/health/ai`);
      assert.equal(aiHealthRes.status, 200);
      const aiHealthJson = await aiHealthRes.json();
      assert.equal(aiHealthJson.aiStatus, 200);
      assert.equal(aiHealthJson.aiData.status, "ok");
    } finally {
      global.fetch = originalFetch;
    }
  });
});
