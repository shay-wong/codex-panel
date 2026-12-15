function attachUltrafastCatalog(runtime) {
  runtime.prepareCatalog = async (hostId, method, params, readNative) => {
    if (!["thread/start", "thread/resume"].includes(method)) return params;
    // 仅记录阶段和布尔状态，便于排查真实启动路径，不记录提示词、目录或凭据。
    const status = runtime.catalogStatus = { method, stage: "skipped", enabled: runtime.getSnapshot(), local: hostId === "local" };
    if (!runtime.getSnapshot() || hostId !== "local"
      || !params || typeof params !== "object" || Array.isArray(params)) return params;
    // 原生扩展把 thread/start 参数放在 request 中，外层实验标记必须原样保留。
    const wrapped = method === "thread/start" && params.request != null
      && typeof params.request === "object" && !Array.isArray(params.request);
    const request = wrapped ? params.request : params;
    const config = request.config;
    // 调用方显式指定的目录优先；非法配置交给原生校验，不在这里替换。
    if (config != null && (typeof config !== "object" || Array.isArray(config)
      || Object.hasOwn(config, "model_catalog_json") || Object.hasOwn(config, "profile")
      || Object.keys(config).some(key => key === "model_providers" || key.startsWith("model_providers.")))) {
      status.stage = "explicit-config";
      return params;
    }
    status.stage = "resolving-scope";
    let scope = { ...request, modelProvider: request.modelProvider ?? config?.model_provider };
    // 恢复请求可能省略服务商；必须沿用原会话，不能套用工作区当前默认值。
    if ((!scope.cwd || !scope.modelProvider) && method === "thread/resume" && scope.threadId && readNative) {
      const { thread } = await readNative("thread/read", { threadId: scope.threadId, includeTurns: false });
      scope = { ...scope, cwd: scope.cwd || thread.cwd, modelProvider: scope.modelProvider ?? thread.modelProvider };
    }
    if (!scope.cwd) { status.stage = "missing-workspace"; return params; }
    let resolve = runtime.resolveCatalog ?? globalThis.__codexPanelInjection__?.prepareUltrafastCatalog;
    // 启动预热可能早于宿主接口注册；不能先放行，否则核心会缓存缺少速度档位的目录。
    const deadline = Date.now() + 35_000;
    status.stage = "waiting-for-host";
    while (!resolve && runtime.getSnapshot()) {
      if (Date.now() >= deadline) throw new Error("Codex 模型目录桥接尚未就绪，请重启 Codex 后重试");
      await new Promise(ready => setTimeout(ready, 25));
      resolve = runtime.resolveCatalog ?? globalThis.__codexPanelInjection__?.prepareUltrafastCatalog;
    }
    if (!runtime.getSnapshot()) return params;
    status.stage = "preparing";
    const { catalogPath } = await resolve({ cwd: scope.cwd, modelProvider: scope.modelProvider });
    if (!catalogPath || !runtime.getSnapshot()) return params;
    status.stage = "prepared";
    // 每次按会话目录读取当前源，保留项目配置及刚保存的模型设置。
    const prepared = { ...request, config: { ...config, model_catalog_json: catalogPath } };
    return wrapped ? { ...params, request: prepared } : prepared;
  };
  runtime.RequestSpeedPicker ??= function RequestSpeedPicker({
    panelPicker: Picker, panelReact: React, panelSpeedScope: [conversationId, hostId, cwd], ...props
  }) {
    const enabled = React.useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
    const threadId = conversationId?.replace(/^local:/, "") || null;
    const { model, open } = props;
    const bridge = globalThis.__codexPanelInjection__?.requestSpeed;
    const eligible = enabled && hostId === "local" && !!bridge && !props.serviceTierOptionsLoading
      && props.serviceTierOptions?.length === 0;
    const key = JSON.stringify([threadId, hostId, cwd, model]);
    const version = React.useRef(0);
    const [choice, setChoice] = React.useState(null);
    const [error, setError] = React.useState(null);
    React.useEffect(() => {
      const current = ++version.current;
      if (eligible) {
        bridge({ threadId, cwd, model }).then(result => {
          if (version.current === current) setChoice(result?.scope ? { ...result, key } : null);
        }).catch(() => { if (version.current === current) setChoice(null); });
      }
      return () => { ++version.current; };
    }, [bridge, eligible, key, open]);
    if (!eligible || choice?.key !== key) return React.createElement(Picker, props);

    // 控件、图标、快捷键和勾号都由 Codex 绘制。自定义 API 的档位说明以服务商实际响应为准。
    const chinese = /^zh(?:-|$)/i.test(globalThis.document?.documentElement?.lang ?? "");
    const options = [
      { value: null, iconKind: null, label: { id: "serviceTier.standard.label", defaultMessage: "Standard" },
        description: { id: "serviceTier.standard.description", defaultMessage: "Default speed" } },
      { value: "priority", iconKind: choice.fastOnly ? "fast" : null, label: { id: "serviceTier.fast.label", defaultMessage: "Fast" },
        description: chinese ? "向服务商请求快速档位" : "Request the fast tier from your provider" },
    ];
    if (!choice.fastOnly) {
      options.push({ value: "ultrafast", iconKind: "ultrafast", label: { id: "serviceTier.ultrafast.label", defaultMessage: "Ultrafast" },
        description: chinese ? "向服务商请求超快档位" : "Request the ultrafast tier from your provider" });
    }
    const select = async tier => {
      if (choice.saving) return;
      const current = ++version.current;
      setError(null);
      setChoice({ ...choice, saving: true });
      try {
        const saved = await bridge({ threadId, cwd, model, scope: choice.scope, tier });
        if (saved?.scope !== choice.scope || saved.tier !== tier) throw new Error("Request speed changed");
        if (version.current === current) setChoice({ ...saved, key });
      } catch {
        if (version.current === current) {
          setChoice({ ...choice, saving: false });
          setError(key);
        }
      }
    };
    const icon = choice.tier === "priority" ? "fast" : choice.tier;
    const picker = React.createElement(Picker, {
      ...props, serviceTierOptions: options, serviceTierOptionsLoading: choice.saving === true,
      selectedServiceTier: choice.tier, onSelectServiceTier: select,
      modelPickerTriggerConfig: props.modelPickerTriggerConfig && { ...props.modelPickerTriggerConfig, selectedServiceTierIconKind: icon },
    });
    return error === key ? React.createElement(React.Fragment, null, picker,
      React.createElement("span", { role: "alert" }, chinese ? "请求速度保存失败，请重试。" : "Could not save the request speed. Try again.")) : picker;
  };
  return runtime;
}
