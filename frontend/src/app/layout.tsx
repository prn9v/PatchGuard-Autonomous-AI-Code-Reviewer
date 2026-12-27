import type { Metadata } from "next";
import { headers } from "next/headers";
import { Providers } from "@/components/shared/providers";
import { NONCE_HEADER } from "@/lib/content-security-policy";
import { fontVariables } from "@/lib/fonts";
import "./fonts.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PatchGuard", template: "%s · PatchGuard" },
  description: "Reviews GitHub pull requests for bugs, security problems and regressions, and asks you before it posts.",
};

/** Reading a header renders every page for its request, which the nonce needs. */
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    // next-themes sets the class before hydration.
    <html lang="en" suppressHydrationWarning className={fontVariables}>
      <body>
        <Providers nonce={nonce}>{children}</Providers>
      </body>
    </html>
  );
}
