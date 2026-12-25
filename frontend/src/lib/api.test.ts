import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { ApiError, getData, getPage, postData } from "@/lib/api";
import { API, failure, pageOf, server } from "@/test/server";

describe("api", () => {
  it("unwraps data and keeps list metadata", async () => {
    server.use(
      http.get(`${API}/one`, () => HttpResponse.json({ data: { id: 1 } })),
      http.get(`${API}/many`, ({ request }) =>
        HttpResponse.json(pageOf([new URL(request.url).search])),
      ),
    );
    await expect(getData("/one")).resolves.toEqual({ id: 1 });
    const page = await getPage("/many", { params: { page: 2, search: undefined } });
    expect(page.data).toEqual(["?page=2"]);
    expect(page.meta.total).toBe(1);
  });

  it("turns API errors into messages and field errors", async () => {
    const details = [{ field: "email", messages: ["must be an email"] }];
    server.use(http.post(`${API}/x`, () => failure(400, "Validation failed", details)));
    const error = await postData("/x").catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, message: "Validation failed", fieldErrors: details });
  });

  it("explains rate limits, broken gateways and lost connections", async () => {
    server.use(
      http.get(`${API}/limited`, () => failure(429, "ThrottlerException: Too Many Requests")),
      http.get(`${API}/gateway`, () => new HttpResponse("<html>Bad gateway</html>", { status: 502 })),
      http.get(`${API}/offline`, () => HttpResponse.error()),
    );
    await expect(getData("/limited")).rejects.toThrow("Too many attempts");
    await expect(getData("/gateway")).rejects.toThrow("not responding");
    await expect(getData("/offline")).rejects.toThrow("could not be reached");
  });
});
