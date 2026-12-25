"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrentUser, useUpdateProfile } from "@/hooks/use-auth";
import { formatDateTime } from "@/lib/format";
import { nameSchema, type NameValues } from "@/schemas/auth";
import type { User } from "@/types/api";

export function AccountCard() {
  const { data: user } = useCurrentUser();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Account</CardTitle>
      </CardHeader>
      {user && (
        <CardContent className="grid grid-cols-1 gap-6">
          <NameForm user={user} />
          <dl className="grid gap-3 text-sm sm:grid-cols-[8rem_1fr]">
            <dt className="text-muted-foreground">Email</dt>
            <dd className="break-all">{user.email}</dd>
            <dt className="text-muted-foreground">Role</dt>
            <dd>{user.role === "ADMIN" ? "Admin" : "Member"}</dd>
            <dt className="text-muted-foreground">Member since</dt>
            <dd>{formatDateTime(user.createdAt)}</dd>
          </dl>
        </CardContent>
      )}
    </Card>
  );
}

function NameForm({ user }: { user: User }) {
  const update = useUpdateProfile();
  const { register, handleSubmit, reset, formState } = useForm<NameValues>({
    resolver: zodResolver(nameSchema),
    defaultValues: { name: user.name },
  });
  const save = handleSubmit((values) =>
    update.mutate(values, {
      onSuccess: ({ name }) => {
        reset({ name });
        toast.success("Name saved");
      },
      onError: (error) => toast.error(error.message),
    }),
  );
  return (
    <form method="post" noValidate className="flex max-w-md items-start gap-2" onSubmit={save}>
      <div className="flex-1">
        <FormField
          id="profile-name"
          label="Name"
          autoComplete="name"
          error={formState.errors.name?.message}
          {...register("name")}
        />
      </div>
      <Button
        type="submit"
        variant="outline"
        className="mt-[1.625rem]"
        disabled={!formState.isDirty || update.isPending}
      >
        Save
      </Button>
    </form>
  );
}
