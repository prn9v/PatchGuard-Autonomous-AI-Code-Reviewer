import { type CanActivate, type ExecutionContext, Injectable, ParseUUIDPipe } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { ReviewsService } from '../reviews/reviews.service';

/**
 * Checks access before the handler runs. Nest sends the headers of an event
 * stream while its handler is still waiting, too late to answer 404.
 */
@Injectable()
export class ReviewAccessGuard implements CanActivate {
  private readonly uuid = new ParseUUIDPipe();

  constructor(private readonly reviews: ReviewsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user: AuthenticatedUser }>();
    const reviewId = await this.uuid.transform(String(request.params.reviewId), { type: 'param', data: 'reviewId' });
    await this.reviews.get(request.user, reviewId);
    return true;
  }
}
