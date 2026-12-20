import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { buildPanelAutomationSpec, panelAutomationPolicyOperation, reconcilePanelAutomation } from "../shared/panel-automation.mjs";

const assets = new URL("../runtime/src/injector/assets/", import.meta.url);
const findRequire = await readFile(new URL("find_require.js", assets), "utf8");
const automation = (await readFile(new URL("automation_0.js", assets), "utf8"))
  .replace("__FIND_REQUIRE__", findRequire)
  .replaceAll("import(url)", "importModule(url)")
  .replaceAll("import(script.src)", "importModule(script.src)");

function harness(service, { discovery = "legacy", delayStartup = false } = {}) {
  const fetches = [];
  const imports = [];
  const reads = [];
  let listener;
  let published = delayStartup ? undefined : service;
  const load = id => {
    assert.equal(id, "nativeServices");
    return { get appServices() { return published ? { localAutomations: published } : undefined; } };
  };
  load.m = { unopenedFeature() { throw new Error("An unrelated native factory was executed"); } };
  load.c = {};
  const installRegistry = () => {
    load.c.nativeServices = { exports: load("nativeServices") };
  };
  if (!delayStartup) installRegistry();
  const mainEntry = "app://-/assets/348410.fixture.js";
  const legacyModule = "app://-/modules/current-services?v=fixture";
  const page = vm.createContext({
    URL, location: { href: "app://-/index.html" },
    ...(discovery === "rspack" ? { __codexPanelRspack__: {
      require: load,
      nativeServices: { desktopServices: { id: "nativeServices", exportName: "appServices" } },
      loadModule: async id => load(id),
    } } : {}),
    ...(discovery === "cached" ? { __codexPanelUpdateRequire__: load } : {}),
    performance: { getEntriesByType: () => [{ name: "app://-/classic-script.js" }] },
    document: { querySelectorAll: selector => discovery === "startup"
      && selector === 'script[type="module"][src]' ? [{ src: mainEntry }]
      : discovery === "legacy" && selector.includes("modulepreload")
        ? [{ href: "https://unrelated.example/ignore.js" }, { href: legacyModule }] : [] },
    fetch: async url => {
      reads.push(url);
      assert.equal(url, mainEntry);
      return { ok: true, text: async () => "export { load as __webpack_require__ };" };
    },
    importModule: async url => {
      imports.push(url);
      if (url === mainEntry) {
        if (delayStartup) {
          setTimeout(installRegistry, 5);
          setTimeout(() => { published = service; }, 10);
        }
        return { __webpack_require__: load };
      }
      assert.equal(url, legacyModule);
      return { renamedExport: service ? { localAutomations: service } : {} };
    },
    window: {
      setTimeout, clearTimeout,
      addEventListener: (_type, fn) => { listener = fn; },
      removeEventListener() {},
      electronBridge: { sendMessageFromView(message) {
        fetches.push(message);
        listener({ data: { type: "fetch-response", requestId: message.requestId, status: 200, bodyJsonString: '{"items":[]}' } });
        return Promise.resolve();
      } },
    },
  });
  async function rpc(method, params) {
    const values = { method, params, requestId: "fixture" };
    const expression = automation.replace("__METHOD_PATH__", method)
      .replace(/__JSON_(\w+)__/g, (_, key) => JSON.stringify(values[key]));
    const result = await vm.runInContext(expression, page);
    assert.equal(result.ok, true);
    assert.equal(result.status, 200);
    return JSON.parse(result.bodyJsonString);
  }
  return { fetches, imports, reads, rpc };
}

for (const discovery of ["legacy", "rspack", "startup", "cached"]) test(`legacy automation migration lists and pauses through ${discovery} discovery`, async () => {
  const calls = [];
  const service = {
    async list() { calls.push("list"); return { items: [{ id: "fixture-automation", name: "Taskboard 自动认领 · fixture", status: "ACTIVE" }] }; },
    async update(spec) { calls.push(JSON.parse(JSON.stringify(spec))); return { item: { ...spec } }; },
  };
  const { rpc, fetches, reads, imports } = harness(service, { discovery, delayStartup: discovery === "startup" });
  const result = await reconcilePanelAutomation({
    operation: "pause", panelProjectId: "fixture", codexProjectId: "fixture-project",
    projectName: "Fixture", workspacePath: "/disposable/project", skillPath: "/disposable/skills/manage-panel/SKILL.md",
    automationId: "fixture-automation", intervalMinutes: 5, model: "gpt-5.5", reasoningEffort: "high",
  }, rpc);
  assert.equal(calls[0], "list");
  assert.equal(calls[1].id, "fixture-automation");
  assert.equal(calls[1].status, "PAUSED");
  assert.equal(result.item.status, "PAUSED");
  assert.equal(fetches.length, 0);
  assert.ok(imports.every(url => !url.startsWith("https://unrelated.example/")));
  if (discovery === "startup") {
    assert.deepEqual(reads, [], "loaded entry exports are inspected without source downloads");
    assert.deepEqual(imports, ["app://-/assets/348410.fixture.js"], "the existing entry registry is reused for the subsequent update");
  }
});

test("older hosts keep the fetch path and native update failures are never retried", async () => {
  const legacy = harness(null);
  assert.deepEqual(JSON.parse(JSON.stringify(await legacy.rpc("list-automations", {}))), { items: [] });
  assert.equal(legacy.fetches.length, 1);
  const failed = harness({ list() {}, update() { throw new Error("Fixture write rejected"); } }, { discovery: "rspack" });
  await assert.rejects(failed.rpc("automation-update", { id: "fixture", status: "PAUSED" }), /Fixture write rejected/);
  assert.equal(failed.fetches.length, 0);
});

test("a recovered quota resumes the paused automation through the native service", async () => {
  const request = {
    operation: "apply-policy", panelProjectId: "fixture", codexProjectId: "fixture-project",
    projectName: "Fixture", workspacePath: "/disposable/project", skillPath: "/disposable/skills/manage-panel/SKILL.md",
    automationId: "fixture-automation", intervalMinutes: 5, model: "gpt-5.5", reasoningEffort: "high",
    enabledByUser: true, quotaAware: true,
  };
  const calls = [];
  const { rpc, fetches } = harness({
    async list() {
      calls.push("list");
      return { items: [{ ...buildPanelAutomationSpec(request), id: request.automationId, status: "PAUSED" }] };
    },
    async update(spec) { calls.push(spec.status); return { item: spec }; },
  }, { discovery: "startup", delayStartup: true });
  const listed = await reconcilePanelAutomation({ ...request, operation: "list" }, rpc);
  const operation = panelAutomationPolicyOperation(request, {
    explicit: false, previousQuotaState: "blocked", quotaState: "available", currentStatus: listed.items[0].status,
  });
  await reconcilePanelAutomation({ ...request, operation }, rpc);
  assert.deepEqual(calls, ["list", "list", "ACTIVE"]);
  assert.equal(fetches.length, 0);
});
