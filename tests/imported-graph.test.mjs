import assert from "node:assert/strict";
import test from "node:test";
import {
  buildImportedGraph,
  IMPORTED_GRAPH_LIMITS,
} from "../features/tracepilot/workspace/imported-graph.ts";

function createAnalysis(overrides = {}) {
  const findings = overrides.findings ?? [];
  const counts = {
    decision: findings.filter((finding) => finding.kind === "decision").length,
    open_loop: findings.filter((finding) => finding.kind === "open_loop").length,
    abandoned: findings.filter((finding) => finding.kind === "abandoned").length,
    error: findings.filter((finding) => finding.kind === "error").length,
  };
  return {
    id: overrides.id ?? "import-graph-test",
    schemaVersion: 2,
    parserVersion: "local-rules-v1",
    importMode: overrides.importMode ?? "project",
    generatedAt: "2026-07-16T00:00:00.000Z",
    projectTitle: overrides.projectTitle ?? "示例项目",
    sourceLabel: overrides.sourceLabel ?? "项目文件",
    sourceFiles: overrides.sourceFiles ?? [],
    fileCount: (overrides.sourceFiles ?? []).length,
    totalBytes: 2048,
    formatLabel: overrides.formatLabel ?? "项目目录",
    conversationCount: 0,
    messageCount: 0,
    humanMessageCount: 0,
    assistantMessageCount: 0,
    counts,
    findings,
    modules: overrides.modules ?? [],
    warnings: [],
  };
}

function finding(id, kind, title, source, confidence = "explicit") {
  return {
    id,
    kind,
    title,
    excerpt: `${title}的原文证据。`,
    source,
    role: "human",
    confidence,
  };
}

function graphSignature(graph) {
  return {
    nodes: graph.nodes.map((node) => `${node.id}:${node.label}:${node.stageId}`).sort(),
    edges: graph.edges.map((edge) => `${edge.from}>${edge.to}:${edge.label}`).sort(),
  };
}

function assertGraphIntegrity(graph) {
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  assert.equal(nodeIds.size, graph.nodes.length, "node ids must be unique");
  assert.equal(new Set(graph.edges.map((edge) => edge.id)).size, graph.edges.length, "edge ids must be unique");
  graph.edges.forEach((edge) => {
    assert.ok(nodeIds.has(edge.from), `missing edge source ${edge.from}`);
    assert.ok(nodeIds.has(edge.to), `missing edge target ${edge.to}`);
    assert.notEqual(edge.from, edge.to, "self loops are not allowed");
  });
}

test("builds different project flow maps from different imported structures", () => {
  const projectA = createAnalysis({
    id: "project-a",
    projectTitle: "导入工作台",
    sourceFiles: ["docs/IMPORT.md", "src/importer.ts"],
    modules: [{ id: "module-import", title: "导入模块", source: "src/importer.ts" }],
    findings: [
      finding("direction-a", "decision", "采用分段读取", "docs/IMPORT.md"),
      finding("next-a", "open_loop", "补充大型文件测试", "src/importer.ts"),
    ],
  });
  const projectB = createAnalysis({
    id: "project-b",
    projectTitle: "运行监控",
    sourceFiles: ["ops/INCIDENT.md", "src/monitor.ts", "src/alerts.ts"],
    modules: [
      { id: "module-monitor", title: "监控模块", source: "src/monitor.ts" },
      { id: "module-alert", title: "告警模块", source: "src/alerts.ts" },
    ],
    findings: [
      finding("error-b", "error", "告警出现延迟", "ops/INCIDENT.md"),
      finding("abandoned-b", "abandoned", "停止轮询方案", "src/monitor.ts"),
    ],
  });

  const graphA = buildImportedGraph(projectA);
  const graphB = buildImportedGraph(projectB);

  assert.notDeepEqual(graphSignature(graphA), graphSignature(graphB));
  assert.ok(graphA.nodes.some((node) => node.label === "导入模块"));
  assert.ok(graphA.nodes.some((node) => node.label === "采用分段读取"));
  assert.ok(graphA.nodes.some((node) => node.label === "补充大型文件测试"));
  assert.ok(graphB.nodes.some((node) => node.label === "监控模块"));
  assert.ok(graphB.nodes.some((node) => node.label === "告警模块"));
  assert.ok(graphB.nodes.some((node) => node.label === "告警出现延迟"));
  assert.ok(graphB.nodes.some((node) => node.label === "停止轮询方案"));
  assertGraphIntegrity(graphA);
  assertGraphIntegrity(graphB);
});

test("creates only evidence-backed source relations and no invented causal edges", () => {
  const analysis = createAnalysis({
    sourceFiles: ["docs/PLAN.md", "src/engine.ts"],
    modules: [{ id: "engine", title: "执行引擎", source: "src/engine.ts" }],
    findings: [finding("direction", "decision", "保留人工门", "docs/PLAN.md")],
  });
  const graph = buildImportedGraph(analysis);
  const source = graph.nodes.find((node) => node.label === "docs/PLAN.md");
  const moduleNode = graph.nodes.find((node) => node.label === "执行引擎");
  const direction = graph.nodes.find((node) => node.label === "保留人工门");

  assert.ok(source && moduleNode && direction);
  assert.ok(graph.edges.some((edge) => edge.from === source.id && edge.to === direction.id && edge.label === "方向原文"));
  assert.ok(graph.edges.some((edge) => edge.to === moduleNode.id && edge.label === "识别模块"));
  assert.ok(!graph.edges.some((edge) => edge.from === moduleNode.id && edge.to === direction.id));
  assert.ok(!graph.edges.some((edge) => {
    const from = graph.nodes.find((node) => node.id === edge.from);
    const to = graph.nodes.find((node) => node.id === edge.to);
    return from?.type === "decision" && to?.type === "open_loop";
  }));
});

