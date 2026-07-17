import type { Metadata } from "next";
import { Workspace } from "../../../features/tracepilot/workspace/Workspace";

export const metadata: Metadata = { title: "Factor Factory 工作台" };

export default function ProjectWorkspacePage() {
  return <Workspace />;
}
