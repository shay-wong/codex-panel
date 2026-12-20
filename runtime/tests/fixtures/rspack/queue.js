function scopeFixture() {
  const read = (atom, keys, get) => {
    if (atom.kind === 'family') {
      if (!atom.values.has(keys[0])) atom.values.set(keys[0], atom.create(keys[0]));
      return atom.values.get(keys[0]);
    }
    if (atom.kind === 'derived') return atom.read(keys[0], { get });
    assert.equal(keys.length, 0, 'publication is a scalar signal');
    return atom.value;
  };
  const get = (atom, ...keys) => read(atom, keys, get);
  return {
    get,
    set(atom, value) {
      atom.value = value;
      for (const notify of [...atom.listeners]) notify();
    },
    watch(effect) {
      let cleanup;
      const dependencies = new Set();
      const clear = () => {
        for (const atom of dependencies) atom.listeners.delete(run);
        dependencies.clear();
        cleanup?.();
        cleanup = undefined;
      };
      const run = () => {
        clear();
        const tracked = (atom, ...keys) => {
          if (atom.listeners) { dependencies.add(atom); atom.listeners.add(run); }
          return read(atom, keys, tracked);
        };
        cleanup = effect({ get: tracked });
      };
      run();
      return clear;
    },
  };
}

function harness() {
  const scope = scopeFixture(), key = { hostId: 'local', threadId: 'fixture-thread' };
  const coreMessages = [{ id: 'queued-before-reload' }], snapshots = [], subscriptions = [], active = new Set();
  let mainReady = false;
  const version = { value: '0.169.0-fixture', listeners: new Set() };
  const rpc = {
    subscribe({ type, key: thread, field, listener }) {
      assert.equal(type, 'thread');
      assert.equal(thread, key);
      assert.equal(field, 'queuedMessages');
      const entry = { disposed: 0 };
      subscriptions.push(entry);
      active.add(entry);
      assert.equal(active.size, 1, 'old RPC subscription is disposed before resubscribing');
      listener(mainReady && version.value ? coreMessages : []);
      return () => { entry.disposed++; active.delete(entry); };
    },
  };
  const reactive = {
    T1: (_scope, create) => ({ kind: 'family', create, values: new Map() }),
    A4: (_scope, read, mount) => ({ kind: 'derived', read, mount }),
    i1: (_scope, read) => ({ kind: 'derived', read }),
    un: (_scope, read) => ({ kind: 'derived', read }),
    vP: (_scope, initial) => ({ value: initial(), listeners: new Set() }),
  };
  const dependencies = {
    SZCv: () => Object.is, zTeN: reactive, DBCl: { sx6: message => message.id },
    bBSc: { j: (_scope, thread, subscribe, onData) => subscribe({ rpc }, thread, onData) },
    vdpW: {}, Ryoj: { L() {} }, OWtl: { u: Symbol('scope') }, GaA7: {},
    rljs: { kA: { kind: 'derived', read: () => ({ appServerVersion$: version }) } },
  };
  const sources = { MYVk: queueSource, jMec: publicationSource, CfsC: versionSource, other: otherSource };
  const plan = {
    patches: { MYVk: [{ before: queueSource, after: rewritten, features: ['queue'] }] },
    prepared: { queue: true }, chunks: {}, nativeServices: {}, nativeUpdate: {},
  };
  const table = Object.fromEntries(Object.entries(sources).map(([id, source]) => [id, vm.runInNewContext(`(${source})`)]));
  const cache = new Map();
  const load = id => {
    if (id in dependencies) return dependencies[id];
    if (!cache.has(id)) {
      const module = { exports: {} };
      cache.set(id, module);
      load.m[id](module, module.exports, load);
    }
    return cache.get(id).exports;
  };
  load.n = value => () => value;
  load.d = (exports, getters, values = {}) => {
    for (const [name, getter] of Object.entries(getters)) Object.defineProperty(exports, name, { get: getter });
    Object.assign(exports, values);
  };
  load.m = createCodexRspackRuntime(plan).wrapFactories(table, load);
  const published = load('jMec').L, queue = load('MYVk').Ax;
  const stop = queue.mount(key, { get: scope.get, set: value => snapshots.push(value), scope });
  return {
    active, published, stop,
    messages: () => scope.get(queue, key),
    publish(ready) {
      mainReady = ready;
      scope.set(published, { hasEvaluations: ready, defaultEnableFeatures: {} });
    },
  };
}

const adapted = harness();
assert.equal(adapted.messages().length, 0);
adapted.publish(true);
assert.equal(adapted.messages().length, 1);
adapted.publish(false);
assert.equal(adapted.messages().length, 0);
adapted.publish(true);
assert.equal(adapted.active.size, 1);
adapted.stop();
assert.equal(adapted.active.size, 0);
assert.equal(adapted.published.listeners.size, 0);
