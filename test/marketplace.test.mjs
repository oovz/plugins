import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, lstat, mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runGenerator } from "../scripts/generate.mjs";
import { discoverMarketplace, inspectPlugin, parseFrontmatter } from "../scripts/lib/marketplace.mjs";
import { allHostTargets, codexPluginManifest, renderHost } from "../scripts/lib/hosts.mjs";
import { assertKnownOhMyPiTools, validateRepository } from "../scripts/validate.mjs";
import { createFixtureMarketplace, execFileAsync, readJson } from "./helpers.mjs";

const silent = { write() {} };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function addSchemas(root) {
  await cp(path.join(ROOT, "schemas"), path.join(root, "schemas"), { recursive: true });
}

async function copyCanonicalRepository(root) {
  await cp(path.join(ROOT, "marketplace.json"), path.join(root, "marketplace.json"));
  await cp(path.join(ROOT, "schemas"), path.join(root, "schemas"), { recursive: true });
  await cp(path.join(ROOT, "plugins"), path.join(root, "plugins"), { recursive: true });
  await cp(path.join(ROOT, "skills"), path.join(root, "skills"), { recursive: true });
}

async function treeDigest(directory) {
  const hash = createHash("sha256");
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else {
        hash.update(path.relative(directory, absolute).split(path.sep).join("/"));
        hash.update(await readFile(absolute));
      }
    }
  }
  await walk(directory);
  return hash.digest("hex");
}

test("packaging preserves binary skill assets", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-binary-assets-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await copyCanonicalRepository(root);
  const asset = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const assetDirectory = path.join(root, "skills", "tauri-v2-desktop", "assets");
  await mkdir(assetDirectory);
  await writeFile(path.join(assetDirectory, "logo.png"), asset);

  await runGenerator(["build", "--plugin", "tauri-v2-development", "--host", "portable-agent-skills"], { root, stdout: silent });
  const packagedAsset = path.join(root, "dist", "portable-agent-skills", "tauri-v2-development", ".agents", "skills", "tauri-v2-desktop", "assets", "logo.png");
  assert.deepEqual(await readFile(packagedAsset), asset);
});

test("a cataloged skill can remain standalone without a plugin bundle", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-standalone-skill-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "temporary-bundle", version: "1.0.0" }]);
  const marketplaceFile = path.join(root, "marketplace.json");
  const marketplace = await readJson(marketplaceFile);
  marketplace.plugins = [];
  await writeFile(marketplaceFile, `${JSON.stringify(marketplace, null, 2)}\n`);

  const result = await validateRepository(root);
  assert.equal(result.plugins.length, 0);
  assert.deepEqual(result.skills.map((skill) => skill.id), ["temporary-bundle-skill"]);
});

test("plugin bundles reject uncataloged skill references", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-uncataloged-skill-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "bundle-plugin", version: "1.0.0" }]);
  const manifestFile = path.join(root, "plugins", "bundle-plugin", "manifest.json");
  const manifest = await readJson(manifestFile);
  manifest.components.skills = ["missing-skill"];
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

  await assert.rejects(validateRepository(root), /references uncataloged skill missing-skill/);
});

test("Codex MCP validation rejects the obsolete snake_case wrapper", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-mcp-wrapper-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await copyCanonicalRepository(root);
  await writeFile(path.join(root, "plugins", "browser-extension-debugger", "codex.mcp.json"), "{\"mcp_servers\":{\"browser-extension-firefox\":{\"command\":\"npx\"}}}\n");
  await assert.rejects(validateRepository(root), /must declare at least one MCP server/u);
});

test("Codex keeps complete listing text without inventing a starter prompt", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-listing-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "debug-tools", version: "1.0.0", options: { skillId: "inspect-panel" } }]);
  const file = path.join(root, "plugins", "debug-tools", "manifest.json");
  const manifest = await readJson(file);
  manifest.displayName = "A".repeat(79) + "🔧";
  manifest.description = "Inspect  the active browser panel and report rendering errors.";
  await writeFile(file, JSON.stringify(manifest));
  const { plugins } = await validateRepository(root);
  const listing = codexPluginManifest(plugins[0]).interface;
  assert.equal(listing.displayName, manifest.displayName);
  assert.equal(listing.shortDescription, manifest.description);
  assert.equal(listing.defaultPrompt, undefined);

  manifest.shortDescription = "B".repeat(239) + "🔧";
  manifest.description += "\nCheck the console.";
  await writeFile(file, JSON.stringify(manifest));
  await runGenerator(["build", "--all", "--host", "codex"], { root, stdout: silent });
  const built = await readJson(path.join(root, "dist/codex/debug-tools/.codex-plugin/plugin.json"));
  assert.equal(built.interface.shortDescription, manifest.shortDescription);
  assert.equal(built.interface.longDescription, manifest.description);
});

test("Codex plugin starters are independent of bundled skill order", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-prompts-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [
    { id: "tools", version: "1.0.0", options: { skillId: "check-build" } },
    { id: "debug", version: "1.0.0", options: { skillId: "inspect-panel" } },
  ]);
  const file = path.join(root, "plugins", "tools", "manifest.json");
  const manifest = await readJson(file);
  const prompts = ["Check the build.", "Inspect the panel."];
  manifest.hosts.codex.defaultPrompt = prompts;
  for (const skills of [["check-build", "inspect-panel"], ["inspect-panel", "check-build"]]) {
    manifest.components.skills = skills;
    await writeFile(file, JSON.stringify(manifest));
    await runGenerator(["build", "--plugin", "tools", "--host", "codex"], { root, stdout: silent });
    const built = await readJson(path.join(root, "dist/codex/tools/.codex-plugin/plugin.json"));
    assert.deepEqual(built.interface.defaultPrompt, prompts);
  }
});

