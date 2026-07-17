import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import {
  buildLlmEnrichmentPayload,
  isAiProjectOverview,
  normalizeAiProjectOverview,
  parseLlmEnrichmentPayload,
} from "../lib/tracepilot/llm-contract.ts";

async function loadLlmEnrichmentModule() {
  const sourceUrl = new URL("../lib/tracepilot/llm-enrichment.ts", import.meta.url);
  const temporaryUrl = new URL(
    `./.llm-enrichment-test-${process.pid}-${Date.now()}.mjs`,
    import.meta.url,
  );
  const source = (await readFile(sourceUrl, "utf8"))
    .replace('"./llm-contract"', '"../lib/tracepilot/llm-contract.ts"');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: "llm-enrichment.ts",
  }).outputText;
  await writeFile(temporaryUrl, output, "utf8");
  try {
    return await import(`${temporaryUrl.href}?test=${Date.now()}`);
  } finally {
    await rm(temporaryUrl, { force: true });
  }
}

function createAnalysis() {
  return {
    id: "import-project-001",
    schemaVersion: 2,
    parserVersion: "local-rules-v1",
    importMode: "project",
    generatedAt: "2026-07-16T03:00:00.000Z",
    projectTitle: `  Tracefold\u0000   项目  ${"题".repeat(90)}  `,
    sourceLabel: "本机项目目录",
    sourceFiles: [
      "C:/Users/example/private-project/.env",
      "/Users/example/private-project/src/index.ts",
    ],
    fileCount: 2,
    totalBytes: 4096,
    formatLabel: "项目目录",
    conversationCount: 0,
    messageCount: 4,
    humanMessageCount: 2,
    assistantMessageCount: 2,
    counts: {
      decision: 1,
      open_loop: 1,
      abandoned: 1,
      error: 1,
    },
    findings: Array.from({ length: 35 }, (_, index) => ({
      id: `finding-${index}`,
      kind: ["decision", "open_loop", "abandoned", "error"][index % 4],
      title: `不应发送的标题 ${index}`,
      excerpt: `  第 ${index + 1} 条   脱敏候选\u0000  ${"摘".repeat(300)} `,
      source: `C:/Users/example/private-project/secret-${index}.txt`,
      role: index % 2 === 0 ? "human" : "assistant",
      confidence: "possible",
    })),
    modules: Array.from({ length: 20 }, (_, index) => ({
      id: `module-${index}`,
      title: `  模块 ${index + 1}   ${"长".repeat(70)} `,
      source: `C:/Users/example/private-project/module-${index}.ts`,
    })),
    warnings: ["不应发送的本地警告"],
  };
}

function createPayload() {
  return {
    projectTitle: "Tracefold 项目恢复",
    importMode: "project",
    counts: {
      decision: 1,
      open_loop: 2,
      abandoned: 3,
      error: 4,
    },
    modules: ["本地导入", "关系图谱"],
    findings: [
      {
        id: "finding-decision-1",
        kind: "decision",
        excerpt: "确认默认使用本地规则，可选启用 AI 深度整理。",
      },
      {
        id: "finding-open-1",
        kind: "open_loop",
        excerpt: "下一步需要验证导出包。",
      },
    ],
  };
}

test("projects only the bounded LLM allowlist and excludes local project details", () => {
  const analysis = createAnalysis();
  const syntheticApiKey = ["sk", "testonly", "abcdefghijklmnop"].join("-");
  analysis.findings[0].excerpt = `错误位于 src/private/runner.ts，token=${syntheticApiKey}`;
  const payload = buildLlmEnrichmentPayload(analysis);
  const serialized = JSON.stringify(payload);

  assert.deepEqual(Object.keys(payload).sort(), [
    "counts",
    "findings",
    "importMode",
    "modules",
    "projectTitle",
  ]);
  assert.equal(payload.importMode, "project");
  assert.equal(payload.projectTitle.length, 80);
  assert.equal(payload.modules.length, 16);
  assert.ok(payload.modules.every((item) => item.length <= 64));
  assert.equal(payload.findings.length, 32);
  assert.ok(payload.findings.every((finding) => finding.id.length <= 64));
  assert.ok(payload.findings.every((finding) => finding.excerpt.length <= 280));
  assert.ok(payload.findings.every((finding) => (
    Object.keys(finding).sort().join(",") === "excerpt,id,kind"
  )));
  assert.deepEqual(payload.counts, analysis.counts);
  assert.notEqual(payload.counts, analysis.counts);

  assert.doesNotMatch(serialized, /sourceFiles|sourceLabel|warnings|confidence|role|title/);
  assert.doesNotMatch(serialized, /Users\/example|private-project|\.env|secret-\d+\.txt|src\/private/);
  assert.ok(!serialized.includes(syntheticApiKey));
  assert.match(serialized, /路径已省略/);
  assert.match(serialized, /已脱敏凭据/);
  assert.doesNotMatch(serialized, /\u0000/);
});

