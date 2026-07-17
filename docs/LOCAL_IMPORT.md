# Tracefold 本地目录导入与隐私边界

本文描述 Tracefold v0.1 当前已经实现的两条本机读取链路：

- 自动发现：本地 Companion 在一次明确授权后发现 Claude Code 与 Codex 项目。
- 手动导入：浏览器读取用户选择的对话目录、个人项目根目录、单个文件或粘贴文本。

两条链路都先在本地运行确定性规则，并把规则命中统一作为“待确认线索”，而不是项目事实。默认模式不会把原始正文发送到远端服务。只有用户主动开启“AI 深度整理”时，应用才会把有界、脱敏的结构和短摘录发送给服务端模型；完整项目、完整源码、文件路径和凭据不会进入模型请求。Companion 只服务于本机 Web UI，不是后台常驻索引器，也不会在没有用户确认时扫描。

## 1. Local Companion 自动发现

### 一次确认

用户点击“本机对话”后，Tracefold 先显示授权说明。只有点击“确认并扫描”才会请求自动发现：

```text
打开“本机对话”
  → 展示扫描范围
  → 用户确认一次
  → 发现 Claude Code / Codex 项目
  → 展示项目列表
  → 用户选择一个项目
  → 只分析该项目
```

选择项目不是第二次文件系统授权。它只是从已经授权的短时发现结果中选择分析对象；本次页面会话内只确认一次，刷新页面或重启本地服务后重新授权。

### 默认发现范围

Companion 只检查当前用户目录下的三个默认位置：

```text
%USERPROFILE%\.claude\projects
%USERPROFILE%\.codex\sessions
%USERPROFILE%\.codex\archived_sessions
```

不存在或不可读的目录会被跳过。自动发现不会遍历整个用户目录、磁盘根目录、Downloads 或任意项目文件夹。

Claude Code 的会话按项目目录分组；Codex 会话按记录中的 `cwd` 分组。相同工作目录的会话可以归为一个项目，不同工作目录不能混合。来自 Claude Code 与 Codex 的同一项目可以在一个项目候选中标记为多来源。

### 两阶段接口

```text
POST /v1/discover
  → scanId
  → projects[]: id、title、sources、sessionCount、latestAt

POST /v1/analyze
  ← scanId + projectId（取自 projects[].id）
  → 脱敏后的 ImportedProjectAnalysis
```

- `scanId` 和 `projectId` 是不透明标识，不是绝对路径、编码路径或可逆的目录别名。
- 发现列表不返回 `cwd`、用户目录、会话文件路径或原始正文。
- 分析只读取所选 `projectId` 对应的会话，不会把扫描结果中的其他项目混入。
- 发现结果只保存在内存中的短时 TTL 缓存；过期、服务重启或未知标识都会要求重新发现。
- `/v1/health` 只返回服务状态和可用来源类型，不返回默认目录、已发现路径或用户信息。

### Loopback、CORS 与授权校验

Companion 只监听 loopback，不接受局域网或公网连接。浏览器跨域来源严格限制为：

```text
http://localhost:3000
http://127.0.0.1:3000
http://[::1]:3000
```

其他主机、其他端口、`null` Origin 和通配 Origin 都不会获得访问权限。`POST /v1/discover` 与 `POST /v1/analyze` 同时要求：

```http
X-TracePilot-Consent: 1
Content-Type: application/json
```

`X-TracePilot-Consent` 是早期版本已经使用的内部协议标识。Tracefold v0.1 为兼容现有 Local Companion 暂时保留该名称；它不是当前公开产品名，也不表示会把内容上传到远端。

```json
{
  "confirmed": true
}
```

`/v1/analyze` 还要求有效的 `scanId` 和 `projectId`。缺少请求头、`confirmed` 不为 `true`、来源不被允许或缓存已失效时，服务拒绝请求。

## 2. 浏览器手动授权与读取顺序

目录权限只能在用户点击“打开目录选择器”或“选择项目目录”后请求。支持的浏览器使用：

```ts
showDirectoryPicker({
  mode: "read",
})
```

