import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { releaseMetadata, windowsReleaseMetadata } from "./release-metadata.mjs";
import { runTauri } from "./run-tauri.mjs";
import { gh, listForkReleases, releaseRepository, releaseTagCommit, uploadLocalRelease } from "./upload-local-release.mjs";
import { verifyUpdaterSignature } from "./verify-updater-signature.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const repo = `github.com/${releaseRepository}`;
const repositoryUrl = `https://${repo}.git`;
const target = "universal-apple-darwin";
const usage = [
  "npm run package -- <vX.Y.Z-fork> --windows-run <actions-run-id> [--publish]",
  "npm run package -- <vX.Y.Z-fork> --windows-installer <signed-exe> --build-number <number> [--publish]",
  "npm run package -- <vX.Y.Z-fork> --upload-only <package-directory> [--publish]",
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

async function preparePackage({ values, tag, commit, mac, windows, output, releases, publicKey }) {
  const privateKey = process.env.TAURI_SIGNING_PRIVATE_KEY?.trim()
    || (process.env.TAURI_SIGNING_PRIVATE_KEY_PATH
      ? readFileSync(process.env.TAURI_SIGNING_PRIVATE_KEY_PATH, "utf8").trim()
      : "");
  if (!privateKey) throw new Error("Set TAURI_SIGNING_PRIVATE_KEY or TAURI_SIGNING_PRIVATE_KEY_PATH to the Fork updater signing key");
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
      TAURI_SIGNING_PRIVATE_KEY: privateKey,
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? "",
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
  if (positionals.length !== 1 || sources.length !== 1
    || Boolean(values["build-number"]) !== Boolean(values["windows-installer"])) throw new Error(usage);
  if (process.platform !== "darwin") throw new Error("Run Codex Panel packaging on macOS");
  const [tag] = positionals;
  const version = tag.slice(1);
  const mac = releaseMetadata(version, tag, ["arm64", "x86_64"]);
  const windows = windowsReleaseMetadata(version, tag);
  const commit = releaseTagCommit(tag);
  const releases = listForkReleases();
  if (releases.some(release => release.tag_name === tag && !release.draft)) {
    throw new Error(`GitHub Release ${tag} is already published`);
  }
  const publicKey = gh(["variable", "get", "CODEX_PANEL_UPDATER_PUBLIC_KEY", "--repo", repo], true).trim();
  if (!publicKey) throw new Error("The repository must have CODEX_PANEL_UPDATER_PUBLIC_KEY configured");
  const outputRoot = path.join(root, ".tmp", "packages");
  if (!values["upload-only"]) mkdirSync(outputRoot, { recursive: true });
  const output = values["upload-only"] ? path.resolve(values["upload-only"]) : mkdtempSync(path.join(outputRoot, `${tag}-`));
  const sourceFile = path.join(output, "release-source.json");
  const context = { values, tag, commit, mac, windows, output, releases, publicKey };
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
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
