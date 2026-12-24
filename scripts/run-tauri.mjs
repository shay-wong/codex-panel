import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export async function createLocalBuildEnvironment(isBuild, cwd = process.cwd()) {
  const env = { ...process.env };
  delete env.CODEX_PANEL_BUILD_NUMBER;
  if (!isBuild) return env;
  if (env.GITHUB_ACTIONS === "true") {
    const releaseBuild = env.CODEX_PANEL_RELEASE_BUILD_NUMBER;
    if (releaseBuild !== undefined) {
      if (!/^[1-9]\d*$/.test(releaseBuild)) throw new Error("Invalid release build number");
      env.CODEX_PANEL_BUILD_NUMBER = releaseBuild;
    }
    return env;
  }

  const buildNumber = (await readFile(path.join(cwd, "BUILD_NUMBER"), "utf8")).trim();
  if (!/^[1-9]\d*$/.test(buildNumber)) throw new Error("BUILD_NUMBER must contain a positive integer");
  env.CODEX_PANEL_BUILD_NUMBER = buildNumber;
  console.log(`Codex Panel local Build ${buildNumber}`);
  return env;
}

export function runTauri(args, env, cwd = process.cwd()) {
  if (env.CODEX_PANEL_BUILD_NUMBER && process.platform === "darwin") {
    const separator = args.indexOf("--");
    args.splice(separator === -1 ? args.length : separator, 0,
      "--config", JSON.stringify({ bundle: { macOS: { bundleVersion: env.CODEX_PANEL_BUILD_NUMBER } } }));
  }
  const cli = path.join(cwd, "node_modules/@tauri-apps/cli/tauri.js");
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, env, stdio: "inherit" });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const command = args.find(argument => !/^(?:-v+|--verbose)$/.test(argument));
  process.exitCode = runTauri(args, await createLocalBuildEnvironment(command === "build"));
}
