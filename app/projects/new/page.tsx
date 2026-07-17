import type { Metadata } from "next";
import { ImportFlow } from "../../../features/tracepilot/import/ImportFlow";

export const metadata: Metadata = { title: "导入项目" };

export default function NewProjectPage() {
  return <ImportFlow />;
}
