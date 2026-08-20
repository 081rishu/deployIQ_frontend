import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "./client";
afterEach(() => vi.unstubAllGlobals());
describe("API error contract", () => {
  it("parses successful JSON using the configured base URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    process.env.NEXT_PUBLIC_API_BASE_URL = "http://localhost:8000";
    await expect(api("/api/test", { value: 1 })).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:8000/api/test");
  });
  it("classifies network rejection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("failed")));
    await expect(api("/api/test", {})).rejects.toMatchObject({ kind: "network" });
  });
  it("preserves 422 status and body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response('{"detail":"invalid"}', { status: 422 })),
    );
    await expect(api("/api/test", {})).rejects.toMatchObject({
      kind: "http_4xx",
      status: 422,
      responseBody: { detail: "invalid" },
    });
  });
  it("surfaces 500 request id without exposing backend internals", async () => {
    const headers = new Headers({ "X-Request-ID": "req-123" });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response('{"detail":"internal"}', { status: 500, headers })),
    );
    const error = await api("/api/test", {}).catch((e) => e as ApiError);
    expect(error.kind).toBe("http_5xx");
    expect(error.status).toBe(500);
    expect(error.requestId).toBe("req-123");
    expect(error.message).toContain("req-123");
    expect(error.message).not.toContain("internal");
  });
  it("classifies malformed success responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not-json", { status: 200 })));
    await expect(api("/api/test", {})).rejects.toMatchObject({ kind: "malformed" });
  });
});
