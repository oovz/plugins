# @oovz/sew

`@oovz/sew` configures Researcher, Engineer, and Verifier roles. It writes host-native agent files and optional model and reasoning settings. Use your harness to install plugins, Agent Skills, and MCP servers.

## Install

Requires Node.js 22 or later.

```text
npx @oovz/sew install --host codex --scope user
npx @oovz/sew install --host cursor --scope project --project /absolute/path/to/project
```

`user` is the default scope. Project paths must exist. Existing files that match the installed version are unchanged. A valid model/reasoning-only override is preserved on repeat install; other differences report the path and stop. After review, `--force` replaces only those three role files. Other files and host settings are not touched. `--dry-run` reports planned actions without writing files or creating configuration directories.

Run one SEW operation at a time, and finish editing the selected role files before running it. An installation error can leave some role files updated. Inspect the reported path, correct the problem, and rerun the command.

The SEW installer requires no authentication and does not invoke a harness CLI or model API.

Each installed role includes SEW's core code- and test-quality guidance. The main workflow skill and its detailed references are installed separately through the harness. After a role-prompt update, review installation conflicts and use `--force` when ready to replace the prompt; record and reapply model/reasoning overrides that should survive the replacement. No project hook or test-quality scanner is installed.

## Locations and platform support

The CLI supports Windows, macOS and Linux. For Devin, use SEW CLI 0.15.0 or later.

