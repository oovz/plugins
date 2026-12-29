import { stringify as stringifyToml } from "smol-toml";
import { assert, assertSupportedListingText, classifyCodexComponents, copySkillArtifacts, flatAgentId, json, markdown, uniqueArtifacts } from "./marketplace.mjs";

function hostFiles(plugin, hostKey) {
  return plugin.hostFiles
    .filter((file) => file.hosts.includes(hostKey))
    .map((file) => ({ path: file.destination, content: file.content, executable: file.executable === true }));
}

function skills(plugin, prefix = "skills") {
  return plugin.skills.flatMap((skill) => copySkillArtifacts(skill, prefix));
}

function usesExplicitPermissions(agent) {
  return (agent.permissionPolicy ?? "explicit") === "explicit";
}

function leafGuard(agent) {
  if (!usesExplicitPermissions(agent)) return agent.body.trim();
  const constraints = [];
  if (!agent.delegates) constraints.push("Do not create, invoke, or delegate to another agent.");
  if (!agent.question) constraints.push("Return unresolved questions to the parent; do not contact the user directly.");
  if (agent.workspace === "read-only") constraints.push("Do not modify workspace files.");
  if (!agent.shell) constraints.push("Do not run shell commands.");
  if (!agent.external) constraints.push("Do not access external systems or the network.");
  return `${agent.body.trim()}\n\nRole constraints\n${constraints.map((item) => `- ${item}`).join("\n")}`;
}

function claudeTools(agent) {
  const tools = ["Read", "Grep", "Glob"];
  if (agent.workspace === "workspace-write") tools.push("Write", "Edit");
  if (agent.shell) tools.push("Bash");
  if (agent.external) tools.push("WebSearch", "WebFetch");
  if (agent.delegates) tools.push("Agent");
  if (agent.question) tools.push("AskUserQuestion");
  return tools.join(", ");
}

export function codexPluginManifest(plugin, repository = plugin.marketplace?.repository ?? plugin.manifest.author.url) {
  const { id, displayName, description, shortDescription = description } = plugin.manifest;
  const { capabilities, icon, defaultPrompt } = plugin.manifest.hosts?.codex ?? {};
  const codexComponents = classifyCodexComponents(plugin.manifest.components);
  assert(codexComponents.invalidDestinations.length === 0, `${plugin.manifest.id} has unsupported Codex host-file destinations: ${codexComponents.invalidDestinations.map((file) => file.id).join(", ")}`);
  if (plugin.manifest.hosts?.codex?.enabled === true && capabilities === undefined) {
    throw new Error(`${plugin.manifest.id} must declare hosts.codex.capabilities before rendering its Codex manifest`);
  }
  if (capabilities !== undefined) {
    assert(Array.isArray(capabilities), `${plugin.manifest.id} hosts.codex.capabilities must be an array`);
    for (const capability of capabilities) assertSupportedListingText(capability, `${plugin.manifest.id} Codex capability`);
  }
  return {
    name: id,
    version: plugin.manifest.version,
    description,
    author: plugin.manifest.author,
    homepage: repository,
    repository,
    license: plugin.manifest.license,
    keywords: plugin.manifest.keywords ?? [],
    ...(plugin.skills.length > 0 ? { skills: "./skills/" } : {}),
    ...(codexComponents.nativeFiles.some((file) => file.nativeKind === "hooks") ? { hooks: `./${codexComponents.nativeFiles.find((file) => file.nativeKind === "hooks").destination}` } : {}),
    ...(codexComponents.nativeFiles.some((file) => file.nativeKind === "mcpServers") ? { mcpServers: `./${codexComponents.nativeFiles.find((file) => file.nativeKind === "mcpServers").destination}` } : {}),
    interface: {
      displayName,
      shortDescription,
      longDescription: description,
      developerName: plugin.manifest.author.name,
      category: plugin.manifest.category ?? "Other",
      ...(capabilities === undefined ? {} : { capabilities }),
      ...(icon === undefined ? {} : { logo: `./${icon}`, composerIcon: `./${icon}` }),
      ...(defaultPrompt === undefined ? {} : { defaultPrompt }),
      websiteURL: repository
    }
  };
}

