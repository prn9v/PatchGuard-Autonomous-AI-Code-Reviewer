"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

type Updates = Record<string, string | number | undefined>;

/** Keeps filters and the page number in the URL, so a view can be shared and survives a reload. */
export function useListParams() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const setParams = useCallback(
    (updates: Updates) => {
      const next = new URLSearchParams(searchParams);
      // A changed filter starts again at page 1.
      if (!("page" in updates)) next.delete("page");
      for (const [key, value] of Object.entries(updates)) {
        if (value === undefined || value === "") next.delete(key);
        else next.set(key, String(value));
      }
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const page = Math.max(1, Math.trunc(Number(searchParams.get("page"))) || 1);
  return { searchParams, page, setParams };
}

/** Ignores values in a hand-edited URL that the API would reject. */
export function oneOf<T extends string>(value: string | null, options: readonly T[]): T | undefined {
  return options.find((option) => option === value);
}
