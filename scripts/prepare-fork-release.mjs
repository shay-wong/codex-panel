#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "smol-toml";
import { releaseMetadata } from "./release-metadata.mjs";

function changelogEntries(content) {
  return content.split(/\n(?=- )/).map(entry => entry.split(/^## /m)[0].trim()).filter(entry => entry.startsWith("- "));
}

function changelogAtTag(git, tag) {
  // 已发布标签保留原中文路径，迁移后仍用同一语言去重和归档。
  const files = git("ls-tree", "--name-only", tag, "--", "CHANGELOG.md", "CHANGELOG.zh-CN.md").split("\n");
  const file = files.includes("CHANGELOG.zh-CN.md") ? "CHANGELOG.zh-CN.md" : files.find(file => file === "CHANGELOG.md");
  return file ? git("show", `${tag}:${file}`) : "";
}

export function prepareForkRelease(root, tag, notesPath, publishedTags) {
  const version = tag?.startsWith("v") ? tag.slice(1) : "";
  const metadata = releaseMetadata(version, tag, ["arm64", "x86_64"]);
  const read = (file) => readFileSync(path.join(root, file), "utf8");
  const json = (file) => JSON.parse(read(file));
  const pkg = json("package.json");
  const lock = json("package-lock.json");
  const tauri = json("src-tauri/tauri.conf.json");
  // 启动器和原生运行时是两个 crate，同一发布标签必须同时更新各自的锁文件。
  const crates = ["src-tauri", "runtime"].map(directory => {
    const cargo = parse(read(`${directory}/Cargo.toml`));
    const cargoLock = parse(read(`${directory}/Cargo.lock`));
    assert.ok(cargoLock.package.some(entry => entry.name === cargo.package.name),
      `Application package missing from ${directory}/Cargo.lock`);
    return { directory, name: cargo.package.name };
  });
  pkg.version = lock.version = lock.packages[""].version = tauri.version = version;

  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  const previous = git("tag", "--merged", "HEAD", "--sort=-version:refname")
    .split("\n").find(value => value !== tag && (!publishedTags || publishedTags.has(value))
      && /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-fork$/.test(value));
  // 合并冲突可能把本次条目放到已归档版本段。比较完整的当前日志与上一个
  // 发布标签，既能收录这类条目，也不会重复带入已经发布的历史条目。
  const currentEntries = changelogEntries(read("CHANGELOG.md"));
  const oldEntries = new Set(previous ? changelogEntries(changelogAtTag(git, previous)) : []);
  const changes = currentEntries.filter(entry => !oldEntries.has(entry));
  const notes = `## 更新内容\n\n${changes.join("\n\n") || "- 本次无新增更新日志条目。"}`;
  const compare = previous ? `\n\nhttps://github.com/shay-wong/codex-panel/compare/${previous}...${tag}` : "";
  writeFileSync(notesPath, `${notes}${compare}\n`);
  for (const [file, value] of [["package.json", pkg], ["package-lock.json", lock], ["src-tauri/tauri.conf.json", tauri]]) {
    writeFileSync(path.join(root, file), `${JSON.stringify(value, null, 2)}\n`);
  }
  // 保留 Cargo 文件注释与排版，仅替换已解析确认的应用版本。
  for (const { directory, name } of crates) for (const file of [`${directory}/Cargo.toml`, `${directory}/Cargo.lock`]) {
    let updated = 0;
    const content = read(file).split(/(?=^\[)/m).map(block => {
      if (!/^\[\[?package\]\]?\s*$/m.test(block.split("\n")[0])) return block;
      const entry = parse(block).package;
      if ((Array.isArray(entry) ? entry[0] : entry)?.name !== name) return block;
      updated++;
      return block.replace(/^(version\s*=\s*)"[^"]+"/m, `$1"${version}"`);
    }).join("");
    assert.equal(updated, 1, `Expected one application package in ${file}`);
    writeFileSync(path.join(root, file), content);
  }
  return metadata;
}

// 发布标签固定本次范围，不能把发布期间 main 新增的条目提前归档。
export function archivePublishedChangelogs(root, tag, publishedTags) {
  releaseMetadata(tag.replace(/^v/, ""), tag, ["arm64", "x86_64"]);
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  // 当前发布作业已成功，发布列表更新前也可以归档本次标签。
  const tags = git("tag", "--merged", tag, "--sort=version:refname").split("\n")
    .filter(value => (value === tag || !publishedTags || publishedTags.has(value))
      && /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-fork$/.test(value));
  const file = "CHANGELOG.md", heading = "未发布";
  const filename = path.join(root, file);
  const content = readFileSync(filename, "utf8");
  const marker = `## ${heading}\n`;
  const start = content.indexOf(marker);
  assert.ok(start >= 0, `Missing ${heading} in ${file}`);
  const bodyStart = start + marker.length;
  const next = content.slice(bodyStart).search(/^## /m);
  const end = next < 0 ? content.length : bodyStart + next;
  const pending = changelogEntries(content.slice(bodyStart, end));
  const remaining = new Set(pending);
  const sections = [];
  for (const releasedTag of tags) {
    const snapshot = changelogAtTag(git, releasedTag);
    const section = snapshot.split(marker)[1]?.split(/^## /m)[0] ?? "";
    const released = changelogEntries(section).filter(entry => remaining.has(entry));
    if (!released.length) continue;
    const version = releasedTag.slice(1);
    assert.ok(!content.split("\n").some(line => line === `## ${version}` || line.startsWith(`## ${version} —`)), `Version ${version} already exists while entries remain unreleased in ${file}`);
    sections.unshift(`## ${version}\n\n${released.join("\n\n")}\n\n`);
    released.forEach(entry => remaining.delete(entry));
  }
  const rest = pending.filter(entry => remaining.has(entry));
  writeFileSync(filename, content.slice(0, bodyStart) + "\n" + (rest.length ? rest.join("\n\n") + "\n\n" : "") + sections.join("") + content.slice(end));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tag, notesPath, mode] = process.argv.slice(2);
  if (!tag || !notesPath) throw new Error("Usage: prepare-fork-release.mjs <vX.Y.Z-fork> <release-notes.md>");
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const releaseHistory = process.env.CODEX_PANEL_PUBLISHED_RELEASE_TAGS;
  const publishedTags = releaseHistory === undefined ? undefined : new Set(releaseHistory.split(/\r?\n/));
  const metadata = prepareForkRelease(root, tag, notesPath, publishedTags);
  if (mode === "--archive-changelog") archivePublishedChangelogs(root, tag, publishedTags);
  if (process.env.GITHUB_ENV) {
    appendFileSync(process.env.GITHUB_ENV, `RELEASE_DMG=${metadata.assetNames[0]}\nRELEASE_ARCHIVE=${metadata.archive}\n`);
  }
  console.log(`Prepared ${tag} in the build checkout; no commit or tag was created.`);
}
