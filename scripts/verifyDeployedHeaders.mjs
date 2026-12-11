import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// The checked-in public/_headers file is the source of truth for the deployed security policy.
export function checkedInPolicy(headersUrl = new URL("../public/_headers", import.meta.url)) {
  const expected = new Map();
  for (const line of readFileSync(headersUrl, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z0-9-]+):\s*(\S.*?)\s*$/);
    if (match) expected.set(match[1].toLowerCase(), match[2]);
  }
  return expected;
}

const normalizeDirectives = (policy) =>
  new Set(
    policy
      .split(";")
      .map((directive) => directive.trim().replace(/\s+/g, " "))
      .filter(Boolean)
      .map((directive) => directive.toLowerCase())
  );

export function policyProblems(response, expected) {
  const problems = [];
  if (!response.ok) problems.push(`HTTP ${response.status} (expected a successful response)`);
  for (const [name, value] of expected) {
    const deployed = response.headers.get(name);
    if (deployed === null) {
      problems.push(`missing header: ${name}`);
      continue;
    }
    if (name === "content-security-policy") {
      const deployedDirectives = normalizeDirectives(deployed);
      for (const directive of normalizeDirectives(value)) {
        if (!deployedDirectives.has(directive)) problems.push(`CSP directive missing or weakened: ${directive}`);
      }
    } else if (deployed.trim().replace(/\s+/g, " ") !== value.replace(/\s+/g, " ")) {
      problems.push(`header value differs from public/_headers: ${name}`);
    }
  }
  return problems;
}

async function main() {
  const url = process.env.DEPLOY_URL ?? "https://3d-life-sim.pages.dev/";
  const expected = checkedInPolicy();
  let problems = [];
  for (let attempt = 1; attempt <= 6; attempt++) {
    const response = await fetch(url, { headers: { "cache-control": "no-cache" } });
    problems = policyProblems(response, expected);
    if (problems.length === 0) {
      console.log(`Security headers verified at ${url}`);
      process.exit(0);
    }
    if (attempt < 6) await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  console.error(`Deployed site at ${url} does not match the checked-in security policy:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
