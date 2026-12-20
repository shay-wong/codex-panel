function execute(source, dependencies, globals = {}) {
  const module = { exports: {} };
  const load = id => {
    assert.ok(id in dependencies, `unexpected module ${id}`);
    return dependencies[id];
  };
  load.d = (exports, getters) => {
    for (const [name, get] of Object.entries(getters)) Object.defineProperty(exports, name, { get });
  };
  vm.runInNewContext('(' + source + ')', globals)(module, module.exports, load);
  return module.exports;
}

let enabled = true;
const options = {model: 'gpt-6.3-astra', hostId: 'local', threadProvider: undefined, configProvider: undefined, serviceTier: null,
  models: [{model: 'gpt-6.3-astra', serviceTiers: [{id: 'priority'}]}, {model: 'unsupported', serviceTiers: [{id: 'standard'}]}]};
const dependencies = {
  react: {use() {}, useSyncExternalStore: (_, read) => read()},
  signal: {
    read(atom, key) {
      return {get: () => {
        if (atom === 'target') return {hostId: options.hostId, cwd: '/disposable'};
        if (atom === 'provider') return options.threadProvider;
        if (atom === 'config') {
          assert.equal(key.hostId, options.hostId);
          return {data: {model_provider: options.configProvider}};
        }
        return null;
      }};
    },
    readValue: signal => signal.get(),
  },
  scope: {target: () => ({hostId: options.hostId})}, access: {read: () => ({serviceTierAccess: {ultrafast: false, standard: true}})},
  model: {select: (models, selected) => models.find(model => model.model === selected)}, extra: {atom: 'extra'},
  'target-module': {atom: 'target'}, 'config-module': {atom: 'config'}, 'provider-module': {atom: 'provider'},
};
const settings = execute(fixtures.source, dependencies,
  {__codexPanelProviderUltrafastV1__: {subscribe() {}, getSnapshot: () => enabled}}).settings;
const menu = execute(fixtures.menu, {
  memo: {c: () => []}, access: dependencies.access, settings: {read: () => settings('thread', options)},
  view: {jsx: (type, props) => ({type, props})}, policy: {allowed: (tier, access) => tier !== 'ultrafast' || access?.ultrafast === true},
}).menu;
for (const provider of ['openai', undefined, 'custom']) {
  options.threadProvider = provider;
  const row = menu().props.children.find(row => row?.props.serviceTier === 'ultrafast');
  assert.equal(row.props.enabled, true);
  assert.equal(row.props.setServiceTier('ultrafast'), true);
  const request = JSON.parse(JSON.stringify({serviceTier: settings('thread', options).serviceTierSettings.serviceTierForRequest}));
  assert.equal(request.serviceTier, 'ultrafast');
  assert.equal(settings('thread', options).serviceTierSettings.selectedServiceTierForModel(options.model), 'ultrafast');
  assert.equal(settings('thread', options).serviceTierSettings.selectedServiceTierForModel('unsupported'), null);
}
for (const provider of ['', ' ', 1]) {options.threadProvider = provider;assert.equal(menu().props.children.some(row => row?.props.serviceTier === 'ultrafast'), false);}
options.threadProvider = 'openai';options.hostId = 'remote';
assert.equal(menu().props.children.some(row => row?.props.serviceTier === 'ultrafast'), false);
options.hostId = 'local';enabled = false;
assert.equal(menu().props.children.some(row => row?.props.serviceTier === 'ultrafast'), false);
assert.equal(settings('thread', options).serviceTierSettings.serviceTierForRequest, null);
assert.equal(settings('thread', options).serviceTierSettings.selectedServiceTierForModel(options.model), null);
enabled = true;options.model = 'unsupported';
assert.equal(menu().props.children.some(row => row?.props.serviceTier === 'ultrafast'), false);
assert.equal(settings('thread', options).serviceTierSettings.serviceTierForRequest, null);
