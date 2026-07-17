import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "项目记录" };

export default async function ProjectReviewPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  if (!projectId.startsWith("import-")) {
    redirect("/projects/new?step=import");
  }

  redirect(`/projects/${encodeURIComponent(projectId)}?view=overview&node=import-source`);
}
