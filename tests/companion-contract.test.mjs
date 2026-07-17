import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCompanionServer } from "../scripts/companion-server.mjs";

const LOCALHOST_ORIGIN = "http://localhost:3000";
const LOOPBACK_ORIGIN = "http://127.0.0.1:3000";
const IPV6_LOOPBACK_ORIGIN = "http://[::1]:3000";
const CONSENT_HEADERS = {
  "Content-Type": "application/json",
  "X-TracePilot-Consent": "1",
};

function jsonl(records) {
  return `${records.map((record) => JSON.stringify(record)).join("\n")}\n`;
}

async function writeSession(path, records) {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, jsonl(records), "utf8");
}

test("Companion is loopback-scoped, consent-gated, project-isolated, and path-safe", async () => {
  const home = await mkdtemp(join(tmpdir(), "tracepilot-companion-contract-"));
  const alphaCwd = join(home, "work", "alpha-project");
  const betaCwd = join(home, "work", "beta-project");
  const claudeRoot = join(home, ".claude", "projects", "alpha");
  const codexRoot = join(home, ".codex", "sessions", "2026", "07", "16");
  const archivedRoot = join(home, ".codex", "archived_sessions");

  await writeSession(join(claudeRoot, "alpha-claude.jsonl"), [
    {
      type: "user",
      sessionId: "alpha-claude",
      cwd: alphaCwd,
      message: { role: "user", content: "我们决定采用 ALPHA_ONLY 的本机分析流程。" },
    },
    {
      type: "assistant",
      sessionId: "alpha-claude",
      cwd: alphaCwd,
      message: {
        role: "assistant",
        content: "RAW_ALPHA_TRANSCRIPT_BODY_SHOULD_NOT_BE_RETURNED_WITHOUT_A_FINDING",
      },
    },
  ]);
  await writeSession(join(codexRoot, "alpha-codex.jsonl"), [
    {
      type: "session_meta",
      payload: { id: "alpha-codex", cwd: alphaCwd },
    },
    {
      type: "response_item",
      payload: {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "下一步仍需确认导出。" }],
      },
    },
  ]);
  await writeSession(join(codexRoot, "beta-active.jsonl"), [
    {
      type: "session_meta",
      payload: { id: "beta-active", cwd: betaCwd },
    },
    {
      type: "response_item",
      payload: {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "BETA_ONLY 出现错误，仍需修复。" }],
      },
    },
  ]);
  await writeSession(join(archivedRoot, "beta-archived.jsonl"), [
    {
      type: "session_meta",
      payload: { id: "beta-archived", cwd: betaCwd },
    },
    {
      type: "response_item",
      payload: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: "我们决定保留 BETA_ONLY 旧记录。" }],
      },
    },
  ]);

  const server = createCompanionServer({ home });
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  async function request(path, { origin = LOCALHOST_ORIGIN, ...options } = {}) {
    return fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        Origin: origin,
        ...(options.headers ?? {}),
      },
    });
  }

  try {
    for (const rejectedOrigin of [
      undefined,
      "http://localhost:3001",
      "http://127.0.0.1:3001",
      "https://localhost:3000",
      "https://example.com",
    ]) {
      const response = rejectedOrigin
        ? await request("/v1/health", { origin: rejectedOrigin })
        : await fetch(`${baseUrl}/v1/health`);
      assert.equal(response.status, 403, rejectedOrigin ?? "missing Origin");
      assert.equal(response.headers.get("access-control-allow-origin"), null);
    }

    for (const allowedOrigin of [LOCALHOST_ORIGIN, LOOPBACK_ORIGIN, IPV6_LOOPBACK_ORIGIN]) {
      const response = await request("/v1/health", { origin: allowedOrigin });
      assert.equal(response.status, 200, allowedOrigin);
      assert.equal(response.headers.get("access-control-allow-origin"), allowedOrigin);
      const serialized = JSON.stringify(await response.json());
      assert.doesNotMatch(serialized, /(?:[a-z]:\\|\/Users\/|\/home\/)/iu);
      assert.ok(!serialized.includes(home), "health must not reveal the configured home path");
    }

    const missingHeader = await request("/v1/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmed: true }),
    });
    assert.equal(missingHeader.status, 403);

    const missingConfirmation = await request("/v1/discover", {
      method: "POST",
      headers: CONSENT_HEADERS,
      body: JSON.stringify({ confirmed: false }),
    });
    assert.equal(missingConfirmation.status, 400);

    const discover = await request("/v1/discover", {
      method: "POST",
      headers: CONSENT_HEADERS,
      body: JSON.stringify({ confirmed: true }),
    });
    assert.equal(discover.status, 200);
    const discovery = await discover.json();
    const serializedDiscovery = JSON.stringify(discovery);

    assert.equal(discovery.expiresInSeconds, 600);
    assert.equal(discovery.projects.length, 2, "different cwd values must remain separate projects");
    assert.match(discovery.scanId, /^scan_[A-Za-z0-9_-]{20,}$/u);
    assert.ok(!serializedDiscovery.includes(home));
    assert.ok(!serializedDiscovery.includes(alphaCwd));
    assert.ok(!serializedDiscovery.includes(betaCwd));
    assert.doesNotMatch(serializedDiscovery, /(?:[a-z]:\\|\/Users\/|\/home\/)/iu);

    for (const project of discovery.projects) {
      const projectId = project.projectId ?? project.id;
      assert.match(projectId, /^project_[A-Za-z0-9_-]{20,}$/u);
      assert.ok(!projectId.includes(project.title));
    }

    const alpha = discovery.projects.find((project) => project.title === "alpha-project");
    const beta = discovery.projects.find((project) => project.title === "beta-project");
    assert.ok(alpha);
    assert.ok(beta);
    assert.equal(alpha.sessionCount, 2);
    assert.equal(beta.sessionCount, 2, "archived_sessions is one of the three default roots");
    assert.deepEqual(alpha.sources, ["claude_code", "codex"]);

    const alphaProjectId = alpha.projectId ?? alpha.id;
    const analyzeMissingHeader = await request("/v1/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scanId: discovery.scanId,
        projectId: alphaProjectId,
        confirmed: true,
      }),
    });
    assert.equal(analyzeMissingHeader.status, 403);

    const analyzeMissingConfirmation = await request("/v1/analyze", {
      method: "POST",
      headers: CONSENT_HEADERS,
      body: JSON.stringify({
        scanId: discovery.scanId,
        projectId: alphaProjectId,
        confirmed: false,
      }),
    });
    assert.equal(analyzeMissingConfirmation.status, 400);

    const analyze = await request("/v1/analyze", {
      method: "POST",
      headers: CONSENT_HEADERS,
      body: JSON.stringify({
        scanId: discovery.scanId,
        projectId: alphaProjectId,
        confirmed: true,
      }),
    });
    assert.equal(analyze.status, 200);
    const analysis = await analyze.json();
    const serializedAnalysis = JSON.stringify(analysis);

    assert.equal(analysis.projectTitle, "alpha-project");
    assert.match(serializedAnalysis, /ALPHA_ONLY/);
    assert.doesNotMatch(serializedAnalysis, /BETA_ONLY/);
    assert.doesNotMatch(serializedAnalysis, /RAW_ALPHA_TRANSCRIPT_BODY_SHOULD_NOT_BE_RETURNED/);
    assert.ok(!serializedAnalysis.includes(home));
    assert.ok(!serializedAnalysis.includes(alphaCwd));

    const expired = await request("/v1/analyze", {
      method: "POST",
      headers: CONSENT_HEADERS,
      body: JSON.stringify({
        scanId: "scan_does_not_exist",
        projectId: alphaProjectId,
        confirmed: true,
      }),
    });
    assert.equal(expired.status, 410);
    assert.deepEqual(await expired.json(), { error: "scan_expired" });
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
    await rm(home, { recursive: true, force: true });
  }
});

