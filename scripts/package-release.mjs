import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";
import { waitForReleaseFollowUp, waitForWindowsArtifact } from "./package-release-actions.mjs";
import { releaseMetadata, windowsReleaseMetadata } from "./release-metadata.mjs";
import { runTauri } from "./run-tauri.mjs";
import { gh, listForkReleases, releaseRepository, releaseTagCommit, uploadLocalRelease } from "./upload-local-release.mjs";
import { verifyUpdaterSignature } from "./verify-updater-signature.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const repo = `github.com/${releaseRepository}`;
const repositoryUrl = `https://${repo}.git`;
const target = "universal-apple-darwin";
const mainRef = "refs/heads/main";
const localPackaging = "Codex-Panel-Packaging: local";
const forkTag = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-fork$/;
const versionSyncFiles = new Set([
  "CHANGELOG.md", "package.json", "package-lock.json", "runtime/Cargo.toml", "runtime/Cargo.lock",
  "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json",
]);
const usage = [
  "npm run package  # push the release commit and tag, build both platforms, and publish on GitHub",
  "npm run package -- <X.Y.Z-fork>  # run the same release with a specified version",
  "npm run package -- <X.Y.Z-fork> --windows-run <actions-run-id> [--publish]",
  "npm run package -- <X.Y.Z-fork> --windows-installer <signed-exe> --build-number <number> [--publish]",
  "npm run package -- <X.Y.Z-fork> --upload-only <package-directory> [--publish]",
  "",
  "The version may start with v.",
].join("\n");

const env = { ...process.env };
delete env.TAURI_SIGNING_PRIVATE_KEY;
delete env.TAURI_SIGNING_PRIVATE_KEY_PATH;
delete env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
delete env.GITHUB_ENV;

