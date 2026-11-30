import { describe, expect, it } from "vitest";
import { getMarketplaceApiBySlug, getMarketplaceApis } from "./apiMarketplaceApi";

describe("Via Codos API catalog", () => {
  it("shows official APIs and excludes retired third-party detail pages", async () => {
    const apis = await getMarketplaceApis();

    expect(apis.map((api) => api.slug)).toEqual([
      "call-colleague-api",
      "skybeak-rag-inference-api",
    ]);
    expect(apis.every((api) => api.providerType === "via_codos")).toBe(true);
    expect(await getMarketplaceApiBySlug("document-ocr-api")).toBeNull();
  });
});