test("OpenAI packages count the plugin prefix and colon for every bundled skill", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-skill-name-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = "tools";
  const skillId = "x".repeat(58);
  await createFixtureMarketplace(root, [
    { id, version: "1.0.0", options: { skillId } },
    { id: "alt", version: "1.0.0", options: { skillId: `${skillId}y` } },
  ]);
  const { plugins } = await validateRepository(root);
  const plugin = plugins[0];
  plugin.manifest.components.skills.push(`${skillId}y`);
  await writeFile(plugin.manifestFile, JSON.stringify(plugin.manifest));
  await assert.rejects(validateRepository(root), /tools:.*at most 64/);
});

test("Codex rejects invalid listing text before generation instead of clipping it", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-invalid-listing-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "debug-tools", version: "1.0.0" }]);
  const file = path.join(root, "plugins", "debug-tools", "manifest.json");
  const manifest = await readJson(file);
  for (const [fields, expected] of [
    [{ displayName: "a".repeat(81) }, /displayName.*80/],
    [{ shortDescription: "a".repeat(241) }, /shortDescription.*240/],
    [{ description: "a".repeat(241) }, /shortDescription.*240/],
    [{ description: "Two\nlines" }, /shortDescription.*single-line/],
    [{ shortDescription: "Short", description: "Invalid\ttext" }, /description.*control/],
    [{ shortDescription: "Hidden\u200bspace" }, /shortDescription.*unsupported invisible/],
    [{ hosts: { codex: { ...manifest.hosts.codex, defaultPrompt: ["Check\nbuilds"] } } }, /defaultPrompt.*single-line/],
    [{ hosts: { codex: { ...manifest.hosts.codex, defaultPrompt: ["Check  builds", "Check builds"] } } }, /defaultPrompt.*duplicate/],
  ]) {
    await writeFile(file, JSON.stringify({ ...manifest, ...fields }));
    await assert.rejects(validateRepository(root), expected);
  }
  // A companion-only Codex target emits no listing.
  manifest.hosts = { codex: manifest.hosts.codex, "claude-code": manifest.hosts["claude-code"] };
  manifest.components.skills = [];
  manifest.displayName = "a".repeat(81);
  manifest.description = "Two\nlines";
  await writeFile(file, JSON.stringify(manifest));
  await validateRepository(root);
});

test("Codex capability metadata is explicit, scoped, and single-line", async (t) => {
  const cases = [
    ["wrong-host", (manifest) => { manifest.hosts["claude-code"].capabilities = ["Deploy production"]; }, /only valid for the codex host/],
    ["missing", (manifest) => { delete manifest.hosts.codex.capabilities; }, /hosts\.codex\.capabilities must contain 1-20 entries/],
    ["newline", (manifest) => { manifest.hosts.codex.capabilities = ["Read\nWrite"]; }, /single-line text/],
    ["line-separator", (manifest) => { manifest.hosts.codex.capabilities = ["Read\u2028Write"]; }, /single-line text/],
    ["control", (manifest) => { manifest.hosts.codex.capabilities = ["Read\u0007Write"]; }, /single-line text/],
    ["zero-width", (manifest) => { manifest.hosts.codex.capabilities = ["Read\u200BWrite"]; }, /unsupported invisible/],
    ["word-joiner", (manifest) => { manifest.hosts.codex.capabilities = ["Read\u2060Write"]; }, /unsupported invisible/],
    ["bidi-override", (manifest) => { manifest.hosts.codex.capabilities = ["Read\u202EWrite"]; }, /unsupported invisible/],
    ["byte-order-mark", (manifest) => { manifest.hosts.codex.capabilities = ["\uFEFFRead"]; }, /unsupported invisible/],
    ["unattached-joiner", (manifest) => { manifest.hosts.codex.capabilities = ["Read\u200DWrite"]; }, /unattached zero-width joiner/],
    ["one-sided-joiner-prefix", (manifest) => { manifest.hosts.codex.capabilities = ["Read\u200D💻"]; }, /unsupported invisible/],
    ["one-sided-joiner-suffix", (manifest) => { manifest.hosts.codex.capabilities = ["👩\u200DWrite"]; }, /unsupported invisible/],
    ["emoji-tag", (manifest) => { manifest.hosts.codex.capabilities = ["Read\u{E0061}"]; }, /unsupported invisible/],
    ["invalid-variation-selector", (manifest) => { manifest.hosts.codex.capabilities = ["Read\uFE0F"]; }, /unsupported invisible/],
    ["unpaired-surrogate", (manifest) => { manifest.hosts.codex.capabilities = ["Read\uD800"]; }, /well-formed Unicode/],
    ["canonical-duplicate", (manifest) => { manifest.hosts.codex.capabilities = ["é", "e\u0301"]; }, /duplicates after normalization/],
    ["compatibility-duplicate", (manifest) => { manifest.hosts.codex.capabilities = ["Read", "Ｒｅａｄ"]; }, /duplicates after normalization/],
    ["empty-normalized", (manifest) => { manifest.hosts.codex.capabilities = [" \t"]; }, /must not be empty after normalization/],
    ["too-long", (manifest) => { manifest.hosts.codex.capabilities = ["x".repeat(121)]; }, /at most 120 characters/],
    ["too-many", (manifest) => { manifest.hosts.codex.capabilities = Array.from({ length: 21 }, (_, index) => `capability-${index}`); }, /must contain 1-20 entries/]
  ];
  for (const [name, mutate, expected] of cases) {
    const root = await mkdtemp(path.join(os.tmpdir(), `oovz-codex-capability-${name}-`));
    t.after(() => rm(root, { recursive: true, force: true }));
    await createFixtureMarketplace(root, [{ id: "capability-plugin", version: "1.0.0" }]);
    const manifestFile = path.join(root, "plugins", "capability-plugin", "manifest.json");
    const manifest = await readJson(manifestFile);
    mutate(manifest);
    await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    await assert.rejects(validateRepository(root), expected);
  }

  const supportedRoot = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-capability-supported-"));
  t.after(() => rm(supportedRoot, { recursive: true, force: true }));
  await createFixtureMarketplace(supportedRoot, [{ id: "supported-capabilities", version: "1.0.0", options: { codexCapabilities: ["读取文件", "Deploy 👩‍💻", "Review 👩🏽‍💻"] } }]);
  await validateRepository(supportedRoot);

  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-capability-renderer-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "renderer-plugin", version: "1.0.0" }]);
  const catalog = await discoverMarketplace(root);
  const plugin = await inspectPlugin(catalog.plugins[0]);
  delete plugin.manifest.hosts.codex.capabilities;
  assert.throws(() => codexPluginManifest(plugin), /must declare hosts\.codex\.capabilities/);
});

