"use client";

import { useSyncExternalStore } from "react";

export const PAGE_SIZES = [10, 20, 50] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

const STORAGE_KEY = "patchguard.page-size";
const DEFAULT: PageSize = 20;
const listeners = new Set<() => void>();

function read(): PageSize {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY));
    return PAGE_SIZES.find((size) => size === stored) ?? DEFAULT;
  } catch {
    return DEFAULT; // Storage can be blocked by the browser.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function setPageSize(size: PageSize) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(size));
  } catch {
    return;
  }
  listeners.forEach((listener) => listener());
}

/** Rows per page in every table, remembered in this browser. */
export function usePageSize(): [PageSize, (size: PageSize) => void] {
  return [useSyncExternalStore(subscribe, read, () => DEFAULT), setPageSize];
}
