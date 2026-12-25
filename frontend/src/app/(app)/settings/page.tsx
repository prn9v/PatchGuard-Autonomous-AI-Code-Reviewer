import type { Metadata } from "next";
import { AccountCard } from "@/components/settings/account-card";
import { GithubCard } from "@/components/settings/github-card";
import { PreferencesCard } from "@/components/settings/preferences-card";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="grid max-w-3xl grid-cols-1 gap-6">
      <PageHeader title="Settings" />
      <GithubCard />
      <AccountCard />
      <PreferencesCard />
    </div>
  );
}
