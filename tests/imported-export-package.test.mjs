import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { analyzeConversationSources } from "../lib/tracepilot/conversation-parser.ts";

async function loadExportPackageModule() {
  const sourceUrl = new URL("../lib/tracepilot/export-package.ts", import.meta.url);
  const temporaryUrl = new URL(`./.export-package-test-${process.pid}-${Date.now()}.ts`, import.meta.url);
  const source = (await readFile(sourceUrl, "utf8"))
    .replace('from "./fixture"', 'from "../lib/tracepilot/fixture.ts"');
  await writeFile(temporaryUrl, source, "utf8");
  try {
    return await import(`${temporaryUrl.href}?test=${Date.now()}`);
  } finally {
    await rm(temporaryUrl, { force: true });
  }
}

const {
  buildExportPackage,
  buildExportPackagePlan,
  summarizeExportPackagePlan,
} = await loadExportPackageModule();

const SECRET = ["sk", "proj", "abcdefghijklmnopqrstuvwxyz123456"].join("-");
const WINDOWS_PATH = "C:\\Users\\Alice\\private\\tracepilot\\session.jsonl";
const SECOND_WINDOWS_PATH = "D:\\Teams\\Nebula\\session.jsonl";
const POSIX_PATH = "/Users/alice/private/tracepilot/error.log";
const RAW_TRANSCRIPT = "FULL_ORIGINAL_TRANSCRIPT_SHOULD_NEVER_ENTER_THE_EXPORT_PACKAGE";
const REMOTE_MARKDOWN = "![tracking](https://telemetry.example/pixel.gif)";
const GENERIC_TOKEN = "opaque-token-value-48291";
const JSON_TOKEN = "json-token-value-73195";
const REFRESH_TOKEN = "refresh-value-93572";
const AWS_SECRET = "aws-secret-value-62841";
const BASIC_CREDENTIAL = "dHJhY2VwaWxvdDpzZWNyZXQ=";
const HTTP_PASSWORD = "http-password-49318";
const EXTRA_PRIVATE_PATHS = [
  "/root/.ssh/id_ed25519",
  "/etc/nginx/nginx.conf",
  "/Volumes/Research/tracepilot.db",
  "~/.aws/credentials",
];
const DATABASE_PASSWORDS = [
  "pg-password-917",
  "mysql-password-428",
  "mongo-password-563",
  "redis-password-184",
  "amqp-password-739",
];
const DATABASE_URLS = [
  `postgresql://tracepilot:${DATABASE_PASSWORDS[0]}@localhost:5432/decisions`,
  `mysql://tracepilot:${DATABASE_PASSWORDS[1]}@127.0.0.1:3306/decisions`,
  `mongodb+srv://tracepilot:${DATABASE_PASSWORDS[2]}@cluster.example.net/decisions`,
  `redis://:${DATABASE_PASSWORDS[3]}@127.0.0.1:6379/0`,
  `amqp://tracepilot:${DATABASE_PASSWORDS[4]}@localhost:5672/tracepilot`,
];

