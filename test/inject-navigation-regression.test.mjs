import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import React, { act, createContext, createElement } from "react";
import { createRoot } from "react-dom/client";

const source = await readFile(
  process.env.TASKBOARD_INJECTION_SOURCE_PATH || new URL("../inject/codex-panel.user.js", import.meta.url),
  "utf8",
);

async function withReactDom(run) {
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(dom.window.document.getElementById("root"));
  try {
    await run({ root, document: dom.window.document, window: dom.window });
  } finally {
    await act(() => root.unmount());
    globalThis.window = previousWindow;
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    dom.window.close();
  }
}

async function navigationHarness({ root, document, window }, { deferred = false, classicSidebar = false, initialState = null } = {}) {
  const initialDestination = classicSidebar ? "dot" : "home";
  const entries = [{ pathname: `/${initialDestination}`, search: "", hash: "", state: initialState, key: "0" }];
  const subscribers = new Set();
  const cachedDestinations = new Map();
  const pending = [];
  let index = 0, nextKey = 1, pushes = 0;
  let historyAction = "POP";
  const router = {
    get state() { return { location: entries[index], historyAction }; },
    subscribe(notify) { subscribers.add(notify); return () => subscribers.delete(notify); },
    navigate(to, options) {
      if (typeof to !== "number") pushes++;
      const commit = () => {
        historyAction = typeof to === "number" ? "POP" : options?.replace ? "REPLACE" : "PUSH";
        if (typeof to === "number") index += to;
        else {
          const location = { ...to, state: options?.state, key: String(nextKey++) };
          if (options?.replace) entries[index] = location;
          else entries.splice(++index, entries.length, location);
        }
        // Native destination restoration preserves the cached location state.
        cachedDestinations.set(entries[index].pathname, { ...entries[index] });
        subscribers.forEach((notify) => notify());
      };
      if (!deferred) { commit(); return; }
      return new Promise((resolve) => pending.push(() => { commit(); resolve(); }));
    },
  };
  const NavigationContext = createContext(null);
  const render = () => act(() => root.render(createElement(
    NavigationContext.Provider,
    { value: { router } },
    createElement("aside", classicSidebar ? { id: "app-shell-sidebar" } : null,
      createElement("nav", classicSidebar ? { "data-sidebar-navigation-root": "" } : { "data-app-navigation-rail": "" },
        ...[initialDestination, "plugins"].map((destination) => createElement("button", {
          key: destination,
          "data-sidebar-destination": destination,
          "aria-current": router.state.location.pathname === `/${destination}` ? "page" : undefined,
        }, destination)),
    )),
  )));
  await render();
  const start = source.indexOf("  function connectNativeNavigation()");
  const end = source.indexOf("  function scheduleRefresh()", start);
  const api = vm.runInNewContext(`(() => {
    let nativeNavigator = null, detachNativeNavigation = null, lastNativeLocation = null, lastChatLocation = null;
    let active = false, destroyed = false, lastNativeThreadId = "", pendingPanelNavigation = false, pendingPanelClose = null;
    const panelLocationKeys = new Set();
    const PANEL_ROUTE_STATE = "__codexPanel";
    const NATIVE_PANEL_DESTINATION_ID = "builtin:codex-panel";
    const normalizeThreadId = value => value;
    const publishPendingThreadAssociation = () => {};
    const syncQuickPhrases = () => {};
    const entry = null;
    ${source.slice(source.indexOf("  function syncEntryState()"), source.indexOf("  function ensureEntry()"))}
    const showPanel = () => { active = true; syncEntryState(); };
    const closePanel = () => { active = false; syncEntryState(); };
    ${source.slice(start, end)}
    connectNativeNavigation();
    syncNativeNavigation();
    return { openPanel, leavePanel, goHome, openSidebarPage, onDocumentClick, active: () => active };
  })()`, { document, window });
  document.addEventListener("click", api.onDocumentClick, true);
  return {
    api, router, render, cachedDestinations,
    pushes: () => pushes,
    flush: async () => { pending.splice(0).forEach((commit) => commit()); await render(); },
    clickCurrent: () => document.querySelector('[aria-current="page"]').dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, cancelable: true }),
    ),
  };
}

