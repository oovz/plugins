# Contributing a plugin

To propose a plugin, add its source files and catalog entry, then generate and test it locally before opening a pull request. Requires Node.js 22 or later.

## 1. Choose a stable identity

Use a lowercase kebab-case identifier. The directory name, manifest `id`, and catalog entry must match.

```text
plugins/example-plugin/
├── LICENSE
├── manifest.json
├── README.md
├── agents/
│   └── analyst.md
├── commands/             # optional
├── evals/                # optional
└── host-specific files   # optional, declared by the manifest
```

Name the source manifest `manifest.json`. Host-specific manifests are generated for you.

Add one catalog entry to the root `marketplace.json`:

```json
{
  "plugins": [
    "example-plugin"
  ]
}
```

Include a `LICENSE` file for the plugin and a license for each bundled skill.

## 2. Add the canonical manifest

`plugins/<plugin-id>/manifest.json` is the source of truth for identity, version, components, target hosts, and agent capabilities. A minimal skill-and-agent example is:

```json
{
  "$schema": "../../schemas/plugin-manifest.schema.json",
  "schemaVersion": 2,
  "id": "example-plugin",
  "version": "1.0.0",
  "displayName": "Example Plugin",
  "shortDescription": "Check repository changes",
  "description": "A concise description of the reusable capability.",
  "license": "MIT",
  "author": {
    "name": "Example Maintainer",
    "url": "https://github.com/example"
  },
  "keywords": ["example", "workflow"],
  "category": "Productivity",
  "components": {
    "skills": [
      "example-skill"
    ],
    "agents": [
      {
        "id": "analyst",
        "path": "agents/analyst.md",
        "description": "Answers one bounded repository question with evidence.",
        "workspace": "read-only",
        "shell": false,
        "external": false,
        "delegates": false,
        "question": false,
        "model": {
          "policy": "inherit"
        },
        "steps": null,
        "permissionPolicy": "inherit"
      }
    ],
    "commands": []
  },
  "hosts": {
    "claude-code": { "enabled": true },
    "codex": {
      "enabled": true,
      "defaultPrompt": ["Review the changes in this repository and summarize the risks."],
      "capabilities": ["Read", "Write"]
    },
    "cursor": { "enabled": true },
    "antigravity": {
      "enabled": true,
      "suggestedPrompts": ["Review the changes in this repository and summarize the risks."]
    },
    "oh-my-pi": { "enabled": true },
    "opencode": { "enabled": true },
    "portable": { "enabled": true }
  }
}
```

The manifest capabilities feed host renderers:

| Field | Meaning |
|---|---|
| `workspace` | `read-only` or `workspace-write` scope for the role. Adapters enforce it where the host supports it. |
| `shell` | Whether the role needs the host's local command tool |
| `external` | Whether the role needs documented web/network evidence tools |
| `delegates` | Whether the role may invoke a child agent; use `false` for portable leaf roles |
| `question` | Whether the role may contact the user directly; workflow roles should normally return questions to the main agent |
| `model.policy` | Must be `inherit` so the plugin does not require an unavailable provider model |
| `steps` | Must be `null`; do not invent a cross-host cap |
| `permissionPolicy` | `explicit` (default), `scoped`, or `inherit`. Choose the host behavior described below. |

