"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PAGE_SIZES, usePageSize } from "@/hooks/use-page-size";

const THEMES = [
  { value: "system", label: "Same as device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const noSubscription = () => () => undefined;

export function PreferencesCard() {
  const { theme, setTheme } = useTheme();
  const [pageSize, setPageSize] = usePageSize();
  // The server cannot know the saved theme, so it is filled in after hydration.
  const mounted = useSyncExternalStore(noSubscription, () => true, () => false);

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Preferences</CardTitle>
          <CardDescription>Saved in this browser.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="theme">Theme</Label>
          <Select value={mounted ? (theme ?? "system") : "system"} onValueChange={setTheme}>
            <SelectTrigger id="theme">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {THEMES.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="page-size">Rows per page</Label>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => {
              const size = PAGE_SIZES.find((option) => String(option) === value);
              if (size) setPageSize(size);
            }}
          >
            <SelectTrigger id="page-size">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  );
}
