import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyLocalPath,
  planLocalFiles,
  readConversationUploadSources,
  readDirectorySources,
  scanDirectoryFileList,
  scanDirectoryHandle,
} from "../lib/tracepilot/local-directory-import.ts";

function fileWithPath(relativePath, text, options = {}) {
  const name = relativePath.replace(/\\/g, "/").split("/").at(-1);
  const file = new File([text], name, {
    type: options.type ?? "text/plain",
    lastModified: options.lastModified ?? 1,
  });
  Object.defineProperty(file, "webkitRelativePath", {
    configurable: true,
    value: relativePath,
  });
  return file;
}

function trackedFile(name, text, options = {}) {
  const file = new File([text], name, {
    type: options.type ?? "application/jsonl",
    lastModified: options.lastModified ?? 1,
  });
  const originalSlice = file.slice.bind(file);
  let reads = 0;
  Object.defineProperty(file, "slice", {
    configurable: true,
    value(...args) {
      const blob = originalSlice(...args);
      return {
        async text() {
          reads += 1;
          return blob.text();
        },
      };
    },
  });
  return { file, reads: () => reads };
}

function fileHandle(name, file, onGetFile = () => {}) {
  return {
    kind: "file",
    name,
    async getFile() {
      onGetFile();
      return file;
    },
  };
}

function directoryHandle(name, entries) {
  return {
    kind: "directory",
    name,
    async *values() {
      yield* entries;
    },
  };
}

test("indexes directory handles before reading selected file contents", async () => {
  const claudeJsonl = [
    JSON.stringify({
      type: "user",
      sessionId: "claude-session",
      message: { role: "user", content: "我们决定保留人工审核。" },
    }),
    JSON.stringify({
      type: "assistant",
      sessionId: "claude-session",
      message: { role: "assistant", content: "下一步生成项目地图。" },
    }),
  ].join("\n");
  const tracked = trackedFile("session.jsonl", claudeJsonl);
  let metadataReads = 0;
  const root = directoryHandle("projects", [
    directoryHandle("D--tracepilot", [
      fileHandle("session.jsonl", tracked.file, () => {
        metadataReads += 1;
      }),
    ]),
    directoryHandle("cache", [
      fileHandle("noise.jsonl", new File(["ignored"], "noise.jsonl")),
    ]),
    fileHandle("notes.txt", new File(["unsupported"], "notes.txt")),
  ]);

  const scan = await scanDirectoryHandle(root, "conversation", () => true);

  assert.equal(metadataReads, 1);
  assert.equal(tracked.reads(), 0, "indexing must not read file bodies");
  assert.equal(scan.rootName, "projects");
  assert.deepEqual(scan.files.map((item) => item.relativePath), ["D--tracepilot/session.jsonl"]);
  assert.equal(scan.excludedDirectories, 1);
  assert.equal(scan.excludedFiles, 1);

  const { inputs, unreadableFiles } = await readDirectorySources(scan, () => true);

  assert.equal(tracked.reads(), 1);
  assert.equal(unreadableFiles, 0);
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].analysisKind, "conversation");
  assert.equal(inputs[0].name, "D--tracepilot/session.jsonl");
  assert.match(inputs[0].text, /保留人工审核/);
});

test("supports webkitdirectory fallback while excluding dependencies and sensitive files", async () => {
  const files = [
    fileWithPath("Tracefold/README.md", "# Tracefold\n项目说明"),
    fileWithPath("Tracefold/src/app.ts", "export const ready = true;"),
    fileWithPath("Tracefold/node_modules/pkg/index.js", "throw new Error('dependency');"),
    fileWithPath("Tracefold/.env", "API_KEY=secret-value"),
    fileWithPath("Tracefold/credentials.json", "{\"token\":\"secret\"}"),
  ];

  const scan = scanDirectoryFileList(files, "project");

  assert.equal(scan.rootName, "Tracefold");
  assert.equal(scan.visitedEntries, 5);
  assert.equal(scan.excludedFiles, 3);
  assert.deepEqual(scan.files.map((item) => item.relativePath), ["README.md", "src/app.ts"]);

  const { inputs } = await readDirectorySources(scan, () => true);
  assert.deepEqual(
    inputs.map((item) => [item.name, item.analysisKind]),
    [
      ["README.md", "document"],
      ["src/app.ts", "artifact"],
    ],
  );
});

