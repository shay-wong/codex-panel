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
const tryMacos = workflow.jobs["try-macos-runner"];
const buildMacos = workflow.jobs["build-macos"];
const packageMacos = workflow.jobs["package-macos"];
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

function releaseRuns(macos, windows, { canceled = false, macosRunId = "", event = "push" } = {}) {
  return expressionValue(release.if, {
    always: () => true,
    cancelled: () => canceled,
    github: { repository, event_name: event },
    needs: {
      "try-macos-runner": { outputs: { run_id: macosRunId } },
      "package-macos": { result: macos },
      "build-windows": { result: windows },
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

test("macOS packaging follows the build and publication requires both packaged platforms", () => {
  assert.equal(buildMacos.needs, "try-macos-runner");
  assert.equal(buildWindows.needs, undefined);
  assert.equal(packageMacos.needs, "build-macos");
  assert.deepEqual(release.needs, ["try-macos-runner", "package-macos", "build-windows"]);
  assert.deepEqual(Object.keys(workflow.on), ["push", "workflow_dispatch"]);
  const tryPhysicalMac = (event, enabled, attempt = "1") => expressionValue(tryMacos.if, {
    github: { repository, event_name: event, run_attempt: attempt },
    vars: { CODEX_PANEL_SELF_HOSTED_MACOS: enabled },
  });
  assert.equal(tryPhysicalMac("push", "true"), true);
  assert.equal(tryPhysicalMac("push", ""), false);
  assert.equal(tryPhysicalMac("push", "true", "2"), false);
  assert.equal(tryPhysicalMac("workflow_dispatch", "true"), false);
  assert.equal(tryPhysicalMac("pull_request", "true"), false);
  const runMacosBuild = (runId, ref = `refs/tags/${tag}`) => expressionValue(buildMacos.if, {
    cancelled: () => false,
    startsWith: (value, prefix) => value.startsWith(prefix),
    endsWith: (value, suffix) => value.endsWith(suffix),
    github: { repository, ref },
    needs: { "try-macos-runner": { outputs: { run_id: runId } } },
  });
  assert.equal(runMacosBuild(""), true);
  assert.equal(runMacosBuild("789"), false);
  assert.equal(runMacosBuild("", "refs/heads/main"), false);
  assert.equal(expressionValue(buildWindows.if, { github: { repository, event_name: "workflow_dispatch" } }), false);
  for (const macos of ["success", "failure", "cancelled", "skipped"]) {
    for (const windowsResult of ["success", "failure", "cancelled", "skipped"]) {
      assert.equal(releaseRuns(macos, windowsResult), macos === "success" && windowsResult === "success");
    }
  }
  assert.equal(releaseRuns("success", "success", { canceled: true }), false);
  assert.equal(releaseRuns("skipped", "success", { macosRunId: "789" }), true);
  assert.equal(releaseRuns("skipped", "failure", { macosRunId: "789" }), false);
  assert.equal(releaseRuns("success", "success", { event: "workflow_dispatch" }), false);
  for (const job of [buildMacos, packageMacos]) {
    for (const attempt of ["1", "2", "3"]) {
      const runner = (event) => expressionValue(job["runs-on"], { github: { event_name: event, run_attempt: attempt } });
      assert.equal(runner("push"), attempt === "1" ? "macos-15" : "macos-15-intel");
      assert.equal(runner("workflow_dispatch"), "codex-panel-release");
    }
  }
  const buildNumber = (originalNumber) => expressionValue(buildMacos.env.CODEX_PANEL_RELEASE_BUILD_NUMBER, {
    inputs: { release_build_number: originalNumber },
    github: { run_number: 44 },
  });
  assert.equal(buildNumber(), 44);
  assert.equal(buildNumber("43"), "43");
  assert.equal(buildWindows.env.CODEX_PANEL_RELEASE_BUILD_NUMBER, "${{ github.run_number }}");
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
  assert.deepEqual(dispatch.needs, ["try-macos-runner", "build-macos", "package-macos", "build-windows"]);
  const shouldCheck = (pack, { attempt = "1", macosRunId = "", event = "push" } = {}) => expressionValue(dispatch.if, {
    always: () => true,
    github: { repository, run_attempt: attempt, event_name: event },
    needs: { "package-macos": { result: pack }, "try-macos-runner": { outputs: { run_id: macosRunId } } },
  });
  assert.equal(shouldCheck("success"), false);
  assert.equal(shouldCheck("skipped"), true);
  assert.equal(shouldCheck("cancelled"), true);
  assert.equal(shouldCheck("failure"), true);
  assert.equal(shouldCheck("skipped", { attempt: "2" }), false);
  assert.equal(shouldCheck("skipped", { macosRunId: "789" }), false);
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
    id: 11, name: "build-macos", labels: ["macos-15"], conclusion: "cancelled", runner_id: 0, steps: [],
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
  const packageJob = { ...armJob, name: "package-macos" };
  assert.equal(check(dispatchScript), dispatchRequest);
  assert.equal(check(dispatchScript, { macosJob: packageJob }), dispatchRequest);
  assert.equal(check(dispatchScript, { macosJob: { ...armJob, runner_id: 777, conclusion: "failure" } }), "");
  assert.equal(check(dispatchScript, { annotations: [] }), "");
  assert.equal(check(dispatchScript, { initialRun: { ...completedRun, conclusion: "cancelled" } }), "");
  assert.equal(check(retryScript), `wait for 123\n${retryUrl}`);
  assert.equal(check(retryScript, { macosJob: packageJob, initialRun: completedRun }), retryUrl);
  assert.equal(check(retryScript, { currentRun: { ...completedRun, conclusion: "cancelled" } }), "wait for 123");
  assert.equal(check(retryScript, { initialRun: completedRun, currentRun: { ...completedRun, run_attempt: 2 } }), "");
});

test("a physical Mac run can return 404 immediately after dispatch and still supply release assets", {
  skip: spawnSync("jq", ["--version"]).status !== 0 && "The physical Mac wait script uses jq",
}, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "panel-physical-mac-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const source = await readFile(new URL("../scripts/wait-for-macos-runner.sh", import.meta.url), "utf8");
  const sha = "a".repeat(40);
  const runId = "48311340052";
  const output = path.join(directory, "github-output");
  const mockCommands = String.raw`
git() {
  case "$*" in
    'rev-parse HEAD') printf '%s\n' "$MOCK_SHA" ;;
    "merge-base --is-ancestor $MOCK_SHA origin/main") return 0 ;;
    *) return 1 ;;
  esac
}
sleep() { return 0; }
gh() {
  local actions="repos/$GITHUB_REPOSITORY/actions"
  local run="$actions/runs/$MOCK_RUN_ID"
  local requests="$RUNNER_TEMP/requests"
  case "$*" in
    "api --method POST $actions/workflows/release-macos.yml/dispatches "*)
      printf 'dispatch\n' >> "$requests"
      printf '%s\n' "$MOCK_RUN_ID" ;;
    "api $run")
      if [[ ! -f "$RUNNER_TEMP/run-visible" ]]; then
        touch "$RUNNER_TEMP/run-visible"
        printf 'lookup: 404\n' >> "$requests"
        printf 'gh: Not Found (HTTP 404)\n' >&2
        return 1
      fi
      printf 'lookup: success\n' >> "$requests"
      printf '%s\n' "$MOCK_RUN" ;;
    "api --method GET $run/artifacts -f name=macos-release-$MOCK_SHA --jq "*)
      printf 'artifacts\n' >> "$requests"
      jq -r "$8" <<< '{"artifacts":[{"expired":false,"size_in_bytes":123}]}' ;;
    *)
      printf 'unexpected request: %s\n' "$*" >> "$requests"
      return 1 ;;
  esac
}
`;
  const result = run(mockCommands + source, directory, {
    GITHUB_OUTPUT: output,
    GITHUB_REF_NAME: tag,
    GITHUB_RUN_NUMBER: "63",
    GITHUB_SERVER_URL: "https://github.com",
    MOCK_SHA: sha,
    MOCK_RUN_ID: runId,
    MOCK_RUN: JSON.stringify({ head_sha: sha, status: "completed", conclusion: "success" }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await readFile(path.join(directory, "requests"), "utf8"), "dispatch\nlookup: 404\nlookup: success\nartifacts\n");
  assert.equal(await readFile(output, "utf8"), `run_id=${runId}\n`);
});

test("macOS packaging restores the build checkpoint without installing or compiling the app again", () => {
  const buildUpload = buildMacos.steps.find(step => step.uses?.startsWith("actions/upload-artifact@"));
  const packageDownload = packageMacos.steps.find(step => step.uses?.startsWith("actions/download-artifact@"));
  assert.equal(packageDownload.with.name, buildUpload.with.name);
  assert.equal(buildUpload.with.name, "macos-build-${{ github.sha }}");
  assert.equal(buildUpload.with.path, "${{ runner.temp }}/macos-build");
  assert.equal(packageDownload.with.path, buildUpload.with.path);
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
});

test("the tar checkpoint preserves App executables, symlinks and notes across packaging retries", {
  skip: process.platform === "win32" ? "macOS App permissions require a POSIX filesystem" : false,
}, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "panel-release-checkpoint-"));
  try {
    const workspace = path.join(directory, "workspace");
    const buildTemp = path.join(directory, "build");
    const packageTemp = path.join(directory, "packaging");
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
    await cp(path.join(buildTemp, "macos-build"), path.join(packageTemp, "macos-build"), { recursive: true });
    await rm(workspace, { recursive: true });
    const restore = packageMacos.steps.find(step => step.name === "Restore unsigned App and release notes").run;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const restored = run(restore, packageTemp);
      assert.equal(restored.status, 0, restored.stderr);
      const restoredExecutable = path.join(packageTemp, "dmg-content/Codex Panel.app/Contents/MacOS/panel");
      assert.equal(await readFile(restoredExecutable, "utf8"), "fixture executable\n");
      assert.equal((await stat(restoredExecutable)).mode & 0o777, 0o755);
      assert.equal(await readlink(`${restoredExecutable}-link`), "panel");
      assert.equal(await readFile(path.join(packageTemp, "release-assets/release-notes.md"), "utf8"), "Fixture release notes\n");
      await rm(path.join(packageTemp, "dmg-content"), { recursive: true });
      await rm(path.join(packageTemp, "release-assets"), { recursive: true });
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
  assert.equal(macosDownload.name, "macos-release-${{ github.sha }}");
  assert.equal(macosDownload.path, windowsDownload.path);
  for (const runId of ["", "789"]) {
    const context = {
      github: { run_id: "123", token: "fixture-token" },
      needs: { "try-macos-runner": { outputs: { run_id: runId } } },
    };
    assert.equal(expressionValue(macosDownload["run-id"], context), runId || "123");
    assert.equal(expressionValue(macosDownload["github-token"], context), runId ? "fixture-token" : "");
  }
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
