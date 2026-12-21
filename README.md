<div align="center">

# Otto's plugins

Plugins for coding agents to coordinate engineering work, build Tauri apps, and debug browser extensions.

[![Validate marketplace](https://github.com/oovz/plugins/actions/workflows/validate.yml/badge.svg)](https://github.com/oovz/plugins/actions/workflows/validate.yml)

[Plugins](#available-plugins) · [Install](#install-plugins-and-skills) · [EAO CLI](#install-eao-role-configuration) · [Documentation](#documentation)

</div>

## Available plugins

| Plugin | Plugin ID | What it does |
| --- | --- | --- |
| <img src="plugins/engineering-agent-orchestrator/assets/icon.svg" alt="" width="24" height="24"> [Engineering Agent Orchestrator](plugins/engineering-agent-orchestrator/) | `engineering-agent-orchestrator` | Coordinates engineering work with optional Researcher, Engineer, and Verifier roles. |
| <img src="plugins/tauri-v2-desktop/assets/icon.svg" alt="" width="24" height="24"> [Tauri v2 Desktop](plugins/tauri-v2-desktop/) | `tauri-v2-desktop` | Helps you build, test, upgrade, and ship Tauri v2 desktop apps. |
| <img src="plugins/browser-extension-debugger/assets/icon.svg" alt="" width="24" height="24"> [Browser Extension Debugger](plugins/browser-extension-debugger/) | `browser-extension-debugger` | Debugs extensions in Chrome, Edge, Firefox, and Safari on macOS. Includes a separate skill for WXT. |

You can also use the four [Agent Skills](skills/) individually.

## Install plugins and skills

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

Restart the desktop app, open the Plugins Directory, and install your plugin from `otto-plugins`. Start a new chat to use it.

For Engineering Agent Orchestrator, invoke the skill with `$engineering-agent-orchestrator`. To use the three specialist roles, [install the Codex role files](#install-eao-role-configuration).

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
| Tauri v2 Desktop | `adapters/devin/tauri-v2-desktop` |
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
devin plugins install "oovz/plugins#adapters/devin/tauri-v2-desktop"
```

**Browser Extension Debugger**

```sh
devin plugins install "oovz/plugins#adapters/devin/browser-extension-debugger"
```

In either client, invoke a skill with `/PLUGIN_ID:SKILL_ID`. For example, `/browser-extension-debugger:browser-extension-debug` starts the browser debugging workflow.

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

For a user-wide installation, use `--scope user` and omit `--project`.

</details>

<details>
<summary><strong>Antigravity CLI</strong></summary>

Complete [local setup](#local-setup), then build and install your plugin.

```sh
npm run build -- --plugin PLUGIN_ID --host antigravity
agy plugin install ./dist/antigravity/PLUGIN_ID
```

</details>

<details>
<summary><strong>Oh My Pi</strong></summary>

```sh
omp plugin marketplace add oovz/plugins
omp plugin install PLUGIN_ID@otto-plugins
```

Start a new session to use the plugin.

</details>

<details>
<summary><strong>Windsurf / Cascade</strong> · Portable Agent Skills</summary>

Complete [local setup](#local-setup). Use `tauri-v2-desktop` or `browser-extension-debugger` as the plugin ID to install its skills into your project's `.agents/skills/` directory.

```sh
node scripts/install.mjs install --plugin PLUGIN_ID --host portable-agent-skills --scope project --project /absolute/path/to/project
```

</details>

## Install EAO role configuration

The [Engineering Agent Orchestrator plugin](plugins/engineering-agent-orchestrator/) provides the main skill. The separate `@oovz/eao` CLI installs the Researcher, Engineer, and Verifier role files. Skip this step if your plugin already provides the roles, as it does in Devin Local.

<details>
<summary><strong>Install and configure roles</strong></summary>

Use Node.js 22 or later. For Codex, run the following command.

```sh
npx -y @oovz/eao codex
```

Codex uses the current session's provider for all three roles, including custom providers. See the [EAO CLI guide](tools/eao/README.md) for other hosts, model and reasoning settings, diagnostics, and upgrades.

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

## Documentation

[Add a skill](docs/adding-a-skill.md) · [Add a plugin](docs/adding-a-plugin.md) · [EAO CLI guide](tools/eao/README.md)
