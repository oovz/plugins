#!/usr/bin/env node
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parse as parseToml } from "smol-toml";
import { allHostTargets, renderHost, resolveHost, supportsHost } from "./lib/hosts.mjs";
import { assert, assertSupportedListingText, classifyCodexComponents, discoverMarketplace, flatAgentId, inspectPlugin, inspectSkill, parseFrontmatter, ROOT } from "./lib/marketplace.mjs";
import { assertCatalogMatchesSchemas } from "./lib/schema.mjs";

const CLAUDE_TOOLS = new Set(["Read", "Grep", "Glob", "Write", "Edit", "Bash", "WebSearch", "WebFetch", "Agent", "AskUserQuestion"]);
const OH_MY_PI_TOOLS = new Set([
  "ask",
  "ast_edit",
  "ast_grep",
  "bash",
  "browser",
  "checkpoint",
  "computer",
  "debug",
  "edit",
  "eval",
  "generate_image",
  "github",
  "glob",
  "grep",
  "hub",
  "inspect_image",
  "learn",
  "lsp",
  "manage_skill",
  "memory_edit",
  "read",
  "recall",
  "reflect",
  "retain",
  "rewind",
  "security_scan",
  "task",
  "todo",
  "tts",
  "web_search",
  "write",
]);

export function assertKnownOhMyPiTools(tools, label = "Oh My Pi agent") {
  assert(Array.isArray(tools), `${label} must declare tools as an array`);
  for (const tool of tools) assert(OH_MY_PI_TOOLS.has(tool), `${label} has unknown tool ${tool}`);
}

function artifactMap(artifacts) {
  return new Map(artifacts.map((artifact) => [artifact.path, artifact.content]));
}

function parseMarkdownArtifact(content, label) {
  return parseFrontmatter(content.toString("utf8"), label);
}

