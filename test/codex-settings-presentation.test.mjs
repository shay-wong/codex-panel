import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../runtime/src/injector/assets/settings_runtime.js', import.meta.url), 'utf8');
const createLayoutPreferenceRuntime = vm.runInNewContext(`${source}\ncreateLayoutPreferenceRuntime`);

test('settings presentation follows live preferences and can restore the native choice', () => {
  const runtime = createLayoutPreferenceRuntime();
  let changes = 0;
  const unsubscribe = runtime.subscribe(() => changes++);
  assert.equal(runtime.getSnapshot(), 'system');
  runtime.setMode('dialog');
  runtime.setMode('dialog');
  assert.equal(runtime.getSnapshot(), 'dialog');
  assert.equal(changes, 1);
  runtime.setMode('page');
  assert.equal(runtime.getSnapshot(), 'page');
  runtime.setMode('system');
  assert.equal(runtime.getSnapshot(), 'system');
  unsubscribe();
  runtime.setMode('dialog');
  assert.equal(changes, 3);
});
