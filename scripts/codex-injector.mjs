#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { accessSync, constants, createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, realpath, stat, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

import { resolvePort } from "../server/app.mjs";
import { resolveCodexExecutable } from "../shared/codex-executable.mjs";
import { withoutPanelLauncherEnvironment } from "../shared/codex-environment.mjs";
import {
  parsePanelAutomationHostRequest,
  reconcilePanelAutomation,
  panelAutomationPolicyOperation,
} from "../shared/panel-automation.mjs";
import {
  continueTaskConversation,
  findTaskConversations,
  findResidentInjectorPids,
  handleHostBindingPayload,
  injectionReadinessMatches,
  interruptNativeCodexThread,
  reconcileInjectionRuntime,
  residentInjectorCommandMatches,
  restartResidentInjector,
  stopResidentInjectors,
  startPanelHostHeartbeats,
} from "./codex-injector-runtime.mjs";
import { readThreadUsage } from "./codex-thread-usage.mjs";
import { downloadCodexUpdate, findCodexRspackRequire, readCodexUpdateState, readCodexUpdateStatus } from "./codex-update.mjs";
import { createCodexUpdateDownload } from "./codex-update-download.mjs";
import { readCodexQuotaStatus } from "./codex-rate-limits.mjs";
import { prepareCodexDotEntry } from "./codex-dot-entry.mjs";
import { prepareCodexThreadTabs } from "./codex-thread-tabs.mjs";
import { prepareCodexProviderUltrafast } from "./codex-provider-ultrafast.mjs";
import { createUltrafastCatalogAdapter } from "./codex-provider-ultrafast-catalog.mjs";
import { startSharedSessionGateway } from "./codex-shared-session.mjs";
import { readSharedSessionInitialization, retainSharedConversation } from "./codex-shared-session-native.mjs";
import { prepareCodexProviderQuotaFix, watchCodexProviderQuotaPreferences } from "./codex-provider-quota.mjs";
import { prepareCodexRspack, applyCodexRspackFeature } from "./codex-rspack.mjs";
import { nativePetSelection } from "./codex-rspack-pets.mjs";
import { listPetAnimations, readPetAnimations } from "./pet-animations.mjs";
import { createPanelSupervisor } from "./panel-supervisor.mjs";
import {
  CdpPipeBrowser,
  validatedLoopbackCdpWebSocketUrl,
} from "./codex-cdp-pipe.mjs";
import {
  closeInjectorControlServer,
  injectorControlSocketPath,
  publishInjectorRuntime,
  removeInjectorRuntime,
  sendInjectorControlRequest,
  startInjectorControlServer,
  stopManagedInjector,
} from "./codex-injector-control.mjs";
import {
  activateWindowsCodex,
  activateWindowsCodexWindow,
  windowsCodexProcesses,
  windowsCodexProfileArgument,
} from "./windows-codex.mjs";

const catalogRequestRuntime = vm.runInNewContext(`(${await readFile(new URL("../runtime/src/injector/assets/ultrafast_runtime.js", import.meta.url), "utf8")})`)({ getSnapshot: () => true });
catalogRequestRuntime.resolveCatalog = scope => prepareUltrafastCatalog(scope);

const injectorPath = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(injectorPath), "..");
const defaultCodexDebuggingPort = 9229;
const panelEnvironment = (name) => (
  process.env[`CODEX_PANEL_${name}`]?.trim()
  || process.env[`CODEX_TASKBOARD_${name}`]?.trim()
  || null
);
const independentCodexProfilePath = panelEnvironment("CODEX_PROFILE")
  ? path.resolve(panelEnvironment("CODEX_PROFILE"))
  : process.platform === "linux"
    ? path.join(os.tmpdir(), "codex-panel-independent-profile-v2")
    : "/private/tmp/codex-panel-independent-profile-v2";
const injectionPath = path.join(projectRoot, "inject", "codex-panel.user.js");
const panelDataDirectory = panelEnvironment("DATA_DIR")
  ? path.resolve(panelEnvironment("DATA_DIR"))
  : path.join(projectRoot, ".data");
const panelRuntimeFile = panelEnvironment("RUNTIME_FILE")
  ? path.resolve(panelEnvironment("RUNTIME_FILE"))
  : null;
const listenFdValue = panelEnvironment("LISTEN_FD");
const panelListenFd = listenFdValue === null
  ? null
  : Number(listenFdValue);
if (panelListenFd !== null && (
  !Number.isInteger(panelListenFd)
  || panelListenFd < 3
  || panelListenFd > 255
)) {
  throw new Error("CODEX_PANEL_LISTEN_FD must be an inherited file descriptor");
}
const automationPoliciesPath = path.join(
  panelDataDirectory,
  "codex-automation-policies.json",
);
const panelInstanceToken = panelEnvironment("INSTANCE_TOKEN");
const panelInstanceSecret = panelEnvironment("INSTANCE_SECRET");
if (Boolean(panelInstanceToken) !== Boolean(panelInstanceSecret)) {
  throw new Error("Panel instance token and secret must be configured together");
}
const privatePanelMode = Boolean(panelInstanceToken && panelInstanceSecret);
const panelVersion = panelEnvironment("VERSION") || "development";
const panelOrigin = `http://127.0.0.1:${resolvePort()}`;
const panelHealthUrl = `${panelOrigin}/health`;
const panelBaseUrl = privatePanelMode
  ? `${panelOrigin}/${encodeURIComponent(panelInstanceToken)}`
  : panelOrigin;
const panelPageUrl = `${panelBaseUrl}/?host=codex`;
const hostBindingName = "__codexPanelHostV1";
const hostRequestMessage = "__codexPanelHostRequestV1";
const hostResponseMessage = "__codexPanelHostResponseV1";
const hostHeartbeatMessage = "__codexPanelHostHeartbeatV1";
const hostStartupTokenName = "__codexPanelHostStartupTokenV1";
const codexNotificationBindingName = "__codexPanelCodexNotificationV1";
const hostCapability = randomUUID();
const injectionSourceHashName = "__CODEX_PANEL_SOURCE_HASH__";
const injectionScriptIdentifierName = "__CODEX_PANEL_SCRIPT_IDENTIFIER__";
const codexAutomationMethods = new Set([
  "list-automations",
  "automation-create",
  "automation-update",
  "automation-run-now",
  "inbox-items",
]);
let codexAutomationRequestSequence = 0;
let codexAppServerRequestSequence = 0;
const taskConversationOperations = new Map();
const taskConversationFailureTtlMs = 120_000;
const quotaPolicyTimers = new Map();
const quotaPolicyRecords = new Map();
const quotaPolicyQueues = new Map();
const quotaPolicyCdps = new Set();
const restoredQuotaPolicyCdps = new WeakSet();
const quotaPolicyRestorePromises = new WeakMap();
let quotaPoliciesLoadPromise = null;
let quotaPoliciesWritePromise = Promise.resolve();
const taskConversationAppServerTimeoutMs = 30_000;

function stableCodexUserId(account) {
  const email = account?.account?.type === "chatgpt"
    && typeof account.account.email === "string"
    ? account.account.email.trim().toLowerCase()
    : "";
  if (!email) return "";
  const digest = createHash("sha256")
    .update("codex-taskboard-user\0")
    .update(email)
    .digest("hex");
  return `codex-user-${digest}`;
}

function parseArgs(argv) {
  const options = {
    port: defaultCodexDebuggingPort,
    portExplicit: false,
    cdpPipe: false,
    launch: false,
    watch: false,
    open: false,
    refresh: false,
    refreshIfRunning: false,
    attachExisting: false,
    discoverPort: false,
    openExisting: false,
    status: false,
    startupToken: null,
    daemon: false,
    stopResidents: false,
    stopManaged: false,
    controlAction: null,
    screenshot: null,
    appPath: process.platform === "linux" ? "/usr/bin/chatgpt" : "/Applications/ChatGPT.app",
    appExecutable: null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--launch") options.launch = true;
    else if (arg === "--cdp-pipe") options.cdpPipe = true;
    else if (arg === "--watch") options.watch = true;
    else if (arg === "--open") options.open = true;
    else if (arg === "--refresh") options.refresh = true;
    else if (arg === "--refresh-if-running") options.refreshIfRunning = true;
    else if (arg === "--attach-existing") options.attachExisting = true;
    else if (arg === "--discover-port") options.discoverPort = true;
    else if (arg === "--open-existing") options.openExisting = true;
    else if (arg === "--status") options.status = true;
    else if (arg === "--startup-token") {
      options.startupToken = argv[++index];
      if (!/^[a-z0-9-]{1,100}$/i.test(options.startupToken || "")) {
        throw new Error("--startup-token must be an identifier");
      }
    }
    else if (arg === "--daemon") options.daemon = true;
    else if (arg === "--stop-residents") options.stopResidents = true;
    else if (arg === "--stop-managed") options.stopManaged = true;
    else if (arg === "--control") {
      options.controlAction = argv[++index];
      if (!["status", "open", "shutdown"].includes(options.controlAction)) {
        throw new Error("--control must be status, open, or shutdown");
      }
    }
    else if (arg === "--port") {
      options.port = Number(argv[++index]);
      options.portExplicit = true;
    }
    else if (arg === "--screenshot") options.screenshot = path.resolve(argv[++index]);
    else if (arg === "--app-path") options.appPath = path.resolve(argv[++index]);
    else if (arg === "--app-executable") options.appExecutable = path.resolve(argv[++index]);
    else throw new Error(`Unknown option: ${arg}`);
  }

  if (process.platform === "linux" && options.launch) options.cdpPipe = true;

  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error("--port must be an integer between 1 and 65535");
  }
  if (options.cdpPipe && !options.launch) {
    throw new Error("--cdp-pipe requires --launch");
  }
  return options;
}

async function fetchJson(url) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(3_000) });
  } catch (error) {
    throw new Error(`无法连接 Codex 调试端口 ${new URL(url).port}（${error.cause?.code || error.name}）。直接打开 Codex 可能未开启调试端口。请先保存工作，再在 Panel 点击“重启服务”，按提示重启 Codex；以后请从 Codex Panel 启动 Codex。`, { cause: error });
  }
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.json();
}

async function requestPanelApi(pathname, body) {
  const response = await fetch(`${panelBaseUrl}${pathname}`, {
    method: "POST",
    cache: "no-store",
    ...(body === undefined ? {} : {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.error?.message ?? result?.message ?? `Panel returned HTTP ${response.status}`);
  }
  return result ?? {};
}

async function isReachable(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1_500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function isPanelReachable() {
  if (!privatePanelMode) return isReachable(panelHealthUrl);
  const challenge = randomBytes(32).toString("hex");
  try {
    const response = await fetch(panelHealthUrl, {
      headers: { "x-codex-panel-challenge": challenge },
      signal: AbortSignal.timeout(1_500),
    });
    if (!response.ok) return false;
    const body = await response.json();
    const proof = createHmac("sha256", panelInstanceSecret)
      .update(challenge)
      .digest("hex");
    return body?.status === "ok"
      && body.product === "codex-panel"
      && body.version === panelVersion
      && body.proof === proof;
  } catch {
    return false;
  }
}

async function waitUntilReachable(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isReachable(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitUntilPanelReachable(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPanelReachable()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for authenticated ${panelHealthUrl}`);
}

async function assertPanelServiceModeAvailable() {
  if (!privatePanelMode || !(await isReachable(panelHealthUrl))) return;
  if (!(await isPanelReachable())) {
    throw new Error(
      `Panel service on ${panelOrigin} is already running without the configured private identity`,
    );
  }
}

function startPanel({ detached, onCodexAppServerRequest }) {
  const baseStdio = panelListenFd === null
    ? Array(3).fill(detached ? "ignore" : "inherit")
    : Array.from(
      { length: panelListenFd + 1 },
      (_, fd) => (fd === panelListenFd ? "inherit" : (fd < 3 && !detached ? "inherit" : "ignore")),
    );
  const child = spawn(process.execPath, [path.join(projectRoot, "server", "index.mjs")], {
    cwd: projectRoot,
    detached,
    // 后台服务沿用管道通信，Windows 不创建额外控制台。
    windowsHide: true,
    env: privatePanelMode ? {
      ...process.env,
      CODEX_PANEL_INSTANCE_TOKEN: panelInstanceToken,
      CODEX_PANEL_INSTANCE_SECRET: panelInstanceSecret,
      CODEX_PANEL_VERSION: panelVersion,
    } : process.env,
    stdio: [...baseStdio, "ipc"],
  });
  child.on("message", (message) => {
    if (message?.type !== "panel:codex-app-server-request") return;
    void Promise.resolve(onCodexAppServerRequest(message)).then(
      (result) => {
        if (!child.connected) return;
        child.send({
          type: "panel:codex-app-server-response",
          requestId: message.requestId,
          hostId: message.hostId,
          result,
        });
      },
      (error) => {
        if (!child.connected) return;
        child.send({
          type: "panel:codex-app-server-response",
          requestId: message.requestId,
          hostId: message.hostId,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    );
  });
  return child;
}

function codexIsRunning() {
  return spawnSync("/usr/bin/pgrep", ["-x", "ChatGPT"], { stdio: "ignore" }).status === 0;
}

export function codexExecutablePath(appPath) {
  if (process.platform === "linux") {
    return validatedCodexExecutablePath(
      appPath === "/usr/bin/chatgpt" ? "/usr/lib/chatgpt/ChatGPT" : appPath,
    );
  }
  if (process.platform === "win32") return appPath;
  if (process.platform !== "darwin") return validatedCodexExecutablePath(appPath);
  const plistPath = path.join(appPath, "Contents", "Info.plist");
  const plistResult = spawnSync("/usr/bin/plutil", [
    "-extract", "CFBundleExecutable", "raw", "-o", "-", plistPath,
  ], { encoding: "utf8" });
  if (plistResult.status !== 0) {
    const detail = plistResult.stderr?.trim()
      || plistResult.stdout?.trim()
      || plistResult.error?.message
      || `exit status ${plistResult.status}`;
    throw new Error(`Unable to read CFBundleExecutable from ${plistPath}: ${detail}`);
  }
  const executableName = plistResult.stdout.trim();
  if (!executableName || path.basename(executableName) !== executableName) {
    throw new Error(`Invalid Codex application executable: ${executableName || "missing"}`);
  }
  return validatedCodexExecutablePath(path.join(appPath, "Contents", "MacOS", executableName));
}

function validatedCodexExecutablePath(executablePath) {
  try {
    accessSync(executablePath, constants.X_OK);
  } catch {
    throw new Error(`Codex application executable is not runnable: ${executablePath}`);
  }
  return executablePath;
}

export function launchCodex(executablePath, port) {
  if (process.platform === "win32") {
    return {
      executable: executablePath,
      pid: activateWindowsCodex(
        executablePath,
        independentCodexProfilePath,
        port,
        withoutPanelLauncherEnvironment(process.env),
      ),
      port,
    };
  }
  const validatedExecutablePath = validatedCodexExecutablePath(executablePath);
  const macOSDirectory = path.dirname(validatedExecutablePath);
  const contentsDirectory = path.dirname(macOSDirectory);
  const applicationPath = path.dirname(contentsDirectory);
  if (
    path.basename(macOSDirectory) !== "MacOS"
    || path.basename(contentsDirectory) !== "Contents"
    || path.extname(applicationPath) !== ".app"
  ) {
    throw new Error(`Codex application executable is outside an App bundle: ${executablePath}`);
  }
  const environment = withoutPanelLauncherEnvironment(process.env);
  // macOS 图形应用跟随系统或应用语言，不能继承安装终端的英文 locale。
  for (const key of Object.keys(environment)) {
    if (key === "LANG" || key === "LANGUAGE" || key.startsWith("LC_")) delete environment[key];
  }
  const child = spawn(
    "/usr/bin/open",
    [
      ...(environment.CODEX_SPARKLE_ENABLED === "false" ? ["--env", "CODEX_SPARKLE_ENABLED=false"] : []),
      "-W", "-n", "-a", applicationPath, "--args",
      `--user-data-dir=${independentCodexProfilePath}`,
      "--remote-debugging-address=127.0.0.1",
      `--remote-debugging-port=${port}`,
      `--remote-allow-origins=http://127.0.0.1:${port}`,
      "--disable-features=LocalNetworkAccessForSubframeNavigations",
    ],
    {
      detached: true,
      env: environment,
      stdio: "ignore",
    },
  );
  child.unref();
  return child;
}

function launchedCodexExited(record) {
  if (!record) return false;
  if (process.platform === "win32") {
    return !windowsCodexProcesses(
      record.executable,
      withoutPanelLauncherEnvironment(process.env),
    ).some((candidate) => (
      candidate.pid === record.pid
      || (
        windowsCodexProfileArgument(candidate.command, independentCodexProfilePath)
        && candidate.command.includes(`--remote-debugging-port=${record.port}`)
      )
    ));
  }
  return record.exitCode !== null || record.signalCode !== null;
}

function managedCodexSpawnFailure(executable, args, error) {
  const diagnosticArguments = args.map((argument) => (
    argument.startsWith("--user-data-dir=")
      ? "--user-data-dir=<panel-profile>"
      : argument
  ));
  const details = [
    typeof error?.code === "string" ? `code=${error.code}` : null,
    error?.errno !== undefined ? `errno=${error.errno}` : null,
    typeof error?.syscall === "string" ? `syscall=${JSON.stringify(error.syscall)}` : null,
    `message=${JSON.stringify(error instanceof Error ? error.message : String(error))}`,
  ].filter(Boolean);
  const failure = new Error(
    `Managed Codex spawn failed: executable=${JSON.stringify(executable)}; `
      + `arguments=${JSON.stringify(diagnosticArguments)}; ${details.join("; ")}`,
    { cause: error },
  );
  failure.managedCodexSpawnFailure = true;
  return failure;
}

async function launchCodexWithPipe(executablePath) {
  const executable = validatedCodexExecutablePath(executablePath);
  const args = [
    `--user-data-dir=${independentCodexProfilePath}`,
    "--remote-debugging-pipe",
    "--disable-features=LocalNetworkAccessForSubframeNavigations",
  ];
  let child;
  try {
    child = spawn(executable, args, {
      env: withoutPanelLauncherEnvironment(process.env),
      stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
    });
    if (!Number.isInteger(child.pid)) await once(child, "spawn");
  } catch (error) {
    throw managedCodexSpawnFailure(executable, args, error);
  }
  const browser = new CdpPipeBrowser(child);
  try {
    await browser.open();
    return { child, browser };
  } catch (error) {
    child.kill("SIGTERM");
    throw error;
  }
}

class CdpConnection {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.sequence = 0;
    this.pending = new Map();
    this.eventWaiters = new Map();
    this.eventHandlers = new Map();
    this.closed = false;
  }

  async open() {
    await new Promise((resolve, reject) => {
      const cleanup = () => {
        this.socket.removeEventListener("open", handleOpen);
        this.socket.removeEventListener("error", handleFailure);
        this.socket.removeEventListener("close", handleFailure);
      };
      const handleOpen = () => {
        cleanup();
        resolve();
      };
      const handleFailure = () => {
        cleanup();
        this.closed = true;
        reject(new Error("CDP WebSocket connection failed"));
      };
      this.socket.addEventListener("open", handleOpen, { once: true });
      this.socket.addEventListener("error", handleFailure, { once: true });
      this.socket.addEventListener("close", handleFailure, { once: true });
    });
    this.socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (!message.id) {
        const waiters = this.eventWaiters.get(message.method) || [];
        this.eventWaiters.delete(message.method);
        waiters.forEach((waiter) => waiter.resolve(message.params));
        const handlers = this.eventHandlers.get(message.method) || [];
        handlers.forEach((handler) => {
          try {
            Promise.resolve(handler(message.params)).catch((error) => {
              console.error(`CDP ${message.method} handler failed: ${error.message}`);
            });
          } catch (error) {
            console.error(`CDP ${message.method} handler failed: ${error.message}`);
          }
        });
        return;
      }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
    this.socket.addEventListener("close", () => this.close());
  }

  send(method, params = {}) {
    if (this.closed || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("CDP WebSocket closed"));
    }
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  waitFor(method, timeoutMs) {
    return new Promise((resolve, reject) => {
      const waiters = this.eventWaiters.get(method) || [];
      const timeout = setTimeout(() => {
        this.eventWaiters.set(
          method,
          (this.eventWaiters.get(method) || []).filter((waiter) => waiter.resolve !== wrappedResolve),
        );
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);
      const wrappedResolve = (value) => {
        clearTimeout(timeout);
        resolve(value);
      };
      waiters.push({ resolve: wrappedResolve, reject: (error) => { clearTimeout(timeout); reject(error); } });
      this.eventWaiters.set(method, waiters);
    });
  }

  on(method, handler) {
    const handlers = this.eventHandlers.get(method) || [];
    handlers.push(handler);
    this.eventHandlers.set(method, handlers);
    return () => {
      this.eventHandlers.set(
        method,
        (this.eventHandlers.get(method) || []).filter((candidate) => candidate !== handler),
      );
    };
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    const error = new Error("CDP WebSocket closed");
    this.pending.forEach((pending) => pending.reject(error));
    this.pending.clear();
    this.eventWaiters.forEach((waiters) => waiters.forEach((waiter) => waiter.reject(error)));
    this.eventWaiters.clear();
    this.eventHandlers.clear();
    this.socket.close();
  }
}

async function codexTargets(port, select = isCodexTarget) {
  const targets = await fetchJson(`http://127.0.0.1:${port}/json/list`);
  return targets.filter(select).map((target) => {
    return {
      ...target,
      webSocketDebuggerUrl: validatedLoopbackCdpWebSocketUrl(
        target.webSocketDebuggerUrl,
        port,
      ),
    };
  });
}

function isCodexTarget(target) {
  try {
    const url = new URL(target.url);
    const route = url.searchParams.get("initialRoute") || "";
    if (url.pathname === "/detached-window.html" || route === "/detached-window" || route.startsWith("/detached-window/")) return false;
    // Standalone Page windows (including hidden prewarms) have no Codex sidebar.
    const pageRoute = new URL(route || url.href, url);
    if (/^\/space\/[^/]+$/.test(pageRoute.pathname) && pageRoute.searchParams.get("window") === "page") return false;
  } catch {
    return false;
  }
  return (
      target.type === "page" &&
      !target.url?.includes("initialRoute=%2Fglobal-dictation") &&
      !target.url?.includes("initialRoute=%2Favatar-overlay") &&
      (target.url?.startsWith("app://") || target.title === "Codex")
  );
}

function isCodexAvatarTarget(target) {
  if (target.type !== "page") return false;
  try {
    const url = new URL(target.url);
    const route = new URL(url.searchParams.get("initialRoute") || url.href, url);
    return url.protocol === "app:" && route.pathname === "/avatar-overlay";
  } catch {
    return false;
  }
}

export async function waitForRendererReady(cdp, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastState = "unknown";
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const evaluation = await cdp.send("Runtime.evaluate", {
        expression: "({ readyState: document.readyState, href: window.location.href })",
        returnByValue: true,
      });
      if (evaluation.exceptionDetails) {
        throw new Error(
          evaluation.exceptionDetails.exception?.description
            || "Unable to inspect Codex renderer readiness",
        );
      }
      const state = evaluation.result?.value;
      lastState = state?.readyState || "unknown";
      if (state?.readyState === "complete" && state?.href?.startsWith("app://")) {
        return state;
      }
      lastError = null;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  const detail = lastError
    ? `: ${lastError.message}`
    : ` (last state: ${lastState})`;
  throw new Error(`Timed out waiting for the Codex renderer to finish loading${detail}`);
}

export async function reloadRenderer(cdp, timeoutMs) {
  await Promise.all([
    cdp.waitFor("Page.loadEventFired", timeoutMs),
    // Reload the native module graph when applying or removing the composer replacement.
    cdp.send("Page.reload", { ignoreCache: true }),
  ]);
}

function tcpCdpRuntime(port) {
  return {
    targets: () => codexTargets(port),
    avatarTargets: () => codexTargets(port, isCodexAvatarTarget),
    connect: async (target) => {
      const connection = new CdpConnection(target.webSocketDebuggerUrl);
      await connection.open();
      return connection;
    },
    close: () => {},
  };
}

function pipeCdpRuntime(browser) {
  return {
    targets: async () => (await browser.targets())
      .filter(isCodexTarget)
      .map((target) => ({ ...target, id: target.targetId })),
    avatarTargets: async () => (await browser.targets())
      .filter(isCodexAvatarTarget)
      .map((target) => ({ ...target, id: target.targetId })),
    connect: (target) => browser.connect(target.id),
    isHealthy: () => !browser.closed,
    close: () => browser.close(),
  };
}

function codexDebuggingPorts(preferredPort) {
  const ports = new Set([preferredPort]);
  const processes = spawnSync("/bin/ps", ["-axo", "command="], {
    encoding: "utf8",
    env: withoutPanelLauncherEnvironment(process.env),
    maxBuffer: 4 * 1024 * 1024,
  });
  if (processes.status !== 0) return [...ports];

  for (const command of processes.stdout.split("\n")) {
    if (!command.includes("/ChatGPT.app/") && !command.includes("/Codex.app/")) continue;
    const match = command.match(/--remote-debugging-port=(\d+)/);
    if (match) ports.add(Number(match[1]));
  }
  return [...ports];
}

async function discoverCodexPort(preferredPort) {
  for (const candidate of codexDebuggingPorts(preferredPort)) {
    try {
      if (!(await isReachable(`http://127.0.0.1:${candidate}/json/version`))) continue;
      if ((await codexTargets(candidate)).length > 0) return candidate;
    } catch {}
  }
  return null;
}

function processCwd(pid) {
  const result = spawnSync("/usr/sbin/lsof", [
    "-a",
    "-p",
    String(pid),
    "-d",
    "cwd",
    "-Fn",
  ], {
    encoding: "utf8",
    env: withoutPanelLauncherEnvironment(process.env),
    maxBuffer: 64 * 1024,
  });
  if (result.status !== 0) return null;
  const cwd = result.stdout.split("\n").find((line) => line.startsWith("n"))?.slice(1);
  return cwd ? path.resolve(cwd) : null;
}

function residentInjectorPids(port) {
  const processes = spawnSync("/bin/ps", ["-axo", "pid=,command="], {
    encoding: "utf8",
    env: withoutPanelLauncherEnvironment(process.env),
    maxBuffer: 4 * 1024 * 1024,
  });
  if (processes.status !== 0) return [];
  return findResidentInjectorPids({
    processList: processes.stdout,
    currentPid: process.pid,
    injectorPath,
    projectRoot,
    port,
    defaultPort: defaultCodexDebuggingPort,
    cwdForPid: processCwd,
  });
}

function startResidentInjector(
  port,
  shouldOpen,
  attachExisting = false,
  startupToken = null,
) {
  const [existingPid] = residentInjectorPids(port);
  if (existingPid) return { pid: existingPid, started: false };
  const args = [injectorPath, "--watch", "--port", String(port)];
  if (shouldOpen) args.push("--open");
  if (attachExisting) args.push("--attach-existing");
  if (startupToken) args.push("--startup-token", startupToken);
  const child = spawn(process.execPath, args, {
    cwd: projectRoot,
    detached: true,
    windowsHide: true,
    stdio: "ignore",
  });
  child.unref();
  return { pid: child.pid, started: true };
}

async function stopResidentInjector(pid, port) {
  const processResult = spawnSync("/bin/ps", ["-ww", "-p", String(pid), "-o", "command="], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
  });
  if (
    processResult.status !== 0
    || !residentInjectorCommandMatches(
      processResult.stdout.trim(),
      injectorPath,
      port,
      defaultCodexDebuggingPort,
    )
  ) {
    throw new Error(`Refusing to stop unowned Panel injector ${pid}`);
  }
  process.kill(pid, "SIGTERM");
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
    } catch {
      return;
    }
  }
  throw new Error(`Timed out stopping resident Panel injector ${pid}`);
}

