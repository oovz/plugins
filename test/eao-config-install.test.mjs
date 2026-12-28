import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { parse as parseToml } from "smol-toml";
import YAML from "yaml";
import { buildEaoPackage } from "../scripts/build-eao-package.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RELEASE_BUILD_ROOT = path.join(ROOT, "release-build", "eao");
const PACKAGE_ROOT = path.join(RELEASE_BUILD_ROOT, "package");
const EAO_CLI = path.join(PACKAGE_ROOT, "bin", "eao.mjs");
const hostRoles = {
  "claude-code": true,
  codex: true,
  opencode: true,
  cursor: true,
  antigravity: true,
  "oh-my-pi": true,
  devin: true,
};

async function temp(prefix) { return mkdtemp(path.join(os.tmpdir(), prefix)); }

function parseRole(host, content) {
  if (host === "codex") return parseToml(content);
  const match = String(content).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u);
  assert.ok(match, `${host} role has parseable YAML frontmatter`);
  return YAML.parse(match[1]);
}

function runCli(args, { env = {}, cwd = ROOT } = {}) {
  return spawnSync(process.execPath, [EAO_CLI, ...args], {
    cwd,
    env: {
      ...process.env,
      OMP_PROFILE: undefined, PI_PROFILE: undefined, PI_CONFIG_DIR: undefined, PI_CODING_AGENT_DIR: undefined,
      ...env,
    },
    encoding: "utf8",
    windowsHide: true,
  });
}

function rolePath(root, host, role) {
  return path.join(root, `engineering-agent-orchestrator-${role}.${host === "codex" ? "toml" : "md"}`);
}

async function tree(directory) {
  const files = [];
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) files.push(path.relative(directory, absolute).split(path.sep).join("/"));
    }
  }
  await walk(directory);
  return files.sort();
}

