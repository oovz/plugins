import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { assertEaoPromotion, eaoPublicationAction, npmVersionsForRelease, planEaoRelease, prepareEaoRelease, readEaoArtifacts } from "../scripts/lib/eao-release-metadata.mjs";

const execFileAsync = promisify(execFile);
const repository = "oovz/plugins";

function release(tag, overrides = {}) {
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    published_at: "2026-10-01T00:00:00Z",
    ...overrides,
  };
}

function legacyCliRelease(version) {
  return release(`sew-v${version}`, { assets: [{ name: `oovz-sew-${version}.tgz` }] });
}

async function git(root, ...args) {
  const { stdout } = await execFileAsync("git", [
    "-c", "core.hooksPath=", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false",
    ...args,
  ], { cwd: root, encoding: "utf8" });
  return stdout.trim();
}

async function repositoryFixture(t, packageId = "eao") {
  const root = await mkdtemp(path.join(os.tmpdir(), "eao-release-metadata-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await git(root, "init", "--initial-branch=main");
  await git(root, "config", "user.name", "EAO Release Test");
  await git(root, "config", "user.email", "eao-release-test@example.invalid");
  await mkdir(path.join(root, "tools", packageId), { recursive: true });
  let sequence = 0;
  return {
    root,
    async commit(version, subject) {
      sequence += 1;
      await writeFile(path.join(root, "tools", packageId, "package.json"), JSON.stringify({
        name: `@oovz/${packageId}`,
        version,
      }));
      await writeFile(path.join(root, "change.txt"), `${sequence}\n`);
      await git(root, "add", ".");
      await git(root, "commit", "-m", subject);
      return git(root, "rev-parse", "HEAD");
    },
  };
}

function assertCommitLinks(body, included, excluded = []) {
  for (const commit of included) {
    assert.ok(body.includes(`https://github.com/${repository}/commit/${commit}`),
      `release notes must link included commit ${commit}`);
  }
  for (const commit of excluded) {
    assert.ok(!body.includes(commit), `release notes must exclude commit ${commit}`);
  }
}

test("release planning orders semantic versions and ignores drafts and unrelated tags", () => {
  assert.deepEqual(planEaoRelease({
    tag: "eao-cli-v0.14.11",
    releases: [
      release("eao-cli-v0.14.9", { published_at: "2026-10-20T00:00:00Z" }),
      release("eao-cli-v0.14.10", { published_at: "2026-10-01T00:00:00Z" }),
      release("eao-cli-v0.14.11-rc.1", { prerelease: true }),
      release("eao-cli-v0.14.12-rc.1", { prerelease: true }),
      release("eao-cli-v0.14.12", { draft: true }),
      release("other-v99.0.0"),
      release("eao-cli-v01.14.10"),
    ],
    publishedVersions: ["0.14.9", "0.14.10", "0.14.12-rc.1"],
  }), {
    tag: "eao-cli-v0.14.11",
    version: "0.14.11",
    previousTag: "eao-cli-v0.14.10",
    npmTag: "latest",
    makeLatest: true,
    prerelease: false,
  });
});

test("late older releases cannot downgrade npm or GitHub latest", () => {
  assert.deepEqual(planEaoRelease({
    tag: "eao-cli-v0.14.9",
    releases: [release("eao-cli-v0.14.8"), release("eao-cli-v0.14.10")],
    publishedVersions: ["0.14.8", "0.14.10"],
  }), {
    tag: "eao-cli-v0.14.9",
    version: "0.14.9",
    previousTag: "eao-cli-v0.14.8",
    npmTag: "release-0.14.9",
    makeLatest: false,
    prerelease: false,
  });
});

test("npm and GitHub latest decisions use their own published versions", () => {
  const npmAhead = planEaoRelease({
    tag: "eao-cli-v1.2.0",
    releases: [release("eao-cli-v1.1.0")],
    publishedVersions: ["1.3.0"],
  });
  assert.equal(npmAhead.npmTag, "release-1.2.0");
  assert.equal(npmAhead.makeLatest, true);

  const githubAhead = planEaoRelease({
    tag: "eao-cli-v1.2.0",
    releases: [release("eao-cli-v1.1.0"), release("eao-cli-v1.3.0")],
    publishedVersions: ["1.1.0"],
  });
  assert.equal(githubAhead.npmTag, "latest");
  assert.equal(githubAhead.makeLatest, false);
});

test("prereleases use version-specific npm tags and never become latest", () => {
  assert.deepEqual(planEaoRelease({
    tag: "eao-cli-v1.2.0-rc.10",
    releases: [
      release("eao-cli-v1.1.0"),
      release("eao-cli-v1.2.0-rc.2", { prerelease: true }),
      release("eao-cli-v1.2.0-rc.9", { prerelease: true }),
      release("eao-cli-v1.2.0-rc.11", { prerelease: true }),
    ],
    publishedVersions: ["1.1.0", "1.2.0-rc.9"],
  }), {
    tag: "eao-cli-v1.2.0-rc.10",
    version: "1.2.0-rc.10",
    previousTag: "eao-cli-v1.2.0-rc.9",
    npmTag: "release-1.2.0-rc.10",
    makeLatest: false,
    prerelease: true,
  });
});

test("only the new CLI can start without an npm version history", async () => {
  const missing = async () => new Response(null, { status: 404 });
  const tag = "eao-cli-v0.16.0";
  assert.deepEqual(await npmVersionsForRelease(tag, [legacyCliRelease("0.14.4")], missing), {});
  await assert.rejects(npmVersionsForRelease(tag, [release("eao-cli-v0.15.0")], missing), /HTTP 404/);
  await assert.rejects(npmVersionsForRelease("sew-v0.14.4", [], missing), /HTTP 404/);
  await assert.rejects(npmVersionsForRelease(tag, [], async () => new Response(null, { status: 401 })), /HTTP 401/);
  await assert.rejects(npmVersionsForRelease(tag, [], async () => Response.json({ name: "@oovz/sew", versions: { "1.0.0": {} } })), /Invalid registry/);
});

test("release planning sees prereleases and later stable versions without a latest tag", async () => {
  const tag = "eao-cli-v0.16.0";
  const lookup = (versions) => npmVersionsForRelease(tag, [], async (url) => {
    assert.equal(decodeURIComponent(new URL(url).pathname), "/@oovz/eao");
    return Response.json({ name: "@oovz/eao", versions, "dist-tags": { next: "0.17.0-rc.1" } });
  });
  const prereleases = { "0.17.0-rc.1": {} };
  const initial = await lookup(prereleases);
  assert.deepEqual(initial, prereleases);
  assert.equal(planEaoRelease({ tag, releases: [], publishedVersions: Object.keys(initial) }).npmTag, "latest");
  const publishedVersions = Object.keys(await lookup({ ...prereleases, "0.17.0": {} }));
  assert.equal(planEaoRelease({ tag, releases: [], publishedVersions }).npmTag, "release-0.16.0");
});

async function publicationFixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "eao-publication-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const version = "1.2.0-rc.1";
  const tag = `eao-cli-v${version}`;
  const sourceCommit = "a".repeat(40);
  const plan = { ...planEaoRelease({ tag, releases: [], publishedVersions: [version, "1.3.0"] }), sourceCommit };
  const filename = `oovz-eao-${version}.tgz`;
  const bytes = Buffer.from("tested tarball bytes");
  const sha256 = (content) => createHash("sha256").update(content).digest("hex");
  const checksum = `${sha256(bytes)}  ${filename}\n`;
  await writeFile(path.join(directory, filename), bytes);
  await writeFile(path.join(directory, "SHA256SUMS.txt"), checksum);
  const candidate = await readEaoArtifacts(directory, version);
  const published = {
    name: "@oovz/eao", version, sourceCommit, roleSourceVersion: version,
    dist: { integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64") },
  };
  const github = release(tag, { prerelease: true, assets: [
    { name: filename, state: "uploaded", digest: `sha256:${sha256(bytes)}` },
    { name: "SHA256SUMS.txt", state: "uploaded", digest: `sha256:${sha256(checksum)}` },
  ] });
  return { plan, candidate, published, github, directory };
}

test("a retry resumes at GitHub only for the same tested npm package, even for a prerelease", async (t) => {
  const { plan, candidate, published } = await publicationFixture(t);
  const versions = await npmVersionsForRelease(plan.tag, [], async () =>
    Response.json({ name: published.name, versions: { [plan.version]: published, "1.3.0": {} } }));
  assert.equal(eaoPublicationAction(plan, {}, [], candidate), "publish");
  assert.equal(eaoPublicationAction(plan, versions, [], candidate), "github-only");
  for (const mismatch of [
    null, { ...published, name: "@oovz/sew" }, { ...published, version: "1.2.0" },
    { ...published, roleSourceVersion: "1.2.0" }, { ...published, sourceCommit: "b".repeat(40) },
    { ...published, dist: {} }, { ...published, dist: { integrity: "sha512-YQ==" } },
  ]) {
    assert.throws(() => eaoPublicationAction(plan, { [plan.version]: mismatch }, [], candidate), /identity|integrity/u);
  }
});

test("completed releases skip both writes, while drafts and inconsistent assets require review", async (t) => {
  const { plan, candidate, published, github } = await publicationFixture(t);
  const versions = { [plan.version]: published };
  assert.equal(eaoPublicationAction(plan, versions, [github], candidate), "complete");
  assert.throws(() => eaoPublicationAction(plan, {}, [github], candidate), /npm/u);
  for (const record of [
    { ...github, draft: true, published_at: null }, { ...github, prerelease: false },
    { ...github, assets: [github.assets[0]] },
    { ...github, assets: [{ ...github.assets[0], digest: "sha256:invalid" }, github.assets[1]] },
  ]) {
    assert.throws(() => eaoPublicationAction(plan, versions, [record], candidate), /GitHub/u);
  }
});

test("publication rejects a downloaded candidate whose checksum no longer matches", async (t) => {
  const { directory, plan, candidate } = await publicationFixture(t);
  await writeFile(candidate.tarball, "different bytes");
  await assert.rejects(readEaoArtifacts(directory, plan.version), /SHA256SUMS/u);
});

test("the first release has no previous tag", () => {
  assert.equal(planEaoRelease({
    tag: "eao-cli-v1.0.0",
    releases: [release("other-v0.9.0"), release("eao-cli-v0.9.0", { draft: true })],
    publishedVersions: [],
  }).previousTag, null);
});

test("EAO plugin releases cannot set the CLI release baseline or prevent its latest marker", () => {
  const plan = planEaoRelease({
    tag: "eao-cli-v0.15.0",
    releases: [
      legacyCliRelease("0.14.4"),
      release("sew-v0.14.5"),
      release("eao-v0.14.6", { assets: [{ name: "oovz-eao-0.14.6.tgz" }] }),
      release("eao-v0.15.1"),
    ],
    publishedVersions: ["0.14.4"],
  });
  assert.equal(plan.previousTag, "sew-v0.14.4");
  assert.equal(plan.makeLatest, true);
  assert.equal(plan.npmTag, "latest");
});

test("promotion verifies the published package against the newest stable tag", () => {
  const plan = {
    ...planEaoRelease({ tag: "eao-cli-v0.14.3", releases: [], publishedVersions: ["0.14.2", "0.14.3"] }),
    sourceCommit: "a".repeat(40),
  };
  const published = { name: "@oovz/eao", version: "0.14.3", roleSourceVersion: "0.14.3", sourceCommit: plan.sourceCommit };
  assert.equal(assertEaoPromotion(plan, published), "@oovz/eao@0.14.3");
  assert.equal(assertEaoPromotion(plan, [published]), "@oovz/eao@0.14.3");
  for (const ambiguous of [[], [published, published]]) {
    assert.throws(() => assertEaoPromotion(plan, ambiguous), /exactly one/u);
  }
  for (const mismatch of [
    { name: "@oovz/sew" }, { version: "0.14.2" },
    { roleSourceVersion: "0.14.2" }, { sourceCommit: "b".repeat(40) },
  ]) {
    assert.throws(() => assertEaoPromotion(plan, { ...published, ...mismatch }), /identity/u);
    assert.throws(() => assertEaoPromotion(plan, [{ ...published, ...mismatch }]), /identity/u);
  }
});

test("promotion refuses an older version or prerelease even when its package identity matches", () => {
  for (const version of ["0.14.2", "0.15.0-rc.1"]) {
    const plan = {
      ...planEaoRelease({ tag: `eao-cli-v${version}`, releases: [], publishedVersions: ["0.14.3", version] }),
      sourceCommit: "a".repeat(40),
    };
    const published = { name: "@oovz/eao", version, roleSourceVersion: version, sourceCommit: plan.sourceCommit };
    assert.throws(() => assertEaoPromotion(plan, published), /newest published stable/u);
  }
});

test("npm latest repair accepts legacy CLI releases with matching assets and refuses plugin tags", () => {
  const tag = "sew-v0.14.4";
  const publishedVersions = ["0.14.4"];
  const plan = {
    ...planEaoRelease({ tag, releases: [legacyCliRelease("0.14.4")], publishedVersions }),
    sourceCommit: "a".repeat(40),
  };
  const published = { name: "@oovz/sew", version: "0.14.4", roleSourceVersion: "0.14.4", sourceCommit: plan.sourceCommit };
  assert.equal(assertEaoPromotion(plan, published), "@oovz/sew@0.14.4");
  assert.throws(() => assertEaoPromotion(plan, { ...published, name: "@oovz/eao" }), /identity/u);
  const plugin = release(tag, { assets: [{ name: "oovz-sew-0.14.3.tgz" }] });
  assert.throws(() => planEaoRelease({ tag, releases: [plugin], publishedVersions }), /Invalid EAO CLI release tag/u);
  assert.throws(() => planEaoRelease({ tag: "eao-v0.14.4", releases: [release("eao-v0.14.4")], publishedVersions }), /Invalid EAO CLI release tag/u);
});

test("published pre-rename CLI tags use their original source directory and package for repair", async (t) => {
  const fixture = await repositoryFixture(t, "sew");
  const sourceCommit = await fixture.commit("0.15.0", "old CLI");
  const tag = "sew-cli-v0.15.0";
  await git(fixture.root, "tag", tag);
  const options = { root: fixture.root, tag, repository, sourceCommit, publishedVersions: ["0.15.0"] };
  await assert.rejects(prepareEaoRelease({ ...options, releases: [] }), /Invalid EAO CLI release tag/u);
  const { plan, packageName } = await prepareEaoRelease({ ...options, releases: [release(tag), release("eao-cli-v0.16.0")] });
  assert.equal(packageName, "@oovz/sew");
  assert.equal(plan.makeLatest, false);
  assert.equal(assertEaoPromotion(plan, {
    name: "@oovz/sew", version: "0.15.0", roleSourceVersion: "0.15.0", sourceCommit,
  }), "@oovz/sew@0.15.0");
});

test("release targets require a strict eao-cli-v semantic version", () => {
  for (const tag of [
    "v1.2.3", "eao-cli-v1.2", "eao-cli-v01.2.3", "eao-cli-v1.2.3-01",
    "eao-cli-v1.2.3-", "eao-cli-v1.2.3+", "eao-cli-v1.2.3\n", "eao-cli-v1.2.3/extra",
  ]) {
    assert.throws(() => planEaoRelease({ tag, releases: [], publishedVersions: [] }),
      { name: "Error" }, `must reject invalid release target ${JSON.stringify(tag)}`);
  }
});

test("release notes list every commit after the previous release through the tagged source", async (t) => {
  const fixture = await repositoryFixture(t);
  const initial = await fixture.commit("0.14.8", "initial source");
  const previous = await fixture.commit("0.14.9", "previous release");
  await git(fixture.root, "tag", "sew-v0.14.9");
  const ordinary = await fixture.commit("0.14.9", "fix: ordinary commit without a pull request");
  const target = await fixture.commit("0.14.10", "fix: handle [edge] *cases* <script>");
  await git(fixture.root, "tag", "-a", "eao-cli-v0.14.10", "-m", "release target");
  const later = await fixture.commit("0.14.11", "later unreleased change");
  await writeFile(path.join(fixture.root, "tools", "eao", "package.json"),
    JSON.stringify({ name: "@oovz/eao", version: "0.14.12" }));

  const { plan, body } = await prepareEaoRelease({
    root: fixture.root,
    tag: "eao-cli-v0.14.10",
    repository,
    releases: [legacyCliRelease("0.14.9")],
    publishedVersions: ["0.14.9"],
    sourceCommit: target,
  });

  assert.equal(plan.sourceCommit, target);
  assert.equal(plan.previousTag, "sew-v0.14.9");
  assertCommitLinks(body, [ordinary, target], [initial, previous, later]);
  assert.ok(body.includes("ordinary commit without a pull request"));
  assert.ok(!body.includes("later unreleased change"));
  assert.ok(!body.includes("[edge] *cases* <script>"), "commit subjects must not inject Markdown or HTML");
  assert.match(body, /\\\[edge\\\]/u);
  assert.match(body, /\\\*cases\\\*/u);
  assert.ok(!body.includes("<script>"), "commit subjects must escape raw HTML");
});

test("first-release notes include the real history through the target", async (t) => {
  const fixture = await repositoryFixture(t);
  const initial = await fixture.commit("0.1.0", "initial implementation");
  const target = await fixture.commit("0.1.0", "prepare first release");
  await git(fixture.root, "tag", "eao-cli-v0.1.0");
  const later = await fixture.commit("0.2.0", "future work");

  const { plan, body } = await prepareEaoRelease({
    root: fixture.root, tag: "eao-cli-v0.1.0", repository,
    releases: [], publishedVersions: [],
  });

  assert.equal(plan.previousTag, null);
  assert.equal(plan.sourceCommit, target);
  assertCommitLinks(body, [initial, target], [later]);
  assert.ok(body.includes("initial implementation"));
  assert.ok(body.includes("prepare first release"));
});

test("release notes support a previous release on divergent history", async (t) => {
  const fixture = await repositoryFixture(t);
  const base = await fixture.commit("0.14.8", "shared source");
  await git(fixture.root, "checkout", "-b", "maintenance");
  const maintenance = await fixture.commit("0.14.9", "maintenance release only");
  await git(fixture.root, "tag", "eao-cli-v0.14.9");
  await git(fixture.root, "checkout", "main");
  const target = await fixture.commit("0.14.10", "main release only");
  await git(fixture.root, "tag", "eao-cli-v0.14.10");

  const { plan, body } = await prepareEaoRelease({
    root: fixture.root, tag: "eao-cli-v0.14.10", repository,
    releases: [release("eao-cli-v0.14.9")], publishedVersions: ["0.14.9"],
  });

  assert.equal(plan.previousTag, "eao-cli-v0.14.9");
  assertCommitLinks(body, [target], [base, maintenance]);
  assert.ok(body.includes("main release only"));
});

test("release preparation rejects a tag whose committed package version disagrees", async (t) => {
  const fixture = await repositoryFixture(t);
  await fixture.commit("0.14.9", "wrong version at tag");
  await git(fixture.root, "tag", "eao-cli-v0.14.10");
  await fixture.commit("0.14.10", "matching working history cannot repair the tag");

  await assert.rejects(prepareEaoRelease({
    root: fixture.root, tag: "eao-cli-v0.14.10", repository,
    releases: [], publishedVersions: [],
  }), /version|match/iu);
});

test("release preparation rejects a requested source commit different from the tag", async (t) => {
  const fixture = await repositoryFixture(t);
  const wrongSource = await fixture.commit("0.14.9", "earlier source");
  await fixture.commit("0.14.10", "tagged release source");
  await git(fixture.root, "tag", "eao-cli-v0.14.10");

  await assert.rejects(prepareEaoRelease({
    root: fixture.root, tag: "eao-cli-v0.14.10", repository,
    releases: [], publishedVersions: [], sourceCommit: wrongSource,
  }), /source|commit|match/iu);
});
