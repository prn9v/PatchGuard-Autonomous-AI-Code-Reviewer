import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCount } from "@/lib/format";
import type { PageMeta } from "@/types/api";

export function Pagination({ meta, onPage }: { meta: PageMeta; onPage: (page: number) => void }) {
  const { page, pageSize, total, totalPages } = meta;
  // A bookmarked page can lie beyond the end once rows disappear.
  const beyondEnd = page > totalPages;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 border-t px-4 py-3">
      <p className="text-sm text-muted-foreground tabular-nums">
        {beyondEnd
          ? `Nothing on page ${formatCount(page)}`
          : `${formatCount(first)}–${formatCount(last)} of ${formatCount(total)}`}
      </p>
      {(totalPages > 1 || beyondEnd) && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPage(Math.min(page - 1, totalPages))}
          >
            <ChevronLeftIcon />
            Previous
          </Button>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
            Next
            <ChevronRightIcon />
          </Button>
        </div>
      )}
    </nav>
  );
}
