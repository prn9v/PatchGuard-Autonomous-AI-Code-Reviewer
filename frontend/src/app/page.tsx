import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Closing } from "@/components/landing/closing";
import { CommitCloth } from "@/components/landing/commit-cloth";
import { FollowedFinding } from "@/components/landing/followed-finding";
import { Hero } from "@/components/landing/hero";
import { Limits } from "@/components/landing/limits";
import { Quilt } from "@/components/landing/quilt";
import { SiteHeader } from "@/components/landing/site-header";
import { SESSION_COOKIE } from "@/lib/session";
import "./landing.css";

export const metadata: Metadata = { title: { absolute: "PatchGuard: find the tear before you merge" } };

export default async function LandingPage() {
  // Only decides which button is shown. The API checks the session itself.
  const signedIn = (await cookies()).has(SESSION_COOKIE);
  return (
    <>
      <SiteHeader signedIn={signedIn} />
      <main>
        <Hero signedIn={signedIn} />
        <FollowedFinding />
        <Quilt />
        <Limits />
        <CommitCloth />
      </main>
      <Closing signedIn={signedIn} />
    </>
  );
}