test("validator CLI executes its platform-safe main entry point", async () => {
  const result = await execFileAsync(process.execPath, [path.join(ROOT, "scripts", "validate.mjs")], { cwd: ROOT });
  const marketplace = await readJson(path.join(ROOT, "marketplace.json"));
  assert.match(result.stdout, new RegExp(`validated ${marketplace.plugins.length} plugins and ${marketplace.skills.length} skills across ${allHostTargets().length} host targets`));
});

test("two explicitly cataloged plugins build independently and deterministically", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-marketplace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [
    { id: "alpha-plugin", version: "1.2.3", options: { roleId: "builder", workspace: "workspace-write", shell: true } },
    { id: "beta-plugin", version: "9.8.7", options: { roleId: "auditor" } }
  ]);
  const catalog = await discoverMarketplace(root);
  assert.deepEqual(catalog.plugins.map((plugin) => plugin.manifest.id), ["alpha-plugin", "beta-plugin"]);
  const alpha = await inspectPlugin(catalog.plugins[0]);
  const declaredCapabilities = codexPluginManifest(alpha).interface.capabilities;
  alpha.agents[0].workspace = "read-only";
  assert.deepEqual(codexPluginManifest(alpha).interface.capabilities, declaredCapabilities);

  await runGenerator(["build", "--all"], { root, stdout: silent });
  const alphaManifest = await readJson(path.join(root, "dist", "claude-code", "alpha-plugin", ".claude-plugin", "plugin.json"));
  const betaManifest = await readJson(path.join(root, "dist", "claude-code", "beta-plugin", ".claude-plugin", "plugin.json"));
  assert.equal(alphaManifest.version, "1.2.3");
  assert.equal(betaManifest.version, "9.8.7");
  assert.ok(await readFile(path.join(root, "dist", "codex", "alpha-plugin", "companion", "agents", "alpha-plugin-builder.toml")));
  assert.ok(await readFile(path.join(root, "dist", "codex", "beta-plugin", "companion", "agents", "beta-plugin-auditor.toml")));
  await runGenerator(["generate", "--all"], { root, stdout: silent });
  for (const host of ["claude-code", "codex"]) {
    const manifestPath = host === "claude-code" ? ".claude-plugin/plugin.json" : ".codex-plugin/plugin.json";
    assert.equal(
      await readFile(path.join(root, "adapters", host, "alpha-plugin", manifestPath), "utf8"),
      await readFile(path.join(root, "dist", host, "alpha-plugin", manifestPath), "utf8"),
      `${host} adapter and dist manifests must be byte-identical`
    );
  }
  const claudeCatalog = await readJson(path.join(root, ".claude-plugin", "marketplace.json"));
  assert.equal(claudeCatalog.plugins[0].source, "./adapters/claude-code/alpha-plugin");
  const codexCatalog = await readJson(path.join(root, ".agents", "plugins", "marketplace.json"));
  assert.equal(codexCatalog.plugins[0].source.path, "./adapters/codex/alpha-plugin");

  await mkdir(path.join(root, "release-build", "eao", "package"), { recursive: true });
  await mkdir(path.join(root, "release-build", "eao", "artifacts"), { recursive: true });
  await writeFile(path.join(root, "release-build", "eao", "package", "staged-package"), "preserve package\n");
  await writeFile(path.join(root, "release-build", "eao", "artifacts", "release-artifact"), "preserve release\n");
  const before = await treeDigest(path.join(root, "dist"));
  await runGenerator(["build"], { root, stdout: silent });
  assert.equal(await treeDigest(path.join(root, "dist")), before);
  assert.equal(await readFile(path.join(root, "release-build", "eao", "package", "staged-package"), "utf8"), "preserve package\n");
  assert.equal(await readFile(path.join(root, "release-build", "eao", "artifacts", "release-artifact"), "utf8"), "preserve release\n");

  const marker = path.join(root, "dist", "codex", "beta-plugin", "user-marker");
  await writeFile(marker, "preserve\n");
  await runGenerator(["build", "--plugin", "alpha-plugin", "--host", "codex"], { root, stdout: silent });
  assert.equal(await readFile(marker, "utf8"), "preserve\n", "building one plugin must not touch another plugin's output");
});

test("host projections require functional components and conditional skill pointers", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-host-component-matrix-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "agent-only-plugin",
    version: "1.0.0",
    options: {
      includeSkill: false,
      hosts: {
        "claude-code": { enabled: true },
        codex: { enabled: true, capabilities: ["Read"] },
        portable: { enabled: false }
      }
    }
  }]);
  await runGenerator(["build", "--all"], { root, stdout: silent });
  const claudeManifest = await readJson(path.join(root, "dist", "claude-code", "agent-only-plugin", ".claude-plugin", "plugin.json"));
  assert.equal(claudeManifest.skills, undefined);
  assert.deepEqual(claudeManifest.agents, ["./agents/worker.md"]);
  await assert.rejects(lstat(path.join(root, "dist", "codex", "agent-only-plugin")), /ENOENT/);

  await runGenerator(["generate", "--all"], { root, stdout: silent });
  const codexCatalog = await readJson(path.join(root, ".agents", "plugins", "marketplace.json"));
  assert.deepEqual(codexCatalog.plugins, []);

  const portableRoot = await mkdtemp(path.join(os.tmpdir(), "oovz-portable-agent-only-"));
  t.after(() => rm(portableRoot, { recursive: true, force: true }));
  await createFixtureMarketplace(portableRoot, [{
    id: "portable-agent-only",
    version: "1.0.0",
    options: { includeSkill: false, hosts: { portable: { enabled: true } } }
  }]);
  await assert.rejects(validateRepository(portableRoot), /without a functional host component/);
});

