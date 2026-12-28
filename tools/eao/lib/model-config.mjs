import { isDeepStrictEqual } from "node:util";
import { isAlias, parseDocument } from "yaml";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { CliError } from "./errors.mjs";
import { ROLE_IDS } from "./host-config.mjs";

const REASONING_FIELD = Object.freeze({
  "claude-code": "effort",
  codex: "model_reasoning_effort",
  opencode: "variant",
  "oh-my-pi": "thinking-level",
});
const CLAUDE_EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);
const OMP_THINKING_LEVELS = ["inherit", "off", "minimal", "low", "medium", "high", "xhigh", "max"];
const ANTIGRAVITY_MODELS = new Set(["inherit", "flash_lite", "flash", "pro"]);

function normalizeModel(host, model) {
  if (model !== undefined) {
    if (typeof model !== "string") throw new CliError("--model must be a non-empty single-line value.");
    model = model.trim();
    if (!model || /[\r\n\u0000-\u001f\u007f]/u.test(model)) throw new CliError("--model must be a non-empty single-line value.");
    if (host === "opencode" && model === "inherit") {
      throw new CliError("--model inherit is not supported for OpenCode. Use --reset to clear model and reasoning overrides.");
    }
    if (host === "opencode" && !/^[^\s/#]+(?:\/[^\s/#]+)+(?:#[^\s#]+)?$/u.test(model)) {
      throw new CliError(`OpenCode models must use provider/model or provider/model#variant syntax: ${model}`);
    }
    if (host === "antigravity" && !ANTIGRAVITY_MODELS.has(model)) {
      throw new CliError(`Antigravity model must be one of: ${[...ANTIGRAVITY_MODELS].join(", ")}.`);
    }
  }
  return model;
}

function normalizeReasoning(host, reasoning) {
  if (reasoning !== undefined) {
    if (typeof reasoning !== "string") throw new CliError("--reasoning must be a non-empty single-line value.");
    reasoning = reasoning.trim();
    if (!reasoning || /[\r\n\u0000-\u001f\u007f]/u.test(reasoning)) throw new CliError("--reasoning must be a non-empty single-line value.");
    if (!REASONING_FIELD[host]) throw new CliError(`${host} has no supported subagent reasoning field.`);
    if (host === "oh-my-pi" && reasoning !== "auto" && (reasoning.length < 2 || OMP_THINKING_LEVELS.filter((level) => level.startsWith(reasoning)).length !== 1)) {
      throw new CliError("Oh My Pi thinking-level must be inherit, off, minimal, low, medium, high, xhigh, max, an unambiguous prefix of at least two characters, or auto.");
    }
    if (host === "claude-code" && !CLAUDE_EFFORTS.has(reasoning)) {
      throw new CliError("Claude Code effort must be one of: low, medium, high, xhigh, max.");
    }
  }
  return reasoning;
}

function normalizeOverrideFields(host, { model, reasoning }) {
  model = normalizeModel(host, model);
  reasoning = normalizeReasoning(host, reasoning);
  return { ...(model !== undefined ? { model } : {}), ...(reasoning !== undefined ? { reasoning } : {}) };
}

function openCodeSelection({ model, reasoning }) {
  if (model === undefined) return { model, reasoning };
  const [baseModel, inlineVariant] = model.split("#", 2);
  return { model: baseModel, reasoning: inlineVariant ?? reasoning };
}

export function validateOverride(host, { model, reasoning }) {
  const selected = normalizeOverrideFields(host, { model, reasoning });
  if (model === undefined && reasoning !== undefined) throw new CliError("--reasoning requires --model.");
  if (host === "opencode") {
    const selection = openCodeSelection(selected);
    if (selected.reasoning !== undefined && selection.reasoning !== selected.reasoning) {
      throw new CliError("OpenCode's model variant conflicts with --reasoning. Supply one variant or make both values match.");
    }
    return selection;
  }
  return selected;
}

function validateStoredOverrides(host, model, reasoning) {
  if (model !== undefined && typeof model !== "string") throw new CliError(`${host} agent model must be a string.`);
  const field = REASONING_FIELD[host];
  if (reasoning !== undefined && typeof reasoning !== "string") throw new CliError(`${host} agent ${field} must be a string.`);
  const stored = normalizeOverrideFields(host, { model, reasoning });
  if (stored.model !== model) throw new CliError(`${host} agent model must not have leading or trailing whitespace.`);
  if (stored.reasoning !== reasoning) throw new CliError(`${host} agent ${field} must not have leading or trailing whitespace.`);
  return host === "opencode" ? openCodeSelection(stored) : stored;
}

function expectedAgentName(role) {
  if (!ROLE_IDS.includes(role)) throw new CliError(`Unknown role identity: ${role}`);
  return `engineering-agent-orchestrator-${role}`;
}

function requireText(host, field, value) {
  if (typeof value !== "string" || !value.trim()) throw new CliError(`${host} agent ${field} must be a non-empty string.`);
  return value;
}

function parseFrontmatter(host, content) {
  const source = String(content).replaceAll("\r\n", "\n");
  if (!source.startsWith("---\n")) throw new CliError(`The installed ${host} agent file has no YAML frontmatter.`);
  const close = source.indexOf("\n---\n", 4);
  if (close < 0) throw new CliError(`The installed ${host} agent file has unterminated YAML frontmatter.`);
  const body = source.slice(close + 5);
  if (!body.trim()) throw new CliError(`${host} agent prompt body is empty.`);
  const document = parseDocument(source.slice(4, close), { prettyErrors: false, maxAliasCount: 100, lineWidth: 0 });
  if (document.errors.length) throw new CliError(`The installed ${host} agent file has invalid YAML frontmatter: ${document.errors[0].message}`);
  let value;
  try { value = document.toJS(); }
  catch (error) { throw new CliError(`The installed ${host} agent file has invalid YAML frontmatter: ${error.message}`); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CliError(`The installed ${host} agent YAML frontmatter must be a mapping.`);
  return { value, body, document };
}

function parseRole(host, source) {
  if (host !== "codex") return parseFrontmatter(host, source);
  try { return { value: parseToml(String(source)) }; }
  catch (error) { throw new CliError(`Invalid Codex agent TOML: ${error.message}`); }
}

function roleSettings(host, value, expectedRole) {
  const agentName = expectedAgentName(expectedRole);
  const name = host === "opencode" && value.name === undefined ? agentName : value.name;
  if (requireText(host, "name", name) !== agentName) {
    throw new CliError(`${host} agent name must identify the expected role ${agentName}.`);
  }
  const field = REASONING_FIELD[host];
  const stored = validateStoredOverrides(host, value.model, field ? value[field] : undefined);
  return { name, model: stored.model, reasoning: stored.reasoning };
}

// Older packages may have different role metadata. Only the identity and
// selections need to be valid to carry them into a new role definition.
export function readInstalledSettings(host, source, role) {
  return roleSettings(host, parseRole(host, source).value, role);
}

export function readRoleConfiguration(host, content, expectedRole) {
  const { value } = parseRole(host, content);
  const settings = roleSettings(host, value, expectedRole);
  const description = requireText(host, "description", value.description);
  if (host === "codex") {
    requireText(host, "developer_instructions", value.developer_instructions);
    if (Object.hasOwn(value, "model_provider")) settings.hasProviderOverride = true;
  }
  if (host === "antigravity" && (value.mainAgent !== false || value.subagent !== true || value.commandExecutionPolicy !== "sandbox" || !Array.isArray(value.tools) || value.tools.some((tool) => typeof tool !== "string"))) {
    throw new CliError("Antigravity custom subagents must declare subagent metadata, sandbox policy, and a string tools list.");
  }
  if (host === "opencode" && value.mode !== "subagent") throw new CliError("OpenCode agents must declare mode: subagent.");
  return { ...settings, description };
}

// Only touch single-line settings. Parsing the result also protects nested keys,
// aliases and key-like text inside multiline strings from incidental edits.
function updateToml(source, changes, newline) {
  const expected = parseToml(source);
  for (const [key, value] of Object.entries(changes)) {
    if (expected[key] === value) continue;
    const line = value === undefined ? "" : stringifyToml({ [key]: value }).trimEnd();
    if (expected[key] === undefined) {
      source = line + newline + source;
    } else {
      const field = new RegExp(String.raw`^[ \t]*(?:${key}|"${key}"|'${key}')[ \t]*=[ \t]*(?:"(?:[^"\\\r\n]|\\.)*"|'[^'\r\n]*')([ \t]*(?:#.*)?)(\r?\n|$)`, "mu");
      source = source.replace(field, (_, comment, end) => {
        if (line) return line + comment + end;
        return comment.trim() ? comment.trimStart() + end : "";
      });
    }
    if (value === undefined) delete expected[key];
    else expected[key] = value;
  }
  if (!isDeepStrictEqual(parseToml(source), expected)) throw new CliError("Cannot safely update this TOML layout. Edit the model settings directly.", 1);
  return source;
}

function updateFrontmatter(host, source, changes, newline) {
  const { value, document, body } = parseFrontmatter(host, source);
  for (const [key, next] of Object.entries(changes)) {
    if (value[key] === next) continue;
    const node = document.get(key, true);
    if (isAlias(node) || node?.anchor) {
      throw new CliError(`Cannot safely update a YAML anchor or alias for ${key}. Edit this setting directly.`, 1);
    }
    if (next !== undefined) {
      document.set(key, next);
      value[key] = next;
    } else {
      const keyNode = document.contents.items.find((item) => item.key?.value === key)?.key;
      const notes = [keyNode?.commentBefore, keyNode?.comment, node?.commentBefore, node?.comment].filter(Boolean);
      if (notes.length) document.comment = [document.comment, ...notes].filter(Boolean).join("\n");
      document.delete(key);
      delete value[key];
    }
  }
  const updated = `---\n${document.toString({ lineWidth: 0 })}---\n${body}`.replaceAll("\n", newline);
  if (!isDeepStrictEqual(parseFrontmatter(host, updated).value, value)) {
    throw new CliError("Cannot safely update this YAML layout. Edit the model settings directly.", 1);
  }
  return updated;
}

export function applyRoleOverride(host, content, override) {
  const source = String(content);
  const { value: current } = parseRole(host, source);
  const field = REASONING_FIELD[host];
  const changes = {};
  if (override.reset) {
    changes.model = host === "antigravity" ? "inherit" : undefined;
    if (field) changes[field] = undefined;
  } else {
    const selected = host === "opencode" ? openCodeSelection(override) : override;
    if (selected.model !== undefined) {
      const omit = selected.model === "inherit" && ["codex", "oh-my-pi", "devin"].includes(host);
      changes.model = omit ? undefined : selected.model;
    }
    if (field && selected.reasoning !== undefined) changes[field] = selected.reasoning;
    else if (host === "opencode" && current.model?.includes("#")) {
      changes.variant = openCodeSelection(current).reasoning;
    }
  }
  return updateSettings(host, source, current, changes);
}

function updateSettings(host, source, current, changes) {
  if (Object.entries(changes).every(([key, value]) => current[key] === value)) return source;
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  return host === "codex" ? updateToml(source, changes, newline) : updateFrontmatter(host, source, changes, newline);
}

function roleWithoutOverrides(host, content) {
  const { value, body } = parseRole(host, content);
  delete value.model;
  if (REASONING_FIELD[host]) delete value[REASONING_FIELD[host]];
  return { value, body };
}

export function refreshRole(host, current, template, previous) {
  // Keep the original bytes if only formatting and supported settings differ.
  if (isDeepStrictEqual(roleWithoutOverrides(host, current), roleWithoutOverrides(host, template))) return current;
  const source = String(template);
  const { value: defaults } = parseRole(host, source);
  const changes = { model: previous.model };
  const field = REASONING_FIELD[host];
  if (field) changes[field] = previous.reasoning;
  return Buffer.from(updateSettings(host, source, defaults, changes));
}
