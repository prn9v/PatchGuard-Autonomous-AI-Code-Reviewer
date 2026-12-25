import { api, getData, patchData, postData } from "@/lib/api";
import type { LoginValues, RegisterRequest } from "@/schemas/auth";
import type { User } from "@/types/api";

export const authService = {
  me: () => getData<User>("/auth/me"),
  /** The session itself is an httpOnly cookie; only the user is kept in memory. */
  login: async (values: LoginValues) => (await postData<{ user: User }>("/auth/login", values)).user,
  register: async (values: RegisterRequest) =>
    (await postData<{ user: User }>("/auth/register", values)).user,
  logout: async () => {
    await api.post("/auth/logout");
  },
  updateProfile: (values: { name: string }) => patchData<User>("/users/me", values),
};
