const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("next.config.js switches standalone output for Docker vs Vercel", () => {
  const configPath = require.resolve("../next.config.js");
  const prev = process.env.BUILD_STANDALONE;

  try {
    delete process.env.BUILD_STANDALONE;
    delete require.cache[configPath];
    const vercelConfig = require("../next.config.js");
    assert.equal(vercelConfig.output, undefined);
    assert.equal(vercelConfig.reactStrictMode, true);

    process.env.BUILD_STANDALONE = "true";
    delete require.cache[configPath];
    const dockerConfig = require("../next.config.js");
    assert.equal(dockerConfig.output, "standalone");
  } finally {
    if (prev === undefined) delete process.env.BUILD_STANDALONE;
    else process.env.BUILD_STANDALONE = prev;
    delete require.cache[configPath];
  }
});

test("Sidebar student links exclude removed Cover Letters route", () => {
  const sidebarPath = path.join(__dirname, "../src/components/Sidebar.tsx");
  const content = fs.readFileSync(sidebarPath, "utf8");
  assert.doesNotMatch(content, /cover-letter/i);
  assert.match(content, /\/dashboard\/student\/resume/);
  assert.match(content, /\/dashboard\/student\/skill-gap/);
  assert.match(content, /\/dashboard\/student\/mentor/);
});
