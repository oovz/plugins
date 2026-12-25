import path from "node:path";

// agy loads either of these before the plugin root's plugin.json.
export const ANTIGRAVITY_SHADOW_MANIFESTS = Object.freeze([
  ".antigravity-plugin/plugin.json",
  ".gemini-plugin/plugin.json",
]);

export function legacyAntigravityPluginRoot(home, pluginId) {
  return path.join(path.resolve(home), ".gemini", "antigravity-cli", "plugins", pluginId);
}

export function antigravityPluginRoot(scope, project, home, pluginId) {
  const base = scope === "project"
    ? path.join(path.resolve(project), ".agents", "plugins")
    : path.join(path.resolve(home), ".gemini", "config", "plugins");
  return path.join(base, pluginId);
}
