import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { compare, prerelease } from "semver";
import { SEMVER_PATTERN } from "./marketplace.mjs";
import { gitOutput, previousReleaseTag, publishedReleases, releaseSource, renderReleaseNotes, versionFromTag } from "./release-metadata.mjs";

export const EAO_CLI_TAG_PREFIX = "eao-cli-v";
const OLD_CLI_PREFIX = "sew-cli-v";
const OLD_SHARED_PREFIX = "sew-v";

// Before the CLI and plugin tags split, only a matching npm archive identifies a CLI release.
function hasLegacyArchive(release) {
  const version = versionFromTag(release.tag_name, OLD_SHARED_PREFIX);
  return version !== null && (release.assets ?? []).some((asset) => asset.name === `oovz-sew-${version}.tgz`);
}

function cliIdentity(tag) {
  const version = versionFromTag(tag, EAO_CLI_TAG_PREFIX);
  if (version) return { version, name: "@oovz/eao", manifest: "tools/eao/package.json" };
  const legacy = versionFromTag(tag, OLD_CLI_PREFIX) ?? versionFromTag(tag, OLD_SHARED_PREFIX);
  if (legacy) return { version: legacy, name: "@oovz/sew", manifest: "tools/sew/package.json" };
  return null;
}

// An unversioned `npm view` can return no data when latest is missing, including during repair.
export async function npmVersionsForRelease(tag, releases, request = fetch) {
  const identity = cliIdentity(tag);
  if (!identity) throw new Error(`Invalid EAO CLI release tag: ${tag}`);
  const response = await request(`https://registry.npmjs.org/${identity.name.replace("/", "%2f")}`);
  if (response.status === 404 && identity.name === "@oovz/eao" && !publishedReleases(releases, EAO_CLI_TAG_PREFIX).length) {
    return {};
  }
  if (!response.ok) throw new Error(`Cannot read ${identity.name} versions from npm (HTTP ${response.status}).`);
  const { name, versions } = await response.json();
  if (name !== identity.name || !versions || typeof versions !== "object" || Array.isArray(versions) || !Object.keys(versions).length) {
    throw new Error(`Invalid registry metadata for ${identity.name}.`);
  }
  return versions;
}

export function planEaoRelease({ tag, releases, publishedVersions }) {
  if (!Array.isArray(releases) || !Array.isArray(publishedVersions)
    || publishedVersions.some((value) => typeof value !== "string" || !SEMVER_PATTERN.test(value))) {
    throw new Error("Release planning requires a GitHub release list and valid npm versions.");
  }
  const legacy = [
    ...publishedReleases(releases, OLD_CLI_PREFIX),
    ...publishedReleases(releases.filter(hasLegacyArchive), OLD_SHARED_PREFIX),
  ];
  const identity = cliIdentity(tag);
  if (!identity || (identity.name === "@oovz/sew" && !legacy.some((release) => release.tag === tag))) {
    throw new Error(`Invalid EAO CLI release tag: ${tag}`);
  }
  const { version } = identity;
  const isPrerelease = prerelease(version) !== null;
  const published = [...publishedReleases(releases, EAO_CLI_TAG_PREFIX), ...legacy];
  const newerNpmVersion = publishedVersions.some((candidate) => prerelease(candidate) === null && compare(candidate, version) > 0);
  const newerGitHubRelease = published.some((release) => !release.prerelease && compare(release.version, version) > 0);
  return {
    tag,
    version,
    previousTag: previousReleaseTag(published, version),
    npmTag: !isPrerelease && !newerNpmVersion ? "latest" : `release-${version}`,
    makeLatest: !isPrerelease && !newerGitHubRelease,
    prerelease: isPrerelease,
  };
}

