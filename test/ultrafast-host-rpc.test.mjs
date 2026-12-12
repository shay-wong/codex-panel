import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const bridge = await readFile(new URL("../runtime/src/injector/assets/app_server_0.js", import.meta.url), "utf8");
const runtime = await readFile(new URL("../runtime/src/injector/assets/ultrafast_runtime.js", import.meta.url), "utf8");

function fixture(resolveCatalog) {
  const listeners = new Set(), sent = [];
  const context = vm.createContext({
    document: { readyState: "complete" }, setTimeout, clearTimeout,
    addEventListener: (_, listener) => listeners.add(listener),
    removeEventListener: (_, listener) => listeners.delete(listener),
    state: { getSnapshot: () => true, resolveCatalog },
    electronBridge: { sendMessageFromView(message) {
      sent.push({ method: new URL(message.url).pathname.slice(1), params: JSON.parse(message.body) });
      const result = sent.at(-1).method === "thread/read"
        ? { thread: { cwd: "/fixture/project", modelProvider: "custom" } }
        : { accepted: true };
      queueMicrotask(() => {
        for (const listener of listeners) listener({
          data: { type: "fetch-response", requestId: message.requestId, status: 200, bodyJsonString: JSON.stringify({ result }) },
          stopImmediatePropagation() {},
        });
      });
    } },
  });
  vm.runInContext("window=globalThis", context);
  vm.runInContext(`__codexPanelProviderUltrafastV1__=(${runtime})(state)`, context);
  const request = (method, params) => vm.runInContext(bridge.replace(/__JSON_(\w+)__/g, (_, key) => JSON.stringify({
    requestId: "fixture", hostId: "local", method, params, timeoutMs: 1000,
  }[key])), context);
  return { request, sent, listeners, context };
}

test("direct Panel RPC prepares the original thread scope before resuming", async () => {
  const resolved = [];
  const { request, sent, listeners } = fixture(scope => {
    resolved.push(scope);
    return { catalogPath: "/fixture/session.json" };
  });
  const original = { threadId: "thread-1", config: { model_reasoning_effort: "high" } };
  const result = await request("thread/resume", original);
  assert.equal(result.ok, true);
  assert.equal(resolved[0].cwd, "/fixture/project");
  assert.equal(resolved[0].modelProvider, "custom");
  assert.deepEqual(sent.map(item => item.method), ["thread/read", "thread/resume"]);
  assert.notDeepEqual(sent[0].params, sent[1].params);
  assert.equal(sent[1].params.config.model_catalog_json, "/fixture/session.json");
  assert.equal(sent[1].params.config.model_reasoning_effort, "high");
  assert.equal(original.config.model_catalog_json, undefined);
  assert.equal(listeners.size, 0);
});

test("catalog preparation failure does not send an unadapted request", async () => {
  const { request, sent, listeners } = fixture(() => { throw new Error("catalog failed"); });
  await assert.rejects(request("thread/start", { cwd: "/fixture/project" }), /catalog failed/);
  assert.equal(sent.length, 0);
  assert.equal(listeners.size, 0);
});

test("native extension prepares the nested start request without changing its envelope", async () => {
  const resolved = [];
  const { request, sent } = fixture(scope => {
    resolved.push(scope);
    return { catalogPath: "/fixture/extension.json" };
  });
  const original = {
    request: { cwd: "/fixture/project", modelProvider: "custom", config: { model_reasoning_effort: "high" } },
    daybreakProgramPropagationEnrolled: false,
  };
  assert.equal((await request("thread/start", original)).ok, true);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].cwd, "/fixture/project");
  assert.equal(resolved[0].modelProvider, "custom");
  assert.equal(sent[0].params.request.config.model_catalog_json, "/fixture/extension.json");
  assert.equal(sent[0].params.request.config.model_reasoning_effort, "high");
  assert.equal(sent[0].params.daybreakProgramPropagationEnrolled, false);
  assert.equal(sent[0].params.config, undefined);
  assert.equal(original.request.config.model_catalog_json, undefined);
});

test("startup waits for the host resolver before sending a thread request", async () => {
  const { request, sent, context } = fixture();
  const pending = request("thread/start", { cwd: "/fixture/project" });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(sent.length, 0);
  context.__codexPanelInjection__ = {
    prepareUltrafastCatalog: () => ({ catalogPath: "/fixture/startup.json" }),
  };
  assert.equal((await pending).ok, true);
  assert.equal(sent[0].params.config.model_catalog_json, "/fixture/startup.json");
});