async function waitForResidentInjectorReady(port, pid, startupToken, expectedSourceHash) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
      const targets = await codexTargets(port);
      for (const target of targets) {
        const cdp = new CdpConnection(target.webSocketDebuggerUrl);
        await cdp.open();
        try {
          const readiness = await cdp.send("Runtime.evaluate", {
            expression: `({
              token: window[${JSON.stringify(hostStartupTokenName)}],
              panelEntryMounted: Boolean(document.getElementById("codex-panel-entry")),
              sourceHash: window.__codexPanelInjection__?.sourceHash || null
            })`,
            returnByValue: true,
          });
          if (
            readiness.result.value?.token === startupToken
            && readiness.result.value.panelEntryMounted
            && readiness.result.value.sourceHash === expectedSourceHash
          ) return;
        } finally {
          cdp.close();
        }
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for resident Panel injector ${pid}`);
}

async function restartResidentInjectorForRefresh(port) {
  const { sourceHash } = await currentInjectionSource();
  return restartResidentInjector(port, {
    findResidents: residentInjectorPids,
    stopResident: (pid) => stopResidentInjector(pid, port),
    createStartupToken: randomUUID,
    startResident: (targetPort, startupToken) => (
      startResidentInjector(targetPort, false, true, startupToken)
    ),
    waitUntilReady: (targetPort, pid, startupToken) => (
      waitForResidentInjectorReady(targetPort, pid, startupToken, sourceHash)
    ),
  });
}

async function refreshPanelFrames(port) {
  const targets = await codexTargets(port);
  const results = [];

  for (const target of targets) {
    const cdp = new CdpConnection(target.webSocketDebuggerUrl);
    await cdp.open();
    try {
      await cdp.send("Runtime.enable");
      const evaluation = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const panel = window.__codexPanelInjection__;
          if (typeof panel?.reloadFrame === "function") {
            return { refreshed: panel.reloadFrame(), via: "injection" };
          }
          const frame = document.getElementById("codex-panel-frame");
          if (!frame) return { refreshed: false, via: "not-mounted" };
          const url = new URL(frame.getAttribute("src") || frame.src);
          url.searchParams.set("__codex_panel_refresh", Date.now().toString(36));
          frame.setAttribute("src", url.href);
          return { refreshed: true, via: "fallback", frameUrl: url.href };
        })()`,
        returnByValue: true,
      });
      if (evaluation.exceptionDetails) {
        throw new Error(
          evaluation.exceptionDetails.exception?.description || "Panel frame refresh failed",
        );
      }
      results.push({
        targetId: target.id,
        title: target.title,
        url: target.url,
        ...evaluation.result.value,
      });
    } finally {
      cdp.close();
    }
  }

  return results;
}

function frameTreeContains(frameTree, expectedUrl) {
  if (frameTree.frame?.url === expectedUrl) return true;
  return frameTree.childFrames?.some((child) => frameTreeContains(child, expectedUrl)) || false;
}

