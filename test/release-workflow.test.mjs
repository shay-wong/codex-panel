import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { chmod, cp, mkdtemp, mkdir, readFile, readlink, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import test from "node:test";
import yaml from "js-yaml";

const workflow = yaml.load(await readFile(new URL("../.github/workflows/release-macos.yml", import.meta.url), "utf8"));
const macosWorkflow = yaml.load(await readFile(new URL("../.github/workflows/build-release-macos.yml", import.meta.url), "utf8"));
const physicalMacos = workflow.jobs["macos-physical"];
const hostedMacos = workflow.jobs["macos-hosted"];
const buildMacos = macosWorkflow.jobs["build-macos"];
const packageMacos = macosWorkflow.jobs["package-macos"];
const buildWindows = workflow.jobs["build-windows"];
const release = workflow.jobs.release;
const repository = "shay-wong/codex-panel";
const publish = release.steps.find(step => step.name === "Publish release").run;
const publishPrefix = publish.slice(0, publish.indexOf("gh release create "));
const tag = "v0.5.1-fork";
const dmg = "Codex.Panel_0.5.1-fork_universal.dmg";
const archive = "Codex.Panel_0.5.1-fork_universal.app.tar.gz";
const windows = "Codex.Panel_0.5.1-fork_x86_64-setup.exe";

function expressionValue(source, context) {
  return vm.runInNewContext(source.replace(/^\$\{\{\s*|\s*\}\}$/g, ""), context);
}

function releaseRuns(windowsResult, { physicalArtifactId = "", hostedArtifactId = "", canceled = false, event = "push" } = {}) {
  return expressionValue(release.if, {
    always: () => true,
    cancelled: () => canceled,
    github: { repository, event_name: event },
    needs: {
      "macos-physical": { outputs: { artifact_id: physicalArtifactId } },
      "macos-hosted": { outputs: { artifact_id: hostedArtifactId } },
      "build-windows": { result: windowsResult },
    },
  });
}

function run(script, directory, extras = {}) {
  // Windows Git 不接受 Node 的 \\.\nul 设备路径，使用本次测试的真实空配置文件。
  const gitConfig = path.join(directory, "empty.gitconfig");
  writeFileSync(gitConfig, "");
  return spawnSync("bash", ["-c", script], {
    cwd: directory,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
      RUNNER_TEMP: directory,
      GITHUB_ENV: path.join(directory, "github-env"),
      GITHUB_STEP_SUMMARY: path.join(directory, "summary"),
      GITHUB_REPOSITORY: "shay-wong/codex-panel",
      RELEASE_TAG: tag,
      RELEASE_DMG: dmg,
      RELEASE_ARCHIVE: archive,
      RELEASE_WINDOWS: windows,
      WINDOWS_SIGNED: "false",
      ASSET_LIST_FILE: path.join(directory, "asset-list"),
      ...extras,
    },
  });
}

test("tag releases try the enabled physical Mac before selecting a hosted runner", () => {
  assert.deepEqual(workflow.on, { push: { tags: ["v*-fork"] } });
  assert.deepEqual(Object.keys(macosWorkflow.on), ["workflow_call"]);
  assert.equal(macosWorkflow.on.workflow_call.inputs.runner.required, true);
  assert.equal(physicalMacos.uses, "./.github/workflows/build-release-macos.yml");
  assert.equal(hostedMacos.uses, physicalMacos.uses);
  assert.equal(physicalMacos.needs, "release-mode");
  assert.deepEqual(hostedMacos.needs, ["release-mode", "macos-physical"]);
  assert.equal(buildWindows.needs, undefined);

  const tryPhysical = (enabled, attempt = "1", buildMacos = "true") => expressionValue(physicalMacos.if, {
    github: { repository, run_attempt: attempt },
    vars: { CODEX_PANEL_SELF_HOSTED_MACOS: enabled },
    needs: { "release-mode": { outputs: { build_macos: buildMacos } } },
  });
  assert.equal(tryPhysical("true"), true);
  assert.equal(tryPhysical(""), false);
  assert.equal(tryPhysical("false"), false);
  assert.equal(tryPhysical("true", "2"), false);
  assert.equal(tryPhysical("true", "1", "false"), false);

  const tryHosted = (result, artifactId = "", canceled = false, buildMacos = "true") => expressionValue(hostedMacos.if, {
    cancelled: () => canceled,
    github: { repository },
    needs: {
      "release-mode": { outputs: { build_macos: buildMacos } },
      "macos-physical": { result, outputs: { artifact_id: artifactId } },
    },
  });
  assert.equal(tryHosted("skipped"), true);
  assert.equal(tryHosted("failure"), true);
  assert.equal(tryHosted("success"), true, "a tolerated physical failure can report success without an artifact");
  assert.equal(tryHosted("success", "101"), false);
  assert.equal(tryHosted("cancelled", "", true), false);
  assert.equal(tryHosted("skipped", "", false, "false"), false);

  assert.equal(physicalMacos.with.runner, "codex-panel-release");
  for (const [attempt, runner] of [["1", "macos-15"], ["2", "macos-15-intel"], ["3", "macos-15-intel"]]) {
    assert.equal(expressionValue(hostedMacos.with.runner, { github: { run_attempt: attempt } }), runner);
  }
  for (const job of [buildMacos, packageMacos]) {
    for (const runner of ["codex-panel-release", "macos-15", "macos-15-intel"]) {
      const context = { inputs: { runner } };
      assert.equal(expressionValue(job["runs-on"], context), runner);
      assert.equal(expressionValue(job["continue-on-error"], context), runner === "codex-panel-release");
    }
  }
  for (const job of [buildMacos, buildWindows]) {
    assert.equal(expressionValue(job.env.CODEX_PANEL_RELEASE_BUILD_NUMBER, { github: { run_number: 44 } }), 44);
  }
});

