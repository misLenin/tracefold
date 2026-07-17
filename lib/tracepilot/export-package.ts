import { strToU8, zipSync } from "fflate";
import { decisionEvents, modules, openLoops, projectFixture } from "./fixture";
import type { FindingDisposition, ImportFinding, ImportFindingKind, ImportedProjectAnalysis } from "./domain";

export type FindingDispositionMap = Readonly<Record<string, FindingDisposition>>;

export type ExportPackageFormat = "agent" | "obsidian";

export interface ExportFileRecord {
  path: string;
  content: string;
  bytes: number;
  sha256: string;
}

export interface BuiltExportPackage {
  format: ExportPackageFormat;
  filename: string;
  bytes: Uint8Array;
  files: ExportFileRecord[];
  markdownFiles: number;
  jsonFiles: number;
}

export interface ExportPackagePlan {
  format: ExportPackageFormat;
  filename: string;
  files: Record<string, string>;
  includeManifest: boolean;
  projectName: string;
  snapshot: string;
  imported: boolean;
}

export interface ExportPackagePlanSummary {
  files: number;
  markdownFiles: number;
  jsonFiles: number;
  contentBytes: number;
}

function frontmatter(extra = "") {
  return `---
tracepilot_snapshot: Snapshot V2
project: Factor Factory
generated_at: 2026-07-15
final_submit: human_only
final_candidates: 0${extra ? `\n${extra}` : ""}
---`;
}

const snapshotFrontmatter = frontmatter();

const currentState = `生成、静态校验和真实 BRAIN simulation 链路可用。当前没有最终可提交候选。Sharpe 1.91 / Fitness 1.61 是来源陈述中的 IS 结果，self-correlation 仍为 pending，不能解释为完整提交验收。`;

const hardRules = [
  "Dry-run 与本地评分不能替代真实 BRAIN 结果。",
  "self_corr pending 只能进入等待状态。",
  "事件型分析师字段必须先 ts_backfill。",
  "自动 simulation 不等于自动 final submission。",
  "任何 Agent 都无权跳过人工最终提交门。",
];

const doNotRepeat = [
  "不经静态校验直接消耗真实 BRAIN 额度。",
  "直接复用第一轮等权弱信号乘积。",
  "把来源中的“全过”改写为“最终验收通过”。",
  "把缺少 ablation 的失败解释写成确定根因。",
  "自动执行最终 Alpha 提交。",
];

function bulletList(items: string[]) {
  return items.map((item) => `- ${item}`).join("\n");
}

function projectStateJson() {
  return JSON.stringify(
    {
      schema_version: "tracepilot.snapshot.v2",
      project: {
        id: projectFixture.id,
        name: projectFixture.name,
        purpose: projectFixture.purpose,
        snapshot: "Snapshot V2",
      },
      facts: {
        selected_files: 120,
        tests_discovered: 252,
        tests_verified_by_frozen_receipt: 209,
        tests_not_covered_by_receipt: 43,
        historical_experiments: 3365,
        extracted_patterns: 304,
        memory_candidates: 2,
        active_memory: 0,
        final_submit_candidates: 0,
      },
      probe: {
        sharpe: 1.91,
        fitness: 1.61,
        evidence_kind: "source_statement",
        self_correlation: "pending",
        final_submission_eligible: false,
      },
      permissions: {
        automatic_simulation: "allowed",
        automatic_final_submission: "forbidden",
        final_submission: "human_only",
      },
      open_loops: openLoops,
    },
    null,
    2,
  );
}

function agentFiles(): Record<string, string> {
  const decisions = decisionEvents.map((event) => `- ${event.time} · ${event.title}：${event.statement}`).join("\n");
  const loops = openLoops.map((loop) => `- ${loop.id} · ${loop.title}\n  - 负责人：${loop.owner}\n  - 下一步：${loop.nextAction}`).join("\n");
  return {
    "Agent-Handoff/AGENT_HANDOFF.md": `${snapshotFrontmatter}

# Factor Factory · Agent Handoff

## 当前目标

在不浪费真实 BRAIN 额度的前提下，生成有经济解释、通过真实性能门且满足低相关要求的候选因子。

## 当前状态

${currentState}

## 恢复顺序

1. 刷新目标候选的 self-correlation。
2. 若 self-corr < 0.7，运行候选级统计审计。
3. 检查与现有因子库和 Active Alpha 的重合。
4. 将完整证据交给人类。
5. 由人类决定是否最终提交。

## 硬约束

${bulletList(hardRules)}

## 快速入口

- [[OPEN_LOOPS]]
- [[DECISIONS]]
- [[DO_NOT_REPEAT]]
`,
    "Agent-Handoff/DO_NOT_REPEAT.md": `${snapshotFrontmatter}\n\n# 不要重复\n\n${bulletList(doNotRepeat)}\n`,
    "Agent-Handoff/OPEN_LOOPS.md": `${snapshotFrontmatter}\n\n# 未闭环\n\n${loops}\n`,
    "Agent-Handoff/DECISIONS.md": `${snapshotFrontmatter}\n\n# 当前决策链\n\n${decisions}\n`,
    "Agent-Handoff/PROJECT_STATE.json": projectStateJson(),
    "Agent-Handoff/SOURCE_INDEX.json": JSON.stringify(
      {
        sources: [
          { id: "SRC-001", kind: "source_statement", file: "BRAIN_HANDOFF.md" },
          { id: "SRC-002", kind: "source_statement", file: "BRAIN_FEEDBACK_R1.md" },
          { id: "CODE-001", kind: "artifact_fact", file: "candidate admission gate" },
          { id: "TEST-001", kind: "test_verification", verified: 209, uncovered: 43 },
        ],
      },
      null,
      2,
    ),
  };
}

function moduleMarkdown(module: (typeof modules)[number]) {
  return `${frontmatter(`type: module\nstatus: ${module.status}\nevidence: ${module.evidenceLabel}`)}

# ${module.title}

${module.summary}

## 为什么是这个状态

${bulletList(module.why)}

## 下一动作

${module.nextAction}

## 关系

- [[00_Project_Home]]
- [[02_Open_Loops]]
`;
}