test("the rail reserves chat history only on Home, including after native navigation and Panel", async () => {
  const runtime = await readFile(new URL("../runtime/src/injector/assets/settings_runtime.js", import.meta.url), "utf8");
  await withReactDom(async (dom) => {
    const layout = vm.runInNewContext(`(${runtime})("rail", ["legacy", "rail"])`, {
      document: dom.document, URLSearchParams, globalThis: dom.window,
    });
    dom.window.__codexPanelSidebarLayoutV1__ = layout;
    const area = ({ pathname }) => pathname.startsWith("/c/") ? "home"
      : ({ "/space": "space", "/scheduled": "scheduled", "/review": "code-review" })[pathname] ?? null;
    const { useLayout } = layout.splitSidebar(React, null, null, null, null, null, area);
    const { api, router } = await navigationHarness(dom);
    dom.window.__codexPanelInjection__ = api;
    const slot = { panelSidebarProps: {} };
    const Workspace = ({ leading }) => {
      const { leftSlot, navigation, inset, canToggle } = useLayout(slot, leading);
      return createElement("main", { "data-inset": inset, "data-toggle": canToggle }, leftSlot && (navigation ?? "history"));
    };
    const render = leading => act(() => dom.root.render(createElement(Workspace, { leading })));
    const navigate = pathname => act(() => router.navigate({ pathname, search: "", hash: "" }));
    const main = () => dom.document.querySelector("main");
    await render();
    await navigate("/c/chat");
    assert.equal(main().textContent, "history");
    assert.equal(main().dataset.toggle, "true");
    await navigate("/space");
    assert.equal(main().querySelector("nav").getAttribute("aria-label"), "Space");
    assert.equal(main().dataset.toggle, "true");
    assert.equal(main().dataset.inset, "51");
    await act(() => router.navigate(-1));
    assert.equal(main().textContent, "history");
    await act(() => api.openPanel());
    assert.equal(main().textContent, "");
    await act(() => api.leavePanel());
    assert.equal(main().textContent, "history");
    for (const [path, label, search] of [
      ["/scheduled", "Automations", "?view=manage"], ["/plugins", "Customize", "?tab=skills"],
    ]) {
      await navigate(path);
      assert.equal(main().querySelector("nav").getAttribute("aria-label"), label);
      assert.equal(main().dataset.toggle, "true");
      await act(() => main().querySelector("button:last-child").click());
      assert.equal(router.state.location.search, search);
      await act(() => api.openPanel());
      assert.equal(main().dataset.toggle, "false");
      assert.equal(main().textContent, "");
      await act(() => api.leavePanel());
      assert.equal(main().dataset.toggle, "true");
    }
    for (const path of ["/review", "/activity", "/settings", "/plugins/example/app/tool"]) {
      await navigate(path);
      assert.equal(main().dataset.toggle, "false");
      assert.equal(main().textContent, "");
    }
    await act(() => api.goHome());
    assert.equal(router.state.location.pathname, "/c/chat");
    assert.equal(main().textContent, "history");
    await render({ width: 240 });
    assert.equal(main().dataset.toggle, "false");
    assert.equal(main().textContent, "");
    assert.equal(main().dataset.inset, "291");
    await navigate("/space");
    await render();
    for (const mode of ["legacy", "system"]) {
      await act(() => layout.setMode(mode));
      assert.equal(main().textContent, "history");
      assert.equal(main().dataset.inset, undefined);
    }
  });
});

test("the rail selects only one of Home, Space and Sites inside More", async () => {
  const runtime = await readFile(new URL("../runtime/src/injector/assets/settings_runtime.js", import.meta.url), "utf8");
  await withReactDom(async ({ document, root }) => {
    const layout = vm.runInNewContext(`(${runtime})("rail", ["legacy", "rail"])`, { document });
    const { Shell, RailItems } = layout.splitSidebar(React);
    const Row = ({ item }) => createElement("button", {
      "aria-current": item.isCurrentDestination ? "page" : undefined,
    }, item.id);
    const Menu = ({ availableDestinations: [space, sites] }) =>
      createElement("nav", null, createElement(Row, { item: space }), createElement(Row, {
        item: { id: "more", isCurrentDestination: sites.isCurrentDestination },
      }));
    const selected = async (hasHistory, onSites) => {
      const shortcuts = createElement(Menu, { availableDestinations: [
        { id: "builtin:space", isCurrentDestination: true },
        { id: "builtin:sites", isCurrentDestination: onSites },
      ] });
      await act(() => root.render(createElement(Shell.Provider, { value: { hasHistory } },
        createElement(RailItems, { Row, shortcuts }))));
      return Array.from(document.querySelectorAll('[aria-current="page"]'), button => button.textContent);
    };
    assert.deepEqual(await selected(false, false), ["builtin:space"]);
    assert.deepEqual(await selected(false, true), ["more"]);
    assert.deepEqual(await selected(true, true), ["builtin:home"]);
  });
});

