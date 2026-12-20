import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../runtime/src/injector/assets/pet_runtime.js', import.meta.url), 'utf8');
const createPetAnimationRuntime = vm.runInThisContext(`(${source})`);

const pack = {
  petId: 'custom-pet', columns: 4, rows: 3, spritesheetUrl: 'data:image/webp;base64,fixture',
  animations: {
    idle: { frames: [[9, 1680], [10, 660]], loop: true },
    jumping: { frames: [[8, 938], [0, 59], [1, 58], [2, 59]], loop: false },
    running: { frames: [[4, 150], [5, 150]], loop: true },
    review: { frames: [[6, 180], [7, 180]], loop: false },
  },
  lookFrames: Array.from({length: 16}, (_, index) => index % 12),
};

test('replacing and removing imported data notifies renderer subscriptions', () => {
  const runtime = createPetAnimationRuntime([]);
  const original = { id: 'codex', assetRef: 'codex' };
  const catalog = [original];
  runtime.bindCatalog(catalog);
  let notified = 0;
  const unsubscribe = runtime.subscribe(() => notified++);
  runtime.setPacks([pack]);
  assert.equal(catalog[0], original);
  assert.equal(catalog[1].id, pack.petId);
  assert.equal(catalog[1].spritesheetUrl, pack.spritesheetUrl);
  assert.equal(runtime.isLocalPet(pack.petId), true);
  assert.equal(runtime.resolve(runtime.getSnapshot(), {petId: pack.petId}, 'running').pack, pack);
  assert.equal(runtime.resolve(runtime.getSnapshot(), {petId: pack.petId}, 'failed').frames, pack.animations.idle.frames);
  assert.deepEqual(runtime.resolve(runtime.getSnapshot(), {petId: pack.petId}, 'failed', {rowIndex: 10, columnIndex: 1}).frames, [[pack.lookFrames[9], 1]]);
  const idleOnly = { ...pack, name: 'Updated', animations: { idle: pack.animations.idle }, lookFrames: undefined };
  runtime.setPacks([idleOnly]);
  assert.equal(catalog[1].displayName, 'Updated');
  assert.deepEqual(runtime.resolve(runtime.getSnapshot(), {petId: pack.petId}, 'running', {rowIndex: 10, columnIndex: 1}).frames, [[9, 1]]);
  assert.equal(runtime.resolve(runtime.getSnapshot(), {petId: pack.petId}, 'running').frames, pack.animations.idle.frames);
  runtime.setPacks([{ ...idleOnly, builtinLumi: true }]);
  assert.equal(catalog[1].id, pack.petId, 'replacing a selected local pet with Lumi resources preserves its selectable identity');
  assert.equal(runtime.isLocalPet(pack.petId), true);
  runtime.setPacks([]);
  assert.deepEqual(catalog, [original]);
  assert.equal(runtime.isLocalPet(pack.petId), false);
  assert.equal(runtime.resolve(runtime.getSnapshot(), {petId: pack.petId}, 'running'), null);
  assert.equal(notified, 4);
  unsubscribe();
  runtime.setPacks([pack]);
  assert.equal(notified, 4);
});

