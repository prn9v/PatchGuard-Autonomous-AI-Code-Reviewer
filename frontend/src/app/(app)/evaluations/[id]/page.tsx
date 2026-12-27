import type { Metadata } from "next";
import { EvaluationView } from "@/components/evaluations/evaluation-view";

export const metadata: Metadata = { title: "Evaluation" };

export default async function EvaluationPage({ params }: PageProps<"/evaluations/[id]">) {
  const { id } = await params;
  return <EvaluationView id={id} />;
}