test("restoring a native destination does not restore Panel, while Back and Forward do", async () => {
  await withReactDom(async (dom) => {
    const { api, router, render, cachedDestinations, clickCurrent } = await navigationHarness(dom);
    await api.openPanel();
    const panelKey = router.state.location.key;
    const cachedHome = cachedDestinations.get("/home");
    assert.equal(api.active(), true);
    router.navigate({ pathname: "/plugins", search: "", hash: "" });
    await render();
    assert.equal(api.active(), false);
    router.navigate({ pathname: cachedHome.pathname, search: "", hash: "" }, { state: cachedHome.state });
    await render();
    assert.notEqual(router.state.location.key, panelKey);
    assert.equal(api.active(), false, "a copied Panel marker on a new history entry is a native destination");
    clickCurrent();
    assert.equal(router.state.location.pathname, "/home");

    await api.openPanel();
    const secondPanelKey = router.state.location.key;
    clickCurrent();
    assert.equal(api.active(), false);
    assert.equal(router.state.location.pathname, "/home", "current Home must not navigate to a previous destination");
    router.navigate(-1);
    assert.equal(router.state.location.key, secondPanelKey);
    assert.equal(api.active(), true, "Back restores the actual Panel history entry");
    router.navigate(1);
    assert.equal(api.active(), false, "Forward restores the native destination");
  });
});

test("the current Dot and Panel entries can close Panel from the classic sidebar", async () => {
  await withReactDom(async (dom) => {
    const dotState = { sidebarSelection: { destinationId: "builtin:orbit" } };
    const { api, router, clickCurrent } = await navigationHarness(dom, { classicSidebar: true, initialState: dotState });
    const dotLocation = router.state.location;
    await api.openPanel();
    const panelLocation = router.state.location;
    assert.equal(api.active(), true);
    clickCurrent();
    assert.equal(api.active(), false);
    assert.equal(router.state.location, dotLocation, "returning to the current Dot restores the original location and state");
    router.navigate(1);
    assert.equal(router.state.location, panelLocation);
    assert.equal(api.active(), true);

    const panel = dom.document.createElement("button");
    panel.setAttribute("data-sidebar-destination", "builtin:codex-panel");
    panel.setAttribute("aria-current", "page");
    panel.addEventListener("click", api.leavePanel);
    dom.document.querySelector("nav").append(panel);
    const priorKey = router.state.location.key;
    panel.click();
    assert.equal(api.active(), false);
    assert.equal(router.state.location.pathname, "/dot");
    router.navigate(1);
    assert.equal(router.state.location.key, priorKey, "the native Panel button must use the existing Back action");
    assert.equal(api.active(), true);
  });
});

test("native same-route state replacement keeps Panel open without adopting copied pushes", async () => {
  await withReactDom(async (dom) => {
    const { api, router } = await navigationHarness(dom);
    await api.openPanel();
    const location = router.state.location;
    router.navigate(location, { state: { ...location.state, sidebarProductMode: "codex" }, replace: true });
    assert.notEqual(router.state.location.key, location.key);
    assert.equal(api.active(), true, "native state replacement must not immediately close Panel");
    router.navigate(router.state.location, { state: router.state.location.state });
    assert.equal(api.active(), false, "a new native destination must still close Panel");
  });
});

test("rapid Panel clicks issue only one pending asynchronous native navigation", async () => {
  await withReactDom(async (dom) => {
    const { api, pushes, flush, router } = await navigationHarness(dom, { deferred: true });
    const opening = [api.openPanel(), api.openPanel(), api.openPanel()];
    assert.equal(pushes(), 1);
    assert.equal(api.active(), false);
    await flush();
    await Promise.all(opening);
    assert.equal(api.active(), true);
    await api.openPanel();
    assert.equal(pushes(), 1);
    const back = router.navigate(-1);
    await flush();
    await back;
    assert.equal(api.active(), false);
  });
});

