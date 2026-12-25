import { getData, postData } from "@/lib/api";
import type { GithubConnection, GithubConnectUrls, GithubStatus } from "@/types/api";

export const githubService = {
  status: () => getData<GithubStatus>("/github/status"),
  connectUrls: () => postData<GithubConnectUrls>("/github/connect-urls"),
  connect: (code: string, state: string) =>
    postData<GithubConnection>("/github/connect", { code, state }),
};