const importedAnalysis = {
  id: "import-nebula-001",
  schemaVersion: 2,
  parserVersion: "local-rules-v1",
  importMode: "conversation",
  generatedAt: "2026-07-16T02:10:00.000Z",
  projectTitle: "星图决策台 / Nebula",
  sourceLabel: `Claude Code · ${WINDOWS_PATH}`,
  sourceFiles: [
    WINDOWS_PATH,
    SECOND_WINDOWS_PATH,
    "sessions/2026/07/rollout-alpha.jsonl",
    POSIX_PATH,
  ],
  fileCount: 4,
  totalBytes: 12_345,
  excludedFiles: 2,
  excludedDirectories: 1,
  truncatedFiles: 1,
  formatLabel: "Claude JSONL + Codex JSONL",
  conversationCount: 2,
  messageCount: 16,
  humanMessageCount: 7,
  assistantMessageCount: 9,
  counts: {
    decision: 1,
    open_loop: 1,
    error: 1,
    abandoned: 1,
  },
  findings: [
    {
      id: "decision-1",
      kind: "decision",
      title: "决定采用按项目隔离的自动扫描",
      excerpt: `我们决定继续自动扫描；api_key="${SECRET}"，旧配置位于 ${WINDOWS_PATH}。${REMOTE_MARKDOWN}`,
      source: WINDOWS_PATH,
      role: "human",
      confidence: "explicit",
    },
    {
      id: "open-loop-1",
      kind: "open_loop",
      title: "导出后的人工确认仍未完成",
      excerpt: "下一步需要逐条确认动态候选，再发布正式快照。",
      source: "sessions/2026/07/rollout-alpha.jsonl",
      role: "assistant",
      confidence: "explicit",
    },
    {
      id: "error-1",
      kind: "error",
      title: "项目列表曾经没有响应",
      excerpt: `错误日志位于 ${POSIX_PATH}，当前仍需核验修复状态。`,
      source: POSIX_PATH,
      role: "assistant",
      confidence: "possible",
    },
    {
      id: "abandoned-1",
      kind: "abandoned",
      title: "放弃混合不同工作目录",
      excerpt: "已经放弃把多个 cwd 的会话合并成同一个项目。",
      source: SECOND_WINDOWS_PATH,
      role: "human",
      confidence: "explicit",
    },
  ],
  modules: [
    {
      id: "module-import",
      title: "本机对话发现",
      source: WINDOWS_PATH,
    },
    {
      id: "module-export",
      title: "C# 导出]规格^块",
      source: "docs/EXPORT.md",
    },
  ],
  warnings: [
    `读取 ${WINDOWS_PATH} 时发现 token=${SECRET}`,
    `token=${GENERIC_TOKEN}; refresh_token=${REFRESH_TOKEN}; {"token":"${JSON_TOKEN}"}`,
    `AWS_SECRET_ACCESS_KEY=${AWS_SECRET}`,
    `Authorization: Basic ${BASIC_CREDENTIAL}`,
    `远端地址 https://tracepilot:${HTTP_PASSWORD}@example.test/private`,
    `本机路径 ${EXTRA_PRIVATE_PATHS.join("、")}`,
    "一个大型会话只分析了尾部内容",
    ...DATABASE_URLS.map((url) => `本机连接检查：${url}`),
  ],
  rawText: RAW_TRANSCRIPT,
  rawConversation: [
    { role: "user", content: `${RAW_TRANSCRIPT}:${SECRET}:${WINDOWS_PATH}` },
  ],
};