test("Companion keeps discovery and analysis limits explicit", async () => {
  const source = await readFile(new URL("../scripts/companion-server.mjs", import.meta.url), "utf8");

  assert.match(source, /const HOST = "127\.0\.0\.1"/);
  assert.match(source, /const CACHE_TTL_MS = 10 \* 60 \* 1000/);
  assert.match(source, /const MAX_CACHED_SCANS = 8/);
  assert.match(source, /const MAX_BODY_BYTES = 32 \* 1024/);
  assert.match(source, /const MAX_ENUMERATED_ENTRIES = 25_000/);
  assert.match(source, /const MAX_DISCOVERY_FILES = 2_000/);
  assert.match(source, /const MAX_PROJECTS = 100/);
  assert.match(source, /const MAX_ANALYSIS_FILES = 8/);
  assert.match(source, /const MAX_FILE_BYTES = 8 \* 1024 \* 1024/);
  assert.match(source, /const MAX_TOTAL_BYTES = 16 \* 1024 \* 1024/);
  assert.match(source, /const batchSize = 256/);
  assert.match(source, /roots\.filter\(\(root\) => !root\.archived\)/);
  assert.match(source, /roots\.filter\(\(root\) => root\.archived\)/);
  assert.doesNotMatch(source, /stack\.pop\(\)/);
  assert.match(source, /join\(home, "\.claude", "projects"\)/);
  assert.match(source, /join\(home, "\.codex", "sessions"\)/);
  assert.match(source, /join\(home, "\.codex", "archived_sessions"\)/);
  assert.doesNotMatch(source, /"Access-Control-Allow-Origin":\s*"\*"/);
});