test("closing Panel repeatedly before native Back commits returns to the original conversation once", async () => {
  await withReactDom(async (dom) => {
    const { api, flush, router } = await navigationHarness(dom, { deferred: true });
    const conversation = router.navigate({ pathname: "/local/current", search: "", hash: "" });
    await flush();
    await conversation;
    const opening = api.openPanel();
    await flush();
    await opening;
    api.leavePanel();
    api.leavePanel();
    await flush();
    assert.equal(router.state.location.pathname, "/local/current");
    assert.equal(api.active(), false);
    const forward = router.navigate(1);
    await flush();
    await forward;
    assert.equal(api.active(), true);
    api.leavePanel();
    await flush();
    assert.equal(router.state.location.pathname, "/local/current");
  });
});

test("Panel icon overrides preserve React's sole SVG through selected component replacements", async () => {
  await withReactDom(async ({ root, document }) => {
    const start = source.indexOf("  function syncNativeRailIcons()");
    const end = source.indexOf("  function currentTheme()", start);
    const { syncNativeRailIcons, restoreNativeRailIcons } = vm.runInNewContext(`(() => {
      const OWNED_ATTRIBUTE = "data-codex-panel-owned";
      const NATIVE_ICON_ATTRIBUTE = "data-codex-panel-native-icon";
      const NATIVE_OUTLINE_ICONS = { "builtin:customize": '<path d="M1 1h18v18H1Z" fill="currentColor"/>' };
      ${source.slice(start, end)}
      return { syncNativeRailIcons, restoreNativeRailIcons };
    })()`, { document, encodeURIComponent });
    const Outline = () => createElement("svg", { "data-artwork": "outline" }, createElement("path", { d: "M1 1h18" }));
    const Filled = () => createElement("svg", { "data-artwork": "filled" }, createElement("path", { d: "M1 1h18v18H1Z" }));
    for (const selected of [false, true, false, true, false]) {
      await act(() => root.render(createElement("nav", { "data-app-navigation-rail": "" },
        createElement("button", { "data-sidebar-destination": "builtin:customize", "data-selected": selected ? "" : undefined },
          createElement(selected ? Filled : Outline),
        ),
      )));
      const button = document.querySelector("button");
      const reactSvg = button.querySelector("svg");
      syncNativeRailIcons();
      syncNativeRailIcons();
      assert.equal(button.querySelectorAll("svg").length, 1, "Panel must not add an SVG sibling to React-owned children");
      assert.equal(button.querySelector("svg"), reactSvg);
      assert.equal(reactSvg.dataset.artwork, selected ? "filled" : "outline");
      restoreNativeRailIcons();
      assert.equal(button.querySelector("svg"), reactSvg, "restoring the rail must not remove React's SVG");
      syncNativeRailIcons();
    }
    restoreNativeRailIcons();
  });
});

test("opening Panel reads compact profile identity without opening the native settings menu", async () => {
  await withReactDom(async ({ root, document, window }) => {
    const Profile = ({ sidebarFooter, label }) => createElement("button", {
      "aria-haspopup": "menu", "aria-label": "Open profile menu",
    }, createElement("svg"), label);
    let menuOpens = 0;
    document.addEventListener("keydown", () => menuOpens++);
    const start = source.indexOf("  async function readCodexUser(");
    const end = source.indexOf("  function readHostContext(", start);
    const readUser = vm.runInNewContext(`(() => {
      const normalizedLabel = value => value?.toLowerCase() || "";
      const normalizeCodexAvatar = async value => value;
      const userIdFromName = value => value;
      const readCodexProfileIdentity = () => null;
      const codexProfileMenu = () => null;
      ${source.slice(start, end)}
      return readCodexUser;
    })()`, { document, window, KeyboardEvent: window.KeyboardEvent });
    await act(() => root.render(createElement(Profile, { sidebarFooter: {
      profileIdentity: { displayName: "Fixture User", profileImageUrl: "https://example.com/avatar.png" },
    } })));
    const user = await readUser("fixture-id");
    assert.equal(menuOpens, 0, "identity capture must not synthesize a menu-opening key press");
    assert.equal(user.name, "Fixture User");
    assert.equal(user.id, "fixture-id");
    assert.equal(user.avatarUrl, "https://example.com/avatar.png");
    await act(() => root.render(createElement(Profile, { sidebarFooter: { profileIdentity: null } })));
    assert.equal(await readUser("fixture-id"), null);
    assert.equal(menuOpens, 0, "a profile still loading must not open settings either");
    await act(() => root.render(createElement(Profile, { label: "Legacy User" })));
    assert.equal((await readUser("fixture-id")).name, "Legacy User");
    await act(() => root.render(createElement(Profile)));
    assert.equal(await readUser("fixture-id"), null);
    assert.equal(menuOpens, 0, "an unavailable legacy identity must not open settings either");
  });
});


