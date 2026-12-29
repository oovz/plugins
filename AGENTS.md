# Repository architecture and working guide

This repository distributes Agent Skills, host-specific plugin bundles, and the `@oovz/eao` role-configuration CLI. Use this guide to locate the source of a behavior, understand the design constraints, and choose appropriate validation. Keep `AGENTS.md` outside distribution payloads.

## Products and boundaries

- **Skills** are self-contained instruction packages under `skills/`. Each has canonical `SKILL.md` frontmatter, its own license, and any references, scripts, or assets needed to perform its task. A skill can be distributed alone or included in a plugin.
- **Plugins** select cataloged skills and add roles, commands, host metadata, or MCP configuration. Host renderers produce the native layouts consumed by plugin managers or the generic installer.
- **EAO CLI** installs Researcher, Engineer, and Verifier role files and configures model/reasoning fields. Its `doctor` command inspects local role configuration. Native harnesses own plugin installation, marketplace state, and model execution.

The EAO skill and CLI are separate installations. Updating CLI role files does not update the main agent's skill. The primary agent owns workflow transitions and integration; specialists perform their assigned work, run their own tools, and return results.

## Source map

| Location | Responsibility |
|---|---|
| `marketplace.json` | Catalog IDs, marketplace identity, and registered skills/plugins. |
| `skills/<skill-id>/` | Canonical portable instructions and supporting resources. |
| `plugins/<plugin-id>/manifest.json` | Plugin version, component references, host support, and agent capabilities. |
| `plugins/<plugin-id>/agents/` and `evals/` | Role prompts, workflow reference contracts, and manual scenarios. |
| `schemas/` | Catalog, plugin, and installation-ownership schemas. |
| `scripts/lib/marketplace.mjs` | Catalog loading, source discovery, and component validation. |
| `scripts/lib/hosts.mjs` | Native manifests, role frontmatter, component layouts, and host capability mappings. |
| `scripts/generate.mjs` and `scripts/validate.mjs` | Generation, drift detection, and canonical/native format validation. |
| `scripts/install.mjs` and `scripts/lib/managed-files.mjs` | Generic plugin/skill installation, ownership records, collision checks, and file transactions. |
| `scripts/lib/files.mjs` | Contained, atomic writes for generated files and trees. |
| `tools/eao/lib/` | CLI commands, host paths, role schemas, and model/reasoning updates. |
| `scripts/build-eao-package.mjs` and `scripts/finalize-eao-package.mjs` | Publishable CLI staging and runtime dependencies. |
| `scripts/pack-eao.mjs`, `scripts/check-eao-release.mjs`, and `scripts/smoke-eao-release.mjs` | Archive creation, release identity checks, and installed-package smoke tests. |
| `scripts/prepare-eao-release.mjs`, `scripts/check-eao-promotion.mjs`, and `scripts/lib/eao-release-metadata.mjs` | Tagged-source notes and version/identity checks for publication or promotion. |
| `test/` and `.github/workflows/` | Automated checks and CI/release execution. |

## Generation and packaging

The source flow is:

```text
marketplace.json + skills/ + plugins/
  -> validation -> host renderers
       -> generate: adapters/<host>/<plugin-id>/ + marketplace catalogs
       -> build: dist/<host>/<plugin-id>/
            -> release-build/eao/package/ CLI and role payloads
            -> release-build/eao/artifacts/ npm archive and checksum
```

`generate` refreshes committed projections; `build` creates native bundles under `dist/`. The EAO builder selects the three role definitions from those bundles and stages them with the CLI. `tools/eao` remains a private source workspace; staging creates the publishable package manifest.

Commit canonical changes with their affected adapters and catalogs: `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`, `.cursor-plugin/marketplace.json`, and `.omp-plugin/marketplace.json`. Edit sources or renderers, then regenerate; generated edits are overwritten and drift checking rejects inconsistencies. `dist/` and `release-build/` are reproducible, ignored outputs.

Run generation from the repository root:

```sh
npm run generate -- --plugin <plugin-id>
npm run generate -- --all
```

Use the plugin-specific command for a contained change and `--all` for shared skills, renderers, or changes spanning plugins. Standalone-only skills need no plugin generation.

## Design decisions and invariants

- Author each skill once and reference its catalog ID from consuming plugins. Keep skill and plugin IDs stable because installers and host discovery use them.
- Put native schema differences in renderers and explicit host metadata. Validate against the supported host contract as well as generated-output consistency. Reject unsupported capability combinations or state their supported boundary.
- Keep supporting skill resources self-contained and discoverable through conditional references. Each skill and plugin carries the license needed for independent distribution.
- Use the existing `yaml`, `smol-toml`, and Ajv dependencies for YAML, TOML, and JSON Schema. Dependency changes need evidence from the affected parser or contract.
- Preserve source/target containment, symlink safeguards, ownership checks, and file-collision handling at the boundaries that require them.
- The generic installer protects managed files with ownership records and transactions. EAO instead preflights its three role files and writes them sequentially under a single-writer contract. An EAO write failure can leave a partial update; recovery is to correct the reported issue and rerun. Keep these failure models separate.
- Repeat EAO installation preserves valid model/reasoning-only overrides. `--force` restores packaged defaults for the three role targets. Other host configuration remains outside that operation.
- Model and reasoning validation checks local syntax and schemas. The harness decides availability and effective precedence when it executes a role. Configuration validity is distinct from observed model execution.
- Preserve release artifact identity: the archive checked and smoked is the archive published. Source SHA, role digest, version alignment, and checksum checks support that guarantee.

