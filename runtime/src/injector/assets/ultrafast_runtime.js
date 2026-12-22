function attachUltrafastCatalog(runtime) {
  // 菜单和提交入口共享宿主的 ComposerScope.node。预热请求不代表用户提交。
  const drafts = runtime.draftSpeeds ??= new WeakMap();
  runtime.withDraftSpeed = (composer, start) => async request => {
    const node = composer?.node;
    const draft = drafts.get(node);
    const base = request.baseParams;
    const model = base?.collaborationMode?.settings?.model ?? base?.model;
    if (!draft || !runtime.getSnapshot() || request.hostId !== "local"
      || base?.serviceTier != null || base?.serviceTierForTurn != null
      || (model && model !== draft.model)) return start(request);
    // 宿主会在创建会话时就确定首轮档位。重查当前模型和服务商，避免沿用过期选择。
    const bridge = globalThis.__codexPanelInjection__?.requestSpeed;
    let current;
    try {
      current = await bridge({ threadId: null, model: draft.model, cwd: base?.cwd || undefined });
    } catch {
      return start(request);
    }
    if (current?.scope !== draft.scope || drafts.get(node) !== draft || !runtime.getSnapshot()) return start(request);
    return start({
      ...request,
      baseParams: { ...base, serviceTier: draft.tier },
      async afterConversationCreated(id, ...rest) {
        const threadId = typeof id === "string" && id.replace(/^local:/, "");
        if (threadId && drafts.get(node) === draft && runtime.getSnapshot()) {
          drafts.delete(node);
          try {
            // 宿主在首轮发送前等待此回调。只提交档位和标识，不传入消息内容。
            await bridge({ ...draft, threadId, fromDraft: true });
          } catch {
            // 保存失败仍执行原生回调，不能阻止创建会话。
          }
        }
        return request.afterConversationCreated?.(id, ...rest);
      },
    });
  };
  runtime.prepareCatalog = async (hostId, method, params, readNative) => {
    if (runtime.storeCatalogOnly) return params;
    if (method === "turn/start") {
      // 原生输入框与 Panel 都在请求入队前经过这里。只传查档所需的字段。
      if (!runtime.bundledCua || !runtime.getSnapshot() || hostId !== "local") return params;
      const request = params?.request ?? params;
      if (!request?.threadId || request.serviceTierForTurn != null || request.serviceTier != null
        || params.serviceTierForTurn != null || params.serviceTier != null) return params;
      try {
        const choice = await globalThis.__codexPanelInjection__?.requestSpeed?.({
          threadId: request.threadId,
          model: request.collaborationMode?.settings?.model ?? request.model ?? undefined,
          cwd: request.cwd || undefined,
          forTurn: true,
        });
        if (runtime.getSnapshot() && (choice?.tier === "priority" || choice?.tier === "ultrafast")) {
          const prepared = { ...request, serviceTierForTurn: choice.tier };
          return request === params ? prepared : { ...params, request: prepared };
        }
      } catch {
        // 速度偏好暂时不可用时，仍发送原请求。
      }
      return params;
    }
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
    panelPicker: Picker, panelReact: React, panelSpeedScope: [conversationId, hostId, cwd], panelComposer, ...props
  }) {
    const enabled = React.useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
    const threadId = conversationId?.replace(/^local:/, "") || null;
    const node = threadId ? null : panelComposer?.node;
    const { model, open } = props;
    const bridge = globalThis.__codexPanelInjection__?.requestSpeed;
    const eligible = !runtime.storeCatalogOnly && enabled && hostId === "local" && !!bridge && !props.serviceTierOptionsLoading
      && props.serviceTierOptions?.length === 0 && (threadId !== null || node != null);
    const key = JSON.stringify([threadId, hostId, cwd, model]);
    const version = React.useRef(0);
    const [choice, setChoice] = React.useState(null);
    const [error, setError] = React.useState(null);
    React.useEffect(() => {
      const current = ++version.current;
      if (eligible) {
        bridge({ threadId, cwd, model }).then(result => {
          if (version.current !== current) return;
          const draft = drafts.get(node);
          const tier = threadId ? result?.tier : draft?.scope === result?.scope ? draft?.tier : null;
          setChoice(result?.scope ? { scope: result.scope, tier, key, node } : null);
        }).catch(() => { if (version.current === current) setChoice(null); });
      }
      return () => { ++version.current; };
    }, [bridge, eligible, key, node, open]);
    if (!eligible || choice?.key !== key || choice.node !== node) return React.createElement(Picker, props);

    // 控件、图标、快捷键和勾号都由 Codex 绘制。自定义 API 的档位说明以服务商实际响应为准。
    const chinese = /^zh(?:-|$)/i.test(globalThis.document?.documentElement?.lang ?? "");
    const options = [
      { value: null, iconKind: null, label: { id: "serviceTier.standard.label", defaultMessage: "Standard" },
        description: { id: "serviceTier.standard.description", defaultMessage: "Default speed" } },
      { value: "priority", iconKind: null, label: { id: "serviceTier.fast.label", defaultMessage: "Fast" },
        description: chinese ? "向服务商请求快速档位" : "Request the fast tier from your provider" },
      { value: "ultrafast", iconKind: "ultrafast", label: { id: "serviceTier.ultrafast.label", defaultMessage: "Ultrafast" },
        description: chinese ? "向服务商请求超快档位" : "Request the ultrafast tier from your provider" },
    ];
    const select = async tier => {
      if (choice.saving) return;
      const current = ++version.current;
      setError(null);
      if (!threadId) {
        if (tier == null) drafts.delete(node);
        else drafts.set(node, { model, scope: choice.scope, tier });
        setChoice({ ...choice, tier });
        return;
      }
      setChoice({ ...choice, saving: true });
      try {
        const saved = await bridge({ threadId, cwd, model, scope: choice.scope, tier });
        if (saved?.scope !== choice.scope || saved.tier !== tier) throw new Error("Request speed changed");
        if (version.current === current) setChoice({ ...saved, key, node });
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