test("uses only real source files and keeps flow-node ids stable across review changes", () => {
  const analysis = createAnalysis({
    sourceLabel: "docs/PLAN.md 等 2 个文件",
    sourceFiles: ["docs/PLAN.md", "src/engine.ts"],
    findings: [
      finding("direction-first", "decision", "先完成本地解析", "docs/PLAN.md", "possible"),
      finding("direction-second", "decision", "再接入可选 AI", "src/engine.ts", "explicit"),
    ],
  });
  const beforeReview = buildImportedGraph(analysis);
  const afterReview = buildImportedGraph(analysis, { "direction-first": "kept" });

  assert.ok(!beforeReview.nodes.some((node) => node.label.includes("等 2 个文件")));
  ["先完成本地解析", "再接入可选 AI"].forEach((label) => {
    assert.equal(
      beforeReview.nodes.find((node) => node.label === label)?.id,
      afterReview.nodes.find((node) => node.label === label)?.id,
    );
  });
});

test("keeps same-source order in node evidence without adding visual sequence edges", () => {
  const analysis = createAnalysis({
    sourceFiles: ["notes/a.md", "notes/b.md"],
    findings: [
      finding("direction", "decision", "确定导入边界", "notes/a.md"),
      finding("next", "open_loop", "补充回归测试", "notes/a.md"),
      finding("error", "error", "导出曾经失败", "notes/b.md"),
    ],
  });
  const graph = buildImportedGraph(analysis);
  const directionNode = graph.nodes.find((node) => node.label === "确定导入边界");
  const nextNode = graph.nodes.find((node) => node.label === "补充回归测试");

  assert.ok(!graph.edges.some((edge) => edge.label === "同源记录顺序"));
  assert.ok(directionNode?.evidence?.includes("同源记录 1/2"));
  assert.ok(nextNode?.evidence?.includes("同源记录 2/2"));
  graph.nodes
    .filter((node) => node.stageId === "direction" || node.stageId === "outcome")
    .forEach((node) => assert.ok(node.labelPosition === "above" || node.labelPosition === "below"));
});

test("removes ignored findings without manufacturing empty category nodes", () => {
  const analysis = createAnalysis({
    sourceFiles: ["notes.md"],
    findings: [
      finding("next-visible", "open_loop", "补充验收条件", "notes.md"),
      finding("next-ignored", "open_loop", "已经失效的待办", "notes.md"),
    ],
  });
  const graph = buildImportedGraph(analysis, { "next-ignored": "ignored" });

  assert.ok(graph.nodes.some((node) => node.label === "补充验收条件"));
  assert.ok(!graph.nodes.some((node) => node.label === "已经失效的待办"));
  assert.ok(!graph.nodes.some((node) => node.typeLabel === "方向候选"));
  assertGraphIntegrity(graph);
});

test("keeps layout deterministic and folds oversized projects", () => {
  const sourceFiles = Array.from({ length: IMPORTED_GRAPH_LIMITS.sourceNodes + 4 }, (_, index) => `src/source-${index}.ts`);
  const modules = Array.from({ length: IMPORTED_GRAPH_LIMITS.moduleNodes + 3 }, (_, index) => ({
    id: `module-${index}`,
    title: `模块 ${index}`,
    source: sourceFiles[index % sourceFiles.length],
  }));
  const findings = Array.from({ length: IMPORTED_GRAPH_LIMITS.openLoopNodes + 5 }, (_, index) => (
    finding(`next-${index}`, "open_loop", `待办 ${index}`, sourceFiles[index % sourceFiles.length])
  ));
  const analysis = createAnalysis({ sourceFiles, modules, findings });
  const first = buildImportedGraph(analysis);
  const second = buildImportedGraph(analysis);

  assert.deepEqual(first, second);
  assert.ok(first.nodes.some((node) => /^其他 \d+ 个来源$/u.test(node.label)));
  assert.ok(first.nodes.some((node) => /^其他 \d+ 个模块$/u.test(node.label)));
  assert.ok(first.nodes.some((node) => /^另有 \d+ 条下一步$/u.test(node.label)));
  assert.ok(first.nodes.length <= 1
    + IMPORTED_GRAPH_LIMITS.sourceNodes
    + IMPORTED_GRAPH_LIMITS.moduleNodes
    + IMPORTED_GRAPH_LIMITS.openLoopNodes);
  assertGraphIntegrity(first);
});

test("keeps the full graph within the compact readability budget", () => {
  assert.deepEqual(IMPORTED_GRAPH_LIMITS, {
    sourceNodes: 3,
    moduleNodes: 4,
    decisionNodes: 2,
    openLoopNodes: 3,
    errorNodes: 2,
    abandonedNodes: 2,
  });
});
