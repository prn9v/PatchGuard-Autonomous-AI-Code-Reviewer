import { ShieldCheckIcon } from "lucide-react";

export function Logo() {
  return (
    <span className="flex items-center gap-2 font-semibold tracking-tight">
      <ShieldCheckIcon aria-hidden className="size-5" />
      PatchGuard
    </span>
  );
}