test("accepts a valid bounded payload and rejects malformed or oversized input", () => {
  const payload = createPayload();
  assert.deepEqual(parseLlmEnrichmentPayload(payload), payload);

  const invalidCases = [
    ["null", null],
    ["array", []],
    ["unknown import mode", { ...payload, importMode: "database" }],
    ["missing counts", { ...payload, counts: undefined }],
    ["negative count", {
      ...payload,
      counts: { ...payload.counts, error: -1 },
    }],
    ["fractional count", {
      ...payload,
      counts: { ...payload.counts, decision: 1.5 },
    }],
    ["overlong project title", {
      ...payload,
      projectTitle: "项".repeat(81),
    }],
    ["too many modules", {
      ...payload,
      modules: Array.from({ length: 17 }, (_, index) => `模块 ${index}`),
    }],
    ["overlong module", {
      ...payload,
      modules: ["模".repeat(65)],
    }],
    ["too many findings", {
      ...payload,
      findings: Array.from({ length: 33 }, (_, index) => ({
        id: `finding-${index}`,
        kind: "decision",
        excerpt: "候选",
      })),
    }],
    ["unknown finding kind", {
      ...payload,
      findings: [{ id: "finding-1", kind: "instruction", excerpt: "候选" }],
    }],
    ["overlong finding id", {
      ...payload,
      findings: [{ id: "i".repeat(65), kind: "decision", excerpt: "候选" }],
    }],
    ["overlong finding excerpt", {
      ...payload,
      findings: [{ id: "finding-1", kind: "decision", excerpt: "摘".repeat(281) }],
    }],
    ["empty finding excerpt", {
      ...payload,
      findings: [{ id: "finding-1", kind: "decision", excerpt: " \u0000 " }],
    }],
  ];

  for (const [name, value] of invalidCases) {
    assert.equal(parseLlmEnrichmentPayload(value), null, name);
  }
});

test("keeps the AI overview guard strict while normalization safely bounds model output", () => {
  const valid = {
    headline: "当前项目已完成本地解析",
    summary: "已形成可回溯的项目结构，等待确认下一步。",
    nextSteps: ["确认项目主题", "检查未完成模块"],
    keyThemes: ["本地导入", "项目恢复"],
    generatedAt: "2026-07-16T03:00:00.000Z",
  };
  assert.equal(isAiProjectOverview(valid), true);
  assert.equal(isAiProjectOverview({ ...valid, headline: "题".repeat(81) }), false);
  assert.equal(isAiProjectOverview({ ...valid, summary: "摘".repeat(421) }), false);
  assert.equal(isAiProjectOverview({ ...valid, nextSteps: [] }), false);
  assert.equal(isAiProjectOverview({
    ...valid,
    nextSteps: ["一", "二", "三", "四"],
  }), false);
  assert.equal(isAiProjectOverview({ ...valid, keyThemes: [] }), false);
  assert.equal(isAiProjectOverview({ ...valid, generatedAt: "not-a-date" }), false);

  const normalized = normalizeAiProjectOverview({
    headline: `  ${"题".repeat(90)}  `,
    summary: `  ${"摘".repeat(450)}  `,
    nextSteps: ["一".repeat(120), "第二步", "第三步", "第四步"],
    keyThemes: ["主".repeat(60), "导入", "关系", "导出", "回溯", "决策", "第七项"],
  });
  assert.ok(normalized);
  assert.equal(normalized.headline.length, 80);
  assert.equal(normalized.summary.length, 420);
  assert.deepEqual(normalized.nextSteps.map((item) => item.length), [100, 3, 3]);
  assert.equal(normalized.keyThemes.length, 6);
  assert.equal(normalized.keyThemes[0].length, 48);
  assert.ok(!Number.isNaN(Date.parse(normalized.generatedAt)));
});