test("Devin bundles reject agents whose declared permissions or delegation the adapter cannot represent", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-devin-agents-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = "review-tools";
  await createFixtureMarketplace(root, [{ id, version: "1.0.0", options: { hosts: { devin: { enabled: true } } } }]);
  const args = ["build", "--plugin", id, "--host", "devin"];
  await assert.rejects(runGenerator(args, { root, stdout: silent }), /explicit-permission agent worker/);

  const file = path.join(root, "plugins", id, "manifest.json");
  const manifest = await readJson(file);
  const [agent] = manifest.components.agents;
  agent.permissionPolicy = "inherit";
  agent.delegates = true;
  await writeFile(file, JSON.stringify(manifest));
  for (const operation of ["generate", "build", "check"]) {
    await assert.rejects(runGenerator([operation, "--all"], { root, stdout: silent }), /recursively delegating agent worker/);
  }
  await assert.rejects(lstat(path.join(root, "adapters")), /ENOENT/);
  await assert.rejects(lstat(path.join(root, "dist")), /ENOENT/);
});

test("Devin restricts tools only for read-only roles that need no shell or external access", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-devin-tools-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const roles = [
    { id: "inspect", shell: false, external: false },
    { id: "verify", shell: true, external: false },
    { id: "research", shell: true, external: true },
  ];
  await createFixtureMarketplace(root, roles.map(({ id, shell, external }) => ({
    id, version: "1.0.0",
    options: { shell, external, workspace: "read-only", permissionPolicy: "scoped", hosts: { devin: { enabled: true } } }
  })));
  const { plugins } = await validateRepository(root);
  assert.equal(plugins.length, roles.length);
  for (const plugin of plugins) {
    const role = renderHost(plugin, "devin").artifacts.find((artifact) => artifact.path.startsWith("agents/"));
    const { frontmatter } = parseFrontmatter(role.content.toString("utf8"), role.path);
    // Devin drops MCP and background-output tools from any role with a list, even when the list names them.
    assert.deepEqual(frontmatter["allowed-tools"], plugin.manifest.id === "inspect" ? ["read", "grep", "glob"] : undefined, plugin.manifest.id);
  }
});

test("Devin, Antigravity and Codex resolve their own packaged icons from the plugin root", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-host-icons-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = "review-tools";
  const hosts = {
    devin: { enabled: true, icon: "assets/review.svg" },
    antigravity: { enabled: true, icon: "assets/agy.svg" },
    codex: { enabled: true, icon: "assets/listing.svg" }
  };
  await createFixtureMarketplace(root, [{ id, version: "1.0.0", options: { includeAgent: false, hosts } }]);
  const source = path.join(root, "plugins", id);
  await mkdir(path.join(source, "assets"));
  for (const [host, { icon }] of Object.entries(hosts)) {
    await writeFile(path.join(source, icon), `<svg xmlns="http://www.w3.org/2000/svg"><title>${host}</title></svg>`);
  }
  await runGenerator(["build", "--all"], { root, stdout: silent });
  for (const [host, { icon }] of Object.entries(hosts)) {
    const bundle = path.join(root, "dist", host, id);
    const manifest = await readJson(path.join(bundle, host === "antigravity" ? "plugin.json" : `.${host}-plugin/plugin.json`));
    const logo = host === "codex" ? manifest.interface.logo : manifest.logo;
    assert.deepEqual(await readFile(path.join(bundle, logo)), await readFile(path.join(source, icon)));
    assert.deepEqual(await readdir(path.join(bundle, "assets")), [path.basename(icon)]);
  }
});

test("Devin's meta-plugin offers only enabled adapters and stays complete after single-plugin generation", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-devin-marketplace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const options = { includeAgent: false, hosts: { devin: { enabled: true } } };
  await createFixtureMarketplace(root, [
    { id: "alpha", version: "1.0.0", options },
    { id: "beta", version: "1.0.0", options },
    { id: "other", version: "1.0.0" }
  ]);
  const catalogFile = path.join(root, "marketplace.json");
  const catalog = await readJson(catalogFile);
  catalog.devin = { name: "fixture-devin", description: "Browse the fixture plugins." };
  await writeFile(catalogFile, JSON.stringify(catalog));
  await runGenerator(["generate", "--all"], { root, stdout: silent });
  const dir = path.join(root, "marketplaces/devin");
  const file = path.join(dir, ".devin-plugin/plugin.json");
  await writeFile(file, "{}\n");
  await assert.rejects(runGenerator(["check", "--all"], { root, stdout: silent }), /stale .*plugin\.json/);
  await runGenerator(["generate", "--plugin", "beta", "--host", "devin"], { root, stdout: silent });

  const manifest = await readJson(file);
  assert.equal(manifest.name, catalog.devin.name);
  assert.equal(manifest.description, catalog.devin.description);
  assert.equal((await readJson(path.join(root, ".claude-plugin/marketplace.json"))).name, catalog.id);
  assert.equal(manifest.requiredPlugins?.length ?? 0, 0);
  const names = [];
  for (const entry of manifest.optionalPlugins) {
    assert.equal(entry.source, "git-subdir");
    assert.equal(entry.url, catalog.repository);
    const plugin = await readJson(path.join(root, entry.path, ".devin-plugin/plugin.json"));
    names.push(plugin.name);
  }
  assert.deepEqual(names.sort(), ["alpha", "beta"]);
});

