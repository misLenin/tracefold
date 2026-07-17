import assert from "node:assert/strict";
import test from "node:test";
import { analyzeConversationSources } from "../lib/tracepilot/conversation-parser.ts";

test("parses ChatGPT exports and extracts traceable project findings", () => {
  const input = JSON.stringify([
    {
      title: "Tracefold 重构",
      mapping: {
        user: {
          message: {
            author: { role: "user" },
            content: { parts: ["我们决定改为黑白宇宙界面。下一步还需要完成导入解析。"] },
          },
        },
        assistant: {
          message: {
            author: { role: "assistant" },
            content: { parts: ["上一版上传后没有反应，这是一个错误。旧的本地路径方案已经放弃。"] },
          },
        },
      },
    },
  ]);

  const result = analyzeConversationSources([{ name: "conversations.json", text: input, size: input.length }]);

  assert.equal(result.projectTitle, "Tracefold 重构");
  assert.equal(result.conversationCount, 1);
  assert.equal(result.messageCount, 2);
  assert.equal(result.humanMessageCount, 1);
  assert.equal(result.assistantMessageCount, 1);
  assert.ok(result.counts.decision >= 1);
  assert.ok(result.counts.open_loop >= 1);
  assert.ok(result.counts.error >= 1);
  assert.ok(result.counts.abandoned >= 1);
  assert.ok(result.findings.every((finding) => input.includes(finding.excerpt)));
  assert.equal(result.parserVersion, "local-rules-v1");
});

test("parses Claude exports and plain role-prefixed text", () => {
  const claude = JSON.stringify([
    {
      name: "项目讨论",
      chat_messages: [
        { sender: "human", text: "最终确认保留人工审核。" },
        { sender: "assistant", text: "待确认导出格式。" },
      ],
    },
  ]);
  const text = "User: 页面无法运行，出现 error。\nAssistant: 先修复导入流程。";
  const result = analyzeConversationSources([
    { name: "claude.json", text: claude, size: claude.length },
    { name: "notes.txt", text, size: text.length },
  ]);

  assert.equal(result.fileCount, 2);
  assert.equal(result.humanMessageCount, 2);
  assert.equal(result.assistantMessageCount, 2);
  assert.ok(result.counts.decision >= 1);
  assert.ok(result.counts.open_loop >= 1);
  assert.ok(result.counts.error >= 1);
});

test("does not classify explicit no-error statements as failures", () => {
  const text = "User: 已确认当前没有错误，也未发现异常。所有待办均已完成，方案没有放弃。\nAssistant: 导出格式待确认。";
  const result = analyzeConversationSources([{ name: "clean.txt", text, size: text.length }]);
  assert.equal(result.counts.error, 0);
  assert.equal(result.counts.open_loop, 1);
  assert.equal(result.counts.abandoned, 0);
  assert.equal(result.counts.decision, 1);
  assert.equal(result.findings.filter((finding) => finding.excerpt.includes("待确认") && finding.kind === "decision").length, 0);
});

test("parses native Claude Code and Codex JSONL sessions", () => {
  const claude = [
    JSON.stringify({
      type: "user",
      sessionId: "claude-session-1",
      message: {
        role: "user",
        content: [{ type: "text", text: "我们决定使用本机目录导入。" }],
      },
    }),
    JSON.stringify({
      type: "assistant",
      sessionId: "claude-session-1",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "下一步还需要验证浏览器授权。" }],
      },
    }),
  ].join("\n");
  const codex = [
    JSON.stringify({
      type: "session_meta",
      payload: { id: "codex-session-1", thread_name: "本机目录导入" },
    }),
    JSON.stringify({
      type: "event_msg",
      payload: { type: "user_message", message: "确认先索引文件，再读取正文。" },
    }),
    JSON.stringify({
      type: "response_item",
      payload: {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "旧版直接读取整个目录的方案已经放弃。" }],
      },
    }),
  ].join("\n");

  const result = analyzeConversationSources([
    { name: "claude-project/session.jsonl", text: claude, size: claude.length, analysisKind: "conversation" },
    { name: "sessions/2026/07/rollout.jsonl", text: codex, size: codex.length, analysisKind: "conversation" },
  ], { mode: "conversation", rootName: "本机对话" });

  assert.equal(result.projectTitle, "本机对话");
  assert.equal(result.conversationCount, 2);
  assert.equal(result.humanMessageCount, 2);
  assert.equal(result.assistantMessageCount, 2);
  assert.match(result.formatLabel, /Claude JSONL/);
  assert.match(result.formatLabel, /Codex JSONL/);
  assert.ok(result.counts.decision >= 2);
  assert.ok(result.counts.open_loop >= 1);
  assert.ok(result.counts.abandoned >= 1);
});

test("parses Codex envelope records when they are exported as a JSON array", () => {
  const codex = JSON.stringify([
    {
      type: "session_meta",
      payload: { id: "codex-json-1", thread_name: "JSON 数组会话" },
    },
    {
      type: "event_msg",
      payload: { type: "user_message", message: "确认采用尾部采样。" },
    },
    {
      type: "response_item",
      payload: {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "下一步仍需验证云端导入。" }],
      },
    },
  ]);

  const result = analyzeConversationSources([{
    name: "codex-export.json",
    text: codex,
    size: codex.length,
    analysisKind: "conversation",
  }]);

  assert.equal(result.projectTitle, "JSON 数组会话");
  assert.equal(result.conversationCount, 1);
  assert.equal(result.humanMessageCount, 1);
  assert.equal(result.assistantMessageCount, 1);
  assert.match(result.formatLabel, /Codex JSON/);
});

