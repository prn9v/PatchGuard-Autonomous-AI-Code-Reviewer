import { Injectable } from '@nestjs/common';
import { ReviewEvent } from '../../../shared/constants/reviews';
import { PublicationError, ReviewPublisherService } from '../../publishing/review-publisher.service';
import { PermanentReviewError } from '../review.errors';
import type { PatchGuardState } from '../state/patchguard.state';
import type { AgentContext, AgentResult, InvestigationAgent } from './agent';

/** Publishes the review that a person approved. */
@Injectable()
export class ReviewPublisherAgent implements InvestigationAgent {
  readonly name = 'Review Publisher';

  constructor(private readonly publisher: ReviewPublisherService) {}

  async run(state: PatchGuardState, { ref, record, signal }: AgentContext): Promise<AgentResult> {
    // Both are set by the steps before. Publishing without them would be publishing without approval.
    if (!state.approvalRequestId || state.decision?.action !== 'APPROVE') throw new PermanentReviewError('This review was not approved.');
    const request = {
      reviewRunId: state.reviewId,
      approvalRequestId: state.approvalRequestId,
      ref,
      commitSha: state.headCommitSha,
      record,
      signal,
    };
    const published = await this.publisher.publish(request).catch((error: unknown) => {
      throw error instanceof PublicationError ? new PermanentReviewError(error.message) : error;
    });
    const comments = (published.comments as unknown[]).length;
    return {
      update: { outcome: 'PUBLISHED' },
      input: `${state.verifiedFindings.length} approved findings`,
      output: `Review ${published.githubReviewId} with ${comments} inline comments`,
      events: [{ action: ReviewEvent.ReviewPublished, details: { url: published.htmlUrl, comments } }],
    };
  }
}
