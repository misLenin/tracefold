import type { Metadata } from "next";
import { ReviewPage } from "../../../../features/tracepilot/review/ReviewPage";

export const metadata: Metadata = { title: "高影响判断审核" };

export default function ProjectReviewPage() {
  return <ReviewPage />;
}
