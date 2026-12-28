#!/usr/bin/env node
import { createHash } from "node:crypto";
import { lstat, readFile, realpath, rmdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { renderHost, resolveHost } from "./lib/hosts.mjs";
import { assert, classifyCodexComponents, discoverMarketplace, inspectPlugin, json, ROOT, within } from "./lib/marketplace.mjs";
import { assertCatalogMatchesSchemas } from "./lib/schema.mjs";
import { acquireManagedLock, assertSafePath as assertManagedSafePath, capturePathAnchor, commitManagedOperation, isContained as isManagedContained, pathInfo } from "./lib/managed-files.mjs";
import { ANTIGRAVITY_SHADOW_MANIFESTS, antigravityPluginRoot, legacyAntigravityPluginRoot } from "./lib/host-paths.mjs";

export const USAGE = `Usage:
  node scripts/install.mjs <install|update|uninstall> --plugin <id> --host <host> --scope <project|user> [options]

Options:
  --mode <standalone|companion>    Required for Codex only
  --project <path>                 Project root (default: current directory)
  --dry-run                        Preflight and print actions without writing
  --force                          Replace conflicting unowned files; never modified owned files
  --help                           Show this help

Direct install hosts: codex, opencode, grok-build, cursor, antigravity (CLI agy), portable-agent-skills.
Grok Build (Agents Window) and Cursor share the same installation. Use grok-build or cursor.
Use native installation for Claude Code, Devin, and Oh My Pi.`;

function parseArgs(argv) {
  if (argv.includes("--help") || argv.includes("-h")) return { help: true };
  const operation = argv.shift();
  if (!["install", "update", "uninstall"].includes(operation)) throw new Error("first argument must be install, update, or uninstall");
  const values = {};
  const flags = new Set();
  while (argv.length) {
    const token = argv.shift();
    if (["--dry-run", "--force"].includes(token)) {
      if (flags.has(token)) throw new Error(`${token} may only be specified once`);
      flags.add(token);
    } else if (["--plugin", "--host", "--scope", "--mode", "--project"].includes(token)) {
      if (values[token]) throw new Error(`${token} may only be specified once`);
      const value = argv.shift();
      if (!value || value.startsWith("--")) throw new Error(`${token} requires a value`);
      values[token] = value;
    } else throw new Error(`unknown argument: ${token}`);
  }
  for (const required of ["--plugin", "--host", "--scope"]) if (!values[required]) throw new Error(`${required} is required`);
  if (!values["--plugin"].match(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)) throw new Error("--plugin must be a lowercase kebab-case id");
  if (!values["--host"].match(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)) throw new Error("--host must be a lowercase kebab-case id");
  if (!["project", "user"].includes(values["--scope"])) throw new Error("--scope must be project or user");
  const host = resolveHost(values["--host"]);
  if (values["--host"] === "codex") {
    if (!["standalone", "companion"].includes(values["--mode"])) throw new Error("Codex requires --mode standalone or --mode companion");
  } else if (values["--mode"]) throw new Error("--mode is only valid for Codex");
  if (values["--project"] && values["--scope"] !== "project") throw new Error("--project is only valid with --scope project");
  if (operation === "uninstall" && flags.has("--force")) throw new Error("--force cannot bypass ownership checks during uninstall");
  return {
    operation,
    plugin: values["--plugin"],
    host: host.id,
    scope: values["--scope"],
    mode: values["--mode"] ?? null,
    project: values["--project"],
    dryRun: flags.has("--dry-run"),
    force: flags.has("--force")
  };
}

function homeDirectory(env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  assert(home, "a home directory is required for user installs");
  return path.resolve(home);
}

function openCodeUserRoot(env, home) {
  return path.resolve(env.OPENCODE_CONFIG_DIR || path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "opencode"));
}

async function resolveOpenCodeUserEnv(env) {
  const home = homeDirectory(env);
  const config = openCodeUserRoot(env, home);
  if (!(await pathInfo(config))?.isSymbolicLink()) return env;

  // Pin only the final config directory link. Use the target for both ownership
  // and writes, keeping the usual checks on ancestors and managed descendants.
  if (isManagedContained(home, config)) {
    await assertManagedSafePath(home, path.dirname(config), home);
    const [realHome, target] = await Promise.all([realpath(home), realpath(config)]);
    if (isManagedContained(realHome, target)) {
      return { ...env, OPENCODE_CONFIG_DIR: path.join(home, path.relative(realHome, target)) };
    }
  }
  throw new Error(`OpenCode config link and target must both be inside your home directory: ${config}. Set OPENCODE_CONFIG_DIR to the trusted real directory for install, update and uninstall.`);
}