function assertPublishedIdentity(plan, publishedPackage) {
  const identity = cliIdentity(plan.tag);
  if (!identity || identity.version !== plan.version || !/^[a-f0-9]{40}$/u.test(plan.sourceCommit ?? "")
    || publishedPackage?.name !== identity.name
    || publishedPackage.version !== plan.version
    || publishedPackage.roleSourceVersion !== plan.version
    || publishedPackage.sourceCommit !== plan.sourceCommit) {
    throw new Error("Published npm package identity does not match the selected release tag.");
  }
  return `${identity.name}@${plan.version}`;
}

export function assertEaoPromotion(plan, viewResult) {
  if (prerelease(plan.version) !== null || plan.npmTag !== "latest") {
    throw new Error("Only the newest published stable EAO version may be promoted to npm latest.");
  }
  // npm 12 wraps even an exact-version npm view query in an array.
  const packages = Array.isArray(viewResult) ? viewResult : [viewResult];
  if (packages.length !== 1) throw new Error("Expected exactly one published package from npm view.");
  return assertPublishedIdentity(plan, packages[0]);
}

export async function readEaoArtifacts(directory, version) {
  const files = await readdir(directory);
  const filename = `oovz-eao-${version}.tgz`;
  if (files.length !== 2 || !files.includes(filename) || !files.includes("SHA256SUMS.txt")) {
    throw new Error(`${directory} must contain only ${filename} and SHA256SUMS.txt.`);
  }
  const tarball = path.join(directory, filename);
  const checksum = path.join(directory, "SHA256SUMS.txt");
  const tarballBytes = await readFile(tarball);
  const digest = createHash("sha256").update(tarballBytes).digest("hex");
  const checksumBytes = await readFile(checksum);
  if (checksumBytes.toString("utf8") !== `${digest}  ${filename}\n`) throw new Error("SHA256SUMS.txt does not match the release tarball.");
  return { tarball, checksum, digest, tarballBytes, checksumBytes };
}

export function eaoPublicationAction(plan, versions, releases, candidate) {
  const matching = releases.filter((release) => release.tag_name === plan.tag);
  const [existing] = matching;
  if (matching.length > 1 || (existing && (existing.draft || !existing.published_at))) {
    throw new Error(`Review the existing GitHub draft or conflicting releases for ${plan.tag} before retrying.`);
  }
  if (!Object.hasOwn(versions, plan.version)) {
    if (existing) throw new Error(`GitHub already lists ${plan.tag} but npm has no corresponding version.`);
    return "publish";
  }

  const published = versions[plan.version];
  const name = assertPublishedIdentity(plan, published);
  const integrity = "sha512-" + createHash("sha512").update(candidate.tarballBytes).digest("base64");
  if (published.dist?.integrity !== integrity) {
    throw new Error(`Cannot verify that npm's ${name} is the tested tarball. Check the published integrity before retrying.`);
  }
  if (!existing) return "github-only";

  // The previous attempt may have completed before the runner received a response.
  const hasAsset = (file, hash) => existing.assets?.some((asset) =>
    asset.name === path.basename(file) && asset.state === "uploaded" && asset.digest === `sha256:${hash}`);
  if (existing.prerelease !== plan.prerelease || !hasAsset(candidate.tarball, candidate.digest)
    || !hasAsset(candidate.checksum, createHash("sha256").update(candidate.checksumBytes).digest("hex"))) {
    throw new Error(`Check the published GitHub Release for ${plan.tag}. Its status or assets cannot be verified.`);
  }
  return "complete";
}

export async function prepareEaoRelease({ root, tag, repository, releases, publishedVersions, sourceCommit }) {
  const plan = planEaoRelease({ tag, releases, publishedVersions });
  const target = await releaseSource(root, tag, sourceCommit);
  const identity = cliIdentity(tag);
  const manifest = JSON.parse(await gitOutput(root, "show", `${target}:${identity.manifest}`));
  if (manifest.name !== identity.name || manifest.version !== plan.version) {
    throw new Error(`Release tag ${tag} does not match its source package version ${manifest.version}.`);
  }
  const body = await renderReleaseNotes({ root, tag, repository, target, previousTag: plan.previousTag });
  return { plan: { ...plan, sourceCommit: target }, packageName: identity.name, body };
}