test('animation music starts with the clip and stops on finish, cancellation or mute', async t => {
  const sounds = [], callbacks = new Map();
  let now = 0;
  const previousWindow = globalThis.window, previousAudio = globalThis.Audio;
  t.mock.method(performance, 'now', () => now);
  globalThis.window = {
    requestAnimationFrame(callback) { const id = Symbol(); callbacks.set(id, callback); return id; },
    cancelAnimationFrame(id) { callbacks.delete(id); },
  };
  globalThis.Audio = class {
    constructor(url) { this.url = url; this.currentTime = 0; this.paused = true; this.ended = false; sounds.push(this); }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  };
  t.after(() => { globalThis.window = previousWindow; globalThis.Audio = previousAudio; });
  const runtime = createPetAnimationRuntime([pack]);
  const animation = { pack, ...pack.animations.jumping, audioUrl: 'data:audio/mp4;base64,fixture' };
  const element = { style: {} };
  const tick = milliseconds => {
    now += milliseconds;
    const pending = [...callbacks.values()];
    callbacks.clear();
    for (const callback of pending) callback(now);
  };
  let stop = runtime.play(element, animation, false, false);
  assert.equal(sounds[0].paused, false);
  assert.equal(sounds[0].loop, false);
  assert.equal(callbacks.size, 0, 'the first frame waits for audio playback to start');
  await Promise.resolve();
  sounds[0].currentTime = 1.2;
  tick(1200);
  assert.equal(sounds[0].paused, true);
  assert.equal(element.style.backgroundPosition, '33.33333333333333% 100%');
  stop();
  stop = runtime.play(element, animation, false, false);
  stop();
  assert.equal(sounds[1].paused, true);
  stop = runtime.play(element, animation, false, false);
  runtime.setSoundEnabled(false);
  assert.equal(sounds[2].paused, true);
  tick(950);
  assert.equal(element.style.backgroundPosition, '0% 0%', 'muted playback continues with elapsed time');
  stop();
  for (const [reduced, still] of [[false, false], [true, false], [false, true]]) {
    runtime.play(element, { ...animation, still }, reduced, false)();
  }
  assert.equal(sounds.length, 3, 'muted animations do not create a player');
  runtime.setSoundEnabled(true);
  for (const [reduced, still] of [[true, false], [false, true]]) runtime.play(element, { ...animation, still }, reduced, false)();
  assert.equal(sounds.length, 3, 'still poses do not start music');
  stop = runtime.play(element, animation, false, true);
  assert.equal(sounds[3].loop, true);
  stop();
  assert.equal(callbacks.size, 0);
});

test('late paints follow the audio clock and silent playback keeps absolute elapsed time', async t => {
  const previousWindow = globalThis.window, previousAudio = globalThis.Audio;
  const callbacks = new Map(), sounds = [];
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  globalThis.window = {
    requestAnimationFrame(callback) { const id = Symbol(); callbacks.set(id, callback); return id; },
    cancelAnimationFrame(id) { callbacks.delete(id); },
  };
  globalThis.Audio = class {
    constructor() { this.currentTime = 0; this.paused = true; this.ended = false; sounds.push(this); }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  };
  t.after(() => { globalThis.window = previousWindow; globalThis.Audio = previousAudio; });
  const tick = value => {
    now = value;
    const pending = [...callbacks.values()];
    callbacks.clear();
    for (const callback of pending) callback(now);
  };
  const runtime = createPetAnimationRuntime([pack]);
  const animation = { pack, ...pack.animations.jumping, audioUrl: 'data:audio/mp4;base64,fixture' };
  const element = { style: {} };
  let stop = runtime.play(element, animation, false, false);
  await Promise.resolve();
  sounds[0].currentTime = 1.065;
  tick(1550);
  assert.equal(element.style.backgroundPosition, '66.66666666666666% 0%', 'a delayed paint skips to the frame matching audio time');
  runtime.setSoundEnabled(false);
  tick(1600);
  assert.equal(element.style.backgroundPosition, '33.33333333333333% 100%', 'muting preserves the media position before continuing silently');
  stop();
  stop = runtime.play(element, { ...animation, audioUrl: undefined }, false, false);
  tick(2665);
  assert.equal(element.style.backgroundPosition, '66.66666666666666% 0%');
  stop();
  runtime.setSoundEnabled(true);
  stop = runtime.play(element, animation, false, false);
  await Promise.resolve();
  sounds[1].currentTime = 1.065;
  sounds[1].paused = sounds[1].ended = true;
  tick(3465);
  tick(3765);
  assert.equal(element.style.backgroundPosition, '33.33333333333333% 100%', 'natural audio completion continues through the silent tail');
  stop();
  stop = runtime.play(element, animation, false, true);
  await Promise.resolve();
  sounds[2].currentTime = 0.955;
  tick(4720);
  assert.equal(element.style.backgroundPosition, '0% 0%');
  sounds[2].currentTime = 0.2;
  tick(4825);
  assert.equal(element.style.backgroundPosition, '66.66666666666666% 0%', 'a shorter audio loop does not skip the visual tail');
  tick(4879);
  assert.equal(element.style.backgroundPosition, '0% 100%', 'the whole visual cycle completes before restarting');
  stop();
});
