<div align="center">

# Otto's plugins

Software engineering agent orchestration, Tauri desktop development, and browser extension debugging.

[![Validate marketplace](https://github.com/oovz/plugins/actions/workflows/validate.yml/badge.svg)](https://github.com/oovz/plugins/actions/workflows/validate.yml)

[Plugins](#available-plugins) · [Install](#install-plugins-and-skills) · [EAO CLI](#install-eao-role-configuration)

</div>

## Available plugins

| Plugin | Plugin ID | Use it to |
| --- | --- | --- |
| <img src="plugins/engineering-agent-orchestrator/assets/icon.svg" alt="" width="24" height="24"> [Engineering Agent Orchestrator](plugins/engineering-agent-orchestrator/) | `engineering-agent-orchestrator` | Coordinate software engineering tasks with optional research, implementation, and independent review roles. |
| <img src="plugins/tauri-v2-desktop/assets/icon.svg" alt="" width="24" height="24"> [Tauri v2 Desktop](plugins/tauri-v2-desktop/) | `tauri-v2-desktop` | Build, test, upgrade, and package Tauri v2 desktop apps. |
| <img src="plugins/browser-extension-debugger/assets/icon.svg" alt="" width="24" height="24"> [Browser Extension Debugger](plugins/browser-extension-debugger/) | `browser-extension-debugger` | Debug live extensions and WXT builds in Chrome, Edge, Firefox, and Safari on macOS. |

You can also use the [Agent Skills](skills/) on their own.

## Install plugins and skills

Choose a plugin from the table above. Replace `PLUGIN_ID` in the commands and paths below with that plugin's ID.

For local installation, clone the repository. Run the local commands below from this checkout.

```sh
git clone https://github.com/oovz/plugins.git
cd plugins
```

Before running a repository script or build command, install Node.js 22 or later and run `npm ci` in the checkout.

### Claude Code

Run in Claude Code.

```text
/plugin marketplace add oovz/plugins
/plugin install PLUGIN_ID@otto-plugins
```

### Codex

```sh
codex plugin marketplace add .
```

Restart the desktop app, open the Plugins Directory, and install the plugin from `otto-plugins`. Start a new chat to use it.

### Grok Build (formerly Cursor)

The catalog targets Grok Build desktop and Cursor 2.5 or later. [Team marketplaces](https://docs.grok.com/build/agents-window/plugins#add-a-team-marketplace) require Teams or Enterprise. On Enterprise, an administrator must import the repository.

1. In **Dashboard → Plugins & MCPs → Team marketplaces**, choose **New marketplace → Import from a repository** and enter `https://github.com/oovz/plugins`.
2. Review the plugins, set access, and save. Team members can then install a plugin from **Customize** in the Agents Window.

For a direct project installation, use the local installer. The `grok-build` and `cursor` host names share one installation record. Use project scope for the legacy [Cursor CLI](https://docs.grok.com/build/agents-window/subagents) (`cursor-agent`), which loads custom agents from the project's `.cursor/agents/`.

```sh
node scripts/install.mjs install --plugin PLUGIN_ID --host grok-build --scope project --project /absolute/path/to/project
```

### Devin Desktop

1. Open [Customize → Plugins](https://app.devin.ai/customize) and select **Add plugin → From repository**.
2. Enter `oovz/plugins` as the repository and `adapters/devin/PLUGIN_ID` as the subdirectory. Install to your personal scope.
3. Sign in with the same account in Devin Desktop and start a Devin Local session. [Devin Desktop customizations](https://docs.devin.ai/desktop/devin-local/customizations)

### Devin CLI

Sign in with `devin auth login`, then install the plugin and start a new local session. [Devin CLI plugin installation](https://docs.devin.ai/cli/extensibility/plugins/overview#installing-a-plugin)

```sh
devin plugins install "oovz/plugins#adapters/devin/PLUGIN_ID"
```

In either Devin client, invoke a skill with `/PLUGIN_ID:SKILL_ID`. For example, `/browser-extension-debugger:browser-extension-debug` opens the browser debugging workflow.

### OpenCode

Install into your project, then restart OpenCode.

```sh
node scripts/install.mjs install --plugin PLUGIN_ID --host opencode --scope project --project /absolute/path/to/project
```

For a user-wide installation, use `--scope user` and omit `--project`.

### Antigravity CLI

```sh
npm run build -- --plugin PLUGIN_ID --host antigravity
agy plugin install ./dist/antigravity/PLUGIN_ID
```

### Oh My Pi

```sh
omp plugin marketplace add oovz/plugins
omp plugin install PLUGIN_ID@otto-plugins
```

Start a new session to use the plugin.

### Windsurf/Cascade portable Agent Skills

Use `tauri-v2-desktop` or `browser-extension-debugger` as the plugin ID to install its skills into your project's `.agents/skills`.

```sh
node scripts/install.mjs install --plugin PLUGIN_ID --host portable-agent-skills --scope project --project /absolute/path/to/project
```

## Install EAO role configuration

Install [Engineering Agent Orchestrator](plugins/engineering-agent-orchestrator/) through your host for the main skill. In Codex, invoke it with `$engineering-agent-orchestrator`. The separate `@oovz/eao` CLI installs the Researcher, Engineer, and Verifier role files and requires Node.js 22 or later.

For a published version, use the following command to add the roles in Codex.

```sh
npx -y @oovz/eao codex
```

To try the local checkout before publication, run `npm run bundle:eao` followed by `node release-build/eao/package/bin/eao.mjs codex --dry-run`. Omit `--dry-run` to install.

Codex uses the current session's provider for every role, including when you run a custom provider. See the [EAO CLI guide](tools/eao/README.md) for other hosts, model and reasoning settings, diagnostics, and upgrades.

## Documentation

To extend the marketplace, see [Add a skill](docs/adding-a-skill.md) and [Add a plugin](docs/adding-a-plugin.md).
