import axios, { type AxiosRequestConfig, isAxiosError } from "axios";
import type { ApiErrorBody, Page } from "@/types/api";

export interface FieldError {
  field: string;
  messages: string[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    /** Undefined when no response arrived. */
    readonly status?: number,
    readonly fieldErrors: FieldError[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * The only Axios instance. Requests go to this site's own /api path, which
 * src/proxy.ts forwards to the backend, so the httpOnly session cookie is sent
 * without the token ever being stored where page scripts could read it.
 */
export const api = axios.create({ baseURL: "/api", timeout: 30_000 });

api.interceptors.response.use(undefined, (error: unknown) => Promise.reject(toApiError(error)));

export async function getData<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return (await api.get<{ data: T }>(url, config)).data.data;
}

export async function getPage<T>(url: string, config?: AxiosRequestConfig): Promise<Page<T>> {
  return (await api.get<Page<T>>(url, config)).data;
}

export async function postData<T>(url: string, body: object = {}): Promise<T> {
  return (await api.post<{ data: T }>(url, body)).data.data;
}

export async function patchData<T>(url: string, body: object): Promise<T> {
  return (await api.patch<{ data: T }>(url, body)).data.data;
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (!isAxiosError(error)) return new ApiError("Something went wrong. Please try again.");
  if (!error.response) {
    return new ApiError("PatchGuard could not be reached. Check your connection and try again.");
  }
  const { status } = error.response;
  const body: unknown = error.response.data;
  if (status === 429) return new ApiError("Too many attempts. Wait a minute and try again.", status);
  if (!isErrorBody(body)) {
    return new ApiError("PatchGuard is not responding right now. Please try again.", status);
  }
  return new ApiError(body.error.message, status, toFieldErrors(body.error.details));
}

function isErrorBody(body: unknown): body is ApiErrorBody {
  if (typeof body !== "object" || body === null || !("error" in body)) return false;
  const { error } = body;
  return typeof error === "object" && error !== null && "message" in error;
}

function toFieldErrors(details: unknown): FieldError[] {
  if (!Array.isArray(details)) return [];
  return details.filter(
    (item): item is FieldError =>
      typeof item === "object" && item !== null && "field" in item && "messages" in item,
  );
}
