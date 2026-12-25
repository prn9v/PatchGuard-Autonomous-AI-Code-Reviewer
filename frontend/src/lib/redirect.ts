export const DEFAULT_PATH = "/dashboard";

/** Accepts only paths on this site, so `?next=` cannot send people elsewhere. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/")) return DEFAULT_PATH;
  try {
    const base = "http://internal.invalid";
    const url = new URL(next, base);
    return url.origin === base ? `${url.pathname}${url.search}` : DEFAULT_PATH;
  } catch {
    return DEFAULT_PATH;
  }
}
