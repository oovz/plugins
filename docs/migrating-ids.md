# Migrating plugin and skill IDs

Check which component you installed before replacing a name. In particular, `tauri-v2-desktop` is still the standalone skill, and `engineering-agent-orchestrator` is still the plugin.

| Component | Previous ID | Current ID |
|---|---|---|
| Tauri v2 Desktop plugin | `tauri-v2-desktop` | `tauri-v2-development` |
| EAO skill | `engineering-agent-orchestrator` | `coordinate-subagents` |
| Browser debugging skill | `browser-extension-debug` | `debug-live-webextensions` |

## Installed through a plugin manager

1. Save any local customizations. Refresh your marketplace or local checkout and confirm that the new plugin is available. If you copied an adapter manually, replace its whole directory. Copying over the old tree can leave both skill names active.
2. **Tauri** — remove the previous plugin through the same manager, then install `tauri-v2-development` in the same scope. Update any pinned plugin IDs, adapter paths and per-plugin settings. The display name remains **Tauri v2 Desktop**.
3. **EAO and Browser Extension Debugger** — update the existing plugins. Their IDs are unchanged. Keep the EAO role files and any model or reasoning overrides. The role CLI does not update the skill.
4. Start a new session and check the [installed skills](../README.md#standalone-skills). If old and new names both appear, check for a separate standalone copy or an installation in another scope.

For example, after refreshing `otto-plugins`, migrate an existing Tauri plugin in Codex CLI with these commands.

```sh
codex plugin remove tauri-v2-desktop@otto-plugins
codex plugin add tauri-v2-development@otto-plugins
```

To refresh EAO in Codex CLI, run `codex plugin add engineering-agent-orchestrator@otto-plugins`. Open `/skills` in a new session and look for `coordinate-subagents`.

## Installed as standalone skills

Use the [original install method](../README.md#standalone-skills) to install the renamed skills. Verify the new copies and retire only the old standalone copies, keeping any local edits. Refresh `wxt-extension-debug` so it finds the renamed browser skill. Standalone `tauri-v2-desktop` needs no migration.

## Installed with scripts/install.mjs

Run the installer from an updated checkout after [local setup](../README.md#local-setup). Use the original host, scope, project path and Codex mode. The examples below use OpenCode with project scope. Substitute your own project path. For user scope, use `--scope user` and omit `--project`. For Codex, also pass the original `--mode standalone` or `--mode companion`.

For EAO and Browser Extension Debugger, run the relevant update. The installer removes obsolete managed files and installs the new paths in one transaction per plugin.

```sh
node scripts/install.mjs update --plugin engineering-agent-orchestrator --host opencode --scope project --project /absolute/path/to/project
node scripts/install.mjs update --plugin browser-extension-debugger --host opencode --scope project --project /absolute/path/to/project
```

For Tauri, uninstall the **old plugin ID** first to release ownership of the unchanged skill path. The current installer can uninstall a retired ID using the existing ownership record. After a successful uninstall, install the new ID.

```sh
node scripts/install.mjs uninstall --plugin tauri-v2-desktop --host opencode --scope project --project /absolute/path/to/project
node scripts/install.mjs install --plugin tauri-v2-development --host opencode --scope project --project /absolute/path/to/project
```

Append `--dry-run` to preview each step. An update lists both the files it would write and the old paths it would remove.

If the installer reports a modified file, move it to a backup location outside the managed directory. Keep the ownership record intact and rerun the same command. An update recreates missing files that the plugin still ships. You can then compare the new files with your backup. Even `--force` leaves modified managed files untouched.

For an OpenCode user installation, a symlink or junction at the configuration root works when the link and its target are both inside your home directory. The installer records the target path. If either path is outside your home directory, set `OPENCODE_CONFIG_DIR` to the trusted real directory for every installer command. Keep project configuration directories and managed subdirectories free of links.

## Saved prompts and project instructions

Select a plugin by its display name in a picker. For scripts and explicit skill calls, update the relevant part of the [host-specific name](skill-discovery.md#discovery-by-host). For example, Codex CLI uses `$tauri-v2-development:tauri-v2-desktop` for the bundled Tauri skill. A standalone copy still uses `$tauri-v2-desktop`.
