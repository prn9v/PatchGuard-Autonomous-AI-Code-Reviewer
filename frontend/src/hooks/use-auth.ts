"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { safeNextPath } from "@/lib/redirect";
import { authService } from "@/services/auth.service";
import type { User } from "@/types/api";

export const currentUserKey = ["current-user"];

export function useCurrentUser() {
  return useQuery({ queryKey: currentUserKey, queryFn: authService.me, staleTime: 5 * 60_000 });
}

function useSignedIn() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const next = useSearchParams().get("next");
  return (user: User) => {
    // Nothing cached for a previous account may survive.
    queryClient.clear();
    queryClient.setQueryData(currentUserKey, user);
    router.replace(safeNextPath(next));
  };
}

export function useLogin() {
  return useMutation({ mutationFn: authService.login, onSuccess: useSignedIn() });
}

export function useRegister() {
  return useMutation({ mutationFn: authService.register, onSuccess: useSignedIn() });
}

export function useLogout() {
  return useMutation({
    mutationFn: authService.logout,
    // A full page load drops all in-memory data of this account.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    onSuccess: () => window.location.assign("/login"),
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authService.updateProfile,
    onSuccess: (user) => queryClient.setQueryData(currentUserKey, user),
  });
}