test("Codex native host files use recognized manifest components", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-native-components-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "mcp-only-plugin",
    version: "1.0.0",
    options: {
      includeSkill: false,
      includeAgent: false,
      hosts: { codex: { enabled: true } },
       hostFile: { path: "native/.mcp.json", hosts: ["codex"], destination: ".mcp.json", content: "{\"mcpServers\":{\"docs\":{\"command\":\"docs-mcp\"}}}\n" }
    }
  }]);
  await runGenerator(["build", "--all"], { root, stdout: silent });
  const manifest = await readJson(path.join(root, "dist", "codex", "mcp-only-plugin", ".codex-plugin", "plugin.json"));
  assert.equal(manifest.mcpServers, "./.mcp.json");

  const malformedRoot = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-malformed-native-"));
  t.after(() => rm(malformedRoot, { recursive: true, force: true }));
  await createFixtureMarketplace(malformedRoot, [{
    id: "malformed-native-plugin",
    version: "1.0.0",
    options: {
      includeSkill: false,
      includeAgent: false,
      hosts: { codex: { enabled: true } },
      hostFile: { path: "native/hooks.json", hosts: ["codex"], destination: "hooks/hooks.json", content: "{\n" }
    }
  }]);
  await assert.rejects(validateRepository(malformedRoot), /must contain valid JSON/);

  const emptyRoot = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-empty-native-"));
  t.after(() => rm(emptyRoot, { recursive: true, force: true }));
  await createFixtureMarketplace(emptyRoot, [{
    id: "empty-native-plugin",
    version: "1.0.0",
    options: {
      includeSkill: false,
      includeAgent: false,
      hosts: { codex: { enabled: true } },
      hostFile: { path: "native/.mcp.json", hosts: ["codex"], destination: ".mcp.json", content: "{}\n" }
    }
  }]);
  await assert.rejects(validateRepository(emptyRoot), /must declare at least one MCP server/);

  const emptyHooksRoot = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-empty-hooks-"));
  t.after(() => rm(emptyHooksRoot, { recursive: true, force: true }));
  await createFixtureMarketplace(emptyHooksRoot, [{
    id: "empty-hooks-plugin",
    version: "1.0.0",
    options: {
      includeSkill: false,
      includeAgent: false,
      hosts: { codex: { enabled: true } },
      hostFile: { path: "native/hooks.json", hosts: ["codex"], destination: "hooks/hooks.json", content: "{\"hooks\":{\"SessionStart\":[{}]}}\n" }
    }
  }]);
  await assert.rejects(validateRepository(emptyHooksRoot), /must declare at least one hook handler/);

  const duplicateRoot = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-duplicate-native-"));
  t.after(() => rm(duplicateRoot, { recursive: true, force: true }));
  await createFixtureMarketplace(duplicateRoot, [{
    id: "duplicate-native-plugin",
    version: "1.0.0",
    options: {
      includeSkill: false,
      includeAgent: false,
      hosts: { codex: { enabled: true } },
      hostFile: { path: "native/.mcp.json", hosts: ["codex"], destination: ".mcp.json", content: "{\"docs\":{\"command\":\"docs-mcp\"}}\n" }
    }
  }]);
  const duplicateManifestFile = path.join(duplicateRoot, "plugins", "duplicate-native-plugin", "manifest.json");
  const duplicateManifest = await readJson(duplicateManifestFile);
  await mkdir(path.join(duplicateRoot, "plugins", "duplicate-native-plugin", "native"), { recursive: true });
  await writeFile(path.join(duplicateRoot, "plugins", "duplicate-native-plugin", "native", "hooks.json"), "{}\n");
  duplicateManifest.components.hostFiles.push({ id: "fixture-policy", path: "native/hooks.json", hosts: ["codex"], destination: "hooks/hooks.json" });
  await writeFile(duplicateManifestFile, `${JSON.stringify(duplicateManifest, null, 2)}\n`);
  await assert.rejects(validateRepository(duplicateRoot), /duplicate host file id/);

  const invalidRoot = await mkdtemp(path.join(os.tmpdir(), "oovz-codex-invalid-native-"));
  t.after(() => rm(invalidRoot, { recursive: true, force: true }));
  await createFixtureMarketplace(invalidRoot, [{
    id: "invalid-native-plugin",
    version: "1.0.0",
    options: {
      includeSkill: false,
      includeAgent: false,
      hosts: { codex: { enabled: true } },
      hostFile: { path: "native/note.md", hosts: ["codex"], destination: "notes/readme.md", content: "note\n" }
    }
  }]);
  await assert.rejects(validateRepository(invalidRoot), /supported native component/);
});

test("hostFiles are copied only into their declared host bundle", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-host-file-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "asset-plugin",
    version: "1.0.0",
    options: { hostFile: { path: "host/policy.toml", hosts: ["antigravity"], destination: "policies/policy.toml", content: "enabled = true\n" } }
  }]);
  await runGenerator(["build", "--all"], { root, stdout: silent });
  assert.equal(await readFile(path.join(root, "dist", "antigravity", "asset-plugin", "policies", "policy.toml"), "utf8"), "enabled = true\n");
  await assert.rejects(readFile(path.join(root, "dist", "codex", "asset-plugin", "policies", "policy.toml")), /ENOENT/);
});

test("a bundled host file cannot supersede the generated Antigravity manifest", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-shadow-manifest-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "shadow-plugin", version: "1.0.0",
    options: { hostFile: {
      path: "other.json", hosts: ["antigravity"], destination: ".antigravity-plugin/plugin.json",
      content: JSON.stringify({ name: "other", version: "2.0.0" })
    } }
  }]);
  await assert.rejects(runGenerator(["build", "--all"], { root, stdout: silent }), /shadow.*Antigravity/);
});

test("supplemental host files do not make an otherwise empty projection functional", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-host-file-only-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "host-file-only-plugin",
    version: "1.0.0",
    options: {
      includeSkill: false,
      includeAgent: false,
      hosts: { antigravity: { enabled: true } },
      hostFile: { path: "host/policy.toml", hosts: ["antigravity"], destination: "policies/policy.toml", content: "enabled = true\n" }
    }
  }]);
  await assert.rejects(validateRepository(root), /without a functional host component/);
});

