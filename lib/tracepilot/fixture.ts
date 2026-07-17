import type {
  DecisionEvent,
  OpenLoop,
  ProjectModule,
  ReviewCase,
  ScopeExclusion,
  SourceDefinition,
} from "./domain";

export const projectFixture = {
  id: "factor-factory",
  name: "Factor Factory",
  subtitle: "WorldQuant BRAIN 因子生成、评测与失败记忆系统",
  purpose: "继续项目并准备 Agent 接力",
  sourceRange: "2026-06-17 — 2026-07-14",
  git: "1 次提交（b265146）",
  analyzedAt: "2026-07-15",
  files: 120,
  tests: 252,
  verifiedTests: 209,
  uncoveredTests: 43,
  experiments: 3365,
  patterns: 304,
  memoryCandidates: 2,
  activeMemory: 0,
  submitCandidates: 0,
  openLoops: 4,
  exportFiles: 31,
} as const;

export const sources: SourceDefinition[] = [
  {
    id: "conversations",
    kind: "人机协作记录",
    title: "项目对话与交接文档",
    description: "覆盖初始任务、第一轮反馈、当前实现状态与研究约束。",
    countLabel: "4 份项目文档",
    files: 4,
    detail: "BRAIN_HANDOFF.md · BRAIN_FEEDBACK_R1.md · 2 份研究说明",
    tone: "violet",
  },
  {
    id: "code",
    kind: "核心代码",
    title: "因子工厂与真实适配器",
    description: "解析模块边界、调用链、约束和被引用的关键实现。",
    countLabel: "75 个 Python 文件",
    files: 75,
    detail: "factor_factory/ 74 个文件 · brain_run.py",
    tone: "blue",
  },
  {
    id: "tests",
    kind: "测试",
    title: "行为回执与回归边界",
    description: "区分已被冻结回执验证的行为和尚未覆盖的测试条目。",
    countLabel: "36 个模块 · 252 条目",
    files: 36,
    detail: "209 已验证 · 43 待新回归",
    tone: "teal",
  },
  {
    id: "reports",
    kind: "结果报告",
    title: "结构化研究报告",
    description: "历史模式、真实 Seed Grid、统计审计与相关性刷新。",
    countLabel: "4 份报告",
    files: 4,
    detail: "报告结论将与原始产物分开标记",
    tone: "amber",
  },
  {
    id: "database",
    kind: "实验账本",
    title: "本地 SQLite",
    description: "原文件保持本地，只分析授权查询结果与被引用证据。",
    countLabel: "1 个数据库 · 45.3 MiB",
    files: 1,
    detail: "3,365 条历史实验 · 304 类模式",
    tone: "slate",
  },
  {
    id: "git",
    kind: "版本信息",
    title: "Git 工作区快照",
    description: "保留提交、未提交文件与来源时间，不用提交数判断成熟度。",
    countLabel: "1 个仓库快照",
    files: 0,
    detail: "1 次提交（b265146）",
    tone: "slate",
  },
];

export const exclusions: ScopeExclusion[] = [
  { path: "data/raw/**", files: "12", size: "394.1 MiB", reason: "原始行情数据，不影响项目决策恢复" },
  { path: "data/qlib_data/**", files: "37,380", size: "169.1 MiB", reason: "Qlib 二进制数据，无需进入推理上下文" },
  { path: "output/**", files: "90", size: "16.3 MiB", reason: "简历与旧 Demo 等派生产物" },
  { path: "security_audit_maibot/**", files: "1,451", size: "53.8 MiB", reason: "另一个项目，不属于当前范围" },
  { path: ".env / *.token / credentials*.json", files: "0 命中", size: "—", reason: "凭据排除规则持续开启" },
];