test("publication requires a macOS artifact from either runner and a successful Windows build", () => {
  assert.deepEqual(release.needs, ["macos-physical", "macos-hosted", "build-windows"]);
  assert.equal(releaseRuns("success"), false);
  for (const artifact of [{ physicalArtifactId: "101" }, { hostedArtifactId: "102" }]) {
    assert.equal(releaseRuns("success", artifact), true);
    assert.equal(releaseRuns("failure", artifact), false);
    assert.equal(releaseRuns("cancelled", artifact), false);
    assert.equal(releaseRuns("skipped", artifact), false);
    assert.equal(releaseRuns("success", { ...artifact, canceled: true }), false);
    assert.equal(releaseRuns("success", { ...artifact, event: "workflow_dispatch" }), false);
  }
});

test("runner fallback is dispatched only for ARM allocation failure and retries the original job", {
  skip: spawnSync("jq", ["--version"]).status !== 0 && "The retry workflow uses jq",
}, async t => {
  const fallback = yaml.load(await readFile(new URL("../.github/workflows/release-macos-runner-fallback.yml", import.meta.url), "utf8"));
  const dispatch = workflow.jobs["dispatch-macos-fallback"];
  const retry = fallback.jobs["retry-macos"];
  const dispatchScript = dispatch.steps.find(step => step.run).run;
  const retryScript = retry.steps.find(step => step.run).run;
  assert.deepEqual(Object.keys(fallback.on), ["workflow_dispatch"]);
  assert.equal(fallback.on.workflow_dispatch.inputs.run_id.required, true);
  assert.deepEqual(dispatch.needs, ["macos-hosted", "build-windows"]);
  const shouldCheck = (result, { attempt = "1", artifactId = "", event = "push" } = {}) => expressionValue(dispatch.if, {
    always: () => true,
    github: { repository, run_attempt: attempt, event_name: event },
    needs: { "macos-hosted": { result, outputs: { artifact_id: artifactId } } },
  });
  assert.equal(shouldCheck("success", { artifactId: "101" }), false);
  assert.equal(shouldCheck("skipped"), false);
  assert.equal(shouldCheck("cancelled"), true);
  assert.equal(shouldCheck("failure"), true);
  assert.equal(shouldCheck("failure", { attempt: "2" }), false);
  assert.equal(shouldCheck("failure", { event: "workflow_dispatch" }), false);
  assert.equal(expressionValue(retry.if, { github: { repository, ref: "refs/heads/main" } }), true);
  assert.equal(expressionValue(retry.if, { github: { repository, ref: `refs/tags/${tag}` } }), false);

  const releaseRun = {
    id: 123, status: "in_progress", conclusion: null, event: "push", run_attempt: 1, run_number: 44,
    path: ".github/workflows/release-macos.yml", head_branch: tag, head_repository: { full_name: repository },
  };
  const completedRun = { ...releaseRun, status: "completed", conclusion: "failure" };
  const directory = await mkdtemp(path.join(os.tmpdir(), "panel-runner-fallback-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  await mkdir(path.join(directory, "scripts"));
  await cp(new URL("../scripts/retry-macos-release.sh", import.meta.url), path.join(directory, "scripts/retry-macos-release.sh"));
  const mockApi = String.raw`
gh() {
  case "$*" in
    'api repos/'"$GITHUB_REPOSITORY"'/actions/runs/123') printf '%s\n' "$MOCK_RUN" ;;
    'api repos/'"$GITHUB_REPOSITORY"'/actions/runs/123 --jq '*) jq -r "$4" <<< "$MOCK_CURRENT_RUN" ;;
    'api repos/'"$GITHUB_REPOSITORY"'/actions/runs/123/attempts/1/jobs --jq '*) jq -r "$4" <<< "$MOCK_JOBS" ;;
    'api --paginate repos/'"$GITHUB_REPOSITORY"'/check-runs/22/annotations --jq '*) jq -r "$5" <<< "$MOCK_ANNOTATIONS" ;;
    'api --method POST repos/'"$GITHUB_REPOSITORY"'/actions/workflows/release-macos-runner-fallback.yml/dispatches --input - --silent')
      jq -c . ;;
    'api --method POST repos/'"$GITHUB_REPOSITORY"'/actions/jobs/11/rerun --silent') printf '%s\n' "$4" ;;
    'run watch 123 --repo '"$GITHUB_REPOSITORY"' --interval 5 --compact') printf '%s\n' 'wait for 123' ;;
    *) return 1 ;;
  esac
}
export -f gh
`;
  const armJob = {
    id: 11, name: "macos-hosted / build-macos", labels: ["macos-15"], conclusion: "cancelled", runner_id: 0, steps: [],
    check_run_url: "https://api.github.com/repos/shay-wong/codex-panel/check-runs/22",
  };
  const annotation = {
    annotation_level: "failure",
    message: "The job was not acquired by Runner of type hosted even after multiple attempts",
  };
  const dispatchRequest = JSON.stringify({ ref: "main", inputs: { run_id: "123" } });
  const retryUrl = `repos/${repository}/actions/jobs/11/rerun`;
  const check = (script, { macosJob = armJob, annotations = [annotation], initialRun = releaseRun, currentRun = completedRun } = {}) => {
    const result = run(mockApi + script, directory, {
      GH_TOKEN: "fixture", GITHUB_RUN_ID: "123", RELEASE_RUN_ID: "123",
      MOCK_JOBS: JSON.stringify({ jobs: [macosJob] }), MOCK_ANNOTATIONS: JSON.stringify(annotations),
      MOCK_RUN: JSON.stringify(initialRun), MOCK_CURRENT_RUN: JSON.stringify(currentRun),
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  for (const name of ["macos-hosted / build-macos", "macos-hosted / package-macos", "build-macos", "package-macos"]) {
    const macosJob = { ...armJob, name };
    assert.equal(check(dispatchScript, { macosJob }), dispatchRequest);
    assert.equal(check(retryScript, { macosJob, initialRun: completedRun }), retryUrl);
  }
  const physicalJob = { ...armJob, name: "macos-physical / build-macos" };
  assert.equal(check(dispatchScript, { macosJob: physicalJob }), "");
  assert.equal(check(retryScript, { macosJob: physicalJob, initialRun: completedRun }), "");
  assert.equal(check(dispatchScript, { macosJob: { ...armJob, runner_id: 777, conclusion: "failure" } }), "");
  assert.equal(check(dispatchScript, { annotations: [] }), "");
  assert.equal(check(dispatchScript, { initialRun: { ...completedRun, conclusion: "cancelled" } }), "");
  assert.equal(check(retryScript), `wait for 123\n${retryUrl}`);
  assert.equal(check(retryScript, { currentRun: { ...completedRun, conclusion: "cancelled" } }), "wait for 123");
  assert.equal(check(retryScript, { initialRun: completedRun, currentRun: { ...completedRun, run_attempt: 2 } }), "");
});

test("the physical Mac checks universal Swift transport before compiling Rust", {
  skip: process.platform === "win32" && "The Xcode fixture requires POSIX executable permissions",
}, async t => {
  const preflight = buildMacos.steps.find(step => step.name === "Prepare universal Swift transport");
  const cargo = buildMacos.steps.findIndex(step => step.run?.includes("npm run app:prepare"));
  assert.ok(buildMacos.steps.indexOf(preflight) < cargo && cargo !== -1);
  assert.equal(expressionValue(preflight.if, { inputs: { runner: "codex-panel-release" } }), true);
  assert.equal(expressionValue(preflight.if, { inputs: { runner: "macos-15" } }), false);

  const directory = await mkdtemp(path.join(os.tmpdir(), "panel-swift-preflight-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const developerDir = path.join(directory, "Xcode.app/Contents/Developer");
  const xcodebuild = path.join(developerDir, "usr/bin/xcodebuild");
  const githubEnv = path.join(directory, "github-env");
  await mkdir(path.dirname(xcodebuild), { recursive: true });
  await writeFile(xcodebuild, "#!/usr/bin/env bash\n", { mode: 0o755 });
  const mockCommands = String.raw`
xcode-select() { printf '%s\n' "$FIXTURE_SELECTED_XCODE"; }
node() {
  printf '%s\n' "$*" "$DEVELOPER_DIR"
  return "$FIXTURE_SWIFT_STATUS"
}
`;
  const script = mockCommands + preflight.run
    .replaceAll("/usr/bin/xcode-select", "xcode-select")
    .replaceAll("/Applications/Xcode.app/Contents/Developer", '"$FIXTURE_XCODE_DIR"');
  const check = (selection, status = "0") => run(script, directory, {
    DEVELOPER_DIR: "",
    FIXTURE_XCODE_DIR: developerDir,
    FIXTURE_SELECTED_XCODE: selection,
    FIXTURE_SWIFT_STATUS: status,
  });
  const commandLineTools = "/Library/Developer/CommandLineTools";
  const switched = check(commandLineTools);
  assert.equal(switched.status, 0, switched.stderr);
  assert.equal(switched.stdout, `scripts/prepare-codex-transport.mjs\n${developerDir}\n`);
  assert.equal(await readFile(githubEnv, "utf8"), `DEVELOPER_DIR=${developerDir}\n`);

  await writeFile(githubEnv, "");
  const alreadySelected = check(developerDir);
  assert.equal(alreadySelected.status, 0, alreadySelected.stderr);
  assert.equal(alreadySelected.stdout, "scripts/prepare-codex-transport.mjs\n\n");
  assert.equal(await readFile(githubEnv, "utf8"), "");
  assert.equal(check(commandLineTools, "17").status, 17);
});

test("macOS packaging restores the build checkpoint without installing or compiling the app again", () => {
  assert.equal(packageMacos.needs, "build-macos");
  const shouldPackage = (artifactId, checkpointId, canceled = false) => expressionValue(packageMacos.if, {
    cancelled: () => canceled,
    needs: { "build-macos": { outputs: { artifact_id: artifactId, checkpoint_id: checkpointId } } },
  });
  assert.equal(shouldPackage("201", ""), true);
  assert.equal(shouldPackage("", "123-1"), true);
  assert.equal(shouldPackage("", ""), false);
  assert.equal(shouldPackage("", "123-1", true), false);

  const buildUpload = buildMacos.steps.find(step => step.uses?.startsWith("actions/upload-artifact@"));
  const packageDownload = packageMacos.steps.find(step => step.uses?.startsWith("actions/download-artifact@"));
  assert.equal(buildUpload.with.name, "macos-build-${{ github.sha }}");
  assert.equal(buildUpload.with.path, "${{ runner.temp }}/macos-build");
  assert.deepEqual(packageDownload.with, { name: buildUpload.with.name, path: buildUpload.with.path });
  const keepLocal = buildMacos.steps.find(step => step.name === "Keep checkpoint on the physical Mac");
  const restore = packageMacos.steps.find(step => step.name === "Restore unsigned App and release notes");
  const rustCache = buildMacos.steps.find(step => step.uses?.startsWith("Swatinem/rust-cache@"));
  const localRustTargets = buildMacos.steps.find(step => step.name === "Reuse local Rust targets on the physical Mac");
  assert.ok(packageMacos.steps.indexOf(restore) > packageMacos.steps.indexOf(packageDownload));
  assert.equal(restore.env.MACOS_BUILD_CHECKPOINT_ID, "${{ needs['build-macos'].outputs.checkpoint_id }}");
  for (const runner of ["codex-panel-release", "macos-15", "macos-15-intel"]) {
    const physical = runner === "codex-panel-release";
    const context = { inputs: { runner } };
    assert.equal(expressionValue(keepLocal.if, context), physical);
    assert.equal(expressionValue(localRustTargets.if, context), physical);
    assert.equal(expressionValue(buildUpload.if, context), !physical);
    assert.equal(expressionValue(packageDownload.if, context), !physical);
    assert.equal(expressionValue(rustCache.if, context), !physical);
  }
  assert.equal(buildUpload.with["compression-level"], 0);
  const buildScripts = buildMacos.steps.map(step => step.run ?? "").join("\n");
  assert.equal(buildScripts.match(/\bnpm run tauri -- build\b/g)?.length, 1);
  assert.equal(buildMacos.env.CODEX_PANEL_UPDATER_PUBLIC_KEY, "${{ vars.CODEX_PANEL_UPDATER_PUBLIC_KEY }}");
  assert.match(buildScripts.slice(0, buildScripts.indexOf("npm run tauri -- build")), /test -n "\$CODEX_PANEL_UPDATER_PUBLIC_KEY"/);
  const packageScripts = packageMacos.steps.map(step => step.run ?? "").join("\n");
  assert.doesNotMatch(packageScripts, /\bnpm ci\b|\bcargo\b|\brustup\b|\btauri\s+build\b|\bapp:prepare\b/);
  assert.match(packageScripts, /npm install --prefix "\$RUNNER_TEMP\/release-tools"/);
  assert.match(packageScripts, /create-macos-updater\.mjs.*"\$RUNNER_TEMP\/release-tools\/node_modules\/\.bin\/tauri"/);
  const packageUpload = packageMacos.steps.find(step => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(packageUpload.with.name, "macos-release-${{ github.sha }}");
  assert.equal(packageUpload.with["compression-level"], 0);
  assert.equal(buildMacos.outputs.artifact_id, `\${{ steps.${buildUpload.id}.outputs.artifact-id }}`);
  assert.equal(buildMacos.outputs.checkpoint_id, "${{ steps['local-checkpoint'].outputs.id }}");
  assert.equal(packageMacos.outputs.artifact_id, `\${{ steps.${packageUpload.id}.outputs.artifact-id }}`);
  assert.equal(macosWorkflow.on.workflow_call.outputs.artifact_id.value, "${{ jobs['package-macos'].outputs.artifact_id }}");
});

test("macOS packaging restores the same App locally and from the checkpoint on retry", {
  skip: process.platform === "win32" ? "macOS App permissions require a POSIX filesystem" : false,
}, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "panel-release-checkpoint-"));
  try {
    const workspace = path.join(directory, "workspace");
    const buildTemp = path.join(directory, "build");
    const packageTemp = path.join(directory, "packaging");
    const uploaded = path.join(directory, "uploaded");
    const app = path.join(workspace, "src-tauri/target/universal-apple-darwin/release/bundle/macos/Codex Panel.app");
    await mkdir(path.join(app, "Contents/MacOS"), { recursive: true });
    await mkdir(buildTemp);
    const executable = path.join(app, "Contents/MacOS/panel");
    await writeFile(executable, "fixture executable\n");
    await chmod(executable, 0o755);
    await symlink("panel", path.join(app, "Contents/MacOS/panel-link"));
    await writeFile(path.join(buildTemp, "release-notes.md"), "Fixture release notes\n");
    const preserve = buildMacos.steps.find(step => step.name === "Preserve unsigned App for packaging").run;
    const checkpoint = run(preserve, workspace, { RUNNER_TEMP: buildTemp });
    assert.equal(checkpoint.status, 0, checkpoint.stderr);
    await cp(path.join(buildTemp, "macos-build"), uploaded, { recursive: true });
    const keepLocal = buildMacos.steps.find(step => step.name === "Keep checkpoint on the physical Mac").run;
    const githubOutput = path.join(buildTemp, "github-output");
    const kept = run(keepLocal, workspace, {
      RUNNER_TEMP: buildTemp, GITHUB_WORKSPACE: workspace, GITHUB_OUTPUT: githubOutput,
      GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1",
    });
    assert.equal(kept.status, 0, kept.stderr);
    const checkpointOutput = await readFile(githubOutput, "utf8");
    assert.equal(checkpointOutput, "id=123-1\n");
    const checkpointId = checkpointOutput.trim().slice("id=".length);
    await rm(workspace, { recursive: true });
    await rm(buildTemp, { recursive: true });
    await mkdir(packageTemp);
    const restore = packageMacos.steps.find(step => step.name === "Restore unsigned App and release notes").run;
    const hostedWorkspace = path.join(directory, "hosted-runner", "workspace");
    const missingLocal = run(restore, packageTemp, {
      GITHUB_WORKSPACE: hostedWorkspace, MACOS_BUILD_CHECKPOINT_ID: checkpointId,
    });
    assert.notEqual(missingLocal.status, 0);
    for (const [packageWorkspace, localId, attempt] of [
      [workspace, checkpointId, "1"],
      [workspace, checkpointId, "2"],
      [hostedWorkspace, "", "1"],
    ]) {
      if (!localId) {
        await cp(uploaded, path.join(packageTemp, "macos-build"), { recursive: true });
      }
      const restored = run(restore, packageTemp, {
        GITHUB_WORKSPACE: packageWorkspace, MACOS_BUILD_CHECKPOINT_ID: localId, GITHUB_RUN_ATTEMPT: attempt,
      });
      assert.equal(restored.status, 0, restored.stderr);
      const restoredExecutable = path.join(packageTemp, "dmg-content/Codex Panel.app/Contents/MacOS/panel");
      assert.equal(await readFile(restoredExecutable, "utf8"), "fixture executable\n");
      assert.equal((await stat(restoredExecutable)).mode & 0o777, 0o755);
      assert.equal(await readlink(`${restoredExecutable}-link`), "panel");
      assert.equal(await readFile(path.join(packageTemp, "release-assets/release-notes.md"), "utf8"), "Fixture release notes\n");
      await rm(path.join(packageTemp, "dmg-content"), { recursive: true });
      await rm(path.join(packageTemp, "release-assets"), { recursive: true });
      await rm(path.join(packageTemp, "macos-build"), { recursive: true, force: true });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("publication rejects a tag outside main", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "panel-release-base-"));
  try {
    const gitConfig = path.join(directory, "empty.gitconfig");
    await writeFile(gitConfig, "");
    const git = (...args) => execFileSync("git", ["-C", directory, ...args], {
      encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: "1" },
    }).trim();
    git("init", "-q");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-qm", "main");
    const main = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/main", main);
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-qm", "unmerged");
    const source = release.steps.find(step => step.name === "Verify release source").run;
    const rejected = run(source, directory, { GITHUB_SHA: git("rev-parse", "HEAD") });
    assert.notEqual(rejected.status, 0);
    const accepted = run(source, directory, { GITHUB_SHA: main });
    assert.equal(accepted.status, 0, accepted.stderr);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("publication downloads both platform artifacts directly and selects exactly six assets", async () => {
  const [windowsDownload, macosDownload, ...extraDownloads] = release.steps
    .filter(step => step.uses?.startsWith("actions/download-artifact@"))
    .map(step => step.with);
  assert.equal(extraDownloads.length, 0);
  assert.deepEqual(windowsDownload, {
    name: "windows-release-${{ github.sha }}", path: "${{ runner.temp }}/release-assets",
  });
  assert.deepEqual(macosDownload, {
    name: "macos-release-${{ github.sha }}", path: windowsDownload.path,
  });
  assert.doesNotMatch(release.steps.map(step => step.run ?? "").join("\n"), /\bnpm ci\b/);
  assert.ok(publishPrefix.length > 0);
  const expected = ["latest.json", dmg, archive, `${archive}.sig`, windows, `${windows}.sig`];
  for (const signed of [false, true]) {
    const directory = await mkdtemp(path.join(os.tmpdir(), "panel-release-selection-"));
    try {
      await mkdir(path.join(directory, "release-assets"));
      const notesPath = path.join(directory, "release-assets/release-notes.md");
      await writeFile(notesPath, "Fixture notes\n");
      const result = run(`${publishPrefix}\nprintf '%s\\n' "\${assets[@]}" > "$ASSET_LIST_FILE"`, directory, { WINDOWS_SIGNED: String(signed) });
      assert.equal(result.status, 0, result.stderr);
      // Git Bash 与 Node 可使用不同分隔符；比较实际路径，不比较其显示形式。
      const selected = (await readFile(path.join(directory, "asset-list"), "utf8")).trim().split("\n").map(file => path.normalize(file));
      assert.deepEqual(selected, expected.map(file => path.join(directory, "release-assets", file)));
      const notes = await readFile(notesPath, "utf8");
      assert.match(notes, /^Fixture notes\n/);
      assert.match(notes, /macOS 通用版，支持 Apple Silicon 与 Intel/);
      assert.match(notes, signed ? /安装器带 Authenticode 签名/ : /安装器未进行 Authenticode 签名/);
      assert.ok(notes.includes(`/blob/${tag}/CHANGELOG.md`));
      assert.doesNotMatch(notes, /CHANGELOG\.zh-CN\.md|Universal macOS build/);
      assert.doesNotMatch(notes, /No (?:macOS|Windows) package or updater/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});
