# @oovz/eao

`@oovz/eao` configures the Researcher, Engineer, and Verifier roles for Engineering Agent Orchestrator (EAO). It writes host-native agent files and optional model and reasoning settings. Use your harness to install plugins, Agent Skills, and MCP servers.

## Install

Use Node.js 22 or later. Copy the command for your host. Each command installs all three roles with host defaults. Skip direct installation when your native plugin already provides the roles.

| Host | Install roles |
|---|---|
| Codex | `npx -y @oovz/eao codex` |
| Oh My Pi | `npx -y @oovz/eao oh-my-pi` |
| Claude Code | `npx -y @oovz/eao claude-code` |
| Grok Build desktop (formerly Cursor) | `npx -y @oovz/eao grok-build` |
| Cursor CLI (`cursor-agent`), from your project root | `npx -y @oovz/eao cursor --scope project` |
| OpenCode | `npx -y @oovz/eao opencode` |
| Antigravity CLI | `npx -y @oovz/eao antigravity` |
| Devin | `npx -y @oovz/eao devin` |

`eao <host>` is shorthand for `eao install --host <host>`. Append `--dry-run` to preview the files, or `--scope project --project /absolute/path/to/project` to target another project. For machine-readable output append `--json`.

**Codex** uses its active session provider for every role, whether OpenAI or a custom provider. Choose models that this provider serves. Codex currently ignores `model_provider` in role TOML files. EAO accepts custom model IDs without guessing their provider and warns about this restriction. [Codex custom agent configuration](https://learn.chatgpt.com/docs/agent-configuration/subagents)

`user` is the default scope. Project paths must exist. Repeat installs preserve valid model and reasoning overrides unless you supply new values. Unselected roles keep their comments and formatting. Installation stops before writing if a prompt or other setting has changed, or if applying a requested override would discard local comments or formatting. The error identifies the file to review.

`--force` restores all three packaged role files and their defaults. Save desired overrides first and use this option separately from model options. Other files and host settings are untouched.

Run one EAO operation at a time, and finish editing the selected role files before running it. An installation error can leave some role files updated. Inspect the reported path, correct the problem, and rerun the command.

The EAO installer requires no authentication and does not invoke a harness CLI or model API.

The 0.16 role files include instructions for revised assignments. Engineers identify edits left by withdrawn work, Researchers flag findings that affect other tasks, and Verifiers tie their checks to the current candidate. Install the main workflow skill separately through your harness to get the corresponding orchestration instructions.

When upgrading direct role files, record the model and reasoning settings you want to keep with `doctor --json` for the intended host and project. Changed prompts cause an installation conflict. Review the files, use `install --force` when ready to replace them, then reapply your selections with `models configure`.

## Locations and platform support

The CLI supports Windows, macOS and Linux.

| Harness | User role files | Project role files | CLI OS | Minimum host version |
|---|---|---|---|---|
| Claude Code | `${CLAUDE_CONFIG_DIR:-~/.claude}/agents` | `<project>/.claude/agents` | Windows/macOS/Linux | Not specified |
| Codex | `${CODEX_HOME:-~/.codex}/agents` | `<project>/.codex/agents` | Windows/macOS/Linux | Not specified |
| OpenCode | `${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-~/.config}/opencode}/agents` | `<project>/.opencode/agents` | Windows/macOS/Linux | Not specified |
| Grok Build desktop / Cursor | `~/.cursor/agents` (desktop) | `<project>/.cursor/agents` (desktop and Cursor CLI) | Windows/macOS/Linux | Not specified |
| Antigravity CLI (`agy`) | `~/.gemini/config/agents` | `<project>/.agents/agents` | Windows/macOS/Linux | See model tier notes below |
| Oh My Pi (`omp`) | `~/.omp/agent/agents` by default, see profiles below | `<project>/.omp/agents` | Windows/macOS/Linux | Not specified |
| Devin CLI and Devin Desktop (`--host devin`) | `${XDG_CONFIG_HOME:-~/.config}/devin/agents` on macOS/Linux or `%APPDATA%\devin\agents` on Windows | `<project>/.devin/agents` | Windows/macOS/Linux | [Custom subagent support](https://docs.devin.ai/cli/subagents#custom-subagents) |

For [Oh My Pi profiles](https://github.com/can1357/oh-my-pi/blob/v19.8.3/docs/config-usage.md#profiles), set `OMP_PROFILE` in the shell running EAO. For example, if you launch `omp --profile work`, set `OMP_PROFILE=work` for `install`, `models configure`, and `doctor` to use `~/.omp/profiles/work/agent/agents`. Check the target with `install --host oh-my-pi --dry-run` before upgrading. Existing files stay in their original locations.

EAO uses `PI_PROFILE` only when `OMP_PROFILE` is unset. An empty value or `default` selects the default profile. `PI_CONFIG_DIR` replaces the user configuration directory name `.omp`. Only the default profile accepts a custom `PI_CODING_AGENT_DIR`, with `agents/` appended. The project location stays fixed.

Grok Build's [Agents Window](https://docs.grok.com/build/agents-window/subagents) and the legacy Cursor CLI share the `cursor` adapter. EAO accepts either `grok-build` or `cursor` and reports the canonical host ID `cursor` once. The CLI `cursor-agent` loads project-level agents only.

Antigravity CLI user and project agent locations follow its [official custom-agent documentation](https://antigravity.google/docs/subagents/). Version 0.17.1 updates the built-in tool names for all three roles. If earlier direct role files conflict, save any local edits and model selections before using `install --host antigravity --force` in the same scope. Reapply model choices with `models configure`. For plugin-managed roles, update the plugin through your plugin manager.

Native harness execution has not been verified for every listed host. Use `doctor` to check configuration files, then start a session in your harness to confirm the roles load.

## Model and reasoning settings

To set multiple roles during installation, use `--researcher-model`, `--engineer-model`, or `--verifier-model`. Pair each with its optional `--<role>-reasoning` value on supported hosts. Replace the example IDs with models available to your host. All supplied options and all three target files are checked before the first write.

```sh
npx -y @oovz/eao codex --engineer-model YOUR_CODING_MODEL --engineer-reasoning high --verifier-model YOUR_REVIEW_MODEL
npx -y @oovz/eao opencode --researcher-model provider/fast --engineer-model provider/code --verifier-model other/review --verifier-reasoning high
```

To change one installed role, use `models configure` with the same host and scope.

```text
npx @oovz/eao models configure --host codex --scope user --role engineer --model YOUR_MODEL_ID --reasoning high
npx @oovz/eao models configure --host opencode --scope project --project /absolute/path/to/project --role researcher --model YOUR_PROVIDER/YOUR_MODEL_ID --reasoning high
npx @oovz/eao models configure --host claude-code --role verifier --model sonnet --reasoning high
npx @oovz/eao models configure --host antigravity --role engineer --model flash
npx @oovz/eao models configure --host grok-build --scope user --role verifier --model YOUR_MODEL_ID
```

Use `--model inherit` to restore the harness-native inheritance setting while preserving existing reasoning settings. Supply `--reasoning` to change reasoning in the same operation.

```text
npx @oovz/eao models configure --host codex --role engineer --model inherit
```

| Harness | Configuration written by `--model inherit` |
|---|---|
| Claude Code, Grok Build desktop / Cursor, Antigravity CLI | `model: inherit` |
| Codex, Oh My Pi, Devin | Removes the `model` field so the host resolves it |
| OpenCode | **Not supported**; the command rejects it without writing |

For OpenCode, use `--reset` to remove both overrides, or provide a concrete `provider/model-id`. To set reasoning, pass either `--model provider/model-id#high` or `--model provider/model-id --reasoning high`. If you provide both variant values, they must match. A model-only update preserves the existing variant. EAO writes separate `model` and `variant` fields that OpenCode V1 and V2 read. When reading an existing file with both an inline and a separate variant, EAO reports the inline variant that OpenCode V2 selects. [OpenCode V2 migration guide](https://opencode.ai/docs/migrate-v1/#agent-files)

Devin resolves an omitted `model` using its default subagent model. Use `--model MODEL_ID` to pin a Devin role's model. [Devin subagent model selection](https://docs.devin.ai/cli/subagents#which-model-does-a-subagent-use)

Host defaults and invocation settings can change the effective model. [Oh My Pi](https://github.com/can1357/oh-my-pi/blob/v19.8.3/docs/task-agent-discovery.md#model-and-structured-output-precedence) checks `task.agentModelOverrides` before role files. In [Claude Code](https://code.claude.com/docs/en/sub-agents#choose-a-model), environment overrides can make an explicit `inherit` behave differently from an omitted field.

The command changes only model and host-supported reasoning fields in the selected role file. Existing instructions, descriptions and unrelated frontmatter/TOML fields are preserved. Use `--reset` to remove those override fields from the selected file and let the host resolve configuration normally:

```text
npx @oovz/eao models configure --host codex --role engineer --reset
```

Claude Code uses `effort`, Codex uses `model_reasoning_effort`, OpenCode uses `variant`, and Oh My Pi uses `thinking-level`. Those four hosts support `--reasoning`. EAO validates local syntax and the harness resolves availability when it runs the role.

Antigravity accepts `inherit`, `flash_lite`, `flash`, and `pro`. Use `flash_lite` with an Antigravity build that supports this tier. Local agent discovery for `flash_lite` was verified with `agy` 1.5.10. Use `flash`, `pro`, or `inherit` on builds that do not recognize it. [Antigravity plugin authoring guide](https://antigravity.google/docs/build-plugins)

Oh My Pi accepts `inherit`, `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, and `auto`. Except for exact `auto`, unambiguous prefixes of at least two characters are accepted, such as `hi`. Values are case-sensitive.

## Doctor

Doctor parses documented user and project locations for missing role files, malformed host files, model/reasoning settings, and duplicate definitions. User and project files are reported separately. `coverage` lists the valid scopes for each required role; `duplicates` lists roles that are valid in both scopes. Native effective configuration is resolved by the host. Its `configuration-valid` result describes those file checks only. Doctor is read-only and does not inspect plugin installations, caches or marketplace sources.

```text
npx @oovz/eao doctor --host all --project /absolute/path/to/project --json
```

JSON reports each inventory's scope and each role's path, resolved identity, parse status, and model settings. Warnings appear in `warnings` in JSON mode and on stderr in text mode. A Codex role with an ignored `model_provider` field is flagged with `hasProviderOverride`. Errors honor `--json`, including argument errors. Invalid role files produce a nonzero exit status. Missing files are reported as `incomplete` with exit status 0, and an explicitly supplied project directory must exist.

## Upgrading from EAO 0.16

The skill is now `coordinate-subagents`. Update the `engineering-agent-orchestrator` plugin through your host or replace the standalone skill, then update saved skill mentions. The CLI and the three role filenames are unchanged. Keep your existing model and reasoning settings.

## Migrating from SEW

Replace `senior-engineering-workflow` with plugin ID `engineering-agent-orchestrator` or standalone skill ID `coordinate-subagents`. The npm package is now `@oovz/eao` and the executable is `eao`. Update project instructions, scripts, and saved invocations, including any role-specific routing rules.

1. Record any model and reasoning overrides from the old role files or run the previous CLI's `doctor --json` in the intended project.
2. Install the new skill through your host. For direct roles, use the matching install command above and supply the settings you want to keep. Check each project or user scope with `eao doctor --host <host> --json`.
3. Once the new roles load, retire the previous installation using the matching method below. Review local edits first.

| Previous installation | How to retire it |
|---|---|
| Native plugin | Disable or uninstall the old plugin through the host's plugin manager. |
| Direct roles from `@oovz/sew` | The role CLI has no uninstall command. In each applicable user and project directory, manually disable or remove the old `senior-engineering-workflow-*` role files. Include the retired Worker if present. |
| Managed by `scripts/install.mjs` | Use the pre-rename checkout's `uninstall` operation for the old ID, with the original host, scope, and mode where applicable. This keeps the ownership record consistent. |

EAO only manages the three `engineering-agent-orchestrator-*` role files. Even `--force` leaves `senior-engineering-workflow-*` files untouched, including the retired Worker. The CLI never installs plugins or modifies a host's marketplace.

## Local development

From a clone of this repository, use Node.js 22 or later and run:

```text
npm ci
npm run bundle:eao
npm run test:eao
node release-build/eao/package/bin/eao.mjs --help
```

Use the built CLI with a disposable project and `--scope project --project /absolute/path/to/project` when testing configuration changes. Run `npm run verify` for the full repository checks.
