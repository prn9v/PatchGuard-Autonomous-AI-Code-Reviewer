import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Providers } from "@/components/shared/providers";
import { NONCE_HEADER } from "@/lib/content-security-policy";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PatchGuard", template: "%s · PatchGuard" },
  description: "Follows GitHub pull requests and tracks their reviews.",
};

/** Reading a header renders every page for its request, which the nonce needs. */
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    // next-themes sets the class before hydration.
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <Providers nonce={nonce}>{children}</Providers>
      </body>
    </html>
  );
}
