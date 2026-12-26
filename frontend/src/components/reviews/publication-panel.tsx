"use client";

import { ExternalLinkIcon, MessageSquareIcon } from "lucide-react";
import type { ReactNode } from "react";
import { RelativeTime } from "@/components/shared/relative-time";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { usePublication } from "@/hooks/use-reviews";
import { plural } from "@/lib/format";
import { PUBLICATION } from "@/lib/review-labels";
import type { InlineComment, PublishedReview } from "@/types/api";

export function PublicationPanel({ reviewId }: { reviewId: string }) {
  const query = usePublication(reviewId);
  if (!query.data) {
    return (
      <Card>{query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <RowsSkeleton rows={4} />}</Card>
    );
  }
  const { preview, reviews } = query.data;
  if (!preview && reviews.length === 0) {
    return (
      <Card>
        <EmptyState icon={MessageSquareIcon} title="Nothing was published">
          The review appears here before it is published, and afterwards with its link to GitHub.
        </EmptyState>
      </Card>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      {preview && (
        <Card className="overflow-hidden">
          <CardHeader>
            <div>
              <CardTitle>Preview</CardTitle>
              <CardDescription>This is posted on the pull request after approval.</CardDescription>
            </div>
            <Badge variant="warning">Not published</Badge>
          </CardHeader>
          {preview.withheld.length > 0 && (
            <CardContent>
              <p className="text-sm">{plural(preview.withheld.length, "finding is", "findings are")} not included:</p>
              <ul className="mt-1 grid gap-1 text-sm text-muted-foreground">
                {preview.withheld.map(({ findingId, reason }) => (
                  <li key={findingId}>{reason}</li>
                ))}
              </ul>
            </CardContent>
          )}
          <Content body={preview.body} comments={preview.comments} />
        </Card>
      )}
      {reviews.map((review) => (
        <Published key={review.id} review={review} />
      ))}
    </div>
  );
}

function Published({ review }: { review: PublishedReview }) {
  const { reviewStatus, htmlUrl, publishedAt, publishedBy, failureReason, body, comments } = review;
  const status = PUBLICATION[reviewStatus];
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div>
          <CardTitle>Review on GitHub</CardTitle>
          <CardDescription>
            {publishedAt ? (
              <>
                {publishedBy && `Approved by ${publishedBy.name}, published `}
                <RelativeTime value={publishedAt} />
              </>
            ) : (
              (failureReason ?? "PatchGuard is sending it.")
            )}
          </CardDescription>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant={status.variant}>{status.label}</Badge>
          {htmlUrl && (
            <Button asChild variant="outline" size="sm">
              <a href={htmlUrl} target="_blank" rel="noreferrer">
                Open on GitHub
                <ExternalLinkIcon aria-hidden />
              </a>
            </Button>
          )}
        </div>
      </CardHeader>
      <Content body={body} comments={comments} />
    </Card>
  );
}

/** Shown as the text that GitHub receives. It is never rendered here, because parts of it come from a model. */
function Content({ body, comments }: { body: string; comments: InlineComment[] }) {
  return (
    <>
      <Block title="Review summary">
        <Markdown>{body}</Markdown>
      </Block>
      <Block title={plural(comments.length, "inline comment")}>
        {comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No finding is on lines of the diff, so all are in the summary.</p>
        ) : (
          <ul className="grid gap-4">
            {comments.map(({ findingId, path, line, startLine, body: text }) => (
              <li key={findingId} className="grid grid-cols-1 gap-1.5">
                <code className="text-xs break-all text-muted-foreground">
                  {path}:{startLine ? `${startLine}–${line}` : line}
                </code>
                <Markdown>{text}</Markdown>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </>
  );
}

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t px-5 py-4">
    <h3 className="mb-2 text-xs font-medium text-muted-foreground">{title}</h3>
    {children}
  </section>
);

const Markdown = ({ children }: { children: string }) => (
  <pre className="rounded-md border bg-background px-3 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap">
    {children}
  </pre>
);
