import { getPage } from "@/lib/api";
import type { Review, ReviewStatus } from "@/types/api";

export interface ReviewQuery {
  page?: number;
  pageSize?: number;
  status?: ReviewStatus;
}

export const reviewsService = {
  list: (params: ReviewQuery) => getPage<Review>("/reviews", { params }),
};
