import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "extension-build-selection-"));
  const firefox = path.join(root, ".output", "firefox-mv2");
  const chrome = path.join(root, ".output", "chrome-mv3");
  await mkdir(firefox, { recursive: true });
  await mkdir(chrome, { recursive: true });
  await writeFile(path.join(firefox, "manifest.json"), JSON.stringify({ manifest_version: 2, name: "Firefox build", browser_specific_settings: { gecko: { id: "test@example.com" } } }));
  await writeFile(path.join(chrome, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "Chrome build", action: { default_title: "Test" }, background: { service_worker: "background.js" } }));
  await utimes(path.join(firefox, "manifest.json"), new Date("2026-09-09T12:00:00Z"), new Date("2026-09-09T12:00:00Z"));
  await utimes(path.join(chrome, "manifest.json"), new Date("2026-09-09T10:00:00Z"), new Date("2026-09-09T10:00:00Z"));
  return { root, firefox, chrome };
}

for (const script of [
  "skills/debug-live-webextensions/scripts/find-extension-build.mjs",
  "skills/wxt-extension-debug/scripts/find-extension-build.mjs",
]) {
  test(`${script} identifies MV2-only output as incompatible with current Chrome`, async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "extension-mv2-selection-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const outputDirectory = path.join(root, "dist");
    await mkdir(outputDirectory);
    await writeFile(path.join(outputDirectory, "manifest.json"), JSON.stringify({ manifest_version: 2, name: "Old Chrome build" }));

    const result = spawnSync(process.execPath, [path.join(ROOT, script), root], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.recommendation, "no-compatible-chrome-build");
    assert.equal(output.recommended.compatible, false);
    assert.equal(output.recommended.manifestVersion, 2);
  });

  test(`${script} prefers a compatible Chrome build over a newer Firefox build`, async (t) => {
    const { root, chrome } = await fixture();
    t.after(() => rm(root, { recursive: true, force: true }));
    const result = spawnSync(process.execPath, [path.join(ROOT, script), root], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.recommended.relativePath, path.relative(root, chrome).split(path.sep).join("/"));
    assert.equal(output.recommended.browser, "chrome");
    assert.equal(output.recommendation, "compatible-build");
    assert.equal(output.candidates.find((candidate) => candidate.browser === "firefox").compatible, false);
  });

  test(`${script} accepts compatible Chrome and Chromium output for Edge and prefers an Edge build`, async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "extension-edge-selection-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const build = async (name, overrides = {}) => {
      const directory = path.join(root, "dist", name);
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, "manifest.json"), JSON.stringify({ manifest_version: 3, name, ...overrides }));
    };
    const select = (...args) => {
      const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--browser", "edge", ...args], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };

    await build("chrome");
    await build("chromium");
    await build("chrome-mv2", { manifest_version: 2 });
    await build("chromium-page", { background: { scripts: ["background.js"] } });
    const fallback = select();
    assert.equal(fallback.recommendation, "compatible-build");
    assert.deepEqual(fallback.candidates.filter((item) => item.compatible).map((item) => item.name).sort(), ["chrome", "chromium"]);

    await build("edge");
    await utimes(path.join(root, "dist/edge/manifest.json"), 1, 1);
    assert.equal(select().recommended.name, "edge");
    const explicit = select("--output", "dist/chrome");
    assert.equal(explicit.recommended.name, "chrome");
    assert.equal(explicit.recommended.compatible, true);
  });

  test(`${script} selects the named target in mixed browser output`, async (t) => {
    const { root, chrome, firefox } = await fixture();
    t.after(() => rm(root, { recursive: true, force: true }));
    const edge = path.join(root, ".output", "edge-mv3");
    const safari = path.join(root, ".output", "safari-mv3");
    for (const [target, directory] of [["edge", edge], ["safari", safari]]) {
      await mkdir(directory);
      await writeFile(path.join(directory, "manifest.json"), JSON.stringify({ manifest_version: 3, name: target }));
    }
    for (const [target, directory] of [["chrome", chrome], ["edge", edge], ["firefox", firefox], ["safari", safari]]) {
      const args = target === "chrome" ? [] : ["--browser", target];
      const result = spawnSync(process.execPath, [path.join(ROOT, script), root, ...args], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      const output = JSON.parse(result.stdout);
      assert.equal(output.recommended.path, directory, `expected the ${target} build`);
      assert.equal(output.recommended.browser, target);
      assert.equal(output.recommended.compatible, true);
      if (target === "chrome") assert.equal(output.candidates.find((item) => item.browser === "edge").compatible, false);
    }
  });

  test(`${script} accepts a shared Firefox MV3 build with an event page, but rejects worker-only output`, async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "extension-firefox-background-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const manifestPath = path.join(root, "manifest.json");
    const manifest = {
      manifest_version: 3,
      name: "Shared extension",
      version: "1.0.0",
      background: { service_worker: "worker.js" },
    };
    const selectFirefox = () => {
      const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--browser", "firefox"], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };

    await writeFile(manifestPath, JSON.stringify(manifest));
    assert.equal(selectFirefox().recommendation, "no-compatible-firefox-build");

    manifest.background.scripts = ["background.js"];
    await writeFile(manifestPath, JSON.stringify(manifest));
    assert.equal(selectFirefox().recommendation, "compatible-build");
  });

  for (const metadataKey of ["browser_specific_settings", "applications"]) {
    test(`${script} accepts shared MV3 Chrome manifests with ${metadataKey}`, async (t) => {
      const { root, chrome } = await fixture();
      t.after(() => rm(root, { recursive: true, force: true }));
      await writeFile(path.join(chrome, "manifest.json"), JSON.stringify({
        manifest_version: 3,
        name: "Shared Chrome build",
        version: "1.0.0",
        [metadataKey]: { gecko: { id: "test@example.com" } },
      }));

      const result = spawnSync(process.execPath, [path.join(ROOT, script), root], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      const output = JSON.parse(result.stdout);
      assert.equal(output.recommendation, "compatible-build");
      assert.equal(output.recommended.relativePath, ".output/chrome-mv3");
      assert.equal(output.recommended.browser, "chrome");
      assert.equal(output.recommended.compatible, true);
    });
  }

  test(`${script} keeps an explicit Firefox MV3 target incompatible with Chrome`, async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "extension-firefox-mv3-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const firefox = path.join(root, ".output", "firefox-mv3");
    await mkdir(firefox, { recursive: true });
    await writeFile(path.join(firefox, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "Firefox build", version: "1.0.0" }));

    const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--output", ".output/firefox-mv3"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.recommendation, "explicit-output");
    assert.equal(output.recommended.browser, "firefox");
    assert.equal(output.recommended.compatible, false);
  });

  test(`${script} selects the requested directory over a newer nested extension`, async (t) => {
    const { root, chrome } = await fixture();
    t.after(() => rm(root, { recursive: true, force: true }));
    const nested = path.join(chrome, "fixtures");
    await mkdir(nested);
    await writeFile(path.join(nested, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "Nested extension", version: "1.0.0" }));
    await utimes(path.join(nested, "manifest.json"), new Date("2026-09-10T12:00:00Z"), new Date("2026-09-10T12:00:00Z"));

    const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--output", ".output/chrome-mv3"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.recommendation, "explicit-output");
    assert.equal(output.recommended.relativePath, ".output/chrome-mv3");
    assert.equal(output.recommended.name, "Chrome build");
    assert.equal(output.candidates.filter((candidate) => candidate.explicitlySelected).length, 1);
  });

  for (const manifestState of ["missing", "invalid"]) {
    test(`${script} rejects an explicit directory whose manifest is ${manifestState} despite a valid descendant`, async (t) => {
      const { root } = await fixture();
      t.after(() => rm(root, { recursive: true, force: true }));
      if (manifestState === "invalid") await writeFile(path.join(root, ".output", "manifest.json"), "{invalid");

      const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--output", ".output"], { encoding: "utf8" });
      assert.equal(result.status, 2, result.stderr);
      const output = JSON.parse(result.stdout);
      assert.equal(output.recommendation, "requested-output-not-found");
      assert.equal(output.recommended, null);
      assert.equal(output.requestedOutput, path.join(root, ".output"));
    });
  }

  test(`${script} honors an explicitly selected manifest file`, async (t) => {
    const { root, chrome } = await fixture();
    t.after(() => rm(root, { recursive: true, force: true }));
    const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--output", ".output/chrome-mv3/manifest.json"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.recommendation, "explicit-output");
    assert.equal(output.recommended.path, chrome);
    assert.equal(output.recommended.explicitlySelected, true);
  });

  test(`${script} honors an explicitly selected output directory`, async (t) => {
    const { root, firefox } = await fixture();
    t.after(() => rm(root, { recursive: true, force: true }));
    const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--output", path.relative(root, firefox)], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.recommended.relativePath, path.relative(root, firefox).split(path.sep).join("/"));
    assert.equal(output.recommendation, "explicit-output");
  });

  test(`${script} discovers an explicitly selected custom output root`, async (t) => {
    const { root } = await fixture();
    const custom = path.join(root, "artifacts", "custom-chrome");
    await mkdir(custom, { recursive: true });
    await writeFile(path.join(custom, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "Custom Chrome build" }));
    t.after(() => rm(root, { recursive: true, force: true }));
    const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--output", path.relative(root, custom)], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.recommended.relativePath, path.relative(root, custom).split(path.sep).join("/"));
    assert.equal(output.recommendation, "explicit-output");
  });

  test(`${script} fails closed when an explicit output is missing`, async (t) => {
    const { root } = await fixture();
    t.after(() => rm(root, { recursive: true, force: true }));
    const requested = path.join("artifacts", "does-not-exist");
    const result = spawnSync(process.execPath, [path.join(ROOT, script), root, "--output", requested], { encoding: "utf8" });
    assert.equal(result.status, 2);
    const output = JSON.parse(result.stdout);
    assert.equal(output.recommendation, "requested-output-not-found");
    assert.equal(output.recommended, null);
    assert.equal(output.requestedOutput, path.resolve(root, requested));
  });
}

