"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { reviewsService } from "@/services/reviews.service";

export type StreamState = "connecting" | "live" | "reconnecting";

/** Every event name of the API that means "something to load". */
const EVENTS = [
  "review_started",
  "review_resumed",
  "diff_analysis_started",
  "risk_detected",
  "code_exploration_started",
  "agent_completed",
  "finding_generated",
  "finding_accepted",
  "finding_rejected",
  "iteration_started",
  "verification_started",
  "verification_completed",
  "approval_requested",
  "approval_decided",
  "patches_generated",
  "patch_decided",
  "review_published",
  "investigation_completed",
  "review_failed",
  "review_cancelled",
];
const REFRESH_DELAY_MS = 250;
const RETRY_DELAY_MS = 5_000;

/**
 * Reloads a review whenever the server reports progress. The events only say
 * that something changed; the API stays the one source of what is shown.
 */
export function useReviewStream(id: string, enabled: boolean): StreamState {
  const queryClient = useQueryClient();
  const [state, setState] = useState<StreamState>("connecting");

  useEffect(() => {
    if (!enabled) return;
    let source: EventSource;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    // Many events arrive together, for example after a reconnect.
    const refresh = () => {
      refreshTimer ??= setTimeout(() => {
        refreshTimer = undefined;
        void queryClient.invalidateQueries({ queryKey: ["reviews", "detail", id] });
      }, REFRESH_DELAY_MS);
    };
    const connect = () => {
      source = new EventSource(reviewsService.streamUrl(id));
      source.onopen = () => setState("live");
      source.onerror = () => {
        setState("reconnecting");
        // The browser reconnects by itself, except after an HTTP error.
        if (source.readyState !== EventSource.CLOSED) return;
        refresh();
        retryTimer = setTimeout(connect, RETRY_DELAY_MS);
      };
      for (const event of EVENTS) source.addEventListener(event, refresh);
      source.addEventListener("stream_end", () => {
        source.close();
        void queryClient.invalidateQueries({ queryKey: ["reviews"] });
        void queryClient.invalidateQueries({ queryKey: ["pull-requests"] });
      });
    };
    connect();
    return () => {
      source.close();
      clearTimeout(refreshTimer);
      clearTimeout(retryTimer);
      setState("connecting");
    };
  }, [enabled, id, queryClient]);

  return state;
}