| Harness | User role files | Project role files | CLI OS | Minimum host version |
|---|---|---|---|---|
| Claude Code | `${CLAUDE_CONFIG_DIR:-~/.claude}/agents` | `<project>/.claude/agents` | Windows/macOS/Linux | Not specified |
| Codex | `${CODEX_HOME:-~/.codex}/agents` | `<project>/.codex/agents` | Windows/macOS/Linux | Not specified |
| OpenCode | `${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-~/.config}/opencode}/agents` | `<project>/.opencode/agents` | Windows/macOS/Linux | Not specified |
| Cursor | `~/.cursor/agents` | `<project>/.cursor/agents` | Windows/macOS/Linux | Not specified |
| Gemini CLI | `${GEMINI_CLI_HOME:-~}/.gemini/agents` | `<project>/.gemini/agents` | Windows/macOS/Linux | Not specified |
| Antigravity CLI (`agy`) | `~/.gemini/config/agents` | `<project>/.agents/agents` | Windows/macOS/Linux | See model tier notes below |
| Oh My Pi (`omp`) | `~/.omp/agent/agents` by default, see profiles below | `<project>/.omp/agents` | Windows/macOS/Linux | Not specified |
| Devin CLI and Devin Desktop (`--host devin`) | `${XDG_CONFIG_HOME:-~/.config}/devin/agents` on macOS/Linux or `%APPDATA%\devin\agents` on Windows | `<project>/.devin/agents` | Windows/macOS/Linux | [Custom subagent support](https://docs.devin.ai/cli/subagents#custom-subagents) |

For [Oh My Pi profiles](https://github.com/can1357/oh-my-pi/blob/v19.8.3/docs/config-usage.md#profiles), set `OMP_PROFILE` in the shell running SEW. For example, if you launch `omp --profile work`, set `OMP_PROFILE=work` for `install`, `models configure`, and `doctor` to use `~/.omp/profiles/work/agent/agents`. Check the target with `install --host oh-my-pi --dry-run` before upgrading. Existing files stay in their original locations.

SEW uses `PI_PROFILE` only when `OMP_PROFILE` is unset. An empty value or `default` selects the default profile. `PI_CONFIG_DIR` replaces the user configuration directory name `.omp`. Only the default profile accepts a custom `PI_CODING_AGENT_DIR`, with `agents/` appended. The project location stays fixed.

The Gemini CLI's `GEMINI_CLI_HOME` is a parent directory. It contains `.gemini`; SEW appends that directory before writing `agents/`. See the [official Gemini CLI configuration reference](https://geminicli.com/docs/reference/configuration/#gemini_cli_home). Antigravity CLI user and project agent locations follow its [official custom-agent documentation](https://antigravity.google/docs/cli/commands/agents).

Native harness execution has not been verified for every listed host. Use `doctor` to check configuration files, then start a session in your harness to confirm the roles load.

## Model and reasoning settings

By default, each role uses the host's inheritance/default resolution. Invocation settings and host-wide overrides can affect the selected model. Configure one role by ID:

```text
npx @oovz/sew models configure --host codex --scope user --role engineer --model YOUR_MODEL_ID --reasoning high
npx @oovz/sew models configure --host opencode --scope project --project /absolute/path/to/project --role researcher --model YOUR_PROVIDER/YOUR_MODEL_ID --reasoning high
npx @oovz/sew models configure --host claude-code --role verifier --model sonnet --reasoning high
npx @oovz/sew models configure --host antigravity --role engineer --model flash
npx @oovz/sew models configure --host cursor --scope user --role verifier --model composer-2.5
```

Use `--model inherit` to restore the harness-native inheritance setting while preserving existing reasoning settings. Supply `--reasoning` to change reasoning in the same operation.

```text
npx @oovz/sew models configure --host codex --role engineer --model inherit
```

| Harness | Configuration written by `--model inherit` |
|---|---|
| Claude Code, Cursor, Gemini CLI, Antigravity CLI | `model: inherit` |
| Codex, Oh My Pi, Devin | Removes the `model` field so the host resolves it |
| OpenCode | **Not supported**; the command rejects it without writing |

For OpenCode, use `--reset` to remove both overrides, or provide a concrete `provider/model-id`. To set reasoning, pass either `--model provider/model-id#high` or `--model provider/model-id --reasoning high`. If you provide both variant values, they must match. A model-only update preserves the existing variant. SEW writes separate `model` and `variant` fields that OpenCode V1 and V2 read. When reading an existing file with both an inline and a separate variant, SEW reports the inline variant that OpenCode V2 selects. [OpenCode V2 migration guide](https://opencode.ai/docs/migrate-v1/#agent-files)

Devin resolves an omitted `model` using its default subagent model. Use `--model MODEL_ID` to pin a Devin role's model. [Devin subagent model selection](https://docs.devin.ai/cli/subagents#which-model-does-a-subagent-use)

Host precedence still applies: Codex agent defaults or invocation settings and Oh My Pi task settings can take precedence over the parent model. Explicit `inherit` and an omitted field can also differ in Claude Code when environment overrides are set. See [Claude Code](https://code.claude.com/docs/en/sub-agents#choose-a-model), [Codex](https://learn.chatgpt.com/docs/agent-configuration/subagents), [Cursor](https://cursor.com/docs/subagents), [Gemini CLI](https://geminicli.com/docs/core/subagents/#configuration-schema), [Antigravity CLI](https://antigravity.google/docs/subagents?tab=cli), [Oh My Pi](https://github.com/can1357/oh-my-pi/blob/main/docs/task-agent-discovery.md#model-and-structured-output-precedence), and [OpenCode](https://opencode.ai/docs/agents/#model) for native resolution rules.

The command changes only model and host-supported reasoning fields in the selected role file. Existing instructions, descriptions and unrelated frontmatter/TOML fields are preserved. Use `--reset` to remove those override fields from the selected file and let the host resolve configuration normally:

```text
npx @oovz/sew models configure --host codex --role engineer --reset
```

Claude Code uses `effort`, Codex uses `model_reasoning_effort`, OpenCode uses `variant`, and Oh My Pi uses `thinking-level`. Those four hosts support `--reasoning`. SEW validates local syntax and the harness resolves availability when it runs the role.

Antigravity accepts `inherit`, `flash_lite`, `flash`, and `pro`. Use `flash_lite` with an Antigravity build that supports this tier. Local agent discovery for `flash_lite` was verified with `agy` 1.5.10. Use `flash`, `pro`, or `inherit` on builds that do not recognize it. [Antigravity plugin authoring guide](https://antigravity.google/docs/build-plugins)

Oh My Pi accepts `inherit`, `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, and `auto`. Except for exact `auto`, unambiguous prefixes of at least two characters are accepted, such as `hi`. Values are case-sensitive.

## Doctor

Doctor parses documented user and project locations for missing role files, malformed host files, model/reasoning settings, and duplicate definitions. User and project files are reported separately. `coverage` lists the valid scopes for each required role; `duplicates` lists roles that are valid in both scopes. Native effective configuration is resolved by the host. Its `configuration-valid` result describes those file checks only. Doctor is read-only and does not inspect plugin installations, caches or marketplace sources.

```text
npx @oovz/sew doctor --host all --project /absolute/path/to/project --json
```

JSON reports each inventory's scope and each role's path, resolved identity, parse status, and model settings. Text output includes scope, path, and the cause of invalid entries. Errors honor `--json`, including argument errors. Invalid role files produce a nonzero exit status. Missing files are reported as `incomplete` with exit status 0, and an explicitly supplied project directory must exist.

## Host plugins and migration from 0.12.x

The host controls plugin and marketplace installation. Install the marketplace's SEW plugin separately when you want its plugin distribution and skill; use `@oovz/sew` when you want the direct role configuration files. If both define the same active role in a harness, disable one through that harness before relying on the other.

For installations made with 0.12.x, replace `update` with `install` and manage native plugins through the harness. The current CLI provides role configuration; `update`, `uninstall`, and marketplace management commands are unavailable. Review role-file conflicts before using `--force`.

## Migration from 0.13.x

When upgrading from 0.13.x, review and remove or disable `senior-engineering-workflow-worker.md` or `.toml` in each applicable user/project scope. Worker is retired; installation preserves those old files, even with `--force`, and doctor checks only Researcher, Engineer, and Verifier. `models configure --role worker` is rejected.

The retained role prompts have changed. Review conflicts and use `install --force` for the intended scope to replace them. Force restores packaged defaults, including model settings; record and reapply any overrides you want to keep. Native plugin installations remain managed by their harness.

## Local development

From a clone of this repository, use Node.js 22 or later and run:

```text
npm ci
npm run bundle:sew
npm run test:sew
node release-build/sew/package/bin/sew.mjs --help
```

Use the built CLI with a disposable project and `--scope project --project /absolute/path/to/project` when testing configuration changes. Run `npm run verify` for the full repository checks.