## Working on changes

Use the Engineering Agent Orchestrator skill (`coordinate-subagents`) when available, choosing the lightest sufficient route. Start with the accepted outcome, applicable instructions, and existing changes. Keep related implementation and immediate validation together; delegate when independent evidence or parallel ownership materially helps.

Read [adding a skill](docs/adding-a-skill.md) or [adding a plugin](docs/adding-a-plugin.md) when changing component structure or host metadata. Identify consuming plugins and targets before editing a shared source. Preserve active contracts and unrelated work; make routine reversible decisions within scope.

Write documentation where it helps someone understand or change the relevant behavior. Explain architecture, decisions, setup, usage, migration, and troubleshooting where needed, and link to the authoritative location instead of repeating it. Preserve command syntax, compatibility limits, and meaningful safety constraints when editing prose. Use direct instructions and load detailed skill references only for the branches that need them.

Keep obsolete files out of active paths after a replacement is complete. Retain migration steps that still serve supported installations. Publication and release-tag pushes need authorization from the request or accepted plan; reuse authority already given.

## Testing and verification

Follow the [OpenAI testing and verification guidance](https://developers.openai.com/api/docs/guides/latest-model#gpt-6-astra-testing-and-verification): choose meaningful checks for the changed behavior and complete required gates. Once those pass, broaden or repeat checks only for a subsequent change, failure, or unresolved concern. Reuse evidence for an unchanged candidate; rewriting a commit message alone does not require another test run.

Test observable outcomes and reachable failures at the lowest effective layer. Add a decisive regression for a defect when feasible. Use integration checks for real process, persistence, security, filesystem, or host boundaries. Reuse adequate coverage and identify the evidence gap before adding a test. Review prose and checked-in settings directly. Do not add tests that merely pin wording or copied settings. Exercise configuration through its supported consumer and observable effects; exact assertions need an independently established parser, protocol, serialization, generated-artifact, or program-output contract. Retain valid checks for file writes, refused writes, and data preservation. Test selection alone does not authorize deleting reference contracts.

| Change | Relevant checks |
|---|---|
| Documentation prose | Inspect accuracy, paths, links/anchors, commands, and `git diff --check`. |
| Distributed skill or role instructions | Regenerate affected projections; run `npm run verify` once for the integrated candidate. Use a representative behavioral trial when a changed decision rule warrants it. |
| Plugin metadata, schema, or host renderer | Regenerate affected output and run `npm run verify`; inspect native manifests, paths, licenses, and executable modes. |
| Extension helper | Run `node --test test/extension-build-selection.test.mjs`, then check regenerated consumers. |
| Generic installer/filesystem behavior | Run the affected installer and managed-file tests in disposable projects/homes; use `npm run verify` for shared changes. |
| EAO runtime/configuration | Run `npm run test:eao`; broaden to `npm run verify` when shared contracts or packaging are affected. |
| Package or release candidate | Verify the repository, then pack and smoke the actual archive using the commands below. |

Node.js 22 or later is required. Use `npm ci` for initial setup or dependency changes. `npm run verify` combines canonical validation, generated drift checks, tests, and native distribution builds. `npm test` and `npm run test:eao` stage EAO through their pretest hooks; before directly running a staged CLI test with `node --test`, run `npm run bundle:eao`.

The reference contract in `plugins/engineering-agent-orchestrator/evals/workflow-contract.yaml` records workflow ownership, role boundaries, and invariants. Keep it aligned with the skill and role instructions through review. The linked scenarios in `workflow-routing.yaml` are inputs for manual agent trials. Evaluate observed decisions and outcomes; neither file requires exact-wording or fixed-configuration tests. For comparisons, hold the task revision, model, host, permissions, and tools constant, and record limitations.

Report exact checks and observed results. Distinguish pre-existing/environmental failures, unrun checks, configuration checks, native execution, and release acceptance. Stop when the requested outcome has sufficient evidence.

## CI and release details

[validate.yml](.github/workflows/validate.yml) calls [validate-reusable.yml](.github/workflows/validate-reusable.yml) on pushes to `main` and on pull requests. Other branches run through the pull request event to avoid duplicate checks. Release tags trigger the same matrix through the release workflows. The matrix runs `npm ci` and `npm run verify` on Linux and Windows with Node 22 and 26. Node 22 uses its bundled npm. Node 26 uses the [release npm version](.github/actions/setup-npm/action.yml).

[Validate macOS](.github/workflows/validate-macos.yml) runs weekly and on manual dispatch with Node 26. It verifies the repository, packs the EAO CLI, and smoke-tests that archive independently of pull requests and releases. Local checks and unpushed commits do not establish hosted CI results.

Before distributing changed content, bump each affected plugin version, update displayed versions, and regenerate its projections. Shared skills affect every plugin that bundles them. Keep the EAO plugin and `tools/eao/package.json` versions equal, including the lockfile; the root tooling version is independent.

Plugin/skill updates use committed adapters and native bundles. Grok Build's Agents Window uses the Cursor adapter and marketplace. Keep the canonical `cursor` ID for existing paths and installation records.

### Release tags

| Product | Tag format | Publication |
|---|---|---|
| Browser Extension Debugger | `bed-v<version>` | GitHub Release |
| Tauri v2 Desktop | `tauri-v<version>` | GitHub Release |
| Engineering Agent Orchestrator plugin | `eao-v<version>` | GitHub Release |
| `@oovz/eao` CLI | `eao-cli-v<version>` | npm and GitHub Release |

For an authorized release, tag the commit containing the matching manifest version and release workflow. Push tags individually. To release Browser Extension Debugger version `0.1.0` from the current commit, run these commands.

```sh
git tag -a bed-v0.1.0 -m "Browser Extension Debugger 0.1.0"
git push origin bed-v0.1.0
```

[release-plugin.yml](.github/workflows/release-plugin.yml) checks the tagged manifest version and publishes a GitHub Release. Notes cover the plugin, its bundled skills, and generated adapters since the highest lower published version of the same plugin. Stable releases use a stable baseline. Plugin releases include GitHub’s source archives and link to installation instructions at the tagged revision. The EAO CLI workflow owns npm publication and the repository-wide Latest marker.

When adding a plugin release prefix, update the tag filter in [release-plugin.yml](.github/workflows/release-plugin.yml) and the prefix map in [prepare-plugin-release.mjs](scripts/prepare-plugin-release.mjs).

### EAO CLI publication

Use `eao-cli-v<version>` for new CLI releases. Reserve `eao-v<version>` for the plugin. Published `sew-cli-v<version>` releases and `sew-v<version>` releases with a matching `oovz-sew-<version>.tgz` asset belong to the CLI history. Preserve their tags and assets. Latest repair for those tags uses the original `@oovz/sew` package and the manifest in `tools/sew` at the tagged revision.

```sh
npm run pack:eao
node scripts/smoke-eao-release.mjs release-build/eao/artifacts
```

`pack:eao` stages the CLI and creates one archive plus `SHA256SUMS.txt`. The smoke runner installs that archive in disposable directories and exercises every packaged host configuration.

[release-eao.yml](.github/workflows/release-eao.yml) validates the repository, builds a candidate with the tagged source SHA, checks its identity, and smoke-tests that same archive on Linux and Windows with Node 22 and 26. The publish job verifies its downloaded checksum, publishes with npm provenance, and attaches the archive and checksum to the GitHub release.

EAO publication and manual promotion jobs share one queue. Only a missing registry package before the first EAO CLI release can start with an empty npm history. Within that queue, release planning reads published GitHub releases and npm versions. Only the newest stable version in each service is eligible for its latest marker; older and prerelease npm publications use `release-<version>` tags. Notes list commits from the highest lower published GitHub release to the tagged source, excluding prereleases as the baseline for stable releases. Tag identity and the package version at that commit must agree. Preserve published tags and package bytes when repairing notes or latest markers.

To repair npm's latest marker, manually dispatch `release-eao.yml` with `release_tag` set to the existing newest stable tag. This mode verifies the registry package's version and source against the tag and uses OIDC to update the marker without republishing. It shares the publication queue and requires the npm trusted publisher's **Allow npm dist-tag** permission.

Before the first EAO release, confirm that `@oovz/eao` exists and is ready for trusted publishing. Arrange any required initial publication with the package owner under separate release authorization. The registry lookup can handle missing history but cannot establish trust or create the package.

Manually verify the npm trusted publisher only when setting it up or changing the package name, GitHub owner or repository, workflow filename, deployment environment, or allowed OIDC actions. For EAO, the binding is `@oovz/eao` to `oovz/plugins` and `release-eao.yml`. Set an environment only if the workflow names one. For routine releases and promotions with unchanged settings, use GitHub Actions OIDC directly. No local npm login or account review is required.

For publication, use a clean source commit and an unpublished matching version. Check hosted CI before pushing the release tag, then verify the release workflow and published artifacts. Plugin releases and the EAO build, release, and promotion jobs use Node 26 with the same npm version as the Node 26 validation jobs. Keep `id-token: write` confined to the release and promotion jobs.
