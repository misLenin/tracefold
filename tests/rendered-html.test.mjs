import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${pathname}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
      redirect: "manual",
    }),
    {
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("root opens the Tracefold import flow", async () => {
  const response = await render("/");
  assert.equal(response.status, 307);
  const location = new URL(response.headers.get("location"), "http://localhost");
  assert.equal(`${location.pathname}${location.search}`, "/projects/new?step=import");
});

test("renders only the real import entry and fails closed for legacy sample routes", async () => {
  for (const pathname of ["/projects/new?step=import", "/projects/new?step=scope"]) {
    const response = await render(pathname);
    assert.equal(response.status, 200, pathname);
    assert.match(await response.text(), /选择项目来源/, pathname);
  }

  for (const pathname of [
    "/projects/factor-factory",
    "/projects/anything",
    "/projects/factor-factory/export?format=agent",
    "/projects/anything/export?format=obsidian",
    "/projects/factor-factory/review",
  ]) {
    const response = await render(pathname);
    assert.equal(response.status, 307, pathname);
    const location = new URL(response.headers.get("location"), "http://localhost");
    assert.equal(`${location.pathname}${location.search}`, "/projects/new?step=import", pathname);
  }

  const importedReview = await render("/projects/import-stale/review");
  assert.equal(importedReview.status, 307);
  const importedReviewLocation = new URL(importedReview.headers.get("location"), "http://localhost");
  assert.equal(
    `${importedReviewLocation.pathname}${importedReviewLocation.search}`,
    "/projects/import-stale?view=overview&node=import-source",
  );
});

test("keeps the frozen facts and evidence boundaries explicit", async () => {
  const fixture = await readFile(new URL("../lib/tracepilot/fixture.ts", import.meta.url), "utf8");
  const exportPage = await readFile(new URL("../features/tracepilot/export/ExportPage.tsx", import.meta.url), "utf8");
  const exportPackage = await readFile(new URL("../lib/tracepilot/export-package.ts", import.meta.url), "utf8");

  assert.match(fixture, /verifiedTests:\s*209/);
  assert.match(fixture, /uncoveredTests:\s*43/);
  assert.match(fixture, /memoryCandidates:\s*2/);
  assert.match(fixture, /activeMemory:\s*0/);
  assert.match(fixture, /submitCandidates:\s*0/);
  assert.match(fixture, /source_statement/);
  assert.match(fixture, /self-correlation.*仍待审/s);
  assert.match(exportPackage, /自动 simulation 不等于自动 final submission/);
  assert.match(exportPackage, /任何 Agent 都无权跳过人工最终提交门/);
  assert.match(exportPackage, /Obsidian-Vault\/\.tracepilot\/manifest\.json/);
  assert.match(exportPackage, /Obsidian-Vault\/README-先打开这里\.md/);
  assert.match(exportPackage, /Obsidian-Vault\/\.obsidian\/graph\.json/);
  assert.match(exportPage, /summarizeExportPackagePlan\(buildExportPackagePlan\("agent"/);
  assert.match(exportPage, /summarizeExportPackagePlan\(buildExportPackagePlan\("obsidian"/);
  assert.match(exportPage, /packageSummaries\[item\.id\]\.files/);
  assert.match(exportPage, /生成并下载.*文件 ZIP/);
  assert.doesNotMatch(`${fixture}\n${exportPage}\n${exportPackage}`, /209\s*\/\s*252\s*(passed|通过)/i);
  assert.doesNotMatch(`${fixture}\n${exportPage}\n${exportPackage}`, /2 个 Alpha 候选/);
});

test("removes the disposable starter preview", async () => {
  const packageJson = await readFile(new URL("../package.json", import.meta.url), "utf8");
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  assert.doesNotMatch(page, /codex-preview|SkeletonPreview/);
  assert.match(layout, /Tracefold/);
  await assert.rejects(access(new URL("../app/_sites-preview/SkeletonPreview.tsx", import.meta.url)));
});

test("keeps the import flow safe for Cloudflare Worker module initialization", async () => {
  const packageJson = await readFile(new URL("../package.json", import.meta.url), "utf8");
  const importFlow = await readFile(new URL("../features/tracepilot/import/ImportFlow.tsx", import.meta.url), "utf8");
  const directoryImport = await readFile(new URL("../lib/tracepilot/local-directory-import.ts", import.meta.url), "utf8");
  const starfield = await readFile(new URL("../features/tracepilot/import/ProjectStarfield.tsx", import.meta.url), "utf8");
  const appChrome = await readFile(new URL("../features/tracepilot/AppChrome.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(packageJson, /"(?:@gsap\/react|gsap)"\s*:/);
  assert.doesNotMatch(`${importFlow}\n${starfield}`, /from\s+["'](?:@gsap\/react|gsap)["']/);
  assert.doesNotMatch(`${importFlow}\n${starfield}`, /registerPlugin\s*\(/);
  assert.doesNotMatch(`${importFlow}\n${starfield}`, /Math\.random\s*\(/);
  assert.match(importFlow, /<ProjectStarfield engaged=/);
  assert.match(importFlow, /readConversationUploadSources/);
  assert.match(directoryImport, /file\.slice\([\s\S]*?\.text\(\)/);
  assert.match(importFlow, /analyzeConversationSources/);
  assert.match(importFlow, /本机记录整理/);
  assert.match(importFlow, /本地完成/);
  assert.match(importFlow, /AI 深度整理/);
  assert.match(importFlow, /buildLlmEnrichmentPayload/);
  assert.match(importFlow, /\/api\/tracefold\/enrich/);
  assert.doesNotMatch(importFlow, /载入示例|Factor Factory 示例|loadDemo|setImportPhase\("demo"\)/);
  assert.match(importFlow, /const COMPANION_ORIGIN = "http:\/\/127\.0\.0\.1:8765"/);
  assert.doesNotMatch(importFlow, /https?:\/\/(?!127\.0\.0\.1:8765)[^"'`]*8765/);
  assert.match(starfield, /const STAR_COUNT = 320/);
  assert.doesNotMatch(starfield, /CATALOG_LINKS|catalog-source|catalog-decision|drawLabel|drawConnection/);
  assert.doesNotMatch(starfield, /\"(?:blue|ice)\"/);
  assert.match(starfield, /function halton\(/);
  assert.match(starfield, /prefers-reduced-motion/);
  assert.match(appChrome, /app-shell--deep-space/);
});

test("renders explicit local conversation and project directory entry points", async () => {
  const response = await render("/projects/new?step=import");
  assert.equal(response.status, 200);
  const html = await response.text();
  const importFlow = await readFile(new URL("../features/tracepilot/import/ImportFlow.tsx", import.meta.url), "utf8");
  const directoryImport = await readFile(new URL("../lib/tracepilot/local-directory-import.ts", import.meta.url), "utf8");

  assert.match(html, /本机对话/);
  assert.match(html, /Claude Code \/ Codex/);
  assert.match(html, /个人项目/);
  assert.match(html, /选择项目根目录，无需压缩/);
  assert.match(importFlow, /showDirectoryPicker/);
  assert.match(importFlow, /webkitdirectory\s*=\s*true/);
  assert.match(importFlow, /兼容模式/);
  assert.match(importFlow, /选择个人项目/);
  assert.match(importFlow, /setAttribute\("directory",\s*""\)/);
  assert.match(importFlow, /scanDirectoryHandle/);
  assert.match(importFlow, /setPendingDirectoryScan\(scan\)[\s\S]*setImportPhase\("indexed"\)/);
  assert.match(importFlow, /async function readPendingDirectory\(\)/);
  assert.match(importFlow, /目录索引完成/);
  assert.match(importFlow, /读取并解析/);
  assert.match(importFlow, /最多纳入 \{LOCAL_IMPORT_LIMITS\.projectFiles\} 个文件/);
  assert.match(directoryImport, /const MAX_VISITED_ENTRIES = 25_000/);
  assert.match(directoryImport, /const PROJECT_FILE_LIMIT = 600/);
  assert.match(directoryImport, /const PROJECT_TOTAL_BYTES = 64 \* 1024 \* 1024/);
  assert.match(directoryImport, /"head_tail"/);
  assert.match(directoryImport, /PROJECT_CATEGORY_FILE_LIMITS/);
});

test("requires one visible confirmation before automatic local discovery and keeps manual fallback", async () => {
  const response = await render("/projects/new?step=import");
  assert.equal(response.status, 200);
  const html = await response.text();
  const importFlow = await readFile(new URL("../features/tracepilot/import/ImportFlow.tsx", import.meta.url), "utf8");

  assert.match(html, /本机对话/);
  assert.match(importFlow, /允许发现本机对话项目？/);
  assert.match(importFlow, /一次授权/);
  assert.match(importFlow, /确认并扫描/);
  assert.match(importFlow, /仅检查 Claude Code 与 Codex 默认会话目录/);
  assert.match(importFlow, /fetch\(`\$\{COMPANION_ORIGIN\}\/v1\/discover`/);
  assert.match(importFlow, /fetch\(`\$\{COMPANION_ORIGIN\}\/v1\/analyze`/);
  assert.match(importFlow, /"X-TracePilot-Consent":\s*"1"/);
  assert.match(importFlow, /body:\s*JSON\.stringify\(\{\s*confirmed:\s*true\s*\}\)/s);
  assert.match(importFlow, /scanId:\s*localDiscovery\.scanId[\s\S]*projectId:\s*project\.projectId[\s\S]*confirmed:\s*true/s);
  assert.match(importFlow, /isLoopbackHostname\(window\.location\.hostname\)/);
  assert.match(importFlow, /云端版需要手动选择文件/);
  assert.match(importFlow, /rollout-\*\.jsonl/);
  assert.match(importFlow, /<summary>手动选择<\/summary>/);
  assert.match(importFlow, /选择目录/);
  assert.match(importFlow, /兼容模式/);
});

test("projects imported conversations into a dynamic relation graph", async () => {
  const domain = await readFile(new URL("../lib/tracepilot/domain.ts", import.meta.url), "utf8");
  const parser = await readFile(new URL("../lib/tracepilot/conversation-parser.ts", import.meta.url), "utf8");
  const workspace = await readFile(new URL("../features/tracepilot/workspace/Workspace.tsx", import.meta.url), "utf8");
  const importedGraph = await readFile(new URL("../features/tracepilot/workspace/imported-graph.ts", import.meta.url), "utf8");

  assert.match(domain, /interface ImportedProjectAnalysis/);
  assert.match(parser, /local-rules-v1/);
  assert.match(parser, /decision[\s\S]*open_loop[\s\S]*abandoned[\s\S]*error/);
  assert.match(workspace, /from "\.\/imported-graph"/);
  assert.match(workspace, /nodes=\{importedGraph\?\.nodes\}/);
  assert.match(workspace, /edges=\{importedGraph\?\.edges\}/);
  assert.match(workspace, /stages=\{importedGraph\?\.stages\}/);
  assert.match(importedGraph, /证据来源[\s\S]*项目模块[\s\S]*当前方向[\s\S]*后续状态/);
  assert.match(importedGraph, /analysis\.sourceFiles/);
  assert.match(importedGraph, /analysis\.modules/);
  assert.match(importedGraph, /activeFindings/);
  assert.match(workspace, /id:\s*"overview",\s*label:\s*"概览"[\s\S]*id:\s*"next",\s*label:\s*"下一步"[\s\S]*id:\s*"history",\s*label:\s*"历史脉络"[\s\S]*id:\s*"sources",\s*label:\s*"来源"/);
  assert.match(workspace, /decision:\s*"当前方向"[\s\S]*open_loop:\s*"下一步"[\s\S]*abandoned:\s*"已停止方向"[\s\S]*error:\s*"已知问题"/);
  assert.match(importedGraph, /sourceFor\(finding\.source/);
  assert.match(importedGraph, /label:\s*sourceId \? meta\.edgeLabel : "未归属来源"/);
  assert.doesNotMatch(importedGraph, /import-(?:decisions|open-loops|review|errors|abandoned|export)/);
  assert.match(workspace, /自动识别 · 待你确认/);
  assert.match(workspace, /ProjectInsightCard/);
  assert.match(workspace, /setFindingDisposition/);
  assert.match(workspace, /未处理项默认随导出保留/);
  assert.match(workspace, /全部纳入导出/);
  assert.match(workspace, /全部排除/);
  assert.match(workspace, /这里是交接清单，不是审批队列/);
  assert.match(workspace, /requestedView === "replay" \? "history"[\s\S]*requestedView === "open-loops" \? "next"/);
  assert.match(workspace, /本次导入已失效/);
});

test("explains the imported graph stages and selected node flow", async () => {
  const relationGraph = await readFile(new URL("../features/tracepilot/workspace/RelationGraph.tsx", import.meta.url), "utf8");

  assert.match(relationGraph, /项目流程图/);
  assert.match(relationGraph, /stages\.length > 0 \? "path" : "all"/);
  assert.match(relationGraph, /label: "当前"[\s\S]*label: "结构"[\s\S]*label: "展开全部"/);
  assert.doesNotMatch(relationGraph, /fillText\(edge\.label/);
  assert.match(relationGraph, /if \(stages\.length === 0\)/);
  assert.match(relationGraph, /className="tp-space-stage-guides"/);
  assert.match(relationGraph, /activeStage\.index[\s\S]*activeStage\.label/);
  assert.match(relationGraph, /图中位置/);
  assert.match(relationGraph, /依据来自/);
  assert.match(relationGraph, /明确关联/);
  assert.match(relationGraph, /左至右阅读/);
  assert.match(relationGraph, /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(relationGraph, /\.tp-space-stage-guides\s*\{[^}]*height:\s*48px/s);
  assert.match(relationGraph, /background:\s*linear-gradient\(180deg,[^;]+transparent\)/s);
});

test("recovers visibly from stale dynamic modules instead of leaving a black screen", async () => {
  const rootLayout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const routeError = await readFile(new URL("../app/error.tsx", import.meta.url), "utf8");
  const globalError = await readFile(new URL("../app/global-error.tsx", import.meta.url), "utf8");
  const viteConfig = await readFile(new URL("../vite.config.ts", import.meta.url), "utf8");

  assert.match(rootLayout, /vite:preloadError/);
  assert.match(rootLayout, /tracepilot:module-recovery/);
  assert.match(rootLayout, /window\.location\.reload\(\)/);
  assert.match(rootLayout, /showStaticRecovery/);
  assert.match(rootLayout, /tracepilot-module-recovery/);
  assert.match(rootLayout, /document\.createElement\("section"\)/);
  assert.ok(
    rootLayout.indexOf("event.preventDefault()") < rootLayout.indexOf("window.sessionStorage.getItem"),
    "preload failures must be suppressed before recovery storage is accessed",
  );
  assert.match(routeError, /Failed to fetch dynamically imported module/);
  assert.match(routeError, /重新加载页面/);
  assert.match(globalError, /界面加载中断/);
  assert.match(viteConfig, /"\*\*\/dist\/\*\*"/);
  assert.match(viteConfig, /"\*\*\/\.vinext\/\*\*"/);
  assert.match(viteConfig, /"\*\*\/\.wrangler\/\*\*"/);
});

test("preserves the full desktop panorama without artificial workspace height", async () => {
  const workspace = await readFile(new URL("../features/tracepilot/workspace/Workspace.tsx", import.meta.url), "utf8");
  const relationGraph = await readFile(new URL("../features/tracepilot/workspace/RelationGraph.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(workspace, /workspace-page--\$\{view\}/);
  assert.match(relationGraph, /<footer className="tp-space-footer">/);
  assert.match(relationGraph, /\.tp-space-inspector\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(relationGraph, /\.tp-spatial-graph\s*\{[^}]*min-height:\s*598px[^}]*grid-template-rows:\s*70px minmax\(488px, 1fr\) 38px/s);
  assert.match(relationGraph, /\.tp-space-viewport\s*\{[^}]*min-height:\s*488px/s);
  assert.match(styles, /\.workspace-page--overview \.workspace-header\s*\{[^}]*min-height:\s*88px/s);
  assert.match(styles, /\.workspace-page--overview \.workspace-stage\s*\{[^}]*padding-bottom:\s*16px[^}]*minmax\(598px, 1fr\)/s);
  assert.doesNotMatch(styles.slice(styles.indexOf("/* v7 panorama workspace")), /min-height:\s*(?:720|820)px/);
});
