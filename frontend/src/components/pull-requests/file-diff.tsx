import { ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PullRequestFile } from "@/types/api";

function lineStyle(line: string): string {
  if (line.startsWith("@@")) return "bg-info/8 text-info";
  if (line.startsWith("+")) return "bg-success/10";
  if (line.startsWith("-")) return "bg-destructive/10";
  return "";
}

export function LineCounts({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="font-mono text-xs whitespace-nowrap tabular-nums">
      <span className="text-success">+{additions}</span>{" "}
      <span className="text-destructive">−{deletions}</span>
    </span>
  );
}

export function DiffLines({ diff, className }: { diff: string; className?: string }) {
  return (
    <pre className={cn("overflow-x-auto bg-background py-2 font-mono text-xs leading-5", className)}>
      <code className="inline-block min-w-full">
        {diff.split("\n").map((line, index) => (
          <span key={index} className={cn("block px-4", lineStyle(line))}>
            {line || " "}
          </span>
        ))}
      </code>
    </pre>
  );
}

export function FileDiff({ file }: { file: PullRequestFile }) {
  return (
    <details className="group border-b last:border-0">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/50 focus-visible:bg-muted [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
        />
        <span className="min-w-0 flex-1 font-mono text-xs break-all">
          {file.previousFilename && (
            <span className="text-muted-foreground">{file.previousFilename} → </span>
          )}
          {file.filename}
        </span>
        <span className="hidden text-xs text-muted-foreground capitalize sm:inline">{file.status}</span>
        <LineCounts additions={file.additions} deletions={file.deletions} />
      </summary>
      {file.patch ? (
        <DiffLines diff={file.patch} className="border-t" />
      ) : (
        <p className="border-t bg-background px-4 py-3 text-sm text-muted-foreground">
          GitHub does not provide a text diff for this file. It is binary, very large or unchanged.
        </p>
      )}
    </details>
  );
}