test("rejects unsafe paths and credential-shaped files before directory reads", () => {
  assert.deepEqual(classifyLocalPath("src/index.ts", "project"), {
    include: true,
    reason: "supported",
  });
  assert.deepEqual(classifyLocalPath("Dockerfile", "project"), {
    include: true,
    reason: "supported",
  });
  assert.deepEqual(classifyLocalPath("schema/events.proto", "project"), {
    include: true,
    reason: "supported",
  });
  assert.deepEqual(classifyLocalPath("src/data/schema.ts", "project"), {
    include: true,
    reason: "supported",
  });
  assert.deepEqual(classifyLocalPath("app/models/user.ts", "project"), {
    include: true,
    reason: "supported",
  });
  assert.deepEqual(classifyLocalPath("data/raw.csv", "project"), {
    include: false,
    reason: "excluded_directory",
  });
  assert.deepEqual(classifyLocalPath("node_modules/pkg/index.js", "project"), {
    include: false,
    reason: "excluded_directory",
  });
  assert.deepEqual(classifyLocalPath(".env.production", "project"), {
    include: false,
    reason: "sensitive_file",
  });
  assert.deepEqual(classifyLocalPath("config/token.json", "project"), {
    include: false,
    reason: "sensitive_file",
  });
  assert.deepEqual(classifyLocalPath("../outside/session.jsonl", "conversation"), {
    include: false,
    reason: "invalid_path",
  });
});

test("samples large project documents from both ends and source files from the head", async () => {
  const document = fileWithPath(
    "Large/docs/PROJECT_STATUS.md",
    [
      "# HEAD_DECISION",
      `${"中间内容。".repeat(180_000)}\nMIDDLE_SENTINEL\n${"继续内容。".repeat(180_000)}`,
      "# TAIL_OPEN_LOOP",
    ].join("\n"),
  );
  const source = fileWithPath(
    "Large/src/core.ts",
    `export const HEAD_SYMBOL = true;\n${"const filler = 1;\n".repeat(12_000)}export const TAIL_SYMBOL = true;\n`,
  );

  const scan = scanDirectoryFileList([document, source], "project");
  const documentPlan = scan.files.find((item) => item.relativePath === "docs/PROJECT_STATUS.md");
  const sourcePlan = scan.files.find((item) => item.relativePath === "src/core.ts");

  assert.equal(documentPlan?.readStrategy, "head_tail");
  assert.equal(sourcePlan?.readStrategy, "head");
  assert.equal(documentPlan?.truncated, true);
  assert.equal(sourcePlan?.truncated, true);

  const { inputs } = await readDirectorySources(scan, () => true);
  const sampledDocument = inputs.find((item) => item.name === "docs/PROJECT_STATUS.md")?.text ?? "";
  const sampledSource = inputs.find((item) => item.name === "src/core.ts")?.text ?? "";

  assert.match(sampledDocument, /HEAD_DECISION/);
  assert.match(sampledDocument, /TAIL_OPEN_LOOP/);
  assert.match(sampledDocument, /中间内容已按大项目策略省略/);
  assert.doesNotMatch(sampledDocument, /MIDDLE_SENTINEL/);
  assert.doesNotMatch(sampledDocument, /�/u);
  assert.match(sampledSource, /HEAD_SYMBOL/);
  assert.doesNotMatch(sampledSource, /TAIL_SYMBOL/);
});

