import type { EvidenceKind, TaskStatus } from "../../lib/tracepilot/domain";
import { evidenceLabels } from "../../lib/tracepilot/fixture";

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <span className="brand-mark__line brand-mark__line--1" />
      <span className="brand-mark__line brand-mark__line--2" />
      <span className="brand-mark__line brand-mark__line--3" />
      <span className="brand-mark__node brand-mark__node--1" />
      <span className="brand-mark__node brand-mark__node--2" />
      <span className="brand-mark__node brand-mark__node--3" />
      <span className="brand-mark__node brand-mark__node--4" />
    </span>
  );
}

export function EvidenceTag({ kind }: { kind: EvidenceKind }) {
  return <span className={`evidence-tag evidence-tag--${kind}`}>{evidenceLabels[kind]}</span>;
}

export function StatusPill({ status, label }: { status: TaskStatus; label: string }) {
  return <span className={`status-pill status-pill--${status}`}>{label}</span>;
}

export function CheckMark({ checked }: { checked: boolean }) {
  return <span className={`check-mark ${checked ? "is-checked" : ""}`}>{checked ? "✓" : ""}</span>;
}

export function Arrow({ direction = "right" }: { direction?: "right" | "left" }) {
  return <span aria-hidden="true">{direction === "right" ? "→" : "←"}</span>;
}