function run(command, args, { cwd = root, env: childEnv = env, capture = false } = {}) {
  const result = spawnSync(command, args, { cwd, env: childEnv, encoding: "utf8",
    stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"] });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed (${result.signal ?? result.status})`);
  return result.stdout?.trim();
}

function git(...args) {
  return run("git", args, { capture: true });
}

function newestForkTag(tags) {
  return tags.filter(tag => forkTag.test(tag)).sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
}

function versionSyncSource(commit) {
  const [parent, subject] = git("show", "-s", "--format=%P%n%s", commit).split("\n");
  const tag = /^chore: (?:sync published version |同步已发布版本 )(\S+) \[skip ci\]$/.exec(subject)?.[1];
  if (!tag || !forkTag.test(tag) || !/^[a-f0-9]{40}$/.test(parent)) return;
  const files = git("diff", "--name-only", "-z", parent, commit).split("\0").filter(Boolean);
  if (files.length && files.every(file => versionSyncFiles.has(file))) return { tag, commit: parent };
}

function tagUsesLocalPackaging(ref) {
  return git("for-each-ref", "--format=%(objecttype) %(trailers:key=Codex-Panel-Packaging,valueonly)", ref) === "tag local";
}

function automaticSource(releases, requestedTag) {
  const commit = git("rev-parse", "HEAD^{commit}");
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  const remoteRefs = new Map(git("ls-remote", repositoryUrl, "refs/tags/v*-fork", "refs/tags/v*-fork^{}")
    .split("\n").filter(Boolean).map(line => {
      const [sha, ref] = line.split("\t");
      return [ref, sha];
    }));
  const stable = releases.filter(release => !release.draft && !release.prerelease);
  const synced = versionSyncSource(commit);
  const published = stable.find(release => {
    if (requestedTag && release.tag_name !== requestedTag) return false;
    const ref = `refs/tags/${release.tag_name}`;
    const releasedCommit = remoteRefs.get(ref + "^{}") ?? remoteRefs.get(ref);
    return forkTag.test(release.tag_name) && (releasedCommit === commit
      || (synced?.tag === release.tag_name && releasedCommit === synced.commit));
  });
  if (published) {
    const tag = published.tag_name;
    const ref = `refs/tags/${tag}`;
    const releasedCommit = remoteRefs.get(ref + "^{}") ?? remoteRefs.get(ref);
    return { tag, commit: releasedCommit, branch, published, localTag: tagUsesLocalPackaging(ref) };
  }

  const localTags = git("tag", "--sort=-version:refname", "--list", "v*-fork").split("\n");
  const latestRelease = newestForkTag(stable.map(release => release.tag_name));
  if (requestedTag && latestRelease && newestForkTag([latestRelease, requestedTag]) === latestRelease) {
    throw new Error(`The requested version ${requestedTag} must be higher than the latest published version ${latestRelease}`);
  }
  const tagsAtCommit = git("tag", "--points-at", commit, "--sort=-version:refname", "--list", "v*-fork").split("\n");
  const releaseAlreadyStarted = tagsAtCommit.find(tag => {
    if (!forkTag.test(tag) || (requestedTag && tag !== requestedTag)) return false;
    if (latestRelease && newestForkTag([latestRelease, tag]) !== tag) return false;
    const ref = `refs/tags/${tag}`;
    return tagUsesLocalPackaging(ref) && (!remoteRefs.has(ref) || remoteRefs.get(ref) === git("rev-parse", ref));
  });
  const remoteTags = [...remoteRefs.keys()].filter(ref => ref.startsWith("refs/tags/")).map(ref => ref.slice("refs/tags/".length));
  const knownTags = [...remoteTags, ...localTags, ...releases.map(release => release.tag_name)];
  if (requestedTag && !releaseAlreadyStarted && knownTags.includes(requestedTag)) {
    throw new Error(`Release tag ${requestedTag} is already in use`);
  }
  const latestTag = newestForkTag(knownTags) ?? "v0.0.0-fork";
  const tag = releaseAlreadyStarted ?? requestedTag ?? latestTag.replace(/\d+(?=-fork$)/, patch => String(BigInt(patch) + 1n));
  return { tag, commit, branch, localTag: Boolean(releaseAlreadyStarted), remoteTag: remoteRefs.has(`refs/tags/${tag}`) };
}

function pushReleaseSource({ tag, commit, localTag, remoteTag }) {
  const ref = `refs/tags/${tag}`;
  const workflow = git("show", `${commit}:.github/workflows/release-macos.yml`);
  if (!workflow.includes("Codex-Panel-Packaging") || !workflow.includes("release-follow-up.yml")) {
    throw new Error("The release commit must include the Windows-only packaging mode and the release follow-up workflow");
  }
  git("cat-file", "-e", `${commit}:.github/workflows/release-follow-up.yml`);
  git("fetch", "--no-tags", repositoryUrl, mainRef);
  const remoteMain = git("rev-parse", "FETCH_HEAD");
  const canAdvanceMain = git("merge-base", remoteMain, commit) === remoteMain;
  if (!canAdvanceMain && !(remoteTag && git("merge-base", remoteMain, commit) === commit)) {
    throw new Error(`The release commit cannot fast-forward ${releaseRepository}/main. Integrate the latest main and rerun npm run package.`);
  }
  console.log(`Release ${tag} from ${commit.slice(0, 12)}`);
  if (!localTag) run("git", ["tag", "-a", tag, commit, "-m", `Codex Panel ${tag}`, "-m", localPackaging]);
  if (!remoteTag || (canAdvanceMain && remoteMain !== commit)) {
    const refs = canAdvanceMain && remoteMain !== commit ? [`${commit}:${mainRef}`, `${ref}:${ref}`] : [`${ref}:${ref}`];
    run("git", ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
      "push", "--atomic", "--no-follow-tags", repositoryUrl, ...refs]);
  }
  if (releaseTagCommit(tag) !== commit) throw new Error(`GitHub tag ${tag} does not match the release commit`);
}

async function finishRelease({ tag, commit, branch }) {
  const result = await waitForReleaseFollowUp(tag, commit);
  console.log(`Version sync: ${result.sync}. Telegram steps: personal ${result.personal}, channel ${result.channel}. ${result.url}`);
  if (result.sync !== "success") throw new Error(`Release ${tag} is public. Version sync: ${result.sync}. See ${result.url}`);

  if (branch === "HEAD" || git("rev-parse", "--abbrev-ref", "HEAD") !== branch
    || git("rev-parse", "HEAD") !== commit || git("status", "--porcelain")) return;
  git("fetch", "--no-tags", repositoryUrl, mainRef);
  const remoteMain = git("rev-parse", "FETCH_HEAD");
  const synced = versionSyncSource(remoteMain);
  if (synced?.tag === tag && synced.commit === commit) run("git", ["merge", "--ff-only", remoteMain]);
}

function savedPackage(root, tag, commit) {
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(`${tag}-`)) continue;
    const directory = path.join(root, entry.name);
    const sourceFile = path.join(directory, "release-source.json");
    if (existsSync(sourceFile)) {
      const source = JSON.parse(readFileSync(sourceFile, "utf8"));
      if (source.tag === tag && source.commit === commit) return directory;
    }
  }
}