function identity(args) {
  return { plugin: args.plugin, host: args.host, scope: args.scope, mode: args.mode ?? null };
}

function sameIdentity(entry, expected) {
  return entry.plugin === expected.plugin && entry.host === expected.host && entry.scope === expected.scope && (entry.mode ?? null) === (expected.mode ?? null);
}

function ownershipKey(file) {
  const normalized = path.resolve(file);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function portableDestinationKey(file) {
  return path.resolve(file).normalize("NFC").toLowerCase();
}

function mapArtifacts(artifacts, predicate, destination) {
  return artifacts.filter((artifact) => predicate(artifact.path)).map((artifact) => ({ ...artifact, destination: destination(artifact.path) }));
}

function resolveOwnershipContext(args, env = process.env, cwd = process.cwd()) {
  const home = homeDirectory(env);
  const project = path.resolve(args.project ?? cwd);
  const scopeRoot = args.scope === "project" ? project : home;
  const stateBase = path.resolve(env.XDG_STATE_HOME || path.join(home, ".local", "state"), "oovz-plugins");
  const projectKey = createHash("sha256").update(project).digest("hex").slice(0, 24);
  const recordRoot = args.scope === "project" ? path.join(stateBase, "projects", projectKey) : path.join(stateBase, "user");
  const stateAnchor = isManagedContained(home, stateBase) ? home : stateBase;
  const trustedRoots = new Set([recordRoot]);
  const prunableRoots = [];
  if (args.host === "codex") {
    trustedRoots.add(args.scope === "project" ? path.join(project, ".codex", "agents") : path.join(path.resolve(env.CODEX_HOME || path.join(home, ".codex")), "agents"));
    if (args.mode === "standalone") trustedRoots.add(args.scope === "project" ? path.join(project, ".agents", "skills") : path.join(home, ".agents", "skills"));
  } else if (args.host === "opencode") {
    trustedRoots.add(args.scope === "project" ? path.join(project, ".opencode") : openCodeUserRoot(env, home));
  } else if (args.host === "cursor") {
    trustedRoots.add(args.scope === "project" ? path.join(project, ".cursor") : path.join(home, ".cursor"));
  } else if (args.host === "antigravity") {
    prunableRoots.push(antigravityPluginRoot(args.scope, project, home, args.plugin));
    // Previous user installs are removal candidates only. The normal update
    // transaction writes the current bundle and retires unchanged owned files.
    if (args.scope === "user" && (args.operation === "update" || args.operation === "uninstall")) {
      prunableRoots.push(legacyAntigravityPluginRoot(home, args.plugin));
    }
    for (const root of prunableRoots) trustedRoots.add(root);
  } else if (args.host === "portable-agent-skills") {
    trustedRoots.add(path.join(scopeRoot, ".agents", "skills"));
  }
  return {
    home,
    project,
    scopeRoot,
    recordRoot,
    recordFile: path.join(recordRoot, "ownership.json"),
    trustedRoots: [...trustedRoots].map((root) => path.resolve(root)),
    rootAnchors: Object.fromEntries([...trustedRoots].map((root) => {
      const resolved = path.resolve(root);
      const selectedStateBase = path.resolve(env.XDG_STATE_HOME || path.join(home, ".local", "state"));
      const anchor = isManagedContained(selectedStateBase, resolved)
        ? stateAnchor
        : args.scope === "project" && isManagedContained(project, resolved)
          ? project
          : isManagedContained(home, resolved) ? home : resolved;
      return [resolved, path.resolve(anchor)];
    })),
    stateAnchor,
    prunableRoots: prunableRoots.map((root) => path.resolve(root)),
    identity: identity(args)
  };
}

export function resolveInstallPlan(plugin, args, env = process.env, cwd = process.cwd()) {
  const codexComponents = args.host === "codex" ? classifyCodexComponents(plugin.manifest.components) : null;
  if (args.host === "codex") {
    assert(plugin.manifest.hosts?.codex?.enabled === true, `${plugin.manifest.id} does not enable host codex`);
    assert(codexComponents.invalidDestinations.length === 0, `Codex host files must target declared skill support paths: ${codexComponents.invalidDestinations.map((file) => file.id).join(", ")}`);
    const hasStandaloneSkills = codexComponents.standaloneSkills.length > 0;
    const hasCompanionAgents = codexComponents.companionAgents.length > 0;
    const nativeCodexFiles = codexComponents.nativeFiles;
    if (args.mode === "companion" && !hasCompanionAgents) {
      if (nativeCodexFiles.length > 0) {
        throw new Error(`Codex companion mode cannot install "${plugin.manifest.displayName}": it declares native Codex host files (${nativeCodexFiles.map((file) => file.id).join(", ")}) but no companion agents. Install the native Codex plugin through its marketplace; there is no companion artifact to install.`);
      }
      if (hasStandaloneSkills) {
        throw new Error(`Codex companion mode is unavailable for the skill-only plugin "${plugin.manifest.displayName}". Install its skill through the native Codex marketplace, or use standalone mode when native plugin support is unavailable.`);
      }
      throw new Error(`Codex companion mode cannot install "${plugin.manifest.displayName}": it declares no companion agents or standalone skills.`);
    }
  }
  const rendered = renderHost(plugin, args.host, { allowCompanion: args.host === "codex" && args.mode === "companion" });
  const context = resolveOwnershipContext(args, env, cwd);
  const { home, project, scopeRoot, recordRoot, recordFile } = context;
  const files = [];
  const trustedRoots = new Set(context.trustedRoots);
  const notices = [];

  if (args.host === "claude-code") {
    throw new Error(`Claude Code manages its plugin cache. Run "claude plugin marketplace add ${plugin.marketplace.repository}" then "claude plugin install ${plugin.manifest.id}@${plugin.marketplace.id}".`);
  }
  if (args.host === "devin") {
    throw new Error(`Devin manages its plugin installs. From this checkout, run "devin plugins install --local ./adapters/devin/${plugin.manifest.id}". For the Desktop install, see README.md.`);
  }
  if (args.host === "oh-my-pi") {
    const scope = args.scope === "project" ? " --scope project" : "";
    throw new Error(`Oh My Pi manages marketplace installs. Run "omp plugin marketplace add ${plugin.marketplace.repository}" then "omp plugin install${scope} ${plugin.manifest.id}@${plugin.marketplace.id}".`);
  }

  if (args.host === "codex") {
    const agentRoot = args.scope === "project"
      ? path.join(project, ".codex", "agents")
      : path.join(path.resolve(env.CODEX_HOME || path.join(home, ".codex")), "agents");
    const skillRoot = args.scope === "project" ? path.join(project, ".agents", "skills") : path.join(home, ".agents", "skills");
    files.push(...mapArtifacts(rendered.artifacts, (relative) => relative.startsWith("companion/agents/"), (relative) => path.join(agentRoot, relative.slice("companion/agents/".length))));
    if (args.mode === "standalone") {
      const unsupported = codexComponents.nativeFiles;
      if (unsupported.length) {
        const alternative = codexComponents.companionAgents.length > 0
          ? "use the native plugin plus --mode companion"
          : "install the native Codex plugin through its marketplace";
        throw new Error(`Codex standalone cannot install native host files (${unsupported.map((file) => file.id).join(", ")}); ${alternative}`);
      }
      if (codexComponents.standaloneSkills.length === 0) {
        throw new Error(`Codex standalone cannot install "${plugin.manifest.displayName}": it declares no standalone skills; use companion mode for its custom agents.`);
      }
      files.push(...mapArtifacts(rendered.artifacts, (relative) => relative.startsWith("skills/"), (relative) => path.join(skillRoot, relative.slice("skills/".length))));
    } else if (codexComponents.nativeFiles.length > 0) {
      notices.push("Codex companion mode installs agent TOMLs only; native plugin host files must already be installed by the Codex plugin marketplace.");
    }
  } else if (args.host === "opencode") {
    const configRoot = args.scope === "project" ? path.join(project, ".opencode") : openCodeUserRoot(env, home);
    files.push(...mapArtifacts(rendered.artifacts, (relative) => relative.startsWith(".opencode/"), (relative) => path.join(configRoot, relative.slice(".opencode/".length))));
  } else if (args.host === "cursor") {
    if (rendered.artifacts.some((artifact) => artifact.path.startsWith("commands/"))) {
      throw new Error(`Grok Build (Agents Window) / Cursor direct installation cannot install commands for "${plugin.manifest.displayName}". Install the complete native plugin through its marketplace.`);
    }
    const configRoot = args.scope === "project" ? path.join(project, ".cursor") : path.join(home, ".cursor");
    files.push(...mapArtifacts(rendered.artifacts, (relative) => relative.startsWith("skills/") || relative.startsWith("agents/"), (relative) => path.join(configRoot, relative)));
  } else if (args.host === "antigravity") {
    const bundleRoot = antigravityPluginRoot(args.scope, project, home, plugin.manifest.id);
    files.push(...rendered.artifacts.map((artifact) => ({ ...artifact, destination: path.join(bundleRoot, artifact.path) })));
  } else if (args.host === "portable-agent-skills") {
    files.push(...mapArtifacts(rendered.artifacts, (relative) => relative.startsWith(".agents/"), (relative) => path.join(scopeRoot, relative)));
  } else throw new Error(`direct install is not supported for host ${args.host}`);

  const destinations = new Set();
  for (const file of files) {
    file.destination = path.resolve(file.destination);
    const key = portableDestinationKey(file.destination);
    assert(!destinations.has(key), `install plan contains duplicate destination ${file.destination}`);
    destinations.add(key);
    file.sha256 = createHash("sha256").update(file.content).digest("hex");
  }
  assert(files.length > 0, "install plan contains no files");
  return {
    files,
    recordFile,
    recordRoot,
    stateAnchor: context.stateAnchor,
    rootAnchors: context.rootAnchors,
    trustedRoots: [...trustedRoots].map((root) => path.resolve(root)),
    prunableRoots: context.prunableRoots,
    identity: identity(args),
    notices
  };
}

async function retainPlanAnchors(plan) {
  const stateAnchor = plan.stateAnchor ? await capturePathAnchor(plan.stateAnchor) : undefined;
  const rootAnchors = Object.fromEntries(await Promise.all(Object.entries(plan.rootAnchors ?? {}).map(async ([root, anchor]) => [root, await capturePathAnchor(anchor)])));
  return { ...plan, ...(stateAnchor ? { stateAnchor } : {}), rootAnchors };
}

async function readRecord(file) {
  try {
    const value = JSON.parse(await readFile(file, "utf8"));
    assert(value?.schemaVersion === 1 && value.files && typeof value.files === "object" && !Array.isArray(value.files), `invalid ownership record ${file}`);
    const entries = Object.entries(value.files);
    assert(entries.length <= 10000, `ownership record has too many entries: ${file}`);
    const portablePaths = new Set();
    for (const [destination, entry] of entries) {
      assert(path.isAbsolute(destination) && path.normalize(destination) === destination, `ownership record contains a non-canonical absolute path: ${destination}`);
      const portable = portableDestinationKey(destination);
      assert(!portablePaths.has(portable), `ownership record contains a cross-platform path collision: ${destination}`);
      portablePaths.add(portable);
      assert(entry && typeof entry === "object" && typeof entry.plugin === "string" && typeof entry.version === "string" && typeof entry.host === "string", `ownership record contains invalid metadata for ${destination}`);
      const allowedEntryKeys = ["host", "mode", "plugin", "scope", "sha256", "version"];
      assert(JSON.stringify(Object.keys(entry).sort()) === JSON.stringify(allowedEntryKeys), `ownership record contains obsolete or unknown metadata for ${destination}`);
      assert(["project", "user"].includes(entry.scope) && (entry.mode === null || typeof entry.mode === "string"), `ownership record contains invalid scope/mode for ${destination}`);
      assert(/^[a-f0-9]{64}$/.test(entry.sha256), `ownership record contains an invalid hash for ${destination}`);
    }
    return value;
  } catch (error) {
    if (error.code === "ENOENT") return { schemaVersion: 1, files: {} };
    throw error;
  }
}

async function assertNoSymlinkPath(target, trustedRoot, anchor = undefined) {
  return assertManagedSafePath(trustedRoot, target, anchor);
}

function planAnchor(plan, root) {
  const resolved = path.resolve(root);
  if (plan.rootAnchors?.[resolved]) return plan.rootAnchors[resolved];
  const related = Object.entries(plan.rootAnchors ?? {}).find(([candidate]) => isManagedContained(candidate, resolved) || isManagedContained(resolved, candidate));
  return related?.[1] ?? plan.stateAnchor;
}

export async function acquireOwnershipRecordLock(plan) {
  try {
    return await acquireManagedLock(plan.recordFile, { anchor: plan.stateAnchor });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Managed installation is busy")) {
      throw new Error(error.message.replace("Managed installation is busy", "ownership record is busy"));
    }
    throw error;
  }
}