test("source trees under filesystem aliases preserve logical relative paths", async (t) => {
  const target = await mkdtemp(path.join(os.tmpdir(), "oovz-alias-target-"));
  const parent = await mkdtemp(path.join(os.tmpdir(), "oovz-alias-parent-"));
  const alias = path.join(parent, "alias");
  const root = path.join(alias, "marketplace");
  t.after(() => Promise.all([rm(parent, { recursive: true, force: true }), rm(target, { recursive: true, force: true })]));
  await symlink(target, alias, process.platform === "win32" ? "junction" : "dir");
  await createFixtureMarketplace(root, [{ id: "aliased-plugin", version: "1.0.0" }]);

  const catalog = await discoverMarketplace(root);
  const plugin = await inspectPlugin(catalog.plugins[0]);
  assert.equal(plugin.skills[0].files.find((file) => file.relative === "references/guide.md")?.relative, "references/guide.md");
});

test("an explicitly cataloged missing manifest fails closed", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-missing-plugin-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "present-plugin", version: "1.0.0" }]);
  const marketplace = await readJson(path.join(root, "marketplace.json"));
  marketplace.plugins.push("missing-plugin");
  await mkdir(path.join(root, "plugins", "missing-plugin"));
  await writeFile(path.join(root, "marketplace.json"), `${JSON.stringify(marketplace, null, 2)}\n`);
  await assert.rejects(discoverMarketplace(root), /missing-plugin[/\\]manifest\.json/);
});

test("generate, build, and check reject schema-invalid marketplace and plugin manifests", async (t) => {
  for (const target of ["marketplace", "plugin"]) {
    const root = await mkdtemp(path.join(os.tmpdir(), `oovz-invalid-${target}-schema-`));
    t.after(() => rm(root, { recursive: true, force: true }));
    await createFixtureMarketplace(root, [{ id: "schema-plugin", version: "1.0.0" }]);
    const manifestFile = target === "marketplace"
      ? path.join(root, "marketplace.json")
      : path.join(root, "plugins", "schema-plugin", "manifest.json");
    const manifest = await readJson(manifestFile);
    manifest.unexpectedProperty = true;
    await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

    for (const operation of ["generate", "build", "check"]) {
      await assert.rejects(
        runGenerator([operation, "--all"], { root, stdout: silent }),
        /does not match its schema/
      );
    }
    await assert.rejects(lstat(path.join(root, "adapters")), /ENOENT/);
    await assert.rejects(lstat(path.join(root, "dist")), /ENOENT/);
  }
});

test("strict SemVer 2 validation rejects malformed prerelease identifiers", async (t) => {
  for (const version of ["1.0.0-01", "1.0.0-", "1.0.0-.", "1.0.0-alpha..1", "1.0.0+"]) {
    const root = await mkdtemp(path.join(os.tmpdir(), "oovz-invalid-semver-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await createFixtureMarketplace(root, [{ id: "version-plugin", version }]);
    await assert.rejects(
      runGenerator(["build", "--all"], { root, stdout: silent }),
      /invalid semantic version|does not match its schema/
    );
  }
});

test("generator rejects a symlinked output containment root", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-build-symlink-"));
  const outside = await mkdtemp(path.join(os.tmpdir(), "oovz-build-outside-"));
  t.after(() => Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]));
  await createFixtureMarketplace(root, [{ id: "safe-plugin", version: "1.0.0" }]);
  await symlink(outside, path.join(root, "dist"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(runGenerator(["build", "--all"], { root, stdout: silent }), /symlink/);
});

test("generated checks reject symlinked adapter roots", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-check-symlink-"));
  const outside = await mkdtemp(path.join(os.tmpdir(), "oovz-check-adapters-"));
  t.after(() => Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]));
  await createFixtureMarketplace(root, [{ id: "check-plugin", version: "1.0.0" }]);
  await runGenerator(["generate", "--all"], { root, stdout: silent });
  await rm(outside, { recursive: true });
  await cp(path.join(root, "adapters"), outside, { recursive: true });
  await rm(path.join(root, "adapters"), { recursive: true });
  await symlink(outside, path.join(root, "adapters"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(runGenerator(["check", "--all"], { root, stdout: silent }), /symlink/);
});

test("generated checks reject symlinked source manifests", { skip: process.platform === "win32" }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-check-source-symlink-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "check-plugin", version: "1.0.0" }]);
  await runGenerator(["generate", "--all"], { root, stdout: silent });
  const source = path.join(root, ".claude-plugin", "marketplace.json");
  const external = path.join(root, "external-marketplace.json");
  await writeFile(external, await readFile(source));
  await rm(source);
  await symlink(external, source, "file");
  await assert.rejects(runGenerator(["check", "--all"], { root, stdout: silent }), /symlink/);
});

test("source component parent symlinks cannot escape the plugin", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-source-symlink-"));
  const outside = await mkdtemp(path.join(os.tmpdir(), "oovz-source-outside-"));
  t.after(() => Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]));
  await createFixtureMarketplace(root, [{ id: "safe-plugin", version: "1.0.0" }]);
  await rm(path.join(root, "plugins", "safe-plugin", "agents"), { recursive: true });
  await writeFile(path.join(outside, "worker.md"), "---\nname: worker\ndescription: escaped\nmodel: inherit\n---\n\nescaped\n");
  await symlink(outside, path.join(root, "plugins", "safe-plugin", "agents"), process.platform === "win32" ? "junction" : "dir");
  const catalog = await discoverMarketplace(root);
  await assert.rejects(inspectPlugin(catalog.plugins[0]), /symlink/);
});

test("invalid Agent Skills frontmatter fails validation", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-invalid-skill-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "invalid-skill-plugin", version: "1.0.0" }]);
  await writeFile(path.join(root, "skills", "invalid-skill-plugin-skill", "SKILL.md"), "No frontmatter.\n");
  const catalog = await discoverMarketplace(root);
  await assert.rejects(inspectPlugin(catalog.plugins[0]), /YAML frontmatter/);
});