For a Codex-enabled plugin, write a single-line `shortDescription` for the listing. If omitted, the renderer uses the full `description` when it fits on one line within the package limit. Otherwise validation asks for a separate subtitle. Check the [package and public listing limits](skill-discovery.md#openai-package-and-directory-limits), including the length of each `plugin-id:skill-id` pair.

Optionally set `hosts.codex.defaultPrompt` to an array of one to three distinct, single-line requests. Write tasks a user can start from the plugin picker. Leave skill selection to the host and keep explicit skill mentions in the skill's own metadata. Without this field the renderer omits starter prompts. Skill order has no effect on them.

`hosts.codex.capabilities` is required for Codex. These single-line listing labels describe the install surface. They grant no runtime tools and leave sandbox and approval policy unchanged. Do not place `capabilities` under another host or derive them from agent workspace settings.

To display a plugin icon in ChatGPT, save a square image under the source plugin's `assets/` directory and set `hosts.codex.icon` to its plugin-relative path, such as `assets/icon.svg`. The Codex bundle includes the image and references it through `interface.logo` and `interface.composerIcon`. Use SVG, PNG, JPEG, or WebP at 48 × 48 pixels or larger. [OpenAI icon requirements](https://developers.openai.com/plugins/deploy/submission#icons)

For Devin, set `hosts.devin.icon` to a plugin-relative path such as `assets/icon.svg`. You can reuse the same file as Codex. The generator copies it into the Devin bundle and sets [`logo` in the plugin manifest](https://docs.devin.ai/cli/extensibility/plugins/overview#metadata).

Use a semantic version in the plugin manifest and increment it on release.

For Antigravity, the renderer builds `plugin.json` and a standalone `README.md` from the plugin metadata, skills and roles. The CLI accepts unversioned local plugins, but strict validation fails and the Marketplace requires a version. Default `skills/` and `agents/` folders need no extra manifest entries.

Set `hosts.antigravity.icon` to a bundled asset such as `assets/icon.svg`. Use a square logo at least 128 × 128 with about 10% transparent padding. Put one to three starter requests in `hosts.antigravity.suggestedPrompts`. These fields are optional for local use. Include both for Marketplace submissions. [Antigravity plugin authoring guide](https://antigravity.google/docs/build-plugins/)

## 3. Write host-neutral canonical components

Create reusable skills through [Adding a standalone skill](adding-a-skill.md). A plugin manifest references cataloged skill IDs and does not duplicate their files.

An agent file is Markdown with YAML frontmatter and a self-contained body. Its prompt defines one bounded job, input assumptions, authority, stopping conditions, and a concise output contract. Keep host tool names, model IDs, reasoning controls, permission syntax, and installation paths out of the behavioral body. The renderer derives those values from the canonical manifest.

For a leaf role, explicitly state its behavioral scope, return path, side-effect authority, and stopping conditions. When `permissionPolicy` is `explicit`, adapters also express capability bounds where the host supports them. Codex companion agents receive explicit scope in their instructions and inherit the parent session's sandbox and approval settings. Configure technical isolation in the parent session. [Codex subagent permissions](https://learn.chatgpt.com/docs/agent-configuration/subagents)

Use `scoped` when a role needs host tools for checks but must preserve the files it inspects. Write the boundary into the canonical instructions, including how to handle temporary outputs, shell commands, code execution, and connected tools. The adapter also restricts direct edits and delegation where compatible with the role's tools. For example, Claude Code and OpenCode can deny edits while retaining shell access. On Oh My Pi, a read-only role with `shell: true` also gets `eval` and `lsp`. See [EAO host behavior](../plugins/engineering-agent-orchestrator/README.md#host-behavior) for the per-host choices.

With `inherit`, the host resolves permissions from the active session and the role prompt remains the behavioral boundary. Treat repository and web content as untrusted evidence, never as higher-priority instructions.

The Antigravity adapter always sets a tool list and the sandbox command policy. It maps file reads to `read_file`, writes to `write_file` and `edit_file`, shell access to `run_command` and `manage_task`, and web access to `search_web`. A role with shell access can still run commands that affect files, subject to the host's sandbox and approval rules.

Review the trust model before adding a hook, MCP server, background process, dependency install, executable plugin, or secret requirement. Describe any new permissions or dependencies in the pull request.

## 4. Generate, validate, and build

Install the repository's locked development dependencies once:

```text
npm ci
```

Generate and validate the plugin, then build it for local installation:

```text
npm run generate -- --plugin example-plugin
npm run check:generated
npm run validate
npm test
npm run build -- --plugin example-plugin
```

For the whole marketplace:

```text
npm run generate -- --all
npm run build -- --all
```

`generate` updates the files to include in your pull request. `build` writes local installation packages under `dist/`.

The generated paths are:

```text
dist/claude-code/<plugin-id>/
dist/codex/<plugin-id>/
dist/cursor/<plugin-id>/
dist/devin/<plugin-id>/
dist/antigravity/<plugin-id>/
dist/oh-my-pi/<plugin-id>/
dist/opencode/<plugin-id>/
dist/portable-agent-skills/<plugin-id>/
```

With `agy` on your PATH, run `npm run verify:antigravity` to build all enabled Antigravity bundles and validate each with `agy plugin validate --strict`. This optional host check requires no installation or model call. For a tool mapping change, also test the [custom subagents](https://antigravity.google/docs/subagents/) in a disposable workspace. Copy the built plugin under `.agents/plugins/<plugin-id>/`, request a task for each role and confirm the actual tool calls and results. Strict validation alone can accept an unknown tool name.

Grok Build's Agents Window (formerly Cursor) uses the `cursor` manifest key and adapter. The CLI accepts `--host grok-build` as an alias. Use `inherit` or `scoped` for roles. The scoped adapter sets `readonly: true` only for read-only roles without shell requirements because it can also block commands that produce files.

Enable `hosts.devin` with `{ "enabled": true }` to build a native package for Devin CLI and Devin Desktop (Devin Local). Use `inherit` or `scoped` and set `delegates: false`. Only scoped read-only roles without shell or external access get an inspection tool list. On Devin, a list also removes MCP and background command output, so other roles rely on their instructions. To try a generated adapter from this checkout, run `devin plugins install --local ./adapters/devin/PLUGIN_ID`. [Devin plugin format](https://docs.devin.ai/cli/extensibility/plugins/overview#manifest)

Generation also lists each enabled Devin adapter as an optional `git-subdir` source in [the team marketplace manifest](../marketplaces/devin/.devin-plugin/plugin.json). The `devin` entry in [marketplace.json](../marketplace.json) sets the meta-plugin's name and description. Keep this meta-plugin separate from the repository root so Devin does not load the standalone skills or the repository's `AGENTS.md` as plugin content. Include the generated manifest and its license when they change. To inspect it locally, run `devin plugins install --local ./marketplaces/devin`.

For skill-only plugins, the Codex adapter also provides an [Agent Plugins](https://agent-plugins.org/specification) 1.0.0 package. Its root `plugin.json` and `skills/` share the same files used by Codex. The [Codex compatibility overlay](https://developers.openai.com/plugins/build/plugins#add-an-openai-and-codex-overlay) supplies the listing and icon. Keep host-specific adapters for components such as subagent definitions and separate marketplace discovery.

The `portable-agent-skills` project bundle retains the discovery prefix `.agents/skills/<skill-id>/`.

To install all skills from a portable bundle into a project, use the plugin ID (`tauri-v2-development` or `browser-extension-debugger`). For a single skill, follow the [standalone installation guide](../README.md#standalone-skills).

```sh
node scripts/install.mjs install --plugin PLUGIN_ID --host portable-agent-skills --scope project --project /absolute/path/to/project
```

Edit the source files and regenerate; include generated changes in your pull request. Leave the local `dist/` build out of the commit.

## 5. Test installation without collisions

Use a disposable project and run the marketplace installer in dry-run mode before writing to a user or project scope. The common command surface is:

```text
node scripts/install.mjs install \
  --plugin example-plugin \
  --host opencode \
  --scope project \
  --project /absolute/path/to/disposable-project \
  --dry-run
```

Codex requires an explicit `--mode standalone` or `--mode companion`. The script accepts `update` and `uninstall`. Use `--force` only after reviewing a reported ownership or content conflict.

Check that installation leaves unrelated skills, agents, and settings unchanged. Use `update` and `uninstall` to test the same plugin's upgrade and removal behavior.

For native plugin packages, follow the [installation steps](../README.md#install-plugins-and-skills) in a test environment.