function renderClaude(plugin) {
  const artifacts = [
    {
      path: ".claude-plugin/plugin.json",
      content: json(claudePluginManifest(plugin))
    },
    ...skills(plugin)
  ];
  for (const agent of plugin.agents) {
    const frontmatter = { name: agent.id, description: agent.description, model: "inherit" };
    if (agent.permissionPolicy !== "inherit") {
      const denied = [];
      if (usesExplicitPermissions(agent)) frontmatter.tools = claudeTools(agent);
      else if (agent.workspace === "read-only") denied.push("Write", "Edit", "NotebookEdit");
      if (!agent.delegates) denied.push("Agent");
      if (!agent.question) denied.push("AskUserQuestion");
      if (denied.length) frontmatter.disallowedTools = denied.join(", ");
    }
    artifacts.push({
      path: `agents/${agent.id}.md`,
      content: markdown(frontmatter, leafGuard(agent))
    });
  }
  for (const command of plugin.commands.filter((item) => item.hosts.includes("claude-code"))) artifacts.push({ path: `commands/${command.id}.md`, content: command.source });
  return [...artifacts, ...hostFiles(plugin, "claude-code")];
}

export function claudePluginManifest(plugin, repository = plugin.marketplace?.repository ?? plugin.manifest.author.url) {
  const manifest = {
    $schema: "https://json.schemastore.org/claude-code-plugin-manifest.json",
    name: plugin.manifest.id,
    displayName: plugin.manifest.displayName,
    version: plugin.manifest.version,
    description: plugin.manifest.description,
    author: plugin.manifest.author,
    homepage: repository,
    repository,
    license: plugin.manifest.license,
    keywords: plugin.manifest.keywords ?? []
  };
  if (plugin.skills.length > 0) manifest.skills = "./skills/";
  if (plugin.agents.length > 0) manifest.agents = plugin.agents.map((agent) => `./agents/${agent.id}.md`);
  return manifest;
}

function renderCodex(plugin) {
  const manifest = codexPluginManifest(plugin);
  const artifacts = [
    {
      path: ".codex-plugin/plugin.json",
      content: json(manifest)
    },
    ...skills(plugin)
  ];
  // Skill-only bundles can share the same files with Agent Plugins clients.
  // The compatibility manifest supplies the Codex presentation overlay.
  if (plugin.skills.length && !plugin.agents.length && !plugin.commands.length && !plugin.hostFiles.length) {
    const { name, version, description, author, homepage, repository, license, keywords } = manifest;
    artifacts.push({
      path: "plugin.json",
      content: json({
        $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
        name, version, description, author, homepage, repository, license, keywords
      })
    });
  }
  if (plugin.icons.codex) artifacts.push(plugin.icons.codex);
  for (const agent of plugin.agents) {
    const flatId = flatAgentId(plugin.manifest.id, agent.id);
    const config = {
      name: flatId,
      description: agent.description,
      developer_instructions: leafGuard(agent)
    };
    artifacts.push({
      path: `companion/agents/${flatId}.toml`,
      content: stringifyToml(config)
    });
  }
  return [...artifacts, ...hostFiles(plugin, "codex")];
}

function antigravityTools(agent) {
  const result = ["read_file"];
  if (agent.workspace === "workspace-write") result.push("write_file", "edit_file");
  if (agent.shell) result.push("run_command", "manage_task");
  if (agent.external) result.push("search_web");
  if (agent.delegates) result.push("invoke_subagent");
  if (agent.question) result.push("ask_question");
  return result;
}

function renderAntigravity(plugin) {
  const { id, displayName, version, description, author, license, keywords, hosts } = plugin.manifest;
  const { suggestedPrompts } = hosts.antigravity;
  const icon = plugin.icons.antigravity;
  const repository = plugin.marketplace?.repository;
  const readme = [`# ${displayName}`, description];
  if (plugin.skills.length) {
    readme.push("## Skills", plugin.skills.map((skill) => `- \`/${skill.id}\` — ${skill.frontmatter.description}`).join("\n"));
  }
  if (plugin.agents.length) {
    readme.push("## Subagents", plugin.agents.map((agent) => `- \`${flatAgentId(id, agent.id)}\` — ${agent.description}`).join("\n"));
  }
  if (suggestedPrompts) readme.push("## Try asking", suggestedPrompts.map((prompt) => `- ${prompt}`).join("\n"));
  const artifacts = [
    {
      path: "plugin.json",
      content: json({
        $schema: "https://antigravity.google/schemas/v1/plugin.json",
        name: id, displayName, version, description, author,
        homepage: repository, repository, license, keywords,
        logo: icon?.path, suggestedPrompts
      })
    },
    { path: "README.md", content: `${readme.join("\n\n")}\n` },
    ...skills(plugin)
  ];
  if (icon) artifacts.push(icon);
  for (const agent of plugin.agents) {
    const flatId = flatAgentId(plugin.manifest.id, agent.id);
    const frontmatter = {
      name: flatId,
      description: agent.description,
      mainAgent: false,
      subagent: true,
      model: "inherit",
      tools: antigravityTools(agent),
      commandExecutionPolicy: "sandbox"
    };
    artifacts.push({
      path: `agents/${flatId}.md`,
      content: markdown(frontmatter, leafGuard(agent))
    });
  }
  return [...artifacts, ...hostFiles(plugin, "antigravity")];
}

