import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "smol-toml";
import yaml from "js-yaml";
import { archivePublishedChangelogs, prepareForkRelease } from "../scripts/prepare-fork-release.mjs";

test("a new tag prepares versions and Chinese notes after migrating the changelog path", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "panel-tag-release-"));
  try {
    const files = ["package.json", "package-lock.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json", "runtime/Cargo.toml", "runtime/Cargo.lock"];
    for (const file of files) cpSync(new URL(`../${file}`, import.meta.url), path.join(root, file), { recursive: true });
    const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
    const read = (file) => readFileSync(path.join(root, file), "utf8");
    const json = (file) => JSON.parse(read(file));
    // 模拟运行时曾遗漏版本同步；本次标签仍必须一次修齐两个 crate。
    for (const file of ["runtime/Cargo.toml", "runtime/Cargo.lock"]) {
      writeFileSync(path.join(root, file), read(file).replace(
        /name = "codex-panel-runtime"\nversion = "[^"]+"/,
        'name = "codex-panel-runtime"\nversion = "0.0.0-fork"',
      ));
    }
    writeFileSync(path.join(root, "CHANGELOG.md"), "# Changelog\n\n## Unreleased\n\n- Already released\n");
    writeFileSync(path.join(root, "CHANGELOG.zh-CN.md"), "# 更新日志\n\n## 未发布\n\n- 已发布条目\n");
    git("init", "-q");
    git("add", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "baseline");
    git("tag", "v8.0.0-fork");
    // 模拟合并冲突把本次条目放到了上一版本段，发布说明仍应收录它。
    writeFileSync(path.join(root, "CHANGELOG.md"), `${read("CHANGELOG.zh-CN.md")}\n## 8.0.0-fork\n\n- 新增条目\n  补充说明\n`);
    rmSync(path.join(root, "CHANGELOG.zh-CN.md"));
    git("add", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "change");
    git("tag", "v8.0.1-fork");
    const head = git("rev-parse", "HEAD");
    const before = files.map(read);
    const notesPath = path.join(root, "notes.md");
    assert.throws(() => prepareForkRelease(root, "v8.0.1", notesPath), /Release tag/);
    assert.deepEqual(files.map(read), before);
    const metadata = prepareForkRelease(root, "v8.0.1-fork", notesPath);
    const cargo = parse(read("src-tauri/Cargo.toml"));
    const lock = parse(read("src-tauri/Cargo.lock"));
    const runtime = parse(read("runtime/Cargo.toml"));
    const runtimeLock = parse(read("runtime/Cargo.lock"));
    for (const version of [json("package.json").version, json("package-lock.json").version, json("package-lock.json").packages[""].version,
      json("src-tauri/tauri.conf.json").version, cargo.package.version, lock.package.find((entry) => entry.name === cargo.package.name).version,
      runtime.package.version, runtimeLock.package.find(entry => entry.name === runtime.package.name).version]) {
      assert.equal(version, "8.0.1-fork");
    }
    assert.deepEqual(cargo.dependencies, parse(before[2]).dependencies);
    assert.deepEqual(lock.package.filter((entry) => entry.name !== cargo.package.name), parse(before[3]).package.filter((entry) => entry.name !== cargo.package.name));
    assert.deepEqual(runtime.dependencies, parse(before[5]).dependencies);
    assert.deepEqual(runtimeLock.package.filter(entry => entry.name !== runtime.package.name), parse(before[6]).package.filter(entry => entry.name !== runtime.package.name));
    for (const [file, original] of [[files[2], before[2]], [files[3], before[3]], [files[5], before[5]], [files[6], before[6]]]) {
      const originalVersion = parse(file.startsWith("runtime/") ? before[5] : before[2]).package.version;
      assert.equal(read(file).replace('version = "8.0.1-fork"', `version = "${originalVersion}"`), original, "preserve Cargo comments and formatting");
    }
    assert.equal(metadata.archive, "Codex.Panel_8.0.1-fork_universal.app.tar.gz");
    const notes = read("notes.md");
    assert.equal(notes.match(/新增条目\n  补充说明/g)?.length, 1);
    assert.match(notes, /^## 更新内容\n/);
    assert.doesNotMatch(notes, /Already released|已发布条目|## Changes/);
    assert.ok(notes.includes("v8.0.0-fork...v8.0.1-fork"));
    assert.equal(git("rev-parse", "HEAD"), head);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("release workflow skips canceled tags, preserves newer changelog entries, and is repeatable", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "panel-version-sync-"));
  try {
    const repo = path.join(root, "workspace");
    const remote = path.join(root, "remote.git");
    const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
    execFileSync("git", ["init", "--bare", "--quiet", remote]);
    for (const file of ["package.json", "package-lock.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json", "runtime/Cargo.toml", "runtime/Cargo.lock", "scripts/prepare-fork-release.mjs", "scripts/release-metadata.mjs", "CHANGELOG.md"]) {
      cpSync(new URL(`../${file}`, import.meta.url), path.join(repo, file), { recursive: true });
    }
    // 只复制脚本实际使用的解析器，不读取用户配置或启动真实服务。
    cpSync(new URL("../node_modules/smol-toml", import.meta.url), path.join(repo, "node_modules/smol-toml"), { recursive: true });
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "commit.gpgsign", "false");
    const read = file => readFileSync(path.join(repo, file), "utf8");
    writeFileSync(path.join(repo, "CHANGELOG.md"), "# Changelog\n\n## Unreleased\n\n- Earlier release\n");
    writeFileSync(path.join(repo, "CHANGELOG.zh-CN.md"), "# 更新日志\n\n## 未发布\n\n- 历史版本\n");
    git("add", ".");
    git("commit", "-qm", "baseline");
    git("tag", "v8.0.0-fork");
    writeFileSync(path.join(repo, "CHANGELOG.md"), `${read("CHANGELOG.zh-CN.md")}\n- 当前版本\n  补充说明\n`);
    rmSync(path.join(repo, "CHANGELOG.zh-CN.md"));
    git("add", ".");
    git("commit", "-qm", "canceled release");
    git("tag", "v8.0.1-fork");
    git("tag", "v8.0.2-fork");
    git("remote", "add", "origin", remote);
    git("push", "-q", "origin", "main");
    const workflow = yaml.load(readFileSync(new URL("../.github/workflows/release-macos.yml", import.meta.url), "utf8"));
    const githubEnv = path.join(root, "github-env");
    const releaseApi = String.raw`
gh() {
  [[ "$1" == api && "$2" == --paginate && "$3" == "repos/$GITHUB_REPOSITORY/releases?per_page=100" && "$4" == --jq ]] || return 1
  [[ "$5" == '.[] | select(.draft == false and .prerelease == false) | .tag_name' ]] || return 1
  printf '%s\n' v8.0.0-fork
}
`;
    const run = (tag, script, envFile = githubEnv) => execFileSync("bash", ["-e", "-c", releaseApi + script], {
      cwd: repo,
      env: {
        ...process.env,
        GITHUB_REPOSITORY: "fixture/panel",
        GITHUB_SHA: git("rev-parse", `${tag}^{commit}`),
        RELEASE_TAG: tag,
        CODEX_PANEL_UPDATER_PUBLIC_KEY: "fixture",
        RUNNER_TEMP: root,
        GITHUB_ENV: envFile,
        GITHUB_STEP_SUMMARY: path.join(root, "summary.md"),
      },
      stdio: "pipe",
    });
    const macosWorkflow = yaml.load(readFileSync(new URL("../.github/workflows/build-release-macos.yml", import.meta.url), "utf8"));
    const buildSteps = [
      macosWorkflow.jobs["build-macos"].steps.find(step => step.name === "Prepare version from tag"),
      workflow.jobs["build-windows"].steps.find(step => step.name === "Prepare release version"),
    ];
    for (const step of buildSteps) {
      run("v8.0.2-fork", step.run, path.join(root, "build-env"));
      const notes = readFileSync(path.join(root, "release-notes.md"), "utf8");
      assert.match(notes, /当前版本\n  补充说明/);
      assert.match(notes, /v8\.0\.0-fork\.\.\.v8\.0\.2-fork/);
      assert.doesNotMatch(notes, /历史版本/);
    }
    git("restore", "--worktree", ".");
    writeFileSync(path.join(repo, "CHANGELOG.md"), read("CHANGELOG.md").replace("## 未发布\n", "## 未发布\n\n- 未来版本\n"));
    git("add", ".");
    git("commit", "-qm", "main advances during packaging");
    git("push", "-q", "origin", "main");
    writeFileSync(path.join(repo, "unrelated.txt"), "do not commit");
    const followUp = yaml.load(readFileSync(new URL("../.github/workflows/release-follow-up.yml", import.meta.url), "utf8"));
    assert.equal(followUp.jobs["sync-version"].needs, "validate-release");
    const script = followUp.jobs["sync-version"].steps.find(step => step.name === "Commit published version to main").run;
    // 发布成功后列表可能尚未返回当前版本，当前标签仍应归档。
    run("v8.0.2-fork", script);
    assert.equal(readFileSync(githubEnv, "utf8"), "RELEASE_DMG=Codex.Panel_8.0.2-fork_universal.dmg\nRELEASE_ARCHIVE=Codex.Panel_8.0.2-fork_universal.app.tar.gz\n");
    const head = git("rev-parse", "HEAD");
    assert.equal(git("rev-parse", "origin/main"), head);
    assert.deepEqual(git("diff-tree", "--no-commit-id", "--name-only", "-r", head).split("\n").sort(), ["CHANGELOG.md", "package-lock.json", "package.json", "runtime/Cargo.lock", "runtime/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/Cargo.toml", "src-tauri/tauri.conf.json"]);
    assert.match(git("log", "-1", "--format=%s"), /\[skip ci\]/);
    assert.equal(JSON.parse(readFileSync(path.join(repo, "package.json"))).version, "8.0.2-fork");
    const runtime = parse(read("runtime/Cargo.toml"));
    assert.equal(runtime.package.version, "8.0.2-fork");
    assert.equal(parse(read("runtime/Cargo.lock")).package.find(entry => entry.name === runtime.package.name).version, "8.0.2-fork");
    assert.equal(read("CHANGELOG.md"), "# 更新日志\n\n## 未发布\n\n- 未来版本\n\n## 8.0.2-fork\n\n- 当前版本\n  补充说明\n\n## 8.0.0-fork\n\n- 历史版本\n\n");
    run("v8.0.2-fork", script);
    run("v8.0.0-fork", script);
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.match(git("status", "--short"), /\?\? unrelated.txt/);
    // 上一版已经归档的内容也要参与去重，不能在新版说明中重新出现。
    git("tag", "v8.0.3-fork");
    writeFileSync(path.join(repo, "CHANGELOG.md"), read("CHANGELOG.md").replace("## 未发布\n", "## 未发布\n\n- 下一版本\n\n- 历史版本\n"));
    const notesPath = path.join(root, "next-notes.md");
    prepareForkRelease(repo, "v8.0.4-fork", notesPath);
    const notes = readFileSync(notesPath, "utf8");
    assert.equal(notes.match(/下一版本/g)?.length, 1);
    assert.doesNotMatch(notes, /未来版本|当前版本|历史版本/);
    writeFileSync(path.join(repo, "CHANGELOG.md"), read("CHANGELOG.md").replace("\n- 下一版本\n\n- 历史版本\n", ""));
    archivePublishedChangelogs(repo, "v8.0.3-fork");
    assert.ok(read("CHANGELOG.md").includes("## 未发布\n\n## 8.0.3-fork\n\n- 未来版本"));
    assert.equal(read("CHANGELOG.md").match(/## 8.0.2-fork/g)?.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