test("keeps sampled JSONL syntactically valid", async () => {
  const middleLines = Array.from(
    { length: 18_000 },
    (_, index) => JSON.stringify({ type: "assistant", message: { role: "assistant", content: `记录 ${index} ${"x".repeat(90)}` } }),
  );
  const jsonl = [
    JSON.stringify({ type: "user", message: { role: "user", content: "HEAD_RECORD" } }),
    ...middleLines,
    JSON.stringify({ type: "assistant", message: { role: "assistant", content: "TAIL_RECORD" } }),
  ].join("\n");
  const scan = scanDirectoryFileList([fileWithPath("Large/docs/decision-log.jsonl", jsonl)], "project");
  const { inputs } = await readDirectorySources(scan, () => true);
  const sampled = inputs[0]?.text ?? "";

  assert.match(sampled, /HEAD_RECORD/);
  assert.match(sampled, /TAIL_RECORD/);
  assert.match(sampled, /tracefold_sample_gap/);
  sampled.split(/\r?\n/u).filter(Boolean).forEach((line) => assert.doesNotThrow(() => JSON.parse(line)));
});

test("tail-samples oversized Codex JSONL selected through the cloud file picker", async () => {
  const jsonl = [
    JSON.stringify({ type: "session_meta", payload: { id: "codex-large", thread_name: "大型会话" } }),
    ...Array.from(
      { length: 20 },
      (_, index) => JSON.stringify({
        type: "event_msg",
        payload: { type: "agent_message", message: `中间记录 ${index} ${"x".repeat(30)}` },
      }),
    ),
    JSON.stringify({
      type: "event_msg",
      payload: { type: "user_message", message: "TAIL_USER：确认保留最近的项目决定。" },
    }),
    JSON.stringify({
      type: "event_msg",
      payload: { type: "agent_message", message: "TAIL_ASSISTANT：下一步仍需完成导出。" },
    }),
  ].join("\n");
  const file = new File([jsonl], "rollout-large.jsonl", {
    type: "application/x-ndjson",
    lastModified: 1,
  });

  const prepared = await readConversationUploadSources([file], () => true, {
    maxJsonlBytes: 360,
    maxStructuredFileBytes: 360,
    maxTotalBytes: 360,
  });

  assert.equal(prepared.truncatedFiles, 1);
  assert.equal(prepared.inputs.length, 1);
  assert.doesNotMatch(prepared.inputs[0].text, /session_meta/);
  assert.match(prepared.inputs[0].text, /TAIL_USER/);
  assert.match(prepared.inputs[0].text, /TAIL_ASSISTANT/);
  prepared.inputs[0].text.split(/\r?\n/u).filter(Boolean).forEach((line) => assert.doesNotThrow(() => JSON.parse(line)));
  assert.match(prepared.warnings[0], /最近/);
});

test("rejects oversized monolithic JSON with an actionable Codex JSONL hint", async () => {
  const file = new File([JSON.stringify({ messages: ["x".repeat(500)] })], "conversation.json", {
    type: "application/json",
  });

  await assert.rejects(
    () => readConversationUploadSources([file], () => true, {
      maxJsonlBytes: 128,
      maxStructuredFileBytes: 128,
      maxTotalBytes: 256,
    }),
    /Codex 会话请直接选择 \.jsonl 文件/u,
  );
});

test("rejects Codex index files that do not contain conversation bodies", async () => {
  const file = new File([
    JSON.stringify({ id: "thread-1", thread_name: "只有索引", updated_at: "2026-07-16T00:00:00Z" }),
  ], "session_index.jsonl", {
    type: "application/x-ndjson",
  });

  await assert.rejects(
    () => readConversationUploadSources([file]),
    /请选择 .*rollout-\*\.jsonl/u,
  );
});

test("reserves project capacity across documents, source, tests, and configuration", () => {
  const descriptors = [
    ...Array.from({ length: 40 }, (_, index) => ({
      relativePath: `docs/decision-${String(index).padStart(2, "0")}.md`,
      size: 2 * 1024 * 1024,
      lastModified: index,
    })),
    { relativePath: "src/core.ts", size: 128 * 1024, lastModified: 1 },
    { relativePath: "tests/core.test.ts", size: 128 * 1024, lastModified: 1 },
    { relativePath: "config/project.yaml", size: 64 * 1024, lastModified: 1 },
  ];

  const plan = planLocalFiles(descriptors, "project");
  const paths = new Set(plan.selected.map((item) => item.relativePath));

  assert.ok(paths.has("src/core.ts"));
  assert.ok(paths.has("tests/core.test.ts"));
  assert.ok(paths.has("config/project.yaml"));
  assert.ok(plan.totalBytes <= 64 * 1024 * 1024);
  assert.ok(plan.selected.length <= 600);
});

