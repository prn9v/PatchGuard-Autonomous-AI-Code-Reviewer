import type { Metadata } from "next";
import { PullRequestDetailView } from "@/components/pull-requests/pull-request-detail-view";

export const metadata: Metadata = { title: "Pull request" };

export default async function PullRequestPage({ params }: PageProps<"/pull-requests/[id]">) {
  const { id } = await params;
  return <PullRequestDetailView id={id} />;
}
