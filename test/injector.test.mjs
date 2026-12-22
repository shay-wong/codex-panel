import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const bridgeSource = await readFile(new URL("../runtime/src/injector/bridge.rs", import.meta.url), "utf8");
const bridge = await readFile(new URL("../runtime/src/injector/assets/app_server_0.js", import.meta.url), "utf8");
const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);

function appServerRequest(context, method, params, timeoutMs = 1000) {
  const input = { requestId: "fixture", hostId: "local", method, params, timeoutMs };
  return vm.runInContext(bridge.replace(/__JSON_(\w+)__/g, (_, key) => JSON.stringify(input[key])), context);
}

test("内置 CUA 使用宿主的对象响应，普通聊天和 Panel 按会话发送速度档位", async () => {
  const renderer = await readFile(new URL("../inject/codex-panel.user.js", import.meta.url), "utf8");
  const speed = renderer.slice(renderer.indexOf("  async function requestSpeed("),
    renderer.indexOf("  async function quickPhraseSkills("));
  const source = await readFile(new URL("../runtime/src/injector/assets/ultrafast_runtime.js", import.meta.url), "utf8");
  const requests = [], sent = [];
  const selections = new Map();
  const context = vm.createContext({
    requestHost: async (action, params) => {
      assert.equal(action, "request-speed");
      requests.push(params);
      const { threadId, tier } = params;
      if (tier !== undefined) selections.set(threadId, tier);
      // injector.rs 将对象字段直接放到响应顶层。
      return { id: "host-1", ok: true, scope: threadId, tier: selections.get(threadId) ?? null };
    },
    requestNativeAppServer: async (_, request) => {
      sent.push(request);
      return { ok: true, result: {} };
    },
  });
  vm.runInContext(`window=globalThis; ${speed}
    __codexPanelInjection__={requestSpeed, requestNativeAppServer};
    __codexPanelProviderUltrafastV1__=(${source})({
      bundledCua:true, getSnapshot:()=>true, resolveCatalog:async()=>({catalogPath:"/fixture/catalog.json"})
    });`, context);
  const { prepareCatalog } = context.__codexPanelProviderUltrafastV1__;
  const start = await prepareCatalog("local", "thread/start", { cwd: "/fixture" });
  assert.equal(start.config.model_catalog_json, "/fixture/catalog.json");
  const a = { threadId: "a", model: "gpt-6.3-astra" };
  const b = { ...a, threadId: "b" };
  for (const [thread, tier] of [[a, "priority"], [b, "ultrafast"]]) {
    const { scope } = await context.requestSpeed(thread);
    const saved = await context.requestSpeed({ ...thread, scope, tier });
    assert.equal(saved.tier, tier);
  }
  const fast = await prepareCatalog("local", "turn/start", { ...a, input: ["私有内容"] });
  assert.equal(fast.serviceTierForTurn, "priority");
  assert.equal(Object.hasOwn(requests.at(-1), "input"), false);
  assert.equal(requests.at(-1).forTurn, true);
  await appServerRequest(context, "turn/start", b);
  assert.equal(sent[0].params.serviceTierForTurn, "ultrafast");
  const explicit = { ...b, serviceTierForTurn: "priority" };
  const count = requests.length;
  assert.equal(await prepareCatalog("local", "turn/start", explicit), explicit);
  assert.equal(await prepareCatalog("remote", "turn/start", a), a);
  assert.equal(requests.length, count);
  await context.requestSpeed({ ...a, scope: "a", tier: null });
  assert.equal(await prepareCatalog("local", "turn/start", a), a);
  assert.equal((await prepareCatalog("local", "turn/start", b)).serviceTierForTurn, "ultrafast");
  context.requestHost = async () => { throw Error("宿主不可用"); };
  assert.equal(await prepareCatalog("local", "turn/start", b), b);
});

