const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("next.config.js enables standalone output for Docker production builds", () => {
  const nextConfig = require("../next.config.js");
  assert.equal(nextConfig.output, "standalone");
  assert.equal(nextConfig.reactStrictMode, true);
});

test("Sidebar student links exclude removed Cover Letters route", () => {
  const sidebarPath = path.join(__dirname, "../src/components/Sidebar.tsx");
  const content = fs.readFileSync(sidebarPath, "utf8");
  assert.doesNotMatch(content, /cover-letter/i);
  assert.match(content, /\/dashboard\/student\/resume/);
  assert.match(content, /\/dashboard\/student\/skill-gap/);
  assert.match(content, /\/dashboard\/student\/mentor/);
});
