import type { Metadata } from "next";
import { ReviewView } from "@/components/reviews/review-view";

export const metadata: Metadata = { title: "Investigation" };

export default async function ReviewPage({ params }: PageProps<"/reviews/[id]">) {
  const { id } = await params;
  return <ReviewView id={id} />;
}