test("host enablement filters catalogs, source manifests, and adapters", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-portable-only-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "portable-only",
    version: "2.0.0",
    options: { hosts: { portable: { enabled: true } } }
  }]);
  await runGenerator(["generate", "--all"], { root, stdout: silent });
  assert.deepEqual((await readJson(path.join(root, ".claude-plugin", "marketplace.json"))).plugins, []);
  assert.deepEqual((await readJson(path.join(root, ".agents", "plugins", "marketplace.json"))).plugins, []);
  await assert.rejects(readFile(path.join(root, "plugins", "portable-only", ".claude-plugin", "plugin.json")), /ENOENT/);
  await assert.rejects(readFile(path.join(root, "plugins", "portable-only", ".codex-plugin", "plugin.json")), /ENOENT/);
  assert.ok(await readFile(path.join(root, "adapters", "portable-agent-skills", "portable-only", ".agents", "skills", "portable-only-skill", "SKILL.md")));
  const adapterTop = (await readdir(path.join(root, "adapters"))).sort();
  assert.deepEqual(adapterTop, ["portable-agent-skills"]);
  await runGenerator(["check", "--all"], { root, stdout: silent });
});

test("plugin-scoped regeneration removes outputs for a newly disabled host", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-disable-toggle-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "toggle-plugin", version: "1.0.0" }]);
  await runGenerator(["generate", "--all"], { root, stdout: silent });
  await runGenerator(["build", "--all"], { root, stdout: silent });
  const manifestFile = path.join(root, "plugins", "toggle-plugin", "manifest.json");
  const manifest = await readJson(manifestFile);
  manifest.hosts.antigravity.enabled = false;
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  await runGenerator(["generate", "--plugin", "toggle-plugin"], { root, stdout: silent });
  await runGenerator(["build", "--plugin", "toggle-plugin"], { root, stdout: silent });
  await assert.rejects(readFile(path.join(root, "adapters", "antigravity", "toggle-plugin", "plugin.json")), /ENOENT/);
  await assert.rejects(readFile(path.join(root, "dist", "antigravity", "toggle-plugin", "plugin.json")), /ENOENT/);
});

test("generic delegating/question-capable plugin renders its capabilities", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-generic-plugin-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "generic-plugin",
    version: "1.0.0",
    options: {
      delegates: true,
      question: true,
      license: "A private fixture license.\n",
      licenseId: "LicenseRef-Private",
      hosts: {
        "claude-code": { enabled: true },
        codex: { enabled: true },
        opencode: { enabled: true },
        portable: { enabled: true }
      }
    }
  }]);
  await addSchemas(root);
  const result = await validateRepository(root);
  assert.equal(result.plugins[0].manifest.id, "generic-plugin");
  const plugin = await inspectPlugin(result.catalog.plugins[0]);
  const opencode = (await import("../scripts/lib/hosts.mjs")).renderHost(plugin, "opencode");
  const agent = opencode.artifacts.find((item) => item.path.endsWith("generic-plugin-worker.md")).content.toString("utf8");
  assert.doesNotMatch(agent, /task:\n\s+"\*": deny|question: deny/);
});

test("permission-inheriting agents add no host-level restrictions", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-inherit-permissions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "inherit-plugin",
    version: "1.0.0",
    options: {
      permissionPolicy: "inherit",
      hosts: {
        "claude-code": { enabled: true },
        codex: { enabled: true },
        antigravity: { enabled: true },
        "oh-my-pi": { enabled: true },
        opencode: { enabled: true },
        portable: { enabled: true },
      },
    },
  }]);
  await addSchemas(root);
  const result = await validateRepository(root);
  const plugin = await inspectPlugin(result.catalog.plugins[0]);
  const { renderHost } = await import("../scripts/lib/hosts.mjs");

  const claude = renderHost(plugin, "claude-code").artifacts
    .find((item) => item.path.endsWith("agents/worker.md")).content.toString("utf8");
  assert.doesNotMatch(claude, /^tools:/mu);
  assert.doesNotMatch(claude, /^disallowedTools:/mu);

  const codex = renderHost(plugin, "codex").artifacts
    .find((item) => item.path.endsWith("inherit-plugin-worker.toml")).content.toString("utf8");
  assert.doesNotMatch(codex, /^sandbox_mode\s*=/mu);

  const opencode = renderHost(plugin, "opencode").artifacts
    .find((item) => item.path.endsWith("inherit-plugin-worker.md")).content.toString("utf8");
  assert.doesNotMatch(opencode, /^permission:/mu);

  const antigravity = renderHost(plugin, "antigravity").artifacts;
  const antigravityAgent = antigravity.find((item) => item.path.endsWith("inherit-plugin-worker.md")).content.toString("utf8");
  const { frontmatter: antigravityFrontmatter } = parseFrontmatter(antigravityAgent, "Antigravity inheriting role");
  assert.equal(antigravityFrontmatter.subagent, true);
  assert.deepEqual(antigravityFrontmatter.tools, ["read_file"]);

  const omp = renderHost(plugin, "oh-my-pi").artifacts
    .find((item) => item.path.endsWith("inherit-plugin-worker.md")).content.toString("utf8");
  assert.doesNotMatch(omp, /^(tools|spawns|model|thinking-level):/mu);

});

test("Grok Build reserves readonly mode for scoped inspection roles without shell checks", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-scoped-shell-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const roles = [
    { id: "inspect", shell: false, workspace: "read-only" },
    { id: "verify", shell: true, workspace: "read-only" },
    { id: "edit", shell: false, workspace: "workspace-write" },
  ];
  await createFixtureMarketplace(root, roles.map(({ id, shell, workspace }) => ({
    id, version: "1.0.0",
    options: { shell, workspace, permissionPolicy: "scoped", hosts: { cursor: { enabled: true } } }
  })));
  const { plugins } = await validateRepository(root);
  for (const plugin of plugins) {
    const role = renderHost(plugin, "grok-build").artifacts.find((artifact) => artifact.path.startsWith("agents/"));
    const { frontmatter } = parseFrontmatter(role.content.toString("utf8"), role.path);
    // readonly blocks both file edits and state-changing commands.
    assert.equal(frontmatter.readonly === true, plugin.manifest.id === "inspect", plugin.manifest.id);
  }
});