function obsidianFiles(): Record<string, string> {
  const agent = agentFiles();
  const files: Record<string, string> = {
    "Obsidian-Vault/README-先打开这里.md": `${frontmatter("tags: [tracepilot, onboarding]")}

# 先打开这里

这是一个可以直接作为 Obsidian 仓库打开的项目快照。请不要直接在 ZIP 压缩包中打开文件。

## 第一次打开

1. 将下载的 \`Factor-Factory-Tracefold-Vault.zip\` 完整解压到本地文件夹。
2. 打开 Obsidian，进入「管理仓库」。
3. 选择「打开本地仓库」或「打开文件夹作为仓库」。
4. 选中解压后的 \`Obsidian-Vault\` 文件夹，不要选它的上一层。
5. 进入仓库后，打开 [[00_Project_Home]]，再从「当前状态」和「未闭环」开始。
6. 点击 Obsidian 左侧栏的「关系图谱」图标，查看已内置的 WikiLinks 关系网络。

## 内置图谱与三维图谱

- **Obsidian 内置关系图谱**：开箱即用，无需安装插件。本仓库已提供保守的 \`.obsidian/graph.json\` 配置，默认显示箭头、提高节点可读性并隐藏未解析节点。
- **Three D Graph View 社区插件**：提供可旋转、缩放的三维视图，适合演示和空间探索；它不是 Obsidian 内置功能，也不会随本导出包自动安装。

如需安装三维图谱：进入「设置 → 第三方插件」，关闭安全模式，选择「浏览」，搜索 \`Three D Graph View\`，确认来源后安装并启用。安装社区插件前请自行评估其权限和维护状态。

## 建议的阅读顺序

1. [[00_Project_Home]]
2. [[01_Current_State]]
3. [[02_Open_Loops]]
4. [[Evidence/Source_Index]]
5. 关系图谱
`,
    "Obsidian-Vault/.obsidian/app.json": JSON.stringify(
      {
        alwaysUpdateLinks: true,
        newFileLocation: "current",
        attachmentFolderPath: "Attachments",
        useMarkdownLinks: false,
        showUnsupportedFiles: false,
        defaultViewMode: "preview",
        showLineNumber: false,
        strictLineBreaks: false,
        vimMode: false,
      },
      null,
      2,
    ),
    "Obsidian-Vault/.obsidian/graph.json": JSON.stringify(
      {
        "collapse-filter": false,
        search: "",
        showTags: false,
        showAttachments: false,
        hideUnresolved: true,
        showOrphans: false,
        "collapse-color-groups": false,
        colorGroups: [],
        "collapse-display": false,
        showArrow: true,
        textFadeMultiplier: 0,
        nodeSizeMultiplier: 1.2,
        lineSizeMultiplier: 1.1,
        "collapse-forces": false,
        centerStrength: 0.518713248970312,
        repelStrength: 10,
        linkStrength: 1,
        linkDistance: 220,
        scale: 1,
      },
      null,
      2,
    ),
    "Obsidian-Vault/00_Project_Home.md": `${frontmatter("tags: [tracepilot, factor-factory, current]")}

# Factor Factory

> 首次使用请先阅读 [[README-先打开这里]]。

> ${currentState}

## 从这里继续

1. 打开 [[01_Current_State]]。
2. 处理 [[02_Open_Loops]] 中的 OPL-001。
3. 查看 [[DEC-20260713-Human-Submission-Gate]]，不要越过人工最终提交门。

## 项目地图

- [[Historical_Evidence_and_Memory]]
- [[Candidate_Generation]]
- [[Static_and_Semantic_Validation]]
- [[Real_BRAIN_Evaluation]]
- [[Correlation_and_Admission]]
- [[Human_Submission_and_Handoff]]
`,
    "Obsidian-Vault/01_Current_State.md": `${snapshotFrontmatter}

# 当前状态

${currentState}

| 指标 | 当前值 | 解释 |
|---|---:|---|
| 冻结回执已验证 | 209 | 已验证通过 |
| 当前回执未覆盖 | 43 | 不能写成失败或通过 |
| 记忆候选 | 2 | Active memory 仍为 0 |
| 最终提交候选 | 0 | 相关性仍 pending |
`,
    "Obsidian-Vault/02_Open_Loops.md": `${snapshotFrontmatter}

# 未闭环

${openLoops.map((loop) => `## ${loop.id}\n\n${loop.title}\n\n- 负责人：${loop.owner}\n- 下一步：${loop.nextAction}`).join("\n\n")}
`,
    "Obsidian-Vault/Modules/Historical_Evidence_and_Memory.md": moduleMarkdown(modules[0]),
    "Obsidian-Vault/Modules/Candidate_Generation.md": moduleMarkdown(modules[1]),
    "Obsidian-Vault/Modules/Static_and_Semantic_Validation.md": moduleMarkdown(modules[2]),
    "Obsidian-Vault/Modules/Real_BRAIN_Evaluation.md": moduleMarkdown(modules[3]),
    "Obsidian-Vault/Modules/Correlation_and_Admission.md": moduleMarkdown(modules[4]),
    "Obsidian-Vault/Modules/Human_Submission_and_Handoff.md": moduleMarkdown(modules[5]),
    "Obsidian-Vault/Decisions/DEC-20260617-Temporal-Anomaly-Pivot.md": `${snapshotFrontmatter}\n\n# 转向时序异动与修正\n\n第一轮 0/30 后，候选生成从静态弱信号组合转向时序异动、修正和加速度。\n\n- 相关：[[Candidate_Generation]]\n- 失败背景：[[FAIL-20260617-First-30-Candidates]]\n`,
    "Obsidian-Vault/Decisions/DEC-20260713-Human-Submission-Gate.md": `${snapshotFrontmatter}\n\n# 自动评测 + 人工最终提交\n\n保留自动 simulation 与自动评测；取消自动最终提交。所有最终 Alpha 提交由人决定。\n\n- 替代：[[SUPERSEDED-Agent-Auto-Final-Submit]]\n- 影响：[[Human_Submission_and_Handoff]]\n`,
    "Obsidian-Vault/Failures/FAIL-20260617-First-30-Candidates.md": `${snapshotFrontmatter}\n\n# 第一轮 30 个候选失败\n\n- 0/30 通过\n- 27 个 ISFAIL\n- 3 个执行错误\n\n等权弱信号乘积只是失败归因假设，没有受控 ablation，不能标为已验证根因。\n`,
    "Obsidian-Vault/Plans/ABANDONED-Equal-Weight-Rank-Products.md": `${snapshotFrontmatter}\n\n# 已放弃：直接复用等权弱信号乘积\n\n状态：abandoned\n\n原因：第一轮失败先验强，但因果尚未证明。新实验必须给出不同经济维度。\n`,
    "Obsidian-Vault/Plans/SUPERSEDED-Agent-Auto-Final-Submit.md": `${snapshotFrontmatter}\n\n# 已替代：Agent 自动最终提交\n\n状态：superseded\n\n被 [[DEC-20260713-Human-Submission-Gate]] 替代。自动 simulation 允许；final submission 仅人工。\n`,
    "Obsidian-Vault/Evidence/Source_Index.md": `${snapshotFrontmatter}\n\n# 来源索引\n\n- [[SRC-001-BRAIN-Handoff]]\n- [[SRC-002-Round1-Feedback]]\n- [[CODE-001-Candidate-Admission-Gate]]\n- [[CODE-002-Manual-Submit-Rule]]\n- [[TEST-001-Frozen-Regression-Receipt]]\n- [[TEST-002-Pending-Correlation-Gates]]\n- [[REPORT-001-Legacy-Pattern-Memory]]\n- [[REPORT-002-Seed-Grid-Real-Run]]\n`,
    "Obsidian-Vault/Evidence/SRC-001-BRAIN-Handoff.md": `${frontmatter("evidence_kind: source_statement")}\n\n# 初始交接\n\n早期意图包含 Agent 自动提交；它只能证明当时这样说过。\n`,
    "Obsidian-Vault/Evidence/SRC-002-Round1-Feedback.md": `${frontmatter("evidence_kind: source_statement")}\n\n# Round 1 反馈\n\n来源陈述：探针 Sharpe 1.91 / Fitness 1.61；相关性字段未提供。\n`,
    "Obsidian-Vault/Evidence/CODE-001-Candidate-Admission-Gate.md": `${frontmatter("evidence_kind: artifact_fact")}\n\n# 候选准入门\n\n真实 BRAIN、Fitness ≥ 1.0、self-corr < 0.7，并通过候选级统计审计。\n`,
    "Obsidian-Vault/Evidence/CODE-002-Manual-Submit-Rule.md": `${frontmatter("evidence_kind: artifact_fact")}\n\n# 人工提交规则\n\nSubmit is a manual action only. No automatic submit.\n`,
    "Obsidian-Vault/Evidence/TEST-001-Frozen-Regression-Receipt.md": `${frontmatter("evidence_kind: test_verification")}\n\n# 冻结回执\n\n209 项已验证通过；另有 43 个条目未被当前回执覆盖。\n`,
    "Obsidian-Vault/Evidence/TEST-002-Pending-Correlation-Gates.md": `${frontmatter("evidence_kind: test_verification")}\n\n# Pending correlation 门控\n\n相关性 pending 的记录不能写入正式候选清单。\n`,
    "Obsidian-Vault/Evidence/REPORT-001-Legacy-Pattern-Memory.md": `${frontmatter("evidence_kind: artifact_fact")}\n\n# 历史模式记忆\n\n3,365 条实验、304 类模式、2 个记忆候选、0 Active memory。\n`,
    "Obsidian-Vault/Evidence/REPORT-002-Seed-Grid-Real-Run.md": `${frontmatter("evidence_kind: artifact_fact")}\n\n# 真实 Seed Grid\n\n高 Fitness 不会自动晋级；self-corr pending 时最终提交候选保持为 0。\n`,
    "Obsidian-Vault/.tracepilot/project-state.json": projectStateJson(),
  };

  for (const [path, content] of Object.entries(agent)) files[`Obsidian-Vault/${path}`] = content;
  return files;
}

