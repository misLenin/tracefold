import type {
  ImportFinding,
  ImportFindingKind,
  ImportMode,
  ImportModuleCandidate,
  ImportedProjectAnalysis,
} from "./domain";

export interface ConversationSourceInput {
  name: string;
  text: string;
  size: number;
  type?: string;
  analysisKind?: "conversation" | "document" | "artifact";
}

export interface ImportAnalysisOptions {
  mode?: ImportMode;
  rootName?: string;
  excludedFiles?: number;
  excludedDirectories?: number;
  truncatedFiles?: number;
  warnings?: string[];
}

interface ParsedMessage {
  role: ImportFinding["role"];
  text: string;
  source: string;
}

interface ParsedSource {
  messages: ParsedMessage[];
  conversationCount: number;
  titles: string[];
  headings: string[];
  format: string;
  warnings: string[];
}

const MAX_FINDINGS_PER_KIND = 12;
const MAX_MODULES = 16;
const MAX_MESSAGE_LENGTH = 12_000;
const MAX_MESSAGES = 20_000;
const MAX_JSON_NODES = 100_000;
const MAX_JSONL_LINE_LENGTH = 256 * 1024;

const FINDING_PATTERNS: Record<ImportFindingKind, RegExp[]> = {
  decision: [
    /(?:决定|确认|采用|改为|改成|保留|最终选择|统一使用|同意|批准)/iu,
    /\b(?:decided|decision|confirmed|approved|agreed|selected|we will use|switch(?:ed)? to)\b/iu,
  ],
  open_loop: [
    /(?:未完成|尚未|待办|待确认|下一步|还需要|仍需|阻塞|没有闭环|稍后处理)/iu,
    /\b(?:todo|fixme|pending|next step|remaining|blocked|not finished|still need)\b/iu,
  ],
  abandoned: [
    /(?:放弃|取消|不再做|不做了|暂停|搁置|废弃|推迟|暂不处理)/iu,
    /\b(?:abandon(?:ed)?|cancel(?:led|ed)?|dropped|deferred|won't pursue|no longer)\b/iu,
  ],
  error: [
    /(?:错误|失败|报错|异常|崩溃|不可用|没有生效|无法运行)/iu,
    /\b(?:error|failed|failure|exception|traceback|bug|crash(?:ed)?|did not work)\b/iu,
  ],
};

function normalizeWhitespace(value: string) {
  return value
    .replace(/\u0000/g, "")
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
    .replace(/[a-z]:\\Users\\[^\\\s]+\\/giu, "%USERPROFILE%\\")
    .replace(/\/(?:Users|home)\/[^/\s]+\//gu, "~/")
    .replace(/\r\n?/g, "\n")
    .replace(/[\t ]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripMarkup(value: string) {
  return normalizeWhitespace(value)
    .replace(/^#{1,6}\s+/u, "")
    .replace(/^[>*+-]\s+/u, "")
    .replace(/`{1,3}/g, "")
    .replace(/\[(.*?)\]\([^)]*\)/g, "$1")
    .trim();
}

function shorten(value: string, maximum: number) {
  const clean = stripMarkup(value);
  return clean.length <= maximum ? clean : `${clean.slice(0, maximum - 1).trim()}…`;
}

function normalizeRole(value: unknown): ParsedMessage["role"] {
  const role = String(value ?? "").toLowerCase();
  if (/user|human|you|用户|人类/.test(role)) return "human";
  if (/assistant|claude|chatgpt|ai|助手|模型/.test(role)) return "assistant";
  if (/system|developer|tool|系统|工具/.test(role)) return "system";
  return "unknown";
}

function contentToText(value: unknown, depth = 0): string {
  if (depth > 4 || value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.map((item) => contentToText(item, depth + 1)).filter(Boolean).join("\n");
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const contentType = String(record.type ?? "").toLowerCase();
    if (/^(?:tool_use|tool_result|function_call|function_call_output|reasoning|image|audio|file)$/u.test(contentType)) {
      return "";
    }
    if (/^(?:text|input_text|output_text)$/u.test(contentType) && typeof record.text === "string") {
      return record.text;
    }
    for (const key of ["parts", "text", "content", "value", "message"]) {
      if (record[key] != null) {
        const text = contentToText(record[key], depth + 1);
        if (text) return text;
      }
    }
  }
  return "";
}

function isConversationContainer(record: Record<string, unknown>) {
  return Boolean(
    record.mapping
    || Array.isArray(record.chat_messages)
    || Array.isArray(record.messages)
    || Array.isArray(record.conversation),
  );
}

function parseJsonSource(source: ConversationSourceInput): ParsedSource | null {
  let value: unknown;
  try {
    value = JSON.parse(source.text);
  } catch {
    return null;
  }

  const messages: ParsedMessage[] = [];
  const titles: string[] = [];
  const seenMessages = new Set<string>();
  const seenObjects = new WeakSet<object>();
  let conversationCount = 0;
  let visitedNodes = 0;
  let sawCodex = false;
  const warnings: string[] = [];

  function pushMessage(roleValue: unknown, textValue: unknown) {
    const role = normalizeRole(roleValue);
    if (role !== "human" && role !== "assistant") return;
    const clean = normalizeWhitespace(contentToText(textValue)).slice(0, MAX_MESSAGE_LENGTH);
    const key = `${role}|${clean}`;
    if (clean.length <= 1 || seenMessages.has(key) || messages.length >= MAX_MESSAGES) return;
    seenMessages.add(key);
    messages.push({ role, text: clean, source: source.name });
  }

  function walk(current: unknown, depth = 0) {
    if (depth > 18 || current == null || messages.length >= MAX_MESSAGES) return;
    visitedNodes += 1;
    if (visitedNodes > MAX_JSON_NODES) return;
    if (Array.isArray(current)) {
      current.forEach((item) => walk(item, depth + 1));
      return;
    }
    if (typeof current !== "object") return;
    if (seenObjects.has(current)) return;
    seenObjects.add(current);

    const record = current as Record<string, unknown>;
    const payload = record.payload && typeof record.payload === "object"
      ? record.payload as Record<string, unknown>
      : undefined;
    if (record.type === "session_meta" && payload) {
      sawCodex = true;
      conversationCount += 1;
      if (typeof payload.thread_name === "string") titles.push(shorten(payload.thread_name, 60));
    } else if (record.type === "response_item" && payload?.type === "message") {
      sawCodex = true;
      pushMessage(payload.role, payload.content);
    } else if (record.type === "event_msg" && payload) {
      const eventType = String(payload.type ?? "");
      if (eventType === "user_message" || eventType === "agent_message") {
        sawCodex = true;
        pushMessage(eventType === "user_message" ? "user" : "assistant", payload.message ?? payload.text);
      }
    }
    if (isConversationContainer(record)) conversationCount += 1;
    if (typeof record.title === "string" && record.title.trim()) {
      titles.push(shorten(record.title, 60));
    }

    const roleValue = record.role ?? record.sender ?? record.author;
    const role = normalizeRole(
      typeof roleValue === "object" && roleValue !== null
        ? (roleValue as Record<string, unknown>).role ?? (roleValue as Record<string, unknown>).name
        : roleValue,
    );
    const messageText = contentToText(record.text ?? record.content ?? record.parts);
    if (messageText && (role !== "unknown" || record.sender || record.author || record.role)) {
      const clean = normalizeWhitespace(messageText).slice(0, MAX_MESSAGE_LENGTH);
      const key = `${role}|${clean}`;
      if (clean.length > 1 && !seenMessages.has(key)) {
        seenMessages.add(key);
        messages.push({ role, text: clean, source: source.name });
      }
    }

    Object.values(record).forEach((item) => walk(item, depth + 1));
  }

  walk(value);
  if (visitedNodes > MAX_JSON_NODES) warnings.push("JSON 结构过大，已停止继续展开");
  if (messages.length >= MAX_MESSAGES) warnings.push("消息数量达到 20,000 条上限");
  if (conversationCount === 0 && messages.length > 0) conversationCount = 1;

  return {
    messages,
    conversationCount,
    titles: [...new Set(titles)],
    headings: [],
    format: sawCodex ? "Codex JSON" : "JSON",
    warnings,
  };
}

function parseJsonLines(source: ConversationSourceInput): ParsedSource | null {
  if (!/\.jsonl$/iu.test(source.name)) return null;
  const messages: ParsedMessage[] = [];
  const titles: string[] = [];
  const sessionIds = new Set<string>();
  const seenMessages = new Set<string>();
  const warnings: string[] = [];
  let malformedLines = 0;
  let oversizedLines = 0;
  let sawClaude = false;
  let sawCodex = false;

  function pushMessage(roleValue: unknown, textValue: unknown) {
    const role = normalizeRole(roleValue);
    if (role !== "human" && role !== "assistant") return;
    const clean = normalizeWhitespace(contentToText(textValue)).slice(0, MAX_MESSAGE_LENGTH);
    if (!clean) return;
    const key = `${role}|${clean}`;
    if (seenMessages.has(key) || messages.length >= MAX_MESSAGES) return;
    seenMessages.add(key);
    messages.push({ role, text: clean, source: source.name });
  }

  for (const rawLine of source.text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.length > MAX_JSONL_LINE_LENGTH) {
      oversizedLines += 1;
      continue;
    }
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      malformedLines += 1;
      continue;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    const payload = record.payload && typeof record.payload === "object"
      ? record.payload as Record<string, unknown>
      : undefined;

    if (record.type === "session_meta" && payload) {
      sawCodex = true;
      if (typeof payload.id === "string") sessionIds.add(payload.id);
      if (typeof payload.thread_name === "string") titles.push(shorten(payload.thread_name, 60));
      continue;
    }
    if (record.type === "response_item" && payload?.type === "message") {
      sawCodex = true;
      pushMessage(payload.role, payload.content);
      continue;
    }
    if (record.type === "event_msg" && payload) {
      const eventType = String(payload.type ?? "");
      if (eventType === "user_message" || eventType === "agent_message") {
        sawCodex = true;
        pushMessage(eventType === "user_message" ? "user" : "assistant", payload.message ?? payload.text);
      }
      continue;
    }

    if (record.type === "user" || record.type === "assistant") {
      const message = record.message && typeof record.message === "object"
        ? record.message as Record<string, unknown>
        : record;
      sawClaude = true;
      if (typeof record.sessionId === "string") sessionIds.add(record.sessionId);
      pushMessage(message.role ?? record.type, message.content ?? message.text);
      continue;
    }

    if (typeof record.title === "string") titles.push(shorten(record.title, 60));
    if (typeof record.sessionId === "string") sessionIds.add(record.sessionId);
    if (record.role || record.sender || record.author) {
      pushMessage(
        record.role ?? record.sender ?? (record.author as Record<string, unknown> | undefined)?.role,
        record.content ?? record.text ?? record.message,
      );
    }
  }

  if (malformedLines > 0) warnings.push(`${malformedLines} 行 JSONL 无法解析，已跳过`);
  if (oversizedLines > 0) warnings.push(`${oversizedLines} 行 JSONL 超过 256 KiB，已跳过`);
  if (messages.length >= MAX_MESSAGES) warnings.push("消息数量达到 20,000 条上限");
  const format = sawCodex && sawClaude ? "Codex / Claude JSONL" : sawCodex ? "Codex JSONL" : sawClaude ? "Claude JSONL" : "JSONL";
  return {
    messages,
    conversationCount: sessionIds.size || (messages.length > 0 ? 1 : 0),
    titles: [...new Set(titles)],
    headings: [],
    format,
    warnings,
  };
}

function parsePlainText(source: ConversationSourceInput): ParsedSource {
  const text = normalizeWhitespace(source.text);
  const headings = [...text.matchAll(/^#{1,4}\s+(.{2,80})$/gmu)].map((match) => shorten(match[1], 60));
  const roleLine = /^(用户|人类|User|Human|You|助手|Assistant|Claude|ChatGPT|AI|系统|System)\s*[:：]\s*(.*)$/iu;
  const messages: ParsedMessage[] = [];
  let current: ParsedMessage | null = null;
  let foundRoleMarker = false;

  for (const line of text.split("\n")) {
    const match = line.match(roleLine);
    if (match) {
      foundRoleMarker = true;
      if (current?.text.trim()) messages.push({ ...current, text: normalizeWhitespace(current.text) });
      current = {
        role: normalizeRole(match[1]),
        text: match[2] ?? "",
        source: source.name,
      };
      continue;
    }
    if (current) current.text += `${current.text ? "\n" : ""}${line}`;
  }
  if (current?.text.trim()) messages.push({ ...current, text: normalizeWhitespace(current.text) });

  if (messages.length === 0) {
    text
      .split(/\n\s*\n/gu)
      .map((paragraph) => normalizeWhitespace(paragraph))
      .filter((paragraph) => paragraph.length > 1)
      .slice(0, 400)
      .forEach((paragraph) => messages.push({ role: "unknown", text: paragraph.slice(0, MAX_MESSAGE_LENGTH), source: source.name }));
  }

  const extension = source.name.split(".").pop()?.toUpperCase();
  return {
    messages,
    conversationCount: foundRoleMarker && messages.length > 0 ? 1 : 0,
    titles: [],
    headings,
    format: extension && extension.length <= 5 ? extension : "文本",
    warnings: [],
  };
}

function parseArtifactSource(source: ConversationSourceInput): ParsedSource {
  const headings: string[] = [];
  const seen = new Set<string>();
  const patterns = [
    /\b(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|function|interface|type|enum|const)\s+([A-Za-z_$][\w$]*)/gu,
    /^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/gmu,
    /\b(?:fn|func|struct|trait)\s+([A-Za-z_]\w*)/gu,
  ];
  patterns.forEach((pattern) => {
    for (const match of source.text.matchAll(pattern)) {
      const heading = shorten(match[1] ?? "", 48);
      const key = heading.toLowerCase();
      if (!heading || seen.has(key) || headings.length >= 12) continue;
      seen.add(key);
      headings.push(heading);
    }
  });
  const extension = source.name.split(".").pop()?.toUpperCase();
  return {
    messages: [],
    conversationCount: 0,
    titles: [],
    headings,
    format: extension && extension.length <= 8 ? extension : "项目文件",
    warnings: [],
  };
}

function parseSource(source: ConversationSourceInput): ParsedSource {
  if (source.analysisKind === "artifact") return parseArtifactSource(source);
  return parseJsonLines(source) ?? parseJsonSource(source) ?? parsePlainText(source);
}

function sentenceCandidates(message: ParsedMessage) {
  return message.text
    .split(/(?<=[。！？.!?])\s*|\n+/gu)
    .map((sentence) => stripMarkup(sentence))
    .filter((sentence) => sentence.length >= 6 && sentence.length <= 420)
    .filter((sentence) => !/^(?:https?:\/\/|[{}\[\],;]+$)/u.test(sentence));
}

function matchesFinding(kind: ImportFindingKind, sentence: string) {
  if (kind === "error" && /(?:没有|未发现|不存在|无)(?:任何)?(?:错误|异常|失败)|\b(?:no errors?|without errors?)\b/iu.test(sentence)) {
    return false;
  }
  if (kind === "decision" && /(?:待确认|尚未确认|未确认|需要确认)|\b(?:pending confirmation|to be confirmed|not confirmed)\b/iu.test(sentence)) {
    return false;
  }
  if (kind === "open_loop" && /(?:待办|未完成|下一步).{0,12}(?:均|都|已经|已)(?:完成|关闭|解决)|(?:没有|不存在)(?:任何)?(?:待办|未完成项)|\b(?:no pending items?|all (?:todos?|tasks?) (?:are )?(?:done|completed))\b/iu.test(sentence)) {
    return false;
  }
  if (kind === "abandoned" && /(?:没有|并未|未曾|未)(?:放弃|取消|废弃)|\b(?:not abandoned|did not abandon|was not cancelled)\b/iu.test(sentence)) {
    return false;
  }
  return FINDING_PATTERNS[kind].some((pattern) => pattern.test(sentence));
}

function findingTitle(kind: ImportFindingKind, sentence: string) {
  const prefixes: Record<ImportFindingKind, string> = {
    decision: "决定",
    open_loop: "待办",
    abandoned: "放弃",
    error: "问题",
  };
  return `${prefixes[kind]} · ${shorten(sentence, 34)}`;
}

function extractFindings(messages: ParsedMessage[]) {
  const findings: ImportFinding[] = [];
  const seen = new Set<string>();
  const countByKind: Record<ImportFindingKind, number> = {
    decision: 0,
    open_loop: 0,
    abandoned: 0,
    error: 0,
  };

  messages.forEach((message) => {
    sentenceCandidates(message).forEach((sentence) => {
      (["decision", "open_loop", "abandoned", "error"] as const).forEach((kind) => {
        if (countByKind[kind] >= MAX_FINDINGS_PER_KIND || !matchesFinding(kind, sentence)) return;
        const key = `${kind}|${sentence.toLowerCase().slice(0, 160)}`;
        if (seen.has(key)) return;
        seen.add(key);
        countByKind[kind] += 1;
        findings.push({
          id: `${kind}-${countByKind[kind]}`,
          kind,
          title: findingTitle(kind, sentence),
          excerpt: shorten(sentence, 180),
          source: message.source,
          role: message.role,
          confidence: /(?:决定|确认|放弃|取消|未完成|待确认|错误|失败|\bdecided\b|\bconfirmed\b|\babandoned\b|\berror\b)/iu.test(sentence)
            ? "explicit"
            : "possible",
        });
      });
    });
  });

  return { findings, counts: countByKind };
}

function sourceBaseName(name: string) {
  return name.replace(/^.*[\\/]/u, "").replace(/\.[^.]+$/u, "").replace(/[_-]+/g, " ").trim();
}

function safeSourceName(name: string) {
  const normalized = name.replace(/\\/g, "/");
  if (/^[a-z]:\//iu.test(normalized) || /^\/(?:Users|home)\//u.test(normalized) || normalized.startsWith("//")) {
    return normalized.split("/").filter(Boolean).at(-1) ?? "本地文件";
  }
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length <= 2) return segments.join("/");
  return `…/${segments.slice(-2).join("/")}`;
}

function buildSourceLabels(sources: ConversationSourceInput[]) {
  const baseLabels = sources.map((source) => safeSourceName(source.name));
  const totals = new Map<string, number>();
  const occurrences = new Map<string, number>();
  baseLabels.forEach((label) => totals.set(label, (totals.get(label) ?? 0) + 1));
  return baseLabels.map((label) => {
    const total = totals.get(label) ?? 1;
    if (total === 1) return label;
    const occurrence = (occurrences.get(label) ?? 0) + 1;
    occurrences.set(label, occurrence);
    return `${label} · 同名来源 ${occurrence}/${total}`;
  });
}

function isGenericTitle(value: string) {
  return /^(?:conversation|conversations|chat|chats|export|data|message|messages|粘贴对话|对话记录|新对话)$/iu.test(value.trim());
}

function collectModules(
  parsed: ParsedSource[],
  sources: ConversationSourceInput[],
  sourceLabels: string[],
  mode: ImportMode,
) {
  const candidates: Array<{ title: string; source: string }> = [];
  parsed.forEach((item, index) => {
    [...item.titles, ...item.headings].forEach((title) => candidates.push({ title, source: sourceLabels[index] }));
  });
  if (mode === "project") {
    sources.forEach((source, index) => {
      const segments = source.name.replace(/\\/g, "/").split("/").filter(Boolean);
      segments.slice(0, -1).forEach((segment) => {
        if (!/^(?:src|app|lib|packages|features|tests?|docs?)$/iu.test(segment)) {
          candidates.push({ title: segment, source: sourceLabels[index] });
        }
      });
    });
  }
  sources.forEach((source, index) => candidates.push({ title: sourceBaseName(source.name), source: sourceLabels[index] }));

  const seen = new Set<string>();
  const modules: ImportModuleCandidate[] = [];
  candidates.forEach((candidate) => {
    const title = shorten(candidate.title, 36);
    const key = title.toLowerCase();
    if (!title || isGenericTitle(title) || seen.has(key) || modules.length >= MAX_MODULES) return;
    seen.add(key);
    modules.push({ id: `module-${modules.length + 1}`, title, source: candidate.source });
  });
  return modules;
}

function chooseProjectTitle(
  parsed: ParsedSource[],
  sources: ConversationSourceInput[],
  messages: ParsedMessage[],
  options: ImportAnalysisOptions,
) {
  if (options.rootName?.trim()) return shorten(options.rootName, 32);
  const title = parsed.flatMap((item) => [...item.titles, ...item.headings]).find((item) => item && !isGenericTitle(item));
  if (title) return shorten(title, 32);
  const sourceTitle = sources.map((source) => sourceBaseName(source.name)).find((item) => item && !isGenericTitle(item));
  if (sourceTitle) return shorten(sourceTitle, 32);
  const firstHuman = messages.find((message) => message.role === "human")?.text;
  return firstHuman ? shorten(firstHuman, 32) : "导入的对话项目";
}

export function analyzeConversationSources(
  sources: ConversationSourceInput[],
  options: ImportAnalysisOptions = {},
): ImportedProjectAnalysis {
  if (sources.length === 0) throw new Error("没有可分析的文件");
  const mode = options.mode ?? "conversation";
  const sourceLabels = buildSourceLabels(sources);
  const parsedEntries = sources.map((source, index) => {
    const parsed = parseSource(source);
    return {
      source,
      parsed: {
        ...parsed,
        messages: parsed.messages.map((message) => ({ ...message, source: sourceLabels[index] })),
      },
    };
  });
  const parsed = parsedEntries.map((entry) => entry.parsed);
  const messages = parsed.flatMap((item) => item.messages).slice(0, MAX_MESSAGES);
  if (messages.length === 0 && mode !== "project") throw new Error("没有识别到可读的对话内容");

  const findingMessages = parsedEntries.flatMap((entry) => (
    entry.source.analysisKind === "artifact"
      ? []
      : entry.parsed.messages.filter((message) => message.role !== "system")
  ));
  const extracted = extractFindings(findingMessages);
  const findings = extracted.findings;
  const counts = extracted.counts;
  const modules = collectModules(parsed, sources, sourceLabels, mode);
  const formats = [...new Set(parsed.map((item) => item.format))];
  const warnings: string[] = [...(options.warnings ?? [])];
  parsed.forEach((item) => warnings.push(...item.warnings));
  if (findings.length === 0) warnings.push("没有命中明确的决定、待办、放弃或错误表达");
  if (mode === "conversation" && messages.every((message) => message.role === "unknown")) {
    warnings.push("未识别到稳定的对话角色标记");
  }

  return {
    id: `import-${Date.now()}`,
    schemaVersion: 2,
    parserVersion: "local-rules-v1",
    importMode: mode,
    generatedAt: new Date().toISOString(),
    projectTitle: chooseProjectTitle(parsed, sources, messages, options),
    sourceLabel: sources.length === 1 ? sourceLabels[0] : `${sourceLabels[0]} 等 ${sources.length} 个文件`,
    sourceFiles: sourceLabels,
    fileCount: sources.length,
    totalBytes: sources.reduce((total, source) => total + source.size, 0),
    excludedFiles: options.excludedFiles ?? 0,
    excludedDirectories: options.excludedDirectories ?? 0,
    truncatedFiles: options.truncatedFiles ?? 0,
    formatLabel: formats.join(" / "),
    conversationCount: parsed.reduce((total, item) => total + item.conversationCount, 0),
    messageCount: messages.length,
    humanMessageCount: messages.filter((message) => message.role === "human").length,
    assistantMessageCount: messages.filter((message) => message.role === "assistant").length,
    counts,
    findings,
    modules,
    warnings: [...new Set(warnings)],
  };
}

export async function analyzeConversationFiles(files: File[]) {
  const sources = await Promise.all(files.map(async (file) => ({
    name: file.name,
    text: await file.text(),
    size: file.size,
    type: file.type,
  })));
  return analyzeConversationSources(sources);
}