function validateRenderedAgent(plugin, agent, target, artifacts) {
  const flat = flatAgentId(plugin.manifest.id, agent.id);
  const inheritsPermissions = agent.permissionPolicy === "inherit";
  const scoped = agent.permissionPolicy === "scoped";
  const readOnly = agent.workspace === "read-only";
  if (target.id === "claude-code") {
    const parsed = parseMarkdownArtifact(artifacts.get(`agents/${agent.id}.md`), `Claude agent ${agent.id}`);
    assert(parsed.frontmatter.name === agent.id && parsed.frontmatter.model === "inherit", `Claude agent ${agent.id} must use scoped id and inherit its model`);
    const denied = new Set(String(parsed.frontmatter.disallowedTools ?? "").split(/,\s*/).filter(Boolean));
    if (inheritsPermissions || scoped) {
      assert(parsed.frontmatter.tools === undefined, `Claude agent ${agent.id} must inherit the host's tool pool`);
      if (inheritsPermissions) {
        assert(parsed.frontmatter.disallowedTools === undefined, `Claude permission-inheriting agent ${agent.id} must not set disallowedTools`);
        return;
      }
      for (const tool of ["Write", "Edit", "NotebookEdit"]) {
        assert(denied.has(tool) === readOnly, `Claude agent ${agent.id} has an incorrect restriction on ${tool}`);
      }
      assert(denied.has("Agent") === !agent.delegates && denied.has("AskUserQuestion") === !agent.question, `Claude agent ${agent.id} has invalid delegation or question permissions`);
      if (agent.shell) assert(!denied.has("Bash") && !denied.has("PowerShell"), `Claude agent ${agent.id} must retain shell access`);
      return;
    }
    const tools = new Set(String(parsed.frontmatter.tools).split(/,\s*/).filter(Boolean));
    for (const tool of tools) assert(CLAUDE_TOOLS.has(tool), `Claude agent ${agent.id} has unknown tool ${tool}`);
    if (agent.workspace === "read-only") for (const tool of ["Write", "Edit"]) assert(!tools.has(tool), `Claude read-only agent ${agent.id} exposes ${tool}`);
    if (!agent.shell) assert(!tools.has("Bash"), `Claude shell-denied agent ${agent.id} exposes Bash`);
    if (!agent.external) for (const tool of ["WebSearch", "WebFetch"]) assert(!tools.has(tool), `Claude external-denied agent ${agent.id} exposes ${tool}`);
    if (agent.workspace === "workspace-write") for (const tool of ["Write", "Edit"]) assert(tools.has(tool), `Claude writable agent ${agent.id} must expose ${tool}`);
    if (agent.shell) assert(tools.has("Bash"), `Claude shell-capable agent ${agent.id} must expose Bash`);
    if (agent.external) for (const tool of ["WebSearch", "WebFetch"]) assert(tools.has(tool), `Claude external-capable agent ${agent.id} must expose ${tool}`);
    if (agent.delegates) assert(tools.has("Agent"), `Claude delegating agent ${agent.id} must expose Agent`);
    if (agent.question) assert(tools.has("AskUserQuestion"), `Claude question-capable agent ${agent.id} must expose AskUserQuestion`);
    if (!agent.delegates) assert(denied.has("Agent"), `Claude leaf agent ${agent.id} must deny Agent`);
    if (!agent.question) assert(denied.has("AskUserQuestion"), `Claude agent ${agent.id} must deny direct user questions`);
  } else if (target.id === "codex") {
    const value = parseToml(artifacts.get(`companion/agents/${flat}.toml`).toString("utf8"));
    assert(value.name === flat, `Codex agent ${agent.id} has incorrect id`);
    assert(value.sandbox_mode === undefined, `Codex agent ${agent.id} inherits the parent session's sandbox`);
    assert(value.model === undefined && value.model_reasoning_effort === undefined, `Codex agent ${agent.id} must inherit model and reasoning`);
  } else if (target.id === "antigravity") {
    const parsed = parseMarkdownArtifact(artifacts.get(`agents/${flat}.md`), `Antigravity agent ${agent.id}`);
    const fm = parsed.frontmatter;
    assert(fm.name === flat && fm.mainAgent === false && fm.subagent === true && fm.model === "inherit" && fm.commandExecutionPolicy === "sandbox", `Antigravity agent ${agent.id} has invalid required frontmatter`);
    assert(Array.isArray(fm.tools), `Antigravity agent ${agent.id} must declare its allowed tools`);
    const capabilities = {
      read_file: true,
      write_file: agent.workspace === "workspace-write",
      edit_file: agent.workspace === "workspace-write",
      run_command: agent.shell,
      manage_task: agent.shell,
      search_web: agent.external,
      invoke_subagent: agent.delegates,
      ask_question: agent.question
    };
    for (const tool of fm.tools) assert(Object.hasOwn(capabilities, tool), `Antigravity agent ${agent.id} has unknown tool ${tool}`);
    for (const [tool, allowed] of Object.entries(capabilities)) {
      assert(fm.tools.includes(tool) === allowed, `Antigravity agent ${agent.id} must ${allowed ? "allow" : "omit"} ${tool}`);
    }
  } else if (target.id === "cursor") {
    const parsed = parseMarkdownArtifact(artifacts.get(`agents/${flat}.md`), `Cursor agent ${agent.id}`);
    const fm = parsed.frontmatter;
    assert(inheritsPermissions || scoped, `Cursor cannot apply explicit permissions to ${agent.id}`);
    assert(fm.name === flat && fm.description === agent.description, `Cursor agent ${agent.id} has invalid identity or description`);
    assert(fm.model === undefined && fm.tools === undefined, `Cursor agent ${agent.id} must inherit model and tools`);
    assert(fm.readonly === (scoped && readOnly && !agent.shell ? true : undefined), `Cursor agent ${agent.id} has an incompatible readonly setting`);
  } else if (target.id === "devin") {
    const { frontmatter } = parseMarkdownArtifact(artifacts.get(`agents/${agent.id}.md`), `Devin agent ${agent.id}`);
    assert(frontmatter.name === agent.id && frontmatter.description === agent.description, `Devin agent ${agent.id} has invalid identity or description`);
    for (const key of ["model", "tools", "max-nesting"]) {
      assert(frontmatter[key] === undefined, `Devin agent ${agent.id} must omit ${key}`);
    }
    const tools = frontmatter["allowed-tools"];
    if (scoped && readOnly && !agent.external && !agent.shell) {
      assert(Array.isArray(tools) && tools.includes("read"), `Devin agent ${agent.id} must allow reading`);
      for (const tool of ["exec", "write", "edit", "apply_patch", "notebook_edit"]) assert(!tools.includes(tool), `Devin read-only agent ${agent.id} exposes ${tool}`);
    } else assert(tools === undefined, `Devin agent ${agent.id} must inherit tools`);
  } else if (target.id === "oh-my-pi") {
    const parsed = parseMarkdownArtifact(artifacts.get(`agents/${flat}.md`), `Oh My Pi agent ${agent.id}`);
    const fm = parsed.frontmatter;
    assert(fm.name === flat && fm.description === agent.description, `Oh My Pi agent ${agent.id} has invalid identity or description`);
    assert(fm.model === undefined && fm["thinking-level"] === undefined && fm.thinking === undefined, `Oh My Pi agent ${agent.id} must inherit model and thinking`);
    if (inheritsPermissions || (scoped && !readOnly)) {
      assert(fm.tools === undefined && fm.spawns === undefined, `Oh My Pi permission-inheriting agent ${agent.id} must not narrow tools or spawn policy`);
      return;
    }
    assertKnownOhMyPiTools(fm.tools, `Oh My Pi agent ${agent.id}`);
    for (const tool of ["read", "grep", "glob"]) assert(fm.tools.includes(tool), `Oh My Pi explicit agent ${agent.id} must expose ${tool}`);
    if (agent.workspace === "read-only") for (const tool of ["edit", "write", "ast_edit"]) assert(!fm.tools.includes(tool), `Oh My Pi read-only agent ${agent.id} exposes ${tool}`);
    if (agent.workspace === "workspace-write") for (const tool of ["edit", "write"]) assert(fm.tools.includes(tool), `Oh My Pi writable agent ${agent.id} must expose ${tool}`);
    if (agent.shell) assert(fm.tools.includes("bash"), `Oh My Pi shell-capable agent ${agent.id} must expose bash`);
    else assert(!fm.tools.includes("bash"), `Oh My Pi shell-denied agent ${agent.id} exposes bash`);
    for (const tool of ["eval", "lsp"]) {
      const allowed = scoped && agent.shell;
      assert(fm.tools.includes(tool) === allowed, `Oh My Pi agent ${agent.id} must ${allowed ? "expose" : "omit"} ${tool}`);
    }
    if (agent.external) assert(fm.tools.includes("web_search"), `Oh My Pi external-capable agent ${agent.id} must expose web_search`);
    else assert(!fm.tools.includes("web_search"), `Oh My Pi external-denied agent ${agent.id} exposes web_search`);
    if (agent.delegates) assert(fm.tools.includes("task"), `Oh My Pi delegating agent ${agent.id} must expose task`);
    else assert(!fm.tools.includes("task") && fm.spawns === undefined, `Oh My Pi leaf agent ${agent.id} exposes task`);
    if (agent.question) assert(fm.tools.includes("ask"), `Oh My Pi question-capable agent ${agent.id} must expose ask`);
    else assert(!fm.tools.includes("ask"), `Oh My Pi agent ${agent.id} exposes ask without question capability`);
  } else if (target.id === "opencode") {
    const parsed = parseMarkdownArtifact(artifacts.get(`.opencode/agents/${flat}.md`), `OpenCode agent ${agent.id}`);
    const fm = parsed.frontmatter;
    assert(fm.mode === "subagent" && fm.model === undefined && fm.steps === undefined, `OpenCode agent ${agent.id} must be a model-inheriting subagent without step cap`);
    if (inheritsPermissions) {
      assert(fm.permission === undefined && fm.permissions === undefined, `OpenCode permission-inheriting agent ${agent.id} must not set permission rules`);
      return;
    }
    assert(fm.permissions === undefined, `OpenCode agent ${agent.id} must use V1 permission syntax`);
    if (scoped) {
      const permission = fm.permission ?? {};
      assert(permission.edit === (readOnly ? "deny" : undefined), `OpenCode agent ${agent.id} has incorrect edit permissions`);
      assert(permission.task?.["*"] === (agent.delegates ? undefined : "deny"), `OpenCode agent ${agent.id} has incorrect delegation permissions`);
      assert(permission.question === (agent.question ? undefined : "deny"), `OpenCode agent ${agent.id} has incorrect question permissions`);
      assert(permission.bash === undefined && permission.external_directory === undefined, `OpenCode agent ${agent.id} must inherit command and directory access`);
      return;
    }
    assert(fm.permission, `OpenCode agent ${agent.id} must use permission`);
    if (!agent.delegates) assert(fm.permission.task?.["*"] === "deny", `OpenCode leaf agent ${agent.id} must deny task`);
    assert(fm.permission.external_directory === "deny", `OpenCode agent ${agent.id} must deny external_directory`);
    if (agent.workspace === "read-only") assert(fm.permission.edit === "deny", `OpenCode read-only agent ${agent.id} must deny edit`);
    if (!agent.shell) assert(fm.permission.bash === "deny", `OpenCode agent ${agent.id} must deny bash`);
    if (!agent.external) for (const action of ["webfetch", "websearch"]) assert(fm.permission[action] === "deny", `OpenCode agent ${agent.id} must deny ${action}`);
  }
}

