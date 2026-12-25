# Engineering Agent Orchestrator

Engineering Agent Orchestrator (EAO) 0.17.1 helps a primary agent coordinate software engineering work with three optional specialists. A Researcher investigates a question, an Engineer produces and checks a deliverable, and a Verifier independently assesses a design or change. The primary agent integrates their results and remains responsible for delivery.

Here is an example request.

> Fix CSV exports that drop empty columns and diagnostics that omit filenames. Update the examples with the corrected diagnostic and run the release checks.

Two Engineers can work on the fixes in parallel. Once the diagnostic is ready, its owner can update the examples while the exporter work continues. Each owner runs focused tests. One owner runs the shared release checks against the combined change.

A local fix can stay with the primary agent. A large investigation can benefit from a separate context even when it is the only task. EAO uses the models and concurrency available through your host. You can use the same model for all three roles or configure them individually.

## Install or switch from SEW

Use the [installation route for your host](../../README.md#install-plugins-and-skills) with plugin ID `engineering-agent-orchestrator`. Select **Engineering Agent Orchestrator** in the plugin picker or describe the work. For the workflow alone, [install the standalone skill](../../README.md#standalone-skills) and choose **Coordinate Subagents**. It can use the roles your host provides. Install the three specialist roles separately on hosts that need companion files.

Upgrading from EAO 0.16? The skill is now `coordinate-subagents`. The plugin ID, CLI and role names are unchanged. [Update saved prompts and existing installations](../../docs/migrating-ids.md).

If you used `senior-engineering-workflow`, switch the plugin or standalone skill to the new ID and update saved prompts and project instructions. If you installed the role files directly, follow the [CLI migration guide](../../tools/eao/README.md#migrating-from-sew) to carry over model settings. Old installations remain separate.

## Host behavior

| Host | Role configuration |
|---|---|
| Claude Code | Three plugin-scoped agents; the EAO CLI also installs standalone files under documented user/project agent directories. |
| Codex | Three companion TOML roles. All use the parent session's active provider, including a custom provider. Each role may select a model available through it. |
| OpenCode | Three Markdown subagents. |
| Grok Build (formerly Cursor) | The desktop Agents Window and the legacy Cursor CLI share the `cursor` adapter. For `cursor-agent`, use project scope under `.cursor/agents/`. |
| Antigravity CLI | Three subagents can read files and run sandboxed commands. The Engineer also has file editing tools and the Researcher has web search. |
| Oh My Pi | Three task-agent definitions. |
| Devin CLI and Devin Desktop | Three plugin-scoped subagents for Devin Local. The EAO CLI can also install standalone roles with `--host devin`. |

The marketplace plugin, its skill, MCP declarations, and the `@oovz/eao` role-configuration CLI are distributed independently. Installing the CLI does not add, update, inspect, or remove the native plugin. Use the harness's plugin manager to manage native plugin installations. Where direct role files and a marketplace plugin expose the same role names, leave one source active to avoid duplicate role definitions.

## Install direct role configuration

The CLI manages three roles per host and scope. Repeat installation preserves valid model and reasoning overrides. Review [installation conflicts](../../tools/eao/README.md#install) before using `--force`, which restores defaults for all three roles.

```text
npx -y @oovz/eao codex
npx -y @oovz/eao cursor --scope project
```

For native plugin and skill installation, follow the [per-host installation routes](../../README.md#install-plugins-and-skills).

## Model and reasoning overrides

Roles use the host's inheritance/default resolution. Set one role's model and, where supported, its reasoning setting:

```text
npx @oovz/eao models configure --host codex --role engineer --model YOUR_MODEL_ID --reasoning high
npx @oovz/eao models configure --host opencode --role researcher --model YOUR_PROVIDER/YOUR_MODEL_ID --reasoning high
npx @oovz/eao models configure --host claude-code --role verifier --model sonnet --reasoning high
npx @oovz/eao models configure --host antigravity --role engineer --model flash
```

Use `--reset` to clear the selected role's overrides. See the [CLI model and reasoning settings](../../tools/eao/README.md#model-and-reasoning-settings) for OpenCode variants, supported Antigravity tiers, and host precedence.

`--model inherit` restores the harness's default model selection where supported and preserves existing reasoning unless explicitly supplied. On OpenCode, use `--reset` to clear model and reasoning overrides. See the [CLI inheritance table](../../tools/eao/README.md#model-and-reasoning-settings) for host behavior and precedence.

## Doctor

`npx @oovz/eao doctor --host all --project /absolute/path/to/project --json` reads documented user and project role files. It reports required-file presence, role identity and schema/parse validity, configured model fields, required-role coverage, and duplicate definitions in separate user/project inventories. The host resolves effective configuration. Invalid files return a nonzero status. Missing roles are reported as `incomplete` with exit status 0; the explicit project directory must exist. `configuration-valid` covers local checks only and does not mean that a model ran.

## Combining EAO with other skills

Choose the procedure that fits your project. It supplies the requested artifacts, decision points, and required checks. EAO coordinates the work under one primary agent. For example, a ticket workflow can already require separate worktrees and an independent review. EAO uses those assignments and the resulting review when they meet the same requirements. See [workflow composition](../../skills/coordinate-subagents/references/workflow-composition.md).

When you change a request, the primary agent redirects affected assignments and checks work already in progress. If you withdraw a feature, a passing test on a build that included it may no longer cover the remaining change. The primary agent checks which results still apply before delivery.

See [delegation and handoffs](../../skills/coordinate-subagents/references/delegation-and-state.md) for concurrent work and [verification](../../skills/coordinate-subagents/references/verification.md) for independent review. The [test selection guidance](../../skills/coordinate-subagents/references/engineering.md#focused-tests-and-required-gates) explains when existing checks suffice. Standalone roles carry their own instructions so they can work without access to the main skill's references.

## Suggested project instructions

Use the [engineering operating contract](ENGINEERING_OPERATING_CONTRACT.md) as a starting point for your project instructions. Adapt its scope and validation requirements to your project.