for (const script of [
  "skills/debug-live-webextensions/scripts/inspect-extension.mjs",
  "skills/wxt-extension-debug/scripts/inspect-extension.mjs",
]) {
  function inspect(input) {
    const result = spawnSync(process.execPath, [path.join(ROOT, script), input], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }

  test(`${script} reports missing local entrypoints while preserving the manifest summary`, async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "extension-inspection-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(path.join(root, "pages"));
    await writeFile(path.join(root, "pages", "options page.html"), "");
    await writeFile(path.join(root, "available.js"), "");
    const file = path.join(root, "manifest.json");
    const permissions = ["https://example.org/*"];
    await writeFile(file, JSON.stringify({
      manifest_version: 3, name: "Incomplete", version: "1.0",
      background: { service_worker: "sw.js" },
      action: { default_popup: "pages/popup.html" },
      side_panel: { default_path: "side.html" },
      sidebar_action: { default_panel: "sidebar.html" },
      options_ui: { page: "/pages/options%20page.html?mode=full#tab" },
      content_scripts: [{ js: ["./available.js", "inject.js"], css: ["style.css"] }, { js: ["inject.js"] }],
      optional_host_permissions: permissions,
    }));

    const result = inspect(file);
    assert.deepEqual(result.optionalHostPermissions, permissions);
    assert.equal(result.background.serviceWorker, "sw.js");
    assert.deepEqual(result.missingFiles.sort(), ["inject.js", "pages/popup.html", "side.html", "sidebar.html", "style.css", "sw.js"]);
    assert.deepEqual(result.uncheckedFiles, []);
  });

  test(`${script} skips URLs, parent paths and linked directories while checking MV2 entries`, async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "extension-boundary-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const build = path.join(root, "build");
    const outside = path.join(root, "outside");
    await mkdir(build);
    await mkdir(outside);
    await symlink(outside, path.join(build, "linked"), process.platform === "win32" ? "junction" : "dir");
    const unchecked = ["../absent.js", "%2E%2E/outside/absent.js", "linked/absent.js", "https://example.org/remote.js"];
    await writeFile(path.join(build, "manifest.json"), JSON.stringify({
      manifest_version: 2, name: "Legacy", version: "1.0",
      background: { scripts: ["missing.js", ...unchecked] },
      browser_action: { default_popup: "popup.html" },
    }));

    const result = inspect(build);
    assert.deepEqual(result.missingFiles.sort(), ["missing.js", "popup.html"]);
    assert.deepEqual(result.uncheckedFiles.sort(), unchecked.sort());
  });
}
