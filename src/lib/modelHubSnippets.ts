export type ModelHubSnippetLanguage = "cURL" | "Python" | "TypeScript";

export function buildModelHubSnippets(
  endpoint: string,
  sampleInput = "Summarize this document"
): Record<ModelHubSnippetLanguage, string> {
  const jsonPayload = JSON.stringify({ input: sampleInput });
  return {
    cURL: `curl -X POST "${endpoint}" \\\n  -H "Authorization: Bearer $CODOS_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${jsonPayload}'`,
    Python: `import os\nimport requests\n\nresponse = requests.post(\n    "${endpoint}",\n    headers={"Authorization": f"Bearer {os.environ['CODOS_API_KEY']}"},\n    json={"input": ${JSON.stringify(sampleInput)}},\n)\nprint(response.json())`,
    TypeScript: `const response = await fetch("${endpoint}", {\n  method: "POST",\n  headers: {\n    Authorization: \`Bearer \${process.env.CODOS_API_KEY}\`,\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify({ input: ${JSON.stringify(sampleInput)} }),\n});\nconsole.log(await response.json());`,
  };
}
