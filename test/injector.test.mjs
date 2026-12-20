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