export const reviewCases: ReviewCase[] = [
  {
    id: "candidate-completeness",
    category: "完成性冲突",
    title: "这个候选是否已经可以最终提交？",
    impact: "会改变候选数量与下一步执行权限",
    draft: "rank(ts_zscore(anl4_afv4_eps_mean/cap, 60)) 已全部通过，可以最终提交。",
    evidence: [
      { id: "e1", kind: "source_statement", statement: "Round 1 将该探针标记为“全过”，Sharpe 1.91，Fitness 1.61。", source: "BRAIN_FEEDBACK_R1.md" },
      { id: "e2", kind: "artifact_fact", statement: "现有表格没有提供 self-correlation 或 production correlation。", source: "结果表字段检查" },
      { id: "e3", kind: "test_verification", statement: "相关性 pending 的记录不能写入候选文件。", source: "冻结测试回执" },
    ],
    inference: "“全过”更可能只覆盖当时展示的 IS 检查，不能外推为完整提交验收。",
    recommendation: "BRAIN IS 已通过 · 相关性待审 · 当前不可最终提交",
    recommendedResolution: "confirmed",
    recommendedLabel: "确认推荐结论",
    confirmation: "在 self-corr 得到明确结果前，不将该候选标记为可提交。",
  },
  {
    id: "auto-submit-policy",
    category: "决策替代",
    title: "Agent 的自动最终提交计划是否仍然有效？",
    impact: "会改变 AI 与人类的最终执行边界",
    draft: "早期 Agent 会把过线且低相关的 Alpha 自动提交，当前仍可沿用。",
    evidence: [
      { id: "e4", kind: "source_statement", statement: "初始交接写道：Claude 会处理并把过线且低相关的结果提交。", source: "BRAIN_HANDOFF.md" },
      { id: "e5", kind: "artifact_fact", statement: "当前代码允许自动 simulation，但明确写有 No automatic submit。", source: "RESEARCH_LINE_SPEC.md" },
      { id: "e6", kind: "test_verification", statement: "Pending correlation 与统计风险会阻止正式候选写入。", source: "冻结测试回执" },
    ],
    inference: "后续规则在语义上替代了早期自动提交意图，但需要人类确认当前权限边界。",
    recommendation: "自动评测保留；自动最终提交取消；最终提交由人决定。",
    recommendedResolution: "confirmed",
    recommendedLabel: "确认旧计划已被替代",
    confirmation: "系统可以自动提交 simulation 进行评测，但不能自动执行最终 Alpha 提交。",
  },
  {
    id: "failure-causality",
    category: "因果归因",
    title: "27 个 ISFAIL 的根因是否已经证实？",
    impact: "会影响后续 Agent 是否把经验当作硬规则",
    draft: "等权 rank(A) × rank(B) 是 27 个候选全部 ISFAIL 的已验证根因。",
    evidence: [
      { id: "e7", kind: "source_statement", statement: "Round 1 认为两个弱信号等权相乘导致信号被稀释。", source: "BRAIN_FEEDBACK_R1.md" },
      { id: "e8", kind: "artifact_fact", statement: "当前没有找到 27 个候选逐条对照实验或受控 ablation。", source: "导入范围扫描" },
      { id: "e9", kind: "test_verification", statement: "现有测试验证失败路由，不验证这一量化因果关系。", source: "冻结测试回执" },
    ],
    inference: "这是可信的失败经验，但证据不足以标记为已经证明的根因。",
    recommendation: "降级为失败归因假设；保留为操作规则，但不宣称因果已证实。",
    recommendedResolution: "amended",
    recommendedLabel: "修改后确认",
    confirmation: "等权弱信号乘积与 27 个 ISFAIL 同时出现；补做控制实验前，只把它作为失败先验。",
  },
];

export const modules: ProjectModule[] = [
  { id: "memory", title: "历史证据与研究记忆", shortTitle: "研究记忆", status: "in_progress", statusLabel: "进行中", evidenceLabel: "产物事实", summary: "3,365 条实验已进入账本，提取 304 类模式；2 类满足记忆候选条件，但 Active memory 仍为 0。", why: ["REPORT-001 Legacy Pattern Memory", "factory.db 查询摘要"], nextAction: "审核两条记忆候选的适用范围，再决定是否激活。", x: 13, y: 18 },
  { id: "generation", title: "候选生成", shortTitle: "候选生成", status: "in_progress", statusLabel: "进行中", evidenceLabel: "人工已决定", summary: "生成方向已从静态弱信号转向时序异动、修正和加速度；仍需验证经济维度是否真正低相关。", why: ["第一轮 0/30", "探针 Sharpe 1.91 / Fitness 1.61"], nextAction: "生成经济维度不同的新候选，不直接复用等权弱信号乘积。", x: 40, y: 12 },
  { id: "validation", title: "静态与语义校验", shortTitle: "语义校验", status: "completed", statusLabel: "已完成", evidenceLabel: "测试验证", summary: "不支持的算子、重复表达式、字段类型错误与事件字段缺少 backfill，可在真实调用前被拦截。", why: ["Static gate 与 typed AST", "冻结测试回执覆盖行为"], nextAction: "保持门控，不把测试覆盖误写成所有未来表达式都安全。", x: 67, y: 23 },
  { id: "brain", title: "真实 BRAIN 评测", shortTitle: "BRAIN 评测", status: "completed", statusLabel: "已完成", evidenceLabel: "测试验证", summary: "已实现 simulation、轮询、指标归一化和延迟相关性刷新；评测调用与最终 Alpha 提交是两种动作。", why: ["brain_run.py", "Real adapter 测试"], nextAction: "继续刷新高价值候选的 self-correlation。", x: 28, y: 54 },
  { id: "correlation", title: "相关性与候选准入", shortTitle: "相关性准入", status: "blocked", statusLabel: "阻塞", evidenceLabel: "产物事实", summary: "Fitness 门已满足，但关键探针 self-correlation 仍待审；最终可提交候选保持为 0。", why: ["self_corr pending", "统计审计尚未完成"], nextAction: "取得 self-corr；若低于 0.7，再运行候选级统计审计。", x: 57, y: 58 },
  { id: "handoff", title: "最终提交与 Agent 接力", shortTitle: "人工提交门", status: "blocked", statusLabel: "人工门", evidenceLabel: "人工确认", summary: "系统可自动评测并准备候选清单，但不自动执行最终提交；新 Agent 必须继承人工决策边界。", why: ["被替代的自动提交意图", "manual-only 规则"], nextAction: "相关性与统计门均通过后，请求人类作最终提交决定。", x: 76, y: 76 },
];

