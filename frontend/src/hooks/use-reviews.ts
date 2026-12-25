"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReviewQuery, reviewsService } from "@/services/reviews.service";

export function useReviews(query: ReviewQuery) {
  return useQuery({
    queryKey: ["reviews", query],
    queryFn: () => reviewsService.list(query),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
}
