#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { assertEaoPromotion } from "./lib/eao-release-metadata.mjs";

const [planFile, packageFile] = process.argv.slice(2);
try {
  if (process.argv.length !== 4) throw new Error("usage: node scripts/check-eao-promotion.mjs <plan.json> <published-package.json>");
  const plan = JSON.parse(await readFile(planFile, "utf8"));
  const publishedPackage = JSON.parse(await readFile(packageFile, "utf8"));
  console.log(`Verified published identity for ${assertEaoPromotion(plan, publishedPackage)}.`);
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
}
