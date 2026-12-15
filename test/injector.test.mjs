import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
import { createHash } from "node:crypto";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

const source = (await readFile(new URL("../scripts/codex-injector.mjs", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const runtimeSource = await readFile(
  new URL("../scripts/codex-injector-runtime.mjs", import.meta.url),
  "utf8",
);
const supervisorSource = await readFile(
  new URL("../scripts/panel-supervisor.mjs", import.meta.url),
  "utf8",
);
const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);

test("actively closing CDP releases pending work without waiting for a socket close event", async () => {
  class Socket extends EventEmitter {
    static OPEN = 1;
    readyState = Socket.OPEN;
    closeCalls = 0;
    addEventListener(event, listener) { this.on(event, listener); }
    removeEventListener(event, listener) { this.off(event, listener); }
    send() {}
    close() { this.readyState = 2; this.closeCalls++; }
  }
  const start = source.indexOf("class CdpConnection {");
  const end = source.indexOf("async function codexTargets(", start);
  const CdpConnection = vm.runInNewContext(`${source.slice(start, end)}; CdpConnection`, {
    WebSocket: Socket, console, setTimeout: () => 1, clearTimeout() {},
  });
  const connection = new CdpConnection("ws://isolated.invalid");
  const opening = connection.open();
  connection.socket.emit("open");
  await opening;
  let requestError, waiterError;
  const request = connection.send("Page.getFrameTree").catch(error => { requestError = error; });
  const waiter = connection.waitFor("Page.loadEventFired", 1000).catch(error => { waiterError = error; });
  connection.on("Runtime.bindingCalled", () => {});
  try {
    connection.close();
    assert.equal(connection.closed, true);
    await Promise.resolve();
    assert.match(requestError?.message ?? "", /closed/);
    assert.match(waiterError?.message ?? "", /closed/);
    assert.equal(connection.pending.size, 0);
    assert.equal(connection.eventWaiters.size, 0);
    assert.equal(connection.eventHandlers.size, 0);
    assert.doesNotThrow(() => connection.close());
    assert.equal(connection.socket.closeCalls, 1);
    await assert.rejects(connection.send("Page.getFrameTree"), /closed/);
  } finally {
    connection.socket.emit("close");
    await Promise.all([request, waiter]);
  }
});

test("Windows Store cache includes companion executables and refreshes changed files", async () => {
  const directory = String.raw`C:\Program Files\WindowsApps\Codex\bin`;
  const files = new Map([
    "codex.exe", "codex-code-mode-host.exe", "codex-command-runner.exe", "codex-windows-sandbox-setup.exe",
  ].map((name) => [path.win32.join(directory, name), { content: name, mtimeMs: 10 }]));
  const copies = [];
  const cache = String.raw`C:\isolated-panel`;
  const resolverSource = source.slice(source.indexOf("async function resolveRunnableCodexExecutable("), source.indexOf("function emitLauncherEvent("));
  const resolve = vm.runInNewContext(`${resolverSource}; resolveRunnableCodexExecutable`, {
    resolveCodexExecutable: () => path.win32.join(directory, "codex.exe"),
    process: { platform: "win32" }, path: path.win32, panelDataDirectory: cache, pipeline,
    mkdir: async () => {},
    stat: async (filename) => {
      const file = files.get(filename);
      if (!file) throw Object.assign(new Error("missing"), { code: "ENOENT" });
      return { size: file.content.length, mtimeMs: file.mtimeMs, mtime: file.mtimeMs, atime: 1 };
    },
    createReadStream: (filename) => Readable.from([files.get(filename).content]),
    createWriteStream: (filename) => new Writable({ write(chunk, _encoding, done) {
      copies.push(filename);
      files.set(filename, { content: chunk.toString(), mtimeMs: 0 });
      done();
    } }),
    utimes: async (filename, _atime, mtime) => { files.get(filename).mtimeMs = mtime; },
  });
  assert.equal(await resolve("fixture"), path.win32.join(cache, "codex-runtime", "codex.exe"));
  assert.equal(copies.length, 4);
  for (const [filename, file] of [...files].filter(([filename]) => filename.startsWith(directory))) {
    assert.deepEqual(files.get(path.win32.join(cache, "codex-runtime", path.win32.basename(filename))), file);
  }
  await resolve("fixture");
  assert.equal(copies.length, 4);
  files.get(path.win32.join(directory, "codex-code-mode-host.exe")).mtimeMs = 20;
  await resolve("fixture");
  assert.equal(copies.length, 5);
  assert.equal(path.win32.basename(copies.at(-1)), "codex-code-mode-host.exe");
});

const appServerSource = source.slice(source.indexOf("async function requestCodexAppServerViaCdp("), source.indexOf("async function applyPanelAutomationPolicy("));

for (const build of [36969, 40556]) {
  test(`App Server consumers use the available transport on Build ${build}`, async () => {
    const renderer = await readFile(new URL("../inject/codex-panel.user.js", import.meta.url), "utf8");
    const bridge = await readFile(new URL("../runtime/src/injector/assets/app_server_0.js", import.meta.url), "utf8");
    const serviceSource = renderer.slice(renderer.indexOf("  let nativeDesktopServicesPromise;"), renderer.indexOf("  async function requestNativeFetch("));
    const composerSource = renderer.slice(renderer.indexOf("  async function requestComposerRpc("), renderer.indexOf("  async function quickPhraseSkills("));
    const requests = [];
    const listeners = new Set();
    const speed = { scope: "fixture", tier: "priority", fastOnly: true };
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
    const rustRequest = (method, params, timeoutMs = 1000) => {
      const input = { requestId: "fixture", hostId: "local", method, params, timeoutMs };
      return vm.runInContext(bridge.replace(/__JSON_(\w+)__/g, (_, key) => JSON.stringify(input[key])), context);
    };
    const nodeRequest = vm.runInNewContext(`let codexAppServerRequestSequence = 0; ${appServerSource}; requestCodexAppServerViaCdp`, { process: { pid: 1 } });
    const cdp = { send: async (_, { expression }) => ({ result: { value: await vm.runInContext(expression, context) } }) };
    assert.equal((await rustRequest("account/read", { refreshToken: false })).result.account.planType, "pro");
    assert.equal(requests[0].request.params.refreshToken, false);
    assert.equal((await nodeRequest(cdp, "local", "thread/read", { threadId: "fixture-thread" }, 1000)).thread.cwd, "/disposable");
    const started = Date.now();
    assert.deepEqual(await api.requestSpeed({ model: "gpt-6.3-astra" }), speed);
    const { request, timeoutMs } = requests.at(-1);
    assert.equal(request.params.model, "gpt-6.3-astra");
    assert.ok(request.params.deadlineMs >= started + 9_000 && request.params.deadlineMs <= Date.now() + 9_000);
    assert.equal(timeoutMs, 10_000);
    assert.deepEqual(await api.requestComposerRpc("local", "skills/list", { cwds: ["/disposable"] }), { data: [] });
    const timedOut = await rustRequest("thread/interrupt", { threadId: "fixture-thread", turnId: "fixture-turn" }, 5);
    assert.equal(timedOut.failure, "timeout");
    assert.deepEqual(requests.map(({ request }) => request.method),
      ["account/read", "thread/read", "codexPanel/requestSpeed", "skills/list", "thread/interrupt"]);
    assert.equal(legacyMessages.length, build === 36969 ? requests.length : 0);
    assert.equal(listeners.size, 0);
  });
}

test("App Server diagnostics distinguish unmatched responses from successful replies without logging content", async () => {
  for (const mode of ["success", "wrong-host", "transport-error"]) {
    const logs = [];
    const request = vm.runInNewContext(`let codexAppServerRequestSequence = 0; const taskConversationAppServerTimeoutMs = 30000; ${appServerSource}; requestCodexAppServerViaCdp`, {
      process: { pid: 1 }, console: { error: (line) => logs.push(JSON.parse(line)) },
    });
    const cdp = { async send(method, { expression }) {
      assert.equal(method, "Runtime.evaluate");
      if (mode === "transport-error") throw new Error("Context destroyed");
      let listener, timeout, sent;
      const window = {
        setTimeout(callback) { timeout = callback; return 1; }, clearTimeout() {},
        addEventListener(type, callback) { listener = callback; },
        removeEventListener() { listener = null; },
        electronBridge: { sendMessageFromView(message) { sent = message; } },
      };
      const pending = vm.runInNewContext(expression, { window, document: { readyState: "complete" } });
      await Promise.resolve();
      await Promise.resolve();
      listener({ data: { type: "fetch-response", requestId: mode === "wrong-host" ? "other" : sent.requestId, status: 200, bodyJsonString: JSON.stringify({ result: { secret: "response-content" } }) }, stopImmediatePropagation() {} });
      if (mode === "wrong-host") timeout();
      const value = await pending;
      assert.equal(listener, null);
      return { result: { value } };
    } };
    const result = request(cdp, "local", "thread/read", { threadId: "thread-test", instruction: "private-prompt" }, 3000);
    if (mode === "success") assert.equal((await result).secret, "response-content");
    else await assert.rejects(result, mode === "wrong-host" ? /timed out/ : /Context destroyed/);
    assert.equal(logs.length, 2);
    assert.equal(logs[1].requestId, logs[0].requestId);
    assert.equal(logs[1].timeoutMs, 3000);
    assert.equal(logs[1].outcome, mode === "wrong-host" ? "timeout" : mode);
    if (mode === "wrong-host") {
      assert.equal(logs[1].matchingId, 0);
      assert.equal(logs[1].sent, true);
    }
    assert.doesNotMatch(JSON.stringify(logs), /private-prompt|response-content/);
  }
});

test("composer diagnostics report the failing insertion stage without logging the prompt", async () => {
  const functionSource = source.slice(source.indexOf("async function prefillTaskComposerViaCdp("), source.indexOf("async function sendHostResponse("));
  const logs = [];
  const prefill = vm.runInNewContext(`${functionSource}; prefillTaskComposerViaCdp`, {
    realpath: async (value) => value,
    console: { error: (line) => logs.push(JSON.parse(line)) },
  });
  const cdp = { async send(method) {
    if (method === "Input.insertText") throw new Error("Input unavailable");
    return { result: { value: { ready: true, matches: false } } };
  } };
  await assert.rejects(prefill(cdp, undefined, { skills: [], instruction: "private-prompt" }), /Input unavailable/);
  assert.equal(logs[0].stage, "insert-instruction");
  assert.equal(logs[0].editorReady, true);
  assert.equal(logs[0].outcome, "error");
  assert.doesNotMatch(JSON.stringify(logs), /private-prompt/);
});

test("the resident injector authenticates its launcher-managed Panel service", () => {
  assert.match(supervisorSource, /function createPanelSupervisor/);
  assert.match(source, /CODEX_PANEL_INSTANCE_TOKEN/);
  assert.match(source, /createHmac\("sha256"/);
  assert.match(source, /x-codex-panel-challenge/);
  assert.match(source, /proof/);
  assert.match(source, /panelInstanceSecret/);
  assert.match(source, /Page\.setDocumentContent/);
  assert.match(runtimeSource, /request\.action === "load-frame"/);
  assert.match(supervisorSource, /ensureInFlight/);
  assert.match(supervisorSource, /await terminateManagedChild\(managedChild\)/);
  assert.match(source, /await supervisor\.ensure\(\)/);
  assert.match(source, /it will be restarted automatically/);
  assert.match(source, /AbortSignal\.timeout\(1_500\)/);
  assert.match(source, /__CODEX_PANEL_FRAME_CAPABILITY__/);
  assert.match(runtimeSource, /request\.frameCapability/);
});

test("the CDP bridge accepts local prefill, SSH conversation, and attachment actions", () => {
  const appServerRequestSource = source.slice(
    source.indexOf("async function requestCodexAppServerViaCdp"),
    source.indexOf("async function applyPanelAutomationPolicy"),
  );
  assert.match(source, /const hostBindingName = "__codexPanelHostV1"/);
  assert.match(runtimeSource, /request\.action === "ensure"/);
  assert.match(runtimeSource, /request\.action === "prefill-task-composer"/);
  assert.match(runtimeSource, /request\.action === "confirm-task-conversation"/);
  assert.match(runtimeSource, /request\.action === "start-task-conversation"/);
  assert.match(runtimeSource, /request\.action === "open-attachment"/);
  assert.match(runtimeSource, /request\.action === "open-external"/);
  assert.match(runtimeSource, /request\.instruction\.length <= 16_384/);
  assert.match(runtimeSource, /function validSkillReference\(skill\)/);
  assert.match(runtimeSource, /request\.skills === undefined[\s\S]*?validSkillReference\(\{/);
  assert.match(runtimeSource, /request\.skills\.every\(validSkillReference\)/);
  assert.match(source, /function prefillTaskComposerViaCdp/);
  assert.match(source, /async function confirmTaskConversationViaCdp/);
  assert.match(source, /async function startTaskConversationViaCdp/);
  assert.match(source, /function requestCodexAppServerViaCdp/);
  assert.doesNotMatch(appServerRequestSource, /contextId/);
  assert.match(source, /source: "panel_thread_create"/);
  assert.match(source, /"thread\/read"/);
  assert.match(source, /"thread\/name\/set"/);
  assert.match(source, /async function openAttachment/);
  assert.match(source, /cdp\.send\("Input\.insertText", \{ text: "\$" \}\)/);
  assert.match(source, /data-composer-overlay-floating-ui/);
  assert.match(source, /button\[data-list-navigation-item="true"\]/);
  assert.match(source, /skill-mention-path/);
  assert.match(source, /some\(\(candidate\) => candidate\.getClientRects\(\)\.length > 0\)\)\(\)/);
  assert.match(source, /cdp\.send\("Input\.insertText", \{ text: instruction \}\)/);
  assert.match(source, /const stageDeadline = \(\) => Date\.now\(\) \+ 8_000/);
  assert.match(source, /compact\(editor\.textContent\)\.includes\(compact\(instruction\)\)/);
  assert.match(source, /Runtime\.bindingCalled/);
  assert.match(source, /Page\.createIsolatedWorld/);
  assert.match(source, /Runtime\.addBinding", \{\s*name: hostBindingName,\s*executionContextId:/);
  assert.match(source, /params\.executionContextId !== activeContextId/);
  assert.match(runtimeSource, /params\.executionContextId/);
  assert.match(source, /hostResponseMessage/);
  assert.match(source, /if \(keepAlive\) await hostBridge\.install\(\)/);
  assert.match(source, /hostBridge\.publishHeartbeat/);
  assert.match(source, /withoutPanelLauncherEnvironment\(process\.env\)/);
});

test("the CDP bridge exposes only the fixed Panel automation operations", () => {
  assert.match(source, /parsePanelAutomationHostRequest/);
  assert.match(source, /reconcilePanelAutomation/);
  assert.match(runtimeSource, /request\.action === "automation"/);
  assert.match(source, /function requestCodexAutomationViaCdp/);
  assert.match(source, /new Set\(\[\s*"list-automations",\s*"automation-create",\s*"automation-update",\s*"automation-run-now",\s*"inbox-items",\s*\]\)/);
  assert.match(source, /bridge\.sendMessageFromView\(\{\s*type: "fetch",\s*requestId,/);
  assert.match(source, /method: "POST"/);
  assert.match(source, /vscode:\/\/codex\/\$\{method\}/);
  assert.match(source, /body: JSON\.stringify\(params\)/);
  assert.match(source, /message\.type !== "fetch-response"/);
  assert.match(source, /message\.responseType/);
  assert.match(source, /message\.status/);
  assert.match(source, /message\.bodyJsonString/);
  assert.doesNotMatch(source, /automation-delete/);
  assert.doesNotMatch(source, /automations\.toml/);
});

test("passive automation policy keeps idle pauses and only resumes quota pauses", () => {
  assert.match(source, /panelAutomationPolicyOperation/);
  assert.match(source, /previousQuotaState: current\.quota\?\.state/);
  assert.match(source, /enqueueQuotaPolicyMutation\(record, rpc, \{ explicit: true \}\)/);
  assert.match(
    source,
    /!explicit && result\.operation === "list" && result\.item\?\.status === "PAUSED"/,
  );
  assert.match(source, /enabledByUser: false/);
  assert.match(source, /record\.quota \? \{ quota: record\.quota \} : \{\}/);
});

test("the package injection command remains resident for tab-triggered recovery", () => {
  assert.match(packageJson.scripts["codex:inject"], /--watch/);
  assert.match(packageJson.scripts["codex:daemon"], /--daemon --open/);
  assert.match(source, /function startResidentInjector/);
  assert.match(source, /const defaultCodexDebuggingPort = 9229/);
  assert.match(source, /port: defaultCodexDebuggingPort/);
  assert.match(source, /--startup-token/);
  assert.match(source, /__codexPanelHostStartupTokenV1/);
});

test("the Windows launcher control pipe opens, checks, and stops the managed Panel", () => {
  assert.match(source, /createInterface\(\{ input: process\.stdin, terminal: false \}\)/);
  assert.match(source, /action === "open"/);
  assert.match(source, /action === "status"/);
  assert.match(source, /action === "stop"/);
  assert.match(source, /openPanelSignalQueued/);
  assert.match(source, /openPanelSignalOpened/);
  assert.match(source, /panelManagedStatus/);
  assert.match(source, /openedStatus\.pageVisible === true/);
  assert.match(source, /renderer did not confirm page visibility/);
  assert.match(source, /shouldOpen && \(!status\.pageVisible \|\| !status\.frameReady \|\| !frameLoaded\)/);
  assert.match(
    source,
    /controlServer = await startInjectorControlServer/,
  );
  assert.match(source, /injectorControlSocketPath\(panelRuntimeFile, options\.startupToken\)/);
});

test("attach reconciles the renderer against a hashed current injection source", () => {
  assert.match(source, /createHash\("sha256"\)/);
  assert.match(source, /__CODEX_PANEL_SOURCE_HASH__/);
  assert.match(source, /sourceHash: window\.__codexPanelInjection__\?\.sourceHash \|\| null/);
  assert.doesNotMatch(source, /window\.__codexTaskboardInjection__/);
  assert.match(source, /const injectionScriptIdentifierName = "__CODEX_PANEL_SCRIPT_IDENTIFIER__"/);
  assert.match(source, /scriptIdentifier: window\[\$\{JSON\.stringify\(injectionScriptIdentifierName\)\}\] \|\| null/);
  assert.match(source, /Page\.removeScriptToEvaluateOnNewDocument/);
  assert.match(source, /Page\.addScriptToEvaluateOnNewDocument/);
  assert.match(source, /reconcileInjectionRuntime/);
  assert.match(source, /expectedSourceHash/);
});

test("the injector ignores auxiliary Codex windows", () => {
  assert.match(source, /!target\.url\?\.includes\("initialRoute=%2Fglobal-dictation"\)/);
});

test("a completed web build refreshes an already-open Codex iframe", () => {
  assert.match(packageJson.scripts.build, /--refresh-if-running/);
  assert.match(packageJson.scripts["codex:refresh"], /--refresh/);
  assert.match(source, /async function refreshPanelFrames/);
  assert.match(source, /function codexDebuggingPorts/);
  assert.match(source, /--remote-debugging-port=/);
  assert.match(source, /panel\.reloadFrame\(\)/);
  assert.match(source, /__codex_panel_refresh/);
  assert.match(source, /await restartResidentInjectorForRefresh\(port\)/);
});

test("the injected iframe selects ordinary or private service paths explicitly", () => {
  assert.match(source, /const privatePanelMode = Boolean\(panelInstanceToken && panelInstanceSecret\)/);
  assert.match(source, /const panelBaseUrl = privatePanelMode[\s\S]*?encodeURIComponent\(panelInstanceToken\)[\s\S]*?: panelOrigin/);
  assert.match(source, /const panelPageUrl = `\$\{panelBaseUrl\}\/\?host=codex`/);
  assert.match(source, /window\.__CODEX_PANEL_URL__ = \$\{JSON\.stringify\(panelPageUrl\)\}/);
  assert.match(source, /window\.__CODEX_PANEL_PRIVATE_FRAME__ = \$\{JSON\.stringify\(privatePanelMode\)\}/);
});

test("Panel environment is primary and private identity is never generated implicitly", () => {
  assert.match(source, /process\.env\[`CODEX_PANEL_\$\{name\}`\][\s\S]*?process\.env\[`CODEX_TASKBOARD_\$\{name\}`\]/);
  assert.match(source, /const panelInstanceToken = panelEnvironment\("INSTANCE_TOKEN"\)/);
  assert.match(source, /const panelInstanceSecret = panelEnvironment\("INSTANCE_SECRET"\)/);
  assert.doesNotMatch(source, /INSTANCE_TOKEN[^\n]*randomUUID/);
  assert.doesNotMatch(source, /INSTANCE_SECRET[^\n]*randomBytes/);
  assert.match(source, /if \(!privatePanelMode\) return isReachable\(panelHealthUrl\)/);
  assert.match(source, /assertPanelServiceModeAvailable/);
  assert.match(source, /already running without the configured private identity/);
});

test("desktop manager lifecycle commands return before normal launch setup", () => {
  assert.match(source, /else if \(arg === "--discover-port"\) options\.discoverPort = true/);
  assert.match(source, /else if \(arg === "--status"\) options\.status = true/);
  assert.match(source, /else if \(arg === "--open-existing"\) options\.openExisting = true/);
  assert.match(source, /else if \(arg === "--stop-residents"\) options\.stopResidents = true/);
  assert.match(source, /else if \(arg === "--app-executable"\) options\.appExecutable = path\.resolve/);
  assert.match(source, /--status requires --startup-token/);
  assert.match(source, /--open-existing requires --startup-token/);
  assert.match(source, /residentInjectorCommandMatches\([\s\S]*?Refusing to stop unowned Panel injector/);
});

test("validated executable launch preserves TCP and pipe security flags", () => {
  assert.match(source, /function validatedCodexExecutablePath\(executablePath\)/);
  assert.match(source, /accessSync\(executablePath, constants\.X_OK\)/);
  assert.match(source, /export function launchCodex\(executablePath, port\)/);
  assert.match(source, /--remote-debugging-port=\$\{port\}/);
  assert.match(source, /--remote-debugging-pipe/);
  assert.match(source, /--disable-features=LocalNetworkAccessForSubframeNavigations/);

  const tcpLaunchStart = source.indexOf("export function launchCodex");
  const tcpLaunchEnd = source.indexOf("async function launchCodexWithPipe", tcpLaunchStart);
  const tcpLaunchSource = source.slice(tcpLaunchStart, tcpLaunchEnd);
  assert.match(tcpLaunchSource, /process\.platform === "win32"[\s\S]*?activateWindowsCodex/);
  assert.match(tcpLaunchSource, /spawn\(\s*"\/usr\/bin\/open"/);
  assert.match(tcpLaunchSource, /"-W",\s*"-n",\s*"-a",\s*applicationPath,\s*"--args"/);
  assert.doesNotMatch(tcpLaunchSource, /spawn\(\s*validatedCodexExecutablePath/);
});

test("private CDP pipe launch and renderer recovery remain enabled", () => {
  assert.match(source, /--remote-debugging-pipe/);
  assert.match(source, /new CdpPipeBrowser\(child\)/);
  assert.match(source, /pipeCdpRuntime\(launched\.browser\)/);
  assert.match(source, /Page\.setBypassCSP/);
  assert.match(source, /frameReady: window\.__codexPanelInjection__\?\.ready === true/);
  assert.match(source, /hostBridge\.publishHeartbeat\(\)/);
  assert.match(source, /openRuntimePanel[\s\S]*?injectionReadinessMatches\(status/);
  assert.match(source, /const hasOpenPending = \(\) => openedRequestGeneration < openRequestGeneration/);
  assert.match(source, /if \(idleAfterNormalExit\)[\s\S]*?if \(!hasOpenPending\(\)\) continue/);
});

test("managed private-CDP spawn failures wait for another open request", async () => {
  const launchStart = source.indexOf("function managedCodexSpawnFailure");
  const launchEnd = source.indexOf("class CdpConnection", launchStart);
  assert.notEqual(launchStart, -1);
  assert.notEqual(launchEnd, -1);

  const executable = String.raw`C:\Users\alice\AppData\Roaming\Codex Panel\codex-runtime\codex.exe`;
  const profile = String.raw`C:\Users\alice\AppData\Roaming\Codex Panel\codex-profile`;
  const launches = [];
  let spawnMode = "failure";
  let browserOpenCount = 0;
  class TestPipeBrowser {
    constructor(child) {
      this.child = child;
    }

    async open() {
      browserOpenCount += 1;
    }
  }
  const { launchCodexWithPipe } = vm.runInNewContext(
    `(() => {
      ${source.slice(launchStart, launchEnd)}
      return { launchCodexWithPipe };
    })()`,
    {
      CdpPipeBrowser: TestPipeBrowser,
      Error,
      once,
      validatedCodexExecutablePath: (appPath) => appPath,
      independentCodexProfilePath: profile,
      process: { env: { SAFE_VALUE: "kept", CODEX_PANEL_SECRET: "removed" } },
      spawn: (command, args, options) => {
        launches.push({ command, args, options });
        const child = new EventEmitter();
        child.exitCode = null;
        child.signalCode = null;
        child.kill = () => true;
        if (spawnMode === "success") {
          child.pid = 376;
        } else {
          queueMicrotask(() => child.emit("error", Object.assign(
            new Error(`spawn ${command} EPERM`),
            {
              code: "EPERM",
              errno: -4048,
              syscall: `spawn ${command}`,
            },
          )));
        }
        return child;
      },
      withoutPanelLauncherEnvironment: (environment) => ({
        SAFE_VALUE: environment.SAFE_VALUE,
      }),
    },
  );

  await assert.rejects(launchCodexWithPipe(executable), (failure) => {
    assert.equal(failure.managedCodexSpawnFailure, true);
    assert.match(failure.message, /Managed Codex spawn failed/);
    assert.match(failure.message, /--user-data-dir=<panel-profile>/);
    assert.match(failure.message, /code=EPERM/);
    assert.match(failure.message, /errno=-4048/);
    assert.doesNotMatch(failure.message, /codex-profile/);
    return true;
  });
  assert.equal(browserOpenCount, 0);

  spawnMode = "success";
  const launched = await launchCodexWithPipe(executable);
  assert.equal(launched.child.pid, 376);
  assert.equal(browserOpenCount, 1);
  assert.equal(launches.at(-1).command, executable);
  assert.deepEqual(Array.from(launches.at(-1).args), [
    `--user-data-dir=${profile}`,
    "--remote-debugging-pipe",
    "--disable-features=LocalNetworkAccessForSubframeNavigations",
  ]);
  assert.deepEqual(
    Object.fromEntries(Object.entries(launches.at(-1).options.env)),
    { SAFE_VALUE: "kept" },
  );

  assert.match(source, /if \(!options\.watch \|\| error\?\.managedCodexSpawnFailure !== true\) throw error/);
  assert.equal(source.match(/const launchRequestGeneration = openRequestGeneration;/g)?.length, 3);
  assert.equal(
    source.match(
      /openedRequestGeneration = Math\.max\(\s*openedRequestGeneration,\s*launchRequestGeneration,\s*\);/g,
    )?.length,
    3,
  );
  assert.match(source, /if \(!hasOpenPending\(\)\) continue;/);
  assert.match(source, /idleAfterNormalExit = true;\s*console\.error\(`Waiting for Codex launch:/);
});

test("CSP bypass and quota module replacement use one cache-bypassing renderer reload", async () => {
  assert.match(
    source,
    /export async function waitForRendererReady\([\s\S]*?document\.readyState[\s\S]*?state\?\.href\?\.startsWith\("app:\/\/"\)/,
  );
  assert.match(
    source,
    /export async function reloadRenderer\([\s\S]*?Page\.loadEventFired[\s\S]*?Page\.reload/,
  );

  const injectionStart = source.indexOf("async function injectTarget");
  const injectionEnd = source.indexOf("async function injectAll", injectionStart);
  const injectionSource = source.slice(injectionStart, injectionEnd);
  assert.match(
    injectionSource,
    /waitForRendererReady\(cdp, 15_000\)[\s\S]*?Page\.setBypassCSP[\s\S]*?registerInjectionSource\(cdp, source\)[\s\S]*?reloadRenderer\(cdp, 15_000\)/,
  );
  assert.match(
    injectionSource,
    /reconcileInjectionRuntime\([\s\S]*?reloadRenderer: \(\) => reloadRenderer\(cdp, 15_000\)/,
  );
  const reloadSource = source.slice(source.indexOf("export async function reloadRenderer("), source.indexOf("function tcpCdpRuntime("));
  const reload = vm.runInNewContext(`${reloadSource.replace("export ", "")}; reloadRenderer`);
  let listening = false;
  let finishLoad;
  await reload({
    waitFor(event, timeout) {
      assert.equal(event, "Page.loadEventFired");
      assert.equal(timeout, 15_000);
      listening = true;
      return new Promise(resolve => { finishLoad = resolve; });
    },
    async send(method, options) {
      assert.equal(listening, true);
      assert.equal(method, "Page.reload");
      assert.equal(options?.ignoreCache, true, "reconnecting must reload the native module graph");
      finishLoad();
    },
  }, 15_000);
});

test("injector cleanup never terminates the launched ChatGPT process", () => {
  const cleanupSource = source.slice(
    source.indexOf("  const cleanup = () =>", source.indexOf("async function main")),
    source.indexOf("  try {", source.indexOf("  const cleanup = () =>", source.indexOf("async function main"))),
  );
  assert.match(cleanupSource, /launchedCodex\?\.unref\?\.\(\)/);
  assert.doesNotMatch(cleanupSource, /launchedCodex\.kill/);
});


test("injection code identity survives host address and capability rotation", async () => {
  const start = source.indexOf('async function currentInjectionSource()');
  const end = source.indexOf('async function resolveRunnableCodexExecutable', start);
  const context = vm.createContext({
    createHash, URL, path, projectRoot: '/fixture', injectionPath: '/fixture/inject.js',
    readFile: async (path) => String(path).endsWith('inject.js') ? '// injection' : '// quota',
    panelOrigin: 'http://127.0.0.1:10001', panelPageUrl: 'http://127.0.0.1:10001/first/',
    privatePanelMode: true, hostCapability: 'first', injectionSourceHashName: '__CODEX_PANEL_SOURCE_HASH__',
  });
  vm.runInContext(source.slice(start, end).replaceAll('import.meta.url', '"file:///fixture/injector.mjs"'), context);
  const first = await vm.runInContext('currentInjectionSource()', context);
  Object.assign(context, { panelOrigin: 'http://127.0.0.1:10002', panelPageUrl: 'http://127.0.0.1:10002/second/', hostCapability: 'second' });
  const second = await vm.runInContext('currentInjectionSource()', context);
  assert.equal(second.sourceHash, first.sourceHash, 'restarting a service is not a code update');
  assert.notEqual(second.source, first.source, 'connection credentials must still rotate');
  context.readFile = async (filename) => String(filename).endsWith('spritesheet.webp') ? 'updated pet image'
    : String(filename).endsWith('inject.js') ? '// injection' : '// quota';
  const updatedPet = await vm.runInContext('currentInjectionSource()', context);
  assert.notEqual(updatedPet.sourceHash, first.sourceHash, 'changing packaged pet assets is a code update');
  context.readFile = async (filename) => String(filename).endsWith('inject.js') ? '// upgraded injection UI' : '// quota';
  const upgraded = await vm.runInContext('currentInjectionSource()', context);
  assert.notEqual(upgraded.sourceHash, first.sourceHash, 'changing the injection UI still refreshes the runtime');
});


test("retired isolated host listeners do not duplicate notifications or accept old requests", () => {
  const start = source.indexOf('expression: `(() => {\n          const capability =');
  const end = source.indexOf('`,', start);
  const template = source.slice(start + 'expression: '.length, end + 1);
  const listeners = [];
  const notifications = [], requests = [];
  const window = { location: { origin: 'https://codex.invalid' }, addEventListener: (_, fn) => listeners.push(fn) };
  const context = vm.createContext({ window, notify: (value) => notifications.push(value), request: (value) => requests.push(value) });
  const install = (hostCapability) => {
    const script = vm.runInNewContext(template, { hostCapability, codexNotificationBindingName: 'notify', hostRequestMessage: 'request', hostBindingName: 'request' });
    vm.runInContext(script, context);
  };
  const send = (data) => listeners.forEach(fn => fn({ source: window, origin: window.location.origin, data }));
  install('old-host');
  install('new-host');
  send({ type: 'mcp-notification', hostId: 'local', method: 'thread/updated' });
  assert.equal(notifications.length, 1);
  send({ type: 'request', capability: 'old-host', payload: { id: 'stale' } });
  assert.equal(requests.length, 0);
  send({ type: 'request', capability: 'new-host', payload: { id: 'current' } });
  assert.equal(requests.length, 1);
});


test("Windows initial and repeated Panel opens foreground only the managed PID without failing on focus refusal", async () => {
  const start = source.indexOf("    const foregroundManagedCodex = () => {");
  const end = source.indexOf('    if (options.watch && process.platform === "win32")', start);
  const firstStart = source.indexOf("    if (firstResults.length > 0) {");
  const firstEnd = source.indexOf("    if (!options.watch) {", firstStart);
  const calls = [], errors = [], avatarSyncs = [];
  let denyFocus = false, opens = true;
  const context = {
    process: { platform: "win32", env: { SAFE: "1" } },
    activateWindowsCodexWindow(pid, env) {
      calls.push({ pid, env });
      if (denyFocus) throw new Error("foreground denied");
    },
    withoutPanelLauncherEnvironment: (env) => env,
    openRuntimePanel: async () => opens,
    publishManagedStatus: async () => {}, emitLauncherEvent() {},
    syncAvatarWindows: async (keepAlive) => { avatarSyncs.push(keepAlive); },
    forwardCodexAppServerNotification() {}, registerRoutableCodexConnection() {}, unregisterRoutableCodexConnection() {},
    console: { error: (message) => errors.push(message), log() {} },
  };
  const api = vm.runInNewContext(`(() => {
    let codexProcess = { pid: 456 }, openRequestGeneration = 1, openedRequestGeneration = 0, openRequestInFlight = null;
    const cdpRuntime = {}, sourceHash = "test", options = { startupToken: "isolated", watch: true };
    ${source.slice(start, end)}
    return {
      async initial() {
        const firstResults = [{}], shouldOpenFirstTarget = true, firstOpenGeneration = openRequestGeneration;
        ${source.slice(firstStart, firstEnd)}
      },
      reopen() { openRequestGeneration++; return requestPanelOpen(); },
      detach() { codexProcess = null; },
    };
  })()`, context);
  await api.initial();
  assert.equal(calls.length, 1);
  assert.deepEqual(avatarSyncs, [true]);
  assert.equal(await api.reopen(), true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], { pid: 456, env: { SAFE: "1" } });
  denyFocus = true;
  assert.equal(await api.reopen(), true);
  assert.match(errors[0], /foreground denied/);
  opens = false;
  assert.equal(await api.reopen(), false);
  assert.equal(calls.length, 3);
  opens = true;
  api.detach();
  assert.equal(await api.reopen(), true);
  assert.equal(calls.length, 3);
});
