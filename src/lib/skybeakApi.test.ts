import { afterEach, describe, expect, it, vi } from "vitest";
import { skybeakApi } from "./skybeakApi";
import { normalizeApiV1Base } from "./backendApiBase";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SkyBeak chat request", () => {
  it("keeps exactly one FastAPI /api/v1 prefix", () => {
    expect(normalizeApiV1Base("http://localhost:8000"))
      .toBe("http://localhost:8000/api/v1");
    expect(normalizeApiV1Base("http://localhost:8000/api/v1/"))
      .toBe("http://localhost:8000/api/v1");
  });

  it("posts RAG chat to the mounted FastAPI route with a 60-second signal", async () => {
    const fetchMock = vi.fn(async () => Response.json({ reply: "Grounded answer", sources_used: [], rag_chunks_retrieved: 0, latency_ms: 4, tokens: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");

    await skybeakApi.chat("my-skybeak-general-ai-llama-3-8b", {
      message: "What are the opening hours?",
      use_rag: true,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8000/api/v1/skybeak/models/my-skybeak-general-ai-llama-3-8b/chat",
      expect.objectContaining({ method: "POST", signal: expect.any(AbortSignal) }),
    );
    expect(timeoutSpy).toHaveBeenCalledWith(60000);
  });

  it("logs the request URL and timeout error", async () => {
    const error = new DOMException("signal timed out", "TimeoutError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(skybeakApi.chat("model-1", { message: "Question", use_rag: true }))
      .rejects.toThrow("Chat timed out after 60 seconds");
    expect(logger).toHaveBeenCalledWith("SkyBeak chat request failed", {
      url: "http://localhost:8000/api/v1/skybeak/models/model-1/chat",
      error,
    });
  });
});