Tracefold 不请求写权限，也不会创建、修改或删除所选目录中的文件。

导入个人项目时，直接选择包含 README、`package.json`、`src` 等内容的项目根目录即可，无需先制作 ZIP 或上传压缩包。浏览器只读索引所选根目录，并应用排除规则、文件数量上限和读取预算；目录句柄不会被发送给服务端。

完整流程为：

```text
用户选择目录
  → 索引目录项
  → 路径与类型过滤
  → 计算候选文件数量和大小
  → 展示预检结果
  → 用户确认“读取并解析”
  → 读取允许的文本
  → 凭据与绝对路径脱敏
  → 待确认线索和动态工作台
```

索引阶段会取得允许文件的名称、相对路径、大小和修改时间，用于排序与容量判断；在用户确认前不会调用 `File.text()` 读取正文。

解析完成后，动态工作台使用四个视图组织结果：

- **概览**：项目主题、当前方向和总体状态。
- **下一步**：可继续推进的行动线索，也是导出后交给下一位人或 AI 的交接清单；它不是必须逐条审批才能继续的队列。
- **历史脉络**：已知问题、已停止方向与方向变化。
- **来源**：文件、会话和脱敏短摘录。

“当前方向、下一步、已知问题、已停止方向”是面向用户的四类对象。对于动态导入，关键词命中只能把相关文本初步归入某一类；在用户核对“来源”之前，每条结果都保持“自动识别 · 待你确认”状态。

为了让用户可以直接继续工作，未处理的下一步默认纳入 Agent Handoff 和 Obsidian 导出，但仍保持“自动识别 / 未验证”，不会因为进入交接清单而成为项目事实。用户可以单项排除误判、已完成或已失效的条目，也可以批量纳入、排除或恢复默认；被排除项不会出现在行动清单中，但机器可读项目状态仍通过 `include_in_handoff: false` 保留审计记录。默认纳入策略可以在“下一步”页和导出页关闭；关闭后只有用户明确纳入的下一步进入交接清单。

## 3. 浏览器兼容与降级

`showDirectoryPicker()` 需要安全上下文和直接用户操作，目前仍不是所有主流浏览器都支持。Tracefold 的降级顺序是：

```text
showDirectoryPicker({ mode: "read" })
  → <input type="file" webkitdirectory multiple>
  → 单文件、多文件或粘贴文本
```

- Chrome、Edge 等支持 File System Access API 的浏览器优先使用只读目录句柄。
- 不支持目录句柄或页面不在安全上下文时，使用 `webkitdirectory`。
- `chatgpt.site` 云端版不能代替用户扫描本机默认目录，但可以通过文件选择器直接读取 `.json` 或 `.jsonl`；正文仍只在当前浏览器标签页中处理。
- 如果嵌入式浏览器暴露了目录 API、但权限策略阻止调用，可以点击“兼容模式”直接使用 `webkitdirectory`。
- `webkitdirectory` 会先由浏览器生成所选层级中的 `FileList`，因此不应选择包含大量依赖和数据的上级目录。
- 用户取消选择或拒绝权限时，Tracefold 不会保留任何目录访问能力。
- 浏览器可能自行记住目录选择器上次打开的位置；Tracefold 不会把目录句柄保存到 `sessionStorage` 或 IndexedDB。

参考：

- [MDN：showDirectoryPicker()](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker)
- [MDN：webkitdirectory](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/webkitdirectory)

## 4. 不要选择的目录

请只选择具体的项目子目录或对话目录，不要选择：

- Windows 磁盘根目录；
- macOS / Linux 文件系统根目录；
- 整个用户目录或 Home；
- 整个 Downloads；
- 浏览器配置目录；
- 同时包含多个无关项目、数据集或备份的上级目录。

如果需要读取 `.claude`、`.codex` 等 Agent 数据，请选择其中具体的项目会话目录，不要选择整个用户目录。Tracefold 在项目扫描中会默认排除这些隐藏目录，但允许用户把目标会话目录本身作为扫描根目录。

## 5. 硬排除规则

