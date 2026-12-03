import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readCodexRspack, readCodexRspackIdentity } from '../scripts/codex-rspack-source.mjs';

async function writeArchive(file, id) {
  const sources = {
    'webview/index.html': `<script type="module" src="/assets/${id}.js"></script>`,
    [`webview/assets/${id}.js`]: 'const load=()=>{};export{load as __webpack_require__};',
    'webview/assets/async/chunk.js': `export const __rspack_esm_ids=[1];export const __webpack_modules__={${id}(module){module.exports="${id}"}};`,
  };
  const header = { files: {} }, bodies = [];
  let offset = 0;
  for (const [name, source] of Object.entries(sources)) {
    const segments = name.split('/'), body = Buffer.from(source);
    let tree = header;
    for (const segment of segments.slice(0, -1)) tree = tree.files[segment] ??= { files: {} };
    tree.files[segments.at(-1)] = { offset: String(offset), size: body.length };
    bodies.push(body); offset += body.length;
  }
  const json = Buffer.from(JSON.stringify(header)), prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(json.length + 8, 4); prefix.writeUInt32LE(json.length, 12);
  await writeFile(file, Buffer.concat([prefix, json, ...bodies]));
}

test('split webview archive takes precedence and owns the renderer cache identity', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'panel-split-archive-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const app = path.join(root, 'Codex.app'), resources = path.join(app, 'Contents/Resources');
  await mkdir(resources, { recursive: true });
  const oldArchive = path.join(resources, 'app.asar'), rendererArchive = path.join(resources, 'webview.asar');
  await writeArchive(oldArchive, 'old');
  const legacy = await readCodexRspackIdentity(app);
  assert.equal(path.basename(legacy.archive), 'app.asar');
  assert.ok((await readCodexRspack(app)).factories.has('old'));

  await writeArchive(rendererArchive, 'split');
  const first = await readCodexRspackIdentity(app);
  assert.equal(path.basename(first.archive), 'webview.asar');
  const catalog = await readCodexRspack(app);
  assert.equal(catalog.main.urlPath, '/assets/split.js');
  assert.ok(catalog.factories.has('split'));
  assert.equal(catalog.factories.has('old'), false);

  await writeArchive(oldArchive, 'other');
  assert.equal((await readCodexRspackIdentity(app)).key, first.key);
  await writeArchive(rendererArchive, 'newer');
  assert.notEqual((await readCodexRspackIdentity(app)).key, first.key);
  assert.ok((await readCodexRspack(app)).factories.has('newer'));
});

test('an unreadable split archive does not silently fall back to app.asar', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'panel-broken-split-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const app = path.join(root, 'Codex.app'), resources = path.join(app, 'Contents/Resources');
  await mkdir(resources, { recursive: true });
  await writeArchive(path.join(resources, 'app.asar'), 'old');
  await writeFile(path.join(resources, 'webview.asar'), 'broken');
  await assert.rejects(readCodexRspack(app), /内容不完整/);
});