export const decisionEvents: DecisionEvent[] = [
  { id: "early-intent", step: 1, time: "2026-06-17 14:14", actor: "人类提出", evidenceKind: "source_statement", title: "早期自动化意图", statement: "Codex 生成候选，Claude 在 BRAIN 实测，并把过线且低相关的结果提交。", impact: "尚未区分 simulation 与 final submission，也没有第一轮失败数据。", state: "已提出" },
  { id: "first-failure", step: 2, time: "2026-06-17 15:52", actor: "Claude 反馈", evidenceKind: "source_statement", title: "第一轮失败暴露风险", statement: "Batch 1 + 2 共 30 个候选，0 个通过：27 个 ISFAIL，3 个执行错误。", impact: "暴露额度浪费、字段缺失和不能依赖 AI 自评的风险。", state: "风险出现" },
  { id: "probe", step: 3, time: "2026-06-17 15:52", actor: "外部评测", evidenceKind: "source_statement", title: "高指标但证据不完整", statement: "时序 EPS yield 探针 Sharpe 1.91 / Fitness 1.61，但相关性字段未提供。", impact: "性能不足得到反例，“是否可提交”仍无法判断。", state: "相关性未知" },
  { id: "admission-gate", step: 4, time: "2026-07-08", actor: "系统实现", evidenceKind: "artifact_fact", title: "建立候选准入门", statement: "真实 BRAIN、Fitness ≥ 1.0、self-corr < 0.7，并通过候选级统计审计。", impact: "高 Fitness 不再自动触发候选晋级。", state: "已实现" },
  { id: "gate-tests", step: 5, time: "冻结回执覆盖版本", actor: "测试验证", evidenceKind: "test_verification", title: "测试防止门控被绕过", statement: "Pending correlation 与统计风险均能阻止正式候选写入。", impact: "证明门控行为，不证明某个候选最终有效。", state: "已验证" },
  { id: "manual-rule", step: 6, time: "2026-07-09 — 07-13", actor: "规则更新", evidenceKind: "artifact_fact", title: "明确人工提交边界", statement: "Submit is a manual action only. No automatic submit.", impact: "早期 Agent 自动最终提交意图被后续规则替代。", state: "规则生效" },
  { id: "human-confirmed", step: 7, time: "2026-07-15", actor: "项目负责人", evidenceKind: "human_confirmation", title: "用户确认当前决定", statement: "保留自动 simulation 与自动评测；取消自动最终提交。", impact: "旧决策已被替代，当前决定有效且可审计。", state: "当前有效" },
];

export const openLoops: OpenLoop[] = [
  { id: "OPL-001", title: "1.91 / 1.61 探针的 self-correlation 尚未确认", owner: "研究负责人", nextAction: "刷新真实相关性结果" },
  { id: "OPL-002", title: "相关性通过后仍需候选级统计审计", owner: "评测链路", nextAction: "运行统计过拟合审计" },
  { id: "OPL-003", title: "最终提交必须由人作出决定", owner: "项目负责人", nextAction: "达到完整提交门后请求确认" },
  { id: "OPL-004", title: "43 个测试条目未被当前冻结回执覆盖", owner: "工程负责人", nextAction: "运行并冻结新回归回执" },
];

export const evidenceLabels = {
  source_statement: "来源陈述",
  artifact_fact: "产物事实",
  test_verification: "测试验证",
  human_confirmation: "人工确认",
  ai_inference: "AI 推断",
} as const;