test("interleaves monorepo packages before applying the 600-file limit", () => {
  const descriptors = ["alpha", "omega"].flatMap((project) => (
    Array.from({ length: 400 }, (_, index) => ({
      relativePath: `packages/${project}/src/file-${String(index).padStart(3, "0")}.ts`,
      size: 256,
      lastModified: index,
    }))
  ));

  const plan = planLocalFiles(descriptors, "project");
  const alpha = plan.selected.filter((item) => item.relativePath.startsWith("packages/alpha/")).length;
  const omega = plan.selected.filter((item) => item.relativePath.startsWith("packages/omega/")).length;

  assert.equal(plan.selected.length, 600);
  assert.equal(alpha, 300);
  assert.equal(omega, 300);
});

test("prioritizes README and source before exhausting a bounded directory scan", async () => {
  const assetFiles = Array.from(
    { length: 10 },
    (_, index) => fileHandle(`image-${index}.png`, new File(["binary"], `image-${index}.png`)),
  );
  const root = directoryHandle("Large", [
    directoryHandle("assets", assetFiles),
    directoryHandle("src", [
      fileHandle("core.ts", new File(["export const ready = true;"], "core.ts")),
    ]),
    fileHandle("README.md", new File(["# Large"], "README.md")),
  ]);

  const scan = await scanDirectoryHandle(root, "project", () => true, undefined, { maxVisitedEntries: 6 });

  assert.equal(scan.visitedEntries, 6);
  assert.equal(scan.stoppedEarly, true);
  assert.deepEqual(scan.files.map((item) => item.relativePath), ["README.md", "src/core.ts"]);
});

test("marks deeply nested scans as incomplete instead of silently dropping content", async () => {
  let nested = directoryHandle("level-4", [
    fileHandle("README.md", new File(["# Too deep"], "README.md")),
  ]);
  for (let depth = 3; depth >= 0; depth -= 1) {
    nested = directoryHandle(`level-${depth}`, [nested]);
  }
  const root = directoryHandle("Deep", [nested]);

  const scan = await scanDirectoryHandle(root, "project", () => true, undefined, { maxDepth: 2 });

  assert.equal(scan.stoppedEarly, true);
  assert.equal(scan.files.length, 0);
});

test("round-robins monorepo directories before the handle scan budget is exhausted", async () => {
  const alphaFiles = Array.from(
    { length: 400 },
    (_, index) => fileHandle(`alpha-${index}.ts`, new File(["export const alpha = true;"], `alpha-${index}.ts`)),
  );
  const root = directoryHandle("Monorepo", [
    directoryHandle("packages", [
      directoryHandle("alpha", alphaFiles),
      directoryHandle("omega", [
        fileHandle("omega.ts", new File(["export const omega = true;"], "omega.ts")),
      ]),
    ]),
  ]);

  const scan = await scanDirectoryHandle(root, "project", () => true, undefined, { maxVisitedEntries: 260 });

  assert.equal(scan.stoppedEarly, true);
  assert.ok(scan.files.some((item) => item.relativePath === "packages/omega/omega.ts"));
});

test("interleaves compatibility-mode packages before applying the scan limit", () => {
  const files = [
    ...Array.from(
      { length: 400 },
      (_, index) => fileWithPath(`Monorepo/packages/alpha/src/file-${index}.ts`, "export const alpha = true;"),
    ),
    fileWithPath("Monorepo/packages/omega/src/omega.ts", "export const omega = true;"),
  ];

  const scan = scanDirectoryFileList(files, "project", { maxVisitedEntries: 260 });

  assert.equal(scan.stoppedEarly, true);
  assert.equal(scan.excludedByScanLimit, 141);
  assert.equal(scan.excludedFiles, 0);
  assert.ok(scan.files.some((item) => item.relativePath === "packages/omega/src/omega.ts"));
});
