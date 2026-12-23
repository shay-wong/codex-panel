function createBottomTerminalRuntime(layout = 'bottom') {
  let controllerConfig, legacy, view, launch, terminalType;
  const scopes = new Set();
  const api = {
    layout, layout$: null, bottomController: null, bottomOpen$: null, height$: null,
    get enabled() { return api.layout === 'bottom'; },
    get panelId() { return api.enabled ? 'bottom' : 'right'; },
    get controller() { return api.enabled ? api.bottomController : controllerConfig?.rightController; },
    get open$() { return api.enabled ? api.bottomOpen$ : controllerConfig?.rightOpen$; },
    Header: ({ children }) => children,
    configureController(config) {
      if (controllerConfig) return;
      controllerConfig = config;
      api.layout$ = config.signal(config.routeScope, 0);
      api.bottomOpen$ = config.signal(config.routeScope, false);
      api.height$ = config.signal(config.routeScope, 260);
      api.bottomController = config.createController({
        panelId: 'bottom', singleTab: false,
        getPanelOpenSignal: () => api.bottomOpen$,
        setPanelOpen: (scope, open) => api.setBottomOpen(scope, open),
      });
    },
    configureLegacy(config) {
      legacy = config;
      api.layout$ ??= config.signal(config.routeScope, 0);
    },
    trackScope(scope) { scopes.add(scope); },
    readLayout(scope, get = scope.get) { scopes.add(scope); get(api.layout$); return api.layout; },
    legacyLayout(scope, get, nativeDefault) {
      const layout = api.readLayout(scope, get);
      return layout === 'system' ? nativeDefault : layout;
    },
    setLayout(layout) {
      if (!['system', 'bottom', 'right'].includes(layout) || layout === api.layout) return;
      const previous = [...scopes].map(scope => [scope, legacy ? legacy.getLayout(scope) : api.panelId]);
      api.layout = layout;
      for (const [scope, from] of previous) {
        scope.set(api.layout$, value => value + 1);
        const to = legacy ? legacy.getLayout(scope) : api.panelId;
        if (from !== to) moveTerminals(scope, from, to);
      }
    },
    configureView(config) { view ??= { ...config, BottomSlot: config.React.createContext(null) }; },
    registerLaunch(callback, type) { launch = callback; terminalType = type; },
    setBottomOpen(scope, open) {
      scope.set(api.bottomOpen$, open);
      if (!open && controllerConfig.getFocus(scope) === 'bottom-panel') controllerConfig.focus(scope, 'main');
    },
    setOpen(scope, open) {
      if (api.enabled) api.setBottomOpen(scope, open);
      else controllerConfig.rightSetOpen(scope, open);
    },
    wrap(retained, children) {
      return view && api.bottomController ? view.React.createElement(Workspace, { retained }, children) : children;
    },
    withRetainedPane(pane, PaneContext) {
      const { React, BottomSlot } = view;
      return React.createElement(React.Fragment, null, pane,
        React.createElement(BottomSlot.Consumer, null, slot =>
          slot && React.createElement(PaneContext.Provider, { value: slot }, pane)));
    },
  };
  function isTerminal(tab) { return tab != null && (legacy ? legacy.isTerminalTab(tab) : tab.tabType.kind === terminalType?.kind); }
  function moveTerminals(scope, from, to) {
    const source = legacy ? legacy[`${from}Controller`] : from === 'bottom' ? api.bottomController : controllerConfig.rightController;
    const target = legacy ? legacy[`${to}Controller`] : to === 'bottom' ? api.bottomController : controllerConfig.rightController;
    const open = legacy ? legacy[`${from}Open$`] : from === 'bottom' ? api.bottomOpen$ : controllerConfig.rightOpen$;
    const active = scope.get(source.activeTab$), visible = scope.get(open) && isTerminal(active);
    for (const tab of scope.get(source.tabs$).filter(isTerminal)) {
      if (legacy) source.moveTabTo(scope, tab.tabId, target, null, { revealAndFocus: false });
      else {
        const state = scope.get(source.tabStateById$, tab.tabId);
        if (!source.detachTabForTransfer(scope, tab.tabId, tab.dndId)) continue;
        scope.set(target.tabById$, tab.tabId, tab);
        scope.set(target.tabStateById$, tab.tabId, state);
        scope.set(target.tabIds$, ids => [...ids, tab.tabId]);
        // Rebind the native render closure to the destination controller without closing the session.
        target.replaceTabContent(scope, tab.tabType, { ...tab, id: tab.tabId, replaceTabId: tab.tabId, revealAndFocus: false });
      }
    }
    if (from === 'bottom') {
      if (legacy) legacy.hidePanel(scope, from);
      else api.setBottomOpen(scope, false);
    }
    if (visible) {
      target.activateTab(scope, active.tabId, { preserveFocus: true });
      if (legacy) legacy.showPanel(scope, to);
      else api.setOpen(scope, true);
    }
  }
  function Workspace({ retained, children }) {
    const { React, BottomSlot } = view;
    const [container, setContainer] = React.useState(null);
    const attach = React.useCallback(node => { if (node) setContainer(node); }, []);
    const slot = React.useMemo(() => ({
      container, pane: React.createElement(BottomTerminal, { container }),
    }), [container]);
    return React.createElement('div', {
      ref: attach, 'data-codex-panel-terminal-workspace': '',
      style: { display: 'flex', flexDirection: 'column', flex: '1 1 0', minHeight: 0, minWidth: 0 },
    }, React.createElement('div', { style: { display: 'flex', flex: '1 1 0', minHeight: 0, minWidth: 0 } },
      retained ? React.createElement(BottomSlot.Provider, { value: slot }, children) : children),
    !retained && slot.pane);
  }
  function BottomTerminal({ container }) {
    const { React, Renderer, Resizer, useSignal, useScope } = view;
    const scope = useScope();
    useSignal(api.layout$);
    const open = useSignal(api.bottomOpen$), height = useSignal(api.height$);
    // Like Codex's Activity boundary, keep the scope registered until eviction,
    // including while hidden so layout changes still move its existing tabs.
    React.useInsertionEffect(() => {
      scopes.add(scope);
      return () => { scopes.delete(scope); };
    }, [scope]);
    if (!api.enabled || !open) return null;
    const button = (label, path, onClick) => React.createElement('button', {
      type: 'button', title: label, 'aria-label': label, onClick,
      className: 'flex size-7 shrink-0 items-center justify-center rounded-md text-secondary hover:bg-surface-hover hover:text-default no-drag',
    }, React.createElement('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7 }, React.createElement('path', { d: path, strokeLinecap: 'round', strokeLinejoin: 'round' })));
    const actions = React.createElement('div', { className: 'flex h-full items-center gap-1 px-1' },
      button('新建终端', 'M12 5v14M5 12h14', () => { void launch(scope, undefined, { forceNew: true }); }),
      button('收起终端', 'M5 9l7 7 7-7', () => api.setOpen(scope, false)));
    return React.createElement('section', {
      'data-codex-panel-bottom-terminal': '', 'data-app-shell-focus-area': 'bottom-panel', 'aria-label': '终端',
      onFocusCapture: () => controllerConfig.focus(scope, 'bottom-panel'),
      style: { position: 'relative', display: 'flex', flexDirection: 'column', height, maxHeight: '70%', minHeight: 120, minWidth: 0, flexShrink: 0, borderTop: '1px solid var(--color-border-default,rgba(128,128,128,.2))', background: 'var(--app-shell-panel-background,var(--color-surface))' },
    }, React.createElement(Resizer, {
      edge: 'top', ariaLabel: '调整终端高度', currentSize: height, getCurrentSize: () => scope.get(api.height$),
      defaultSize: 260, minimumSize: 120, maximumSize: Math.max(120, (container?.clientHeight ?? 700) * .7),
      setSize: value => scope.set(api.height$, value), extendIntoToolbar: false, indicatorVisibility: 'hover',
    }), React.createElement(Renderer, { controller: api.bottomController, isVisible: true, showTabStrip: true, headerHeight: 'toolbar', afterList: actions }));
  }
  return api;
}
