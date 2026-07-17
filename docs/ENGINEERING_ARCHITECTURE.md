# Tracefold 工程架构

本文区分“Tracefold v0.1 已实现能力”和“目标产品架构”，避免把规划中的服务描述成已经上线的功能。

## 1. 当前运行模式

### 本机对话自动发现

本地开发模式同时运行 Web UI 与 loopback-only Local Companion。用户确认一次后，Web UI 通过两阶段接口发现并分析本机 AI 会话：

```text
Web UI on localhost:3000
  → one explicit consent
  → POST /v1/discover
  → opaque scanId + project candidates
  → select one projectId
  → POST /v1/analyze
  → redacted ImportedProjectAnalysis
  → scope confirmation
  → dynamic workspace: overview / next steps / history / sources
```

Companion 默认只扫描：

- `~/.claude/projects`
- `~/.codex/sessions`
- `~/.codex/archived_sessions`

Claude Code 与 Codex 会话按工作目录分组。项目边界先于解析边界建立：一次分析只接受同一个 `projectId` 的会话，不能把不同 `cwd` 的内容合并为一个项目。

服务只监听 loopback。CORS 仅允许 `http://localhost:3000`、`http://127.0.0.1:3000` 与 `http://[::1]:3000`；所有 POST 同时校验 `confirmed: true` 与 `X-TracePilot-Consent: 1`。该请求头是早期版本的内部兼容标识，Tracefold v0.1 暂不改名，以避免破坏现有 Local Companion。`scanId` / `projectId` 是不透明标识，短时路径映射仅存在内存 TTL 缓存中。健康检查、发现列表和分析结果均不返回操作系统绝对路径；分析响应也不返回完整原文。

### 浏览器手动导入

Companion 不可用、页面不在 loopback 或用户选择其他来源时，仍可授权本机对话目录、项目文件夹，选择单个文件或粘贴文本。Web UI 在浏览器内完成：

```text
Directory / files / pasted text
  → read-only directory indexing
  → exclusion and capacity preflight
  → category quotas and cross-module selection
  → bounded head / tail sampling
  → explicit read confirmation
  → format detection
  → message normalization
  → deterministic pending clues
  → optional bounded AI overview
  → session draft
  → dynamic workspace: overview / next steps / history / sources
```

当前已经实现两种目录模式：

- 本机对话目录：索引 JSON / JSONL，对大型记录优先读取最近部分。
- 个人项目：用户直接选择项目根目录，无需压缩；最多索引 25,000 项并纳入 600 个文件。README、文档、源码、测试和配置使用独立配额，跨 package 轮询选择。大型文档读取头尾片段，代码读取头部结构片段，总正文预算 64 MiB。

支持目录句柄的浏览器使用只读 `showDirectoryPicker()`；其他浏览器降级为 `webkitdirectory`。索引完成后必须由用户再次确认，系统才读取允许的文本正文。这是自动发现不可用时的明确降级路径，不是自动扫描的一部分。完整安全边界见 [本地目录导入与隐私边界](LOCAL_IMPORT.md)。

当前同时支持 ChatGPT、Claude、通用消息 JSON、JSONL、Markdown、TXT、CSV 和 HTML 文本。解析器版本为 `local-rules-v1`，默认不调用大模型。

只保存计数、脱敏短摘录、所选目录名、仓库内相对路径和图谱投影；完整原文、`File` 对象和目录句柄不写入 `sessionStorage`。规则输出统一称为“待确认线索”：关键词命中只表示原文出现过相关表达，不能直接证明方向仍然有效、问题仍未修复、事项尚未完成或某条路线确已停止。

### 可选 AI 深度整理

AI 深度整理是本地规则之后的可选增强，不是导入和导出的必经步骤：

```text
ImportedProjectAnalysis
  → whitelist projection
  → length/count limits
  → credential and path exclusion
  → same-origin Worker endpoint
  → server-side model credential
  → overview / themes / next steps
  → local fallback on any failure
```

模型请求只接收有界、脱敏的结构和短摘录，不接收完整项目、完整源码、文件路径、目录句柄、凭据、`File` 对象或未知附加字段。API Key、模型名称和服务地址由服务端环境管理，用户界面不提供密钥或 Token 配置项。

模型结果只补充项目概览、关键主题和有限的下一步建议。“当前方向、下一步、已知问题、已停止方向”四类待确认线索仍来自 `local-rules-v1`，模型输出不构成产物事实、测试验证或人工确认。请求失败、超时或返回非法结构时，系统保留已经完成的本地分析并继续进入工作台与导出流程。

这条链路不执行 AST、调用关系、运行行为或实现质量分析，也不生成真实依赖图。

### 动态项目线索筛选与交接

动态导入项目围绕真实导入结果形成一条可检查的工作流：

