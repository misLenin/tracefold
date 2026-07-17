const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu;

export function safeExportName(value: string) {
  const candidate = value
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, "-")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[. ]+$/gu, "");

  if (!candidate) return "untitled";
  return WINDOWS_RESERVED_NAME.test(candidate) ? `${candidate}-note` : candidate;
}