test("a restarted host reconnects the current document and rejects the previous capability", () => {
  const dom = new JSDOM('<main></main>', { url: 'https://codex.invalid/', runScripts: 'outside-only' });
  const { window } = dom;
  const heartbeat = (capability, startupToken) => window.dispatchEvent(new window.MessageEvent('message', {
    source: window, origin: window.location.origin,
    data: { type: '__codexPanelHostHeartbeatV1', capability, startupToken, at: Date.now() },
  }));
  try {
    window.__CODEX_PANEL_SOURCE_HASH__ = 'same-code';
    window.__CODEX_PANEL_HOST_CAPABILITY__ = 'host-a';
    window.eval(source);
    const previous = window.__codexPanelInjection__;
    heartbeat('host-a', 'manager-a');
    assert.equal(previous.startupToken, 'manager-a');
    const document = window.document;
    window.__CODEX_PANEL_HOST_CAPABILITY__ = 'host-b';
    window.eval(source);
    const current = window.__codexPanelInjection__;
    assert.notEqual(current, previous, 'a new host must replace the closure holding the old capability');
    assert.equal(window.document, document);
    heartbeat('host-b', 'manager-b');
    assert.equal(current.startupToken, 'manager-b');
    heartbeat('host-a', 'stale-manager');
    assert.equal(current.startupToken, 'manager-b', 'retired hosts must not overwrite readiness');
    window.eval(source);
    assert.equal(window.__codexPanelInjection__, current, 'same-host retries reuse the current injection');
  } finally {
    window.__codexPanelInjection__?.destroy();
    dom.window.close();
  }
});


test("host replacement preserves Panel Back/Forward history without adding a duplicate entry", async () => {
  const dom = new JSDOM('<main><aside><a href="/">New chat</a></aside><div><div data-app-shell-main-content-layout><div class="app-shell-main-content-frame">conversation</div></div></div></main>', {
    url: 'https://codex.invalid/', runScripts: 'outside-only',
  });
  const { window } = dom;
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 100, bottom: 500, width: 100, height: 500 });
  const entries = [{ pathname: '/local/thread-1', search: '', hash: '', key: '0', state: null }];
  const listeners = new Set();
  let index = 0, nextKey = 1, historyAction = 'POP';
  const router = {
    get state() { return { location: entries[index], historyAction }; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    navigate(to, options) {
      historyAction = typeof to === 'number' ? 'POP' : 'PUSH';
      if (typeof to === 'number') index += to;
      else entries.splice(++index, entries.length, { ...to, state: options?.state, key: String(nextKey++) });
      listeners.forEach(fn => fn());
    },
  };
  window.document.querySelector('aside').__reactFiber$fixture = { memoizedProps: { router } };
  const restart = (host) => {
    window.__CODEX_PANEL_SOURCE_HASH__ = 'same-code';
    window.__CODEX_PANEL_HOST_CAPABILITY__ = host;
    window.eval(source);
    return window.__codexPanelInjection__;
  };
  const visible = () => window.document.getElementById('codex-panel-page')?.hidden === false;
  try {
    await restart('host-a').open();
    assert.equal(visible(), true);
    const panelLocation = router.state.location;
    router.navigate({ pathname: '/plugins', search: '', hash: '' });
    restart('host-b');
    router.navigate(-1);
    assert.equal(visible(), true, 'Back must restore the original Panel entry after host replacement');
    router.navigate(1);
    assert.equal(visible(), false);
    router.navigate(-1);
    const length = entries.length;
    await restart('host-c').open();
    assert.equal(entries.length, length, 'reopening an already visible Panel must not push duplicate history');
    assert.equal(router.state.location.key, panelLocation.key);
    assert.equal(visible(), true);
    router.navigate(panelLocation, { state: panelLocation.state });
    assert.equal(visible(), false, 'copied native route markers must still be rejected');
  } finally {
    window.__codexPanelInjection__?.destroy();
    dom.window.close();
  }
});
