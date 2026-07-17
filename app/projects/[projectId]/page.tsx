import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Workspace } from "../../../features/tracepilot/workspace/Workspace";

export const metadata: Metadata = { title: "项目工作台" };

export default async function ProjectWorkspacePage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  if (!projectId.startsWith("import-")) {
    redirect("/projects/new?step=import");
  }

  return <Workspace />;
}
