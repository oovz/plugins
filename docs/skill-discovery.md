# How agents find and load skills

Choose a skill ID that identifies the task even when the description is hidden. Put the most distinctive trigger first in the `SKILL.md` description. For example, `wxt-extension-debug` singles out WXT builds and hot reload within the broader `browser-extension-debugger` plugin.

A plugin ID identifies the installable bundle and can prefix its skills. Give each skill a name that works on its own. Name subagents for their responsibilities. For example, EAO's `coordinate-subagents` skill can delegate to a Researcher, Engineer or Verifier as the task requires. See the [migration guide](migrating-ids.md) for older IDs.

## Choosing a plugin or a skill

Use the [plugin picker](https://learn.chatgpt.com/docs/plugins#choose-a-specific-plugin) where available to select a plugin once and describe the task. To request a particular workflow, select that skill. A standalone installation includes the skill's instructions and supporting files. It leaves out plugin-provided tools and roles.

In a local Windows test with Codex App Server 0.179.0, selecting **Browser Extension Debugger** gave the model the plugin's skill prefix and the name of an available MCP server. Selecting `wxt-extension-debug` directly included that skill's instructions in the first request. The test used a local model endpoint and a simulated MCP server. The captured requests establish what the model received. Automatic workflow selection still depends on the model and task.

In the same test, Codex exposed the three EAO roles after [separate configuration](../README.md#install-eao-role-configuration). In Oh My Pi 19.8.3, installing the plugin exposed the skill in the system prompt and the roles through the task tool. See [OMP plugin discovery](https://github.com/can1357/oh-my-pi/blob/v19.8.3/docs/marketplace.md) and [task agents](https://github.com/can1357/oh-my-pi/blob/v19.8.3/docs/task-agent-discovery.md).

## Discovery by host

These are the defaults for eligible skills. Host settings, permissions and context budgets can change which skills appear. Links point to the host documentation reviewed in December 2026.

| Host | What guides automatic selection | How to load a skill explicitly |
|---|---|---|
| [Codex CLI](https://learn.chatgpt.com/docs/build-skills#skill-descriptions-in-codex-cli) | Since 0.176.0 the initial list defaults to names and file locations. A bundled name includes its plugin prefix. Codex reads the instructions on selection. | Pick with `$` or `/skills`. In plain text use `$plugin-id:skill-id` for plugins and `$skill-id` for standalone installs. |
| [ChatGPT](https://learn.chatgpt.com/docs/skills-and-plugins) | Installed plugins expose skills and tools. ChatGPT can choose a relevant skill. The docs describe progressive loading without promising the CLI's exact initial list. | Type `@` to select a plugin or skill. |
| [Claude Code](https://code.claude.com/docs/en/skills#skill-descriptions-are-cut-short) | Lists names and descriptions. The default per-entry limit for `description` plus `when_to_use` is 1,536 characters. The shared budget can drop descriptions while retaining names. | [`/plugin-id:skill-id`](https://code.claude.com/docs/en/skills#how-a-skill-gets-its-command-name) |
| [Devin Local and CLI](https://docs.devin.ai/desktop/devin-local/customizations#skills) | Shows names and descriptions first, loading the instructions on demand. The [plugin name](https://docs.devin.ai/cli/extensibility/plugins/overview#metadata) provides the namespace. | `/plugin-id:skill-id` |
| [Grok Build Agents Window (Cursor)](https://docs.grok.com/build/agents-window/skills) | Discovers skills on startup and uses descriptions to judge relevance. File scopes can limit visibility. | Type `/` and pick the skill. |
| [Antigravity](https://antigravity.google/docs/build-plugins/#agent-skills) | Starts with names and descriptions, then loads the body when triggered. | `/skill-id` |
| [Oh My Pi 19.8.3](https://github.com/can1357/oh-my-pi/blob/v19.8.3/docs/skills.md#system-prompt-exposure) | Lists visible names and descriptions when a reader is available. The agent reads `skill://name`. | `/skill:name` when skill commands are enabled |
| [OpenCode V2](https://opencode.ai/docs/skills/#loading) | Lists the path-derived ID, display name and description for permitted, discoverable skills at each step. This adapter installs skill files under `.opencode/skills/`. | `@skill-id` or the model's `skill` tool by ID. [V1](https://opencode.ai/v1/docs/skills/#recognize-tool-description) advertises names and descriptions and loads by name. |
| [Portable Agent Skills](https://agentskills.io/specification#progressive-disclosure) | The reference design loads names and descriptions first, instructions on activation and supporting files as needed. | The consuming client defines invocation. |

## Check Codex discovery

Run these commands in a project where the skill is installed. Inspect the available skills section locally, since the full output may contain private project instructions.

```sh
codex debug prompt-input
codex debug prompt-input --disable omit_skill_descriptions
```

The second command opts into descriptions for one run. The [initial list budget](https://learn.chatgpt.com/docs/build-skills#context-budget-for-the-initial-skill-list) defaults to 2% of the context window, or 8,000 characters if the size is unknown. Codex can shorten descriptions and then omit entries. This budget only covers the list. The repository validator compares the bytes of every bundled skill file with its source.

Use the [skill picker](https://learn.chatgpt.com/docs/developer-commands#use-skills-with-skills) for interactive requests. In a plain-text script that needs a specific skill, use the name shown in the installed list. For example, use `$engineering-agent-orchestrator:coordinate-subagents` for the bundled skill or `$coordinate-subagents` for the standalone copy. [App Server clients](https://learn.chatgpt.com/docs/app-server#skills) can send a structured skill selection with the name and path.

## OpenAI package and directory limits

ChatGPT and Codex share a [public plugin directory](https://learn.chatgpt.com/docs/plugins). OpenAI distinguishes [package validation](https://developers.openai.com/plugins/deploy/submission-errors#listing-and-interface-errors) from [final directory submission](https://developers.openai.com/plugins/deploy/submission#listing-metadata). These are character limits for the plugin's `interface` in `.codex-plugin/plugin.json`.

| Field | Package | Public submission |
|---|---:|---:|
| `displayName` | 80 | 30 |
| `shortDescription` | 240 | 30 |
| `longDescription` | 4,000 | 4,000 |
| `developerName` | 120 | 80 |
| `defaultPrompt` | 512 per prompt | 128 per prompt, up to three |
| `capabilities` | 120 per label, up to 20 | 120 per label, up to 20 |

Use complete single-line titles and subtitles. The renderer preserves them as written. The canonical `description` supplies both the package summary and `longDescription`. This repository keeps the 1,024-character summary limit in the [package error reference](https://developers.openai.com/plugins/deploy/submission-errors#plugin-manifest-errors), which is stricter than the 4,000 in the [submission field table](https://developers.openai.com/plugins/deploy/submission#manifest-fields). Provide a separate `shortDescription` for long or multiline summaries. [Plugin starters](adding-a-plugin.md#2-add-the-canonical-manifest) come from `hosts.codex.defaultPrompt` and stay independent of skill order.

OpenAI's [skill package checks](https://developers.openai.com/plugins/deploy/submission-errors#skill-errors) limit `plugin-id:skill-id` to 64 characters including the colon. The repository validator checks every pair in native Codex packages. A local CLI 0.179.0 test loaded a 65-character pair, so local success alone cannot establish upload eligibility. Standalone skills follow the [Agent Skills limits](adding-a-skill.md#1-create-the-skill-directory). Their optional `agents/openai.yaml` has [separate UI and invocation settings](https://learn.chatgpt.com/docs/build-skills#optional-metadata).

The current plugins use titles and subtitles within 30 characters. Local validation covers package generation. Public review also checks the submission materials, skill scans and any MCP requirements.
