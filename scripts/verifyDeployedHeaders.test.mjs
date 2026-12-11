import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { checkedInPolicy, policyProblems } from "./verifyDeployedHeaders.mjs";

const expected = checkedInPolicy();

async function withStubServer(headers, status, run) {
  const server = createServer((_request, response) => {
    for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
    response.writeHead(status);
    response.end("stub");
  });
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/`, { headers: { "cache-control": "no-cache" } });
    return await run(policyProblems(response, expected));
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe("verifyDeployedHeaders", () => {
  it("reads the checked-in policy from public/_headers", () => {
    expect(expected.get("content-security-policy")).toContain("script-src 'self'");
    expect(expected.get("x-frame-options")).toBe("DENY");
  });

  it("accepts a 200 response that serves the checked-in policy", async () => {
    const problems = await withStubServer(Object.fromEntries(expected), 200, (problems) => problems);
    expect(problems).toEqual([]);
  });

  it("rejects a 200 response whose CSP is weaker than the checked-in policy", async () => {
    const headers = Object.fromEntries(expected);
    headers["content-security-policy"] = "default-src *";
    const problems = await withStubServer(headers, 200, (problems) => problems);
    expect(problems.join("\n")).toContain("CSP directive missing or weakened: script-src 'self'");
  });

  it("rejects a non-200 response even when every header is present", async () => {
    const problems = await withStubServer(Object.fromEntries(expected), 404, (problems) => problems);
    expect(problems).toContain("HTTP 404 (expected a successful response)");
  });

  it("rejects a changed hardening header value", async () => {
    const headers = Object.fromEntries(expected);
    headers["x-frame-options"] = "SAMEORIGIN";
    const problems = await withStubServer(headers, 200, (problems) => problems);
    expect(problems.join("\n")).toContain("header value differs from public/_headers: x-frame-options");
  });
});
