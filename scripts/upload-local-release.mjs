import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const releaseRepository = "shay-wong/codex-panel";
const host = "github.com";
const env = { ...process.env };
delete env.TAURI_SIGNING_PRIVATE_KEY;
delete env.TAURI_SIGNING_PRIVATE_KEY_PATH;
delete env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
delete env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD_PATH;

export function gh(args, capture = false) {
  const result = spawnSync("gh", args, {
    env,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`gh ${args.slice(0, 2).join(" ")} failed (${result.signal ?? result.status})`);
  }
  return result.stdout;
}

export function releaseTagCommit(tag) {
  const ref = `refs/tags/${tag}`;
  const peeledRef = `${ref}^{}`;
  const result = spawnSync("git", [
    "ls-remote", `https://${host}/${releaseRepository}.git`, ref, peeledRef,
  ], { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Could not read the GitHub tag ${tag}`);
  const refs = new Map(result.stdout.trim().split("\n").map(line => {
    const [commit, ref] = line.split("\t");
    return [ref, commit];
  }));
  const commit = refs.get(peeledRef) ?? refs.get(ref);
  if (!/^[a-f0-9]{40}$/.test(commit ?? "")) throw new Error(`Push the release tag ${tag} before packaging`);
  return commit;
}

export function listForkReleases() {
  const pages = gh([
    "api", `repos/${releaseRepository}/releases?per_page=100`,
    "--hostname", host, "--paginate", "--slurp",
  ], true);
  return JSON.parse(pages).flat();
}

function findRelease(tag) {
  const matches = listForkReleases().filter(release => release.tag_name === tag);
  if (matches.length > 1) throw new Error(`Multiple GitHub Releases exist for ${tag}`);
  return matches[0];
}

async function localAsset(file) {
  const name = path.basename(file);
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk);
    size += chunk.length;
  }
  if (size === 0) throw new Error(`Release asset is empty (${name})`);
  return { file, name, size, digest: `sha256:${hash.digest("hex")}` };
}

function remainingAssets(release, expected) {
  const uploaded = new Set();
  const emptyUploads = [];
  for (const asset of release.assets) {
    const local = expected.get(asset.name);
    if (!local) throw new Error(`Unexpected GitHub Release asset (${asset.name})`);
    if (asset.state === "starter" && asset.size === 0) {
      emptyUploads.push(asset.id);
      continue;
    }
    if (asset.state !== "uploaded" || asset.size !== local.size || asset.digest !== local.digest) {
      throw new Error(`GitHub Release asset differs from the local file (${asset.name})`);
    }
    uploaded.add(asset.name);
  }
  const files = [...expected.values()].filter(asset => !uploaded.has(asset.name)).map(asset => asset.file);
  return { files, emptyUploads };
}

async function verifyUploadedDraft(tag, draft, expected, uploadError) {
  // The release list can lag behind creation or upload. Only repeat reads.
  let missing;
  for (const wait of [0, 1000, 2000, 4000, 8000, 15000]) {
    if (wait) {
      console.log(`Waiting for GitHub to show the draft and all assets for ${tag} (${wait / 1000}s)`);
      await delay(wait);
    }
    const current = findRelease(tag);
    if (!current) continue;
    const sameDraft = draft.id != null ? current.id === draft.id : current.html_url === draft.html_url;
    if (!sameDraft || !current.draft || current.prerelease) {
      throw new Error(`GitHub Release draft changed during upload (${tag})`);
    }
    missing = remainingAssets(current, expected).files;
    if (!missing.length) return current;
    if (uploadError) break;
  }
  if (!missing) throw new Error(`GitHub did not list the release draft for ${tag} after upload (${draft.html_url})`);
  throw new Error(`GitHub Release assets are missing (${missing.map(file => path.basename(file)).join(", ")})`, { cause: uploadError });
}

export async function uploadLocalRelease({ tag, commit, assets, notesPath, publish }) {
  const repo = ["--repo", `${host}/${releaseRepository}`];
  let draft = findRelease(tag);
  if (draft && !draft.draft) throw new Error(`GitHub Release ${tag} is already published`);
  if (draft?.prerelease) throw new Error(`Expected a release draft for ${tag}`);

  const files = await Promise.all(assets.map(localAsset));
  const expected = new Map(files.map(asset => [asset.name, asset]));
  if (expected.size !== 6 || files.length !== expected.size) {
    throw new Error("Expected six distinct assets for the GitHub Release");
  }
  if (releaseTagCommit(tag) !== commit) throw new Error(`GitHub tag changed during packaging (${tag})`);

  let uploadError;
  if (!draft) {
    // gh uploads via the URL returned by creation without rediscovering the draft by tag.
    const url = gh(["release", "create", tag, ...assets, ...repo, "--verify-tag", "--target", commit,
      "--draft", "--title", `Codex Panel ${tag}`, "--notes-file", notesPath], true).trim();
    draft = { html_url: url };
  } else {
    const pending = remainingAssets(draft, expected);
    for (const id of pending.emptyUploads) {
      gh(["api", "--hostname", host, "--method", "DELETE", `repos/${releaseRepository}/releases/assets/${id}`, "--silent"]);
    }
    if (pending.files.length > 0) {
      try {
        gh(["release", "upload", tag, ...repo, ...pending.files]);
      } catch (error) {
        uploadError = error;
      }
    }
  }

  const verified = await verifyUploadedDraft(tag, draft, expected, uploadError);
  if (!publish) return verified.html_url;

  if (releaseTagCommit(tag) !== commit) throw new Error(`GitHub tag changed during upload (${tag})`);
  const published = JSON.parse(gh(["api", "--hostname", host, "--method", "PATCH",
    `repos/${releaseRepository}/releases/${verified.id}`, "-F", "draft=false", "-f", "make_latest=true"], true));
  if (published.tag_name !== tag || published.draft !== false || published.prerelease || published.id !== verified.id
    || remainingAssets(published, expected).files.length > 0) {
    throw new Error(`Could not verify published GitHub Release ${tag}`);
  }
  return published.html_url;
}
