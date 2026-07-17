import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ExportPage } from "../../../../features/tracepilot/export/ExportPage";

export const metadata: Metadata = { title: "导出项目状态包" };

export default async function ProjectExportPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  if (!projectId.startsWith("import-")) {
    redirect("/projects/new?step=import");
  }

  return <ExportPage />;
}
