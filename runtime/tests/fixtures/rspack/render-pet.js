function render(source, packs, { petId = pack.petId, state = 'idle', hover = false, reduced = false, lookFrame } = {}) {
  const element = { style: {} }, effects = [], timers = new Map(), animationFrames = new Map(), hoverChanges = [];
  let timerId = 0, now = 0;
  const modules = {
    ABep: { jsx: (tag, props) => ({ tag, props }) },
    on57: { A: (...classes) => classes.filter(Boolean).join(' ') },
    IjbW: { I: () => reduced },
    zd8w: {
      useState: () => [hover, value => hoverChanges.push(value)],
      useRef: () => ({ current: element }),
      useEffect: effect => effects.push(effect),
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    },
  };
  const exports = {};
  const require = id => { assert.ok(modules[id], id); return modules[id]; };
  require.d = (target, getters) => Object.entries(getters).forEach(([key, get]) => Object.defineProperty(target, key, { get }));
  const context = vm.createContext({
    window: {
      setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
      clearTimeout: id => timers.delete(id),
      requestAnimationFrame(callback) { const id = ++timerId; animationFrames.set(id, callback); return id; },
      cancelAnimationFrame: id => animationFrames.delete(id),
    },
    performance: { now: () => now },
    packs,
  });
  vm.runInContext(`globalThis.__codexPanelPetAnimations__=(${createPetAnimationRuntime})(packs)`, context);
  vm.runInContext(`(${source})`, context)({}, exports, require);
  const output = exports.bH({
    source: { petId, spriteRowCount: 11, spritesheetUrl: 'native.webp' },
    assetMap: {}, state, lookFrame, respondToHover: true,
  });
  return { output, element, timers, animationFrames, hoverChanges, cleanup: effects.at(-1)(),
    advance(milliseconds) {
      now += milliseconds;
      const callbacks = [...animationFrames.values()];
      animationFrames.clear();
      for (const callback of callbacks) callback(now);
    },
  };
}