- 从对话、文档和项目文件中抽取带来源的待确认线索；
- 在项目流程图和四个工作台视图中检查线索与来源的明确关联；
- 按需纳入、排除或恢复下一步，避免要求用户逐条审批后才能继续；
- 把当前方向、下一步、历史问题、停止方向和来源索引导出为 Obsidian Vault 或 Agent Handoff。

筛选状态只决定线索是否进入交接清单，不改变它的事实成熟度。系统不会把自动识别结果伪装成已完成人工确认、发布或运行验证；导出内容继续保留“待确认线索、待人工确认”的边界。

## 2. 当前领域边界

动态工作台以用户任务而不是解析器类别组织信息：

- **概览**：展示项目主题、当前方向与总体状态。
- **下一步**：展示可继续推进的行动线索；这是交给下一位人或 AI 的交接清单，不是要求用户逐条处理后才能导出的审批队列。
- **历史脉络**：展示已知问题、已停止方向与方向变化。
- **来源**：展示文件、会话与脱敏短摘录，支持回到证据上下文。

面向用户的项目对象统一为“当前方向、下一步、已知问题、已停止方向”。动态导入中，每个对象在人工确认前都携带“自动识别 · 待你确认”的证据成熟度，不得因分类名称而被当作已成立的事实。

下一步的“是否进入交接”与“是否已经验证”是两条独立状态轴。未处理项默认进入交接清单，但仍保持 `pending / unverified`；`kept` 只表示用户明确要求纳入，不能提升事实成熟度；`ignored` 表示从行动清单排除，但不得删除原始线索或审计状态。用户可以单项操作，也可以批量纳入、排除或恢复默认策略。

系统必须区分：

- 来源陈述：某人在某时这样说过。
- 待确认线索：文本命中特定表达并被暂时分类，等待用户核对来源。
- 产物事实：某版本存在文件、代码或报告。
- 测试验证：指定版本在指定条件下得到结果。
- 人工确认：用户明确采用、修改或拒绝一条线索。
- AI 推断：模型生成的解释，只能进入待审区。

任务状态、事实成熟度、生命周期、人工治理和风险不能复用同一个字段。找不到证据时应保持 `unknown / pending`，不能生成看似合理的事实。

## 3. 当前会话状态

```text
idle
→ confirm
→ discovering
→ discovered
→ analyzing
→ ready
→ scope_confirmed
→ graph_draft
```

浏览器手动目录导入保留独立子状态：

```text
idle → scanning → indexed → reading → parsing → ready
```

动态项目的线索筛选状态为：

```text
pending / 未处理
  ├─ kept / 明确纳入交接
  └─ ignored / 从行动清单排除
```

当前状态保存在浏览器 `sessionStorage`，仅用于当前浏览器会话。导入项目 URL 在该会话内可恢复；会话失效后需要重新导入。

动态项目通过两个字段表达交接策略：

```text
findingDispositions[findingId] = "kept" | "ignored"  # 缺省表示未处理
includeUnreviewedNextSteps = true                     # 默认值，可在下一步页或导出页关闭
```

当 `includeUnreviewedNextSteps` 为 `true` 时，缺省状态的下一步和 `kept` 条目进入交接清单；`ignored` 条目始终不进入。关闭该策略后，只有 `kept` 条目进入交接清单。批量“恢复默认”会移除对应条目的显式 disposition，而不是伪造人工确认。

## 4. 动态项目导出

导出构建器基于当前项目的 `ImportedProjectAnalysis` 和当前浏览器会话中的筛选状态构建交接内容：

```text
ImportedProjectAnalysis
  → whitelist projection
  → credential/path redaction
  → handoff inclusion projection
  → classification pages
  → per-file SHA-256
  → Agent ZIP or Obsidian ZIP
```

导出保留：

- 项目名称、解析器版本和生成时间；
- 当前方向、下一步、已知问题和已停止方向四类待确认线索；
- 每条线索最长 240 字的二次脱敏摘录；
- 模块候选与来源索引；
- 路径脱敏后的不透明 `SRC-xxx` 身份；同名文件不会因此被合并；
- 文件数量、字节数和 SHA-256；
- 下一步的交接策略、纳入数量和排除数量；
- 每条线索的 `include_in_handoff` 字段，使排除项不进入行动清单但仍保留机器可读审计记录；
- “待人工确认”的证据边界；如存在 AI 概览，也不把它提升为事实或人工确认。

导出明确排除或尽力移除：

- 完整对话原文和未知附加字段；
- 规则可识别的 Token、JWT、Basic/Bearer 凭据、私钥、连接串密码和本机绝对路径；
- 来自当前 `projectId` 之外的项目数据、预置指标或无来源占位值；
- 尚未发生的人工审核、发布或事实确认。

