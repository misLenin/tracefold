import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function loadDemoSessionModule() {
  const sourceUrl = new URL("../features/tracepilot/demo/DemoSessionProvider.tsx", import.meta.url);
  const temporaryUrl = new URL(`./.demo-session-test-${process.pid}-${Date.now()}.mjs`, import.meta.url);
  const source = (await readFile(sourceUrl, "utf8"))
    .replace(
      '"../../../lib/tracepilot/fixture"',
      '"../lib/tracepilot/fixture.ts"',
    )
    .replace(
      '"../../../lib/tracepilot/llm-contract"',
      '"../lib/tracepilot/llm-contract.ts"',
    );
  const output = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: "DemoSessionProvider.tsx",
  }).outputText;
  await writeFile(temporaryUrl, output, "utf8");
  try {
    return await import(`${temporaryUrl.href}?test=${Date.now()}`);
  } finally {
    await rm(temporaryUrl, { force: true });
  }
}

const {
  isImportedAnalysis,
  normalizeHydratedState,
} = await loadDemoSessionModule();

function createValidAnalysis() {
  return {
    id: "import-session-001",
    schemaVersion: 2,
    parserVersion: "local-rules-v1",
    importMode: "conversation",
    generatedAt: "2026-07-16T03:00:00.000Z",
    projectTitle: "Tracefold",
    sourceLabel: "Claude JSONL + Codex JSONL",
    sourceFiles: ["Claude Code/session.jsonl", "Codex/rollout.jsonl"],
    fileCount: 2,
    totalBytes: 4096,
    excludedFiles: 1,
    excludedDirectories: 2,
    truncatedFiles: 1,
    formatLabel: "Claude JSONL + Codex JSONL",
    conversationCount: 2,
    messageCount: 8,
    humanMessageCount: 3,
    assistantMessageCount: 5,
    counts: {
      decision: 1,
      open_loop: 1,
      abandoned: 1,
      error: 1,
    },
    findings: [
      {
        id: "finding-decision-1",
        kind: "decision",
        title: "决定保留人工确认",
        excerpt: "我们决定所有候选仍需人工确认。",
        source: "Claude Code/session.jsonl",
        role: "human",
        confidence: "explicit",
      },
      {
        id: "finding-error-1",
        kind: "error",
        title: "曾经出现导入错误",
        excerpt: "自动发现曾经没有响应。",
        source: "Codex/rollout.jsonl",
        role: "assistant",
        confidence: "possible",
      },
    ],
    modules: [
      {
        id: "module-import",
        title: "本机导入",
        source: "Claude Code/session.jsonl",
      },
    ],
    warnings: ["一个大型会话只读取尾部内容"],
    aiOverview: {
      headline: "项目地图已经形成",
      summary: "本地规则完成预处理，AI 补充了项目概览。",
      nextSteps: ["确认主题", "检查未完成模块"],
      keyThemes: ["本地导入", "关系图谱"],
      generatedAt: "2026-07-16T03:05:00.000Z",
    },
  };
}

function corruptedAnalysis(name, mutate) {
  const value = structuredClone(createValidAnalysis());
  mutate(value);
  return { name, value };
}

test("restores a complete ImportedProjectAnalysis used by workspace and export", () => {
  const analysis = createValidAnalysis();
  assert.equal(isImportedAnalysis(analysis), true);

  const hydrated = normalizeHydratedState({
    selectedSourceIds: ["conversation"],
    scopeConfirmed: true,
    analysisStage: "review_ready",
    reviewDecisions: {},
    currentSnapshotId: "draft-1",
    exportHistory: [],
    importedAnalysis: analysis,
    findingDispositions: {
      "finding-decision-1": "kept",
      "finding-error-1": "ignored",
    },
    includeUnreviewedNextSteps: false,
  });

  assert.deepEqual(hydrated.importedAnalysis, analysis);
  assert.equal(hydrated.importedAnalysis?.findings[0].kind, "decision");
  assert.equal(hydrated.importedAnalysis?.modules[0].title, "本机导入");
  assert.deepEqual(hydrated.importedAnalysis?.sourceFiles, analysis.sourceFiles);
  assert.deepEqual(hydrated.findingDispositions, {
    "finding-decision-1": "kept",
    "finding-error-1": "ignored",
  });
  assert.equal(hydrated.includeUnreviewedNextSteps, false);
});

test("restores only kept and ignored finding dispositions", () => {
  const baseState = {
    selectedSourceIds: ["conversation"],
    scopeConfirmed: true,
    analysisStage: "review_ready",
    reviewDecisions: {},
    currentSnapshotId: "draft-1",
    exportHistory: [],
    importedAnalysis: createValidAnalysis(),
  };
  const hydrated = normalizeHydratedState({
    ...baseState,
    findingDispositions: {
      "finding-decision-1": "kept",
      "finding-error-1": "ignored",
      "finding-open-loop-1": "pending",
      "finding-abandoned-1": null,
      "finding-invalid-number": 1,
    },
  });

  assert.deepEqual(hydrated.findingDispositions, {
    "finding-decision-1": "kept",
    "finding-error-1": "ignored",
  });
  assert.deepEqual(normalizeHydratedState({
    ...baseState,
    findingDispositions: ["kept", "ignored"],
  }).findingDispositions, {});
  assert.equal(normalizeHydratedState(baseState).includeUnreviewedNextSteps, true);
  assert.equal(normalizeHydratedState({
    ...baseState,
    includeUnreviewedNextSteps: false,
  }).includeUnreviewedNextSteps, false);
  assert.equal(normalizeHydratedState({
    ...baseState,
    includeUnreviewedNextSteps: "false",
  }).includeUnreviewedNextSteps, true);
});