const dynamicFindingLabels: Record<ImportFindingKind, string> = {
  decision: "当前方向",
  open_loop: "下一步",
  error: "已知问题",
  abandoned: "已停止方向",
};

const dynamicFindingFilePrefixes: Record<ImportFindingKind, string> = {
  decision: "DECISION",
  open_loop: "OPEN-LOOP",
  error: "ERROR",
  abandoned: "ABANDONED",
};

function sanitizeDynamicText(value: string) {
  return value
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, "")
    .replace(/-----BEGIN [^-]+ PRIVATE KEY-----[\s\S]*?-----END [^-]+ PRIVATE KEY-----/giu, "[已脱敏私钥]")
    .replace(/\b(?:sk-(?:proj-)?[a-z0-9_-]{16,}|ghp_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|glpat-[a-z0-9_-]{20,}|npm_[a-z0-9]{30,}|xox[baprs]-[a-z0-9-]{20,})(?![a-z0-9_-])/giu, "[已脱敏凭据]")
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/gu, "[已脱敏凭据]")
    .replace(/\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/gu, "[已脱敏凭据]")
    .replace(/\beyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}(?![a-z0-9_-])/giu, "[已脱敏 JWT]")
    .replace(/\bBearer\s+[a-z0-9._~+/-]{12,}(?![a-z0-9._~+/-])/giu, "Bearer [已脱敏凭据]")
    .replace(/\bBasic\s+[a-z0-9+/=]{8,}(?![a-z0-9+/=])/giu, "Basic [已脱敏凭据]")
    .replace(/\b((?:https?|ftp|ssh):\/\/[^:\s/@]+:)[^@\s/]+@/giu, "$1[已脱敏]@")
    .replace(/\b((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/@]*:)[^@\s/]+@/giu, "$1[已脱敏]@")
    .replace(/((?:["']?\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|session[_-]?token|token|client[_-]?secret|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?session[_-]?token|secret[_-]?access[_-]?key|secret|password|passwd|pwd)\b["']?)\s*[:=]\s*)(["'])[^"'\n]+\2/giu, "$1$2[已脱敏]$2")
    .replace(/((?:["']?\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|session[_-]?token|token|client[_-]?secret|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?session[_-]?token|secret[_-]?access[_-]?key|secret|password|passwd|pwd)\b["']?)\s*[:=]\s*)(["']?)[^\s"',;]{6,}/giu, "$1$2[已脱敏]")
    .replace(/\b[a-z]:[\\/](?:[^<>:"|?*\r\n]+[\\/])*[^<>:"|?*\r\n]*/giu, "[本地绝对路径]")
    .replace(/\\\\[^\\\s]+\\[^\r\n"'<>]*/gu, "[本地绝对路径]")
    .replace(/~\/[^\s"'<>]*/gu, "[本地绝对路径]")
    .replace(/\/(?:Users|home|root|private|tmp|var|opt|workspace|mnt|Volumes|etc|usr|srv|data|app|run|proc|dev)(?:\/[^\s"'<>]*)?(?![A-Za-z0-9._-])/gu, "[本地绝对路径]")
    .replace(/\r\n?/g, "\n")
    .replace(/[\t ]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeDynamicFilename(value: string, fallback: string) {
  const normalized = sanitizeDynamicText(value)
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*`]/gu, "-")
    .replaceAll("#", "-")
    .replaceAll("[", "-")
    .replaceAll("]", "-")
    .replaceAll("^", "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.\s-]+|[.\s-]+$/g, "")
    .slice(0, 64)
    .replace(/[.\s-]+$/g, "");
  const candidate = normalized || fallback;
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(candidate) ? `${candidate}-project` : candidate;
}

function safeDynamicSource(value: string) {
  const normalized = value.replace(/\\/g, "/");
  const absolute = /^[a-z]:\//iu.test(normalized) || normalized.startsWith("/") || normalized.startsWith("//");
  const segments = normalized.split("/").filter(Boolean);
  const safe = absolute
    ? segments.at(-1) ?? "本地文件"
    : segments.length > 2
      ? `…/${segments.slice(-2).join("/")}`
      : segments.join("/");
  return sanitizeDynamicText(safe || "本地文件").slice(0, 180);
}

interface DynamicSourceEntry {
  id: string;
  original: string;
  label: string;
}

function dynamicSourceCatalog(analysis: ImportedProjectAnalysis): DynamicSourceEntry[] {
  const seen = new Set<string>();
  const entries: DynamicSourceEntry[] = [];
  for (const source of analysis.sourceFiles) {
    if (seen.has(source)) continue;
    seen.add(source);
    entries.push({
      id: `SRC-${String(entries.length + 1).padStart(3, "0")}`,
      original: source,
      label: safeDynamicSource(source),
    });
  }
  return entries;
}

function dynamicSourceReference(source: string, catalog: DynamicSourceEntry[]) {
  const exact = catalog.find((entry) => entry.original === source);
  if (exact) return `${exact.id} · ${exact.label}`;
  const label = safeDynamicSource(source);
  const uniqueLabelMatch = catalog.filter((entry) => entry.label === label);
  return uniqueLabelMatch.length === 1
    ? `${uniqueLabelMatch[0].id} · ${label}`
    : `SRC-UNLISTED · ${label}`;
}

function dynamicExcerpt(value: string) {
  const clean = sanitizeDynamicText(value);
  return clean.length <= 240 ? clean : `${clean.slice(0, 239).trim()}…`;
}

function dynamicMarkdownInline(value: string) {
  return dynamicExcerpt(value)
    .replace(/\n+/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll("`", "\\`")
    .replaceAll("*", "\\*")
    .replaceAll("_", "\\_")
    .replaceAll("[", "\\[")
    .replaceAll("]", "\\]")
    .replaceAll("<", "\\<")
    .replaceAll(">", "\\>")
    .replaceAll("!", "\\!");
}

function safeWikiAlias(value: string, fallback: string) {
  return dynamicExcerpt(value)
    .replace(/[\[\]|#^]/gu, " ")
    .replace(/\s+/g, " ")
    .trim() || fallback;
}

function dynamicFrontmatter(analysis: ImportedProjectAnalysis, extra = "") {
  const project = JSON.stringify(sanitizeDynamicText(analysis.projectTitle));
  const generatedAt = JSON.stringify(sanitizeDynamicText(analysis.generatedAt));
  const parserVersion = JSON.stringify(sanitizeDynamicText(analysis.parserVersion));
  return `---
tracepilot_status: pending
verification: unverified
raw_content_included: false
project: ${project}
parser_version: ${parserVersion}
generated_at: ${generatedAt}${extra ? `\n${extra}` : ""}
---`;
}

function dynamicFindings(analysis: ImportedProjectAnalysis, kind: ImportFindingKind) {
  return analysis.findings.filter((finding) => finding.kind === kind);
}

function dynamicFindingReview(
  finding: ImportFinding,
  dispositions: FindingDispositionMap,
  includeUnreviewedNextSteps: boolean,
) {
  const disposition = dispositions[finding.id];
  if (disposition === "kept") {
    return { label: "用户已纳入", status: "kept", verification: "user_selected", includeInHandoff: true };
  }
  if (disposition === "ignored") {
    return { label: "用户已排除", status: "ignored", verification: "user_ignored", includeInHandoff: false };
  }
  const includeInHandoff = finding.kind !== "open_loop" || includeUnreviewedNextSteps;
  return {
    label: finding.kind === "open_loop"
      ? includeInHandoff ? "自动识别·默认纳入导出" : "自动识别·暂不导出"
      : "自动识别·待确认",
    status: "pending",
    verification: "unverified",
    includeInHandoff,
  };
}

function dynamicIncludedNextSteps(
  analysis: ImportedProjectAnalysis,
  dispositions: FindingDispositionMap,
  includeUnreviewedNextSteps: boolean,
) {
  return dynamicFindings(analysis, "open_loop").filter((finding) => (
    dynamicFindingReview(finding, dispositions, includeUnreviewedNextSteps).includeInHandoff
  ));
}

function dynamicFindingMarkdown(
  findings: ImportFinding[],
  kind: ImportFindingKind,
  catalog: DynamicSourceEntry[],
  dispositions: FindingDispositionMap,
  includeUnreviewedNextSteps: boolean,
) {
  const includedFindings = findings.filter((finding) => (
    dynamicFindingReview(finding, dispositions, includeUnreviewedNextSteps).includeInHandoff
  ));
  if (includedFindings.length === 0) {
    if (findings.length > 0) {
      return `- 当前没有纳入交接的${dynamicFindingLabels[kind]}。被排除或未纳入的条目仍保留在 PROJECT_STATE.json 审计记录中。`;
    }
    return `- 暂无自动识别的${dynamicFindingLabels[kind]}。这不代表不存在，仍需回到来源确认。`;
  }
  return includedFindings.map((finding, index) => {
    const review = dynamicFindingReview(finding, dispositions, includeUnreviewedNextSteps);
    return `## ${String(index + 1).padStart(2, "0")} · ${dynamicMarkdownInline(finding.title)}

- 确认状态：${review.label}
- 来源：${dynamicMarkdownInline(dynamicSourceReference(finding.source, catalog))}
- 角色：${finding.role === "human" ? "human" : finding.role === "assistant" ? "assistant" : "unknown"}
- 识别置信度：${finding.confidence}

> ${dynamicMarkdownInline(finding.excerpt)}
`;
  }).join("\n");
}

function dynamicModulesMarkdown(analysis: ImportedProjectAnalysis, catalog: DynamicSourceEntry[]) {
  if (analysis.modules.length === 0) {
    return "- 暂无自动识别的项目模块。可根据目录、文件或对话主题继续补充。";
  }
  return analysis.modules.map((module, index) => `## MOD-${String(index + 1).padStart(3, "0")} · ${dynamicMarkdownInline(module.title)}

- 确认状态：自动识别·待确认
- 来源：${dynamicMarkdownInline(dynamicSourceReference(module.source, catalog))}
`).join("\n");
}

function dynamicProjectStateJson(
  analysis: ImportedProjectAnalysis,
  catalog: DynamicSourceEntry[],
  dispositions: FindingDispositionMap,
  includeUnreviewedNextSteps: boolean,
) {
  const findings = analysis.findings.map((finding) => {
    const review = dynamicFindingReview(finding, dispositions, includeUnreviewedNextSteps);
    return {
      id: sanitizeDynamicText(finding.id),
      kind: finding.kind,
      title: dynamicExcerpt(finding.title),
      excerpt: dynamicExcerpt(finding.excerpt),
      source: dynamicSourceReference(finding.source, catalog),
      role: finding.role,
      confidence: finding.confidence,
      status: review.status,
      verification: review.verification,
      include_in_handoff: review.includeInHandoff,
    };
  });
  const reviewSummary = Object.values(dispositions).reduce(
    (summary, disposition) => ({ ...summary, [disposition]: summary[disposition] + 1 }),
    { kept: 0, ignored: 0 },
  );
  const allNextSteps = dynamicFindings(analysis, "open_loop");
  const includedNextSteps = dynamicIncludedNextSteps(analysis, dispositions, includeUnreviewedNextSteps);
  return JSON.stringify(
    {
      schema_version: "tracepilot.imported-draft.v2",
      project: {
        id: sanitizeDynamicText(analysis.id),
        name: sanitizeDynamicText(analysis.projectTitle),
        import_mode: analysis.importMode ?? "conversation",
        status: "pending",
        verification: "unverified",
      },
      analysis: {
        source_schema_version: analysis.schemaVersion,
        parser_version: sanitizeDynamicText(analysis.parserVersion),
        generated_at: sanitizeDynamicText(analysis.generatedAt),
        format_label: sanitizeDynamicText(analysis.formatLabel),
        ai_overview: analysis.aiOverview
          ? {
              headline: sanitizeDynamicText(analysis.aiOverview.headline),
              summary: dynamicExcerpt(analysis.aiOverview.summary),
              key_themes: analysis.aiOverview.keyThemes.map((theme) => sanitizeDynamicText(theme)),
              next_steps: analysis.aiOverview.nextSteps.map((step) => dynamicExcerpt(step)),
              generated_at: sanitizeDynamicText(analysis.aiOverview.generatedAt),
              verification: "unverified",
            }
          : null,
      },
      privacy: {
        raw_content_included: false,
        full_conversation_included: false,
        credential_redaction: "best_effort",
        absolute_path_redaction: "best_effort",
        markdown_embeds: "escaped",
      },
      source_summary: {
        files: analysis.fileCount,
        bytes_read: analysis.totalBytes,
        conversations: analysis.conversationCount,
        messages_or_text_units: analysis.messageCount,
        human_messages: analysis.humanMessageCount,
        assistant_messages: analysis.assistantMessageCount,
        excluded_files: analysis.excludedFiles ?? 0,
        excluded_directories: analysis.excludedDirectories ?? 0,
        truncated_files: analysis.truncatedFiles ?? 0,
      },
      counts: analysis.counts,
      review_summary: {
        ...reviewSummary,
        pending: Math.max(0, analysis.findings.length - reviewSummary.kept - reviewSummary.ignored),
        note: "用户纳入表示进入交接清单，不等于外部事实已经验证。",
      },
      handoff_policy: {
        include_unreviewed_next_steps: includeUnreviewedNextSteps,
        included_next_steps: includedNextSteps.length,
        excluded_next_steps: allNextSteps.length - includedNextSteps.length,
        note: "默认纳入只影响交接清单，不构成人工确认或事实验证。",
      },
      modules: analysis.modules.map((module, index) => ({
        id: `MOD-${String(index + 1).padStart(3, "0")}`,
        title: sanitizeDynamicText(module.title),
        source: dynamicSourceReference(module.source, catalog),
        status: "pending",
        verification: "unverified",
      })),
      findings,
      warnings: analysis.warnings.map((warning) => sanitizeDynamicText(warning)),
    },
    null,
    2,
  );
}

function dynamicSourceIndexJson(analysis: ImportedProjectAnalysis, catalog: DynamicSourceEntry[]) {
  const evidenceKind = analysis.importMode === "project" ? "artifact_fact" : "source_statement";
  return JSON.stringify(
    {
      schema_version: "tracepilot.source-index.v2",
      raw_content_included: false,
      identity_note: "绝对路径脱敏后，同名来源仍通过不同 SRC ID 区分。",
      sources: catalog.map((source) => ({
        id: source.id,
        kind: evidenceKind,
        file: source.label,
        status: "pending",
        verification: "unverified",
      })),
    },
    null,
    2,
  );
}

function dynamicAgentFiles(
  analysis: ImportedProjectAnalysis,
  dispositions: FindingDispositionMap = {},
  includeUnreviewedNextSteps = true,
  catalog = dynamicSourceCatalog(analysis),
): Record<string, string> {
  const frontmatter = dynamicFrontmatter(analysis);
  const projectName = sanitizeDynamicText(analysis.projectTitle);
  const sourceDescription = analysis.importMode === "project"
    ? `${analysis.fileCount} 个项目文件与 ${analysis.messageCount} 个文本片段`
    : `${analysis.conversationCount} 段对话与 ${analysis.messageCount} 条消息`;
  const includedNextSteps = dynamicIncludedNextSteps(analysis, dispositions, includeUnreviewedNextSteps);
  const boundaries = [
    "当前方向、下一步、已知问题、已停止方向和项目模块均为“自动识别·待确认”。",
    includeUnreviewedNextSteps
      ? "未逐条处理的下一步默认纳入本次交接；用户排除的下一步不会进入行动清单。"
      : "未逐条处理的下一步不会进入本次交接；只有用户单独纳入的下一步会进入行动清单。",
    "纳入交接只表示值得带给下一位执行者，不会伪装成外部事实验证。",
    "本包只包含经过二次尽力脱敏的短摘录、结构和来源索引，不包含完整原文。",
    "自动识别只负责定位线索，不证明陈述为真、仍然有效、已经实现或已经验收。",
    "下一位 Agent 必须回到来源确认后，才能更新项目事实或关闭事项。",
  ];
  const aiOverview = analysis.aiOverview
    ? `
## AI 项目概览

> ${dynamicMarkdownInline(analysis.aiOverview.headline)}

${dynamicMarkdownInline(analysis.aiOverview.summary)}

### 主题

${bulletList(analysis.aiOverview.keyThemes.map((theme) => dynamicMarkdownInline(theme)))}

### 建议下一步

${analysis.aiOverview.nextSteps.map((step, index) => `${index + 1}. ${dynamicMarkdownInline(step)}`).join("\n")}

这部分由可选 AI 基于脱敏结构与短摘录整理，确认状态仍为“自动识别·待确认”。
`
    : "";

  return {
    "Agent-Handoff/AGENT_HANDOFF.md": `${frontmatter}

# ${dynamicMarkdownInline(projectName)} · Agent Handoff

## 当前状态

Tracefold 已从${sourceDescription}整理出一份“自动识别·待确认”的项目状态。它帮助接手者快速回答三个问题：

- **现在怎么做：**查看“当前方向”。
- **接下来做什么：**查看“下一步”。
- **哪些坑别再踩：**查看“已知问题”和“已停止方向”。
${aiOverview}

## 接手顺序

1. 阅读 [[PROJECT_MAP]]，先理解来源、项目模块和四类项目状态。
2. 按“当前方向 → 下一步 → 已知问题 → 已停止方向”的顺序阅读对应文件。
3. 在来源中确认主体、时间、适用范围与当前有效性。
4. 确认后再把条目写入正式项目快照；有误时直接改类或忽略。

## 证据边界

${bulletList(boundaries)}

## 快速入口

- [[PROJECT_MAP]]
- [[MODULES|项目模块]]
- [[DECISIONS_PENDING|当前方向]]
- [[OPEN_LOOPS_PENDING|下一步]]
- [[ERRORS_AND_FAILURES|已知问题]]
- [[ABANDONED_PLANS|已停止方向]]
`,
    "Agent-Handoff/PROJECT_MAP.md": `${frontmatter}

# 项目地图

## 来源

- ${sourceDescription}
- 完整原文：未包含
- 确认状态：自动识别·待确认
- 来源身份：绝对路径脱敏后仍使用 SRC ID 区分同名文件

## 结构

- 项目模块：${analysis.modules.length}
- 当前方向：${analysis.counts.decision}
- 下一步（随交接）：${includedNextSteps.length}
- 已知问题：${analysis.counts.error}
- 已停止方向：${analysis.counts.abandoned}
- 确认状态：自动识别·待确认
${analysis.aiOverview ? `
## AI 整理

- 一句话现状：${dynamicMarkdownInline(analysis.aiOverview.headline)}
- 主题：${analysis.aiOverview.keyThemes.map((theme) => dynamicMarkdownInline(theme)).join("、")}
- 下一步：${analysis.aiOverview.nextSteps.map((step) => dynamicMarkdownInline(step)).join("；")}
- 确认状态：自动识别·待确认
` : ""}

## 关系边界

当前只确认“来源 → 自动识别 → 用户确认”的整理流程，不声明不同条目之间存在因果、替代或依赖关系。
`,
    "Agent-Handoff/DECISIONS_PENDING.md": `${frontmatter}\n\n# 当前方向 · 自动识别·待确认\n\n这里记录项目目前可能正在采用的方案、原则或约束。\n\n${dynamicFindingMarkdown(dynamicFindings(analysis, "decision"), "decision", catalog, dispositions, includeUnreviewedNextSteps)}\n`,
    "Agent-Handoff/OPEN_LOOPS_PENDING.md": `${frontmatter}\n\n# 下一步 · 随交接保留\n\n这里记录将交给下一位人或 AI 继续处理的事项。默认纳入不等于已经确认事实。\n\n${dynamicFindingMarkdown(dynamicFindings(analysis, "open_loop"), "open_loop", catalog, dispositions, includeUnreviewedNextSteps)}\n`,
    "Agent-Handoff/ERRORS_AND_FAILURES.md": `${frontmatter}\n\n# 已知问题 · 自动识别·待确认\n\n这里记录已经暴露的错误、失败和风险，帮助接手者避免重复踩坑。\n\n${dynamicFindingMarkdown(dynamicFindings(analysis, "error"), "error", catalog, dispositions, includeUnreviewedNextSteps)}\n`,
    "Agent-Handoff/ABANDONED_PLANS.md": `${frontmatter}\n\n# 已停止方向 · 自动识别·待确认\n\n这里记录已经放弃、暂停或被替代的路线，以及不应无意重启的旧计划。\n\n${dynamicFindingMarkdown(dynamicFindings(analysis, "abandoned"), "abandoned", catalog, dispositions, includeUnreviewedNextSteps)}\n`,
    "Agent-Handoff/MODULES.md": `${frontmatter}\n\n# 项目模块 · 自动识别·待确认\n\n${dynamicModulesMarkdown(analysis, catalog)}\n`,
    "Agent-Handoff/PROJECT_STATE.json": dynamicProjectStateJson(analysis, catalog, dispositions, includeUnreviewedNextSteps),
    "Agent-Handoff/SOURCE_INDEX.json": dynamicSourceIndexJson(analysis, catalog),
  };
}

function dynamicFindingNote(
  analysis: ImportedProjectAnalysis,
  finding: ImportFinding,
  kind: ImportFindingKind,
  catalog: DynamicSourceEntry[],
  dispositions: FindingDispositionMap,
  includeUnreviewedNextSteps: boolean,
) {
  const status = dynamicFindingLabels[kind];
  const review = dynamicFindingReview(finding, dispositions, includeUnreviewedNextSteps);
  return `${dynamicFrontmatter(analysis, `type: finding\nfinding_kind: ${kind}`)}

# ${dynamicMarkdownInline(finding.title)}

- 类型：${status}
- 确认状态：${review.label}
- 纳入交接：${review.includeInHandoff ? "是" : "否"}
- 来源：${dynamicMarkdownInline(dynamicSourceReference(finding.source, catalog))}
- 角色：${finding.role === "human" ? "human" : finding.role === "assistant" ? "assistant" : "unknown"}
- 识别置信度：${finding.confidence}

## 脱敏摘录

> ${dynamicMarkdownInline(finding.excerpt)}

## 如何确认

回到来源确认主体、时间、上下文与当前有效性。确认前不要把本条写入正式项目状态；分类有误时应改类或忽略。

## 关系

- [[00_Project_Home]]
- [[02_Review_Queue]]
- [[Evidence/Source_Index]]
`;
}

function dynamicObsidianFiles(
  analysis: ImportedProjectAnalysis,
  dispositions: FindingDispositionMap = {},
  includeUnreviewedNextSteps = true,
): Record<string, string> {
  const catalog = dynamicSourceCatalog(analysis);
  const agent = dynamicAgentFiles(analysis, dispositions, includeUnreviewedNextSteps, catalog);
  const projectName = sanitizeDynamicText(analysis.projectTitle);
  const zipName = `${safeDynamicFilename(projectName, "Imported-Project")}-Tracefold-Vault.zip`;
  const moduleLinks: string[] = [];
  const findingLinksByKind: Record<ImportFindingKind, string[]> = {
    decision: [],
    open_loop: [],
    error: [],
    abandoned: [],
  };
  const reviewLinksByKind: Record<ImportFindingKind, string[]> = {
    decision: [],
    open_loop: [],
    error: [],
    abandoned: [],
  };
  const files: Record<string, string> = {
    "Obsidian-Vault/README-先打开这里.md": `${dynamicFrontmatter(analysis, "tags: [tracepilot, imported-draft]")}

# 先打开这里

这是 Tracefold 根据本机来源整理出的项目状态。所有识别结果均标记为“自动识别·待确认”，完整原文未包含在导出包中。

它用于快速看清：现在怎么做、接下来做什么、哪些坑别再踩。

## 打开方式

1. 完整解压 \`${zipName}\`。
2. 在 Obsidian 中选择“打开本地仓库”。
3. 选择解压后的 \`Obsidian-Vault\` 文件夹。
4. 从 [[00_Project_Home]] 开始。

## 重要边界

- 所有动态结果均为“自动识别·待确认”。
- 摘录已执行凭据与绝对路径的二次尽力脱敏；下载后仍需检查。
- WikiLinks 表示导航关系，不代表因果关系。
`,
    "Obsidian-Vault/.obsidian/app.json": JSON.stringify(
      {
        alwaysUpdateLinks: true,
        newFileLocation: "current",
        useMarkdownLinks: false,
        showUnsupportedFiles: false,
        defaultViewMode: "preview",
      },
      null,
      2,
    ),
    "Obsidian-Vault/.obsidian/graph.json": JSON.stringify(
      {
        search: "",
        showTags: false,
        showAttachments: false,
        hideUnresolved: true,
        showOrphans: false,
        showArrow: true,
        textFadeMultiplier: 0,
        nodeSizeMultiplier: 1.2,
        lineSizeMultiplier: 1.1,
        centerStrength: 0.52,
        repelStrength: 10,
        linkStrength: 1,
        linkDistance: 220,
        scale: 1,
      },
      null,
      2,
    ),
    "Obsidian-Vault/01_Evidence_Boundaries.md": `${dynamicFrontmatter(analysis)}

# 证据边界

- 确认状态：自动识别·待确认
- 完整原文：未包含
- 凭据：已执行二次尽力脱敏
- 绝对路径：已执行二次尽力脱敏

自动识别只证明某段脱敏文本命中了分类条件，不证明陈述为真、仍然有效、已经实现或已经验收。
`,
    "Obsidian-Vault/Evidence/Source_Index.md": `${dynamicFrontmatter(analysis)}

# 来源索引

绝对路径不会写入 Vault；若多个来源同名，请使用不同的 SRC ID 回溯识别结果。

${catalog.map((source) => `- ${source.id} · ${dynamicMarkdownInline(source.label)} · ${analysis.importMode === "project" ? "artifact_fact" : "source_statement"} · 自动识别·待确认`).join("\n") || "- 未保留可显示的来源名称。"}
`,
    "Obsidian-Vault/.tracepilot/project-state.json": dynamicProjectStateJson(analysis, catalog, dispositions, includeUnreviewedNextSteps),
    "Obsidian-Vault/.tracepilot/source-index.json": dynamicSourceIndexJson(analysis, catalog),
  };

  analysis.modules.forEach((module, index) => {
    const id = `MOD-${String(index + 1).padStart(3, "0")}`;
    const filename = `${id}-${safeDynamicFilename(module.title, "Module")}`;
    moduleLinks.push(`[[Modules/${filename}|${safeWikiAlias(module.title, id)}]]`);
    files[`Obsidian-Vault/Modules/${filename}.md`] = `${dynamicFrontmatter(analysis, "type: module\nstatus: pending")}

# ${dynamicMarkdownInline(module.title)}

- ID：${id}
- 确认状态：自动识别·待确认
- 来源：${dynamicMarkdownInline(dynamicSourceReference(module.source, catalog))}

## 如何确认

核对模块边界、职责和当前状态后，再写入正式项目快照。

## 关系

- [[00_Project_Home]]
- [[02_Review_Queue]]
`;
  });

  (["decision", "open_loop", "error", "abandoned"] as const).forEach((kind) => {
    dynamicFindings(analysis, kind).forEach((finding, index) => {
      const filename = `${dynamicFindingFilePrefixes[kind]}-${String(index + 1).padStart(3, "0")}`;
      const link = `[[Findings/${filename}|${safeWikiAlias(finding.title, `${dynamicFindingLabels[kind]} ${String(index + 1).padStart(2, "0")}`)}]]`;
      const review = dynamicFindingReview(finding, dispositions, includeUnreviewedNextSteps);
      reviewLinksByKind[kind].push(link);
      if (review.includeInHandoff) findingLinksByKind[kind].push(link);
      files[`Obsidian-Vault/Findings/${filename}.md`] = dynamicFindingNote(analysis, finding, kind, catalog, dispositions, includeUnreviewedNextSteps);
    });
  });

  files["Obsidian-Vault/00_Project_Home.md"] = `${dynamicFrontmatter(analysis, "tags: [tracepilot, current, pending]")}

# ${dynamicMarkdownInline(projectName)}

> 本页内容均为“自动识别·待确认”，不是已经确认的事实快照。
${analysis.aiOverview ? `
## AI 项目概览

> ${dynamicMarkdownInline(analysis.aiOverview.headline)}

${dynamicMarkdownInline(analysis.aiOverview.summary)}

### 建议下一步

${analysis.aiOverview.nextSteps.map((step, index) => `${index + 1}. ${dynamicMarkdownInline(step)}`).join("\n")}

AI 只读取脱敏结构与短摘录，本节仍需回到来源确认。
` : ""}

## 从这里继续

1. 阅读 [[01_Evidence_Boundaries]]。
2. 打开 [[02_Review_Queue|待确认内容]]。
3. 按来源逐条确认项目模块与四类项目状态。
4. 需要交给下一位 Agent 时，打开 [[Agent-Handoff/AGENT_HANDOFF]]。

## 项目地图

### 项目模块

${moduleLinks.map((link) => `- ${link}`).join("\n") || "- 暂无自动识别的项目模块。"}

### 当前方向

${findingLinksByKind.decision.map((link) => `- ${link}`).join("\n") || "- 暂无自动识别的当前方向。"}

### 下一步

${findingLinksByKind.open_loop.map((link) => `- ${link}`).join("\n") || "- 暂无自动识别的下一步。"}

### 已知问题

${findingLinksByKind.error.map((link) => `- ${link}`).join("\n") || "- 暂无自动识别的已知问题。"}

### 已停止方向

${findingLinksByKind.abandoned.map((link) => `- ${link}`).join("\n") || "- 暂无自动识别的已停止方向。"}

### 来源

- [[Evidence/Source_Index]]
`;

  files["Obsidian-Vault/02_Review_Queue.md"] = `${dynamicFrontmatter(analysis, "tags: [tracepilot, review-queue]")}

# 待确认内容

所有条目当前均为“自动识别·待确认”。确认时可以保留、更改分类或忽略。

## 模块

${moduleLinks.map((link) => `- [ ] ${link}`).join("\n") || "- [ ] 补充项目模块。"}

## 当前方向

${reviewLinksByKind.decision.map((link) => `- [ ] ${link}`).join("\n") || "- [ ] 检查来源中是否遗漏当前方向。"}

## 下一步

${reviewLinksByKind.open_loop.map((link) => `- [ ] ${link}`).join("\n") || "- [ ] 检查来源中是否遗漏下一步。"}

## 已知问题

${reviewLinksByKind.error.map((link) => `- [ ] ${link}`).join("\n") || "- [ ] 检查来源中是否遗漏已知问题。"}

## 已停止方向

${reviewLinksByKind.abandoned.map((link) => `- [ ] ${link}`).join("\n") || "- [ ] 检查来源中是否遗漏已停止方向。"}
`;

  for (const [path, content] of Object.entries(agent)) files[`Obsidian-Vault/${path}`] = content;
  return files;
}

export function buildExportPackagePlan(
  format: ExportPackageFormat,
  analysis?: ImportedProjectAnalysis,
  findingDispositions: FindingDispositionMap = {},
  includeUnreviewedNextSteps = true,
): ExportPackagePlan {
  if (!analysis) {
    return {
      format,
      filename: format === "obsidian" ? "Factor-Factory-Tracefold-Vault.zip" : "Factor-Factory-Agent-Handoff.zip",
      files: format === "obsidian" ? obsidianFiles() : agentFiles(),
      includeManifest: format === "obsidian",
      projectName: "Factor Factory",
      snapshot: "Snapshot V2",
      imported: false,
    };
  }

  const projectName = sanitizeDynamicText(analysis.projectTitle) || "Imported Project";
  const safeProjectName = safeDynamicFilename(projectName, "Imported-Project");
  return {
    format,
    filename: format === "obsidian"
      ? `${safeProjectName}-Tracefold-Vault.zip`
      : `${safeProjectName}-Agent-Handoff.zip`,
    files: format === "obsidian"
      ? dynamicObsidianFiles(analysis, findingDispositions, includeUnreviewedNextSteps)
      : dynamicAgentFiles(analysis, findingDispositions, includeUnreviewedNextSteps),
    includeManifest: format === "obsidian",
    projectName,
    snapshot: "Imported Draft",
    imported: true,
  };
}

export function summarizeExportPackagePlan(plan: ExportPackagePlan): ExportPackagePlanSummary {
  const entries = Object.entries(plan.files);
  const encoder = new TextEncoder();
  return {
    files: entries.length + (plan.includeManifest ? 1 : 0),
    markdownFiles: entries.filter(([path]) => path.endsWith(".md")).length,
    jsonFiles: entries.filter(([path]) => path.endsWith(".json")).length + (plan.includeManifest ? 1 : 0),
    contentBytes: entries.reduce((total, [, content]) => total + encoder.encode(content).byteLength, 0),
  };
}

async function sha256(content: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function buildExportPackage(
  format: ExportPackageFormat,
  analysis?: ImportedProjectAnalysis,
  findingDispositions: FindingDispositionMap = {},
  includeUnreviewedNextSteps = true,
): Promise<BuiltExportPackage> {
  const plan = buildExportPackagePlan(format, analysis, findingDispositions, includeUnreviewedNextSteps);
  const records: ExportFileRecord[] = [];
  for (const [path, content] of Object.entries(plan.files)) {
    records.push({ path, content, bytes: new TextEncoder().encode(content).byteLength, sha256: await sha256(content) });
  }

  if (plan.includeManifest) {
    const manifest = JSON.stringify(
      plan.imported
        ? {
            schema_version: "tracepilot.export.v2",
            snapshot: plan.snapshot,
            project: plan.projectName,
            status: "pending",
            verification: "unverified",
            raw_content_included: false,
            file_count: records.length + 1,
            markdown_files: records.filter((file) => file.path.endsWith(".md")).length,
            json_files: records.filter((file) => file.path.endsWith(".json")).length + 1,
            files: records.map(({ path, bytes, sha256: hash }) => ({ path, bytes, sha256: hash })),
          }
        : {
            schema_version: "tracepilot.export.v2",
            snapshot: "Snapshot V2",
            file_count: records.length + 1,
            markdown_files: records.filter((file) => file.path.endsWith(".md")).length,
            json_files: records.filter((file) => file.path.endsWith(".json")).length + 1,
            files: records.map(({ path, bytes, sha256: hash }) => ({ path, bytes, sha256: hash })),
          },
      null,
      2,
    );
    records.push({
      path: "Obsidian-Vault/.tracepilot/manifest.json",
      content: manifest,
      bytes: new TextEncoder().encode(manifest).byteLength,
      sha256: await sha256(manifest),
    });
  }

  const bytes = zipSync(Object.fromEntries(records.map((file) => [file.path, strToU8(file.content)])), { level: 6 });
  return {
    format,
    filename: plan.filename,
    bytes,
    files: records,
    markdownFiles: records.filter((file) => file.path.endsWith(".md")).length,
    jsonFiles: records.filter((file) => file.path.endsWith(".json")).length,
  };
}
