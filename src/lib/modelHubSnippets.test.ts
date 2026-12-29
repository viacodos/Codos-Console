import { describe, expect, it } from "vitest";
import { buildModelHubSnippets } from "./modelHubSnippets";

describe("buildModelHubSnippets", () => {
  const endpoint = "https://api.viacodos.com/api/v1/model-hub/demo-model/invoke";

  it("reads CODOS_API_KEY from the environment across cURL, Python, and TypeScript", () => {
    const snippets = buildModelHubSnippets(endpoint, "Hello from CODOS");

    expect(snippets.cURL).toContain('-H "Authorization: Bearer $CODOS_API_KEY"');
    expect(snippets.cURL).toContain(`"${endpoint}"`);

    expect(snippets.Python).toContain("import os");
    expect(snippets.Python).toContain("os.environ['CODOS_API_KEY']");
    expect(snippets.Python).not.toContain("$CODOS_API_KEY");

    expect(snippets.TypeScript).toContain("process.env.CODOS_API_KEY");
    expect(snippets.TypeScript).not.toContain("$CODOS_API_KEY");
  });
});