test("同一项目的草稿独立选档，按实际创建顺序绑定会话，首条消息沿用选择", async () => {
  const source = await readFile(new URL("../runtime/src/injector/assets/ultrafast_runtime.js", import.meta.url), "utf8");
  const model = "gpt-6.3-astra", cwd = "/fixture/project";
  const saved = new Map();
  const requestSpeed = async params => {
    assert.equal(Object.hasOwn(params, "input"), false);
    const { threadId, tier } = params;
    if (tier !== undefined) {
      assert.ok(threadId);
      assert.equal(params.fromDraft, true);
      assert.equal(params.scope, "draft");
      await new Promise(setImmediate);
      saved.set(threadId, tier);
    }
    return { scope: threadId ?? "draft", tier: saved.get(threadId) ?? null };
  };
  const attach = vm.runInNewContext(`(${source})`, { __codexPanelInjection__: { requestSpeed } });
  const runtime = attach({ bundledCua: true, getSnapshot: () => true });
  // 模拟菜单挂载、异步回读及重绘。每次打开都使用新的组件实例。
  async function menu(node, id = null) {
    const states = [];
    let index = 0, effect;
    const panelReact = {
      useSyncExternalStore: (_, read) => read(),
      useRef: value => states[index++] ??= { current: value },
      useState(value) {
        const i = index++;
        if (!(i in states)) states[i] = value;
        return [states[i], next => { states[i] = next; }];
      },
      useEffect: callback => { effect = callback; },
      createElement: (_, props) => props,
    };
    const render = () => runtime.RequestSpeedPicker({
      panelReact, panelComposer: { node }, panelSpeedScope: [id, "local", cwd],
      model, modelPickerTriggerConfig: {}, serviceTierOptions: [], open: true,
    });
    render();
    effect();
    await new Promise(setImmediate);
    index = 0;
    return render();
  }
  const a = {}, b = {};
  await (await menu(a)).onSelectServiceTier("priority");
  assert.equal((await menu(b)).selectedServiceTier, null);
  await (await menu(b)).onSelectServiceTier("ultrafast");
  assert.equal((await menu(a)).modelPickerTriggerConfig.selectedServiceTierIconKind, "fast");
  assert.equal(saved.size, 0);
  const send = async (node, threadId, tier) => {
    const request = { hostId: "local", baseParams: { model, cwd, input: ["私有内容"] },
      afterConversationCreated: (id, project) => [id, project] };
    const start = runtime.withDraftSpeed({ node }, async params => {
      assert.equal(params.baseParams.serviceTier, tier);
      const id = "local:" + threadId;
      assert.deepEqual(await params.afterConversationCreated(id, "project"), [id, "project"]);
      const turn = await runtime.prepareCatalog("local", "turn/start", { threadId, model });
      assert.equal(turn.serviceTierForTurn, tier);
      assert.equal((await menu(node, id)).selectedServiceTier, tier);
    });
    await start(request);
    assert.equal(request.baseParams.serviceTier, undefined);
    assert.equal((await menu(node)).selectedServiceTier, null);
  };
  await send(b, "second", "ultrafast");
  await send(a, "first", "priority");
  assert.equal(saved.size, 2);
  await (await menu(a)).onSelectServiceTier("priority");
  await (await menu(a)).onSelectServiceTier(null);
  const plain = { hostId: "local", baseParams: { model, cwd } };
  assert.equal(await runtime.withDraftSpeed({ node: a }, params => params)(plain), plain);
});

for (const build of [36969, 40556]) {
  test(`App Server consumers use the available transport on Build ${build}`, async () => {
    const renderer = await readFile(new URL("../inject/codex-panel.user.js", import.meta.url), "utf8");
    const serviceSource = renderer.slice(renderer.indexOf("  let nativeDesktopServicesPromise;"), renderer.indexOf("  async function requestNativeFetch("));
    const composerSource = renderer.slice(renderer.indexOf("  async function requestComposerRpc("), renderer.indexOf("  async function quickPhraseSkills("));
    const requests = [];
    const listeners = new Set();
    const speed = { scope: "fixture", tier: "ultrafast" };
    const results = {
      "account/read": { account: { type: "apiKey", planType: "pro" } },
      "thread/read": { thread: { id: "fixture-thread", cwd: "/disposable" } },
      "codexPanel/requestSpeed": speed,
      "skills/list": { data: [] },
    };
    const send = ({ hostId, request, timeoutMs }) => {
      assert.equal(hostId, "local");
      requests.push({ request, timeoutMs });
      if (request.method === "thread/interrupt") return;
      const result = results[request.method];
      assert.ok(result, request.method);
      const reply = { type: "mcp-response", hostId, message: { id: request.id, result } };
      if (build === 40556 && request.method === "codexPanel/requestSpeed") return reply;
      // 同一窗口的其他主机和请求也可能回包。
      for (const data of [{ ...reply, hostId: "remote" }, { ...reply, message: { ...reply.message, id: "other" } }, reply]) {
        for (const receive of listeners) receive({
          data, stopImmediatePropagation() { assert.equal(data, reply); },
        });
      }
    };
    const appServices = {
      projectCatalog: { readSelection() {}, readLocalProjects() {}, readRemoteProjects() {} },
      ...(build === 40556
        ? { appServer: { request: send } }
        : { appServerManagers: { openAccount() { assert.fail("应通过通用 App Server 通道读账号"); } } }),
    };
    const legacyMessages = [];
    const window = {
      __codexPanelRspack__: { require: { c: { desktop: { exports: { appServices } } } } },
      setTimeout, clearTimeout,
      addEventListener: (_, fn) => listeners.add(fn),
      removeEventListener: (_, fn) => listeners.delete(fn),
      electronBridge: { sendMessageFromView(message) {
        legacyMessages.push(message.type);
        assert.equal(build, 36969);
        assert.equal(message.type, "mcp-request");
        return send(message);
      } },
    };
    const context = vm.createContext({ window, document: { readyState: "complete" }, crypto });
    const api = vm.runInContext(`(() => { ${serviceSource} ${composerSource}; return { requestNativeAppServer, requestComposerRpc, requestSpeed }; })()`, context);
    window.__codexPanelInjection__ = api;
    assert.equal((await appServerRequest(context, "account/read", { refreshToken: false })).result.account.planType, "pro");
    assert.equal(requests[0].request.params.refreshToken, false);
    assert.equal((await appServerRequest(context, "thread/read", { threadId: "fixture-thread" })).result.thread.cwd, "/disposable");
    const started = Date.now();
    assert.deepEqual(await api.requestSpeed({ model: "gpt-6.3-astra" }), speed);
    const { request, timeoutMs } = requests.at(-1);
    assert.equal(request.params.model, "gpt-6.3-astra");
    assert.ok(request.params.deadlineMs >= started + 9_000 && request.params.deadlineMs <= Date.now() + 9_000);
    assert.equal(timeoutMs, 10_000);
    assert.deepEqual(await api.requestComposerRpc("local", "skills/list", { cwds: ["/disposable"] }), { data: [] });
    const timedOut = await appServerRequest(context, "thread/interrupt", { threadId: "fixture-thread", turnId: "fixture-turn" }, 5);
    assert.equal(timedOut.failure, "timeout");
    assert.deepEqual(requests.map(({ request }) => request.method),
      ["account/read", "thread/read", "codexPanel/requestSpeed", "skills/list", "thread/interrupt"]);
    assert.equal(legacyMessages.length, build === 36969 ? requests.length : 0);
    assert.equal(listeners.size, 0);
  });
}

