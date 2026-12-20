import os from "node:os";
import path from "node:path";
import { CliError } from "./errors.mjs";

export const ROLE_IDS = Object.freeze(["researcher", "engineer", "verifier"]);
export const HOST_CONFIG = Object.freeze({
  "claude-code": { directory: ".claude/agents", extension: ".md", userRoot: ({ home, env }) => path.resolve(env.CLAUDE_CONFIG_DIR || path.join(home, ".claude")) },
  codex: { directory: ".codex/agents", extension: ".toml", userRoot: ({ home, env }) => path.resolve(env.CODEX_HOME || path.join(home, ".codex")) },
  opencode: { directory: ".opencode/agents", extension: ".md", userRoot: ({ home, env }) => path.resolve(env.OPENCODE_CONFIG_DIR || path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "opencode")) },
  cursor: { directory: ".cursor/agents", extension: ".md", userRoot: ({ home }) => path.join(home, ".cursor") },
  "gemini-cli": { directory: ".gemini/agents", extension: ".md", userRoot: ({ home, env }) => path.join(path.resolve(env.GEMINI_CLI_HOME || home), ".gemini") },
  antigravity: { directory: ".agents/agents", extension: ".md", userRoot: ({ home }) => path.join(home, ".gemini", "config") },
  "oh-my-pi": { directory: ".omp/agents", extension: ".md", userRoot: ompAgentDir },
  devin: {
    directory: ".devin/agents",
    extension: ".md",
    userRoot: ({ home, env, platform }) => path.resolve(
      platform === "win32" ? env.APPDATA || path.join(home, "AppData", "Roaming") : env.XDG_CONFIG_HOME || path.join(home, ".config"),
      "devin",
    ),
  },
});

// Match Oh My Pi's normalizeProfileName and resolveActiveAgentDirOverride (packages/utils/src/dirs.ts).
function validOmpProfile(name) {
  return /^[a-z0-9][a-z0-9._-]{0,63}$/u.test(name) && !name.endsWith(".")
    && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/u.test(name);
}

function ompAgentDir({ home, env }) {
  const config = path.join(home, env.PI_CONFIG_DIR || ".omp");
  const legacy = env.PI_PROFILE?.trim();
  const profile = env.OMP_PROFILE?.trim() ?? legacy;
  if (profile && profile !== "default") {
    if (!validOmpProfile(profile)) throw new CliError(`Invalid OMP profile: ${JSON.stringify(profile)}`);
    return path.join(config, "profiles", profile, "agent");
  }

  // An explicit default can supersede a parent profile that exported its own agent directory.
  const override = env.PI_CODING_AGENT_DIR;
  const inherited = legacy && legacy !== "default" && validOmpProfile(legacy)
    && override === path.join(config, "profiles", legacy, "agent");
  return override && !inherited ? path.resolve(override) : path.join(config, "agent");
}

export function normalizeHome(env = process.env, platform = process.platform) {
  const value = platform === "win32"
    ? env.USERPROFILE || env.HOME || os.homedir()
    : env.HOME || env.USERPROFILE || os.homedir();
  if (typeof value !== "string" || !value.trim()) throw new CliError("Unable to determine the user home directory.");
  return path.resolve(value);
}

export function normalizeHost(host) {
  if (!Object.hasOwn(HOST_CONFIG, host)) throw new CliError(`--host must be one of: ${Object.keys(HOST_CONFIG).join(", ")}`);
  return host;
}

export function roleFileName(host, role) {
  normalizeHost(host);
  if (!ROLE_IDS.includes(role)) throw new CliError(`Unknown role: ${role}`);
  return `senior-engineering-workflow-${role}${HOST_CONFIG[host].extension}`;
}

export function roleAgentRoot(host, scope, project, env = process.env, platform = process.platform) {
  const target = HOST_CONFIG[normalizeHost(host)];
  if (scope === "project") return path.join(path.resolve(project), target.directory);
  if (scope !== "user") throw new CliError(`--scope must be user or project, received: ${scope}`);
  const home = normalizeHome(env, platform);
  return path.join(target.userRoot({ home, env, platform }), "agents");
}

export function packagedRolePath(host, role) {
  return `agents/${roleFileName(host, role)}`;
}
