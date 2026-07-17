import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompanionServer } from "./companion-server.mjs";

const ORIGIN = "http://localhost:3000";
const temporaryHome = await mkdtemp(join(tmpdir(), "tracepilot-companion-"));
const projectPath = join(temporaryHome, "demo-project");
const claudeDirectory = join(temporaryHome, ".claude", "projects", "demo-project");
const codexDirectory = join(temporaryHome, ".codex", "sessions", "2026", "07", "16");
const syntheticApiKey = ["sk", "proj", "1234567890abcdefghijkl"].join("-");
await mkdir(projectPath, { recursive: true });
await mkdir(claudeDirectory, { recursive: true });
await mkdir(codexDirectory, { recursive: true });

const claudeLines = [
  {
    type: "user",
    sessionId: "claude-session",
    cwd: projectPath,
    message: {
      role: "user",
      content: `我们决定保留本机分析。api_key = "${syntheticApiKey}"`,
    },
  },
  {
    type: "assistant",
    sessionId: "claude-session",
    cwd: projectPath,
    message: {
      role: "assistant",
      content: "下一步仍需确认导出结果。",
    },
  },
];
await writeFile(
  join(claudeDirectory, "claude-session.jsonl"),
  `${claudeLines.map((line) => JSON.stringify(line)).join("\n")}\n`,
  "utf8",
);

const codexLines = [
  {
    timestamp: "2026-07-16T00:00:00.000Z",
    type: "session_meta",
    payload: {
      id: "codex-session",
      cwd: projectPath,
    },
  },
  {
    timestamp: "2026-07-16T00:00:01.000Z",
    type: "response_item",
    payload: {
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: "发现一个错误记录，但仍需人工确认。" }],
    },
  },
];
await writeFile(
  join(codexDirectory, "rollout-codex-session.jsonl"),
  `${codexLines.map((line) => JSON.stringify(line)).join("\n")}\n`,
  "utf8",
);

const server = createCompanionServer({ home: temporaryHome });
await new Promise((resolveListen, rejectListen) => {
  server.once("error", rejectListen);
  server.listen(0, "127.0.0.1", resolveListen);
});
const address = server.address();
assert.ok(address && typeof address === "object");
const baseUrl = `http://127.0.0.1:${address.port}`;

async function request(path, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      Origin: ORIGIN,
      ...(options.headers ?? {}),
    },
  });
}

try {
  const missingOrigin = await fetch(`${baseUrl}/v1/health`);
  assert.equal(missingOrigin.status, 403);

  const preflight = await request("/v1/discover", {
    method: "OPTIONS",
    headers: {
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,x-tracepilot-consent",
      "Access-Control-Request-Private-Network": "true",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(preflight.headers.get("access-control-allow-private-network"), "true");

  const health = await request("/v1/health");
  assert.equal(health.status, 200);
  assert.deepEqual((await health.json()).sources, ["claude_code", "codex"]);

  const missingConsent = await request("/v1/discover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirmed: true }),
  });
  assert.equal(missingConsent.status, 403);

  const missingConfirmation = await request("/v1/discover", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-TracePilot-Consent": "1",
    },
    body: JSON.stringify({ confirmed: false }),
  });
  assert.equal(missingConfirmation.status, 400);

  const discover = await request("/v1/discover", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-TracePilot-Consent": "1",
    },
    body: JSON.stringify({ confirmed: true }),
  });
  assert.equal(discover.status, 200);
  const discovery = await discover.json();
  assert.equal(discovery.projects.length, 1);
  assert.deepEqual(discovery.projects[0].sources, ["claude_code", "codex"]);
  assert.equal(discovery.projects[0].sessionCount, 2);
  assert.equal(typeof discovery.projects[0].latestAt, "string");
  assert.ok(!JSON.stringify(discovery).includes(temporaryHome));

  const analyze = await request("/v1/analyze", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-TracePilot-Consent": "1",
    },
    body: JSON.stringify({
      scanId: discovery.scanId,
      projectId: discovery.projects[0].id,
      confirmed: true,
    }),
  });
  assert.equal(analyze.status, 200);
  const analysis = await analyze.json();
  const serialized = JSON.stringify(analysis);
  assert.equal(analysis.schemaVersion, 2);
  assert.equal(analysis.importMode, "conversation");
  assert.equal(analysis.projectTitle, "demo-project");
  assert.match(analysis.id, /^import-/u);
  assert.ok(analysis.messageCount >= 3);
  assert.ok(!serialized.includes(temporaryHome));
  assert.ok(!serialized.includes(syntheticApiKey));

  const rejectedOrigin = await fetch(`${baseUrl}/v1/health`, {
    headers: { Origin: "https://example.com" },
  });
  assert.equal(rejectedOrigin.status, 403);

  const rejectedLocalPort = await fetch(`${baseUrl}/v1/health`, {
    headers: { Origin: "http://localhost:3001" },
  });
  assert.equal(rejectedLocalPort.status, 403);

  console.log("Companion self-test passed.");
} finally {
  await new Promise((resolveClose) => server.close(resolveClose));
  await rm(temporaryHome, { recursive: true, force: true });
}
