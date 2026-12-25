import { execFileSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { runGenerator } from "./generate.mjs";
import { ROOT } from "./lib/marketplace.mjs";

// A host-specific build replaces the entire target directory, removing stale bundles.
await runGenerator(["build", "--all", "--host", "antigravity"]);
const directory = path.join(ROOT, "dist", "antigravity");
const bundles = await readdir(directory);
if (!bundles.length) throw new Error("No Antigravity plugins to validate");
for (const bundle of bundles) {
  execFileSync("agy", ["plugin", "validate", path.join(directory, bundle), "--strict"], { stdio: "inherit" });
}
