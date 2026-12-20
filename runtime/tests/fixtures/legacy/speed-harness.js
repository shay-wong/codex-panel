function fixture(patched, enabled, modelId = "gpt-6-astra") {
  let providerValue = "custom", threadProvider, hostId = "local", tier = null;
  const model = {model: modelId, serviceTiers: [{id: "priority", name: "Fast"}]};
  const access = {fast: true, ultrafast: false};
  const runtime = createCodexProviderQuotaRuntime(enabled), memo = [];
  const saves = [];
  const scope = {
    __codexPanelProviderUltrafastV1__: runtime,
    react: {use() {}, useSyncExternalStore: (_, get) => get()}, hostContext: {},
    provider: "provider", config: "config", threadTier: "tier",
    cache: () => memo, context: () => ({hostId, cwd: "/disposable"}),
    query: key => key === "provider" ? threadProvider : key === "config" ? {data: {model_provider: providerValue}} : tier,
    account: () => ({serviceTierAccess: access}),
    catalog: {models: [model]}, state: {model: modelId}, model,
    findModel: (models, name) => models.find(model => model.model === name),
    allowed: (value, access) => value == null || access?.[value === "ultrafast" ? "ultrafast" : "fast"] === true,
    normalize: (_, value, access) => value == null || scope.allowed(value, access) ? value : null,
    selected: (model, tier) => model.serviceTiers.find(item => item.id === tier)?.id ?? null,
    supported: (model, tier) => model.serviceTiers.some(item => item.id === tier),
    options: model => [{value: null}, ...model.serviceTiers.map(item => ({value: item.id}))],
    save: async value => {tier = value; saves.push(value); return true;},
  };
  const context = vm.createContext(scope);
  vm.runInContext(patched, context);
  return { runtime, saves, scope, menu: () => context.menu("thread"), settings: () => context.wrapper("thread"),
    provider: value => {providerValue=value;}, thread: value => {threadProvider=value;}, host: value => {hostId=value;} };
}