function updaterSigningEnvironment() {
  const envKey = process.env.TAURI_SIGNING_PRIVATE_KEY?.trim();
  const envKeyPath = process.env.TAURI_SIGNING_PRIVATE_KEY_PATH;
  const envFile = path.join(root, ".env");
  const config = !envKey && !envKeyPath && existsSync(envFile)
    ? parseEnv(readFileSync(envFile, "utf8"))
    : {};
  const configKeyPath = config.TAURI_SIGNING_PRIVATE_KEY_PATH;
  const keyPath = envKeyPath || (configKeyPath && path.resolve(root, configKeyPath));
  const privateKey = envKey || (keyPath && readFileSync(keyPath, "utf8").trim());
  if (!privateKey) {
    throw new Error("Set TAURI_SIGNING_PRIVATE_KEY or TAURI_SIGNING_PRIVATE_KEY_PATH in the environment, or set TAURI_SIGNING_PRIVATE_KEY_PATH in the repository .env");
  }

  const passwordPath = config.TAURI_SIGNING_PRIVATE_KEY_PASSWORD_PATH;
  const password = process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? (passwordPath
    ? readFileSync(path.resolve(root, passwordPath), "utf8").replace(/\r?\n$/, "")
    : "");
  return { TAURI_SIGNING_PRIVATE_KEY: privateKey, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password };
}

function prepareRustToolchain() {
  const [toolchain] = run("rustup", ["show", "active-toolchain"], { capture: true }).split(/\s+/, 1);
  const cargo = run("rustup", ["which", "--toolchain", toolchain, "cargo"], { capture: true });
  run("rustup", ["target", "add", "--toolchain", toolchain, "aarch64-apple-darwin", "x86_64-apple-darwin"]);
  // Tauri and the resource builder both resolve Cargo through PATH.
  return { RUSTUP_TOOLCHAIN: toolchain, PATH: [path.dirname(cargo), env.PATH].join(path.delimiter) };
}

function script(checkout, filename, args, extraEnv = {}) {
  run(process.execPath, [path.join(checkout, "scripts", filename), ...args], {
    cwd: checkout,
    env: { ...env, ...extraEnv },
  });
}

function windowsSource({ values, tag, commit, output, installer }) {
  if (values["windows-run"]) {
    const id = values["windows-run"];
    if (!/^[1-9]\d*$/.test(id)) throw new Error("Expected a numeric Windows Actions run ID");
    const runInfo = JSON.parse(gh(["api", "--hostname", "github.com", `repos/${releaseRepository}/actions/runs/${id}`], true));
    if (runInfo.path !== ".github/workflows/release-macos.yml" || runInfo.event !== "push"
      || runInfo.head_repository?.full_name !== releaseRepository || runInfo.head_branch !== tag
      || runInfo.head_sha !== commit) {
      throw new Error(`Windows artifact must be from the release run for ${tag} at ${commit}`);
    }
    gh(["run", "download", id, "--repo", repo, "--name", `windows-release-${commit}`, "--dir", output]);
    return String(runInfo.run_number);
  }

  const file = path.resolve(values["windows-installer"]);
  copyFileSync(file, installer);
  copyFileSync(`${file}.sig`, `${installer}.sig`);
  return values["build-number"];
}

async function verifyWindowsInstaller(installer, version, publicKey, signature) {
  const comment = await verifyUpdaterSignature({ publicKey, artifactPath: installer, signature });
  const originalName = `Codex Panel_${version}_x64-setup.exe`;
  if (!comment.endsWith(`\tfile:${originalName}`) && !comment.endsWith(`\tfile:${path.basename(installer)}`)) {
    throw new Error(`The Windows updater signature does not identify an installer for ${version}`);
  }
}

