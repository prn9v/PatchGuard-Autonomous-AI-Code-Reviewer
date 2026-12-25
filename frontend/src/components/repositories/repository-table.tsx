"use client";

import { EllipsisIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { RelativeTime } from "@/components/shared/relative-time";
import { ConnectionStatusBadge } from "@/components/shared/status-badges";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useSetRepositoryConnection } from "@/hooks/use-repositories";
import type { Repository } from "@/types/api";

export function RepositoryTable({ repositories }: { repositories: Repository[] }) {
  const [disconnecting, setDisconnecting] = useState<Repository | null>(null);
  const setConnection = useSetRepositoryConnection();

  const change = (repository: Repository, connect: boolean) =>
    setConnection.mutate(
      { id: repository.id, connect },
      {
        onSuccess: () =>
          toast.success(`${repository.fullName} ${connect ? "reconnected" : "disconnected"}`),
        onError: (error) => toast.error(error.message),
      },
    );

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Repository</TableHead>
            <TableHead>Owner</TableHead>
            <TableHead>Default branch</TableHead>
            <TableHead className="text-right">Pull requests</TableHead>
            <TableHead>Last activity</TableHead>
            <TableHead>Connection</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {repositories.map((repository) => (
            <TableRow key={repository.id}>
              <TableCell>
                <Link
                  href={`/pull-requests?repository=${repository.id}`}
                  className="rounded-sm font-medium outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {repository.name}
                </Link>
              </TableCell>
              <TableCell className="text-muted-foreground">{repository.owner}</TableCell>
              <TableCell className="font-mono text-xs">{repository.defaultBranch}</TableCell>
              <TableCell className="text-right tabular-nums">{repository.pullRequestCount}</TableCell>
              <TableCell className="text-muted-foreground">
                {repository.lastActivityAt ? <RelativeTime value={repository.lastActivityAt} /> : "None yet"}
              </TableCell>
              <TableCell>
                <ConnectionStatusBadge status={repository.connectionStatus} />
              </TableCell>
              <TableCell className="py-1 text-right">
                {repository.connectionStatus !== "UNINSTALLED" && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`Actions for ${repository.fullName}`}>
                        <EllipsisIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {repository.isActive ? (
                        <DropdownMenuItem onSelect={() => setDisconnecting(repository)}>
                          Disconnect
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => change(repository, true)}>
                          Reconnect
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <AlertDialog
        open={disconnecting !== null}
        onOpenChange={(open) => {
          if (!open) setDisconnecting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Disconnect {disconnecting?.fullName}?</AlertDialogTitle>
          <AlertDialogDescription>
            PatchGuard stops following its pull requests for everyone with access. Existing history
            is kept, and you can reconnect it at any time.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (disconnecting) change(disconnecting, false);
              }}
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
