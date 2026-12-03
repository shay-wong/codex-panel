import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../src-tauri/src/macos_ipc.js', import.meta.url), 'utf8');

test('macOS preferences use one authenticated native message without a protocol fetch', () => {
  const sent = [];
  const window = { __TAURI_INTERNALS__: {}, ipc: { postMessage: body => sent.push(JSON.parse(body)) } };
  vm.runInNewContext(source.replace('__INVOKE_KEY__', JSON.stringify('fixture-key')), { window });
  window.__TAURI_INTERNALS__.postMessage({ cmd: 'set_launcher_preference', callback: 7, error: 8,
    payload: { key: 'threadUsageAboveComposer', enabled: false }, options: { headers: { 'X-Test': 'value' } } });
  assert.deepEqual(sent, [{ cmd: 'set_launcher_preference', callback: 7, error: 8,
    payload: { key: 'threadUsageAboveComposer', enabled: false },
    options: { headers: { 'X-Test': 'value' }, customProtocolIpcBlocked: true }, __TAURI_INVOKE_KEY__: 'fixture-key' }]);
});

test('native messages preserve Tauri file bytes, maps and channel serialization', () => {
  const sent = [];
  const window = { __TAURI_INTERNALS__: {}, ipc: { postMessage: body => sent.push(JSON.parse(body)) } };
  const context = vm.createContext({ window });
  vm.runInContext(source.replace('__INVOKE_KEY__', '"fixture-key"'), context);
  vm.runInContext(`window.__TAURI_INTERNALS__.postMessage({cmd:'fixture',callback:1,error:2,payload:{
    bytes:new Uint8Array([0,255]),buffer:new Uint8Array([3,4]).buffer,map:new Map([['name','测试']]),
    channel:{__TAURI_TO_IPC_KEY__(){return '__CHANNEL__:9'}}}})`, context);
  assert.deepEqual(sent[0].payload, { bytes: [0, 255], buffer: [3, 4], map: { name: '测试' }, channel: '__CHANNEL__:9' });
});