async function preparePackage({ values, tag, commit, mac, windows, output, releases, publicKey, signingEnvironment, rustEnvironment }) {
  const installer = path.join(output, windows.archive);
  const buildNumber = windowsSource({ values, tag, commit, output, installer });
  if (!/^[1-9]\d*$/.test(buildNumber ?? "")) throw new Error("Expected a positive release build number");
  await verifyWindowsInstaller(installer, mac.version, publicKey, readFileSync(`${installer}.sig`, "utf8"));

  const scratch = mkdtempSync(path.join(os.tmpdir(), "codex-panel-package-"));
  try {
    const checkout = path.join(scratch, "source");
    run("git", ["clone", "--no-checkout", "--reference-if-able", root, "--dissociate", repositoryUrl, checkout]);
    const checkedCommit = run("git", ["rev-parse", `refs/tags/${tag}^{commit}`], { cwd: checkout, capture: true });
    if (checkedCommit !== commit) throw new Error(`GitHub tag changed during checkout (${tag})`);
    run("git", ["merge-base", "--is-ancestor", commit, "origin/main"], { cwd: checkout });
    run("git", ["checkout", "--detach", commit], { cwd: checkout });

    const npmCli = process.env.npm_execpath;
    if (!npmCli) throw new Error("Run this script with npm run package");
    const npm = (args, npmEnv) => run(process.execPath, [npmCli, ...args], { cwd: checkout, env: npmEnv });
    npm(["ci", "--include=dev"], env);
    const notes = path.join(output, "release-notes.md");
    script(checkout, "prepare-fork-release.mjs", [tag, notes], {
      CODEX_PANEL_PUBLISHED_RELEASE_TAGS: releases
        .filter(release => !release.draft && !release.prerelease)
        .map(release => release.tag_name).join("\n"),
    });

    const buildEnv = {
      ...env,
      ...rustEnvironment,
      CI: "true",
      CODEX_PANEL_CODESIGN_IDENTITY: "-",
      CODEX_PANEL_UPDATER_PUBLIC_KEY: publicKey,
      CODEX_PANEL_BUILD_NUMBER: buildNumber,
    };
    delete buildEnv.CARGO_TARGET_DIR;
    npm(["run", "app:prepare", "--", "--target", target], buildEnv);
    const status = runTauri(["build", "--target", target, "--bundles", "app", "--no-sign", "--ci",
      "--config", '{"bundle":{"createUpdaterArtifacts":false}}'], buildEnv, checkout);
    if (status !== 0) throw new Error(`Tauri build failed (${status})`);

    const dmgContents = path.join(scratch, "dmg");
    mkdirSync(dmgContents);
    const app = path.join(dmgContents, "Codex Panel.app");
    run("/usr/bin/ditto", [path.join(checkout, "src-tauri/target", target, "release/bundle/macos/Codex Panel.app"), app]);
    script(checkout, "sign-macos-app.mjs", [app], buildEnv);
    script(checkout, "verify-packaged-taskctl.mjs", [app]);
    script(checkout, "create-macos-updater.mjs", [app, output, tag], {
      ...buildEnv,
      ...signingEnvironment,
    });
    symlinkSync("/Applications", path.join(dmgContents, "Applications"));
    run("/usr/bin/hdiutil", ["create", "-volname", "Codex Panel", "-srcfolder", dmgContents,
      "-format", "UDZO", path.join(output, mac.assetNames[0])]);
    script(checkout, "merge-windows-updater.mjs", [path.join(output, "latest.json"), installer, tag], {
      CODEX_PANEL_UPDATER_PUBLIC_KEY: publicKey,
    });
    const description = "\nmacOS 通用版支持 Apple Silicon 与 Intel，使用临时签名，未经 Apple 公证。\n\n"
      + "macOS 与 Windows 更新包均使用 Codex Panel 更新密钥签名。\n\n"
      + `[更新日志](https://${repo}/blob/${tag}/CHANGELOG.md)\n`;
    writeFileSync(notes, description, { flag: "a" });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function verifyPackage({ output, mac, windows, publicKey }) {
  const manifest = JSON.parse(readFileSync(path.join(output, "latest.json"), "utf8"));
  const windowsPlatforms = [windows.platform, `${windows.platform}-nsis`];
  if (manifest.version !== mac.version || Object.keys(manifest.platforms).length !== mac.platforms.length + windowsPlatforms.length) {
    throw new Error("latest.json does not match the release version and platforms");
  }
  for (const [metadata, platforms] of [[mac, mac.platforms], [windows, windowsPlatforms]]) {
    const artifactPath = path.join(output, metadata.archive);
    const signature = readFileSync(`${artifactPath}.sig`, "utf8").trim();
    if (metadata === windows) {
      await verifyWindowsInstaller(artifactPath, mac.version, publicKey, signature);
    } else {
      const comment = await verifyUpdaterSignature({ publicKey, artifactPath, signature });
      if (!comment.endsWith(`\tfile:${mac.archive}`)) throw new Error("The macOS updater signature is for a different archive");
    }
    for (const platform of platforms) {
      const entry = manifest.platforms[platform];
      if (entry?.signature !== signature || entry?.url !== metadata.url) {
        throw new Error(`latest.json does not match the signed asset for ${platform}`);
      }
    }
  }
  run("/usr/bin/hdiutil", ["verify", path.join(output, mac.assetNames[0])]);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      "windows-run": { type: "string" },
      "windows-installer": { type: "string" },
      "build-number": { type: "string" },
      "upload-only": { type: "string" },
      publish: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const sources = [values["windows-run"], values["windows-installer"], values["upload-only"]].filter(Boolean);
  const automatic = positionals.length <= 1 && Object.keys(values).length === 0;
  if (!automatic && (positionals.length !== 1 || sources.length !== 1
    || Boolean(values["build-number"]) !== Boolean(values["windows-installer"]))) throw new Error(usage);
  const [requestedVersion] = positionals;
  const requestedTag = requestedVersion === undefined ? undefined : `v${requestedVersion.replace(/^v/, "")}`;
  if (requestedTag !== undefined && !forkTag.test(requestedTag)) throw new Error("Expected a release version in the form X.Y.Z-fork with an optional v prefix");
  if (process.platform !== "darwin") throw new Error("Run Codex Panel packaging on macOS");
  const releases = listForkReleases();
  const source = automatic ? automaticSource(releases, requestedTag) : { tag: requestedTag };
  if (source.published) {
    console.log(`Already published ${source.published.tag_name}: ${source.published.html_url}`);
    if (source.localTag) await finishRelease(source);
    return;
  }
  const { tag } = source;
  const version = tag.slice(1);
  const mac = releaseMetadata(version, tag, ["arm64", "x86_64"]);
  const windows = windowsReleaseMetadata(version, tag);
  const commit = source.commit ?? releaseTagCommit(tag);
  if (releases.some(release => release.tag_name === tag && !release.draft)) {
    throw new Error(`GitHub Release ${tag} is already published`);
  }
  const publicKey = gh(["variable", "get", "CODEX_PANEL_UPDATER_PUBLIC_KEY", "--repo", repo], true).trim();
  if (!publicKey) throw new Error("The repository must have CODEX_PANEL_UPDATER_PUBLIC_KEY configured");
  const outputRoot = path.join(root, ".tmp", "packages");
  if (automatic) values["upload-only"] = savedPackage(outputRoot, tag, commit);
  const signingEnvironment = values["upload-only"] ? undefined : updaterSigningEnvironment();
  const rustEnvironment = automatic && !values["upload-only"] ? prepareRustToolchain() : undefined;
  if (automatic) {
    if (git("status", "--porcelain")) console.log(`Packaging committed source at ${commit.slice(0, 12)}. There are local changes in this checkout.`);
    pushReleaseSource(source);
    values.publish = true;
    if (!values["upload-only"]) values["windows-run"] = await waitForWindowsArtifact(tag, commit);
  }
  if (!values["upload-only"]) mkdirSync(outputRoot, { recursive: true });
  const output = values["upload-only"] ? path.resolve(values["upload-only"]) : mkdtempSync(path.join(outputRoot, `${tag}-`));
  const sourceFile = path.join(output, "release-source.json");
  const context = { values, tag, commit, mac, windows, output, releases, publicKey, signingEnvironment, rustEnvironment };
  console.log(`Release files: ${output}`);
  if (values["upload-only"]) {
    const source = JSON.parse(readFileSync(sourceFile, "utf8"));
    if (source.tag !== tag || source.commit !== commit) throw new Error("The packaged files belong to a different release source");
    await verifyPackage(context);
  } else {
    await preparePackage(context);
    await verifyPackage(context);
    writeFileSync(sourceFile, JSON.stringify({ tag, commit }) + "\n");
  }
  const assets = [...mac.assetNames, windows.archive, windows.signature].map(name => path.join(output, name));
  const url = await uploadLocalRelease({ tag, commit, assets, notesPath: path.join(output, "release-notes.md"), publish: values.publish });
  console.log(`${values.publish ? "Published release" : "Uploaded release draft"}: ${url}`);
  if (automatic) await finishRelease(source);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