test("published configuration payload contains only usable host agent definitions", async (t) => {
  const scratch = await mkdtemp(path.join(RELEASE_BUILD_ROOT, "config-payload-test-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const built = await buildEaoPackage({ output: path.join(scratch, "package") });
  const payloadRoot = path.join(built.output, "payloads", "config");
  assert.deepEqual((await readdir(payloadRoot)).sort(), Object.keys(hostRoles).sort());

  for (const host of Object.keys(hostRoles)) {
    const files = await tree(path.join(payloadRoot, host));
    assert.equal(files.length, 3, `${host} should package only three role definitions`);
    for (const file of files) assert.match(file, /^agents\/engineering-agent-orchestrator-(?:researcher|engineer|verifier)\.(?:md|toml)$/u);
  }

  const packageFiles = await tree(built.output);
  assert.ok(packageFiles.includes("payloads/manifest.json"));
  assert.ok(packageFiles.every((file) => !/(?:^|\/)(?:skills|\.claude-plugin|\.codex-plugin|\.mcp\.json)(?:\/|$)/u.test(file)), "configuration package must not ship plugin, skill, or MCP payloads");
  assert.ok(packageFiles.every((file) => !/marketplace/i.test(file)), "configuration package must not ship marketplace records");
});

test("Claude Code honors CLAUDE_CONFIG_DIR for user files and keeps project scope fixed", async () => {
  const { internals } = await import(`${pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href}?claude-home=${Date.now()}`);
  const home = path.join(os.tmpdir(), "claude default ü");
  const custom = path.join(os.tmpdir(), "claude config ü", "custom");
  assert.equal(internals.roleAgentRoot("claude-code", "user", process.cwd(), { HOME: home, CLAUDE_CONFIG_DIR: custom }), path.join(custom, "agents"));
  assert.equal(internals.roleAgentRoot("claude-code", "user", process.cwd(), { HOME: home, CLAUDE_CONFIG_DIR: "" }), path.join(home, ".claude", "agents"));
  assert.equal(internals.roleAgentRoot("claude-code", "project", custom, { HOME: home, CLAUDE_CONFIG_DIR: custom }), path.join(custom, ".claude", "agents"));
});

test("Oh My Pi installs, configures and inspects the same named profile without touching other scopes", async (t) => {
  const root = await temp("eao-omp-profile-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = path.join(root, "home ü");
  const agentDir = path.join(home, ".custom", "profiles", "work", "agent");
  const env = {
    HOME: home, USERPROFILE: home, PI_CONFIG_DIR: ".custom",
    OMP_PROFILE: "work", PI_PROFILE: "other", PI_CODING_AGENT_DIR: path.join(root, "override"),
  };
  const host = "oh-my-pi";
  const install = runCli(["install", "--host", host], { env });
  assert.equal(install.status, 0, install.stderr);
  const engineer = rolePath(path.join(agentDir, "agents"), host, "engineer");
  const configure = runCli(["models", "configure", "--host", host, "--role", "engineer", "--model", "example-model"], { env });
  assert.equal(configure.status, 0, configure.stderr);
  assert.equal(parseRole(host, await readFile(engineer, "utf8")).model, "example-model");
  const doctor = runCli(["doctor", "--host", host, "--project", root, "--json"], { env });
  assert.equal(doctor.status, 0, doctor.stderr);
  const report = JSON.parse(doctor.stdout).hosts[0];
  assert.equal(report.status, "configuration-valid");
  assert.equal(report.user.roles.find((role) => role.role === "engineer").path, engineer);
  assert.equal(report.project.root, path.join(root, ".omp", "agents"));
  assert.deepEqual(await tree(root), ["engineer", "researcher", "verifier"]
    .map((role) => `home ü/.custom/profiles/work/agent/agents/engineering-agent-orchestrator-${role}.md`));
});

test("Oh My Pi resolves legacy profiles, explicit defaults and custom user directories", async () => {
  const { internals } = await import(pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href);
  const home = path.join(os.tmpdir(), "omp home");
  const userRoot = (env) => internals.roleAgentRoot("oh-my-pi", "user", home, { HOME: home, USERPROFILE: home, ...env });
  const standard = path.join(home, ".omp", "agent", "agents");
  const legacy = path.join(home, ".omp", "profiles", "work", "agent");
  const custom = path.join(home, "custom");
  assert.equal(userRoot({}), standard);
  assert.equal(userRoot({ PI_PROFILE: " work " }), path.join(legacy, "agents"));
  assert.equal(userRoot({ OMP_PROFILE: "", PI_PROFILE: "work" }), standard);
  assert.equal(userRoot({ OMP_PROFILE: "default", PI_PROFILE: "work", PI_CODING_AGENT_DIR: legacy }), standard);
  assert.equal(userRoot({ PI_CONFIG_DIR: ".alt" }), path.join(home, ".alt", "agent", "agents"));
  assert.equal(userRoot({ PI_CONFIG_DIR: ".alt", PI_CODING_AGENT_DIR: custom }), path.join(custom, "agents"));
  for (const name of ["../other", "work.", "con.txt", "A", "a".repeat(65)]) {
    assert.throws(() => userRoot({ OMP_PROFILE: name }), /Invalid OMP profile/u);
  }
});

test("Devin role lookup uses the platform's config home and the project's .devin directory", async () => {
  const { internals } = await import(`${pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href}?devin-home=${Date.now()}`);
  const home = path.join(os.tmpdir(), "devin home ü");
  const project = path.join(os.tmpdir(), "devin project ü");
  const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, "xdg"), APPDATA: path.join(home, "roaming") };
  assert.equal(internals.roleAgentRoot("devin", "user", project, env, "linux"), path.join(env.XDG_CONFIG_HOME, "devin", "agents"));
  assert.equal(internals.roleAgentRoot("devin", "user", project, env, "win32"), path.join(env.APPDATA, "devin", "agents"));
  assert.equal(internals.roleAgentRoot("devin", "user", project, { HOME: home }, "darwin"), path.join(home, ".config", "devin", "agents"));
  assert.equal(internals.roleAgentRoot("devin", "project", project, env, "win32"), path.join(project, ".devin", "agents"));
});

test("every host installs configuration files without marketplace or host-command calls", async () => {
  const { internals, main } = await import(`${pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href}?no-marketplace=${Date.now()}`);
  const project = await temp("eao-no-marketplace-");
  try {
    for (const host of Object.keys(hostRoles)) {
      const result = await main(["install", "--host", host, "--scope", "project", "--project", project]);
      assert.equal(result, 0, `${host} install should be configuration-only`);
    }
    for (const host of Object.keys(hostRoles)) {
      const root = internals.roleAgentRoot(host, "project", project);
      assert.ok(await readFile(path.join(root, `engineering-agent-orchestrator-researcher${host === "codex" ? ".toml" : ".md"}`), "utf8"), host);
    }
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("repeat install is idempotent and force replaces only the three selected role files", async () => {
  const { main } = await import(`${pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href}?overwrite=${Date.now()}`);
  const project = await temp("eao-explicit-overwrite-");
  const settingsPath = path.join(project, ".cursor", "settings.json");
  try {
    const first = await main(["install", "--host", "cursor", "--scope", "project", "--project", project]);
    assert.equal(first, 0);
    await writeFile(settingsPath, "{\"unrelated\":true}\n");
    const repeat = await main(["install", "--host", "cursor", "--scope", "project", "--project", project]);
    assert.equal(repeat, 0);

    const engineer = path.join(project, ".cursor", "agents", "engineering-agent-orchestrator-engineer.md");
    const model = await main(["models", "configure", "--host", "cursor", "--scope", "project", "--project", project, "--role", "engineer", "--model", "composer-2.5"]);
    assert.equal(model, 0);
    const repeatConfigured = await main(["install", "--host", "cursor", "--scope", "project", "--project", project]);
    assert.equal(repeatConfigured, 0, "repeat install should keep supported model overrides");
    assert.match(await readFile(engineer, "utf8"), /^model: composer-2\.5$/mu);

    const configured = await readFile(engineer, "utf8");
    await writeFile(engineer, `${configured}\nprevious instructions\n`);
    const upgraded = await main(["install", "--host", "cursor", "--scope", "project", "--project", project]);
    assert.equal(upgraded, 0);
    assert.equal(await readFile(engineer, "utf8"), configured);

    const replaced = await main(["install", "--host", "cursor", "--scope", "project", "--project", project, "--force"]);
    assert.equal(replaced, 0);
    assert.equal(parseRole("cursor", await readFile(engineer, "utf8")).model, undefined);
    assert.equal(await readFile(settingsPath, "utf8"), "{\"unrelated\":true}\n");
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("install dry-run reports the three roles without creating the host directory", async () => {
  const { main } = await import(`${pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href}?dry-run=${Date.now()}`);
  const project = await temp("eao-install-dry-run-");
  const root = path.join(project, ".agents", "agents");
  let output = "";
  const stdoutWrite = process.stdout.write;
  process.stdout.write = (chunk) => { output += String(chunk); return true; };
  try {
    const code = await main(["install", "--host", "antigravity", "--scope", "project", "--project", project, "--dry-run", "--json"]);
    assert.equal(code, 0);
    await assert.rejects(access(root), /ENOENT/u);
  } finally {
    process.stdout.write = stdoutWrite;
    await rm(project, { recursive: true, force: true });
  }
  const result = JSON.parse(output);
  assert.equal(result.status, "dry-run");
  assert.equal(result.actions.length, 3);
});

test("EAO installs preserve previous role files and reject retired Worker configuration", async (t) => {
  const { internals } = await import(pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href);
  const project = await temp("eao-retired-worker-");
  t.after(() => rm(project, { recursive: true, force: true }));
  const retainedRoles = ["researcher", "engineer", "verifier"];
  const retiredContent = "---\nname: senior-engineering-workflow-worker\n---\nUser-customized retired role.\n";
  for (const host of Object.keys(hostRoles)) {
    const root = internals.roleAgentRoot(host, "project", project);
    const oldRole = (role) => path.join(root, `senior-engineering-workflow-${role}.${host === "codex" ? "toml" : "md"}`);
    const retiredPath = oldRole("worker");
    await mkdir(root, { recursive: true });
    await writeFile(retiredPath, retiredContent);
    await writeFile(oldRole("engineer"), "previous model override\n");
    for (const extra of [[], ["--force"]]) {
      const installed = runCli(["install", "--host", host, "--scope", "project", "--project", project, ...extra, "--json"]);
      assert.equal(installed.status, 0, `${host}: ${installed.stderr || installed.stdout}`);
      assert.deepEqual(JSON.parse(installed.stdout).actions.map((item) => item.role), retainedRoles);
      assert.equal(await readFile(retiredPath, "utf8"), retiredContent, `${host} preserves retired file`);
      assert.equal(await readFile(oldRole("engineer"), "utf8"), "previous model override\n");
    }
    for (const override of [["--model", "example-model"], ["--reset"]]) {
      const configured = runCli(["models", "configure", "--host", host, "--scope", "project", "--project", project, "--role", "worker", ...override, "--json"]);
      assert.equal(configured.status, 2, `${host}: ${configured.stdout}`);
      assert.match(JSON.parse(configured.stdout).error, /--role must be one of: researcher, engineer, verifier/u);
      assert.equal(await readFile(retiredPath, "utf8"), retiredContent, `${host} refuses retired role writes`);
    }
  }
});

test("Grok Build and Cursor share role files and doctor inventories for each scope", async (t) => {
  const root = await temp("eao-grok-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const env = { HOME: home, USERPROFILE: home };
  const install = runCli(["grok-build", "--json"], { env });
  assert.equal(install.status, 0, install.stdout);
  assert.equal(JSON.parse(install.stdout).root, path.join(home, ".cursor", "agents"));
  const project = ["--scope", "project", "--project", root];
  const installed = runCli(["cursor", ...project, "--verifier-model", "custom"], { env });
  assert.equal(installed.status, 0, installed.stderr);
  const repeated = runCli(["install", "--host", "grok-build", ...project, "--json"], { env });
  assert.equal(repeated.status, 0, repeated.stdout);
  assert.ok(JSON.parse(repeated.stdout).actions.every((item) => item.action === "unchanged"));
  const doctor = runCli(["doctor", "--host", "cursor,grok-build", "--project", root, "--json"], { env });
  const { hosts } = JSON.parse(doctor.stdout);
  assert.equal(hosts.length, 1);
  assert.equal(hosts[0].project.root, path.join(root, ".cursor", "agents"));
  assert.equal(hosts[0].project.roles.find((role) => role.role === "verifier").model, "custom");
  assert.equal((await tree(root)).length, 6);
});

test("install applies independent settings in one pass and preserves unspecified settings on repeat", async (t) => {
  const project = await temp("eao-quick-");
  t.after(() => rm(project, { recursive: true, force: true }));
  const args = ["opencode", "--scope", "project", "--project", project];
  const settings = ["--researcher-model", "one/fast", "--engineer-model", "one/code#high", "--verifier-model", "two/review", "--verifier-reasoning", "low"];
  const dryRun = runCli([...args, ...settings, "--dry-run", "--json"]);
  assert.equal(dryRun.status, 0, dryRun.stdout);
  assert.deepEqual(JSON.parse(dryRun.stdout).actions.map(({ role, model, reasoning }) => [role, model, reasoning]), [
    ["researcher", "one/fast", null], ["engineer", "one/code", "high"], ["verifier", "two/review", "low"],
  ]);
  assert.deepEqual(await readdir(project), []);
  const install = runCli([...args, ...settings]);
  assert.equal(install.status, 0, install.stderr);
  const roles = path.join(project, ".opencode", "agents");
  const read = async (role) => parseRole("opencode", await readFile(rolePath(roles, "opencode", role), "utf8"));
  assert.equal((await read("researcher")).model, "one/fast");
  assert.equal((await read("engineer")).variant, "high");
  const updated = runCli([...args, "--engineer-model", "two/code"]);
  assert.equal(updated.status, 0, updated.stderr);
  const engineer = await read("engineer");
  assert.equal(engineer.model, "two/code");
  assert.equal(engineer.variant, "high");
  const verifier = await read("verifier");
  assert.equal(verifier.model, "two/review");
  assert.equal(verifier.variant, "low");
});

test("installing settings for one role preserves an omitted Claude model after reset", async (t) => {
  const { project, env, engineer, configure } = await diagnosticFixture(t, "claude-code");
  assert.equal(runCli([...configure, "--reset"], { env }).status, 0);
  const reset = await readFile(engineer, "utf8");
  assert.equal(parseRole("claude-code", reset).model, undefined);
  const install = runCli(["claude-code", "--scope", "project", "--project", project, "--researcher-model", "sonnet"], { env });
  assert.equal(install.status, 0, install.stderr);
  assert.equal(await readFile(engineer, "utf8"), reset);
  const researcher = rolePath(path.dirname(engineer), "claude-code", "researcher");
  assert.equal(parseRole("claude-code", await readFile(researcher, "utf8")).model, "sonnet");
});

test("repeat install keeps manually formatted settings and comments on unselected roles", async (t) => {
  const { project, env, engineer } = await diagnosticFixture(t, "codex");
  const [name, description, ...rest] = (await readFile(engineer, "utf8")).split("\n");
  const edited = ["# Keep this routing note", "model = 'custom'", description, name, ...rest].join("\n");
  await writeFile(engineer, edited);
  const install = runCli(["codex", "--scope", "project", "--project", project, "--researcher-model", "fast"], { env });
  assert.equal(install.status, 0, install.stderr);
  assert.equal(await readFile(engineer, "utf8"), edited);
  const researcher = rolePath(path.dirname(engineer), "codex", "researcher");
  assert.equal(parseRole("codex", await readFile(researcher, "utf8")).model, "fast");
});

test("a selected role keeps Windows line endings when its model changes or stays the same", async (t) => {
  for (const host of ["codex", "claude-code"]) {
    const { project, env, engineer, configure } = await diagnosticFixture(t, host);
    const initial = runCli([...configure, "--model", "previous"], { env });
    assert.equal(initial.status, 0, initial.stderr);
    const windows = (await readFile(engineer, "utf8")).replace(/\r?\n/gu, "\r\n");
    await writeFile(engineer, windows);
    const args = [host, "--scope", "project", "--project", project, "--engineer-model"];
    const repeat = runCli([...args, "previous", "--json"], { env });
    assert.equal(repeat.status, 0, repeat.stdout);
    assert.equal(JSON.parse(repeat.stdout).actions.find((entry) => entry.role === "engineer").action, "unchanged");
    assert.equal(await readFile(engineer, "utf8"), windows);
    const changed = runCli([...args, "next"], { env });
    assert.equal(changed.status, 0, changed.stderr);
    const content = await readFile(engineer, "utf8");
    assert.equal(parseRole(host, content).model, "next");
    assert.doesNotMatch(content, /(?<!\r)\n/u);
  }
});

test("a mismatched role identity stops the install before any model changes", async (t) => {
  const { project, env, engineer } = await diagnosticFixture(t, "codex");
  const researcher = rolePath(path.dirname(engineer), "codex", "researcher");
  const before = await readFile(researcher);
  const edited = (await readFile(engineer, "utf8")).replace("engineering-agent-orchestrator-engineer", "other-agent");
  await writeFile(engineer, edited);
  const result = runCli(["codex", "--scope", "project", "--project", project, "--researcher-model", "custom", "--engineer-model", "other", "--json"], { env });
  assert.equal(result.status, 1, result.stdout);
  assert.ok(JSON.parse(result.stdout).error.includes(engineer));
  assert.deepEqual(await readFile(researcher), before);
  assert.equal(await readFile(engineer, "utf8"), edited);
});

for (const [host, field] of [["codex", "model_reasoning_effort"], ["claude-code", "effort"], ["oh-my-pi", "thinking-level"], ["opencode", "variant"]]) {
  test(`upgrade replaces stale ${host} instructions and metadata, carrying only model and reasoning`, async (t) => {
    const { project, env, engineer } = await diagnosticFixture(t, host);
    const base = await readFile(engineer, "utf8");
    const model = host === "opencode" ? "vendor/base" : "custom";
    const old = host === "codex"
      ? `name = "engineering-agent-orchestrator-engineer"\ndescription = "Old"\ndeveloper_instructions = "Old"\nmodel = "${model}"\n${field} = "high"\nlegacy = true\n`
      : `---\nname: engineering-agent-orchestrator-engineer\ndescription: Old\nmode: subagent\nlegacy: true\nmodel: ${model}\n${field}: high\n---\nOld\n`;
    await writeFile(engineer, old);
    const args = [host, "--scope", "project", "--project", project, "--json"];
    const action = (...flags) => {
      const result = runCli([...args, ...flags], { env });
      assert.equal(result.status, 0, result.stderr || result.stdout);
      return JSON.parse(result.stdout).actions.find((item) => item.role === "engineer");
    };
    assert.equal(action("--dry-run").action, "replace");
    assert.equal(await readFile(engineer, "utf8"), old);
    assert.equal(action().action, "replace");
    const upgraded = await readFile(engineer, "utf8");
    const expected = parseRole(host, base);
    expected.model = model;
    expected[field] = "high";
    assert.deepEqual(parseRole(host, upgraded), expected);
    if (host !== "codex") assert.equal(upgraded.split("\n---\n")[1], base.split("\n---\n")[1]);
    assert.equal(action().action, "unchanged");
    assert.deepEqual(action("--force", "--dry-run").previous, { model, reasoning: "high" });
    assert.equal(await readFile(engineer, "utf8"), upgraded);
    await writeFile(engineer, old);
    const selected = action("--engineer-model", "vendor/new");
    assert.equal(selected.model, "vendor/new");
    assert.equal(selected.reasoning, "high");
  });
}

for (const host of ["claude-code", "codex"]) {
  test(`model edits and resets preserve ${host} comments, including on a repeated selection`, async (t) => {
    const { env, engineer, configure } = await diagnosticFixture(t, host);
    const source = await readFile(engineer, "utf8");
    const annotated = host === "codex"
      ? `# routing\nmodel = 'custom' # local model\n${source}`
      : source.replace("model: inherit", "# routing\nmodel: custom # local model");
    await writeFile(engineer, annotated);
    const noop = runCli([...configure, "--model", "custom", "--json"], { env });
    assert.equal(JSON.parse(noop.stdout).status, "unchanged");
    assert.equal(await readFile(engineer, "utf8"), annotated);
    for (const flags of [["--model", "next", "--reasoning", "high"], ["--reset"]]) {
      const result = runCli([...configure, ...flags], { env });
      assert.equal(result.status, 0, result.stderr);
      const after = await readFile(engineer, "utf8");
      assert.match(after, /# routing/u);
      assert.match(after, /# local model/u);
      assert.equal(parseRole(host, after).model, flags[0] === "--reset" ? undefined : "next");
    }
  });
}

test("a model edit cannot overwrite a lookalike TOML key inside the prompt", async (t) => {
  const { env, engineer, configure } = await diagnosticFixture(t, "codex");
  const contents = 'name = "engineering-agent-orchestrator-engineer"\ndescription = "Role"\ndeveloper_instructions = """\nmodel = "example"\n"""\nmodel = "actual"\n';
  await writeFile(engineer, contents);
  const result = runCli([...configure, "--model", "new"], { env });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(await readFile(engineer, "utf8"), contents);
});

test("YAML model aliases are protected during configuration and force can restore an unreadable file", async (t) => {
  const { env, engineer, project, configure } = await diagnosticFixture(t, "claude-code");
  const original = await readFile(engineer, "utf8");
  const linked = original.replace("model: inherit", "default: &base sonnet\nmodel: *base # routing");
  await writeFile(engineer, linked);
  const edit = runCli([...configure, "--model", "other"], { env });
  assert.equal(edit.status, 1, edit.stderr);
  assert.equal(await readFile(engineer, "utf8"), linked);
  const broken = linked.replace("default: &base sonnet\n", "");
  await writeFile(engineer, broken);
  const args = ["claude-code", "--scope", "project", "--project", project];
  assert.equal(runCli(args, { env }).status, 1);
  assert.equal(await readFile(engineer, "utf8"), broken);
  assert.equal(runCli([...args, "--force"], { env }).status, 0);
  assert.equal(await readFile(engineer, "utf8"), original);
});

test("unsupported hosts and invalid install options fail before any role is written", async (t) => {
  const project = await temp("eao-options-");
  t.after(() => rm(project, { recursive: true, force: true }));
  for (const inputs of [
    ["install", "--host", "gemini-cli"],
    ["install", "--host", "grok"],
    ["codex", "--model-provider", "second"],
    ["codex", "--engineer-reasoning", "high"],
    ["codex", "--force", "--verifier-model", "custom"],
    ["grok-build", "--researcher-model", "fast", "--verifier-model", "review", "--verifier-reasoning", "high"],
    ["opencode", "--researcher-model", "one/fast", "--verifier-model", "two/review#low", "--verifier-reasoning", "high"],
  ]) {
    const result = runCli([...inputs, "--scope", "project", "--project", project, "--json"]);
    assert.equal(result.status, 2, result.stdout);
    assert.ok(JSON.parse(result.stdout).error);
    assert.deepEqual(await readdir(project), []);
  }
});

test("Codex accepts custom provider model IDs and reports ignored per-role providers without editing them", async (t) => {
  const { env, engineer, configure, doctor } = await diagnosticFixture(t, "codex");
  const source = await readFile(engineer, "utf8");
  await writeFile(engineer, 'model_provider = "other"\n' + source);
  const report = runCli([...doctor, "--json"], { env });
  assert.equal(report.status, 0, report.stdout);
  const { hosts, warnings } = JSON.parse(report.stdout);
  assert.ok(warnings.length);
  assert.equal(hosts[0].project.roles.find((role) => role.role === "engineer").hasProviderOverride, true);
  const changed = runCli([...configure, "--model", "vendor/custom-model", "--reasoning", "custom-effort"], { env });
  assert.equal(changed.status, 0, changed.stderr);
  assert.match(changed.stderr, /model_provider/u);
  const role = parseRole("codex", await readFile(engineer, "utf8"));
  assert.equal(role.model, "vendor/custom-model");
  assert.equal(role.model_reasoning_effort, "custom-effort");
  assert.equal(role.model_provider, "other");
});

test("role model and native reasoning overrides validate and write without discovery", async () => {
  const { internals, main } = await import(`${pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href}?static-model=${Date.now()}`);
  const project = await temp("eao-static-model-");
  try {
    for (const host of Object.keys(hostRoles)) {
      const install = await main(["install", "--host", host, "--scope", "project", "--project", project]);
      assert.equal(install, 0, `${host} install`);
      const model = host === "opencode" ? "example/provider-model" : host === "antigravity" ? "flash" : "example-model";
      const reasoning = ["claude-code", "codex", "opencode", "oh-my-pi"].includes(host) ? "high" : null;
      const configured = await main(["models", "configure", "--host", host, "--scope", "project", "--project", project, "--role", "engineer", "--model", model, ...(reasoning ? ["--reasoning", reasoning] : [])]);
      assert.equal(configured, 0, `${host} model configuration`);
      const file = path.join(internals.roleAgentRoot(host, "project", project), internals.roleFileName(host, "engineer"));
      const configuredValue = parseRole(host, await readFile(file, "utf8"));
      assert.equal(configuredValue.model, model, `${host} parsed model override`);
      const reasoningField = { "claude-code": "effort", codex: "model_reasoning_effort", opencode: "variant", "oh-my-pi": "thinking-level" }[host];
      if (reasoningField) assert.equal(configuredValue[reasoningField], "high", `${host} parsed reasoning override`);
      if (host === "claude-code") {
        const invalidEffort = await main(["models", "configure", "--host", host, "--scope", "project", "--project", project, "--role", "engineer", "--model", model, "--reasoning", "ultra"]);
        assert.equal(invalidEffort, 2);
        assert.equal(parseRole(host, await readFile(file, "utf8"))["effort"], "high", "invalid Claude effort must not change the file");
      }
      const repeatInstall = await main(["install", "--host", host, "--scope", "project", "--project", project]);
      assert.equal(repeatInstall, 0, `${host} repeat install retains valid overrides`);
      const repeatedValue = parseRole(host, await readFile(file, "utf8"));
      if (reasoningField) assert.equal(repeatedValue[reasoningField], "high");
      const reset = await main(["models", "configure", "--host", host, "--scope", "project", "--project", project, "--role", "engineer", "--reset"]);
      assert.equal(reset, 0, `${host} model reset`);
      const restored = parseRole(host, await readFile(file, "utf8"));
      assert.equal(restored.model, host === "antigravity" ? "inherit" : undefined, `${host} restores model inheritance`);
      if (reasoningField) assert.equal(restored[reasoningField], undefined, `${host} removes native reasoning override`);
    }
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor is read-only and inventories duplicate user/project roles", async () => {
  const { main } = await import(`${pathToFileURL(path.join(PACKAGE_ROOT, "lib", "eao.mjs")).href}?doctor=${Date.now()}`);
  const project = await temp("eao-doctor-roots-");
  const previousCodexHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = path.join(project, "user home ü", "codex");
  try {
    for (const scopeArgs of [["--scope", "user"], ["--scope", "project", "--project", project]]) {
      assert.equal(await main(["install", "--host", "codex", ...scopeArgs]), 0);
    }
    const projectEngineer = path.join(project, ".codex", "agents", "engineering-agent-orchestrator-engineer.toml");
    const projectBefore = await readFile(projectEngineer, "utf8");
    await writeFile(projectEngineer, `${projectBefore}\nsandbox_mode = "read-only"\n`);
    for (const [scopeArgs, model] of [
      [["--scope", "user"], "user-model"],
      [["--scope", "project", "--project", project], "project-model"],
    ]) {
      assert.equal(await main(["models", "configure", "--host", "codex", ...scopeArgs, "--role", "engineer", "--model", model]), 0);
    }
    let output = "";
    const stdoutWrite = process.stdout.write;
    process.stdout.write = (chunk) => { output += String(chunk); return true; };
    let status;
    try { status = await main(["doctor", "--host", "codex", "--project", project, "--json"]); }
    finally { process.stdout.write = stdoutWrite; }
    assert.equal(status, 0);
    const report = JSON.parse(output);
    assert.equal(report.status, "configuration-valid");
    assert.equal(report.hosts[0].status, "configuration-valid");
    assert.deepEqual(report.hosts[0].duplicates, ["researcher", "engineer", "verifier"]);
    assert.deepEqual(report.hosts[0].coverage.find((item) => item.role === "engineer"), { role: "engineer", scopes: ["user", "project"] });
    assert.equal(report.hosts[0].project.roles.find((item) => item.role === "engineer").model, "project-model");
    assert.equal(report.hosts[0].user.roles.find((item) => item.role === "engineer").model, "user-model");
    assert.equal(parseToml(await readFile(projectEngineer, "utf8")).sandbox_mode, "read-only");
  } finally {
    if (previousCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previousCodexHome;
    await rm(project, { recursive: true, force: true });
  }
});

test("a non-directory host ancestor refuses install with native path diagnostics and no writes", async (t) => {
  const project = await temp("eao-write-error-");
  t.after(() => rm(project, { recursive: true, force: true }));
  const cursorRoot = path.join(project, ".cursor");
  const adjacent = path.join(project, "adjacent-settings.json");
  await writeFile(cursorRoot, "not a directory");
  await writeFile(adjacent, "preserve\n");
  const result = runCli(["install", "--host", "cursor", "--scope", "project", "--project", project]);
  assert.ok([1, 2].includes(result.status), `preflight refusal exit status: ${result.status}`);
  assert.ok(result.stderr.includes(cursorRoot), `diagnostic should use the native path ${cursorRoot}: ${result.stderr}`);
  assert.match(result.stderr, /\bENOTDIR\b/u, "diagnostic should retain the filesystem error code");
  assert.equal(await readFile(adjacent, "utf8"), "preserve\n");
  await assert.rejects(access(path.join(cursorRoot, "agents")), (error) => ["ENOENT", "ENOTDIR"].includes(error.code));
  assert.equal(await readFile(cursorRoot, "utf8"), "not a directory");
});

test("doctor process reports invalid YAML, TOML, and nonregular role targets with failure status", async (t) => {
  const root = await temp("eao-doctor-invalid-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = path.join(root, "user home ü");
  const project = path.join(root, "project");
  await mkdir(project, { recursive: true });
  const env = { HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, "codex") };
  const cursorRoot = path.join(home, ".cursor", "agents");
  const codexRoot = path.join(env.CODEX_HOME, "agents");
  const claudeRoot = path.join(home, ".claude", "agents");
  await mkdir(cursorRoot, { recursive: true });
  await mkdir(codexRoot, { recursive: true });
  await mkdir(claudeRoot, { recursive: true });
  const cursorFile = rolePath(cursorRoot, "cursor", "researcher");
  const codexFile = rolePath(codexRoot, "codex", "researcher");
  const claudeFile = rolePath(claudeRoot, "claude-code", "researcher");
  const cursorBytes = "---\nname: [unterminated\n---\nbody\n";
  const codexBytes = "name = \"engineering-agent-orchestrator-researcher\"\ndescription = [\n";
  await writeFile(cursorFile, cursorBytes);
  await writeFile(codexFile, codexBytes);
  await mkdir(claudeFile);
  const result = runCli(["doctor", "--host", "cursor,codex,claude-code", "--project", project, "--json"], { env });
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.equal(result.stderr, "");
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "invalid");
  assert.deepEqual(report.hosts.map((host) => host.status), ["invalid", "invalid", "invalid"]);
  assert.equal(await readFile(cursorFile, "utf8"), cursorBytes);
  assert.equal(await readFile(codexFile, "utf8"), codexBytes);
  assert.equal((await lstat(claudeFile)).isDirectory(), true);
});

test("doctor validates its project and distinguishes invalid, incomplete, and valid configurations", async (t) => {
  const root = await temp("eao-doctor-status-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  await mkdir(project, { recursive: true });
  const env = { HOME: home, USERPROFILE: home };
  const missingProject = path.join(root, "missing project");
  const nonexistent = runCli(["doctor", "--host", "cursor", "--project", missingProject, "--json"], { env });
  assert.equal(nonexistent.status, 2);
  assert.equal(nonexistent.stderr, "");
  assert.match(JSON.parse(nonexistent.stdout).error, /Project directory does not exist/u);

  const incomplete = runCli(["doctor", "--host", "cursor", "--project", project, "--json"], { env });
  assert.equal(incomplete.status, 0);
  assert.equal(JSON.parse(incomplete.stdout).status, "incomplete");
  assert.equal(JSON.parse(incomplete.stdout).hosts[0].status, "incomplete");

  const installed = runCli(["install", "--host", "cursor", "--scope", "project", "--project", project], { env });
  assert.equal(installed.status, 0, installed.stderr);
  const engineer = path.join(project, ".cursor", "agents", "engineering-agent-orchestrator-engineer.md");
  const original = await readFile(engineer);
  const valid = runCli(["doctor", "--host", "cursor", "--project", project, "--json"], { env });
  assert.equal(valid.status, 0);
  assert.equal(JSON.parse(valid.stdout).status, "configuration-valid");

  await writeFile(engineer, "---\nname: wrong-agent\ndescription: valid description\n---\nvalid prompt\n");
  const invalid = runCli(["doctor", "--host", "cursor", "--project", project, "--json"], { env });
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(invalid.stdout).hosts[0].status, "invalid");
  assert.notDeepEqual(await readFile(engineer), original);
});

test("doctor validates declared role identity and nonempty Codex required fields", async (t) => {
  const root = await temp("eao-doctor-identity-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  await mkdir(project, { recursive: true });
  const env = { HOME: path.join(root, "home"), USERPROFILE: path.join(root, "home"), CODEX_HOME: path.join(root, "codex") };
  for (const host of Object.keys(hostRoles)) {
    const installed = runCli(["install", "--host", host, "--scope", "project", "--project", project], { env });
    assert.equal(installed.status, 0, `${host}: ${installed.stderr}`);
  }
  for (const host of ["claude-code", "codex", "cursor", "antigravity", "oh-my-pi"]) {
    const filename = rolePath(path.join(project, {
      "claude-code": ".claude/agents", codex: ".codex/agents", cursor: ".cursor/agents",
      antigravity: ".agents/agents", "oh-my-pi": ".omp/agents",
    }[host]), host, "researcher");
    const content = await readFile(filename, "utf8");
    if (host === "codex") {
      await writeFile(filename, content.replace('name = "engineering-agent-orchestrator-researcher"', 'name = ""'));
    } else {
      await writeFile(filename, content.replace("name: engineering-agent-orchestrator-researcher", "name: engineering-agent-orchestrator-engineer"));
    }
    const result = runCli(["doctor", "--host", host, "--project", project, "--json"], { env });
    assert.equal(result.status, 1, `${host}: ${result.stdout}`);
    assert.equal(JSON.parse(result.stdout).hosts[0].status, "invalid", host);
  }
  const researcher = rolePath(path.join(project, ".codex", "agents"), "codex", "researcher");
  const codex = parseToml(await readFile(researcher, "utf8"));
  codex.name = "engineering-agent-orchestrator-researcher";
  codex.description = "   ";
  await writeFile(researcher, `name = "${codex.name}"\ndescription = "${codex.description}"\ndeveloper_instructions = ${JSON.stringify(codex.developer_instructions)}\n`);
  const emptyRequired = runCli(["doctor", "--host", "codex", "--project", project, "--json"], { env });
  assert.equal(emptyRequired.status, 1);
  assert.equal(JSON.parse(emptyRequired.stdout).hosts[0].status, "invalid");
  await writeFile(researcher, `name = "${codex.name}"\ndescription = "valid description"\ndeveloper_instructions = ${JSON.stringify(codex.developer_instructions)}\nmodel = " model-with-spaces "\n`);
  const invalidStoredModel = runCli(["doctor", "--host", "codex", "--project", project, "--json"], { env });
  assert.equal(invalidStoredModel.status, 1);
  assert.equal(JSON.parse(invalidStoredModel.stdout).hosts[0].status, "invalid");
});

test("invalid Antigravity model tiers fail before writing and doctor rejects stored invalid tiers", async (t) => {
  const root = await temp("eao-antigravity-model-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  await mkdir(project, { recursive: true });
  const env = { HOME: path.join(root, "home"), USERPROFILE: path.join(root, "home") };
  const install = runCli(["install", "--host", "antigravity", "--scope", "project", "--project", project], { env });
  assert.equal(install.status, 0, install.stderr);
  const engineer = path.join(project, ".agents", "agents", "engineering-agent-orchestrator-engineer.md");
  for (const model of ["inherit", "flash", "pro", "flash_lite"]) {
    const configured = runCli(["models", "configure", "--host", "antigravity", "--scope", "project", "--project", project, "--role", "engineer", "--model", model], { env });
    assert.equal(configured.status, 0, configured.stderr);
    assert.equal(parseRole("antigravity", await readFile(engineer, "utf8")).model, model);
  }
  const report = runCli(["doctor", "--host", "antigravity", "--project", project, "--json"], { env });
  assert.equal(report.status, 0, report.stdout);
  assert.equal(JSON.parse(report.stdout).hosts[0].project.roles.find((item) => item.role === "engineer").model, "flash_lite");
  const reset = runCli(["models", "configure", "--host", "antigravity", "--scope", "project", "--project", project, "--role", "engineer", "--reset"], { env });
  assert.equal(reset.status, 0, reset.stderr);
  assert.equal(parseRole("antigravity", await readFile(engineer, "utf8")).model, "inherit");
  const original = await readFile(engineer);
  const refused = runCli(["models", "configure", "--host", "antigravity", "--scope", "project", "--project", project, "--role", "engineer", "--model", "example-model"], { env });
  assert.equal(refused.status, 2);
  assert.deepEqual(await readFile(engineer), original);
  const changed = (await readFile(engineer, "utf8")).replace(/^model: (?:inherit|flash|pro)$/mu, "model: example-model");
  await writeFile(engineer, changed);
  const doctor = runCli(["doctor", "--host", "antigravity", "--project", project, "--json"], { env });
  assert.equal(doctor.status, 1);
  assert.equal(JSON.parse(doctor.stdout).hosts[0].status, "invalid");
});

async function diagnosticFixture(t, host) {
  const root = await temp("eao-diagnostics-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  await mkdir(project);
  const env = { HOME: path.join(root, "home"), USERPROFILE: path.join(root, "home"), OPENCODE_CONFIG_DIR: path.join(root, "opencode") };
  const installed = runCli(["install", "--host", host, "--scope", "project", "--project", project, "--json"], { env });
  assert.equal(installed.status, 0, installed.stderr);
  const engineer = JSON.parse(installed.stdout).actions.find((item) => item.role === "engineer").path;
  const configure = ["models", "configure", "--host", host, "--scope", "project", "--project", project, "--role", "engineer"];
  const doctor = ["doctor", "--host", host, "--project", project];
  return { project, env, engineer, configure, doctor };
}

test("Oh My Pi rejects invalid CLI thinking selectors without writes", async (t) => {
  const { env, engineer, configure } = await diagnosticFixture(t, "oh-my-pi");
  const before = await readFile(engineer);
  for (const reasoning of ["totally-invalid", "m", "h", "au", "HIGH"]) {
    const result = runCli([...configure, "--model", "example-model", "--reasoning", reasoning], { env });
    assert.equal(result.status, 2, `${reasoning}: ${result.stdout}`);
    assert.match(result.stderr, /thinking/u);
    assert.deepEqual(await readFile(engineer), before);
  }
});

test("Oh My Pi doctor rejects invalid stored thinking selectors", async (t) => {
  const { env, engineer, doctor } = await diagnosticFixture(t, "oh-my-pi");
  const source = await readFile(engineer, "utf8");
  for (const reasoning of ["totally-invalid", "m", "au", "HIGH"]) {
    await writeFile(engineer, source.replace("---\n", `---\nthinking-level: ${reasoning}\n`));
    const result = runCli([...doctor, "--json"], { env });
    assert.equal(result.status, 1, reasoning);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "invalid");
    assert.match(report.hosts[0].project.roles.find((item) => item.role === "engineer").error, /thinking/u);
  }
});

test("Oh My Pi preserves accepted selector spelling through model updates and reinstall", async (t) => {
  const { env, engineer, configure, project, doctor } = await diagnosticFixture(t, "oh-my-pi");
  for (const reasoning of ["inherit", "off", "minimal", "low", "medium", "high", "xhigh", "max", "auto", "in", "of", "mi", "lo", "me", "hi", "xh", "ma"]) {
    const configured = runCli([...configure, "--model", "example-model", "--reasoning", reasoning], { env });
    assert.equal(configured.status, 0, `${reasoning}: ${configured.stderr}`);
    assert.equal(parseRole("oh-my-pi", await readFile(engineer, "utf8"))["thinking-level"], reasoning);
    assert.equal(runCli([...doctor, "--json"], { env }).status, 0);
  }
  assert.equal(runCli([...configure, "--model", "new-model"], { env }).status, 0);
  assert.equal(runCli(["install", "--host", "oh-my-pi", "--scope", "project", "--project", project], { env }).status, 0);
  const retained = parseRole("oh-my-pi", await readFile(engineer, "utf8"));
  assert.equal(retained.model, "new-model");
  assert.equal(retained["thinking-level"], "ma");
  assert.equal(runCli([...configure, "--reset"], { env }).status, 0);
  const reset = parseRole("oh-my-pi", await readFile(engineer, "utf8"));
  assert.equal(reset.model, undefined);
  assert.equal(reset["thinking-level"], undefined);
});

test("OpenCode derives absent identity for configuration and doctor output", async (t) => {
  const { env, engineer, configure, doctor } = await diagnosticFixture(t, "opencode");
  const configured = runCli([...configure, "--model", "provider/model", "--json"], { env });
  assert.equal(configured.status, 0, configured.stderr);
  assert.equal(JSON.parse(configured.stdout).current.name, "engineering-agent-orchestrator-engineer");
  const report = JSON.parse(runCli([...doctor, "--json"], { env }).stdout);
  assert.equal(report.hosts[0].project.roles.find((item) => item.role === "engineer").name, "engineering-agent-orchestrator-engineer");
});

test("OpenCode rejects explicit mismatched or empty identities before configuration writes", async (t) => {
  const { env, engineer, configure, doctor } = await diagnosticFixture(t, "opencode");
  const source = await readFile(engineer, "utf8");
  for (const name of ["completely-different-agent", '""', "null", "42"]) {
    const changed = source.replace("---\n", `---\nname: ${name}\n`);
    await writeFile(engineer, changed);
    const invalid = runCli([...configure, "--model", "provider/model"], { env });
    assert.equal(invalid.status, 2, name);
    assert.equal(await readFile(engineer, "utf8"), changed);
    assert.equal(runCli([...doctor, "--json"], { env }).status, 1, name);
  }
  await writeFile(engineer, source.replace("---\n", "---\nname: engineering-agent-orchestrator-engineer\n"));
  assert.equal(runCli([...configure, "--model", "provider/model"], { env }).status, 0);
});

test("doctor reports coverage and duplicates without native precedence claims", async (t) => {
  const { project, env, engineer, doctor } = await diagnosticFixture(t, "opencode");
  const installed = runCli(["install", "--host", "opencode", "--scope", "user", "--json"], { env });
  assert.equal(installed.status, 0, installed.stderr);
  const userEngineer = JSON.parse(installed.stdout).actions.find((item) => item.role === "engineer").path;
  for (const [scope, model, reasoning] of [["user", "provider/user-model", "customUser"], ["project", "provider/project-model", "customProject"]]) {
    const result = runCli(["models", "configure", "--host", "opencode", "--scope", scope,
      ...(scope === "project" ? ["--project", project] : []), "--role", "engineer", "--model", model, "--reasoning", reasoning], { env });
    assert.equal(result.status, 0, result.stderr);
  }
  const valid = JSON.parse(runCli([...doctor, "--json"], { env }).stdout).hosts[0];
  assert.equal(valid.user.roles.find((item) => item.role === "engineer").model, "provider/user-model");
  assert.equal(valid.user.roles.find((item) => item.role === "engineer").reasoning, "customUser");
  assert.equal(valid.project.roles.find((item) => item.role === "engineer").model, "provider/project-model");
  assert.equal(valid.project.roles.find((item) => item.role === "engineer").reasoning, "customProject");
  assert.deepEqual(valid.coverage, [
    { role: "researcher", scopes: ["user", "project"] }, { role: "engineer", scopes: ["user", "project"] },
    { role: "verifier", scopes: ["user", "project"] },
  ]);
  assert.deepEqual(valid.duplicates, ["researcher", "engineer", "verifier"]);
  assert.equal(Object.hasOwn(valid, "effective"), false);
  assert.equal(JSON.stringify(valid).includes('"source"'), false);
  await writeFile(engineer, "---\nbroken: [\n---\nprompt\n");
  const invalidResult = runCli([...doctor, "--json"], { env });
  const invalid = JSON.parse(invalidResult.stdout);
  assert.equal(invalidResult.status, 1);
  assert.equal(invalid.status, "invalid");
  assert.deepEqual(invalid.hosts[0].coverage.find((item) => item.role === "engineer"), { role: "engineer", scopes: ["user"] });
  assert.equal(invalid.hosts[0].duplicates.includes("engineer"), false);
  await rm(engineer);
  await rm(userEngineer);
  const incomplete = JSON.parse(runCli([...doctor, "--json"], { env }).stdout);
  assert.equal(incomplete.status, "incomplete");
  assert.deepEqual(incomplete.hosts[0].coverage.find((item) => item.role === "engineer"), { role: "engineer", scopes: [] });
  assert.equal(incomplete.projectRoot, project);
});

test("doctor text exposes both inventories with scope path identity and invalid cause", async (t) => {
  const { env, engineer, doctor } = await diagnosticFixture(t, "opencode");
  const installed = runCli(["install", "--host", "opencode", "--scope", "user", "--json"], { env });
  assert.equal(installed.status, 0, installed.stderr);
  const userEngineer = JSON.parse(installed.stdout).actions.find((item) => item.role === "engineer").path;
  await writeFile(engineer, "---\nbroken: [\n---\nprompt\n");
  const result = runCli(doctor, { env });
  assert.equal(result.status, 1);
  assert.ok(result.stdout.includes(userEngineer));
  assert.ok(result.stdout.includes(engineer));
  assert.match(result.stdout, /user\/engineer: valid/u);
  assert.match(result.stdout, /project\/engineer: invalid/u);
  assert.match(result.stdout, /engineering-agent-orchestrator-engineer/u);
  assert.match(result.stdout, /invalid YAML/u);
});

test("JSON mode survives argument parsing errors", () => {
  for (const args of [
    ["doctor", "--host", "opencode", "--typo", "--json"],
    ["doctor", "--json", "--host"],
    ["unknown", "--json"],
    ["models", "--json"],
    ["doctor", "--host", "opencode", "--host", "codex", "--json"],
    ["models", "configure", "--host", "oh-my-pi", "--role", "engineer", "--model", "model", "--reasoning", "invalid", "--json"],
  ]) {
    const result = runCli(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stderr, "", args.join(" "));
    assert.equal(typeof JSON.parse(result.stdout).error, "string");
  }
});

for (const host of ["claude-code", "codex", "cursor", "antigravity", "oh-my-pi", "devin"]) {
  test(`host-aware model inheritance: ${host}`, async (t) => {
    const { env, engineer, configure, project } = await diagnosticFixture(t, host);
    const reasoningField = { "claude-code": "effort", codex: "model_reasoning_effort", "oh-my-pi": "thinking-level" }[host];
    const model = host === "antigravity" ? "flash" : "example-model";
    const configured = runCli([...configure, "--model", model, ...(reasoningField ? ["--reasoning", "high"] : [])], { env });
    assert.equal(configured.status, 0, configured.stderr);
    const before = await readFile(engineer, "utf8");
    const dryRun = runCli([...configure, "--model", "inherit", "--dry-run", "--json"], { env });
    assert.equal(dryRun.status, 0, dryRun.stdout);
    assert.equal(await readFile(engineer, "utf8"), before, "dry run preserves the file");
    const expected = parseRole(host, before);
    if (["codex", "oh-my-pi", "devin"].includes(host)) delete expected.model;
    else expected.model = "inherit";
    const inherited = runCli([...configure, "--model", "inherit", "--json"], { env });
    assert.equal(inherited.status, 0, inherited.stdout);
    assert.deepEqual(parseRole(host, await readFile(engineer, "utf8")), expected, "only native model selection changes");
    assert.equal(JSON.parse(inherited.stdout).current.model, expected.model);
    if (host !== "codex") {
      assert.equal((await readFile(engineer, "utf8")).split(/\n---\n/u)[1], before.split(/\n---\n/u)[1], "prompt body is preserved");
    }
    const repeated = runCli([...configure, "--model", "inherit", "--json"], { env });
    assert.equal(repeated.status, 0, repeated.stdout);
    assert.equal(JSON.parse(repeated.stdout).status, "unchanged");
    const reinstalled = runCli(["install", "--host", host, "--scope", "project", "--project", project], { env });
    assert.equal(reinstalled.status, 0, reinstalled.stderr);
    assert.deepEqual(parseRole(host, await readFile(engineer, "utf8")), expected, "repeat install retains inheritance and effort");
    if (reasoningField) {
      const explicit = runCli([...configure, "--model", "inherit", "--reasoning", "low"], { env });
      assert.equal(explicit.status, 0, explicit.stderr);
      expected[reasoningField] = "low";
      assert.deepEqual(parseRole(host, await readFile(engineer, "utf8")), expected, "explicit reasoning is applied independently");
    }
    const reset = runCli([...configure, "--reset"], { env });
    assert.equal(reset.status, 0, reset.stderr);
    const cleared = parseRole(host, await readFile(engineer, "utf8"));
    assert.equal(cleared.model, host === "antigravity" ? "inherit" : undefined);
    if (reasoningField) assert.equal(cleared[reasoningField], undefined, "reset clears effort too");
  });
}

test("OpenCode explicitly rejects model inherit without modifying configuration", async (t) => {
  const { env, engineer, configure } = await diagnosticFixture(t, "opencode");
  const configured = runCli([...configure, "--model", "provider/model", "--reasoning", "high"], { env });
  assert.equal(configured.status, 0, configured.stderr);
  const before = await readFile(engineer);
  const inherited = runCli([...configure, "--model", "inherit", "--json"], { env });
  assert.equal(inherited.status, 2);
  assert.match(JSON.parse(inherited.stdout).error, /--model inherit is not supported for OpenCode.*--reset/u);
  assert.deepEqual(await readFile(engineer), before);
  const reset = runCli([...configure, "--reset"], { env });
  assert.equal(reset.status, 0, reset.stderr);
  const cleared = parseRole("opencode", await readFile(engineer, "utf8"));
  assert.equal(cleared.model, undefined);
  assert.equal(cleared.variant, undefined);
});

test("OpenCode rejects conflicting reasoning flags without modifying the role", async (t) => {
  const { env, engineer, configure } = await diagnosticFixture(t, "opencode");
  const before = await readFile(engineer);
  const rejected = runCli([...configure, "--model", "provider/model#low", "--reasoning", "high", "--json"], { env });
  assert.equal(rejected.status, 2, rejected.stdout);
  assert.match(JSON.parse(rejected.stdout).error, /conflicts/u);
  assert.deepEqual(await readFile(engineer), before);

  const agreed = runCli([...configure, "--model", "provider/model#low", "--reasoning", "low", "--json"], { env });
  assert.equal(agreed.status, 0, agreed.stdout);
  const saved = parseRole("opencode", await readFile(engineer, "utf8"));
  assert.equal(saved.model, "provider/model");
  assert.equal(saved.variant, "low");
});

test("OpenCode doctor and model updates follow the variant selected by native V2 files", async (t) => {
  const { env, engineer, configure, doctor, project } = await diagnosticFixture(t, "opencode");
  const source = await readFile(engineer, "utf8");
  for (const legacyVariant of ["", "variant: high\n"]) {
    await writeFile(engineer, source.replace("---\n", `---\nmodel: provider/model#low\n${legacyVariant}`));
    const report = runCli([...doctor, "--json"], { env });
    assert.equal(report.status, 0, report.stdout);
    const configured = JSON.parse(report.stdout).hosts[0].project.roles.find((item) => item.role === "engineer");
    assert.equal(configured.model, "provider/model");
    assert.equal(configured.reasoning, "low");
  }

  const updated = runCli([...configure, "--model", "provider/new-model", "--json"], { env });
  assert.equal(updated.status, 0, updated.stdout);
  assert.deepEqual(JSON.parse(updated.stdout).previous, { model: "provider/model", reasoning: "low" });
  const reinstalled = runCli(["install", "--host", "opencode", "--scope", "project", "--project", project], { env });
  assert.equal(reinstalled.status, 0, reinstalled.stderr);
  const saved = parseRole("opencode", await readFile(engineer, "utf8"));
  assert.equal(saved.model, "provider/new-model");
  assert.equal(saved.variant, "low");

  const changed = runCli([...configure, "--model", "provider/new-model#high", "--json"], { env });
  assert.equal(changed.status, 0, changed.stdout);
  assert.equal(JSON.parse(changed.stdout).current.reasoning, "high");
});
