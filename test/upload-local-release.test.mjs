import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { uploadLocalRelease } from "../scripts/upload-local-release.mjs";

test("a delayed draft listing does not require a second package invocation", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "panel-release-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const tag = "v0.10.1-fork";
  const commit = "a".repeat(40);
  const assets = Array.from({ length: 6 }, (_, i) => path.join(directory, `asset-${i}`));
  const uploaded = await Promise.all(assets.map(async file => {
    const name = path.basename(file);
    await writeFile(file, name);
    return { name, state: "uploaded", size: name.length, digest: "sha256:" + createHash("sha256").update(name).digest("hex") };
  }));
  const draft = { id: 42, tag_name: tag, draft: true, prerelease: false, html_url: "https://example.test/untagged-42", assets: uploaded };
  const published = { ...draft, draft: false, html_url: "https://example.test/published" };
  let created = 0, reads = 0, patches = 0;
  const success = stdout => ({ status: 0, stdout });
  const spawn = t.mock.method(childProcess, "spawnSync", (command, args) => {
    if (command === "git" && args[0] === "ls-remote") return success(`${commit}\trefs/tags/${tag}`);
    assert.equal(command, "gh");
    if (args.includes("--paginate")) {
      const visible = created && ++reads > 1;
      return success(JSON.stringify([visible ? [draft] : []]));
    }
    if (args[0] === "release" && args[1] === "create") {
      created++;
      assert.ok(args.includes("--draft") && args.includes("--verify-tag"));
      assert.deepEqual(args.filter(arg => assets.includes(arg)), assets);
      return success(draft.html_url + "\n");
    }
    if (args.includes("PATCH")) {
      assert.ok(args.includes("repos/shay-wong/codex-panel/releases/42"));
      patches++;
      return success(JSON.stringify(published));
    }
    assert.fail(`Unexpected command: ${command} ${args.join(" ")}`);
  });
  syncBuiltinESMExports();
  t.after(() => { spawn.mock.restore(); syncBuiltinESMExports(); });

  const url = await uploadLocalRelease({ tag, commit, assets, notesPath: path.join(directory, "notes.md"), publish: true });
  assert.equal(url, published.html_url);
  assert.deepEqual({ created, reads, patches }, { created: 1, reads: 2, patches: 1 });
});