硬排除优先于扩展名支持。即使文件是 JSON、TXT 或代码文件，只要命中以下规则，也不会读取正文。

### 版本控制、依赖、构建与缓存

```text
.git  .hg  .svn
node_modules  bower_components  vendor
.next  .nuxt  .output  .svelte-kit
dist  build  out  target  coverage
.cache  .parcel-cache  .turbo  .vite
.wrangler  .vercel
.venv  venv  env  site-packages
__pycache__  .tox  .pytest_cache  .mypy_cache  .ruff_cache
.pnpm-store  .yarn
```

### 账户、工具状态和高风险目录

```text
.ssh  .aws  .azure  .gcloud  .kube  .docker
.claude  .codex  .cursor  .obsidian
.idea  .vscode
tmp  temp  logs
checkpoints  models  datasets  data
```

本机对话模式还会排除附件、缓存、Telemetry、插件、Shell 快照、进程状态、SQLite 和沙箱凭据等噪声目录。

`data`、`datasets`、`models` 与 `checkpoints` 只在项目根层级按重型产物目录排除；`src/data`、`app/models` 等代码模块仍会进入结构索引。

### 凭据、数据库和机械产物

```text
.env  .env.*  .dev.vars*
.npmrc  .pypirc  .netrc  .git-credentials
auth.json  credentials.json  service-account.json
id_rsa*  id_ed25519*  authorized_keys
*.pem  *.key  *.p12  *.pfx  *.keystore  *.jks
*.db  *.sqlite  *.sqlite3
package-lock.json  pnpm-lock.yaml  yarn.lock
bun.lock*  poetry.lock  cargo.lock  uv.lock
```

`credentials.*`、`secrets.*`、`tokens.*` 等常见配置文件名也会被排除。名称判断只针对配置和数据文件，不会因为源代码中出现 `token` 一词就排除整个源文件。

## 6. 支持范围与容量限制

### 本机对话目录

- 读取 JSON 和 JSONL。
- 最多选择 8 个候选文件。
- 单个大型对话最多读取最近 8 MiB。
- 所有对话合计最多读取 16 MiB。
- 候选按修改时间从新到旧排序。

### Companion 自动发现

- 最多枚举 25,000 个目录项和最新 2,000 个会话文件。
- 最多返回最近 100 个项目。
- 发现阶段每个会话只读取最多 64 KiB 的头部，用于取得 `cwd` 并完成项目分组。
- 选择项目后最多分析其最近 8 个会话文件。
- 单文件最多读取尾部 8 MiB，总读取量最多 16 MiB。
- `scanId` 与项目映射只缓存 10 分钟；接口会返回剩余有效期。

### 项目文件夹

- 支持常见文档、代码、测试和文本配置，例如 Markdown、TXT、JSON、JSONL、CSV、HTML、YAML、TOML、Python、JavaScript、TypeScript、Go、Rust、Java、SQL、Shell、Proto、GraphQL、Gradle，以及 Dockerfile、Makefile 和 CMakeLists.txt。
- 最多索引 25,000 个目录项，并按结构优先级纳入 600 个文件。
- 大型 Markdown、TXT、JSON 和 JSONL 文档最多读取 2 MiB，保留头部与尾部；JSONL 的省略标记保持为合法记录。
- 代码、测试及其他 artifact 文件最多读取头部 128 KiB，用于模块与符号结构采样，不参与当前方向、下一步、已知问题和已停止方向的规则命中。
- 总读取预算为 64 MiB。
- README、文档、源码、测试、配置和其他文本分别保留类别配额；monorepo 的不同 package 会轮询纳入，避免单一目录占满预算。
- 预检会区分片段采样、按安全或类型跳过、超出容量预算和达到索引上限。

这是项目结构采样，不代表整个仓库已经完成代码语义分析。达到索引上限时，应选择更具体的项目子目录重新导入。

### 单文件与粘贴

- 直接选择或拖入最多 40 个文件，预计读取正文总量最多 128 MiB。
- 完整 JSON、Markdown、TXT、CSV 和 HTML 单文件最多 64 MiB。
- Codex / Claude JSONL 不限制原文件体积；超过 64 MiB 时只读取最近 64 MiB，并从下一条完整 JSONL 记录开始解析。
- 粘贴文本最多 8 MiB；更大的记录应改用文件或目录导入。