function trustedRootFor(destination, roots) {
  const candidates = roots.filter((root) => {
    const relative = path.relative(root, destination);
    return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
  }).sort((a, b) => b.length - a.length);
  assert(candidates.length > 0, `destination is outside trusted roots: ${destination}`);
  return candidates[0];
}

async function fileHash(file) {
  try {
    const info = await lstat(file);
    if (info.isSymbolicLink() || !info.isFile()) throw new Error(`owned destination is not a regular file: ${file}`);
    return createHash("sha256").update(await readFile(file)).digest("hex");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function preflight(args, plan, record) {
  await assertNoSymlinkPath(plan.recordFile, plan.recordRoot, plan.stateAnchor);
  const owned = Object.entries(record.files).filter(([, entry]) => sameIdentity(entry, plan.identity));
  if (args.operation === "install" && owned.length) throw new Error("this plugin/host/scope is already installed; use update");
  if (args.operation !== "install" && owned.length === 0) throw new Error("no matching owned installation was found");
  for (const [destination, entry] of owned) {
    const root = trustedRootFor(destination, plan.trustedRoots);
    await assertNoSymlinkPath(destination, root, planAnchor(plan, root));
    const actual = await fileHash(destination);
    if (actual !== null && actual !== entry.sha256) {
      throw new Error(`Owned file was modified: ${destination}. Move it outside the managed directory to keep your edits, then rerun ${args.operation} with the same options.`);
    }
  }

  const writes = args.operation === "uninstall" ? [] : plan.files;
  const planned = new Set(writes.map((file) => ownershipKey(file.destination)));
  for (const file of writes) {
    const root = trustedRootFor(file.destination, plan.trustedRoots);
    await assertNoSymlinkPath(file.destination, root, planAnchor(plan, root));
    if (args.host === "antigravity" && file.path === "plugin.json") {
      for (const relative of ANTIGRAVITY_SHADOW_MANIFESTS) {
        const manifest = path.join(root, relative);
        await assertNoSymlinkPath(manifest, root, planAnchor(plan, root));
        if (await pathInfo(manifest)) throw new Error(`Antigravity would ignore the installed plugin.json because this manifest takes precedence: ${manifest}`);
      }
    }
    const owner = record.files[ownershipKey(file.destination)];
    if (owner && !sameIdentity(owner, plan.identity)) throw new Error(`destination is owned by another plugin or install mode: ${file.destination}`);
    const current = await fileHash(file.destination);
    if (!owner && current !== null && !args.force) throw new Error(`destination already exists and is unowned (use --force to replace): ${file.destination}`);
  }
  const removals = owned.map(([destination]) => destination).filter((destination) => !planned.has(ownershipKey(destination)));
  return { writes, removals, owned };
}

async function commit(plan, record, actions, operation = "install") {
  const newRecord = structuredClone(record);
  for (const [destination] of actions.owned) delete newRecord.files[destination];
  for (const file of actions.writes) {
    newRecord.files[ownershipKey(file.destination)] = { ...plan.identity, version: file.version, sha256: file.sha256 };
  }
  for (const file of actions.writes) newRecord.files[ownershipKey(file.destination)].version ??= plan.version;
  const writes = actions.writes.map((file) => ({
    ...file,
    rootPath: trustedRootFor(file.destination, plan.trustedRoots),
    mode: file.executable ? 0o755 : 0o644,
  }));
  const removals = actions.removals.map((destination) => ({
    destination,
    rootPath: trustedRootFor(destination, plan.trustedRoots),
  }));
  return commitManagedOperation(operation, {
    statePath: plan.recordFile,
    stateAnchor: plan.stateAnchor,
    nextState: newRecord,
    writes,
    removals,
    roots: {},
    requireRoots: true,
    rootAnchors: plan.rootAnchors,
  }, { lockHeld: true });
}

async function pruneEmptyOwnedDirectories(plan, removals) {
  const candidates = new Map();
  for (const destination of removals) {
    const root = trustedRootFor(destination, plan.trustedRoots);
    let current = path.dirname(destination);
    while (ownershipKey(current) !== ownershipKey(root)) {
      within(root, current, "owned directory");
      candidates.set(portableDestinationKey(current), { directory: current, root });
      current = path.dirname(current);
    }
  }
  const ordered = [...candidates.values()].sort((a, b) => b.directory.length - a.directory.length || b.directory.localeCompare(a.directory));
  for (const { directory, root } of ordered) {
    await assertNoSymlinkPath(directory, root, planAnchor(plan, root));
    try {
      const info = await lstat(directory);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(`refusing to prune a non-directory install path: ${directory}`);
      await rmdir(directory);
    } catch (error) {
      if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error;
    }
  }
  for (const directory of plan.prunableRoots ?? []) {
    if (!removals.some((destination) => isManagedContained(directory, destination))) continue;
    const boundary = path.dirname(directory);
    await assertNoSymlinkPath(directory, boundary, planAnchor(plan, boundary));
    try {
      const info = await lstat(directory);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(`refusing to prune a non-directory install path: ${directory}`);
      await rmdir(directory);
    } catch (error) {
      if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error;
    }
  }
}

export async function runInstaller(argv, options = {}) {
  const root = path.resolve(options.root ?? ROOT);
  const inputEnv = options.env ?? process.env;
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const stdout = options.stdout ?? process.stdout;
  const args = parseArgs([...argv]);
  if (args.help) { stdout.write(`${USAGE}\n`); return; }
  const env = args.host === "opencode" && args.scope === "user" ? await resolveOpenCodeUserEnv(inputEnv) : inputEnv;
  let plan;
  if (args.operation === "uninstall") {
    const context = resolveOwnershipContext(args, env, cwd);
    plan = { ...context, files: [], notices: [], version: null };
  } else {
    const catalog = await discoverMarketplace(root);
    await assertCatalogMatchesSchemas(catalog);
    const found = catalog.plugins.find((plugin) => plugin.manifest.id === args.plugin);
    if (!found) throw new Error(`unknown plugin: ${args.plugin}`);
    const plugin = await inspectPlugin(found);
    plan = resolveInstallPlan(plugin, args, env, cwd);
    plan.version = plugin.manifest.version;
    for (const file of plan.files) file.version = plugin.manifest.version;
  }
  plan = await retainPlanAnchors(plan);
  const releaseLock = args.dryRun ? null : await acquireOwnershipRecordLock(plan);
  try {
    await assertNoSymlinkPath(plan.recordFile, plan.recordRoot, plan.stateAnchor);
    const record = await readRecord(plan.recordFile);
    const actions = await preflight(args, plan, record);
    for (const notice of plan.notices) stdout.write(`note: ${notice}\n`);
    const prefix = args.dryRun ? "would " : "";
    for (const { destination } of actions.writes) stdout.write(`${prefix}write ${destination}\n`);
    for (const destination of actions.removals) stdout.write(`${prefix}remove ${destination}\n`);
    if (!args.dryRun) {
      const commitResult = await commit(plan, record, actions, args.operation);
      for (const failure of commitResult?.cleanupFailures ?? []) stdout.write(`warning: cleanup incomplete; retained ${failure.operation} at ${failure.path}: ${failure.message}\n`);
      await pruneEmptyOwnedDirectories(plan, actions.removals);
    }
  } finally {
    if (releaseLock) await releaseLock();
  }
  stdout.write(`${args.dryRun ? "dry-run complete" : `${args.operation} complete`}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runInstaller(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = 1;
  });
}
