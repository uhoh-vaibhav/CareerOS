import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:4000";
const AI_URL = process.env.AI_URL || "http://127.0.0.1:8000";
const FRONTEND_URL = process.env.FRONTEND_URL || "http://127.0.0.1:3000";

async function waitForHttp(url, timeoutMs = 60000) {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      lastError = new Error(`HTTP ${res.status} from ${url}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message || "unreachable"}`);
}

async function main() {
  console.log("1. Checking service health endpoints...");
  const aiHealth = await (await waitForHttp(`${AI_URL}/health`)).json();
  assert.equal(aiHealth.status, "ok");

  const backendHealth = await (await waitForHttp(`${BACKEND_URL}/health`)).json();
  assert.equal(backendHealth.status, "ok");

  const aiProxyRes = await waitForHttp(`${BACKEND_URL}/health/ai`);
  const aiProxy = await aiProxyRes.json();
  assert.equal(aiProxy.aiStatus, 200);
  assert.equal(aiProxy.aiData.status, "ok");

  const feRoot = await waitForHttp(`${FRONTEND_URL}/`);
  assert.equal(feRoot.status, 200);
  const feLogin = await waitForHttp(`${FRONTEND_URL}/login`);
  assert.equal(feLogin.status, 200);
  console.log("   All service health and frontend SSR routes OK.");

  console.log("2. Testing Auth -> PostgreSQL flow...");
  const email = `smoke-${randomUUID()}@careeros.local`;
  const password = "SmokePassword123!";
  const regRes = await fetch(`${BACKEND_URL}/api/v1/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, name: "E2E Smoke User" }),
  });
  assert.equal(regRes.status, 201);
  const { token } = await regRes.json();
  assert.ok(token);

  const meRes = await fetch(`${BACKEND_URL}/api/v1/auth/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(meRes.status, 200);
  console.log("   Auth registration + JWT verification OK.");

  console.log("3. Testing Resume Upload -> Backend -> AI Service -> Postgres flow...");
  const sampleResume = [
    "Alice DevOps",
    "alice@example.com | +1 555-010-2000 | github.com/alicedevops",
    "Summary: DevOps Engineer skilled in Docker, Kubernetes, Python, TypeScript, GitHub Actions, AWS.",
    "Experience:",
    "- Automated CI/CD pipelines across 10 microservices cutting deploy time by 50% in 2025.",
    "- Built PostgreSQL and FastAPI backends running on Linux containers.",
    "Education: MCA, 2025",
  ].join("\n");

  const form = new FormData();
  form.append("resume", new Blob([sampleResume], { type: "text/plain" }), "resume.txt");

  const uploadRes = await fetch(`${BACKEND_URL}/api/v1/student/resume`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  assert.equal(uploadRes.status, 201);
  const uploadData = await uploadRes.json();
  assert.ok(uploadData.resume?.id);
  assert.ok(uploadData.parsed?.skills?.includes("docker"));
  assert.ok(uploadData.parsed?.ats_score > 0);
  console.log(`   Resume parsed cleanly (ATS=${uploadData.parsed.ats_score}, skills=${uploadData.parsed.skills.length}).`);

  const readinessRes = await fetch(`${BACKEND_URL}/api/v1/student/readiness`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(readinessRes.status, 200);
  const readinessData = await readinessRes.json();
  assert.ok(typeof readinessData.score?.compositeScore === "number");
  console.log(`   Readiness score persisted (${readinessData.score.compositeScore}/100).`);

  console.log("4. Testing AI Mentor -> Vector Memory -> Postgres flow...");
  const mentorRes = await fetch(`${BACKEND_URL}/api/v1/student/mentor`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message: "What should I focus on next for DevOps?" }),
  });
  assert.equal(mentorRes.status, 201);
  const mentorData = await mentorRes.json();
  assert.ok(typeof mentorData.reply === "string" && mentorData.reply.length > 0);
  console.log("   AI Mentor flow OK.");

  console.log("5. Verifying removed Cover Letter route returns 404...");
  const removedRes = await fetch(`${BACKEND_URL}/api/v1/student/cover-letter`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(removedRes.status, 404);
  console.log("   Removed route check OK.");

  console.log("\nAll CareerOS cross-service E2E smoke checks PASSED.");
}

main().catch((err) => {
  console.error("E2E smoke check FAILED:", err);
  process.exit(1);
});