function renderOhMyPi(plugin) {
  const artifacts = [...skills(plugin)];
  for (const agent of plugin.agents) {
    const flatId = flatAgentId(plugin.manifest.id, agent.id);
    const frontmatter = { name: flatId, description: agent.description };
    if (usesExplicitPermissions(agent) || (agent.permissionPolicy === "scoped" && agent.workspace === "read-only")) {
      const toolNames = ["read", "grep", "glob"];
      if (agent.shell) toolNames.push("bash");
      // Oh My Pi's browser helper runs inside `eval`. While the main agent has that helper, OMP drops
      // recognized browser MCP servers, so a role without `eval` can lose both routes to a browser.
      if (agent.shell && agent.permissionPolicy === "scoped") toolNames.push("eval", "lsp");
      if (agent.workspace === "workspace-write") toolNames.push("edit", "write");
      // Oh My Pi fetches URLs through `read`; it has no `web_fetch` tool.
      if (agent.external) toolNames.push("web_search");
      if (agent.delegates) toolNames.push("task");
      if (agent.question) toolNames.push("ask");
      frontmatter.tools = toolNames;
    }
    artifacts.push({ path: `agents/${flatId}.md`, content: markdown(frontmatter, leafGuard(agent)) });
  }
  for (const command of plugin.commands.filter((item) => item.hosts.includes("oh-my-pi"))) {
    artifacts.push({ path: `commands/${flatAgentId(plugin.manifest.id, command.id)}.md`, content: command.source });
  }
  return [...artifacts, ...hostFiles(plugin, "oh-my-pi")];
}

function openCodePermission(agent) {
  const permission = {};
  if (agent.workspace === "read-only") permission.edit = "deny";
  if (!agent.delegates) permission.task = { "*": "deny" };
  if (!agent.question) permission.question = "deny";
  if (usesExplicitPermissions(agent)) {
    if (!agent.shell) permission.bash = "deny";
    permission.external_directory = "deny";
    if (!agent.external) {
      permission.webfetch = "deny";
      permission.websearch = "deny";
    }
  }
  return Object.keys(permission).length ? permission : undefined;
}

function renderOpenCode(plugin) {
  const artifacts = [...skills(plugin, ".opencode/skills")];
  for (const agent of plugin.agents) {
    const flatId = flatAgentId(plugin.manifest.id, agent.id);
    const frontmatter = { description: agent.description, mode: "subagent" };
    if (agent.permissionPolicy !== "inherit") frontmatter.permission = openCodePermission(agent);
    artifacts.push({ path: `.opencode/agents/${flatId}.md`, content: markdown(frontmatter, leafGuard(agent)) });
  }
  for (const command of plugin.commands.filter((item) => item.hosts.includes("opencode"))) artifacts.push({ path: `.opencode/commands/${flatAgentId(plugin.manifest.id, command.id)}.md`, content: command.source });
  return [...artifacts, ...hostFiles(plugin, "opencode")];
}

export function cursorPluginManifest(plugin, repository = plugin.marketplace?.repository ?? plugin.manifest.author.url) {
  const manifest = {
    name: plugin.manifest.id,
    displayName: plugin.manifest.displayName,
    version: plugin.manifest.version,
    description: plugin.manifest.description,
    author: { name: plugin.manifest.author.name },
    homepage: repository,
    repository,
    license: plugin.manifest.license,
    keywords: plugin.manifest.keywords ?? [],
    category: plugin.manifest.category ?? "Other",
    minClientVersions: { cursor: "2.5.0" }
  };
  if (plugin.skills.length > 0) manifest.skills = "./skills/";
  if (plugin.agents.length > 0) manifest.agents = "./agents/";
  if (plugin.commands.some((command) => command.hosts.includes("cursor"))) manifest.commands = "./commands/";
  return manifest;
}

function renderCursor(plugin) {
  const explicit = plugin.agents.find(usesExplicitPermissions);
  if (explicit) throw new Error(`${plugin.manifest.id} cannot enable Grok Build (Agents Window) / Cursor for explicit-permission agent ${explicit.id}. Use inherit or scoped.`);
  const artifacts = [
    {
      path: ".cursor-plugin/plugin.json",
      content: json(cursorPluginManifest(plugin))
    },
    ...skills(plugin)
  ];
  for (const agent of plugin.agents) {
    const flatId = flatAgentId(plugin.manifest.id, agent.id);
    const frontmatter = { name: flatId, description: agent.description };
    // Grok also blocks state-changing shell commands in readonly mode, including tests that write artifacts.
    if (agent.permissionPolicy === "scoped" && agent.workspace === "read-only" && !agent.shell) frontmatter.readonly = true;
    artifacts.push({
      path: `agents/${flatId}.md`,
      content: markdown(frontmatter, leafGuard(agent))
    });
  }
  for (const command of plugin.commands.filter((item) => item.hosts.includes("cursor"))) {
    artifacts.push({ path: `commands/${flatAgentId(plugin.manifest.id, command.id)}.md`, content: command.source });
  }
  return [...artifacts, ...hostFiles(plugin, "cursor")];
}

