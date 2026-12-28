<div align="center">

# Otto's plugins

Plugins for coding agents to coordinate engineering work, build Tauri apps, and debug browser extensions.

[![Validate marketplace](https://github.com/oovz/plugins/actions/workflows/validate.yml/badge.svg)](https://github.com/oovz/plugins/actions/workflows/validate.yml)

[Plugins](#available-plugins) · [Install plugins](#install-plugins) · [Standalone skills](#standalone-skills) · [EAO CLI](#install-eao-role-configuration) · [Documentation](#documentation)

</div>

## Available plugins

| Plugin | Plugin ID | What it does |
| --- | --- | --- |
| <img src="plugins/engineering-agent-orchestrator/assets/icon.svg" alt="" width="24" height="24"> [Engineering Agent Orchestrator](plugins/engineering-agent-orchestrator/) | `engineering-agent-orchestrator` | Coordinates engineering work with optional Researcher, Engineer, and Verifier roles. |
| <img src="plugins/tauri-v2-development/assets/icon.svg" alt="" width="24" height="24"> [Tauri v2 Desktop](plugins/tauri-v2-development/) | `tauri-v2-development` | Helps you build, test, upgrade, and ship Tauri v2 desktop apps. |
| <img src="plugins/browser-extension-debugger/assets/icon.svg" alt="" width="24" height="24"> [Browser Extension Debugger](plugins/browser-extension-debugger/) | `browser-extension-debugger` | Debugs extensions in Chrome, Edge, Firefox, and Safari on macOS. Includes a separate skill for WXT. |

If you only need one skill, [install it on its own](#standalone-skills). Already installed an earlier version? [Check which IDs changed and how to upgrade](docs/migrating-ids.md).

<a name="install-plugins-and-skills"></a>

## Install plugins

Expand your agent's instructions. Wherever you see `PLUGIN_ID`, use the ID from the table above.

<details>
<summary><strong>Claude Code</strong></summary>

Run these commands in Claude Code.

```text
/plugin marketplace add oovz/plugins
/plugin install PLUGIN_ID@otto-plugins
```

</details>

<details>
<summary><strong>Codex</strong></summary>

Add the marketplace from GitHub.

```sh
codex plugin marketplace add oovz/plugins
```

If you already have a local checkout, you can run `codex plugin marketplace add .` from its root instead.

Restart the desktop app, open the Plugins Directory, and install your plugin from `otto-plugins`. In a new chat, describe your task or select the plugin once in the composer. For example, select **Browser Extension Debugger** and ask why your WXT changes aren't showing up in Firefox.

To choose a specific workflow in Codex CLI, type `$` or open `/skills` and select it by name. See [skill discovery](docs/skill-discovery.md#check-codex-discovery) for scripted prompts.

To use Engineering Agent Orchestrator's three specialist roles in Codex, [install the role files](#install-eao-role-configuration).

</details>

<details>
<summary><strong>Devin</strong> · Desktop and CLI</summary>

### Add the marketplace (recommended)

1. Open [Customize → Plugins](https://app.devin.ai/customize) and choose **Add plugin → From repository**.
2. Set **Repository** to `oovz/plugins` and **Subdirectory** to `marketplaces/devin`. Install `otto-plugin-marketplace` in your personal scope.
3. Close the preview. The marketplace itself contains no skills, so an empty **Skills** list is expected.
4. Return to **Plugins → Marketplace**. Find the plugin you want and select **Install** on its card.
5. Sign in with the same account in Devin Desktop or the CLI and start a new [Devin Local session](https://docs.devin.ai/desktop/devin-local/customizations).

The [marketplace meta-plugin](https://docs.devin.ai/cli/extensibility/plugins/quickstart) lists all three plugins as [optional](https://docs.devin.ai/cli/extensibility/plugins/overview#optionalplugins). Installing Engineering Agent Orchestrator also gives you its three subagents in Devin Local.

### Install one plugin directly

In **Add plugin → From repository**, enter `oovz/plugins` and copy the **Subdirectory** below. Install in your personal scope, then start a new Devin Local session.

| Plugin | Subdirectory |
| --- | --- |
| Engineering Agent Orchestrator | `adapters/devin/engineering-agent-orchestrator` |
| Tauri v2 Desktop | `adapters/devin/tauri-v2-development` |
| Browser Extension Debugger | `adapters/devin/browser-extension-debugger` |

Leaving **Subdirectory** blank installs all four standalone skills as one plugin.

### Install with the Devin CLI

Sign in with `devin auth login`. Run the [install command](https://docs.devin.ai/cli/extensibility/plugins/overview#installing-a-plugin) for your plugin, then start a new local session.

**Engineering Agent Orchestrator**

```sh
devin plugins install "oovz/plugins#adapters/devin/engineering-agent-orchestrator"
```

**Tauri v2 Desktop**

```sh
devin plugins install "oovz/plugins#adapters/devin/tauri-v2-development"
```

**Browser Extension Debugger**

```sh
devin plugins install "oovz/plugins#adapters/devin/browser-extension-debugger"
```

In either client, invoke a bundled skill with `/PLUGIN_ID:SKILL_ID`. For example, `/browser-extension-debugger:debug-live-webextensions` starts the live debugging workflow.

</details>

<details>
<summary><strong>Grok Build</strong> (formerly Cursor)</summary>

The catalog supports Grok Build desktop and Cursor 2.5 or later. [Team marketplaces](https://docs.grok.com/build/agents-window/plugins#add-a-team-marketplace) require Teams or Enterprise. On Enterprise, an administrator must import the repository.

1. In **Dashboard → Plugins & MCPs → Team marketplaces**, choose **New marketplace → Import from a repository** and enter `https://github.com/oovz/plugins`.
2. Review the plugins, set access, and save. Team members can now install plugins from **Customize** in the Agents Window.

For a direct project install, follow the [local setup](#local-setup) steps, then run this command from the checkout.

```sh
node scripts/install.mjs install --plugin PLUGIN_ID --host grok-build --scope project --project /absolute/path/to/project
```

The `grok-build` and `cursor` host names share one installation record. Use project scope for the legacy [Cursor CLI](https://docs.grok.com/build/agents-window/subagents) (`cursor-agent`), which loads custom agents from the project's `.cursor/agents/` directory.

</details>

<details>
<summary><strong>OpenCode</strong></summary>

Complete [local setup](#local-setup), then install into your project and restart OpenCode.

```sh
node scripts/install.mjs install --plugin PLUGIN_ID --host opencode --scope project --project /absolute/path/to/project
```

For a user-wide installation, use `--scope user` and omit `--project`. The installer accepts a link at the OpenCode configuration root when both the link and target are inside your home directory. Otherwise, set `OPENCODE_CONFIG_DIR` to the trusted real directory and use it consistently for installation, updates and removal.

</details>

<details>
<summary><strong>Antigravity CLI</strong></summary>

Complete [local setup](#local-setup), then build and install your plugin.

```sh
npm run build -- --plugin PLUGIN_ID --host antigravity
agy plugin validate ./dist/antigravity/PLUGIN_ID --strict
agy plugin install ./dist/antigravity/PLUGIN_ID
agy plugin list --json
```

Check the installed version and component names. Start a new session to use the bundled skills and subagents. Antigravity [discovers plugins](https://antigravity.google/docs/customization-discovery/) in `~/.gemini/config/plugins/` for all projects and `.agents/plugins/` for one workspace.

**Upgrading a user installation made by this repository's installer?** Keep using that installer for this copy. Preview the migration from `~/.gemini/antigravity-cli/plugins/`, then apply it.

```sh
node scripts/install.mjs update --plugin PLUGIN_ID --host antigravity --scope user --dry-run
node scripts/install.mjs update --plugin PLUGIN_ID --host antigravity --scope user
```

The update moves ownership to the new location and removes unchanged managed files from the old one. If you already installed the same plugin with `agy`, keep the native copy and use `uninstall` in place of `update` to retire the old managed copy. Review conflicts before proceeding. Avoid `--force` on a native installation.

</details>

<details>
<summary><strong>Oh My Pi</strong></summary>

```sh
omp plugin marketplace add oovz/plugins
omp plugin install PLUGIN_ID@otto-plugins
```

Start a new session and describe your task. To select a skill explicitly with skill commands enabled, use `/skill:coordinate-subagents` for EAO or `/skill:wxt-extension-debug` for WXT.

</details>

## Agent Plugins

For clients that discover skills from an [Agent Plugins](https://agent-plugins.org/specification) package, use the [Tauri v2 Desktop bundle](adapters/codex/tauri-v2-development/) as the plugin root. It includes `plugin.json`, `skills/`, and the Codex compatibility manifest. Follow the host-specific instructions above for marketplace installation.

## Standalone skills

Each [skill](skills/) includes its instructions, license, and supporting files. Installing a skill alone skips the plugin's subagents and MCP configuration. For EAO's specialist roles, see [role configuration](#install-eao-role-configuration).

| Skill ID | Use it to |
| --- | --- |
| [`coordinate-subagents`](skills/coordinate-subagents/) | Coordinate research, implementation, and review across subagents. |
| [`tauri-v2-desktop`](skills/tauri-v2-desktop/) | Build, debug, and upgrade Tauri v2 desktop apps. |
| [`debug-live-webextensions`](skills/debug-live-webextensions/) | Inspect extension pages, content scripts, and background processes in a running browser. |
| [`wxt-extension-debug`](skills/wxt-extension-debug/) | Troubleshoot WXT builds, generated manifests, and hot reload. |

<details>
<summary><strong>Install with the Skills CLI</strong> (recommended)</summary>

With Node.js 22.20 or later, run the [Skills CLI](https://github.com/vercel-labs/skills) from your project root and choose the skills and agents you want.

```sh
npx skills add oovz/plugins
```

To install just the WXT skill for Codex in the current project, run this command instead.

```sh
npx skills add oovz/plugins --skill wxt-extension-debug -a codex
```

Replace `wxt-extension-debug` with any skill ID above and `codex` with your [agent ID](https://github.com/vercel-labs/skills/blob/main/docs/agents.md). Add `-g` for a user-wide install.

</details>

<details>
<summary><strong>Manual installation</strong></summary>

1. Clone or download this repository.
2. Copy the entire `skills/<skill-id>/` folder into your agent's [skills directory](https://github.com/vercel-labs/skills/blob/main/docs/agents.md). For example, copy `skills/wxt-extension-debug/` to `.agents/skills/wxt-extension-debug/` in your Codex project.
3. Check that `SKILL.md`, `LICENSE`, and any supporting directories are inside the copied folder. Start a new session.

</details>

## Install EAO role configuration

The [Engineering Agent Orchestrator plugin](plugins/engineering-agent-orchestrator/) provides `coordinate-subagents`. The separate `@oovz/eao` CLI installs the Researcher, Engineer, and Verifier role files. Skip this step if your plugin already provides the roles, as it does in Devin Local and Oh My Pi.

<details>
<summary><strong>Install and configure roles</strong></summary>

Use Node.js 22 or later. For Codex, run the following command.

```sh
npx -y @oovz/eao codex
```

Rerun the install command to refresh the roles. Only model and reasoning settings carry over. Back up custom instructions and other edits first. Codex uses the current session's provider for all three roles, including custom providers. See the [EAO CLI guide](tools/eao/README.md) for other hosts, model and reasoning settings, diagnostics, and upgrades.

</details>

<details>
<summary><strong>Test a local build</strong></summary>

Complete [local setup](#local-setup), then preview the files the CLI would install for Codex.

```sh
npm run bundle:eao
node release-build/eao/package/bin/eao.mjs codex --dry-run
```

Omit `--dry-run` to install the roles.

</details>

## Local setup

Only the repository scripts and local builds require this setup. Use Node.js 22 or later.

```sh
git clone https://github.com/oovz/plugins.git
cd plugins
npm ci
```

Run the installation or build command from this directory. Replace `/absolute/path/to/project` with the path to your project.

### Maintaining browser tools

Run `node scripts/check-browser-mcp.mjs --latest` to compare the pinned browser tools with npm. The weekly check reports differences. After checking compatibility, update the versions in [the pin list](scripts/check-browser-mcp.mjs), run `node scripts/check-browser-mcp.mjs --sync`, then regenerate Browser Extension Debugger. `npm run validate` checks the standalone instructions and the Codex configuration offline.

## Documentation

[Skill discovery by host](docs/skill-discovery.md) · [Add a skill](docs/adding-a-skill.md) · [Add a plugin](docs/adding-a-plugin.md) · [EAO CLI guide](tools/eao/README.md)
