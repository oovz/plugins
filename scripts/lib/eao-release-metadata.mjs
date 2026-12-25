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
    return [];
  }
  if (!response.ok) throw new Error(`Cannot read ${identity.name} versions from npm (HTTP ${response.status}).`);
  const { name, versions } = await response.json();
  if (name !== identity.name || !versions || typeof versions !== "object" || Array.isArray(versions) || !Object.keys(versions).length) {
    throw new Error(`Invalid registry metadata for ${identity.name}.`);
  }
  return Object.keys(versions);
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

export function assertEaoPromotion(plan, viewResult) {
  const identity = cliIdentity(plan.tag);
  if (!identity || identity.version !== plan.version || prerelease(plan.version) !== null || plan.npmTag !== "latest") {
    throw new Error("Only the newest published stable EAO version may be promoted to npm latest.");
  }
  // npm 12 wraps even an exact-version npm view query in an array.
  const packages = Array.isArray(viewResult) ? viewResult : [viewResult];
  if (packages.length !== 1) throw new Error("Expected exactly one published package from npm view.");
  const [publishedPackage] = packages;
  if (!/^[a-f0-9]{40}$/u.test(plan.sourceCommit ?? "")
    || publishedPackage?.name !== identity.name
    || publishedPackage.version !== plan.version
    || publishedPackage.roleSourceVersion !== plan.version
    || publishedPackage.sourceCommit !== plan.sourceCommit) {
    throw new Error("Published npm package identity does not match the selected release tag.");
  }
  return `${identity.name}@${plan.version}`;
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
