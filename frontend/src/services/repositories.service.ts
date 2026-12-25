import { api, getPage, postData } from "@/lib/api";
import type { Repository, SortOrder } from "@/types/api";

export interface RepositoryQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  isActive?: boolean;
  sortBy?: "lastActivityAt" | "fullName" | "createdAt";
  sortOrder?: SortOrder;
}

export const repositoriesService = {
  list: (params: RepositoryQuery) => getPage<Repository>("/repositories", { params }),
  disconnect: async (id: string) => {
    await api.delete(`/repositories/${id}`);
  },
  reconnect: (id: string) => postData<Repository>(`/repositories/${id}/reconnect`),
};