test("redacts credentials, JWTs, bearer tokens, and user home paths", () => {
  const apiKey = ["sk", "proj", "abcdefghijklmnopqrstuvwxyz123456"].join("-");
  const bearer = "Bearer abcdefghijklmnopqrstuvwxyz.123456";
  const jwt = "eyJabcdefghijklmno.eyJpqrstuvwxyz12.signature123456789";
  const genericToken = "opaque-session-token-48192";
  const awsSecret = "aws-secret-value-73918";
  const basic = "dHJhY2VwaWxvdDpzZWNyZXQ=";
  const httpPassword = "http-password-18492";
  const redisPassword = "redis-password-59173";
  const text = [
    `User: 我们决定使用 api_key=${apiKey}，配置位于 C:\\Users\\Alice\\private\\config.json。`,
    `Assistant: 下一步验证 ${bearer} 和 ${jwt}，同时检查 /Users/alice/project/.env。`,
    `User: token=${genericToken}; {"AWS_SECRET_ACCESS_KEY":"${awsSecret}"}; Authorization: Basic ${basic}`,
    `Assistant: 旧地址 https://tracepilot:${httpPassword}@example.test 和 redis://:${redisPassword}@localhost:6379/0 已放弃。`,
  ].join("\n");

  const result = analyzeConversationSources([{
    name: "C:/Users/Alice/project/session.txt",
    text,
    size: text.length,
    analysisKind: "conversation",
  }]);
  const serialized = JSON.stringify(result);

  assert.ok(!serialized.includes(apiKey));
  assert.doesNotMatch(serialized, /abcdefghijklmnopqrstuvwxyz\.123456/);
  assert.doesNotMatch(serialized, /signature123456789/);
  assert.doesNotMatch(serialized, /opaque-session-token-48192|aws-secret-value-73918/);
  assert.doesNotMatch(serialized, /dHJhY2VwaWxvdDpzZWNyZXQ=|http-password-18492|redis-password-59173/);
  assert.doesNotMatch(serialized, /Users[\\/]Alice|Users[\\/]alice/);
  assert.match(serialized, /已脱敏/);
  assert.match(serialized, /%USERPROFILE%|~\//);
});

test("keeps same-named absolute-path sources distinct after path redaction", () => {
  const first = "User: 我们决定保留第一个会话来源。";
  const second = "User: 下一步仍需核验第二个会话来源。";
  const result = analyzeConversationSources([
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

  assert.deepEqual(result.sourceFiles, [
    "session.txt · 同名来源 1/2",
    "session.txt · 同名来源 2/2",
  ]);
  assert.equal(new Set(result.findings.map((finding) => finding.source)).size, 2);
  assert.ok(result.findings.some((finding) => finding.source === result.sourceFiles[0]));
  assert.ok(result.findings.some((finding) => finding.source === result.sourceFiles[1]));
  assert.doesNotMatch(JSON.stringify(result), /repo-a|repo-b|C:\/|D:\//u);
});

test("does not turn project source-code Error or TODO tokens into project findings", () => {
  const readme = "# Tracefold\n项目结构与运行方式。";
  const source = [
    "// TODO: keep this implementation note near the parser",
    "export function fail() {",
    "  throw new Error('failed to parse');",
    "}",
  ].join("\n");
  const result = analyzeConversationSources([
    { name: "README.md", text: readme, size: readme.length, analysisKind: "document" },
    { name: "src/parser.ts", text: source, size: source.length, analysisKind: "artifact" },
  ], { mode: "project", rootName: "Tracefold" });

  assert.equal(result.importMode, "project");
  assert.equal(result.counts.error, 0);
  assert.equal(result.counts.open_loop, 0);
  assert.equal(result.counts.abandoned, 0);
  assert.equal(result.counts.decision, 0);
  assert.equal(result.messageCount, 1, "artifact source code must not inflate text-message counts");
  assert.ok(result.modules.some((module) => module.title === "Tracefold"));
  assert.ok(result.modules.some((module) => module.title === "fail"));
  assert.ok(result.sourceFiles.includes("src/parser.ts"));
});

test("builds a structure-only project draft when the directory contains code but no documents", () => {
  const source = [
    "export interface ProjectState {}",
    "export function buildSnapshot() { return {}; }",
  ].join("\n");
  const result = analyzeConversationSources([
    { name: "src/project-state.ts", text: source, size: source.length, analysisKind: "artifact" },
  ], { mode: "project", rootName: "Code Only" });

  assert.equal(result.messageCount, 0);
  assert.equal(result.findings.length, 0);
  assert.ok(result.modules.some((module) => module.title === "ProjectState"));
  assert.ok(result.modules.some((module) => module.title === "buildSnapshot"));
  assert.match(result.warnings.join("\n"), /没有命中明确的决定/);
});
