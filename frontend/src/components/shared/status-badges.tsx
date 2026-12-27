import {
  CheckIcon,
  CircleDashedIcon,
  CircleSlashIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestIcon,
  LoaderIcon,
  type LucideIcon,
  PauseIcon,
  UnplugIcon,
  UserCheckIcon,
  XIcon,
} from "lucide-react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import type { ConnectionStatus, PullRequestStatus, ReviewStatus } from "@/types/api";

interface StatusStyle {
  label: string;
  variant: BadgeVariant;
  icon: LucideIcon;
}

export const REVIEW_STATUS: Record<ReviewStatus, StatusStyle> = {
  PENDING: { label: "Pending", variant: "warning", icon: CircleDashedIcon },
  RUNNING: { label: "Running", variant: "info", icon: LoaderIcon },
  AWAITING_APPROVAL: { label: "Awaiting approval", variant: "warning", icon: UserCheckIcon },
  COMPLETED: { label: "Completed", variant: "success", icon: CheckIcon },
  FAILED: { label: "Failed", variant: "destructive", icon: XIcon },
  CANCELLED: { label: "Cancelled", variant: "neutral", icon: CircleSlashIcon },
};

export const PULL_REQUEST_STATUS: Record<PullRequestStatus, StatusStyle> = {
  OPEN: { label: "Open", variant: "success", icon: GitPullRequestIcon },
  CLOSED: { label: "Closed", variant: "destructive", icon: GitPullRequestClosedIcon },
  MERGED: { label: "Merged", variant: "merged", icon: GitMergeIcon },
};

const CONNECTION_STATUS: Record<ConnectionStatus, StatusStyle> = {
  CONNECTED: { label: "Connected", variant: "success", icon: CheckIcon },
  DISCONNECTED: { label: "Disconnected", variant: "neutral", icon: UnplugIcon },
  SUSPENDED: { label: "Suspended", variant: "warning", icon: PauseIcon },
  UNINSTALLED: { label: "App not installed", variant: "destructive", icon: XIcon },
};

function StatusBadge({ label, variant, icon: Icon }: StatusStyle) {
  return (
    <Badge variant={variant}>
      <Icon aria-hidden />
      {label}
    </Badge>
  );
}

export function ReviewStatusBadge({ status }: { status: ReviewStatus | null }) {
  if (!status) return <span className="text-xs text-muted-foreground">Not reviewed</span>;
  return <StatusBadge {...REVIEW_STATUS[status]} />;
}

export function PullRequestStatusBadge({ status }: { status: PullRequestStatus }) {
  return <StatusBadge {...PULL_REQUEST_STATUS[status]} />;
}

export function ConnectionStatusBadge({ status }: { status: ConnectionStatus }) {
  return <StatusBadge {...CONNECTION_STATUS[status]} />;
}