async function waitForFrame(cdp, expectedUrl, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [{ targetInfos }, { frameTree }] = await Promise.all([
      cdp.send("Target.getTargets"),
      cdp.send("Page.getFrameTree"),
    ]);
    if (
      targetInfos.some((target) => target.type === "iframe" && target.url === expectedUrl) ||
      frameTreeContains(frameTree, expectedUrl)
    ) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

function findFrameByName(frameTree, frameName) {
  if (frameTree.frame?.name === frameName) return frameTree.frame;
  for (const child of frameTree.childFrames ?? []) {
    const match = findFrameByName(child, frameName);
    if (match) return match;
  }
  return null;
}

async function verifiedPanelDocument(frameCapability) {
  if (!privatePanelMode) throw new Error("Private Panel frame loading is not configured");
  const challenge = randomBytes(32).toString("hex");
  const response = await fetch(panelPageUrl, {
    cache: "no-store",
    headers: {
      origin: "app://-",
      "x-codex-panel-challenge": challenge,
    },
  });
  if (!response.ok) throw new Error(`Panel HTTP ${response.status}`);
  const proof = response.headers.get("x-codex-panel-proof") ?? "";
  const expectedProof = createHmac("sha256", panelInstanceSecret)
    .update(challenge)
    .digest("hex");
  if (proof !== expectedProof) throw new Error("Panel service identity check failed");
  const html = await response.text();
  const head = "<head>";
  if (!html.includes(head)) throw new Error("Panel document has no head element");
  return html.replace(
    head,
    `${head}<base href=${JSON.stringify(panelPageUrl)}><script>globalThis.__CODEX_PANEL_FRAME_CAPABILITY__=${JSON.stringify(frameCapability)};</script>`,
  );
}

async function loadPanelFrameViaCdp(cdp, frameName, frameCapability) {
  const html = await verifiedPanelDocument(frameCapability);
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const { frameTree } = await cdp.send("Page.getFrameTree");
    const targetFrame = findFrameByName(frameTree, frameName);
    if (targetFrame) {
      await cdp.send("Page.setDocumentContent", {
        frameId: targetFrame.id,
        html,
      });
      return { loaded: true };
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for the isolated Panel frame");
}

async function openWithDefaultApplication(target) {
  await new Promise((resolve, reject) => {
    const executable = process.platform === "win32"
      ? "explorer.exe"
      : process.platform === "linux"
        ? "xdg-open"
        : "/usr/bin/open";
    const child = spawn(executable, [target], {
      detached: true,
      env: withoutPanelLauncherEnvironment(process.env),
      stdio: "ignore",
    });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

async function revealAttachment(attachmentPath, directory) {
  if (process.platform !== "darwin") {
    await openWithDefaultApplication(directory);
    return;
  }
  try {
    await new Promise((resolve, reject) => {
      const child = spawn("/usr/bin/open", ["-R", attachmentPath], {
        env: withoutPanelLauncherEnvironment(process.env),
        stdio: "ignore",
      });
      child.once("error", reject);
      child.once("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error("Finder could not reveal the attachment"));
      });
    });
  } catch {
    await openWithDefaultApplication(directory);
  }
}

async function openExternalUrl(request) {
  await openWithDefaultApplication(request.url);
  return { opened: true };
}

async function openAttachment(request) {
  const directory = path.join(
    panelDataDirectory,
    "opened-attachments",
    request.attachmentId,
  );
  const attachmentPath = path.join(directory, request.filename);
  if (request.operation) {
    const localCopy = await stat(attachmentPath).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (localCopy?.isFile()) {
      if (request.operation === "reveal") await revealAttachment(attachmentPath, directory);
      return { localPath: attachmentPath, opened: request.operation === "reveal" };
    }
    if (request.operation === "reveal") throw new Error("No device-local attachment copy is available");

    // Loopback may proxy cloud storage. Only prepare an un-opened local file in local mode.
    const session = await fetch(`${panelBaseUrl}/api/local/cloud-session`, { cache: "no-store" });
    if (!session.ok || (await session.json()).mode !== "local") return { localPath: null };
  }
  const response = await fetch(
    `${panelBaseUrl}/api/attachments/${encodeURIComponent(request.attachmentId)}/content`,
    { cache: "no-store" },
  );
  if (!response.ok) throw new Error(`Attachment content returned HTTP ${response.status}`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(attachmentPath, Buffer.from(await response.arrayBuffer()), { mode: 0o600 });
  if (request.operation === "local-path") return { localPath: attachmentPath };
  await revealAttachment(attachmentPath, directory);
  return { opened: true, localPath: attachmentPath };
}

async function requestCodexAutomationViaCdp(cdp, executionContextId, method, params) {
  if (!codexAutomationMethods.has(method)) {
    throw new Error(`Unsupported Codex automation method: ${method}`);
  }
  const requestId = [
    "panel-automation",
    process.pid,
    Date.now().toString(36),
    (++codexAutomationRequestSequence).toString(36),
  ].join("-");
  const evaluation = await cdp.send("Runtime.evaluate", {
    expression: `(async () => {
      const nativeMethod = {
        "list-automations": "list",
        "automation-create": "create",
        "automation-update": "update",
        "automation-run-now": "runNow",
        "inbox-items": "readHistory",
      }[${JSON.stringify(method)}];
      let service;
      let load = await (${findCodexRspackRequire})();
      const runtime = globalThis.__codexPanelRspack__;
      const reference = runtime?.require === load ? runtime.nativeServices?.desktopServices : null;
      const nativeModule = reference ? await runtime.loadModule(reference.id) : null;
      const serviceFromExports = exports => [exports?.appServices, exports, ...Object.values(exports ?? {})]
        .find(value => typeof value?.localAutomations?.[nativeMethod] === "function")?.localAutomations;
      const readService = () => reference ? nativeModule[reference.exportName]?.localAutomations
        : Object.values(load?.c ?? {}).map(module => serviceFromExports(module?.exports)).find(Boolean);
      service = readService();
      if (!service && !reference) {
        const urls = new Set([
          ...Array.from(document.querySelectorAll('script[type="module"][src],link[rel="modulepreload"][href]')).map(node => node.src || node.href),
        ]);
        const current = new URL(location.href);
        for (const url of urls) {
          const parsed = new URL(url, location.href);
          if (parsed.protocol !== current.protocol || parsed.host !== current.host) continue;
          let module;
          try { module = await import(url); } catch { continue; }
          load ??= module.__webpack_require__;
          service = serviceFromExports(module) ?? readService();
          if (service) break;
        }
      }
      if (!service && load) {
        const deadline = Date.now() + 10_000;
        // 首次安装 host bridge 时，已加载模块的服务导出可能仍在异步初始化。
        for (;;) {
          service = readService();
          if (service) break;
          if (Date.now() >= deadline) throw Error("Codex 原生自动任务服务尚未就绪");
          await new Promise(resolve => window.setTimeout(resolve, 50));
        }
      }
      // 新版已移除自动化 fetch handler；写入失败不得回退重试，避免重复变更。
      if (service) {
        const result = await service[nativeMethod](${JSON.stringify(params)});
        return { ok: true, status: 200, bodyJsonString: JSON.stringify(result ?? {}) };
      }
      return new Promise((resolve) => {
        const method = ${JSON.stringify(method)};
        const params = ${JSON.stringify(params)};
        const requestId = ${JSON.stringify(requestId)};
        const bridge = window.electronBridge;
        if (!bridge || typeof bridge.sendMessageFromView !== "function") {
          resolve({ ok: false, error: "当前 Codex 版本没有提供原生自动任务能力" });
          return;
        }
        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeout);
          window.removeEventListener("message", onMessage);
          resolve(result);
        };
        const onMessage = (event) => {
          const message = event.data;
          if (
            !message
            || typeof message !== "object"
            || message.type !== "fetch-response"
            || message.requestId !== requestId
          ) return;
          finish({
            ok: true,
            responseType: message.responseType,
            status: message.status,
            bodyJsonString: message.bodyJsonString,
          });
        };
        const timeout = window.setTimeout(
          () => finish({ ok: false, error: "Codex 自动任务接口没有响应" }),
          10_000,
        );
        window.addEventListener("message", onMessage);
        Promise.resolve(bridge.sendMessageFromView({
          type: "fetch",
          requestId,
          method: "POST",
          url: \`vscode://codex/${method}\`,
          body: JSON.stringify(params),
        })).catch((error) => {
          finish({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      });
    })()`,
    ...(Number.isInteger(executionContextId) ? { contextId: executionContextId } : {}),
    awaitPromise: true,
    returnByValue: true,
  });
  if (evaluation.exceptionDetails) {
    throw new Error(
      evaluation.exceptionDetails.exception?.description
      || "Codex automation request failed",
    );
  }
  const response = evaluation.result.value;
  if (!response?.ok) throw new Error(response?.error || "Codex automation request failed");
  if (!Number.isInteger(response.status) || response.status < 200 || response.status >= 300) {
    throw new Error(`Codex automation request returned HTTP ${response.status}`);
  }
  if (typeof response.bodyJsonString !== "string" || response.bodyJsonString.length === 0) {
    return {};
  }
  try {
    return JSON.parse(response.bodyJsonString);
  } catch {
    throw new Error("Codex automation request returned invalid JSON");
  }
}

async function requestCodexAppServerViaCdp(
  cdp,
  hostId,
  method,
  params,
  timeoutMs = taskConversationAppServerTimeoutMs,
) {
  if (hostId === "local" && ["thread/start", "thread/resume"].includes(method)) {
    // Panel 直接走 Electron 桥时也需要准备目录；为 CLI 的目录读取留足时间。
    timeoutMs = Math.max(timeoutMs, 40_000);
    params = await catalogRequestRuntime.prepareCatalog(hostId, method, params,
      (readMethod, readParams) => requestCodexAppServerViaCdp(cdp, hostId, readMethod, readParams));
  }
  const requestId = [
    "panel-thread",
    process.pid,
    Date.now().toString(36),
    (++codexAppServerRequestSequence).toString(36),
  ].join("-");
  const startedAt = Date.now();
  const diagnostic = { requestId, method, hostId, threadId: params?.threadId ?? null, timeoutMs };
  let outcome = "transport-error";
  let responseDiagnostic;
  console.error(JSON.stringify({ event: "panel.app-server.request", phase: "start", at: new Date().toISOString(), ...diagnostic }));
  try {
    const evaluation = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
      const requestId = ${JSON.stringify(requestId)};
      // 与 Rust 注入器复用同一入口，原生请求一旦发出就不再回退。
      const reply = await window.__codexPanelInjection__?.requestNativeAppServer?.(
        ${JSON.stringify(hostId)},
        { id: requestId, method: ${JSON.stringify(method)}, params: ${JSON.stringify(params)} },
        ${JSON.stringify(timeoutMs)},
      );
      return reply ?? new Promise((resolve) => {
        const bridge = window.electronBridge;
        if (!bridge || typeof bridge.sendMessageFromView !== "function") {
          resolve({ ok: false, error: "Codex App Server bridge is unavailable" });
          return;
        }
        let settled = false;
        const observed = { responses: 0, matchingId: 0, matchingHost: 0 };
        let sent = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeout);
          window.removeEventListener("message", onMessage, true);
          resolve({ ...result, diagnostic: { ...observed, sent, documentReadyState: document.readyState } });
        };
        const onMessage = (event) => {
          const message = event.data;
          if (message?.type === "fetch-response") {
            observed.responses++;
            if (message.requestId === requestId) observed.matchingId++;
          }
          if (
            !message
            || typeof message !== "object"
            || message.type !== "fetch-response"
            || message.requestId !== requestId
          ) return;
          event.stopImmediatePropagation();
          if (!Number.isInteger(message.status) || message.status < 200 || message.status >= 300) {
            finish({
              ok: false,
              error: "Codex App Server request returned HTTP " + message.status,
            });
            return;
          }
          let result;
          try {
            result = JSON.parse(message.bodyJsonString || "null");
          } catch {
            finish({ ok: false, error: "Codex App Server request returned invalid JSON" });
            return;
          }
          if (result?.error) {
            finish({
              ok: false,
              error: result.error.message || "Codex App Server request failed",
              rpcError: result.error,
            });
            return;
          }
          finish({ ok: true, result: result?.result ?? result });
        };
        const timeout = window.setTimeout(
          () => finish({ ok: false, error: "Codex App Server request timed out", failure: "timeout" }),
          ${JSON.stringify(timeoutMs)},
        );
        window.addEventListener("message", onMessage, true);
        Promise.resolve(bridge.sendMessageFromView({
          type: "fetch",
          requestId,
          method: "POST",
          url: "vscode://codex/" + ${JSON.stringify(method)},
          body: ${JSON.stringify(JSON.stringify(params))},
          source: "panel_thread_create",
        })).then(() => { sent = true; }).catch((error) => {
          finish({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      });
    })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (evaluation.exceptionDetails) {
      throw new Error(
        evaluation.exceptionDetails.exception?.description
        || "Codex App Server request failed",
      );
    }
    const response = evaluation.result.value;
    responseDiagnostic = response?.diagnostic;
    outcome = response?.ok ? "success" : response?.failure === "timeout" ? "timeout" : "rpc-error";
    if (!response?.ok) throw Object.assign(new Error(response?.error || "Codex App Server request failed"), response?.rpcError);
    return response.result;
  } finally {
    console.error(JSON.stringify({ event: "panel.app-server.request", phase: "end", at: new Date().toISOString(), ...diagnostic, outcome, elapsedMs: Date.now() - startedAt, ...responseDiagnostic }));
  }
}

async function applyPanelAutomationPolicy(
  request,
  rpc,
  stillCurrent = () => true,
  { explicit = false, previousQuotaState } = {},
) {
  const quota = request.quotaAware
    ? await readCodexQuotaStatus(request.model)
    : null;
  if (!stillCurrent()) return { quota, stale: true };
  let listed = null;
  let currentItem;
  if (!explicit && request.enabledByUser) {
    listed = await reconcilePanelAutomation({ ...request, operation: "list" }, rpc);
    const items = Array.isArray(listed.items) ? listed.items : [];
    currentItem = (
      request.automationId
        ? items.find((item) => item.id === request.automationId)
        : null
    ) ?? items[0];
  }
  const operation = panelAutomationPolicyOperation(request, {
    explicit,
    previousQuotaState,
    quotaState: quota?.state,
    currentStatus: currentItem?.status,
  });
  const result = operation === "list"
    ? { item: currentItem, items: listed.items }
    : await reconcilePanelAutomation({ ...request, operation }, rpc);
  if (result?.error === "not-found") {
    return { operation, ...(quota ? { quota } : {}) };
  }
  return { ...result, operation, ...(quota ? { quota } : {}) };
}

function storedAutomationPolicy(request) {
  return {
    panelProjectId: request.panelProjectId,
    codexProjectId: request.codexProjectId,
    projectName: request.projectName,
    workspacePath: request.workspacePath,
    skillPath: request.skillPath,
    ...(request.automationId ? { automationId: request.automationId } : {}),
    enabledByUser: request.enabledByUser,
    quotaAware: request.quotaAware,
    intervalMinutes: request.intervalMinutes,
    model: request.model,
    reasoningEffort: request.reasoningEffort,
  };
}

function restoredAutomationPolicy(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { quota, ...stored } = value;
  const request = parsePanelAutomationHostRequest({
    ...stored,
    id: "restored-policy",
    action: "automation",
    requestId: "restored-policy",
    operation: "apply-policy",
  });
  return request ? { request, ...(quota ? { quota } : {}) } : null;
}

async function ensureQuotaPoliciesLoaded() {
  if (quotaPoliciesLoadPromise) return quotaPoliciesLoadPromise;
  quotaPoliciesLoadPromise = (async () => {
    let stored = {};
    try {
      stored = JSON.parse(await readFile(automationPoliciesPath, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return;
    for (const value of Object.values(stored)) {
      const restored = restoredAutomationPolicy(value);
      if (!restored) continue;
      quotaPolicyRecords.set(restored.request.panelProjectId, {
        version: 1,
        ...restored,
      });
    }
  })();
  return quotaPoliciesLoadPromise;
}

function persistQuotaPolicies() {
  const data = Object.fromEntries(
    [...quotaPolicyRecords.entries()].map(([projectId, record]) => [
      projectId,
      {
        ...storedAutomationPolicy(record.request),
        ...(record.quota ? { quota: record.quota } : {}),
      },
    ]),
  );
  quotaPoliciesWritePromise = quotaPoliciesWritePromise
    .catch(() => {})
    .then(async () => {
      await mkdir(path.dirname(automationPoliciesPath), { recursive: true });
      await writeFile(automationPoliciesPath, `${JSON.stringify(data, null, 2)}\n`, {
        mode: 0o600,
      });
    });
  return quotaPoliciesWritePromise;
}

function registerQuotaPolicyCdp(cdp) {
  quotaPolicyCdps.delete(cdp);
  quotaPolicyCdps.add(cdp);
}

function unregisterQuotaPolicyCdp(cdp) {
  quotaPolicyCdps.delete(cdp);
}

function currentQuotaPolicyCdp() {
  const candidates = [...quotaPolicyCdps].reverse();
  for (const cdp of candidates) {
    if (!cdp.closed) return cdp;
    quotaPolicyCdps.delete(cdp);
  }
  throw new Error("No live Codex renderer is available for quota automation");
}

function scheduleQuotaPolicyCheck(record, result) {
  const { request, version } = record;
  const key = request.panelProjectId;
  const previous = quotaPolicyTimers.get(key);
  if (previous) clearTimeout(previous);
  quotaPolicyTimers.delete(key);
  if (!request.enabledByUser || !request.quotaAware) return;

  const nextRunAt = Number(result.item?.nextRunAt);
  const nextRunDelay = Number.isFinite(nextRunAt) && nextRunAt > Date.now()
    ? Math.max(1_000, nextRunAt - Date.now() - 15_000)
    : 60_000;
  const resetDelay = result.quota?.state === "blocked"
    && Number.isFinite(result.quota.resetsAt)
    ? Math.max(1_000, result.quota.resetsAt * 1_000 - Date.now() + 1_000)
    : nextRunDelay;
  const timer = setTimeout(async () => {
    if (quotaPolicyRecords.get(key)?.version !== version) return;
    try {
      await enqueueCurrentQuotaPolicy(key);
    } catch (error) {
      console.error(`Panel quota policy check failed: ${error.message}`);
      const current = quotaPolicyRecords.get(key);
      if (current?.version === version) {
        scheduleQuotaPolicyCheck(current, { quota: { state: "unknown" } });
      }
    }
  }, Math.min(nextRunDelay, resetDelay));
  timer.unref();
  quotaPolicyTimers.set(key, timer);
}

function enqueueQuotaPolicyMutation(record, rpc, { explicit = false } = {}) {
  const key = record.request.panelProjectId;
  const previous = quotaPolicyQueues.get(key) ?? Promise.resolve();
  const run = previous
    .catch(() => {})
    .then(async () => {
      const current = quotaPolicyRecords.get(key);
      if (!current || current.version !== record.version) return { stale: true };
      const result = await applyPanelAutomationPolicy(
        current.request,
        rpc,
        () => quotaPolicyRecords.get(key)?.version === current.version,
        {
          explicit,
          previousQuotaState: current.quota?.state,
        },
      );
      if (result.stale) return result;
      if (!explicit && result.operation === "list" && result.item?.status === "PAUSED") {
        current.version += 1;
        current.request = { ...current.request, enabledByUser: false };
      }
      if (result.item?.id) {
        current.request = { ...current.request, automationId: result.item.id };
      }
      if (current.request.quotaAware && result.quota) current.quota = result.quota;
      else delete current.quota;
      await persistQuotaPolicies();
      scheduleQuotaPolicyCheck(current, result);
      return result;
    });
  const tracked = run.finally(() => {
    if (quotaPolicyQueues.get(key) === tracked) quotaPolicyQueues.delete(key);
  });
  quotaPolicyQueues.set(key, tracked);
  return tracked;
}

async function updateAndApplyQuotaPolicy(request, rpc) {
  await ensureQuotaPoliciesLoaded();
  const previous = quotaPolicyRecords.get(request.panelProjectId);
  const record = {
    version: (previous?.version ?? 0) + 1,
    request,
    ...(request.quotaAware && previous?.quota ? { quota: previous.quota } : {}),
  };
  quotaPolicyRecords.set(request.panelProjectId, record);
  try {
    await persistQuotaPolicies();
    return await enqueueQuotaPolicyMutation(record, rpc, { explicit: true });
  } catch (error) {
    if (quotaPolicyRecords.get(request.panelProjectId)?.version === record.version) {
      if (previous) quotaPolicyRecords.set(request.panelProjectId, previous);
      else quotaPolicyRecords.delete(request.panelProjectId);
      await persistQuotaPolicies();
    }
    throw error;
  }
}

async function reconcileStoredAutomationPolicy(projectId, rpc) {
  await ensureQuotaPoliciesLoaded();
  const record = quotaPolicyRecords.get(projectId);
  if (!record) return null;
  const result = await enqueueQuotaPolicyMutation(record, rpc);
  const current = quotaPolicyRecords.get(projectId);
  return {
    ...result,
    policy: storedAutomationPolicy(current.request),
    ...(current.quota ? { quota: current.quota } : {}),
  };
}

async function enqueueCurrentQuotaPolicy(projectId) {
  await ensureQuotaPoliciesLoaded();
  const record = quotaPolicyRecords.get(projectId);
  if (!record) return { stale: true };
  return enqueueQuotaPolicyMutation(
    record,
    (method, body) => requestCodexAutomationViaCdp(
      currentQuotaPolicyCdp(),
      undefined,
      method,
      body,
    ),
  );
}

async function restoreQuotaPolicies(cdp) {
  registerQuotaPolicyCdp(cdp);
  if (restoredQuotaPolicyCdps.has(cdp)) return;
  const pending = quotaPolicyRestorePromises.get(cdp);
  if (pending) return pending;
  const restoring = (async () => {
    await ensureQuotaPoliciesLoaded();
    for (const [projectId, record] of quotaPolicyRecords) {
      if (record.request.enabledByUser && record.request.quotaAware) {
        await enqueueCurrentQuotaPolicy(projectId);
      }
    }
    restoredQuotaPolicyCdps.add(cdp);
  })();
  quotaPolicyRestorePromises.set(cdp, restoring);
  try {
    await restoring;
  } finally {
    quotaPolicyRestorePromises.delete(cdp);
  }
}

function normalizeWorkspaceRoot(value) {
  const root = String(value || "").trim();
  if (!root) return "";
  const windowsPath = /^[A-Za-z]:[\\/]/.test(root) || root.includes("\\");
  const normalizedSlashes = windowsPath ? root.replace(/\\/g, "/") : root;
  const withoutTrailingSlash = normalizedSlashes.replace(/\/+$/, "")
    || (normalizedSlashes.startsWith("/") ? "/" : normalizedSlashes);
  if (!windowsPath || !/^[A-Za-z]:/.test(withoutTrailingSlash)) return withoutTrailingSlash;
  return `${withoutTrailingSlash[0].toLowerCase()}${withoutTrailingSlash.slice(1)}`;
}

function gitValue(workspacePath, args) {
  const result = spawnSync("git", ["-C", workspacePath, ...args], {
    encoding: "utf8",
    windowsHide: true,
    env: withoutPanelLauncherEnvironment(process.env),
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 10_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr?.trim() || `Git exited with status ${result.status}`);
  }
  return result.stdout.trim();
}

function nativeDevelopmentContext(workspacePath, targetRoot, useWorktree) {
  const root = gitValue(workspacePath, ["rev-parse", "--show-toplevel"]);
  const branch = gitValue(root, ["branch", "--show-current"]) || null;
  if (targetRoot) {
    const commonDirectory = (candidate) => path.resolve(
      candidate,
      gitValue(candidate, ["rev-parse", "--git-common-dir"]),
    );
    if (
      normalizeWorkspaceRoot(commonDirectory(root))
      !== normalizeWorkspaceRoot(commonDirectory(targetRoot))
    ) {
      throw new Error("Codex created the task conversation outside the selected repository");
    }
  }
  if (useWorktree && normalizeWorkspaceRoot(root) === normalizeWorkspaceRoot(targetRoot)) {
    throw new Error("Codex did not create a new local worktree");
  }
  return {
    workspacePath: root,
    developmentContext: useWorktree
      ? { type: "worktree", path: root, branch }
      : { type: "branch", branch },
  };
}

async function confirmTaskConversationViaCdp(cdp, request) {
  const title = typeof request.title === "string" && request.title.trim()
    ? request.title.trim()
    : request.identifier;
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    try {
      const result = await requestCodexAppServerViaCdp(
        cdp,
        request.codexHostId,
        "thread/read",
        { threadId: request.threadId, includeTurns: true },
        3_000,
      );
      const turns = result?.thread?.turns ?? [];
      const confirmationTurns = request.executionPreparation ? turns.slice(-1) : turns;
      const firstUserText = confirmationTurns
        ?.flatMap((turn) => turn?.items ?? [])
        .find((item) => item?.type === "userMessage")
        ?.content?.filter((content) => content?.type === "text")
        .map((content) => content.text)
        .join("\n") ?? "";
      if (
        result?.thread?.id === request.threadId
        && (!request.previousTurnId || turns.at(-1)?.id !== request.previousTurnId)
        && (
          !request.targetRoot
          || (request.executionPreparation && request.useWorktree)
          || normalizeWorkspaceRoot(result.thread.cwd) === normalizeWorkspaceRoot(request.targetRoot)
        )
        && firstUserText.includes(request.identifier)
      ) {
        let context = null;
        if (request.executionPreparation) {
          if (request.useWorktree) {
            context = nativeDevelopmentContext(result.thread.cwd, request.targetRoot, true);
          } else {
            let branch = null;
            try { branch = gitValue(result.thread.cwd, ["branch", "--show-current"]) || null; } catch {}
            context = { workspacePath: result.thread.cwd, developmentContext: branch ? { type: "branch", branch } : null };
          }
        }
        try {
          await requestCodexAppServerViaCdp(
            cdp,
            request.codexHostId,
            "thread/name/set",
            { threadId: request.threadId, name: title },
            10_000,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
          if (!message.includes("rollout") || !message.includes("is empty")) throw error;
          await new Promise((resolve) => setTimeout(resolve, 500));
          await requestCodexAppServerViaCdp(
            cdp,
            request.codexHostId,
            "thread/name/set",
            { threadId: request.threadId, name: title },
            10_000,
          );
        }
        // 回读实际标题，避免仅凭命名请求成功就报告整个创建流程完成。
        const named = await requestCodexAppServerViaCdp(
          cdp, request.codexHostId, "thread/read",
          { threadId: request.threadId, includeTurns: false }, 3_000,
        );
        if (named?.thread?.id !== request.threadId || named.thread.name !== title) {
          throw new Error("Codex did not confirm the task conversation title");
        }
        return { confirmed: true, ...(context ? {
          threadBinding: {
            threadId: request.threadId,
            codexProjectId: request.codexProjectId,
            codexProjectKind: "local",
            codexHostId: request.codexHostId,
            workspacePath: context.workspacePath,
          },
          developmentContext: context.developmentContext,
        } : {}) };
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error("Codex did not confirm the new issue conversation");
}

async function startTaskConversationViaCdp(cdp, executionContextId, request) {
  if (request.threadId) {
    return continueTaskConversation(request, (method, params) => (
      requestCodexAppServerViaCdp(cdp, request.codexHostId, method, params, 10_000)
    ));
  }
  const {
    codexProjectId,
    codexHostId,
    instruction,
    previousThreadId,
    projectless,
    targetRoot,
    title,
    useWorktree,
  } = request;
  const normalizedTargetRoot = normalizeWorkspaceRoot(targetRoot);
  const deadline = Date.now() + 8_000;
  let submitted = false;
  while (Date.now() < deadline) {
    const prepared = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const root = Array.from(document.querySelectorAll(
          '[data-codex-composer-root][data-composer-placement="home"]'
        )).find((candidate) => candidate.getClientRects().length > 0);
        const conversationId = root
          ?.querySelector('[data-above-composer-conversation-id]')
          ?.getAttribute('data-above-composer-conversation-id')
          ?.trim() || "";
        const editor = Array.from(root?.querySelectorAll(
          '[data-codex-composer="true"][contenteditable="true"]'
        ) || []).find((candidate) => candidate.getClientRects().length > 0);
        if (
          !root
          || conversationId
          || !editor
          || (editor.innerText || "") !== ${JSON.stringify(instruction)}
        ) return false;
        editor.focus();
        return true;
      })()`,
      contextId: executionContextId,
      returnByValue: true,
    });
    if (prepared.result.value !== true) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      continue;
    }
    for (const type of ["keyDown", "keyUp"]) {
      await cdp.send("Input.dispatchKeyEvent", {
        type,
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
        nativeVirtualKeyCode: 13,
      });
    }
    submitted = true;
    break;
  }
  if (!submitted) throw new Error("Codex new conversation composer did not become ready");

  // 原生首次创建会话可能先准备模型目录，发现线程的等待须覆盖该过程。
  const threadDeadline = Date.now() + 40_000;
  let discoveredThreadId = "";
  try {
    while (Date.now() < threadDeadline) {
      const started = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const root = Array.from(document.querySelectorAll(
            '[data-codex-composer-root][data-composer-placement="thread"]'
          )).find((candidate) => candidate.getClientRects().length > 0);
          const threadId = root
            ?.querySelector('[data-above-composer-conversation-id]')
            ?.getAttribute('data-above-composer-conversation-id')
            ?.trim() || "";
          return threadId.replace(/^(?:local|cloud):/i, "");
        })()`,
        contextId: executionContextId,
        returnByValue: true,
      });
      const threadId = typeof started.result.value === "string" ? started.result.value : "";
      if (!threadId || threadId === previousThreadId) {
        await new Promise((resolve) => setTimeout(resolve, 80));
        continue;
      }
      discoveredThreadId = threadId;
      const readyDeadline = Date.now() + 10_000;
      let ready = false;
      let threadWorkspacePath = "";
      while (Date.now() < readyDeadline) {
        try {
          const result = await requestCodexAppServerViaCdp(
            cdp,
            codexHostId,
            "thread/read",
            { threadId, includeTurns: false },
            10_000,
          );
          if (
            result?.thread?.id === threadId
            && (
              projectless
              || useWorktree
              || normalizeWorkspaceRoot(result.thread.cwd) === normalizedTargetRoot
            )
          ) {
            ready = true;
            threadWorkspacePath = result.thread.cwd;
            break;
          }
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      if (!ready) {
        throw new Error(projectless
          ? "Codex did not confirm the projectless task conversation"
          : "Codex did not confirm the task conversation workspace root");
      }

      try {
        await requestCodexAppServerViaCdp(
          cdp,
          codexHostId,
          "thread/name/set",
          { threadId, name: title },
          10_000,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
        if (!message.includes("rollout") || !message.includes("is empty")) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
        await requestCodexAppServerViaCdp(
          cdp,
          codexHostId,
          "thread/name/set",
          { threadId, name: title },
          10_000,
        );
      }

      const titleDeadline = Date.now() + 10_000;
      while (Date.now() < titleDeadline) {
        let result;
        try {
          result = await requestCodexAppServerViaCdp(
            cdp,
            codexHostId,
            "thread/read",
            { threadId, includeTurns: false },
            10_000,
          );
        } catch {}
        if (result?.thread?.id === threadId && result.thread.name === title) {
          const context = projectless
            ? { workspacePath: result.thread.cwd, developmentContext: null }
            : nativeDevelopmentContext(
                result.thread.cwd || threadWorkspacePath,
                targetRoot,
                useWorktree,
              );
          return {
            threadId,
            title,
            threadBinding: {
              threadId,
              codexProjectId,
              codexProjectKind: "local",
              codexHostId,
              workspacePath: context.workspacePath,
            },
            developmentContext: context.developmentContext,
          };
        }
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      throw new Error("Codex did not confirm the task conversation title");
    }
    throw new Error("Timed out while starting the Codex conversation");
  } catch (error) {
    if (error && typeof error === "object") {
      if (discoveredThreadId) error.threadId = discoveredThreadId;
      else if (submitted) error.uncertain = true;
    }
    throw error;
  }
}

function getOrStartTaskConversation(cdp, executionContextId, request) {
  const existing = taskConversationOperations.get(request.taskId);
  if (existing) return existing.promise;
  const operation = {
    promise: Promise.resolve().then(() => startTaskConversationViaCdp(cdp, executionContextId, request)),
  };
  taskConversationOperations.set(request.taskId, operation);
  const clearSettledOperation = () => {
    if (taskConversationOperations.get(request.taskId) === operation) {
      taskConversationOperations.delete(request.taskId);
    }
  };
  const retainCreatedOrUncertainFailure = (error) => {
    if (!(
      error
      && typeof error === "object"
      && (typeof error.threadId === "string" || error.uncertain === true)
    )) {
      clearSettledOperation();
      return;
    }
    const timer = setTimeout(() => {
      clearSettledOperation();
    }, taskConversationFailureTtlMs);
    timer.unref?.();
  };
  void operation.promise.then(clearSettledOperation, retainCreatedOrUncertainFailure);
  return operation.promise;
}

async function prefillTaskComposerViaCdp(cdp, executionContextId, request) {
  const { instruction, skillDisplayName, skillName, skillPath } = request;
  const skills = Array.isArray(request.skills)
    ? request.skills
    : [{ name: skillName, displayName: skillDisplayName, path: skillPath }];
  const resolvedSkills = await Promise.all(skills.map(async (skill) => ({
    ...skill,
    resolvedPath: await realpath(skill.path).catch(() => skill.path),
  })));
  const startedAt = Date.now();
  let stage = "locate-editor", skillIndexInProgress = null, editorReady = false, outcome = "error";
  try {
    const stageDeadline = () => Date.now() + 8_000;
    const mentionDeadline = () => Date.now() + 15_000;
    let deadline = stageDeadline();
    while (Date.now() < deadline) {
      const prepared = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const instruction = ${JSON.stringify(instruction)};
          const skills = ${JSON.stringify(resolvedSkills)};
          const compact = (value) => String(value || "").replace(/\\s+/g, "");
          const matchesSkill = (candidate, skill) => {
            const name = candidate.getAttribute("skill-mention-name") || "";
            const skillPath = candidate.getAttribute("skill-mention-path") || "";
            return (name === skill.name || name.endsWith(":" + skill.name))
              && (skillPath === skill.path || skillPath === skill.resolvedPath);
          };
          const editor = Array.from(document.querySelectorAll(
            '[data-codex-composer="true"][contenteditable="true"]'
          )).find((candidate) => candidate.getClientRects().length > 0);
          if (!editor) return { ready: false };
          const mentions = Array.from(editor.querySelectorAll("[skill-mention-name]"));
          const skillsMatch = skills.every((skill) => mentions.some((candidate) => (
            matchesSkill(candidate, skill)
          )));
          if (skillsMatch && compact(editor.textContent).includes(compact(instruction))) {
            return { ready: true, matches: true };
          }
          editor.focus();
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(editor);
          selection?.removeAllRanges();
          selection?.addRange(range);
          return { ready: true, matches: false };
        })()`,
        contextId: executionContextId,
        returnByValue: true,
      });
      if (!prepared.result.value?.ready) {
        await new Promise((resolve) => setTimeout(resolve, 80));
        continue;
      }
      editorReady = true;
      if (prepared.result.value.matches) { outcome = "success"; return { prefilled: true }; }
      break;
    }

    for (const [skillIndex, skill] of resolvedSkills.entries()) {
      stage = "select-skill";
      skillIndexInProgress = skillIndex;
      await cdp.send("Input.insertText", { text: "$" });
      let selectedSkill = false;
      deadline = stageDeadline();
      while (Date.now() < deadline) {
        const selection = await cdp.send("Runtime.evaluate", {
          expression: `(() => {
            const displayName = ${JSON.stringify(skill.displayName)};
            const overlay = Array.from(document.querySelectorAll(
              '[data-composer-overlay-floating-ui="true"]'
            )).find((candidate) => candidate.getClientRects().length > 0);
            if (!overlay) return { ready: false };
            const button = Array.from(overlay.querySelectorAll(
              'button[data-list-navigation-item="true"]'
            )).find((candidate) => Array.from(candidate.querySelectorAll("span"))
              .some((label) => (label.textContent || "").trim() === displayName));
            if (!button) return { ready: true, found: false };
            button.click();
            return { ready: true, found: true };
          })()`,
          contextId: executionContextId,
          returnByValue: true,
        });
        if (selection.result.value?.found) {
          selectedSkill = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      if (!selectedSkill) throw new Error(`Timed out while selecting the ${skill.displayName} Skill`);

      stage = "verify-skill-mention";
      let mentionReady = false;
      deadline = mentionDeadline();
      while (Date.now() < deadline) {
        const mention = await cdp.send("Runtime.evaluate", {
          expression: `(() => {
            const skillName = ${JSON.stringify(skill.name)};
            const skillPath = ${JSON.stringify(skill.path)};
            const resolvedPath = ${JSON.stringify(skill.resolvedPath)};
            const editor = Array.from(document.querySelectorAll(
              '[data-codex-composer="true"][contenteditable="true"]'
            )).find((candidate) => candidate.getClientRects().length > 0);
            if (!editor) return { ready: false };
            const selected = Array.from(editor.querySelectorAll("[skill-mention-name]"))
              .find((candidate) => {
                const name = candidate.getAttribute("skill-mention-name") || "";
                return name === skillName || name.endsWith(":" + skillName);
              });
            return {
              ready: Boolean(selected),
              pathMatches: [skillPath, resolvedPath].includes(
                selected?.getAttribute("skill-mention-path") || ""
              ),
            };
          })()`,
          contextId: executionContextId,
          returnByValue: true,
        });
        if (mention.result.value?.ready) {
          if (!mention.result.value.pathMatches) {
            throw new Error(`Codex selected a different ${skill.displayName} Skill`);
          }
          mentionReady = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      if (!mentionReady) {
        throw new Error(`Timed out while creating the ${skill.displayName} Skill mention`);
      }
      if (skillIndex < resolvedSkills.length - 1) {
        deadline = stageDeadline();
        while (Date.now() < deadline) {
          const closed = await cdp.send("Runtime.evaluate", {
            expression: `(() => !Array.from(document.querySelectorAll(
              '[data-composer-overlay-floating-ui="true"]'
            )).some((candidate) => candidate.getClientRects().length > 0))()`,
            contextId: executionContextId,
            returnByValue: true,
          });
          if (closed.result.value === true) break;
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        await cdp.send("Input.insertText", { text: " " });
      }
    }

    stage = "insert-instruction";
    await cdp.send("Input.insertText", { text: instruction });
    stage = "verify-instruction";

    deadline = stageDeadline();
    while (Date.now() < deadline) {
      const verified = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const instruction = ${JSON.stringify(instruction)};
          const skills = ${JSON.stringify(resolvedSkills)};
          const compact = (value) => String(value || "").replace(/\\s+/g, "");
          const matchesSkill = (candidate, skill) => {
            const name = candidate.getAttribute("skill-mention-name") || "";
            const skillPath = candidate.getAttribute("skill-mention-path") || "";
            return (name === skill.name || name.endsWith(":" + skill.name))
              && (skillPath === skill.path || skillPath === skill.resolvedPath);
          };
          const editor = Array.from(document.querySelectorAll(
            '[data-codex-composer="true"][contenteditable="true"]'
          )).find((candidate) => candidate.getClientRects().length > 0);
          if (!editor) return false;
          const mentions = Array.from(editor.querySelectorAll("[skill-mention-name]"));
          const skillsMatch = skills.every((skill) => mentions.some((candidate) => (
            matchesSkill(candidate, skill)
          )));
          return skillsMatch && compact(editor.textContent).includes(compact(instruction));
        })()`,
        contextId: executionContextId,
        returnByValue: true,
      });
      if (verified.result.value === true) { outcome = "success"; return { prefilled: true }; }
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    throw new Error("Timed out while writing the issue instruction into the Codex composer");
  } finally {
    console.error(JSON.stringify({ event: "panel.composer.prefill", at: new Date().toISOString(), threadId: request.threadId ?? null, stage, outcome, editorReady, skillIndex: skillIndexInProgress, skillCount: resolvedSkills.length, elapsedMs: Date.now() - startedAt }));
  }
}

async function sendHostResponse(cdp, executionContextId, response) {
  await cdp.send("Runtime.evaluate", {
    expression: `window.postMessage({
      type: ${JSON.stringify(hostResponseMessage)},
      capability: ${JSON.stringify(hostCapability)},
      response: ${JSON.stringify(response)}
    }, window.location.origin)`,
    contextId: executionContextId,
    returnByValue: true,
  });
}

let prepareUltrafastCatalog = async () => ({ catalogPath: null });

function installPanelHostBinding(
  cdp,
  supervisor,
  startupToken,
  onCodexAppServerNotification,
  onCodexAppServerReady,
) {
  let activeContextId = null;
  let installInFlight = null;

  cdp.on("Runtime.bindingCalled", async (params) => {
    if (params.executionContextId !== activeContextId) return;
    if (params.name === codexNotificationBindingName) {
      try {
        const notification = JSON.parse(params.payload);
        if (
          notification
          && typeof notification.hostId === "string"
          && typeof notification.method === "string"
        ) onCodexAppServerNotification(cdp, notification);
      } catch {}
      return;
    }
    if (params.name !== hostBindingName) return;
    await handleHostBindingPayload(params, {
      isAuthorizedContext: (executionContextId) => executionContextId === activeContextId,
      parseAutomationRequest: parsePanelAutomationHostRequest,
      prepareUltrafastCatalog: scope => prepareUltrafastCatalog(scope),
      ensure: () => supervisor.ensure({ force: true }),
      readThreadUsage: ({ threadId }) => readThreadUsage(threadId, (id) =>
        requestCodexAppServerViaCdp(cdp, "local", "thread/read", { threadId: id, includeTurns: false }, 3_000)),
      readCurrentUser: async () => {
        let account = await requestCodexAppServerViaCdp(
          cdp,
          "local",
          "account/read",
          { refreshToken: false },
        );
        if (
          account?.account?.type === "chatgpt"
          && (
            typeof account.account.email !== "string"
            || !account.account.email.trim()
          )
        ) {
          account = await requestCodexAppServerViaCdp(
            cdp,
            "local",
            "account/read",
            { refreshToken: true },
          );
        }
        return { userId: stableCodexUserId(account) };
      },
      loadFrame: (request) => loadPanelFrameViaCdp(
        cdp,
        request.frameName,
        request.frameCapability,
      ),
      openExternal: openExternalUrl,
      openAttachment,
      claimNext: () => requestPanelApi("/api/local/native-claims/next"),
      bindClaim: (request) => requestPanelApi("/api/local/native-claims/bind", {
        reservationId: request.reservationId,
        taskId: request.taskId,
        threadBinding: request.threadBinding,
        developmentContext: request.developmentContext ?? null,
      }),
      failClaim: (request) => requestPanelApi("/api/local/native-claims/fail", {
        reservationId: request.reservationId,
        taskId: request.taskId,
        error: request.error,
      }),
      confirmConversation: (request) => (
        confirmTaskConversationViaCdp(cdp, request)
      ),
      findConversations: (request) => findTaskConversations(
        request,
        (method, body) => requestCodexAppServerViaCdp(
          cdp,
          request.codexHostId,
          method,
          body,
          10_000,
        ),
      ),
      runAutomation: (request) => (
        (async () => {
          const rpc = (method, body) => requestCodexAutomationViaCdp(
            cdp,
            undefined,
            method,
            body,
          );
          if (request.operation === "list") {
            const stored = await reconcileStoredAutomationPolicy(
              request.panelProjectId,
              rpc,
            );
            return stored ?? reconcilePanelAutomation(request, rpc);
          }
          return request.operation === "apply-policy"
            ? updateAndApplyQuotaPolicy(request, rpc)
            : reconcilePanelAutomation(request, rpc);
        })()
      ),
      prefill: async (request) => {
        const startedAt = Date.now();
        let stage = request.threadId ? "read-previous-turn" : "composer-prefill";
        let outcome = "error";
        const diagnostic = { event: "panel.composer.prepare", threadId: request.threadId ?? null };
        console.error(JSON.stringify({ ...diagnostic, phase: "start", stage, at: new Date().toISOString() }));
        try {
          const existing = request.threadId ? await requestCodexAppServerViaCdp(
            cdp, "local", "thread/read", { threadId: request.threadId, includeTurns: true }, 3_000,
          ) : null;
          stage = "composer-prefill";
          const result = await prefillTaskComposerViaCdp(cdp, undefined, request);
          outcome = "success";
          return { ...result, ...(existing ? { previousTurnId: existing.thread?.turns?.at(-1)?.id ?? null } : {}) };
        } finally {
          console.error(JSON.stringify({ ...diagnostic, phase: "end", stage, outcome, elapsedMs: Date.now() - startedAt, at: new Date().toISOString() }));
        }
      },
      startConversation: (request) => (
        getOrStartTaskConversation(cdp, undefined, request)
      ),
      sendResponse: (executionContextId, response) => (
        sendHostResponse(cdp, executionContextId, response)
      ),
    });
  });

  async function install() {
    if (installInFlight) return installInFlight;
    installInFlight = (async () => {
      const { frameTree } = await cdp.send("Page.getFrameTree");
      const isolatedWorld = await cdp.send("Page.createIsolatedWorld", {
        frameId: frameTree.frame.id,
        worldName: "codex-panel-host",
      });
      activeContextId = isolatedWorld.executionContextId;
      await cdp.send("Runtime.addBinding", {
        name: hostBindingName,
        executionContextId: activeContextId,
      });
      await cdp.send("Runtime.addBinding", {
        name: codexNotificationBindingName,
        executionContextId: activeContextId,
      });
      await cdp.send("Runtime.evaluate", {
        contextId: activeContextId,
        expression: `(() => {
          const capability = ${JSON.stringify(hostCapability)};
          if (globalThis.__codexPanelIsolatedBridgeV1 === capability) return;
          globalThis.__codexPanelIsolatedBridgeV1 = capability;
          window.addEventListener("message", (event) => {
            if (globalThis.__codexPanelIsolatedBridgeV1 !== capability) return;
            const message = event.data;
            if (
              !message
              || typeof message !== "object"
            ) return;
            if (
              message.type === "mcp-notification"
              && typeof message.hostId === "string"
              && typeof message.method === "string"
            ) {
              globalThis[${JSON.stringify(codexNotificationBindingName)}](JSON.stringify({
                hostId: message.hostId,
                method: message.method,
                params: message.params
              }));
              return;
            }
            if (
              event.source !== window
              || event.origin !== window.location.origin
              || message.type !== ${JSON.stringify(hostRequestMessage)}
              || message.capability !== capability
            ) return;
            globalThis[${JSON.stringify(hostBindingName)}](JSON.stringify(message.payload));
          });
        })()`,
        returnByValue: true,
      });
      onCodexAppServerReady(cdp);
      await restoreQuotaPolicies(cdp);
      return activeContextId;
    })();
    try {
      return await installInFlight;
    } finally {
      installInFlight = null;
    }
  }

  async function publishHeartbeat() {
    let timeout;
    try {
      await Promise.race([
        (async () => {
          const executionContextId = await install();
          let hideUsageBanner = false;
          let showThreadUsage = true;
          let threadUsageAboveComposer = false;
          let usageDotMatrix = true;
          let usageAnimationMode = "smooth";
          let usageAnimationMinSpeed = 5;
          let usageAnimationMaxSpeed = 40;
          let customProviderQuotaFix = false;
          let customProviderUltrafast = false;
          let showCustomProviderDot = false;
          let defaultProjectlessChat = false;
          let nativeSettingsMode = "system";
          let terminalLayout = "bottom";
          const preferencesFile = panelEnvironment("PREFERENCES_FILE");
          if (preferencesFile) {
            try {
              const preferences = JSON.parse(await readFile(preferencesFile, "utf8"));
              hideUsageBanner = preferences.hideUsageBanner === true;
              showThreadUsage = preferences.showThreadUsage !== false;
              threadUsageAboveComposer = preferences.threadUsageAboveComposer === true;
              usageDotMatrix = preferences.usageDotMatrix !== false;
              usageAnimationMode = preferences.usageAnimationMode === "morph" ? "morph" : "smooth";
              usageAnimationMinSpeed = preferences.usageAnimationMinSpeed ?? 5;
              usageAnimationMaxSpeed = preferences.usageAnimationMaxSpeed ?? 40;
              customProviderQuotaFix = preferences.customProviderQuotaFix === true;
              customProviderUltrafast = preferences.customProviderUltrafast === true;
              showCustomProviderDot = preferences.showCustomProviderDot === true;
              defaultProjectlessChat = preferences.defaultProjectlessChat === true;
              nativeSettingsMode = ["dialog", "page"].includes(preferences.nativeSettingsMode) ? preferences.nativeSettingsMode : "system";
              terminalLayout = ["system", "bottom", "right"].includes(preferences.terminalLayout) ? preferences.terminalLayout : "bottom";
            } catch {}
          }
          await cdp.send("Runtime.evaluate", {
            contextId: executionContextId,
            expression: `window.postMessage({
              type: ${JSON.stringify(hostHeartbeatMessage)},
              capability: ${JSON.stringify(hostCapability)},
              at: Date.now(),
              hideUsageBanner: ${JSON.stringify(hideUsageBanner)},
              showThreadUsage: ${JSON.stringify(showThreadUsage)},
              threadUsageAboveComposer: ${JSON.stringify(threadUsageAboveComposer)},
              usageDotMatrix: ${JSON.stringify(usageDotMatrix)},
              usageAnimationMode: ${JSON.stringify(usageAnimationMode)},
              usageAnimationMinSpeed: ${JSON.stringify(usageAnimationMinSpeed)},
              usageAnimationMaxSpeed: ${JSON.stringify(usageAnimationMaxSpeed)},
              customProviderQuotaFix: ${JSON.stringify(customProviderQuotaFix)},
              customProviderUltrafast: ${JSON.stringify(customProviderUltrafast)},
              showCustomProviderDot: ${JSON.stringify(showCustomProviderDot)},
              defaultProjectlessChat: ${JSON.stringify(defaultProjectlessChat)},
              nativeSettingsMode: ${JSON.stringify(nativeSettingsMode)},
              terminalLayout: ${JSON.stringify(terminalLayout)},
              startupToken: ${JSON.stringify(startupToken)}
            }, window.location.origin)`,
            returnByValue: true,
          });
        })(),
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            cdp.close();
            reject(new Error("Timed out publishing the Panel host heartbeat"));
          }, 3_000);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  return { install, publishHeartbeat };
}

async function readInjectionStatus(cdp) {
  const status = await cdp.send("Runtime.evaluate", {
    expression: `({
      version: window.__codexPanelInjection__?.version || null,
      sourceHash: window.__codexPanelInjection__?.sourceHash || null,
      ultrafastBootstrapPrepared: window.__codexPanelUltrafastBootstrapPrepared__ === true,
      dotBootstrapPrepared: window.__codexPanelDotBootstrapPrepared__ === true,
      quotaBootstrapPrepared: window.__codexPanelQuotaBootstrapPrepared__ === true,
      quotaApplied: window.__codexPanelProviderQuotaV1__?.applied === true,
      providerModulesPrepared: window.__codexPanelProviderQuotaV1__?.prepared === true,
      nativeAdaptersRevision: window.__codexPanelNativeAdaptersRevision__ || null,
      nativeAdaptersPrepared: window.__codexPanelNativeAdaptersPrepared__ || window.__codexPanelRspack__?.prepared || {},
      scriptIdentifier: window[${JSON.stringify(injectionScriptIdentifierName)}] || null,
      entryMounted: Boolean(document.getElementById("codex-panel-entry")),
      pageMounted: Boolean(document.getElementById("codex-panel-page")),
      pageVisible: document.getElementById("codex-panel-page")?.hidden === false,
      frameReady: window.__codexPanelInjection__?.ready === true,
      heartbeatAt: window.__codexPanelInjection__?.heartbeatAt || null,
      startupToken: window.__codexPanelInjection__?.startupToken || null,
      frameUrl: document.getElementById("codex-panel-frame")?.src || null
    })`,
    returnByValue: true,
  });
  return status.result.value;
}

async function waitForInjectionStatus(cdp, shouldOpen, expectedSourceHash, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let status = await readInjectionStatus(cdp);
  while (
    Date.now() < deadline
    && (
      status.sourceHash !== expectedSourceHash
      || !status.entryMounted
      || (shouldOpen && (!status.pageVisible || !status.frameUrl || !status.frameReady))
    )
  ) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    status = await readInjectionStatus(cdp);
  }
  return status;
}

async function inspectInjectionReadiness(port, expectedSourceHash, expectedStartupToken) {
  return inspectRuntimeInjectionReadiness(
    tcpCdpRuntime(port),
    expectedSourceHash,
    expectedStartupToken,
  );
}

async function inspectRuntimeInjectionReadiness(
  runtime,
  expectedSourceHash,
  expectedStartupToken,
) {
  const targets = await runtime.targets();
  for (const target of targets) {
    const cdp = await runtime.connect(target);
    try {
      const status = await readInjectionStatus(cdp);
      if (injectionReadinessMatches(status, {
        expectedSourceHash,
        expectedStartupToken,
      })) return { ready: true, status, targetId: target.id };
    } finally {
      cdp.close();
    }
  }
  return { ready: false };
}

async function openResidentPanel(port, expectedSourceHash, expectedStartupToken = null) {
  return openRuntimePanel(tcpCdpRuntime(port), expectedSourceHash, expectedStartupToken);
}

async function openRuntimePanel(runtime, expectedSourceHash, expectedStartupToken = null) {
  const targets = await runtime.targets();
  for (const target of targets) {
    const cdp = await runtime.connect(target);
    try {
      const status = await readInjectionStatus(cdp);
      const ready = expectedStartupToken
        ? injectionReadinessMatches(status, {
          expectedSourceHash,
          expectedStartupToken,
        })
        : status.sourceHash === expectedSourceHash && status.entryMounted;
      if (!ready) continue;
      await cdp.send("Runtime.evaluate", {
        expression: "window.__codexPanelInjection__?.open()",
        returnByValue: true,
      });
      const deadline = Date.now() + 2_000;
      let openedStatus = await readInjectionStatus(cdp);
      while (Date.now() < deadline && openedStatus.pageVisible !== true) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        openedStatus = await readInjectionStatus(cdp);
      }
      const openedReady = expectedStartupToken
        ? injectionReadinessMatches(openedStatus, {
          expectedSourceHash,
          expectedStartupToken,
        })
        : openedStatus.sourceHash === expectedSourceHash && openedStatus.entryMounted;
      if (openedStatus.pageVisible === true && openedReady) return true;
    } finally {
      cdp.close();
    }
  }
  return false;
}

async function evaluateInjectionSource(cdp, source) {
  const evaluation = await cdp.send("Runtime.evaluate", {
    expression: source,
    awaitPromise: true,
    returnByValue: true,
  });
  if (evaluation.exceptionDetails) {
    throw new Error(
      evaluation.exceptionDetails.exception?.description || "Panel injection failed",
    );
  }
}

async function publishInjectionScriptIdentifier(cdp, scriptIdentifier) {
  await cdp.send("Runtime.evaluate", {
    expression: `window[${JSON.stringify(injectionScriptIdentifierName)}] = ${JSON.stringify(scriptIdentifier)}`,
    returnByValue: true,
  });
}

async function registerInjectionSource(cdp, source) {
  const registration = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `${source}\n//# sourceURL=codex-panel.user.js`,
  });
  return registration.identifier;
}

async function readAvatarInjectionStatus(cdp) {
  const result = await cdp.send("Runtime.evaluate", {
    expression: `({
      sourceHash: globalThis.__codexPanelPetAnimationsInjectionHash__,
      scriptIdentifier: globalThis.__codexPanelPetAnimationsScriptIdentifier__,
      prepared: Boolean(globalThis.__codexPanelRspack__ && globalThis.__codexPanelPetAnimations__)
    })`,
    returnByValue: true,
  });
  return result.result?.value ?? {};
}

async function injectAvatarTarget(runtime, target, sourceHash, appPath, keepAlive, onConnected) {
  const cdp = await runtime.connect(target);
  let retained = false;
  try {
    cdp.petAnimationsSourceHash = sourceHash;
    onConnected?.(cdp);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await waitForRendererReady(cdp, 15_000);
    const petAnimations = await readPetAnimations(panelDataDirectory);
    const adapters = await prepareCodexRspack(cdp, appPath, panelEnvironment("PREFERENCES_FILE"), console.error, {
      petsOnly: true, petAnimations, cacheDirectory: path.join(panelDataDirectory, "codex-adapters"), unrefWorkers: keepAlive,
    });
    if (!adapters?.prepared.pets) throw new Error("Pet animation module is unavailable");
    const currentStatus = await readAvatarInjectionStatus(cdp);
    const source = `${adapters.source}\nglobalThis.__codexPanelPetAnimationsInjectionHash__ = ${JSON.stringify(sourceHash)};`;
    const publishRegistration = identifier => cdp.send("Runtime.evaluate", {
      expression: `globalThis.__codexPanelPetAnimationsScriptIdentifier__ = ${JSON.stringify(identifier)}`,
      returnByValue: true,
    });
    await cdp.send("Page.setBypassCSP", { enabled: true });
    const reconciled = await reconcileInjectionRuntime({
      currentStatus,
      source,
      sourceHash,
      reloadRequired: !currentStatus.prepared,
      removeRegisteredSource: identifier => cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }),
      registerCurrentSource: currentSource => registerInjectionSource(cdp, currentSource),
      reloadRenderer: () => reloadRenderer(cdp, 15_000),
      evaluateCurrentSource: currentSource => evaluateInjectionSource(cdp, currentSource),
      publishRegistration,
    });
    const status = await readAvatarInjectionStatus(cdp);
    if (!status.prepared || status.sourceHash !== sourceHash) throw new Error("Pet animation bootstrap is not ready");
    cdp.on("Page.loadEventFired", () => {
      cdp.petAnimationsRevision = undefined;
      cdp.petSoundsEnabled = undefined;
      void publishRegistration(reconciled.scriptIdentifier).catch(error => {
        console.error(`Pet animation registration failed: ${error.message}`);
      });
    });
    if (cdp.closed) throw new Error("Pet animation connection was closed");
    retained = keepAlive;
    return retained ? cdp : null;
  } finally {
    if (!retained) cdp.close();
  }
}

async function injectAvatarTargets(runtime, sourceHash, connections, appPath, keepAlive, isActive = () => true) {
  const targets = await runtime.avatarTargets();
  const activeIds = new Set(targets.map(target => target.id));
  for (const [id, connection] of connections) {
    if (!activeIds.has(id) || connection.closed || connection.petAnimationsSourceHash !== sourceHash) {
      connection.close();
      connections.delete(id);
    }
  }
  const results = [];
  for (const target of targets) {
    if (connections.has(target.id)) continue;
    let pending;
    try {
      const connection = await injectAvatarTarget(runtime, target, sourceHash, appPath, keepAlive, cdp => {
        if (!isActive()) throw new Error("Pet animation runtime was closed");
        pending = cdp;
        connections.set(target.id, cdp);
      });
      if (connection) connections.set(target.id, connection);
      else connections.delete(target.id);
      results.push({ targetId: target.id, url: target.url, petsPrepared: true });
    } catch (error) {
      if (connections.get(target.id) === pending) connections.delete(target.id);
      console.error(`Pet avatar window ${target.id} is not ready: ${error.message}`);
    }
  }
  return results;
}

async function syncPetAnimations(dataDirectory, connections) {
  const active = connections.filter(connection => !connection.closed);
  if (!active.length) return;
  let soundEnabled = true;
  const preferencesFile = panelEnvironment("PREFERENCES_FILE");
  if (preferencesFile) {
    try { soundEnabled = JSON.parse(await readFile(preferencesFile, "utf8")).petSounds !== false; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  for (const connection of active.filter(connection => connection.petSoundsEnabled !== soundEnabled)) {
    const result = await connection.send("Runtime.evaluate", {
      expression: `Boolean(globalThis.__codexPanelPetAnimations__ && (globalThis.__codexPanelPetAnimations__.setSoundEnabled(${soundEnabled}), true))`,
      returnByValue: true,
    });
    if (result.result?.value === true) connection.petSoundsEnabled = soundEnabled;
  }
  let revision = "missing";
  try {
    const details = await stat(path.join(dataDirectory, "pet-animations", "index.json"));
    revision = `${details.mtimeMs}:${details.size}:${details.ino}`;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const pending = active.filter(connection => connection.petAnimationsRevision !== revision);
  if (!pending.length) return;
  const packs = await readPetAnimations(dataDirectory);
  const expression = `Boolean(globalThis.__codexPanelPetAnimations__ && (globalThis.__codexPanelPetAnimations__.setPacks(${JSON.stringify(packs)}), true))`;
  for (const connection of pending) {
    try {
      const result = await connection.send("Runtime.evaluate", { expression, returnByValue: true });
      if (result.result?.value === true) connection.petAnimationsRevision = revision;
    } catch (error) {
      console.error(`Pet animation update failed: ${error.message}`);
    }
  }
}

async function prepareNativeAdapters(cdp, appPath, reportThreadTabs, onProgress, onFeaturePrepared) {
  const preferences = panelEnvironment("PREFERENCES_FILE");
  try {
    let petAnimations = [];
    try { petAnimations = await readPetAnimations(panelDataDirectory); }
    catch (error) { console.error(`Pet animation configuration is unavailable: ${error.message}`); }
    const rspack = await prepareCodexRspack(cdp, appPath, preferences, console.error, {
      petAnimations, cacheDirectory: path.join(panelDataDirectory, "codex-adapters"), onProgress, onFeaturePrepared, unrefWorkers: true,
    });
    if (rspack) {
      if (!rspack.prepared.tabs) reportThreadTabs(`Panel conversation tabs unavailable: ${rspack.errors.tabs}`);
      return { source: rspack.source, prepared: rspack.prepared, errors: rspack.errors, threadTabsPrepared: rspack.prepared.tabs,
        ultrafastPrepared: rspack.prepared.ultrafast, dotPrepared: rspack.prepared.dot };
    }
  } catch (error) {
    reportThreadTabs(`Panel conversation tabs unavailable: ${error.message}`);
    return { source: "", prepared: {}, errors: { tabs: error.message }, threadTabsPrepared: false };
  }
  const ultrafast = await prepareCodexProviderUltrafast(cdp);
  const dot = await prepareCodexDotEntry(cdp, ultrafast);
  const modules = await prepareCodexThreadTabs(cdp, dot.modules, reportThreadTabs);
  let quotaPrepared = false;
  const source = await prepareCodexProviderQuotaFix(cdp, preferences, console.error, modules, dot.prepared, ultrafast.length > 0, prepared => { quotaPrepared = prepared; });
  return { source, prepared: { quota: quotaPrepared, tabs: modules !== dot.modules && Boolean(source), ultrafast: ultrafast.length > 0, dot: dot.prepared }, errors: {}, threadTabsPrepared: modules !== dot.modules && Boolean(source),
    ultrafastPrepared: ultrafast.length > 0, dotPrepared: dot.prepared };
}

async function injectTarget(
  runtime,
  target,
  source,
  sourceHash,
  shouldOpen,
  screenshotPath,
  keepAlive,
  supervisor,
  attachExisting,
  startupToken,
  onCodexAppServerNotification,
  onCodexAppServerReady,
  onCodexAppServerUnavailable,
  appPath,
) {
  const cdp = await runtime.connect(target);
  let retained = false;
  let scriptIdentifier;
  const baseSource = source;
  const hostBridge = keepAlive
    ? installPanelHostBinding(
        cdp,
        supervisor,
        startupToken,
        onCodexAppServerNotification,
        onCodexAppServerReady,
      )
    : null;
  cdp.hostBridge = hostBridge;
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    if (keepAlive) await hostBridge.install();
    await waitForRendererReady(cdp, 15_000);
    const reportThreadTabs = message => {
      console.error(message);
      if (message.startsWith("Panel conversation tabs unavailable:")) cdp.threadTabsError = message.slice(message.indexOf(":") + 1).trim();
    };
    cdp.threadTabsPhase = "loading";
    cdp.threadTabsError = "";
    const featureLabels = { quota: "账号额度限制", ultrafast: "Ultrafast", dot: "Dot 入口", tabs: "会话菜单", queue: "排队消息", pets: "宠物动画", projectlessChat: "无项目聊天", repositoryBranchPrefix: "仓库分支前缀", settingsPresentation: "设置界面", terminal: "底部终端", nativeUpdate: "Codex 更新", nativeServices: "原生服务" };
    const features = new Map();
    let adapterProgress = null;
    const publishAdapters = (phase, message, progress = phase === "adapting" ? adapterProgress : null) => {
      adapterProgress = progress;
      cdp.nativeAdaptersStatus = { phase, message, features: [...features.values()], progress };
      cdp.onNativeAdaptersStatus?.();
    };
    const reportProgress = progress => {
      if (cdp.closed) return;
      const count = progress.total == null ? "" : `（${progress.completed ?? 0}/${progress.total}）`;
      const module = progress.moduleId == null ? "" : ` · 模块 ${progress.moduleId}`;
      if (progress.feature) {
        const feature = progress.feature;
        features.set(feature, { feature, phase: "loading", message: `正在识别${featureLabels[feature] ?? feature}${count}${module}` });
      }
      const messages = {
        cache: "正在检查此版本的适配缓存…",
        read: `正在读取 Codex 资源${count}${progress.asset ? ` · ${progress.asset}` : ""}`,
        adapt: "正在并发适配原生模块；Panel 已连接。",
        compose: `正在合并已完成的模块${count}${module}`,
        write: "正在保存此版本的适配缓存…",
        prepared: "适配已准备，正在应用…",
      };
      const percent = progress.percent ?? (progress.total > 0 ? progress.completed / progress.total * 100 : null);
      publishAdapters(progress.phase === "read" || progress.phase === "cache" ? "reading" : "adapting", messages[progress.phase] ?? "正在适配原生模块…", percent);
    };
    const retryThreadTabs = keepAlive ? () => {
      if (cdp.nativeAdaptersTask) return cdp.nativeAdaptersTask;
      cdp.threadTabsPhase = "loading";
      cdp.threadTabsError = "";
      features.clear();
      publishAdapters("reading", "Panel 已连接，正在后台准备原生模块…");
      void cdp.onThreadTabsStatus?.();
      const liveApplications = [];
      cdp.nativeAdaptersTask = (async () => {
        const adapters = await prepareNativeAdapters(cdp, appPath, reportThreadTabs, reportProgress, result => {
          if (cdp.closed) return;
          const feature = result.feature;
          const prepared = feature === "nativeUpdate" || feature === "nativeServices"
            ? Object.values(result.plan[feature] ?? {}).some(Boolean) : result.plan.prepared[feature] === true;
          features.set(feature, { feature, phase: prepared ? "prepared" : "failed", message: prepared ? "已适配，等待统一应用" : result.plan.errors[feature] || "未找到兼容的原生模块" });
          const application = applyCodexRspackFeature(cdp, result.plan).then(applied => {
            if (!applied?.length || cdp.closed) return;
            for (const name of applied) features.set(name, { feature: name, phase: "ready", message: "已启用" });
            if (applied.includes("nativeUpdate")) cdp.nativeUpdatePrepared = true;
            publishAdapters("adapting", "已完成的原生服务已启用，其余模块继续适配。");
          }).catch(error => {
            features.set(feature, { feature, phase: "failed", message: error.message || "原生模块应用失败" });
            publishAdapters("partial", "原生模块应用失败，其他模块继续适配。");
            console.error(`Panel live native services unavailable: ${error.message}`);
          });
          liveApplications.push(application);
          publishAdapters("adapting", "正在并发适配原生模块；Panel 已连接。");
        });
        await Promise.all(liveApplications);
        if (cdp.closed) return false;
        for (const [feature, prepared] of Object.entries(adapters.prepared)) {
          if (features.get(feature)?.phase === "failed") continue;
          features.set(feature, { feature, phase: prepared ? "prepared" : "failed", message: prepared ? "已适配，等待统一应用" : adapters.errors[feature] || "未找到兼容的原生模块" });
        }
        if (!adapters.source) throw new Error(cdp.threadTabsError || "原生适配脚本未准备成功");
        const currentStatus = await readInjectionStatus(cdp);
        const reloadRequired = Object.values(adapters.prepared).some(Boolean) && (
          currentStatus.nativeAdaptersRevision !== sourceHash
          || Object.entries(adapters.prepared).some(([feature, prepared]) => prepared && currentStatus.nativeAdaptersPrepared?.[feature] !== true)
        );
        cdp.nativeAdaptersApplying = reloadRequired;
        publishAdapters("applying", reloadRequired ? "正在统一应用适配，刷新 Codex 界面一次…" : "正在启用已缓存的原生适配…");
        const reconciled = await reconcileInjectionRuntime({
          currentStatus,
          source: `${adapters.source}\nglobalThis.__codexPanelNativeAdaptersRevision__=${JSON.stringify(sourceHash)};globalThis.__codexPanelNativeAdaptersPrepared__=${JSON.stringify(adapters.prepared)};\n${baseSource}`,
          sourceHash,
          reloadRequired,
          reloadOnSourceChange: false,
          removeRegisteredSource: identifier => cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }),
          registerCurrentSource: currentSource => registerInjectionSource(cdp, currentSource),
          reloadRenderer: () => reloadRenderer(cdp, 15_000),
          evaluateCurrentSource: currentSource => evaluateInjectionSource(cdp, currentSource),
          publishRegistration: identifier => publishInjectionScriptIdentifier(cdp, identifier),
          reopen: () => cdp.send("Runtime.evaluate", { expression: "window.__codexPanelInjection__?.open()", returnByValue: true }),
        });
        scriptIdentifier = reconciled.scriptIdentifier;
        await hostBridge.publishHeartbeat();
        const status = await waitForInjectionStatus(cdp, reconciled.shouldRemainOpen, sourceHash, 15_000);
        if (!status.entryMounted || status.sourceHash !== sourceHash) throw new Error("应用原生适配后 Panel 入口尚未就绪");
        cdp.threadTabsPhase = adapters.threadTabsPrepared ? "prepared" : "failed";
        cdp.threadTabsError = adapters.threadTabsPrepared ? "" : cdp.threadTabsError || "会话菜单尚未准备成功";
        for (const feature of features.values()) {
          if (feature.phase === "prepared") { feature.phase = "ready"; feature.message = "已启用"; }
        }
        const partial = [...features.values()].some(feature => feature.phase === "failed");
        publishAdapters(partial ? "partial" : "ready", partial ? "已启用适配成功的模块；部分模块适配失败。" : "原生模块已全部启用，适配缓存已就绪。");
        return adapters.threadTabsPrepared;
      })().catch(error => {
        cdp.threadTabsPhase = "failed";
        cdp.threadTabsError = error.message;
        publishAdapters("failed", error.message);
        console.error(`Panel native adaptation failed: ${error.message}`);
        return false;
      }).finally(() => {
        cdp.nativeAdaptersApplying = false;
        cdp.nativeAdaptersTask = null;
        cdp.retryThreadTabs = cdp.closed || cdp.threadTabsPhase !== "failed" || cdp.threadTabsRetries >= 3 ? null : retryThreadTabs;
        cdp.threadTabsRetryAt = Date.now() + 5_000;
        void cdp.onThreadTabsStatus?.();
      });
      return cdp.nativeAdaptersTask;
    } : null;
    await cdp.send("Page.setBypassCSP", { enabled: true });
    if (keepAlive) {
      const currentStatus = await readInjectionStatus(cdp);
      const reconciled = await reconcileInjectionRuntime({
        currentStatus,
        source,
        sourceHash,
        reloadRequired: false,
        reloadOnSourceChange: false,
        shouldOpen,
        removeRegisteredSource: (identifier) => cdp.send(
          "Page.removeScriptToEvaluateOnNewDocument",
          { identifier },
        ),
        registerCurrentSource: (currentSource) => registerInjectionSource(cdp, currentSource),
        reloadRenderer: () => reloadRenderer(cdp, 15_000),
        evaluateCurrentSource: (currentSource) => evaluateInjectionSource(cdp, currentSource),
        publishRegistration: (identifier) => publishInjectionScriptIdentifier(cdp, identifier),
        reopen: () => cdp.send("Runtime.evaluate", {
          expression: "window.__codexPanelInjection__?.open()",
          returnByValue: true,
        }),
      });
      scriptIdentifier = reconciled.scriptIdentifier;
      cdp.on("Page.loadEventFired", async () => {
        cdp.petAnimationsRevision = undefined;
        cdp.petSoundsEnabled = undefined;
        await hostBridge.install();
        await publishInjectionScriptIdentifier(cdp, scriptIdentifier);
        await hostBridge.publishHeartbeat();
      });
      await hostBridge.publishHeartbeat();
      if (shouldOpen && !reconciled.shouldRemainOpen) {
        await cdp.send("Runtime.evaluate", {
          expression: "window.__codexPanelInjection__?.open()",
          returnByValue: true,
        });
      }
      const shouldRemainOpen = shouldOpen || reconciled.shouldRemainOpen;
      const status = await waitForInjectionStatus(
        cdp,
        shouldRemainOpen,
        sourceHash,
        15_000,
      );
      const frameLoaded = status.frameUrl
        ? await waitForFrame(cdp, status.frameUrl, 15_000)
        : false;
      if (status.entryMounted !== true || status.sourceHash !== sourceHash) {
        throw new Error("Panel 入口尚未挂载：Codex 侧边栏尚未就绪或布局不兼容。调试连接已成功，请保留当前窗口并查看日志。");
      }
      if (shouldRemainOpen && (!status.pageVisible || !status.frameReady || !frameLoaded)) {
        throw new Error("Codex 中的任务面板尚未就绪，请稍后重试。");
      }
      cdp.prepareThreadTabs = retryThreadTabs;
      cdp.startNativeAdapters = retryThreadTabs;
      cdp.retryThreadTabs = null;
      cdp.threadTabsRetryAt = Date.now() + 5_000;
      const result = { ...status, cspBypassed: true, frameLoaded };
      if (screenshotPath) {
        const screenshot = await cdp.send("Page.captureScreenshot", { format: "png" });
        await writeFile(screenshotPath, Buffer.from(screenshot.data, "base64"));
        result.screenshot = screenshotPath;
      }
      retained = true;
      return { result, connection: cdp };
    }
    scriptIdentifier = await registerInjectionSource(cdp, source);
    cdp.on("Page.loadEventFired", async () => {
      cdp.petAnimationsRevision = undefined;
      cdp.petSoundsEnabled = undefined;
      if (keepAlive) await hostBridge.install();
      await publishInjectionScriptIdentifier(cdp, scriptIdentifier);
      if (keepAlive) await hostBridge.publishHeartbeat();
    });
    await reloadRenderer(cdp, 15_000);
    await evaluateInjectionSource(cdp, source);
    await publishInjectionScriptIdentifier(cdp, scriptIdentifier);
    if (keepAlive) await hostBridge.publishHeartbeat();
    if (shouldOpen) {
      await waitForInjectionStatus(cdp, false, sourceHash, 60_000);
      await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const panel = window.__codexPanelInjection__;
          panel?.close();
          panel?.open();
        })()`,
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const status = await waitForInjectionStatus(cdp, shouldOpen, sourceHash, 15_000);
    const frameLoaded = status.frameUrl
      ? await waitForFrame(cdp, status.frameUrl, 15_000)
      : false;
    if (status.entryMounted !== true || status.sourceHash !== sourceHash) {
      throw new Error("Panel 入口尚未挂载：Codex 侧边栏尚未就绪或布局不兼容。调试连接已成功，请保留当前窗口并查看日志。");
    }
    if (shouldOpen && (!status.pageVisible || !status.frameReady || !frameLoaded)) {
      throw new Error("Codex 中的任务面板尚未就绪，请稍后重试。");
    }
    const result = {
      ...status,
      cspBypassed: true,
      frameLoaded,
    };
    if (screenshotPath) {
      const screenshot = await cdp.send("Page.captureScreenshot", { format: "png" });
      await writeFile(screenshotPath, Buffer.from(screenshot.data, "base64"));
      result.screenshot = screenshotPath;
    }
    retained = keepAlive;
    cdp.prepareThreadTabs = retryThreadTabs;
    cdp.startNativeAdapters = retryThreadTabs;
    cdp.retryThreadTabs = null;
    cdp.threadTabsRetryAt = Date.now() + 5_000;
    return { result, connection: retained ? cdp : null };
  } finally {
    if (!retained) {
      onCodexAppServerUnavailable(cdp);
      unregisterQuotaPolicyCdp(cdp);
      cdp.close();
    }
  }
}

async function injectAll(
  runtime,
  source,
  sourceHash,
  shouldOpen,
  screenshotPath,
  injectedTargets,
  keepAlive,
  supervisor,
  attachExisting,
  startupToken,
  onCodexAppServerNotification,
  onCodexAppServerReady,
  onCodexAppServerUnavailable,
  appPath,
) {
  const targets = await runtime.targets();
  const previousPrimary = injectedTargets.values().next().value;

  const activeIds = new Set(targets.map((target) => target.id));
  for (const [id, connection] of injectedTargets) {
    if (connection.closed || !activeIds.has(id) && connection.nativeAdaptersApplying !== true) {
      onCodexAppServerUnavailable(connection);
      unregisterQuotaPolicyCdp(connection);
      connection.close();
      injectedTargets.delete(id);
    }
  }

  if (targets.length === 0) {
    // Keep response interception alive while our reload briefly hides the target.
    if ([...injectedTargets.values()].some(connection => !connection.closed && connection.nativeAdaptersApplying === true)) return [];
    throw new Error("已连接 Codex 调试端口，但未找到可挂载面板的主窗口。请打开包含项目侧边栏的 Codex 主窗口；分离聊天窗口不支持面板。");
  }

  const results = [];
  let lastError;
  for (const target of targets) {
    const existing = injectedTargets.get(target.id);
    if (existing) {
      if (!existing.nativeAdaptersTask && existing.retryThreadTabs && Date.now() >= existing.threadTabsRetryAt) {
        existing.threadTabsRetryAt = Date.now() + 5_000;
        existing.threadTabsRetries = (existing.threadTabsRetries ?? 0) + 1;
        try {
          void existing.retryThreadTabs().then(recovered => {
            if (recovered) existing.retryThreadTabs = null;
            else existing.threadTabsPhase = "failed";
          }).catch(error => {
            existing.threadTabsPhase = "failed";
            existing.threadTabsError = error.message;
            console.error(`Panel conversation tabs retry failed: ${error.message}`);
          }).finally(() => {
            if (existing.threadTabsPhase === "failed" && existing.threadTabsRetries >= 3) {
              existing.retryThreadTabs = null;
              console.error("Panel conversation tabs unavailable after 3 retries; stopped until manual retry or reconnect.");
            }
            void existing.onThreadTabsStatus?.();
          });
        } catch (error) {
          existing.threadTabsPhase = "failed";
          existing.threadTabsError = error.message;
          console.error(`Panel conversation tabs retry failed: ${error.message}`);
        }
        void existing.onThreadTabsStatus?.();
      }
      continue;
    }
    const firstTarget = injectedTargets.size === 0 && results.length === 0;
    try {
      const { result, connection } = await injectTarget(
        runtime,
        target,
        source,
        sourceHash,
        shouldOpen && firstTarget,
        firstTarget ? screenshotPath : null,
        keepAlive,
        supervisor,
        attachExisting,
        startupToken,
        onCodexAppServerNotification,
        onCodexAppServerReady,
        onCodexAppServerUnavailable,
        appPath,
      );
      if (connection) {
        injectedTargets.set(target.id, connection);
        connection.onNativeAdaptersStatus = () => {
          if (connection.nativeAdaptersStatus && [...injectedTargets.values()].find(cdp => !cdp.closed) === connection) {
            emitLauncherEvent("nativeAdaptersStatus", connection.nativeAdaptersStatus);
          }
        };
        void connection.startNativeAdapters?.();
      }
      results.push({ targetId: target.id, title: target.title, url: target.url, ...result });
    } catch (error) {
      lastError = error;
      const targetUrl = new URL(target.url || "app://-/");
      const route = targetUrl.searchParams.get("initialRoute");
      const targetPath = route ? new URL(route, targetUrl).pathname : targetUrl.pathname;
      console.error(`Panel window ${target.id} (${JSON.stringify(target.title || "")}, ${targetPath}) is not ready: ${error.message}`);
    }
  }
  const primary = [...injectedTargets.values()].find(cdp => !cdp.closed);
  if (previousPrimary && previousPrimary !== primary) primary?.onNativeAdaptersStatus?.();
  if (lastError && injectedTargets.size === 0 && results.length === 0) throw lastError;
  return results;
}

async function currentInjectionSource() {
  const userScript = await readFile(injectionPath, "utf8");
  const providerQuotaFix = await readFile(new URL("./codex-provider-quota.mjs", import.meta.url), "utf8");
  const providerUltrafast = await readFile(new URL("./codex-provider-ultrafast.mjs", import.meta.url), "utf8");
  const dotEntry = await readFile(new URL("./codex-dot-entry.mjs", import.meta.url), "utf8");
  const threadTabs = await readFile(new URL("./codex-thread-tabs.mjs", import.meta.url), "utf8");
  const rspack = await Promise.all(["codex-rspack.mjs", "codex-rspack-source.mjs", "codex-rspack-worker.mjs", "codex-source-ast.mjs", "codex-update.mjs", "codex-rspack-quota.mjs", "codex-rspack-tabs.mjs", "codex-rspack-capabilities.mjs", "codex-rspack-pets.mjs", "codex-repository-branch-prefix.mjs", "codex-settings-presentation.mjs", "codex-rspack-terminal.mjs", "codex-terminal-runtime.mjs", "pet-animations.mjs"]
    .map(file => readFile(new URL(file, import.meta.url), "utf8")));
  const lumi = await Promise.all(["pet.json", "spritesheet.webp", "animation.json", "hover.webp", "dance.m4a"]
    .map(async file => createHash("sha256").update(await readFile(path.join(projectRoot, "inject/pets/lumi", file))).digest("hex")));
  const sourceHash = createHash("sha256").update(JSON.stringify({
    userScript,
    providerQuotaFix,
    providerUltrafast,
    dotEntry,
    threadTabs,
    rspack,
    lumi,
  })).digest("hex");
  const runtimeSource = `window.__CODEX_PANEL_MANAGED_ORIGIN__ = ${JSON.stringify(panelOrigin)};
window.__CODEX_PANEL_HOST_CAPABILITY__ = ${JSON.stringify(hostCapability)};
window.__CODEX_PANEL_URL__ = ${JSON.stringify(panelPageUrl)};
window.__CODEX_PANEL_PRIVATE_FRAME__ = ${JSON.stringify(privatePanelMode)};
${userScript}`;
  return {
    sourceHash,
    source: `window[${JSON.stringify(injectionSourceHashName)}] = ${JSON.stringify(sourceHash)};
${runtimeSource}`,
  };
}

async function resolveRunnableCodexExecutable(appPath) {
  const executable = resolveCodexExecutable({ appPath });
  if (process.platform !== "win32" || !executable.toLowerCase().includes("\\windowsapps\\")) {
    return executable;
  }

  const sourceDirectory = path.dirname(executable);
  const cacheDirectory = path.join(panelDataDirectory, "codex-runtime");
  const cachedExecutable = path.join(cacheDirectory, "codex.exe");
  await mkdir(cacheDirectory, { recursive: true });
  for (const filename of [
    "codex.exe",
    "codex-code-mode-host.exe",
    "codex-command-runner.exe",
    "codex-windows-sandbox-setup.exe",
  ]) {
    const sourcePath = path.join(sourceDirectory, filename);
    const cachedPath = path.join(cacheDirectory, filename);
    const source = await stat(sourcePath);
    try {
      const cached = await stat(cachedPath);
      if (cached.size === source.size && cached.mtimeMs === source.mtimeMs) {
        continue;
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }

    await pipeline(createReadStream(sourcePath), createWriteStream(cachedPath));
    await utimes(cachedPath, source.atime, source.mtime);
  }
  return cachedExecutable;
}

function emitLauncherEvent(event, details = {}) {
  console.log(JSON.stringify({ launcherEvent: event, ...details }));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.cdpPipe && options.launch && options.attachExisting) {
    options.port = await discoverCodexPort(options.port) ?? options.port;
  }
  let cdpVersionUrl = `http://127.0.0.1:${options.port}/json/version`;

  if (options.stopManaged) {
    if (!panelRuntimeFile) throw new Error("--stop-managed requires CODEX_PANEL_RUNTIME_FILE");
    const result = await stopManagedInjector({
      runtimeFile: panelRuntimeFile,
      ownership: { nodePath: process.execPath, injectorPath },
    });
    console.log(JSON.stringify(result));
    return;
  }

  if (options.controlAction) {
    if (!panelRuntimeFile) throw new Error("--control requires CODEX_PANEL_RUNTIME_FILE");
    const result = await sendInjectorControlRequest({
      runtimeFile: panelRuntimeFile,
      startupToken: options.startupToken,
      action: options.controlAction,
      ownership: { nodePath: process.execPath, injectorPath },
    });
    console.log(JSON.stringify(result));
    return;
  }

  if (options.stopResidents) {
    const ports = options.portExplicit ? [options.port] : codexDebuggingPorts(options.port);
    const stoppedPids = [];
    for (const port of ports) {
      stoppedPids.push(...await stopResidentInjectors(
        residentInjectorPids(port),
        (pid) => stopResidentInjector(pid, port),
      ));
    }
    console.log(JSON.stringify({ stoppedPids }, null, 2));
    return;
  }

  if (options.discoverPort) {
    const port = await discoverCodexPort(options.port);
    if (!port) throw new Error("No debuggable Codex window found");
    console.log(JSON.stringify({ port }));
    return;
  }

  if (options.status) {
    if (!options.startupToken) throw new Error("--status requires --startup-token");
    const { sourceHash } = await currentInjectionSource();
    const readiness = await inspectInjectionReadiness(
      options.port,
      sourceHash,
      options.startupToken,
    );
    if (!readiness.ready) throw new Error("Panel renderer injection is not ready");
    console.log(JSON.stringify(readiness));
    return;
  }

  if (options.openExisting) {
    if (!options.startupToken) throw new Error("--open-existing requires --startup-token");
    const { sourceHash } = await currentInjectionSource();
    const opened = await openResidentPanel(options.port, sourceHash, options.startupToken);
    if (!opened) throw new Error("Managed Panel renderer is not ready to open");
    console.log(JSON.stringify({ opened: true, port: options.port }));
    return;
  }

  if (options.daemon) {
    let port = options.port;
    if (!options.portExplicit) {
      const activePort = await discoverCodexPort(options.port);
      if (!activePort) throw new Error("No debuggable Codex window found");
      port = activePort;
    }
    console.log(JSON.stringify({ launcher: startResidentInjector(port, options.open), port }, null, 2));
    return;
  }

  if (options.refresh || options.refreshIfRunning) {
    const ports = options.portExplicit
      ? [options.port]
      : codexDebuggingPorts(options.port);
    const refreshed = [];
    for (const port of ports) {
      if (!(await isReachable(`http://127.0.0.1:${port}/json/version`))) continue;
      if (options.refreshIfRunning) await restartResidentInjectorForRefresh(port);
      const results = await refreshPanelFrames(port);
      refreshed.push(...results.map((result) => ({ port, ...result })));
    }
    if (refreshed.length === 0) {
      if (options.refreshIfRunning) {
        console.log(JSON.stringify({ refreshed: [], skipped: "No debuggable Codex window is running" }));
        return;
      }
      throw new Error(`No debuggable Codex window found on ports: ${ports.join(", ")}`);
    }
    console.log(JSON.stringify({ refreshed }, null, 2));
    return;
  }

  const executablePath = options.appExecutable
    ? validatedCodexExecutablePath(options.appExecutable)
    : codexExecutablePath(options.appPath);
  process.env.CODEX_EXECUTABLE = await resolveRunnableCodexExecutable(options.appPath);
  const codexUpdateDownload = createCodexUpdateDownload({ appPath: options.appPath, dataDirectory: panelDataDirectory,
    getPlanType: async () => {
      const connection = [...injectedTargets.values()].find(cdp => !cdp.closed);
      if (!connection) throw new Error("请先通过 Panel 连接 Codex");
      const result = await requestCodexAppServerViaCdp(connection, "local", "account/read", { refreshToken: false });
      return result?.account?.planType ?? "unknown";
    },
  });
  if (process.platform === "darwin") await codexUpdateDownload.restore();
  const ultrafastCatalog = createUltrafastCatalogAdapter({
    executable: process.env.CODEX_EXECUTABLE,
    dataDirectory: panelDataDirectory,
    preferencesFile: panelEnvironment("PREFERENCES_FILE"),
  });
  prepareUltrafastCatalog = async scope => ({ catalogPath: await ultrafastCatalog.prepare(scope) });

  let codexProcess = null;
  let cdpRuntime = null;
  let controlServer = null;
  let openControl = null;
  let openSignalHandler = null;
  let preferencesWatcher = null;
  let sharedSessionGateway = null;
  let sharedSessionSync = Promise.resolve();
  const sharedConversationConnections = new Map();
  let stopHostHeartbeats = null;
  const injectedTargets = new Map();
  const avatarConnections = new Map();
  const remoteCodexConnections = new Map();
  const routableCodexConnections = new Set();
  const codexRendererWaiters = new Set();
  const waitForCodexRenderer = () => new Promise((resolve) => {
    codexRendererWaiters.add(resolve);
  });
  const wakeCodexRendererRequests = () => {
    for (const resolve of codexRendererWaiters) resolve();
    codexRendererWaiters.clear();
  };
  const resetSharedSessionGateway = () => {
    const gateway = sharedSessionGateway;
    sharedSessionGateway = null;
    sharedSessionSync = sharedSessionSync.catch(() => {}).then(() => gateway?.close())
      .catch(error => console.error(`Panel 共享会话断开失败：${error.message}`));
  };
  const registerRoutableCodexConnection = (connection) => {
    if (!routableCodexConnections.has(connection)) {
      connection.on("Runtime.executionContextsCleared", () => {
        if ([...sharedConversationConnections.values()].includes(connection)) resetSharedSessionGateway();
      });
    }
    routableCodexConnections.add(connection);
    wakeCodexRendererRequests();
  };
  const unregisterRoutableCodexConnection = (connection) => {
    routableCodexConnections.delete(connection);
    if ([...sharedConversationConnections.values()].includes(connection)) {
      // 页面重载会销毁原生租约；关闭旧 CLI 连接，让重连重新建立订阅。
      resetSharedSessionGateway();
    }
    for (const [hostId, current] of remoteCodexConnections) {
      if (current === connection) remoteCodexConnections.delete(hostId);
    }
  };
  let panelChild = null;
  let idleAfterNormalExit = false;
  let openRequestGeneration = options.open ? 1 : 0;
  let openedRequestGeneration = 0;
  let openRequestInFlight = null;
  const hasOpenPending = () => openedRequestGeneration < openRequestGeneration;
  let stopping = false;
  let wakeStop;
  const stopRequested = new Promise((resolve) => {
    wakeStop = resolve;
  });
  const requestStop = () => {
    if (stopping) return;
    stopping = true;
    wakeCodexRendererRequests();
    wakeStop();
  };
  if (options.watch) {
    process.once("SIGINT", requestStop);
    process.once("SIGTERM", requestStop);
  }
  const detached = !options.watch;
  const codexConnectionForHost = async (hostId) => {
    while (!stopping) {
      for (const connection of routableCodexConnections) {
        if (connection.closed) routableCodexConnections.delete(connection);
      }
      const current = remoteCodexConnections.get(hostId);
      if (current && routableCodexConnections.has(current)) {
        return current;
      }
      const connection = routableCodexConnections.values().next().value;
      if (connection) {
        remoteCodexConnections.set(hostId, connection);
        return connection;
      }
      await waitForCodexRenderer();
    }
    throw new Error("Codex renderer stopped before the remote request was sent");
  };
  const handleCodexAppServerRequest = async (message) => {
    if (
      typeof message.requestId !== "string"
      || typeof message.hostId !== "string"
      || typeof message.method !== "string"
    ) throw new Error("Invalid Codex host request");
    const connection = await codexConnectionForHost(message.hostId);
    return requestCodexAppServerViaCdp(
      connection,
      message.hostId,
      message.method,
      message.params,
    );
  };
  const syncSharedSessionGateway = () => {
    sharedSessionSync = sharedSessionSync.catch(() => {}).then(async () => {
      let enabled = panelEnvironment("SHARED_SESSION_BACKEND") === "1";
      const preferencesFile = panelEnvironment("PREFERENCES_FILE");
      if (preferencesFile) {
        const preferences = JSON.parse(await readFile(preferencesFile, "utf8"));
        enabled = preferences.sharedSessionBackend === true;
      }
      if (stopping || !enabled) {
        await sharedSessionGateway?.close();
        sharedSessionGateway = null;
        return;
      }
      if (sharedSessionGateway) return;
      sharedSessionGateway = await startSharedSessionGateway({
        dataDirectory: panelDataDirectory,
        executable: process.env.CODEX_EXECUTABLE,
        request: async (method, params) => requestCodexAppServerViaCdp(
          await codexConnectionForHost("local"), "local", method, params,
        ),
        initializeResult: async () => {
          const cdp = await codexConnectionForHost("local");
          const response = await cdp.send("Runtime.evaluate", {
            expression: `(async () => (${readSharedSessionInitialization})(await (${findCodexRspackRequire})()))()`,
            awaitPromise: true, returnByValue: true,
          });
          if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? "无法读取 Codex 原生连接信息");
          return response.result.value;
        },
        retainThread: async threadId => {
          const cdp = await codexConnectionForHost("local");
          const response = await cdp.send("Runtime.evaluate", {
            expression: `(async () => (${retainSharedConversation})(await (${findCodexRspackRequire})(),${JSON.stringify(threadId)},true))()`,
            awaitPromise: true, returnByValue: true,
          });
          if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? "无法保留共享会话");
          sharedConversationConnections.set(threadId, cdp);
        },
        releaseThread: async threadId => {
          const cdp = sharedConversationConnections.get(threadId);
          sharedConversationConnections.delete(threadId);
          if (!cdp || cdp.closed) return;
          await cdp.send("Runtime.evaluate", {
            expression: `(${retainSharedConversation})(null,${JSON.stringify(threadId)},false)`,
            awaitPromise: true, returnByValue: true,
          });
        },
      });
    });
    return sharedSessionSync;
  };
  const forwardCodexAppServerNotification = (cdp, notification) => {
    if (remoteCodexConnections.get(notification.hostId) !== cdp) return;
    if (notification.hostId === "local") sharedSessionGateway?.publish(notification);
    if (!panelChild?.connected) return;
    panelChild.send({
      type: "panel:codex-app-server-notification",
      hostId: notification.hostId,
      method: notification.method,
      params: notification.params,
    });
  };
  const supervisor = createPanelSupervisor({
    detached,
    isReachable: isPanelReachable,
    waitUntilReachable: waitUntilPanelReachable,
    start: () => {
      const child = startPanel({
        detached,
        onCodexAppServerRequest: handleCodexAppServerRequest,
      });
      panelChild = child;
      child.once("exit", () => {
        if (panelChild === child) panelChild = null;
      });
      return child;
    },
    onProcessError: (error) => {
      console.error(`Panel process error: ${error.message}`);
    },
    onUnexpectedExit: (code, signal) => {
      console.error(`Panel exited (${signal || code}); it will be restarted automatically.`);
    },
  });

  let cleanupPromise = null;
  const cleanup = () => {
    if (cleanupPromise) return cleanupPromise;
    cleanupPromise = (async () => {
      preferencesWatcher?.close();
      await sharedSessionSync.catch(() => {});
      await sharedSessionGateway?.close();
      await ultrafastCatalog.close();
      stopHostHeartbeats?.();
      injectedTargets.forEach((connection) => {
        unregisterRoutableCodexConnection(connection);
        unregisterQuotaPolicyCdp(connection);
        connection.close();
      });
      injectedTargets.clear();
      avatarConnections.forEach(connection => connection.close());
      avatarConnections.clear();
      cdpRuntime?.close();
      cdpRuntime = null;
      const launchedCodex = codexProcess;
      codexProcess = null;
      launchedCodex?.unref?.();
      await closeInjectorControlServer(controlServer);
      controlServer = null;
      await supervisor.stop();
      if (panelRuntimeFile && options.startupToken) {
        await removeInjectorRuntime(panelRuntimeFile, {
          pid: process.pid,
          startupToken: options.startupToken,
        });
      }
    })();
    return cleanupPromise;
  };
  try {
    if (options.watch) await ultrafastCatalog.sync().catch(error => {
      console.error(`Panel Ultrafast catalog unavailable: ${error.message}`);
    });
    let cdpReachable = false;
    if (!options.cdpPipe) {
      cdpReachable = await isReachable(cdpVersionUrl);
      if (!cdpReachable && options.watch && !options.launch) {
        await waitUntilReachable(cdpVersionUrl, 60_000);
        cdpReachable = true;
      }
      if (!cdpReachable && !options.launch) {
        throw new Error(`Codex CDP is not listening on 127.0.0.1:${options.port}`);
      }
    }

    await assertPanelServiceModeAvailable();
    await supervisor.ensure({ force: true });

    const { source, sourceHash } = await currentInjectionSource();
    let avatarSync;
    const syncAvatarWindows = keepAlive => {
      if (avatarSync) return avatarSync;
      avatarSync = (async () => {
        if (!cdpRuntime) return;
        // Avoid two simultaneous archive/AST builds on the first connection.
        await Promise.all([...injectedTargets.values()].map(connection => connection.nativeAdaptersTask).filter(Boolean));
        if (stopping || !cdpRuntime) return;
        try {
          const runtime = cdpRuntime;
          const results = await injectAvatarTargets(runtime, sourceHash, avatarConnections, options.appPath, keepAlive, () => !stopping && cdpRuntime === runtime);
          if (results.length > 0) console.log(JSON.stringify({ petsInjected: results }, null, 2));
        } catch (error) {
          console.error(`Pet avatar discovery failed: ${error.message}`);
        }
        try {
          await syncPetAnimations(panelDataDirectory, [...injectedTargets.values(), ...avatarConnections.values()]);
        } catch (error) {
          console.error(`Pet animation configuration is unavailable: ${error.message}`);
        }
      })().finally(() => { avatarSync = null; });
      return avatarSync;
    };
    let lastThreadTabsStatus = "";
    const publishThreadTabsStatus = async () => {
      // 只报告已成功挂载的主窗口；未挂载的 Spotlight 等窗口不能掩盖主窗口失败。
      const connection = [...injectedTargets.values()].find(cdp => !cdp.closed);
      let phase = connection?.threadTabsPhase ?? "waiting";
      let message = connection?.threadTabsError ?? "等待 Codex 连接";
      if (connection) {
        connection.onThreadTabsStatus = publishThreadTabsStatus;
        if (phase === "prepared" || phase === "ready") {
          try {
            const result = await connection.send("Runtime.evaluate", {
              expression: "globalThis.__codexPanelThreadTabsReady__===true", returnByValue: true,
            });
            if (connection.threadTabsPhase !== phase) return;
            phase = result.result?.value === true ? "ready" : "prepared";
            connection.threadTabsPhase = phase;
          } catch { phase = "waiting"; }
        }
        if (phase === "ready") message = "标签页和分栏菜单已加载";
        else if (phase === "prepared") message = "菜单已准备，等待页面加载";
        else if (phase === "loading") message = "正在加载会话菜单";
        else if (phase === "failed") message = `${message || "加载失败"}${connection.retryThreadTabs ? "；将自动重试" : "；可手动重试"}`;
      }
      const serialized = JSON.stringify({ phase, message });
      if (serialized !== lastThreadTabsStatus) {
        lastThreadTabsStatus = serialized;
        emitLauncherEvent("threadTabsStatus", { phase, message });
      }
    };
    const requestThreadTabsRetry = () => {
      const connection = [...injectedTargets.values()].find(cdp => !cdp.closed);
      if (!connection?.prepareThreadTabs) throw Error("请先连接 Codex 主窗口");
      if (connection.threadTabsPhase === "loading") return { queued: true };
      connection.threadTabsRetries = 0;
      connection.threadTabsRetryAt = 0;
      connection.retryThreadTabs = connection.prepareThreadTabs;
      connection.threadTabsPhase = "loading";
      connection.threadTabsError = "";
      void publishThreadTabsStatus();
      return { queued: true };
    };
    const applyingNativeAdapters = () => [...injectedTargets.values()].some(connection => !connection.closed && connection.nativeAdaptersApplying === true);
    const publishManagedStatus = async () => {
      let status = { ready: false, pageVisible: false, applyingNativeAdapters: applyingNativeAdapters() };
      if (cdpRuntime) {
        try {
          const readiness = await inspectRuntimeInjectionReadiness(
            cdpRuntime,
            sourceHash,
            options.startupToken,
          );
          status = {
            ready: readiness.ready === true,
            pageVisible: readiness.ready === true && readiness.status?.pageVisible === true,
            applyingNativeAdapters: applyingNativeAdapters(),
          };
        } catch (_) {}
      }
      if (!status.ready) lastThreadTabsStatus = "";
      await publishThreadTabsStatus();
      emitLauncherEvent("managedStatus", { panelManagedStatus: status });
      return status;
    };
    const foregroundManagedCodex = () => {
      // 只唤醒本次启动记录的窗口，不猜测其他 Codex 实例的进程。
      if (process.platform !== "win32" || !codexProcess?.pid) return;
      try {
        activateWindowsCodexWindow(codexProcess.pid, withoutPanelLauncherEnvironment(process.env));
      } catch (error) {
        console.error(`Unable to foreground managed Codex: ${error.message}`);
      }
    };
    const requestPanelOpen = () => {
      if (openRequestInFlight) return openRequestInFlight;
      const generation = openRequestGeneration;
      openRequestInFlight = (async () => {
        if (generation <= openedRequestGeneration || !cdpRuntime) return false;
        const opened = await openRuntimePanel(
          cdpRuntime,
          sourceHash,
          options.startupToken,
          forwardCodexAppServerNotification,
          registerRoutableCodexConnection,
          unregisterRoutableCodexConnection,
        );
        if (!opened) return false;
        foregroundManagedCodex();
        openedRequestGeneration = Math.max(openedRequestGeneration, generation);
        emitLauncherEvent("panelOpened", { openPanelSignalOpened: true });
        await publishManagedStatus();
        return true;
      })().catch((error) => {
        console.error(`Waiting to open Panel: ${error.message}`);
        return false;
      }).finally(() => {
        openRequestInFlight = null;
      });
      return openRequestInFlight;
    };
    if (options.watch && process.platform === "win32") {
      openControl = createInterface({ input: process.stdin, terminal: false });
      openControl.on("line", (line) => {
        const action = line.trim();
        if (action === "open") {
          openRequestGeneration += 1;
          console.log(JSON.stringify({ openPanelSignalQueued: true }));
          void requestPanelOpen();
        } else if (action === "retry-thread-tabs") {
          try { requestThreadTabsRetry(); } catch (error) { emitLauncherEvent("threadTabsStatus", { phase: "failed", message: error.message }); }
        } else if (action === "status") {
          void publishManagedStatus();
        } else if (action === "stop") {
          requestStop();
        }
      });
      emitLauncherEvent("openSignalReady", { openPanelSignalReady: true });
    } else if (options.watch && process.platform === "linux") {
      openSignalHandler = () => {
        openRequestGeneration += 1;
        console.log(JSON.stringify({ openPanelSignalQueued: true }));
        void requestPanelOpen();
      };
      process.on("SIGUSR2", openSignalHandler);
      emitLauncherEvent("openSignalReady", { openPanelSignalReady: true });
    }
    if (panelRuntimeFile && options.startupToken) {
      const controlSocket = injectorControlSocketPath(panelRuntimeFile, options.startupToken);
      controlServer = await startInjectorControlServer({
        controlSocket,
        startupToken: options.startupToken,
        actions: process.platform === "win32" ? ["interrupt-thread", "pet-selection", "use-lumi", "cancel-lumi", "use-pet", "cancel-pet"] : undefined,
        handlers: {
          "codex-update-status": async () => {
            if (process.platform !== "darwin" || options.cdpPipe) throw new Error("安装后由 Panel 重启目前需要 macOS TCP 连接模式");
            const connection = [...injectedTargets.values()].find(cdp => !cdp.closed);
            if (!connection) throw new Error("请先通过 Panel 连接 Codex");
            const native = await readCodexUpdateState(connection);
            const direct = codexUpdateDownload.status();
            return { ready: native.ready || direct?.ready === true,
              codexUpdateNativeReady: native.ready, codexUpdateNativeDownloading: native.downloading,
              codexUpdateStagedBuild: direct?.stagedBuild };
          },
          "check-codex-updates": async () => {
            if (process.platform !== "darwin" || options.cdpPipe) throw new Error("目前需要 macOS TCP 连接模式");
            const connection = [...injectedTargets.values()].find(cdp => !cdp.closed);
            if (!connection) throw new Error("请先通过 Panel 连接 Codex");
            const update = await readCodexUpdateStatus(connection, { force: true, download: codexUpdateDownload });
            return { ready: true, codexUpdateReady: update.ready, codexUpdateAvailable: update.available, codexUpdateDownloading: update.downloading, codexUpdatePhase: update.phase ?? "", codexUpdateMessage: update.message, codexUpdateChecking: update.checking, codexUpdateVersions: update.versions };
          },
          "download-codex-update": async ({ targetBuild }) => {
            if (process.platform !== "darwin" || options.cdpPipe) throw new Error("目前需要 macOS TCP 连接模式");
            const connection = [...injectedTargets.values()].find(cdp => !cdp.closed);
            if (!connection) throw new Error("请先通过 Panel 连接 Codex");
            const update = await downloadCodexUpdate(connection, codexUpdateDownload, targetBuild);
            return { ready: true, codexUpdateReady: update.ready, codexUpdateAvailable: update.available, codexUpdateDownloading: update.downloading, codexUpdatePhase: update.phase ?? "", codexUpdateMessage: update.message, codexUpdateChecking: update.checking, codexUpdateVersions: update.versions };
          },
          ...Object.fromEntries(["pause", "resume", "cancel"].map(action => [`${action}-codex-update`, async () => {
            if (process.platform !== "darwin" || options.cdpPipe) throw new Error("目前需要 macOS TCP 连接模式");
            let update = codexUpdateDownload[action]();
            if (!update) throw new Error("当前没有可操作的 Codex 下载");
            if (update.phase === "cancelled") {
              const connection = [...injectedTargets.values()].find(cdp => !cdp.closed);
              if (connection) update = await readCodexUpdateStatus(connection, { download: codexUpdateDownload });
            }
            return { ready: true, codexUpdateReady: update.ready, codexUpdateAvailable: update.available,
              codexUpdateDownloading: update.downloading, codexUpdatePhase: update.phase ?? "",
              codexUpdateMessage: update.message, codexUpdateChecking: update.checking, codexUpdateVersions: update.versions };
          }])),
          "retry-thread-tabs": async () => requestThreadTabsRetry(),
          status: async () => {
            if (!cdpRuntime) throw new Error("Panel renderer injection is waiting for Codex");
            let readiness;
            try {
              readiness = await inspectRuntimeInjectionReadiness(cdpRuntime, sourceHash, options.startupToken);
            } catch (error) {
              if (applyingNativeAdapters()) return { ready: false, applyingNativeAdapters: true };
              throw error;
            }
            const applying = applyingNativeAdapters();
            if (!readiness.ready && !applying) { lastThreadTabsStatus = ""; throw new Error("Panel renderer injection is not ready"); }
            if (!readiness.ready) return { ...readiness, applyingNativeAdapters: true };
            let codexUpdateReady = false;
            let codexUpdateAvailable = false;
            let codexUpdateDownloading = false;
            let codexUpdatePhase = "";
            let codexUpdateChecking = false;
            let codexUpdateVersions = [];
            let codexUpdateMessage = "暂时无法读取更新状态";
            if (process.platform === "darwin" && !options.cdpPipe) {
              const connection = [...injectedTargets.values()].find(cdp => !cdp.closed);
              if (connection && (!connection.nativeAdaptersTask || connection.nativeUpdatePrepared)) {
                try {
                  const update = await readCodexUpdateStatus(connection, { download: codexUpdateDownload });
                  codexUpdateReady = update.ready;
                  codexUpdateAvailable = update.available;
                  codexUpdateDownloading = update.downloading;
                  codexUpdatePhase = update.phase ?? "";
                  codexUpdateMessage = update.message;
                  codexUpdateChecking = update.checking;
                  codexUpdateVersions = update.versions ?? [];
                }
                catch { /* Unknown update state must not offer installation. */ }
              }
            }
            return { ...readiness, applyingNativeAdapters: applyingNativeAdapters(), codexUpdateReady, codexUpdateAvailable, codexUpdateDownloading, codexUpdatePhase, codexUpdateMessage, codexUpdateChecking, codexUpdateVersions };
          },
          open: async () => {
            if (!cdpRuntime) throw new Error("Panel renderer injection is waiting for Codex");
            const opened = await openRuntimePanel(
              cdpRuntime,
              sourceHash,
              options.startupToken,
            );
            if (!opened) throw new Error("Managed Panel renderer is not ready to open");
            const readiness = await inspectRuntimeInjectionReadiness(
              cdpRuntime,
              sourceHash,
              options.startupToken,
            );
            if (!readiness.ready || readiness.status?.pageVisible !== true) {
              throw new Error("Managed Panel renderer did not confirm page visibility");
            }
            return { opened: true, ...readiness };
          },
          ...Object.fromEntries(["pet-selection", "use-lumi", "cancel-lumi", "use-pet", "cancel-pet"].map(action => [action, async (request) => {
            const cdp = [...injectedTargets.values()].find(connection => !connection.closed);
            if (!cdp) throw new Error("请先通过 Panel 连接 Codex");
            let targetPetId;
            if (action === "use-pet" || action === "cancel-pet") {
              targetPetId = request.petId;
              const packs = await readPetAnimations(panelDataDirectory);
              if (!packs.some(pack => pack.petId === targetPetId)) throw new Error("该宠物尚未导入，请刷新宠物列表");
              await syncPetAnimations(panelDataDirectory, [...injectedTargets.values(), ...avatarConnections.values()]);
            }
            const lumiPetIds = action === "cancel-lumi"
              ? (await listPetAnimations(panelDataDirectory)).filter(pet => pet.builtinLumi).map(pet => pet.petId) : [];
            const response = await cdp.send("Runtime.evaluate", {
              expression: `(async () => (${nativePetSelection})(await (${findCodexRspackRequire})(),${JSON.stringify(action)},${JSON.stringify(lumiPetIds)},${JSON.stringify(targetPetId)}))()`,
              awaitPromise: true, returnByValue: true,
            });
            if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? "无法读取宠物选择");
            const petId = response.result?.value?.petId;
            if (petId !== null && typeof petId !== "string") throw new Error("Codex 未返回有效的宠物选择");
            return response.result.value;
          }])),
          "interrupt-thread": async (request) => {
            const threadId = typeof request.threadId === "string" ? request.threadId.trim() : "";
            const codexHostId = typeof request.codexHostId === "string" ? request.codexHostId.trim() : "";
            if (!threadId || threadId.length > 256 || !codexHostId || codexHostId.length > 256) {
              throw new Error("Native Codex thread binding is invalid");
            }
            const cdp = [...injectedTargets.values()].find((connection) => !connection.closed);
            if (!cdp) throw new Error("Panel renderer injection is waiting for Codex");
            return interruptNativeCodexThread(
              { threadId, codexHostId },
              (method, params) => requestCodexAppServerViaCdp(
                cdp,
                codexHostId,
                method,
                params,
                10_000,
              ),
            );
          },
          shutdown: async () => {
            setImmediate(requestStop);
            return { stopping: true };
          },
        },
      });
      await publishInjectorRuntime(panelRuntimeFile, {
        pid: process.pid,
        url: panelBaseUrl,
        controlSocket,
        startupToken: options.startupToken,
        transport: options.cdpPipe ? "pipe" : "tcp",
        ...(!options.cdpPipe ? { port: options.port } : {}),
      });
    }
    emitLauncherEvent("serviceReady", { panelServiceReady: true });

    if (!options.cdpPipe && !cdpReachable && options.launch && codexIsRunning()) {
      console.error(
        "Waiting for Codex: the running app has no debugging port; Panel service remains available.",
      );
      emitLauncherEvent("waitingForCodex", { message: "Codex 已运行，但 Panel 无法连接它的调试端口。请先保存工作，再在 Panel 点击“重启服务”，按提示重启 Codex；以后请从 Codex Panel 启动 Codex。" });
      while (!stopping && codexIsRunning()) {
        await Promise.race([
          new Promise((resolve) => setTimeout(resolve, 500)),
          stopRequested,
        ]);
        if (!stopping) {
          const discoveredPort = await discoverCodexPort(options.port);
          if (discoveredPort !== null) {
            options.port = discoveredPort;
            cdpVersionUrl = `http://127.0.0.1:${options.port}/json/version`;
            break;
          }
          try {
            await supervisor.ensure();
          } catch (error) {
            console.error(`Waiting for Panel service: ${error.message}`);
          }
        }
      }
      if (stopping) return;
      cdpReachable = await isReachable(cdpVersionUrl);
    }

    if (options.cdpPipe) {
      const launchRequestGeneration = openRequestGeneration;
      try {
        const launched = await launchCodexWithPipe(executablePath);
        codexProcess = launched.child;
        cdpRuntime = pipeCdpRuntime(launched.browser);
      } catch (error) {
        if (!options.watch || error?.managedCodexSpawnFailure !== true) throw error;
        openedRequestGeneration = Math.max(
          openedRequestGeneration,
          launchRequestGeneration,
        );
        idleAfterNormalExit = true;
        console.error(`Waiting for Codex launch: ${error.message}`);
        emitLauncherEvent("waitingForCodex");
      }
    } else if (!cdpReachable) {
      codexProcess = launchCodex(executablePath, options.port);
      await waitUntilReachable(cdpVersionUrl, 30_000);
      cdpRuntime = tcpCdpRuntime(options.port);
    } else {
      cdpRuntime = tcpCdpRuntime(options.port);
    }
    if (options.watch) stopHostHeartbeats = startPanelHostHeartbeats(injectedTargets);
    const firstOpenGeneration = openRequestGeneration;
    const shouldOpenFirstTarget = hasOpenPending();
    let firstResults = [];
    try {
      firstResults = await injectAll(
        cdpRuntime,
        source,
        sourceHash,
        shouldOpenFirstTarget,
        options.screenshot,
        injectedTargets,
        options.watch,
        supervisor,
        options.attachExisting,
        options.startupToken,
        forwardCodexAppServerNotification,
        registerRoutableCodexConnection,
        unregisterRoutableCodexConnection,
        options.appPath,
      );
    } catch (error) {
      if (!options.watch) throw error;
      console.error(`Waiting for Codex renderer: ${error.message}`);
      emitLauncherEvent("waitingForCodex", { message: error.message });
    }
    if (firstResults.length > 0) {
      if (shouldOpenFirstTarget) {
        foregroundManagedCodex();
        openedRequestGeneration = Math.max(openedRequestGeneration, firstOpenGeneration);
        emitLauncherEvent("panelOpened", { openPanelSignalOpened: true });
      }
      console.log(JSON.stringify({ injected: firstResults }, null, 2));
      emitLauncherEvent("injected", { panelManagedReady: true });
      await publishManagedStatus();
    }
    void syncAvatarWindows(options.watch);
    if (!options.watch) {
      codexProcess?.unref?.();
      return;
    }

    await syncSharedSessionGateway().catch(error => console.error(`Panel 共享会话启动失败：${error.message}`));
    preferencesWatcher = watchCodexProviderQuotaPreferences(panelEnvironment("PREFERENCES_FILE"), () => {
      void syncSharedSessionGateway().catch(error => console.error(`Panel 共享会话更新失败：${error.message}`));
      void ultrafastCatalog.sync().catch(error => {
        console.error(`Panel Ultrafast catalog update failed: ${error.message}`);
      });
      for (const connection of injectedTargets.values()) {
        void connection.hostBridge?.publishHeartbeat().catch(error => {
          console.error(`Panel preference update failed: ${error.message}`);
        });
      }
      void syncAvatarWindows(true);
    });
    preferencesWatcher?.on("error", error => console.error(`Panel preference watch failed: ${error.message}`));

    while (!stopping) {
      await Promise.race([
        new Promise((resolve) => setTimeout(resolve, 2_000)),
        stopRequested,
      ]);
      if (stopping) break;
      try {
        await syncSharedSessionGateway();
        const service = await supervisor.ensure();
        if (service.restarted && panelRuntimeFile && options.startupToken) {
          await publishInjectorRuntime(panelRuntimeFile, {
            pid: process.pid,
            url: panelBaseUrl,
            controlSocket: injectorControlSocketPath(panelRuntimeFile, options.startupToken),
            startupToken: options.startupToken,
            transport: options.cdpPipe ? "pipe" : "tcp",
            ...(!options.cdpPipe ? { port: options.port } : {}),
          });
        }
      } catch (error) {
        console.error(`Waiting for Panel service: ${error.message}`);
      }
      if (stopping) break;
      if (idleAfterNormalExit) {
        if (!hasOpenPending()) continue;
        const launchRequestGeneration = openRequestGeneration;
        try {
          if (options.cdpPipe) {
            const launched = await launchCodexWithPipe(executablePath);
            codexProcess = launched.child;
            cdpRuntime = pipeCdpRuntime(launched.browser);
          } else {
            codexProcess = launchCodex(executablePath, options.port);
            await waitUntilReachable(cdpVersionUrl, 30_000);
            cdpRuntime = tcpCdpRuntime(options.port);
          }
          idleAfterNormalExit = false;
        } catch (error) {
          if (error?.managedCodexSpawnFailure === true) {
            openedRequestGeneration = Math.max(
              openedRequestGeneration,
              launchRequestGeneration,
            );
          }
          console.error(`Waiting to restart Codex: ${error.message}`);
          continue;
        }
      }
      try {
        if (!options.cdpPipe && options.attachExisting && !(await isReachable(cdpVersionUrl))) {
          const discoveredPort = await discoverCodexPort(options.port);
          if (discoveredPort !== null) {
            for (const connection of injectedTargets.values()) {
              unregisterRoutableCodexConnection(connection);
              unregisterQuotaPolicyCdp(connection);
              connection.close();
            }
            injectedTargets.clear();
            avatarConnections.forEach(connection => connection.close());
            avatarConnections.clear();
            cdpRuntime?.close();
            options.port = discoveredPort;
            cdpVersionUrl = `http://127.0.0.1:${options.port}/json/version`;
            cdpRuntime = tcpCdpRuntime(options.port);
            codexProcess = null;
            console.error(`Reconnected to Codex debugging port ${options.port}`);
            if (panelRuntimeFile && options.startupToken) {
              await publishInjectorRuntime(panelRuntimeFile, {
                pid: process.pid, url: panelBaseUrl,
                controlSocket: injectorControlSocketPath(panelRuntimeFile, options.startupToken),
                startupToken: options.startupToken, transport: "tcp", port: options.port,
              });
            }
          }
        }
        const results = await injectAll(
          cdpRuntime,
          source,
          sourceHash,
          false,
          null,
          injectedTargets,
          true,
          supervisor,
          options.attachExisting,
          options.startupToken,
          forwardCodexAppServerNotification,
          registerRoutableCodexConnection,
          unregisterRoutableCodexConnection,
          options.appPath,
        );
        if (results.length > 0) {
          console.log(JSON.stringify({ injected: results }, null, 2));
          emitLauncherEvent("injected", { panelManagedReady: true });
          await publishManagedStatus();
        }
        await publishThreadTabsStatus();
        if (hasOpenPending() && injectedTargets.size > 0) {
          await requestPanelOpen();
        }
      } catch (error) {
        lastThreadTabsStatus = "";
        if (stopping) break;
        if (options.cdpPipe && !cdpRuntime.isHealthy()) {
          const launchedCodex = codexProcess;
          if (
            launchedCodex
            && launchedCodex.exitCode === null
            && launchedCodex.signalCode === null
          ) {
            await Promise.race([
              new Promise((resolve) => launchedCodex.once("exit", resolve)),
              new Promise((resolve) => setTimeout(resolve, 250)),
            ]);
          }
          if (launchedCodex?.exitCode === 0) {
            injectedTargets.forEach((connection) => {
              unregisterRoutableCodexConnection(connection);
              unregisterQuotaPolicyCdp(connection);
              connection.close();
            });
            injectedTargets.clear();
            avatarConnections.forEach(connection => connection.close());
            avatarConnections.clear();
            cdpRuntime.close();
            cdpRuntime = null;
            codexProcess = null;
            idleAfterNormalExit = true;
            console.error(
              "Waiting for Codex after normal exit; open Codex Panel again to restart it.",
            );
            emitLauncherEvent("waitingForCodex");
            continue;
          }
          throw error;
        }
        const codexExited = launchedCodexExited(codexProcess);
        if (codexExited) {
          injectedTargets.forEach((connection) => {
            unregisterRoutableCodexConnection(connection);
            unregisterQuotaPolicyCdp(connection);
            connection.close();
          });
          injectedTargets.clear();
          avatarConnections.forEach(connection => connection.close());
          avatarConnections.clear();
          cdpRuntime?.close();
          const exitCode = codexProcess.exitCode;
          codexProcess = null;
          if (process.platform === "win32" || exitCode === 0) {
            console.error(
              "Waiting for Codex after normal exit; open Codex Panel again to restart it.",
            );
            emitLauncherEvent("waitingForCodex");
            continue;
          }
          console.error("Codex exited unexpectedly; restarting it for the Panel launcher.");
          const launchRequestGeneration = openRequestGeneration;
          try {
            if (options.cdpPipe) {
              const launched = await launchCodexWithPipe(executablePath);
              codexProcess = launched.child;
              cdpRuntime = pipeCdpRuntime(launched.browser);
            } else {
              codexProcess = launchCodex(executablePath, options.port);
              await waitUntilReachable(cdpVersionUrl, 30_000);
              cdpRuntime = tcpCdpRuntime(options.port);
            }
            if (options.open) openRequestGeneration += 1;
          } catch (restartError) {
            if (restartError?.managedCodexSpawnFailure === true) {
              openedRequestGeneration = Math.max(
                openedRequestGeneration,
                launchRequestGeneration,
              );
              idleAfterNormalExit = true;
            }
            console.error(`Waiting to restart Codex: ${restartError.message}`);
          }
          continue;
        }
        console.error(`Waiting for Codex renderer: ${error.message}`);
        emitLauncherEvent("waitingForCodex", { message: error.message });
      }
      void syncAvatarWindows(true);
    }
  } finally {
    if (options.watch) {
      process.removeListener("SIGINT", requestStop);
      process.removeListener("SIGTERM", requestStop);
      openControl?.close();
      if (openSignalHandler) process.removeListener("SIGUSR2", openSignalHandler);
      await cleanup();
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
