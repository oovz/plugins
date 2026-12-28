#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const input = process.argv[2];
if (!input) {
  console.error('Usage: inspect-extension.mjs <extension-directory-or-manifest.json>');
  process.exit(2);
}
function stripJsonComments(text) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      i += 2;
      while (i + 1 < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

const resolved = path.resolve(input);
const manifestPath = path.basename(resolved).toLowerCase() === 'manifest.json' ? resolved : path.join(resolved, 'manifest.json');
let manifest;
try {
  const raw = fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
  try {
    manifest = JSON.parse(raw);
  } catch {
    manifest = JSON.parse(stripJsonComments(raw));
  }
} catch (error) {
  console.error(`Cannot read manifest: ${manifestPath}`);
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

const action = manifest.action || manifest.browser_action || manifest.page_action || null;
const output = {
  directory: path.dirname(manifestPath),
  manifestPath,
  name: manifest.name || null,
  version: manifest.version || null,
  manifestVersion: manifest.manifest_version || null,
  action: action ? {
    configured: true,
    defaultPopup: action.default_popup || null,
    defaultTitle: action.default_title || null,
  } : { configured: false },
  sidePanel: manifest.side_panel ? {
    configured: true,
    defaultPath: manifest.side_panel.default_path || null,
  } : { configured: false },
  sidebar: manifest.sidebar_action ? {
    configured: true,
    defaultPanel: manifest.sidebar_action.default_panel || null,
  } : { configured: false },
  browserSpecificSettings: manifest.browser_specific_settings || manifest.applications || {},
  options: manifest.options_ui ? {
    configured: true,
    page: manifest.options_ui.page || null,
    openInTab: manifest.options_ui.open_in_tab ?? null,
  } : manifest.options_page ? {
    configured: true,
    page: manifest.options_page,
    openInTab: null,
  } : { configured: false },
  background: manifest.background ? {
    serviceWorker: manifest.background.service_worker || null,
    scripts: manifest.background.scripts || [],
    page: manifest.background.page || null,
    type: manifest.background.type || null,
    persistent: manifest.background.persistent ?? null,
    preferredEnvironment: manifest.background.preferred_environment ?? null,
  } : null,
  contentScripts: (manifest.content_scripts || []).map((entry) => ({
    matches: entry.matches || [],
    excludeMatches: entry.exclude_matches || [],
    js: entry.js || [],
    css: entry.css || [],
    runAt: entry.run_at || null,
    allFrames: entry.all_frames || false,
  })),
  permissions: manifest.permissions || [],
  hostPermissions: manifest.host_permissions || [],
  optionalPermissions: manifest.optional_permissions || [],
  optionalHostPermissions: manifest.optional_host_permissions || [],
  missingFiles: [],
  uncheckedFiles: [],
};

function checkEntry(reference) {
  try {
    const resource = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
    if (resource.startsWith('//') || /[:\\\0]/.test(resource)) return 'unchecked';
    const relative = path.posix.normalize(resource.replace(/^\//, ''));
    if (relative === '..' || relative.startsWith('../')) return 'unchecked';

    // Inspect each component without following links out of the unpacked build.
    let file = output.directory;
    let stat;
    for (const part of relative.split('/')) {
      file = path.join(file, part);
      stat = fs.lstatSync(file);
      if (stat.isSymbolicLink()) return 'unchecked';
    }
    return stat.isFile() ? 'present' : 'missing';
  } catch (error) {
    return error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 'missing' : 'unchecked';
  }
}

const entries = [
  output.background?.serviceWorker, output.background?.page, output.background?.scripts,
  output.action.defaultPopup, output.sidePanel.defaultPath, output.sidebar.defaultPanel,
  output.options.page, manifest.devtools_page,
  ...output.contentScripts.flatMap(({ js, css }) => [js, css]),
].flat();
for (const reference of new Set(entries)) {
  if (typeof reference !== 'string' || !reference) continue;
  const status = checkEntry(reference);
  if (status === 'missing') output.missingFiles.push(reference);
  if (status === 'unchecked') output.uncheckedFiles.push(reference);
}

console.log(JSON.stringify(output, null, 2));