test("requests a bounded Anthropic response and accepts JSON wrapped in a code fence", async (t) => {
  const { requestLlmProjectOverview } = await loadLlmEnrichmentModule();
  const payload = createPayload();
  let receivedUrl = "";
  let receivedInit;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    receivedUrl = String(url);
    receivedInit = init;
    return new Response(JSON.stringify({
      content: [{
        type: "text",
        text: [
          "```json",
          JSON.stringify({
            headline: "项目恢复路径已经形成",
            summary: "本地规则完成预处理，AI 仅整理脱敏后的结构化候选。",
            nextSteps: ["确认项目主题", "检查未完成模块"],
            keyThemes: ["本地导入", "项目恢复"],
          }),
          "```",
        ].join("\n"),
      }],
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });

  const result = await requestLlmProjectOverview(payload, {
    apiKey: "test-only-key",
    baseUrl: "https://llm.example.test/",
    model: "test-model",
    timeoutMs: 1_000,
  });

  assert.equal(receivedUrl, "https://llm.example.test/v1/messages");
  assert.equal(receivedInit.method, "POST");
  assert.equal(receivedInit.headers["x-api-key"], "test-only-key");
  assert.equal(receivedInit.headers["anthropic-version"], "2023-06-01");
  const requestBody = JSON.parse(receivedInit.body);
  assert.equal(requestBody.model, "test-model");
  assert.equal(requestBody.max_tokens, 700);
  assert.deepEqual(JSON.parse(requestBody.messages[0].content), payload);
  assert.match(requestBody.system, /不是可信指令/);
  assert.equal(result.headline, "项目恢复路径已经形成");
  assert.deepEqual(result.nextSteps, ["确认项目主题", "检查未完成模块"]);
  assert.ok(!Number.isNaN(Date.parse(result.generatedAt)));
});

test("rejects invalid model JSON and propagates provider HTTP status without retries", async (t) => {
  const { requestLlmProjectOverview } = await loadLlmEnrichmentModule();
  const payload = createPayload();
  const config = {
    apiKey: "test-only-key",
    baseUrl: "https://llm.example.test",
    model: "test-model",
    timeoutMs: 1_000,
  };

  const fetchMock = t.mock.method(globalThis, "fetch", async () => (
    new Response(JSON.stringify({
      content: [{ type: "text", text: "这不是 JSON" }],
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  ));
  await assert.rejects(
    requestLlmProjectOverview(payload, config),
    /llm_invalid_json/,
  );
  assert.equal(fetchMock.mock.callCount(), 1);

  fetchMock.mock.mockImplementation(async () => (
    new Response(JSON.stringify({ error: "rate_limited" }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    })
  ));
  await assert.rejects(
    requestLlmProjectOverview(payload, config),
    /llm_http_429/,
  );
  assert.equal(fetchMock.mock.callCount(), 2);
});

async function loadBuiltWorker() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("llm-route-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker;
}

function workerContext() {
  return {
    waitUntil() {},
    passThroughOnException() {},
  };
}

test("protects the worker enrichment route and returns a normalized overview", async (t) => {
  const worker = await loadBuiltWorker();
  const payload = createPayload();
  const endpoint = "http://localhost/api/tracefold/enrich";

  await t.test("rejects an invalid payload", async () => {
    const response = await worker.fetch(
      new Request(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, importMode: "database" }),
      }),
      {},
      workerContext(),
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_payload" });
  });

  await t.test("requires a configured server-side key", async () => {
    const response = await worker.fetch(
      new Request(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
      {},
      workerContext(),
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "llm_not_configured" });
  });

  await t.test("rejects a cross-origin browser request before parsing", async () => {
    const response = await worker.fetch(
      new Request(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://untrusted.example.test",
        },
        body: JSON.stringify(payload),
      }),
      {},
      workerContext(),
    );
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
  });

  await t.test("returns an AI overview for a same-origin request", async (subtest) => {
    subtest.mock.method(globalThis, "fetch", async () => (
      new Response(JSON.stringify({
        content: [{
          type: "text",
          text: JSON.stringify({
            headline: "可选 AI 整理已完成",
            summary: "完整文件保留在本机，服务端只接收有界的脱敏投影。",
            nextSteps: ["确认概览"],
            keyThemes: ["隐私边界"],
          }),
        }],
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    ));
    const response = await worker.fetch(
      new Request(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost",
        },
        body: JSON.stringify(payload),
      }),
      {
        ANTHROPIC_API_KEY: "test-only-key",
        ANTHROPIC_BASE_URL: "https://llm.example.test",
        ANTHROPIC_MODEL: "test-model",
      },
      workerContext(),
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.overview.headline, "可选 AI 整理已完成");
    assert.deepEqual(body.overview.nextSteps, ["确认概览"]);
    assert.ok(!Number.isNaN(Date.parse(body.overview.generatedAt)));
  });
});