test("App Server diagnostics distinguish unmatched responses from successful replies without logging content", async () => {
  for (const mode of ["success", "wrong-id", "transport-error"]) {
    let listener, timeout, sent;
    const window = {
      setTimeout(callback) { timeout = callback; return 1; },
      clearTimeout() {},
      addEventListener(type, callback) { listener = callback; },
      removeEventListener() { listener = null; },
      electronBridge: { sendMessageFromView(message) {
        if (mode === "transport-error") return Promise.reject(new Error("Context destroyed"));
        sent = message;
      } },
    };
    const context = vm.createContext({ window, document: { readyState: "complete" } });
    const pending = appServerRequest(context, "thread/read", { threadId: "thread-test", instruction: "private-prompt" });
    if (mode !== "transport-error") {
      await new Promise(resolve => setImmediate(resolve));
      listener({
        data: {
          type: "fetch-response", requestId: mode === "wrong-id" ? "other" : sent.requestId,
          status: 200, bodyJsonString: JSON.stringify({ result: { secret: "response-content" } }),
        },
        stopImmediatePropagation() {},
      });
      if (mode === "wrong-id") timeout();
    }
    const result = await pending;
    assert.equal(listener, null);
    if (mode === "success") assert.equal(result.result.secret, "response-content");
    else assert.match(result.error, mode === "wrong-id" ? /timed out/ : /Context destroyed/);
    assert.equal(result.diagnostic.matchingId, mode === "success" ? 1 : 0);
    assert.doesNotMatch(JSON.stringify(result.diagnostic), /private-prompt|response-content/);
  }
});

test("the package injection command remains resident for tab-triggered recovery", () => {
  assert.match(packageJson.scripts["codex:inject"], /codex-panel-runtime -- inject --watch/);
  assert.match(packageJson.scripts["codex:daemon"], /codex-panel-runtime -- inject --daemon --open/);
});

test("a completed web build refreshes an already-open Codex iframe", () => {
  assert.match(packageJson.scripts.build, /codex-panel-runtime -- inject --refresh-if-running/);
  assert.match(packageJson.scripts["codex:refresh"], /codex-panel-runtime -- inject --refresh/);
});

test("retired isolated host listeners do not duplicate notifications or accept old requests", () => {
  const [, template] = bridgeSource.match(/r#"(\(\(\) => \{\s*const capability=__CAPABILITY__;[\s\S]*?)"#/);
  const listeners = [];
  const notifications = [], requests = [];
  const window = { location: { origin: "https://codex.invalid" }, addEventListener: (_, fn) => listeners.push(fn) };
  const context = vm.createContext({
    window, location: window.location,
    __codexPanelCodexNotificationV1: value => notifications.push(value),
    __codexPanelHostV1: value => requests.push(value),
  });
  const install = capability => vm.runInContext(template.replace("__CAPABILITY__", JSON.stringify(capability)), context);
  const send = (data) => listeners.forEach(fn => fn({ source: window, origin: window.location.origin, data }));
  install("old-host");
  install("new-host");
  send({ type: "mcp-notification", hostId: "local", method: "thread/updated" });
  assert.equal(notifications.length, 1);
  send({ type: "__codexPanelHostRequestV1", capability: "old-host", payload: { id: "stale" } });
  assert.equal(requests.length, 0);
  send({ type: "__codexPanelHostRequestV1", capability: "new-host", payload: { id: "current" } });
  assert.equal(requests.length, 1);
});