test("rejects legacy and structurally damaged imported analyses during hydration", () => {
  const legacy = {
    id: "import-old",
    projectTitle: "旧版导入",
    messageCount: 1,
    fileCount: 1,
    sourceFiles: ["session.jsonl"],
    findings: [],
    modules: [],
    warnings: [],
    counts: { decision: 0, open_loop: 0, abandoned: 0, error: 0 },
  };
  const invalidCases = [
    { name: "null", value: null },
    { name: "array", value: [] },
    { name: "legacy schema", value: legacy },
    corruptedAnalysis("wrong schema version", (value) => { value.schemaVersion = 1; }),
    corruptedAnalysis("wrong parser version", (value) => { value.parserVersion = "local-rules-v0"; }),
    corruptedAnalysis("unknown import mode", (value) => { value.importMode = "database"; }),
    corruptedAnalysis("invalid generated time", (value) => { value.generatedAt = "not-a-date"; }),
    corruptedAnalysis("empty project title", (value) => { value.projectTitle = " "; }),
    corruptedAnalysis("missing source label", (value) => { delete value.sourceLabel; }),
    corruptedAnalysis("non-string source path", (value) => { value.sourceFiles[0] = { path: "session.jsonl" }; }),
    corruptedAnalysis("negative file count", (value) => { value.fileCount = -1; }),
    corruptedAnalysis("fractional byte count", (value) => { value.totalBytes = 10.5; }),
    corruptedAnalysis("negative optional count", (value) => { value.truncatedFiles = -1; }),
    corruptedAnalysis("missing format label", (value) => { delete value.formatLabel; }),
    corruptedAnalysis("negative message count", (value) => { value.messageCount = -1; }),
    corruptedAnalysis("missing count kind", (value) => { delete value.counts.error; }),
    corruptedAnalysis("non-number count", (value) => { value.counts.decision = "1"; }),
    corruptedAnalysis("invalid finding kind", (value) => { value.findings[0].kind = "task"; }),
    corruptedAnalysis("invalid finding role", (value) => { value.findings[0].role = "developer"; }),
    corruptedAnalysis("invalid finding confidence", (value) => { value.findings[0].confidence = "certain"; }),
    corruptedAnalysis("missing finding excerpt", (value) => { delete value.findings[0].excerpt; }),
    corruptedAnalysis("non-string finding source", (value) => { value.findings[0].source = 42; }),
    corruptedAnalysis("invalid module", (value) => { value.modules[0].title = null; }),
    corruptedAnalysis("non-string warning", (value) => { value.warnings.push({ message: "warning" }); }),
    corruptedAnalysis("invalid AI overview", (value) => { value.aiOverview.nextSteps = []; }),
  ];

  for (const invalid of invalidCases) {
    assert.equal(isImportedAnalysis(invalid.value), false, invalid.name);
    const hydrated = normalizeHydratedState({
      selectedSourceIds: ["kept"],
      scopeConfirmed: true,
      analysisStage: "review_ready",
      reviewDecisions: {},
      currentSnapshotId: "draft-1",
      exportHistory: [],
      importedAnalysis: invalid.value,
    });
    assert.equal(hydrated.importedAnalysis, null, invalid.name);
    assert.deepEqual(hydrated.selectedSourceIds, ["kept"], invalid.name);
    assert.equal(hydrated.scopeConfirmed, true, invalid.name);
  }
});

test("accepts optional counters only when they remain non-negative integers", () => {
  const withoutOptionalFields = createValidAnalysis();
  delete withoutOptionalFields.importMode;
  delete withoutOptionalFields.excludedFiles;
  delete withoutOptionalFields.excludedDirectories;
  delete withoutOptionalFields.truncatedFiles;
  assert.equal(isImportedAnalysis(withoutOptionalFields), true);

  for (const field of ["excludedFiles", "excludedDirectories", "truncatedFiles"]) {
    const analysis = createValidAnalysis();
    analysis[field] = "0";
    assert.equal(isImportedAnalysis(analysis), false, field);
  }
});

test("accepts every declared import, finding, role, and confidence enum member", () => {
  for (const importMode of ["conversation", "project"]) {
    const analysis = createValidAnalysis();
    analysis.importMode = importMode;
    assert.equal(isImportedAnalysis(analysis), true, importMode);
  }

  for (const kind of ["decision", "open_loop", "abandoned", "error"]) {
    const analysis = createValidAnalysis();
    analysis.findings[0].kind = kind;
    assert.equal(isImportedAnalysis(analysis), true, kind);
  }

  for (const role of ["human", "assistant", "system", "unknown"]) {
    const analysis = createValidAnalysis();
    analysis.findings[0].role = role;
    assert.equal(isImportedAnalysis(analysis), true, role);
  }

  for (const confidence of ["explicit", "possible"]) {
    const analysis = createValidAnalysis();
    analysis.findings[0].confidence = confidence;
    assert.equal(isImportedAnalysis(analysis), true, confidence);
  }
});

test("reuses the strict ImportedProjectAnalysis guard for Companion responses", async () => {
  const importFlow = await readFile(
    new URL("../features/tracepilot/import/ImportFlow.tsx", import.meta.url),
    "utf8",
  );
  assert.match(importFlow, /import \{ isImportedAnalysis, useDemoSession \} from "\.\.\/demo\/DemoSessionProvider"/);
  assert.match(importFlow, /return isImportedAnalysis\(candidate\) \? candidate : null/);
  assert.doesNotMatch(importFlow, /candidate as unknown as ImportedProjectAnalysis/);
});