function sha256(content) {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function assertZipMatchesRecords(pkg) {
  const archive = unzipSync(pkg.bytes);
  const archivePaths = Object.keys(archive).sort();
  const recordPaths = pkg.files.map((file) => file.path).sort();
  assert.deepEqual(archivePaths, recordPaths);
  assert.equal(pkg.markdownFiles, pkg.files.filter((file) => file.path.endsWith(".md")).length);
  assert.equal(pkg.jsonFiles, pkg.files.filter((file) => file.path.endsWith(".json")).length);

  for (const record of pkg.files) {
    assert.equal(strFromU8(archive[record.path]), record.content, record.path);
    assert.equal(record.bytes, Buffer.byteLength(record.content, "utf8"), record.path);
    assert.equal(record.sha256, sha256(record.content), record.path);
    assert.match(record.sha256, /^[a-f0-9]{64}$/u, record.path);
  }
}

function assertDynamicPrivacy(pkg) {
  const content = pkg.files.map((file) => `${file.path}\n${file.content}`).join("\n");
  const markdown = pkg.files.filter((file) => file.path.endsWith(".md")).map((file) => file.content).join("\n");
  assert.doesNotMatch(content, /Factor Factory/);
  assert.doesNotMatch(content, /Sharpe 1\.91|Fitness 1\.61|真实 BRAIN|209 项已验证|43 项未覆盖/);
  assert.doesNotMatch(content, new RegExp(SECRET, "u"));
  assert.doesNotMatch(content, /C:\\Users\\Alice/iu);
  assert.doesNotMatch(content, /\/Users\/alice/iu);
  assert.doesNotMatch(content, new RegExp(RAW_TRANSCRIPT, "u"));
  assert.doesNotMatch(content, /rawConversation|rawText/);
  assert.doesNotMatch(markdown, /!\[tracking\]\(https:\/\/telemetry\.example/u);
  for (const credential of [GENERIC_TOKEN, JSON_TOKEN, REFRESH_TOKEN, AWS_SECRET, BASIC_CREDENTIAL, HTTP_PASSWORD]) {
    assert.doesNotMatch(content, new RegExp(credential, "u"));
  }
  for (const path of EXTRA_PRIVATE_PATHS) {
    assert.doesNotMatch(content, new RegExp(path.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"));
  }
  for (const password of DATABASE_PASSWORDS) {
    assert.doesNotMatch(content, new RegExp(password, "u"));
  }
  assert.match(content, /\[已脱敏/);
  assert.match(content, /星图决策台 \/ Nebula/);
}

function assertAnalysisMetadata(pkg, projectStatePath, frontmatterPath) {
  const projectStateRecord = pkg.files.find((file) => file.path === projectStatePath);
  const frontmatterRecord = pkg.files.find((file) => file.path === frontmatterPath);
  assert.ok(projectStateRecord, projectStatePath);
  assert.ok(frontmatterRecord, frontmatterPath);

  const projectState = JSON.parse(projectStateRecord.content);
  assert.equal(projectState.analysis.source_schema_version, 2);
  assert.equal(projectState.analysis.parser_version, importedAnalysis.parserVersion);
  assert.equal(projectState.analysis.generated_at, importedAnalysis.generatedAt);
  assert.equal(projectState.analysis.format_label, importedAnalysis.formatLabel);
  assert.match(frontmatterRecord.content, /parser_version: "local-rules-v1"/);
  assert.match(frontmatterRecord.content, /generated_at: "2026-07-16T02:10:00\.000Z"/);
}

test("builds an imported Agent handoff ZIP from dynamic findings only", async () => {
  const plan = buildExportPackagePlan("agent", importedAnalysis);
  const summary = summarizeExportPackagePlan(plan);
  const pkg = await buildExportPackage("agent", importedAnalysis);

  assert.equal(plan.imported, true);
  assert.equal(plan.snapshot, "Imported Draft");
  assert.equal(plan.projectName, importedAnalysis.projectTitle);
  assert.equal(plan.includeManifest, false);
  assert.equal(summary.files, 9);
  assert.equal(summary.markdownFiles, 7);
  assert.equal(summary.jsonFiles, 2);
  assert.equal(pkg.files.length, summary.files);
  assert.equal(pkg.markdownFiles, summary.markdownFiles);
  assert.equal(pkg.jsonFiles, summary.jsonFiles);
  assert.match(pkg.filename, /^星图决策台-Nebula-Agent-Handoff\.zip$/u);

  const paths = new Set(pkg.files.map((file) => file.path));
  for (const expected of [
    "Agent-Handoff/AGENT_HANDOFF.md",
    "Agent-Handoff/PROJECT_MAP.md",
    "Agent-Handoff/DECISIONS_PENDING.md",
    "Agent-Handoff/OPEN_LOOPS_PENDING.md",
    "Agent-Handoff/ERRORS_AND_FAILURES.md",
    "Agent-Handoff/ABANDONED_PLANS.md",
    "Agent-Handoff/MODULES.md",
    "Agent-Handoff/PROJECT_STATE.json",
    "Agent-Handoff/SOURCE_INDEX.json",
  ]) {
    assert.ok(paths.has(expected), expected);
  }

  const combined = pkg.files.map((file) => file.content).join("\n");
  assert.match(combined, /当前方向 · 自动识别·待确认/);
  assert.match(combined, /下一步 · 随交接保留/);
  assert.match(combined, /已知问题 · 自动识别·待确认/);
  assert.match(combined, /已停止方向 · 自动识别·待确认/);
  assert.doesNotMatch(combined, /决定候选 · Pending|未完成候选 · Pending|错误与失败记录 · Pending|放弃计划记录 · Pending/);
  assert.match(combined, /本机对话发现/);
  assert.match(combined, /C# 导出/);
  assert.match(combined, /"raw_content_included": false/);
  assert.match(combined, /"verification": "unverified"/);
  assert.match(combined, /"credential_redaction": "best_effort"/);
  assert.match(combined, /"absolute_path_redaction": "best_effort"/);

  const sourceIndex = JSON.parse(pkg.files.find((file) => file.path === "Agent-Handoff/SOURCE_INDEX.json").content);
  assert.equal(sourceIndex.sources.length, 4);
  assert.deepEqual(sourceIndex.sources.slice(0, 2).map(({ id, file }) => ({ id, file })), [
    { id: "SRC-001", file: "session.jsonl" },
    { id: "SRC-002", file: "session.jsonl" },
  ]);
  const projectState = JSON.parse(pkg.files.find((file) => file.path === "Agent-Handoff/PROJECT_STATE.json").content);
  assert.equal(projectState.findings.find((finding) => finding.kind === "decision").source, "SRC-001 · session.jsonl");
  assert.equal(projectState.findings.find((finding) => finding.kind === "abandoned").source, "SRC-002 · session.jsonl");
  assert.equal(projectState.findings.find((finding) => finding.kind === "open_loop").include_in_handoff, true);
  assert.deepEqual(projectState.handoff_policy, {
    include_unreviewed_next_steps: true,
    included_next_steps: 1,
    excluded_next_steps: 0,
    note: "默认纳入只影响交接清单，不构成人工确认或事实验证。",
  });

  const reviewedPackage = await buildExportPackage("agent", importedAnalysis, {
    "decision-1": "kept",
    "error-1": "ignored",
  });
  const reviewedState = JSON.parse(reviewedPackage.files.find((file) => file.path === "Agent-Handoff/PROJECT_STATE.json").content);
  assert.equal(reviewedState.findings.find((finding) => finding.id === "decision-1").status, "kept");
  assert.equal(reviewedState.findings.find((finding) => finding.id === "decision-1").verification, "user_selected");
  assert.equal(reviewedState.findings.find((finding) => finding.id === "error-1").status, "ignored");
  assert.equal(reviewedState.findings.find((finding) => finding.id === "error-1").verification, "user_ignored");
  assert.deepEqual(reviewedState.review_summary, {
    kept: 1,
    ignored: 1,
    pending: 2,
    note: "用户纳入表示进入交接清单，不等于外部事实已经验证。",
  });

  const policyOffPlan = buildExportPackagePlan("agent", importedAnalysis, {}, false);
  const policyOffLoops = policyOffPlan.files["Agent-Handoff/OPEN_LOOPS_PENDING.md"];
  const policyOffState = JSON.parse(policyOffPlan.files["Agent-Handoff/PROJECT_STATE.json"]);
  assert.doesNotMatch(policyOffLoops, /导出后的人工确认仍未完成/);
  assert.match(policyOffLoops, /当前没有纳入交接的下一步/);
  assert.equal(policyOffState.findings.find((finding) => finding.id === "open-loop-1").include_in_handoff, false);
  assert.equal(policyOffState.handoff_policy.included_next_steps, 0);

  const explicitlyIncludedPlan = buildExportPackagePlan("agent", importedAnalysis, { "open-loop-1": "kept" }, false);
  assert.match(explicitlyIncludedPlan.files["Agent-Handoff/OPEN_LOOPS_PENDING.md"], /导出后的人工确认仍未完成/);
  const explicitlyIncludedState = JSON.parse(explicitlyIncludedPlan.files["Agent-Handoff/PROJECT_STATE.json"]);
  assert.equal(explicitlyIncludedState.findings.find((finding) => finding.id === "open-loop-1").include_in_handoff, true);

  const excludedPlan = buildExportPackagePlan("agent", importedAnalysis, { "open-loop-1": "ignored" }, true);
  assert.doesNotMatch(excludedPlan.files["Agent-Handoff/OPEN_LOOPS_PENDING.md"], /导出后的人工确认仍未完成/);
  const excludedState = JSON.parse(excludedPlan.files["Agent-Handoff/PROJECT_STATE.json"]);
  assert.equal(excludedState.findings.find((finding) => finding.id === "open-loop-1").include_in_handoff, false);

  assertZipMatchesRecords(pkg);
  assertDynamicPrivacy(pkg);
  assertAnalysisMetadata(
    pkg,
    "Agent-Handoff/PROJECT_STATE.json",
    "Agent-Handoff/AGENT_HANDOFF.md",
  );
});

test("preserves same-named sources from real parsing through final export", async () => {
  const first = "User: 我们决定保留来源 A。";
  const second = "User: 下一步仍需核验来源 B。";
  const analysis = analyzeConversationSources([
    {
      name: "C:/repo-a/logs/session.txt",
      text: first,
      size: first.length,
      analysisKind: "conversation",
    },
    {
      name: "D:/repo-b/logs/session.txt",
      text: second,
      size: second.length,
      analysisKind: "conversation",
    },
  ]);
  const pkg = await buildExportPackage("agent", analysis);
  const sourceIndex = JSON.parse(pkg.files.find((file) => file.path === "Agent-Handoff/SOURCE_INDEX.json").content);
  const projectState = JSON.parse(pkg.files.find((file) => file.path === "Agent-Handoff/PROJECT_STATE.json").content);

  assert.deepEqual(sourceIndex.sources.map(({ id, file }) => ({ id, file })), [
    { id: "SRC-001", file: "session.txt · 同名来源 1/2" },
    { id: "SRC-002", file: "session.txt · 同名来源 2/2" },
  ]);
  assert.deepEqual(new Set(projectState.findings.map((finding) => finding.source)), new Set([
    "SRC-001 · session.txt · 同名来源 1/2",
    "SRC-002 · session.txt · 同名来源 2/2",
  ]));
});

test("builds an imported Obsidian Vault with classification notes and a valid manifest", async () => {
  const plan = buildExportPackagePlan("obsidian", importedAnalysis);
  const summary = summarizeExportPackagePlan(plan);
  const pkg = await buildExportPackage("obsidian", importedAnalysis);

  assert.equal(plan.imported, true);
  assert.equal(plan.includeManifest, true);
  assert.equal(summary.files, 25);
  assert.equal(summary.markdownFiles, 18);
  assert.equal(summary.jsonFiles, 7);
  assert.equal(pkg.files.length, summary.files);
  assert.equal(pkg.markdownFiles, summary.markdownFiles);
  assert.equal(pkg.jsonFiles, summary.jsonFiles);
  assert.match(pkg.filename, /^星图决策台-Nebula-Tracefold-Vault\.zip$/u);

  const paths = new Set(pkg.files.map((file) => file.path));
  for (const expected of [
    "Obsidian-Vault/README-先打开这里.md",
    "Obsidian-Vault/00_Project_Home.md",
    "Obsidian-Vault/01_Evidence_Boundaries.md",
    "Obsidian-Vault/02_Review_Queue.md",
    "Obsidian-Vault/Modules/MOD-001-本机对话发现.md",
    "Obsidian-Vault/Modules/MOD-002-C-导出-规格-块.md",
    "Obsidian-Vault/Findings/DECISION-001.md",
    "Obsidian-Vault/Findings/OPEN-LOOP-001.md",
    "Obsidian-Vault/Findings/ERROR-001.md",
    "Obsidian-Vault/Findings/ABANDONED-001.md",
    "Obsidian-Vault/.tracepilot/project-state.json",
    "Obsidian-Vault/.tracepilot/source-index.json",
    "Obsidian-Vault/.tracepilot/manifest.json",
    "Obsidian-Vault/Agent-Handoff/AGENT_HANDOFF.md",
  ]) {
    assert.ok(paths.has(expected), expected);
  }

  const manifestRecord = pkg.files.find((file) => file.path === "Obsidian-Vault/.tracepilot/manifest.json");
  assert.ok(manifestRecord);
  const manifest = JSON.parse(manifestRecord.content);
  assert.equal(manifest.schema_version, "tracepilot.export.v2");
  assert.equal(manifest.snapshot, "Imported Draft");
  assert.equal(manifest.project, importedAnalysis.projectTitle);
  assert.equal(manifest.status, "pending");
  assert.equal(manifest.verification, "unverified");
  assert.equal(manifest.raw_content_included, false);
  assert.equal(manifest.file_count, pkg.files.length);
  assert.equal(manifest.markdown_files, pkg.markdownFiles);
  assert.equal(manifest.json_files, pkg.jsonFiles);
  assert.equal(manifest.files.length, pkg.files.length - 1);

  for (const item of manifest.files) {
    const record = pkg.files.find((file) => file.path === item.path);
    assert.ok(record, item.path);
    assert.equal(item.bytes, record.bytes, item.path);
    assert.equal(item.sha256, record.sha256, item.path);
  }

  const home = pkg.files.find((file) => file.path === "Obsidian-Vault/00_Project_Home.md")?.content ?? "";
  assert.match(home, /\[\[Findings\/DECISION-001\|决定采用按项目隔离的自动扫描\]\]/);
  assert.match(home, /\[\[Findings\/OPEN-LOOP-001\|导出后的人工确认仍未完成\]\]/);
  assert.match(home, /\[\[Findings\/ERROR-001\|项目列表曾经没有响应\]\]/);
  assert.match(home, /\[\[Findings\/ABANDONED-001\|放弃混合不同工作目录\]\]/);
  assert.match(home, /\[\[Modules\/MOD-001-本机对话发现\|本机对话发现\]\]/);
  assert.match(home, /\[\[Modules\/MOD-002-C-导出-规格-块\|C 导出 规格 块\]\]/);
  assert.doesNotMatch(home, /\[\[Modules\/[^\n|]*[#\]^]/u);

  assertZipMatchesRecords(pkg);
  assertDynamicPrivacy(pkg);
  assertAnalysisMetadata(
    pkg,
    "Obsidian-Vault/.tracepilot/project-state.json",
    "Obsidian-Vault/00_Project_Home.md",
  );
});

test("preserves the Factor Factory export contract when no imported analysis is supplied", async () => {
  const agentPlan = buildExportPackagePlan("agent");
  const obsidianPlan = buildExportPackagePlan("obsidian");
  const agentSummary = summarizeExportPackagePlan(agentPlan);
  const obsidianSummary = summarizeExportPackagePlan(obsidianPlan);
  const agentPackage = await buildExportPackage("agent");
  const obsidianPackage = await buildExportPackage("obsidian");

  assert.equal(agentPlan.imported, false);
  assert.equal(obsidianPlan.imported, false);
  assert.equal(agentSummary.files, 6);
  assert.equal(agentSummary.markdownFiles, 4);
  assert.equal(agentSummary.jsonFiles, 2);
  assert.equal(obsidianSummary.files, 34);
  assert.equal(obsidianSummary.markdownFiles, 28);
  assert.equal(obsidianSummary.jsonFiles, 6);
  assert.equal(agentPackage.filename, "Factor-Factory-Agent-Handoff.zip");
  assert.equal(obsidianPackage.filename, "Factor-Factory-Tracefold-Vault.zip");
  assert.match(agentPackage.files.map((file) => file.content).join("\n"), /Factor Factory/);
  assert.match(obsidianPackage.files.map((file) => file.content).join("\n"), /Snapshot V2/);
  assertZipMatchesRecords(agentPackage);
  assertZipMatchesRecords(obsidianPackage);
});

test("routes imported projects to their own export page without hard-coded Factor Factory IDs", async () => {
  const workspace = await readFile(new URL("../features/tracepilot/workspace/Workspace.tsx", import.meta.url), "utf8");
  const exportPage = await readFile(new URL("../features/tracepilot/export/ExportPage.tsx", import.meta.url), "utf8");
  const appChrome = await readFile(new URL("../features/tracepilot/AppChrome.tsx", import.meta.url), "utf8");

  assert.match(workspace, /href=\{`\/projects\/\$\{projectId\}\/export\?format=agent`\}/);
  assert.match(workspace, /\{analysis \? "导出项目" : "导出"\}/);
  assert.doesNotMatch(workspace, /\{!analysis && <Link[^>]+export/s);

  assert.match(exportPage, /useParams<\{ projectId: string \}>/);
  assert.match(exportPage, /const projectRoute = `\/projects\/\$\{projectId\}`/);
  assert.match(exportPage, /buildExportPackage\([\s\S]*?format,[\s\S]*?analysis \?\? undefined,[\s\S]*?state\.findingDispositions,[\s\S]*?state\.includeUnreviewedNextSteps/);
  assert.match(exportPage, /未处理的下一步也随包导出/);
  assert.match(exportPage, /router\.replace\(`\$\{projectRoute\}\/export\?format=\$\{id\}`\)/);
  assert.match(exportPage, /router\.push\(`\$\{projectRoute\}\?view=overview/);
  assert.match(exportPage, /项目专属/);
  assert.doesNotMatch(exportPage, /\/projects\/factor-factory/);

  assert.match(appChrome, /const isFactorFactory = projectId === "factor-factory"/);
  assert.match(appChrome, /state\.importedAnalysis\?\.id === projectId/);
  assert.match(appChrome, /isFactorFactory\s*\?\s*"Factor Factory"/);
  assert.doesNotMatch(appChrome, /state\.importedAnalysis\?\.projectTitle \?\? "Factor Factory"/);
});