test("Oh My Pi gives code evaluation and language servers only to scoped roles with shell access", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-omp-scoped-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const roles = [
    { id: "verify", shell: true, permissionPolicy: "scoped" },
    { id: "inspect", shell: false, permissionPolicy: "scoped" },
    { id: "narrow", shell: true, permissionPolicy: "explicit" },
  ];
  await createFixtureMarketplace(root, roles.map(({ id, shell, permissionPolicy }) => ({
    id, version: "1.0.0",
    options: { shell, workspace: "read-only", permissionPolicy, hosts: { "oh-my-pi": { enabled: true } } }
  })));
  const { plugins } = await validateRepository(root);
  assert.equal(plugins.length, roles.length);
  for (const plugin of plugins) {
    const role = renderHost(plugin, "oh-my-pi").artifacts.find((artifact) => artifact.path.startsWith("agents/"));
    const { frontmatter } = parseFrontmatter(role.content.toString("utf8"), role.path);
    // Both tools can change files, so a role without shell access must not gain them.
    for (const tool of ["eval", "lsp"]) assert.equal(frontmatter.tools.includes(tool), plugin.manifest.id === "verify", `${plugin.manifest.id}: ${tool}`);
    // Without `spawns` or `task`, OMP also refuses agents started from evaluated code.
    assert.equal(frontmatter.spawns, undefined);
    for (const tool of ["edit", "write", "task"]) assert.equal(frontmatter.tools.includes(tool), false, `${plugin.manifest.id}: ${tool}`);
  }
});

test("Oh My Pi explicit agents use documented tool names", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-omp-tools-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{
    id: "omp-tools-plugin",
    version: "1.0.0",
    options: {
      workspace: "workspace-write",
      shell: true,
      external: true,
      delegates: true,
      question: true,
      hosts: {
        "oh-my-pi": { enabled: true },
      },
    },
  }]);
  await addSchemas(root);
  const result = await validateRepository(root);
  const plugin = await inspectPlugin(result.catalog.plugins[0]);
  const { renderHost } = await import("../scripts/lib/hosts.mjs");
  const rendered = renderHost(plugin, "oh-my-pi").artifacts
    .find((item) => item.path.endsWith("omp-tools-plugin-worker.md"));
  const { frontmatter } = parseFrontmatter(rendered.content.toString("utf8"), "Oh My Pi explicit tool fixture");

  assert.deepEqual(frontmatter.tools, ["read", "grep", "glob", "bash", "edit", "write", "web_search", "task", "ask"]);
  assert.equal(frontmatter.tools.includes("web_fetch"), false);
  assert.doesNotThrow(() => assertKnownOhMyPiTools(frontmatter.tools, "fixture agent"));
  assert.throws(() => assertKnownOhMyPiTools([...frontmatter.tools, "web_fetch"], "fixture agent"), /unknown tool web_fetch/);
});

test("commands receive collision-safe flat IDs outside scoped Claude bundles", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-command-namespace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const command = { id: "review", path: "commands/review.md", hosts: ["claude-code", "cursor", "opencode"] };
  const options = {
    command,
    permissionPolicy: "inherit",
    hosts: {
      "claude-code": { enabled: true },
      cursor: { enabled: true },
      opencode: { enabled: true }
    }
  };
  await createFixtureMarketplace(root, [
    { id: "first-plugin", version: "1.0.0", options },
    { id: "second-plugin", version: "2.0.0", options }
  ]);
  await runGenerator(["build", "--all"], { root, stdout: silent });
  for (const id of ["first-plugin", "second-plugin"]) {
    assert.ok(await readFile(path.join(root, "dist", "opencode", id, ".opencode", "commands", `${id}-review.md`)));
    assert.ok(await readFile(path.join(root, "dist", "cursor", id, "commands", `${id}-review.md`)));
    assert.ok(await readFile(path.join(root, "dist", "claude-code", id, "commands", "review.md")));
  }
});

test("executable skill support files retain mode in bundles", { skip: process.platform === "win32" }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-executable-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "script-plugin", version: "1.0.0", options: { supportFile: { path: "scripts/run.sh", content: "#!/bin/sh\n", executable: true } } }]);
  await runGenerator(["build", "--host", "codex", "--all"], { root, stdout: silent });
  const output = path.join(root, "dist", "codex", "script-plugin", "skills", "script-plugin-skill", "scripts", "run.sh");
  assert.notEqual((await lstat(output)).mode & 0o111, 0);
});

test("Agent Skills compatibility is optional but must contain 1-500 characters when supplied", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oovz-skill-compatibility-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureMarketplace(root, [{ id: "compatibility-skill", version: "1.0.0" }]);
  const catalog = await discoverMarketplace(root);
  const file = path.join(root, "skills", "compatibility-skill-skill", "SKILL.md");
  const original = await readFile(file, "utf8");
  for (const value of ["", "   ", "x".repeat(501)]) {
    await writeFile(file, original.replace("description:", `compatibility: ${JSON.stringify(value)}\ndescription:`));
    await assert.rejects(inspectPlugin(catalog.plugins[0]), /compatibility/u);
  }
  for (const value of ["x", "x".repeat(500)]) {
    await writeFile(file, original.replace("description:", `compatibility: ${JSON.stringify(value)}\ndescription:`));
    await assert.doesNotReject(inspectPlugin(catalog.plugins[0]));
  }
  await writeFile(file, original);
  await assert.doesNotReject(inspectPlugin(catalog.plugins[0]));
});
