#!/usr/bin/env node
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { npmVersionsForRelease, prepareEaoRelease } from "./lib/eao-release-metadata.mjs";

async function main(args) {
  const [tag, repository, releasesFile, outputDirectory] = args;
  if (args.length !== 4) throw new Error("usage: node scripts/prepare-eao-release.mjs <tag> <owner/repo> <releases.json> <output-directory>");
  const releases = JSON.parse(await readFile(releasesFile, "utf8")).flat();
  const { plan, packageName, body } = await prepareEaoRelease({
    root: process.cwd(), tag, repository,
    releases,
    publishedVersions: await npmVersionsForRelease(tag, releases),
    sourceCommit: process.env.EAO_SOURCE_COMMIT,
  });
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(path.join(outputDirectory, "notes.md"), body);
  await writeFile(path.join(outputDirectory, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, [
      `package_name=${packageName}`, `version=${plan.version}`, `npm_tag=${plan.npmTag}`,
      `make_latest=${plan.makeLatest}`, `prerelease=${plan.prerelease}`,
      `source_commit=${plan.sourceCommit}`, "",
    ].join("\n"));
  }
  process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = 1;
  });
}