### 全局解析上限

- 手动目录最多访问 25,000 个目录项。
- 最深递归 20 层。
- 最多解析 20,000 条消息。
- JSON 最多展开 100,000 个对象节点。
- JSONL 单行最大 256 KiB。
- 单条消息最多保留 12,000 个字符。
- 每类最多保留 12 条待确认线索，模块候选最多保留 16 个。

达到目录项上限时，界面会明确显示“结果可能不完整”。达到文件数量或容量限制的文件会计入“已跳过”，不会被静默当作已经分析。

Companion 自动分析复用同一类消息、JSON 节点、JSONL 行和摘录上限。服务响应只包含计数、格式标签、模块、脱敏短摘录和来源标签，不包含完整会话原文。

## 7. 脱敏

文本进入规则解析前会对以下内容做尽力脱敏：

- OpenAI、GitHub 等常见 Token 形式；
- AWS Access Key ID；
- JWT；
- `Authorization: Bearer` 凭据；
- `api_key`、`access_token`、`secret`、`password` 等赋值；
- PEM 私钥块；
- Windows、macOS 和 Linux 用户绝对路径。

脱敏后的值会显示为 `[已脱敏凭据]`、`[已脱敏 JWT]`、`[已脱敏私钥]` 或用户目录占位符。

这些规则用于减少意外暴露，不能替代专业的凭据扫描。用户仍应在确认预检范围前检查所选目录。

## 8. 路径与会话保存

- 目录句柄模式由应用自行构造仓库内相对路径。
- `webkitdirectory` 模式会移除所选根目录这一层，只保留其内部相对路径。
- 带 NUL、盘符、UNC 前缀或 `..` 段的异常路径会被拒绝。
- 路径会统一为 `/` 并做 Unicode NFC 规范化。
- 应用不会取得或保存操作系统绝对路径。
- Companion 在扫描时需要在进程内使用真实路径，但绝对路径不会进入 HTTP 响应、`scanId`、`projectId`、日志健康信息或浏览器会话状态。
- Companion 的路径映射只存在于短时内存缓存，缓存过期或进程退出后失效。
- `sessionStorage` 会保存解析计数、脱敏短摘录、所选目录名和相对路径，用于当前会话内恢复动态工作台。
- 完整原文、`File` 对象和目录句柄不会写入 `sessionStorage`。
- 点击“重新导入”会清除当前 Demo Session。

目录名和相对路径本身仍可能包含项目、客户或个人信息。在截图、录屏、导出或提交 GitHub Issue 前，应先检查并遮盖这些信息。

## 9. 网络与 LLM 边界

默认模式不调用 LLM。手动导入在浏览器中运行 `local-rules-v1`；自动发现由本机 Companion 调用同一解析边界并只返回受限、脱敏的分析结果。用户不需要配置 API Key、模型名称或 Token，模型凭据只保存在服务端环境变量中。

用户主动开启“AI 深度整理”后，浏览器从本地分析结果构建独立的白名单投影。投影有严格的数量和长度上限，只包含必要的统计、模块索引、待确认线索类型，以及已经脱敏的短摘录。它明确不包含：

- 完整对话、完整文档或完整源码；
- 操作系统绝对路径、仓库内相对路径或目录句柄；
- `File` 对象、未知附加字段或其他项目的数据；
- API Key、Token、密码、私钥等凭据。

服务端只使用这份投影生成项目概览、关键主题和有限的下一步建议。模型不会直接读取用户的项目目录，也不会把 `local-rules-v1` 的关键词命中提升为项目事实。请求超时、模型不可用、响应格式错误或其他调用失败时，界面继续使用已完成的本地结果，不阻断动态工作台和导出流程。

AI 深度整理不等于代码语义分析，也不能生成真实依赖图、调用图或因果图。目录读取授权只允许本地只读索引；只有用户主动勾选 AI 选项，才表示同意发送上述受限投影。