function validateCodexPackageText(plugin, manifest) {
  // Package limits apply to native bundles. Public directory submission has tighter limits.
  const label = `${manifest.name} Codex`;
  const subtitle = plugin.manifest.shortDescription === undefined
    ? "subtitle (set a separate shortDescription)"
    : "shortDescription";
  assertSupportedListingText(manifest.interface.displayName, `${label} displayName`, 80);
  assertSupportedListingText(manifest.interface.shortDescription, `${label} ${subtitle}`, 240);
  assertSupportedListingText(manifest.description, `${label} description`, 1024, { multiline: true });
  assertSupportedListingText(manifest.interface.developerName, `${label} author.name`, 120);
  const prompts = new Set();
  for (const prompt of manifest.interface.defaultPrompt ?? []) {
    const key = assertSupportedListingText(prompt, `${label} defaultPrompt`, 512).trim().replace(/\s+/gu, " ");
    assert(!prompts.has(key), `${label} defaultPrompt contains duplicate starter prompts`);
    prompts.add(key);
  }
  for (const skill of plugin.skills) {
    const name = `${manifest.name}:${skill.id}`;
    assert(name.length <= 64, `OpenAI package skill name ${name} must be at most 64 characters including the plugin name and colon`);
  }
}

async function validatePlugin(plugin) {
  const localLicense = plugin.license.content.toString("utf8");
  assert(localLicense.trim().length > 0, `${plugin.manifest.id} plugin-local LICENSE is empty`);
  for (const agent of plugin.agents) {
    assert(agent.frontmatter.name === agent.id, `${plugin.manifest.id} agent ${agent.id} frontmatter name must match logical id`);
    assert(typeof agent.frontmatter.description === "string" && agent.frontmatter.description.trim(), `${plugin.manifest.id} agent ${agent.id} needs a description`);
    assert(agent.frontmatter.description === agent.description, `${plugin.manifest.id} agent ${agent.id} template description must match the manifest contract description`);
    const neutralFields = new Set(["name", "description"]);
    for (const key of Object.keys(agent.frontmatter)) assert(neutralFields.has(key), `${plugin.manifest.id} canonical agent ${agent.id} has host-specific frontmatter field ${key}`);
    assert(agent.body.trim().length > 0, `${plugin.manifest.id} canonical agent ${agent.id} body is empty`);
  }

  for (const target of allHostTargets()) {
    const resolvedTarget = resolveHost(target.id);
    if (!supportsHost(plugin, resolvedTarget)) {
      const codex = target.id === "codex" ? classifyCodexComponents(plugin.manifest.components) : null;
      if (target.id === "codex" && plugin.manifest.hosts?.codex?.enabled === true && codex?.companionAgents.length > 0 && !codex.hasNativeComponents) continue;
      const manifestKey = resolvedTarget.manifestKey;
      if (plugin.manifest.hosts?.[manifestKey]?.enabled === true) {
        throw new Error(`${plugin.manifest.id} enables ${target.id} without a functional host component`);
      }
      continue;
    }
    const rendered = renderHost(plugin, target.id);
    const artifacts = artifactMap(rendered.artifacts);
    assert(artifacts.get("LICENSE")?.toString("utf8") === localLicense, `${target.id} bundle for ${plugin.manifest.id} is missing its exact license`);
    for (const agent of plugin.agents) validateRenderedAgent(plugin, agent, target, artifacts);
    for (const skill of plugin.skills) {
      const prefix = target.id === "opencode" ? ".opencode/skills" : target.id === "portable-agent-skills" ? ".agents/skills" : "skills";
      for (const file of skill.files) {
        const bundled = artifacts.get(path.posix.join(prefix, skill.id, file.relative));
        assert(bundled, `${target.id} bundle omits ${skill.id}/${file.relative}`);
        assert(bundled.equals(file.content), `${target.id} bundle changes ${skill.id}/${file.relative}`);
      }
      assert(artifacts.get(path.posix.join(prefix, skill.id, "LICENSE"))?.length, `${target.id} bundle skill ${skill.id} lacks its canonical license`);
    }
    if (target.id === "claude-code") {
      const manifest = JSON.parse(artifacts.get(".claude-plugin/plugin.json"));
      const skills = plugin.skills.length > 0 ? "./skills/" : undefined;
      assert(manifest.name === plugin.manifest.id && manifest.skills === skills, `Claude manifest for ${plugin.manifest.id} is not native`);
      if (plugin.agents.length > 0) {
        assert(Array.isArray(manifest.agents) && manifest.agents.length === plugin.agents.length && new Set(manifest.agents).size === manifest.agents.length, `Claude manifest for ${plugin.manifest.id} must list each agent file`);
        for (const agentPath of manifest.agents) {
          assert(typeof agentPath === "string" && /^\.\/agents\/[^/]+\.md$/u.test(agentPath) && artifacts.has(agentPath.slice(2)), `Claude agent path must name a packaged Markdown file: ${agentPath}`);
        }
      } else assert(manifest.agents === undefined, `Claude manifest for ${plugin.manifest.id} declares agents without agent files`);
    }
    if (target.id === "codex") {
      const manifest = JSON.parse(artifacts.get(".codex-plugin/plugin.json"));
      validateCodexPackageText(plugin, manifest);
      if (artifacts.has("plugin.json")) {
        const portable = JSON.parse(artifacts.get("plugin.json"));
        assert(portable.name === manifest.name && portable.name.length <= 64 && portable.version === manifest.version,
          `Agent Plugins manifest for ${plugin.manifest.id} must have a valid name and match the Codex package`);
        assert(plugin.skills.length > 0 && !plugin.agents.length && !plugin.commands.length && !plugin.hostFiles.length,
          `Agent Plugins packaging currently supports skills only: ${plugin.manifest.id}`);
      }
      const skills = plugin.skills.length > 0 ? "./skills/" : undefined;
      const codexComponents = classifyCodexComponents(plugin.manifest.components);
      const hooks = codexComponents.nativeFiles.find((file) => file.nativeKind === "hooks");
      const mcpServers = codexComponents.nativeFiles.find((file) => file.nativeKind === "mcpServers");
      assert(manifest.name === plugin.manifest.id
        && manifest.skills === skills
        && manifest.hooks === (hooks ? `./${hooks.destination}` : undefined)
        && manifest.mcpServers === (mcpServers ? `./${mcpServers.destination}` : undefined)
        && manifest.agents === undefined,
      `Codex manifest for ${plugin.manifest.id} is not native`);
      const icon = plugin.manifest.hosts.codex.icon;
      if (icon !== undefined) {
        assert(manifest.interface.logo === `./${icon}` && manifest.interface.composerIcon === `./${icon}` && artifacts.has(icon),
          `Codex branding for ${plugin.manifest.id} must reference the packaged icon in the listing and composer`);
      }
      for (const file of plugin.hostFiles.filter((entry) => entry.hosts.includes("codex"))) {
        assert(artifacts.has(file.destination), `Codex bundle for ${plugin.manifest.id} omits ${file.destination}`);
      }
    }
    if (target.id === "antigravity") {
      const manifest = JSON.parse(artifacts.get("plugin.json"));
      assert(manifest.name === plugin.manifest.id && manifest.version === plugin.manifest.version, `Antigravity manifest for ${plugin.manifest.id} has invalid identity or version`);
      const icon = plugin.manifest.hosts.antigravity.icon;
      assert(manifest.logo === icon && (icon === undefined || artifacts.has(icon)),
        `Antigravity logo for ${plugin.manifest.id} must reference the packaged icon`);
    }
    if (target.id === "devin") {
      const manifest = JSON.parse(artifacts.get(".devin-plugin/plugin.json"));
      assert(manifest.name === plugin.manifest.id && manifest.version === plugin.manifest.version, `Devin manifest for ${plugin.manifest.id} is invalid`);
      assert(manifest.platforms?.length === 1 && manifest.platforms[0] === "local", `Devin manifest for ${plugin.manifest.id} must target local sessions`);
      const icon = plugin.manifest.hosts.devin.icon;
      assert(manifest.logo === icon && (icon === undefined || artifacts.has(icon)),
        `Devin logo for ${plugin.manifest.id} must reference the packaged icon`);
    }
    if (target.id === "cursor") {
      const manifest = JSON.parse(artifacts.get(".cursor-plugin/plugin.json"));
      assert(manifest.name === plugin.manifest.id && manifest.version === plugin.manifest.version, `Cursor manifest for ${plugin.manifest.id} is invalid`);
      assert(manifest.skills === (plugin.skills.length > 0 ? "./skills/" : undefined), `Cursor manifest for ${plugin.manifest.id} has invalid skills path`);
      assert(manifest.agents === (plugin.agents.length > 0 ? "./agents/" : undefined), `Cursor manifest for ${plugin.manifest.id} has invalid agents path`);
      assert(manifest.commands === (plugin.commands.some((command) => command.hosts.includes("cursor")) ? "./commands/" : undefined), `Cursor manifest for ${plugin.manifest.id} has invalid commands path`);
      assert(manifest.minClientVersions?.cursor === "2.5.0", `Cursor manifest for ${plugin.manifest.id} must require Cursor 2.5.0 or later`);
    }
  }
}

export async function validateRepository(root = ROOT) {
  const catalog = await discoverMarketplace(root);
  await assertCatalogMatchesSchemas(catalog);
  const skills = await Promise.all(catalog.skills.map(inspectSkill));
  const plugins = await Promise.all(catalog.plugins.map((plugin) => inspectPlugin({ ...plugin, catalogSkills: skills })));
  const flatIds = new Set();
  for (const plugin of plugins) {
    for (const agent of plugin.agents) {
      const id = flatAgentId(plugin.manifest.id, agent.id);
      assert(!flatIds.has(id), `flat agent id collision: ${id}`);
      flatIds.add(id);
    }
    await validatePlugin(plugin);
  }
  return { catalog, skills, plugins };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  validateRepository().then(({ plugins, skills }) => {
    process.stdout.write(`validated ${plugins.length} plugin${plugins.length === 1 ? "" : "s"} and ${skills.length} skill${skills.length === 1 ? "" : "s"} across ${allHostTargets().length} host targets\n`);
  }).catch((error) => {
    process.stderr.write(`validation failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
