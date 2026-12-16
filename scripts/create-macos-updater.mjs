#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { releaseMetadata } from "./release-metadata.mjs";
import { verifyUpdaterSignature } from "./verify-updater-signature.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [appArgument, outputArgument, tag, signerArgument] = process.argv.slice(2);
if (!appArgument || !outputArgument || !tag) {
  throw new Error("Usage: create-macos-updater.mjs <Codex Panel.app> <output-directory> <vX.Y.Z-fork> [tauri-signer]");
}
const app = path.resolve(appArgument);
const output = path.resolve(outputArgument);
const signer = signerArgument ? path.resolve(signerArgument) : path.join(root, "node_modules/.bin/tauri");
const version = tag.replace(/^v/, "");
const publicKey = process.env.CODEX_PANEL_UPDATER_PUBLIC_KEY?.trim();
if (!publicKey || !process.env.TAURI_SIGNING_PRIVATE_KEY) {
  throw new Error("CODEX_PANEL_UPDATER_PUBLIC_KEY and TAURI_SIGNING_PRIVATE_KEY are required");
}
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.status !== 0) throw new Error(result.stderr?.trim() || `${command} failed`);
  return result.stdout.trim();
}
const plist = (field) => run("/usr/libexec/PlistBuddy", ["-c", `Print :${field}`, path.join(app, "Contents/Info.plist")]);
if (path.basename(app) !== "Codex Panel.app" || plist("CFBundleIdentifier") !== "com.shay.codex-panel"
  || plist("CFBundleShortVersionString") !== version) {
  throw new Error("Updater bundle must be Codex Panel with the release tag version");
}
const executable = plist("CFBundleExecutable");
if (path.basename(executable) !== executable) throw new Error("Invalid bundle executable");
const metadata = releaseMetadata(version, tag, run("/usr/bin/lipo", ["-archs", path.join(app, "Contents/MacOS", executable)]).split(/\s+/));
await mkdir(output, { recursive: true });
const archive = path.join(output, metadata.archive);
const bundle = path.basename(app);
run("/usr/bin/tar", ["-czf", archive, "--no-mac-metadata", "--exclude", "._*", bundle], { cwd: path.dirname(app) });

// Tauri strips the first path component. Expose AppleDouble entries instead of letting bsdtar hide them.
const extracted = await mkdtemp(path.join(os.tmpdir(), "panel-updater-"));
try {
  run("/usr/bin/tar", ["-xzf", archive, "--options", "tar:!mac-ext", "-C", extracted]);
  const entries = await readdir(extracted, { recursive: true });
  const invalid = entries.find(entry => entry.split("/")[0] !== bundle || path.basename(entry).startsWith("._"));
  if (invalid) throw new Error(`Unexpected macOS updater entry: ${invalid}`);
  run(process.execPath, [path.join(root, "scripts/preflight-macos-app.mjs"), path.join(extracted, bundle)]);
} finally {
  await rm(extracted, { recursive: true, force: true });
}
run(signer, ["signer", "sign", archive]);
const signature = (await readFile(`${archive}.sig`, "utf8")).trim();
await verifyUpdaterSignature({ publicKey, artifactPath: archive, signature });
await writeFile(path.join(output, "latest.json"), `${JSON.stringify({
  version, notes: `Codex Panel ${version}`, pub_date: new Date().toISOString(),
  platforms: Object.fromEntries(metadata.platforms.map((platform) => [platform, { signature, url: metadata.url }])),
}, null, 2)}\n`);
console.log(`Created verified updater archive and latest.json in ${output}`);