function renderPortable(plugin) {
  return [...skills(plugin, ".agents/skills"), ...hostFiles(plugin, "portable")];
}

function renderDevin(plugin) {
  const { id, version, description, author, license, keywords } = plugin.manifest;
  const icon = plugin.icons.devin;
  const repository = plugin.marketplace?.repository ?? author.url;
  const artifacts = [{
    path: ".devin-plugin/plugin.json",
    content: json({
      name: id,
      version,
      description,
      author: { name: author.name },
      homepage: repository,
      repository,
      license,
      keywords: keywords ?? [],
      logo: icon?.path,
      platforms: ["local"],
    }),
  }, ...skills(plugin)];
  if (icon) artifacts.push(icon);
  for (const agent of plugin.agents) {
    assert(!usesExplicitPermissions(agent), `${id} cannot enable Devin for explicit-permission agent ${agent.id}. Use inherit or scoped.`);
    assert(!agent.delegates, `${id} cannot enable Devin for recursively delegating agent ${agent.id}`);
    const frontmatter = { name: agent.id, description: agent.description };
    // Devin removes MCP, web and background-output tools from any role with `allowed-tools`, even when
    // the list names them. Roles that run checks or use external sources need those, so they inherit.
    if (agent.permissionPolicy === "scoped" && agent.workspace === "read-only" && !agent.external && !agent.shell) {
      frontmatter["allowed-tools"] = ["read", "grep", "glob"];
    }
    artifacts.push({
      path: `agents/${agent.id}.md`,
      content: markdown(frontmatter, agent.body),
    });
  }
  return artifacts;
}

export const HOSTS = Object.freeze({
  "claude-code": { manifestKey: "claude-code", render: renderClaude },
  codex: { manifestKey: "codex", render: renderCodex },
  antigravity: { manifestKey: "antigravity", render: renderAntigravity },
  "oh-my-pi": { manifestKey: "oh-my-pi", render: renderOhMyPi },
  cursor: { manifestKey: "cursor", render: renderCursor },
  opencode: { manifestKey: "opencode", render: renderOpenCode },
  devin: { manifestKey: "devin", render: renderDevin },
  "portable-agent-skills": { manifestKey: "portable", render: renderPortable }
});

export function resolveHost(host) {
  // Grok Build's Agents Window shares Cursor's plugin layout and installation ownership.
  const id = host === "grok-build" ? "cursor" : host;
  if (!Object.hasOwn(HOSTS, id)) throw new Error(`unsupported host ${host}. Choose one of ${Object.keys(HOSTS).join(", ")}, grok-build.`);
  return { id, ...HOSTS[id] };
}

export function supportsHost(plugin, host) {
  const key = host.manifestKey;
  if (plugin.manifest.hosts?.[key]?.enabled !== true) return false;
  const components = plugin.manifest.components;
  const skillsList = plugin.skills ?? components.skills;
  const agentsList = plugin.agents ?? components.agents;
  const commandsList = plugin.commands ?? components.commands;
  const hostFilesList = plugin.hostFiles ?? components.hostFiles ?? [];
  if (host.id === "codex") {
    return skillsList.length > 0 || hostFilesList.some((file) => file.codexNativeFunctional === true);
  }
  if (host.id === "portable-agent-skills") return skillsList.length > 0;
  const commandHost = key;
  return skillsList.length > 0
    || agentsList.length > 0
    || commandsList.some((command) => command.hosts.includes(commandHost));
}

export function renderHost(plugin, hostId, options = {}) {
  const host = resolveHost(hostId);
  const allowCompanion = options.allowCompanion === true
    && host.id === "codex"
    && plugin.manifest.hosts?.codex?.enabled === true
    && plugin.agents.length > 0;
  if (!supportsHost(plugin, host) && !allowCompanion) throw new Error(`${plugin.manifest.id} does not enable host ${hostId}: projection has no functional component`);
  const artifacts = [{ path: "LICENSE", content: plugin.license.content }, ...host.render(plugin)];
  return { host, artifacts: uniqueArtifacts(artifacts, `${hostId}/${plugin.manifest.id}`) };
}

export function allHostTargets() {
  return Object.keys(HOSTS).map((id) => ({ id }));
}
