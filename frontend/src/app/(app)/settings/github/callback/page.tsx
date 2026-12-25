import type { Metadata } from "next";
import { GithubCallback } from "@/components/settings/github-callback";

export const metadata: Metadata = { title: "Connecting GitHub" };

export default function GithubCallbackPage() {
  return <GithubCallback />;
}
