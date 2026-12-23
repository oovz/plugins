# Tauri v2 Desktop

Build, test, and ship Tauri v2 desktop apps on Windows, macOS, and Linux. This plugin bundles the `tauri-v2-desktop` skill.

## What it covers

- Secure Rust commands and JavaScript IPC with typed, validated boundaries.
- Capability and permission design for core APIs, official plugins, windows, and remote content.
- Desktop lifecycle guidance for windows, menus, tray items, sidecars, deep links, and local assets.
- Dependency and upgrade reviews that distinguish compatible release families from historical security floors.
- Risk-based testing across operating systems, architectures, webviews, packaged artifacts, installers, and updaters.
- Visual review using inspected screenshots, interaction tests, and accessibility checks.

## Install

Use plugin ID `tauri-v2-development` with the [installation steps for your host](../../README.md#install-plugins-and-skills). If you installed the previous plugin, [migrate the plugin ID](../../docs/migrating-ids.md). Standalone installs keep the skill ID `tauri-v2-desktop`.

## Scope

The skill runs directly in the supported coding harnesses. Installing it adds instructions; the application you work on still needs its own Tauri dependencies and platform tooling.

## Use

Select **Tauri v2 Desktop** in the plugin picker or describe the task, for example “Check why my Tauri v2 app's tray menu stops responding after I reopen the window.” For [explicit skill selection](../../docs/skill-discovery.md), choose `tauri-v2-desktop`.

Read only the reference needed for the task:

- [Security, capabilities, and IPC](../../skills/tauri-v2-desktop/references/security-and-ipc.md)
- [Versions and upgrades](../../skills/tauri-v2-desktop/references/versions-and-upgrades.md)
- [Desktop runtime and delivery](../../skills/tauri-v2-desktop/references/desktop-runtime-and-delivery.md)
- [Testing and visual validation](../../skills/tauri-v2-desktop/references/testing-and-visual-validation.md)

## Official sources

- [Tauri v2 documentation](https://v2.tauri.app/)
- [Calling Rust from the frontend](https://v2.tauri.app/develop/calling-rust/)
- [Capabilities](https://v2.tauri.app/security/capabilities/)
- [Tests](https://v2.tauri.app/develop/tests/)
- [Updating dependencies](https://v2.tauri.app/develop/updating-dependencies/)
- [Distribution](https://v2.tauri.app/distribute/)
- [Updater](https://v2.tauri.app/plugin/updater/)
