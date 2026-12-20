import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");
export const EAO_SOURCE_PACKAGE = path.join(REPO_ROOT, "tools", "eao", "package.json");
export const EAO_PLUGIN_MANIFEST = path.join(REPO_ROOT, "plugins", "engineering-agent-orchestrator", "manifest.json");
export const EAO_STAGE_ROOT = path.join(REPO_ROOT, "release-build", "eao", "package");

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function listJsonFiles(root) {
  if (!(await exists(root))) return [];
  const files = [];
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile() && entry.name.endsWith(".json")) files.push(absolute);
    }
  }
  await walk(root);
  return files.sort();
}

export async function readEaoSourceVersions() {
  const [packageManifest, pluginManifest] = await Promise.all([
    readJson(EAO_SOURCE_PACKAGE),
    readJson(EAO_PLUGIN_MANIFEST),
  ]);
  return {
    packageManifest,
    pluginManifest,
    packageVersion: packageManifest.version,
    pluginVersion: pluginManifest.version,
  };
}

export async function assertEaoSourceVersionAlignment() {
  const versions = await readEaoSourceVersions();
  if (versions.packageVersion !== versions.pluginVersion) {
    throw new Error(
      `EAO version mismatch: @oovz/eao is ${versions.packageVersion}, ` +
      `but engineering-agent-orchestrator is ${versions.pluginVersion}`,
    );
  }
  return versions;
}

export async function assertEaoReleaseVersionAlignment({ requireStaged = false } = {}) {
  const versions = await assertEaoSourceVersionAlignment();
  const stagedManifestPath = path.join(EAO_STAGE_ROOT, "package.json");
  const stagedExists = await exists(stagedManifestPath);
  if (!stagedExists) {
    if (requireStaged) throw new Error(`missing staged EAO package: ${stagedManifestPath}`);
    return versions;
  }

  const stagedManifest = await readJson(stagedManifestPath);
  if (stagedManifest.version !== versions.packageVersion) {
    throw new Error(
      `staged @oovz/eao version ${stagedManifest.version ?? "<missing>"} ` +
      `does not match source version ${versions.packageVersion}`,
    );
  }
  if (stagedManifest.roleSourceVersion !== versions.pluginVersion) {
    throw new Error(
      `staged package roleSourceVersion ${stagedManifest.roleSourceVersion ?? "<missing>"} ` +
      `does not match plugin version ${versions.pluginVersion}`,
    );
  }
  if (stagedManifest.publishConfig?.provenance !== true) {
    throw new Error("staged @oovz/eao package must set publishConfig.provenance to true");
  }
  if (stagedManifest.sourceCommit !== undefined && !/^[a-f0-9]{40}$/iu.test(stagedManifest.sourceCommit)) {
    throw new Error("staged @oovz/eao package sourceCommit must be a 40-character Git commit SHA");
  }

  const payloadRoot = path.join(EAO_STAGE_ROOT, "payloads");
  const jsonFiles = await listJsonFiles(payloadRoot);
  let roleSourceManifestCount = 0;
  for (const filePath of jsonFiles) {
    const value = await readJson(filePath);
    if (!Object.hasOwn(value, "roleSourceVersion")) continue;
    roleSourceManifestCount += 1;
    if (value.roleSourceVersion !== versions.pluginVersion) {
      throw new Error(
        `${path.relative(REPO_ROOT, filePath)} declares roleSourceVersion ${value.roleSourceVersion}, ` +
        `expected ${versions.pluginVersion}`,
      );
    }
  }
  if (roleSourceManifestCount === 0) {
    throw new Error("staged EAO payloads do not identify their canonical role source version");
  }

  return { ...versions, stagedManifest, roleSourceManifestCount };
}
