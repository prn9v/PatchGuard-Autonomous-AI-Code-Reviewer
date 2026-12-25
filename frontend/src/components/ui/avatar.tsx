"use client";

import { Avatar as AvatarPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

export function Avatar({
  name,
  src,
  className,
}: {
  name: string;
  src: string | null;
  className?: string;
}) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn("flex size-6 shrink-0 overflow-hidden rounded-full", className)}
    >
      {src && <AvatarPrimitive.Image src={src} alt="" className="size-full object-cover" />}
      <AvatarPrimitive.Fallback
        aria-hidden
        className="flex size-full items-center justify-center bg-secondary text-[0.65rem] font-semibold uppercase"
      >
        {name.slice(0, 1)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}
