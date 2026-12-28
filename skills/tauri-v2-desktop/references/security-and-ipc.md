# Security, capabilities, and IPC

Use this reference for application commands, core/plugin permissions, remote content, managed state, events, and channels.

## Distinguish the two command models

### Bundled local application content

Bundled local application content may invoke ordinary application commands registered with `tauri::Builder::invoke_handler` by default. Capability files chiefly control frontend access to Tauri core and plugin commands.

Use [`tauri_build::AppManifest::commands`](https://docs.rs/tauri-build/latest/tauri_build/struct.AppManifest.html#method.commands) in `build.rs` to generate permissions for application commands. Enabling the app ACL also affects existing local callers. Inventory all registered commands and grant the permissions each caller still needs.

### Remote origins (Tauri 2.11.1 and later)

[Tauri 2.11.1](https://v2.tauri.app/release/tauri/v2.11.1/) and later check remote IPC against the ACL even without an `AppManifest`. A remote origin needs an explicit, narrowly scoped remote capability before it can reach a custom command.

Regardless of the ACL model, Rust must authorize the action. A permitted caller can still supply malicious arguments.

## Commands and argument serialization

Keep command contracts small and typed:

```rust
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportRequest {
    project_id: String,
    destination: std::path::PathBuf,
}

#[tauri::command]
async fn export_project(
    request: ExportRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ExportResult, CommandError> {
    validate_export(&request, &state)?;
    perform_export(request, &state).await
}
```

Top-level argument casing follows `#[tauri::command(rename_all = "...")]`; nested structures follow Serde attributes. Register a command defined in another module by its defining path:

```rust
.invoke_handler(tauri::generate_handler![commands::export_project])
```

Tauri generates helper macros beside the command, which is why a re-exported or incorrectly qualified name can fail. Keep a single `invoke_handler` call because later calls replace earlier handlers.

Return stable serializable errors. Avoid leaking filesystem paths, tokens, SQL, stack traces, or internal topology to the frontend.

## Validate at the trust boundary

For every command and native event input, consider:

- length, numeric bounds, enum membership, and malformed Unicode;
- canonicalized paths and allowed roots, including symlink and traversal behavior;
- URL schemes, hosts, ports, redirect destinations, and credentials;
- current user/session authorization and ownership of referenced objects;
- replay, concurrency, duplicate submission, and cancellation;
- command arguments used by a shell or sidecar.

Never concatenate untrusted text into a shell command. Prefer a fixed executable and separately supplied, validated arguments. Use plugin scopes and capability validators as defense in depth, not as the only business authorization.

## Capabilities and remote content

Tauri discovers files under `src-tauri/capabilities/` unless `app.security.capabilities` explicitly selects a subset. Check platform filters (`linux`, `macOS`, `windows`) and any inline or runtime grants.

Before changing access, list the effective commands and scopes for each affected window and webview by platform and origin. Compare the result after the change using Tauri's [capability rules](https://v2.tauri.app/security/capabilities/).

- Matching capabilities merge. Adding a narrower grant leaves broader grants in place. Check wildcards, permission sets, plugin scopes and denials when calculating effective access.
- A matching [`windows` label](https://v2.tauri.app/reference/acl/capability/#windows) covers every webview in that window. To target a single webview, specify `webviews` and omit `windows`.
- On Linux, Tauri cannot distinguish an embedded iframe's IPC requests from the window's own requests. Keep untrusted frames out of privileged windows. Use a separate, minimally privileged window and review its [content security policy](https://v2.tauri.app/security/csp/).

### Local file access

With the [filesystem plugin](https://v2.tauri.app/plugin/file-system/#permission-table) initialized, map `readFile` to `fs:allow-read-file` and `readTextFile` to `fs:allow-read-text-file`. Grant only the operation and paths needed. For example, `src-tauri/capabilities/preferences.json` lets the local `settings` webview read one text file.

```json
{
  "identifier": "read-preferences",
  "webviews": ["settings"],
  "permissions": [{
    "identifier": "fs:allow-read-text-file",
    "allow": [{ "path": "$APPDATA/preferences.json" }]
  }]
}
```

### One remote command

Keep remote content out of privileged webviews. If a trusted remote service needs one command, use a dedicated webview and a narrow HTTPS origin. Account for redirects and navigation. Keep secrets out of injected scripts, URLs and events.

For an app with a registered `status` command that returns only public information, generate the command permissions in `src-tauri/build.rs`. Preserve any existing build attributes and command registrations.

```rust
fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&["status"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to build Tauri application");
}
```

In `src-tauri/capabilities/remote-status.json`, set `local` to `false` because it defaults to `true`. Replace the example origin and webview label with the exact trusted values.

```json
{
  "identifier": "remote-status",
  "webviews": ["service-status"],
  "local": false,
  "remote": { "urls": ["https://status.example.com"] },
  "permissions": ["allow-status"]
}
```

Validate against the project's generated schemas after dependency changes. Test an allowed call and verify rejection for a different origin, an unrelated webview, an ungranted command and an out-of-scope file as applicable.

## State, events, and channels

Managed state must be thread-safe for the access pattern. Prefer immutable configuration or a type whose synchronization is internal. With async code, do not retain a `std::sync::MutexGuard` across `.await`; copy the necessary value, release the guard, then await, or use an async mutex deliberately.

Use:

- commands for a bounded request and response;
- events for small notifications or multi-producer/multi-consumer communication where a response is not required; they are not designed for low-latency or high-throughput streaming;
- channels for fast, ordered progress, streams, or larger data flows.

Listeners need cleanup when a component unmounts or a window closes. Scope event names and targets; do not broadcast secrets. Apply limits and backpressure to untrusted or high-volume streams.

Official sources: [calling Rust](https://v2.tauri.app/develop/calling-rust/), [capabilities](https://v2.tauri.app/security/capabilities/), [state](https://v2.tauri.app/develop/state-management/), [events](https://v2.tauri.app/develop/calling-frontend/), and [channels](https://v2.tauri.app/develop/calling-frontend/#channels).
