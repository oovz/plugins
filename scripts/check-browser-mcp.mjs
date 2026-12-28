import { readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile } from "./lib/files.mjs";
import { ROOT, SEMVER_PATTERN } from "./lib/marketplace.mjs";

// Keep both standalone skills and native bundles usable without a build step.
const references = "skills/debug-live-webextensions/references";
const pins = [
  {
    name: "chrome-devtools-mcp",
    version: "1.17.0",
    files: [`${references}/chromium.md`],
    pattern: /(chrome-devtools-mcp@|chrome-devtools-mcp\/blob\/chrome-devtools-mcp-v)[\w.+-]+/gu,
  },
  {
    name: "@mozilla/firefox-mcp",
    version: "0.11.2",
    files: [`${references}/firefox.md`, "plugins/browser-extension-debugger/codex.mcp.json"],
    pattern: /(@mozilla\/firefox-mcp@|mozilla\/firefox-mcp\/blob\/v)[\w.+-]+/gu,
  },
];

const [mode] = process.argv.slice(2);
if (process.argv.length > 3 || ![undefined, "--sync", "--latest"].includes(mode)) {
  throw new Error("usage: node scripts/check-browser-mcp.mjs [--sync|--latest]");
}

for (const { name, version, files, pattern } of pins) {
  if (!SEMVER_PATTERN.test(version)) throw new Error(`Invalid pin for ${name}: ${version}`);
  for (const file of files) {
    const target = path.join(ROOT, file);
    const source = await readFile(target, "utf8");
    const updated = source.replace(pattern, (_, prefix) => prefix + version);
    if (!updated.includes(`${name}@${version}`)) throw new Error(`Missing ${name} pin in ${file}`);
    if (updated === source) continue;
    if (mode !== "--sync") throw new Error(`Stale ${file}. Run node scripts/check-browser-mcp.mjs --sync`);
    await atomicWriteFile(target, updated, ROOT);
    console.log(`Updated ${file}`);
  }
  if (mode === "--latest") {
    const response = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2f")}/latest`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Cannot check ${name} on npm (HTTP ${response.status})`);
    const latest = await response.json();
    if (latest.name !== name || !SEMVER_PATTERN.test(latest.version)) throw new Error(`Invalid npm metadata for ${name}`);
    const warning = latest.version !== version ? "::warning::Review " : "";
    console.log(`${warning}${name} pinned at ${version}, npm latest is ${latest.version}`);
  }
}