凭据与路径脱敏属于多层、尽力而为的安全措施，不应被理解为完备的秘密扫描器。导出页和项目状态均要求下载后在外发或提交 GitHub 前再次人工复核。

Agent Handoff 提供下一位 AI 可读取的项目草稿、四类待确认线索和来源索引。其中行动清单只列出 `include_in_handoff: true` 的下一步；被排除项仍存在于 `PROJECT_STATE.json`。Obsidian Vault 在此基础上增加 WikiLinks、模块与线索页面、`.obsidian` 图谱设置，以及列出实际文件数量、大小和哈希的 `.tracepilot/manifest.json`；所有线索页面仍可承担审计用途，不会因为从首页行动清单排除而被物理删除。

`.tracepilot/` 目录与既有 schema 标识同样属于导出格式的兼容层。Tracefold v0.1 保留这些机器可读名称，使已导出的 Vault、测试和下游工具仍可读取；未来若迁移，将通过显式 schema 版本完成，而不是静默改名。

工作台与导出页都使用当前路由的 `projectId`。导出流程始终保持当前项目上下文，不会写入其他项目 ID，也不会在选择格式、返回地图或下载时切换项目。

## 5. 关系图投影

动态图谱只绘制当前数据能够证明的关系：

```text
来源
  → 会话结构
  → 待确认线索（当前方向 / 下一步 / 已知问题 / 已停止方向）
  → 人工审核
```

在没有同消息、同会话或时间证据前，不绘制“已知问题导致某个下一步”“当前方向替代某个已停止方向”等因果边。节点状态在人工确认前保持 `pending`。

开启 AI 深度整理后，关键主题可以作为概览或显示标签使用，但不会凭空增加依赖边、调用边或因果边。关系图仍是受限来源、结构与待确认线索的可视化投影，不是真实代码依赖图。

## 6. 当前 Local Companion 边界

当前 Companion 是一次性、只读的会话发现服务：

```text
Next.js Web UI
       │ localhost HTTP
       ▼
Local Companion
       ├─ Claude Code discovery adapter
       ├─ Codex discovery adapter
       ├─ cwd project grouping
       ├─ bounded session reads
       ├─ deterministic parsing + redaction
       └─ in-memory TTL scan cache
```

它当前没有文件写入、全盘监听、SQLite、后台增量索引、Git/数据库适配器、SSE 或远端同步。Web UI 只会在自身运行于 loopback 时尝试连接。

## 7. 目标产品架构（未实现）

未来可在同一安全边界内扩展 Git、数据库、超大项目以及浏览器不能安全处理的来源：

```text
Local Companion
  ├─ 来源预检与脱敏
  ├─ 文件、Git、数据库适配器
  ├─ 待确认线索与证据链接
  ├─ 人工审核与版本冲突控制
  └─ Snapshot / Obsidian / Handoff 导出
         │
         └─ SQLite WAL + 本地对象库
```

目标领域链路：

```text
SourceArtifactRevision
  → SourceSpan
  → AtomicClaim（待确认线索）
  → EvidenceLink
  → ReviewEvent
  → ObjectVersion
  → ProjectSnapshot
```

目标 API 可能包括：

```text
POST /api/v1/projects
POST /api/v1/projects/{id}/imports
PUT  /api/v1/imports/{id}/scope
POST /api/v1/imports/{id}/runs
GET  /api/v1/runs/{id}/events
GET  /api/v1/projects/{id}/review-items
POST /api/v1/review-items/{id}/resolutions
POST /api/v1/snapshots/{id}/publish
POST /api/v1/snapshots/{id}/exports
```

这些项目领域 API、SQLite 持久化、增量索引与远端同步不包含在当前实现中；`/v1/health`、`/v1/discover` 和 `/v1/analyze` 是独立的本机 Companion 接口。

## 8. 实施顺序

1. 已完成浏览器端多格式对话读取和待确认线索抽取。
2. 已完成只读本机对话目录和项目文件夹的“先索引、后确认读取”流程。
3. 已完成目录硬排除、容量限制、常见凭据与用户绝对路径脱敏。
4. 已完成动态项目的“概览、下一步、历史脉络、来源”四视图与关系图。
5. 已完成动态项目的线索筛选、默认纳入、批量排除与来源回溯。
6. 已完成动态项目的 Agent Handoff 与 Obsidian Vault 导出，并保持待确认状态与隐私边界。
7. 下一步为动态项目增加逐条人工确认和决策回放。
8. 已增加 Local Companion 的默认 Claude Code / Codex 会话自动发现、按工作目录分组和一次确认流程。
9. 下一步扩展 Git、数据库和超大项目适配器，并引入追加式项目对象。
10. 已接入可选 AI 深度整理：只发送有界、脱敏投影并生成概览、主题和下一步建议；失败时回退本地结果，模型不能直接发布 canonical 项目状态。
