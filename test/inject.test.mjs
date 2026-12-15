import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

import { parsePanelAutomationHostRequest } from "../shared/panel-automation.mjs";

const sourceUrl = new URL("../inject/codex-panel.user.js", import.meta.url);
const source = (await readFile(sourceUrl, "utf8")).replaceAll("\r\n", "\n");
const injectorSource = await readFile(new URL("../scripts/codex-injector.mjs", import.meta.url), "utf8");
const webStyles = await readFile(new URL("../web/src/styles.css", import.meta.url), "utf8");
const webApp = await readFile(new URL("../web/src/App.tsx", import.meta.url), "utf8");
const createThreadSource = source.slice(
  source.indexOf("async function createThreadForTask"),
  source.indexOf("\n  function buildAutomationHostPayload"),
);
const openRemoteThreadSource = webApp.slice(
  webApp.indexOf("async function openRemoteTaskInThread"),
  webApp.indexOf("\n  async function openTaskInThread"),
);
const bindRemoteThreadSource = webApp.slice(
  webApp.indexOf("async function bindPreparedRemoteThread"),
  webApp.indexOf("\n  async function openRemoteTaskInThread"),
);

function hostRequestHarness({ heartbeatDelayMs, bindingWaitTimeoutMs = 100 }) {
  const start = source.indexOf("  function hasLiveHostBinding");
  const end = source.indexOf("\n  function requestHostEnsure", start);
  const functionSource = source.slice(start, end);
  return vm.runInNewContext(`(() => {
    let hostHeartbeatAt = 0;
    let hostRequestSequence = 0;
    const hostRequests = new Map();
    ${functionSource}
    return async () => {
      if (heartbeatDelayMs !== null) {
        window.setTimeout(() => { hostHeartbeatAt = Date.now(); }, heartbeatDelayMs);
      }
      const response = requestHost("prefill-task-composer", { instruction: "Plan" }, 100);
      const responder = window.setInterval(() => {
        const pending = hostRequests.entries().next().value;
        if (!pending) return;
        const [id, request] = pending;
        hostRequests.delete(id);
        request.resolve({ ok: true });
      }, 1);
      try {
        return await response;
      } finally {
        window.clearInterval(responder);
      }
    };
  })()`, {
    heartbeatDelayMs,
    HOST_CAPABILITY: "capability",
    HOST_HEARTBEAT_MAX_AGE_MS: 8_000,
    HOST_BINDING_READY_TIMEOUT_MS: bindingWaitTimeoutMs,
    HOST_REQUEST_TIMEOUT_MS: 100,
    HOST_REQUEST_MESSAGE: "host-request",
    window: {
      location: { origin: "app://-" },
      postMessage: () => {},
      setInterval,
      clearInterval,
      setTimeout,
      clearTimeout,
    },
  });
}

function loadLatestAiChatHandoff() {
  const start = webApp.indexOf("function latestAiChatHandoff");
  const end = webApp.indexOf("\nfunction issueThreadInstruction", start);
  const functionSource = webApp.slice(start, end)
    .replace(/comments: Comment\[\]/, "comments")
    .replace(/text: \(chinese: string, english: string\) => string/, "text")
    .replace(/\): string \| null/, ")");
  return new Function(
    "AI_CHAT_HANDOFF_COMMENT_MARKER",
    "NATIVE_HANDOFF_CONTEXT_LIMIT",
    `${functionSource}\nreturn latestAiChatHandoff;`,
  )("<!-- codex-panel:ai-chat-handoff:v1 -->", 12_000);
}

function loadIssueThreadInstruction() {
  const start = webApp.indexOf("function issueThreadInstruction");
  const end = webApp.indexOf("\ninterface LocalRealtimeSyncProps", start);
  const functionSource = webApp.slice(start, end)
    .replace(/task: Task/, "task")
    .replace(/handoff: string \| null/, "handoff")
    .replace(/text: \(chinese: string, english: string\) => string/, "text")
    .replace(/\): string/, ")");
  return new Function(`${functionSource}\nreturn issueThreadInstruction;`)();
}

function loadRemoteTaskInstruction() {
  const start = webApp.indexOf("function remoteTaskInstruction");
  const end = webApp.indexOf("\n  function updateTaskFromRemoteThread", start);
  const functionSource = webApp.slice(start, end)
    .replace(/task: Task/, "task")
    .replace(/comments: Comment\[\]/, "comments")
    .replace(/text: \(chinese: string, english: string\) => string/, "text");
  return new Function(`${functionSource}\nreturn remoteTaskInstruction;`)();
}

function pendingThreadAssociationHarness({ pending, threadId, projectMatches = true }) {
  const start = source.indexOf("async function publishPendingThreadAssociation");
  const end = source.indexOf("\n  function dispatchHostMessage", start);
  const functionSource = source.slice(start, end);
  return vm.runInNewContext(`(() => {
    let pendingThreadAssociation = initialPending;
    const pendingThreadCreation = null;
    let lastNativeThreadId = "";
    const messages = [];
    const hostRequests = [];
    function setPendingThreadAssociation(value) {
      pendingThreadAssociation = value;
    }
    ${functionSource}
    return {
      run: async () => {
        await publishPendingThreadAssociation();
        return { pendingThreadAssociation, lastNativeThreadId, messages, hostRequests };
      },
    };
  })()`, {
    initialPending: pending,
    isTrustedPanelOrigin: () => true,
    normalizeThreadId: (value) => String(value || "").replace(/^(?:local|cloud):/i, ""),
    threadIdFromLocation: () => threadId,
    findThreadRowInProject: () => projectMatches ? {} : null,
    requestHost: async (action, payload) => {
      pending.hostRequests?.push([action, payload]);
      return { confirmed: true };
    },
    postToFrame: (message) => pending.messages?.push(message),
    TASK_CONVERSATION_REQUEST_TIMEOUT_MS: 75_000,
  });
}

function loadMarkPendingThreadAssociationSubmitted() {
  const start = source.indexOf("function markPendingThreadAssociationSubmitted");
  const end = source.indexOf("\n  async function publishPendingThreadAssociation", start);
  const functionSource = source.slice(start, end);
  return (pending, event) => vm.runInNewContext(`(() => {
    let pendingThreadAssociation = pending;
    let nativeComposerSubmitSequence = 0;
    ${functionSource}
    markPendingThreadAssociationSubmitted(event);
    return pendingThreadAssociation;
  })()`, {
    pending,
    event,
    normalizedLabel: (value) => String(value || "").trim().toLowerCase(),
    SEND_LABELS: ["send", "发送", "傳送"],
    persistPendingThreadAssociation: () => {},
  });
}

function nativeControl({ textContent, left = 0, style = {}, onClick = () => {} }) {
  const rect = { left, top: 0, width: 120, height: 32 };
  return {
    attributes: {},
    click: onClick,
    contains(candidate) {
      return candidate === this;
    },
    getAttribute(name) {
      return this.attributes[name] ?? null;
    },
    getBoundingClientRect: () => rect,
    hitAt: (x, y) => x >= rect.left && x <= rect.left + rect.width
      && y >= rect.top && y <= rect.top + rect.height,
    style: {
      display: "block",
      opacity: "1",
      pointerEvents: "auto",
      visibility: "visible",
      ...style,
    },
    textContent,
  };
}

function selectNativeWorktreeHarness({ triggers, item, now, useWorktree = true }) {
  const helperStart = source.indexOf("function isInteractiveElement");
  const helperEnd = source.indexOf("\n  function normalizeThreadId", helperStart);
  const selectStart = source.indexOf("async function selectNativeWorktree");
  const selectEnd = source.indexOf("\n  async function createThreadForTask", selectStart);
  for (const trigger of triggers) trigger.attributes["data-composer-navigation-target"] = "run-location";
  const elements = [...triggers, item].filter(Boolean);
  const document = {
    elementFromPoint: (x, y) => elements.find((element) => (
      element.style.pointerEvents !== "none"
      && Number.parseFloat(element.style.opacity) > 0
      && element.hitAt(x, y)
    )) ?? null,
    querySelectorAll: (selector) => selector === '[role="menuitem"]'
      ? (item ? [item] : [])
      : triggers,
  };
  return vm.runInNewContext(`(async () => {
    ${source.slice(helperStart, helperEnd)}
    ${source.slice(selectStart, selectEnd)}
    await selectNativeWorktree(${useWorktree});
  })()`, {
    Date: { now },
    document,
    NATIVE_WORKTREE_LABELS: ["新建本地工作树", "新增本機工作樹", "new local worktree"],
    normalizedLabel: (value) => String(value || "").trim().toLowerCase(),
    window: {
      getComputedStyle: (element) => element.style,
      setTimeout: (resolve) => resolve(),
    },
  });
}

test("injection is an idempotent IIFE guarded by its current source hash", () => {
  assert.match(source, /^\(\(\) => \{/);
  assert.match(source, /const VERSION = "0\.6\.13"/);
  assert.match(source, /const SOURCE_HASH = window\.__CODEX_PANEL_SOURCE_HASH__/);
  assert.match(source, /const SENTINEL_KEY = "__codexPanelInjection__"/);
  assert.match(source, /previous\?\.sourceHash === SOURCE_HASH/);
  assert.match(source, /previous\.refresh\(\);\s*return;/);
  assert.match(source, /sourceHash: SOURCE_HASH/);
  assert.match(source, /window\[SENTINEL_KEY\] = api/);
});

test("embedded page supports ordinary loopback and authenticated opaque modes", () => {
  assert.match(source, /http:\/\/127\.0\.0\.1:47823\/\?host=codex/);
  assert.match(source, /window\.__CODEX_PANEL_URL__/);
  assert.match(source, /window\.__CODEX_TASKBOARD_URL__/);
  assert.match(source, /nextFrame\.name = frameName/);
  assert.match(source, /nextFrame\.src = "about:blank"/);
  assert.match(source, /requestHost\("load-frame", \{ frameName, frameCapability: capability \}\)/);
  assert.match(source, /frameCapability = privateFrame \? crypto\.randomUUID\(\) : ""/);
  assert.match(source, /nextFrame\.setAttribute\("sandbox", "allow-scripts/);
  assert.match(source, /panelOrigin = panelUrl\.origin/);
  assert.match(source, /frameOrigin = privateFrame \? "null" : panelUrl\.origin/);
  assert.match(source, /nextFrame\.src = panelUrl\.href/);
  assert.doesNotMatch(source, /allow-same-origin/);
});

test("entry clones the native Explore rail button and the page covers the complete Codex workspace", () => {
  assert.match(source, /const EXPLORE_LABELS = \["探索", "explore"\]/);
  assert.match(source, /document\.querySelectorAll\("nav\[data-app-navigation-rail\]"\)/);
  assert.match(source, /button\.getAttribute\(OWNED_ATTRIBUTE\) !== "true"/);

  assert.match(source, /const button = reference\.cloneNode\(true\)/);
  assert.match(source, /reference\.before\(entry\)/);
  assert.match(source, /viewport\.querySelector\("\[data-app-shell-main-pane\], \.app-shell-main-content-frame"\)/);
  assert.match(source, /const workspace = viewport\?\.closest\("\[data-app-shell-workspace-row\]"\)/);
  assert.match(source, /surface\.appendChild\(page\)/);
  assert.match(source, /#\$\{PAGE_ID\} \{[\s\S]*?top: var\(--app-shell-titlebar-height, 0px\);/);
  assert.doesNotMatch(source, /--codex-panel-top-offset/);
  assert.match(source, /child\.setAttribute\(HIDDEN_ATTRIBUTE, "true"\)/);
  assert.match(source, /page\.hidden = false/);
  assert.doesNotMatch(source, /codex-panel-overlay/);
  assert.doesNotMatch(source, /codex-panel-toolbar/);
  assert.doesNotMatch(source, /aria-modal/);
});

test("entry recognizes the Explore rail labels", () => {
  const normalizedLabelSource = source.slice(
    source.indexOf("function normalizedLabel"),
    source.indexOf("\n\n  function normalizeThreadId"),
  );
  const referenceSource = source.slice(
    source.indexOf("function buttonMatches"),
    source.indexOf("\n\n  function replaceEntryIcon"),
  );
  let currentButtons;
  const rail = {
    closest: () => null, getBoundingClientRect: () => ({height: 30}),
    querySelectorAll: (selector) => selector.startsWith("button") ? currentButtons : [],
  };
  const findReferenceButton = vm.runInNewContext(`(() => {
    const EXPLORE_LABELS = ["探索", "explore"];
    const OWNED_ATTRIBUTE = "data-codex-panel-owned";
    ${normalizedLabelSource}
    ${referenceSource}
    return findReferenceButton;
  })()`, {
    document: { querySelector: () => rail, querySelectorAll: selector => selector === "nav[data-app-navigation-rail]" ? [rail] : [] },
  });

  for (const textContent of ["探索", "Explore"]) {
    const currentButton = {
      querySelector: (selector) => selector === ".sr-only" ? { textContent } : null,
      getAttribute: () => null,
      parentElement: {},
    };
    currentButtons = [currentButton];
    assert.equal(findReferenceButton(), currentButton);
  }


});

test("opening Panel preserves native selection and the titlebar", () => {
  assert.doesNotMatch(source, /mutedNativeSelections|hideNativeHeader/);
  assert.doesNotMatch(source, /node\.removeAttribute\("aria-current"\)/);
  assert.match(source, /syncNativeRailIcons\(\)/);
  assert.match(source, /restoreNativeRailIcons\(\)/);
  assert.match(source, /destination\?\.getAttribute\("aria-current"\) !== "page"/);
  assert.match(source, /function onDocumentClick[\s\S]*event\.stopPropagation\(\)[\s\S]*nativeNavigator\.push\(/);
});

test("the embedded page sits below the native titlebar without a full-page no-drag region", () => {
  assert.match(source, /top: var\(--app-shell-titlebar-height, 0px\);/);
  assert.doesNotMatch(source, /z-index: 31 !important/);
  assert.doesNotMatch(source, /headerRightInset/);
  assert.doesNotMatch(source, /NATIVE_HEADER_RIGHT_INSET/);
  assert.doesNotMatch(source, /clip-path: polygon/);
  assert.doesNotMatch(source, /codex-panel-titlebar-fill/);
  assert.doesNotMatch(source, /#\$\{PAGE_ID\} \{[^}]*-webkit-app-region: no-drag !important;/);
  assert.doesNotMatch(source, /#\$\{FRAME_ID\} \{[^}]*-webkit-app-region: no-drag !important;/);
  assert.match(source, /const NO_DRAG_LEFT_ID = "codex-panel-no-drag-left"/);
  assert.match(source, /const NO_DRAG_RIGHT_ID = "codex-panel-no-drag-right"/);
  assert.match(source, /window\.addEventListener\("resize", scheduleRefresh\)/);
});

test("only the empty embedded header spacer is draggable", () => {
  assert.match(webApp, /<div ref=\{dragRegionRef\} className="workspace-drag-region" aria-hidden="true" \/>/);
  assert.match(webApp, /type: "panel:drag-region"/);
  assert.match(source, /const DRAG_REGION_ID = "codex-panel-drag-region"/);
  assert.match(source, /message\.type === "panel:drag-region"/);
  assert.match(source, /function updateDragRegion\(payload\)/);
  assert.match(source, /#\$\{DRAG_REGION_ID\} \{[\s\S]*?-webkit-app-region: drag;/);
  assert.doesNotMatch(webStyles, /\.app-shell\.embedded \.workspace-header \{\s*-webkit-app-region: no-drag;/);
  assert.match(
    webStyles,
    /\.app-shell\.embedded \.workspace-drag-region \{\s*-webkit-app-region: drag;/,
  );
  assert.match(
    webStyles,
    /\.app-shell\.embedded \.workspace-header \.header-actions,[\s\S]*?-webkit-app-region: no-drag;/,
  );
});

test("the embedded header clears the macOS window controls when the Codex sidebar is collapsed", () => {
  assert.match(source, /const MACOS_TITLEBAR_SAFE_LEFT = 80/);
  assert.match(source, /function titlebarLeftInset\(\)/);
  assert.match(source, /if \(nativeSidebarCollapsed\(\)\) return MACOS_TITLEBAR_SAFE_LEFT/);
  assert.match(source, /MACOS_TITLEBAR_SAFE_LEFT - surfaceLeft/);
  assert.match(source, /titlebarLeftInset: titlebarLeftInset\(\)/);
  assert.match(webApp, /--codex-titlebar-left-inset/);
  assert.match(webStyles, /padding-left: calc\(16px \+ var\(--codex-titlebar-left-inset, 0px\)\)/);
});

test("the embedded header exposes Codex's native sidebar expansion when collapsed", () => {
  assert.match(source, /\[data-app-shell-sidebar-trigger="true"\]/);
  assert.match(source, /function nativeSidebarCollapsed\(\)/);
  assert.match(source, /sidebarCollapsed: nativeSidebarCollapsed\(\)/);
  assert.match(source, /message\.type === "panel:expand-sidebar"/);
  assert.match(source, /function expandNativeSidebar\(\)[\s\S]*?trigger\.click\(\)/);
  assert.match(webApp, /embedded && hostContext\?\.sidebarCollapsed/);
  assert.match(webApp, /type: "panel:expand-sidebar"/);
  assert.match(webApp, /className="detail-back-button codex-sidebar-expand-button"/);
  assert.match(webApp, /<LinearIcon name="codexSidebarExpand" \/>/);
  assert.match(webStyles, /\.codex-sidebar-expand-button \{[\s\S]*?width: 28px;[\s\S]*?height: 28px;/);
});

test("opening asks the resident launcher to ensure the service and rebuilds failed frames", () => {
  assert.match(source, /const HOST_REQUEST_MESSAGE = "__codexPanelHostRequestV1"/);
  assert.match(source, /return requestHost\("ensure"\)/);
  assert.match(source, /loadPanelFrame\(cacheBust\)/);
  assert.match(source, /waitForFrameReady\(\)/);
  assert.match(source, /function onHostBridgeMessage/);
  assert.match(source, /function hasLiveHostBinding/);
  assert.match(source, /HOST_HEARTBEAT_MAX_AGE_MS/);
});

test("host requests wait briefly for the launcher bridge heartbeat", async () => {
  const request = hostRequestHarness({ heartbeatDelayMs: 20 });
  assert.equal((await request()).ok, true);
});

test("host requests report an initializing bridge only after the wait limit", async () => {
  const request = hostRequestHarness({ heartbeatDelayMs: null, bindingWaitTimeoutMs: 20 });
  await assert.rejects(request(), /Codex 桥接尚未就绪，请稍后重试/);
});

test("the injected iframe can be cache-busted without reloading the Codex shell", () => {
  assert.match(source, /const FRAME_REFRESH_PARAM = "__codex_panel_refresh"/);
  assert.match(source, /function reloadFrame\(\)/);
  assert.match(source, /loadPanelFrame\(true\)/);
  assert.match(source, /reloadFrame,/);
});

test("iframe messages require both the exact origin and source window", () => {
  assert.match(
    source,
    /event\.source !== frame\.contentWindow \|\| event\.origin !== frameOrigin/,
  );
  assert.match(source, /message\.type === "panel:open-thread"/);
  assert.match(source, /message\.type === "panel:create-thread"/);
  assert.match(source, /message\.capability !== frameCapability/);
  assert.match(source, /message\.challenge !== frameChallenge/);
  assert.match(source, /postMessage\(message, frameOrigin === "null" \? "\*" : frameOrigin\)/);
});

test("custom iframe origins are display-only and cannot cross the native Codex boundary", () => {
  assert.match(source, /function isTrustedPanelOrigin\(origin = panelOrigin \|\| frameOrigin\)/);
  assert.match(source, /return Boolean\(origin\) && origin === managedPanelOrigin\(\)/);
  const postHostContextSource = source.slice(
    source.indexOf("function postHostContext"),
    source.indexOf("function findThreadRow"),
  );
  assert.match(postHostContextSource, /type: "panel:theme"/);
  assert.match(postHostContextSource, /if \(!isTrustedPanelOrigin\(\)\) return/);
  assert.match(postHostContextSource, /type: "panel:host-context"/);
  assert.ok(
    postHostContextSource.indexOf('type: "panel:theme"')
      < postHostContextSource.indexOf("if (!isTrustedPanelOrigin()) return"),
  );
  assert.ok(
    postHostContextSource.indexOf("if (!isTrustedPanelOrigin()) return")
      < postHostContextSource.indexOf('type: "panel:host-context"'),
  );

  const frameMessageSource = source.slice(
    source.indexOf("function onFrameMessage"),
    source.indexOf("function updateDragRegion"),
  );
  assert.match(frameMessageSource, /message\.type === "panel:drag-region"[\s\S]*?return/);
  assert.match(frameMessageSource, /if \(!isTrustedPanelOrigin\(\)\) return/);
  assert.ok(
    frameMessageSource.indexOf('message.type === "panel:drag-region"')
      < frameMessageSource.indexOf("if (!isTrustedPanelOrigin()) return"),
  );
  for (const type of ["panel:open-thread", "panel:expand-sidebar", "panel:automation-request", "panel:create-thread"]) {
    assert.ok(
      frameMessageSource.indexOf("if (!isTrustedPanelOrigin()) return")
        < frameMessageSource.indexOf(`message.type === "${type}"`),
      `${type} must require the managed Panel origin`,
    );
  }
});

test("the iframe automation contract is forwarded through the fixed host binding", () => {
  assert.match(source, /message\.type === "panel:automation-request"/);
  assert.match(source, /function handleAutomationRequest\(payload\)/);
  assert.match(source, /requestHost\(\s*"automation",\s*buildAutomationHostPayload\(payload\),\s*\)/);
  assert.match(source, /operation: payload\.operation/);
  assert.match(source, /panelProjectId: payload\.panelProjectId/);
  assert.match(source, /codexProjectId: payload\.codexProjectId/);
  assert.match(source, /workspacePath: payload\.workspacePath/);
  assert.match(source, /skillPath: payload\.skillPath/);
  assert.match(source, /model: payload\.model/);
  assert.match(source, /reasoningEffort: payload\.reasoningEffort/);
  assert.match(source, /type: "panel:automation-response"/);
  assert.match(source, /requestId,\s*ok: true,\s*item: response\.item/);
  assert.match(source, /items: response\.items/);
  assert.match(source, /requestId,\s*ok: false,\s*error:/);
  assert.match(source, /type: HOST_REQUEST_MESSAGE/);
  assert.match(source, /capability: HOST_CAPABILITY/);
  assert.match(source, /payload: \{ \.\.\.payload, id, action \}/);
});

test("complete App automation payloads cross the injected forwarder into the current parser", () => {
  const functionSource = source.slice(
    source.indexOf("function buildAutomationHostPayload"),
    source.indexOf("\n\n  async function handleAutomationRequest"),
  );
  assert.ok(functionSource.startsWith("function buildAutomationHostPayload"));
  const buildAutomationHostPayload = vm.runInNewContext(`(${functionSource})`);
  const basePayload = {
    requestId: "request-1",
    panelProjectId: "local",
    codexProjectId: "codex-project",
    projectName: "Local",
    workspacePath: "/tmp/local-project",
    skillPath: "/tmp/manage-panel/SKILL.md",
    automationId: "automation-1",
    enabledByUser: true,
    quotaAware: true,
    intervalMinutes: 10,
    model: "gpt-5.6-sol",
    reasoningEffort: "ultra",
  };

  for (const operation of ["list", "pause", "ensure-active", "apply-policy"]) {
    const forwarded = {
      id: `host-${operation}`,
      action: "automation",
      ...buildAutomationHostPayload({ ...basePayload, operation }),
    };
    assert.deepEqual(
      parsePanelAutomationHostRequest(forwarded),
      forwarded,
      `${operation} must retain model and reasoningEffort`,
    );
  }

});

test("stored automation policies are reconciled before returning automation state", () => {
  assert.match(
    injectorSource,
    /request\.operation === "list"[\s\S]*?reconcileStoredAutomationPolicy\([\s\S]*?request\.panelProjectId,[\s\S]*?return stored \?\? reconcilePanelAutomation\(request, rpc\)/,
  );
  assert.match(
    injectorSource,
    /request\.operation === "apply-policy"[\s\S]*?updateAndApplyQuotaPolicy\(request, rpc\)[\s\S]*?: reconcilePanelAutomation\(request, rpc\)/,
  );
});

test("issues open an unsent native Codex composer in the confirmed project", () => {
  const createThreadSource = source.slice(
    source.indexOf("async function createThreadForTask"),
    source.indexOf("function buildAutomationHostPayload"),
  );
  assert.match(source, /async function createThreadForTask\(payload\)/);
  assert.match(source, /async function nativeProjectContext\(\)/);
  assert.match(source, /async function activeNativeWorkspaceRoots\(\)/);
  assert.match(source, /requestNativeFetch\("active-workspace-roots", \{\}\)/);
  assert.match(source, /available: Array\.isArray\(roots\)/);
  assert.match(source, /function normalizeNativeRootPath\(value\)/);
  assert.match(source, /async function canonicalNativeRootPaths\(roots\)/);
  assert.match(source, /requestNativeFetch\("workspace-root-options", \{\s*hostId: "local",\s*canonicalizeRoots: roots,/);
  assert.match(source, /async function resolveNativeProject\(requestedProjectId, workspacePath\b/);
  assert.match(source, /let project = context\.projects\.find\(\(candidate\) => candidate\.id === requestedProjectId\) \?\? null/);
  assert.match(source, /if \(!project && normalizedWorkspacePath\)/);
  assert.match(source, /const targetRoot = normalizedWorkspacePath \? workspacePath : project\?\.rootPaths\[0\]/);
  assert.match(source, /async function waitForNativeProject\(targetRoot, expectedProjectId\)/);
  const waitStart = source.indexOf("async function waitForNativeProject");
  const waitSource = source.slice(waitStart, source.indexOf("async function createThreadForTask", waitStart));
  assert.match(waitSource, /selectedNativeProjectId\(\)/);
  assert.match(waitSource, /activeNativeWorkspaceRoots\(\)/);
  assert.match(waitSource, /if \(projectId\)/);
  assert.match(waitSource, /if \(projectId === expectedProjectId\) return projectId/);
  assert.match(waitSource, /canonicalNativeRootPaths\(\[\s*targetRoot,\s*\.\.\.activeWorkspace\.roots,/);
  assert.match(waitSource, /canonicalActiveRoots\.some\(\(root\) => root === canonicalTargetRoot\)/);
});

test("only the managed Panel iframe can request native automation", () => {
  assert.match(
    source,
    /if \(!isTrustedPanelOrigin\(\)\) \{\s*postToFrame\(\{\s*type: "panel:automation-response"/,
  );
});

test("issues open an unsent native Codex composer in the exact workspace with a Skill mention", () => {
  assert.match(source, /function createThreadForTask\(payload\)/);
  assert.match(source, /\[data-app-action-sidebar-select-project\]/);
  assert.match(source, /data-codex-composer/);
  assert.doesNotMatch(createThreadSource, /electron-add-new-workspace-root-option/);
  assert.doesNotMatch(source, /prefillPrompt: prompt/);
  assert.match(source, /requestHostTaskComposerPrefill\(\{/);
  assert.match(source, /requestHost\("prefill-task-composer"/);
  assert.match(source, /function waitForPreparedComposer\(identifier = ""\)/);
  assert.match(source, /lastNativeProjectId = await waitForNativeProject\(target\.targetRoot, target\.projectId\)/);
  assert.match(
    createThreadSource,
    /await waitForPreparedComposer\(\)[\s\S]*?await requestHostTaskComposerPrefill\(/,
  );
  assert.doesNotMatch(source, /submit\.click\(\)/);
  assert.match(source, /type: "panel:thread-prepared"/);
  assert.doesNotMatch(source, /function waitForCreatedThread/);
  assert.match(source, /type: "panel:thread-created"/);
  assert.match(webApp, /panel:thread-created/);
  assert.match(
    webApp,
    /function issueThreadInstruction\([\s\S]*text: \(chinese: string, english: string\) => string/,
  );
  assert.doesNotMatch(webApp, /e-panel Continue work on issue/);
  assert.match(webApp, /处理 Panel 议题 \$\{task\.identifier\}：\$\{task\.title\}/);
  assert.match(webApp, /Continue work on issue \$\{task\.identifier\}: \$\{task\.title\}/);
  assert.match(webApp, /开始前，使用 panelctl 读取/);
  assert.match(webApp, /Before acting, use panelctl to read/);
  assert.match(webApp, /最新对话交接，供立即参考/);
  assert.match(webApp, /Latest conversation handoff for immediate context/);
  assert.match(webApp, /\[交接内容已截断，请使用 panelctl 读取完整评论\]/);
  assert.match(webApp, /\[Conversation handoff truncated; use panelctl to read the full comment\]/);
  assert.match(webApp, /latestAiChatHandoff\(await listComments\(task\.id\), text\)/);
  assert.match(
    webApp,
    /const prompt = `\[\$manage-panel\]\(\$\{managePanelSkillPath\}\) \$\{instruction\}`/,
  );
  assert.match(webApp, /skillName: "manage-panel"/);
  assert.match(webApp, /skillDisplayName: "Manage Panel"/);
  assert.match(webApp, /skillPath: managePanelSkillPath/);
  assert.match(webApp, /instruction,/);
  assert.match(webApp, /type: "panel:create-thread"/);
  assert.match(webApp, /type: "panel:open-thread",\s*payload: binding/);
  assert.match(source, /await waitForRemoteProject\(requestedProjectId, codexHostId, targetRoot\)/);
  assert.match(createThreadSource, /prefillPrompt: instruction/);
  assert.match(createThreadSource, /await waitForPreparedComposer\(identifier\)/);
  assert.match(createThreadSource, /const autoSubmit = payload\?\.autoSubmit === true/);
  assert.match(
    createThreadSource,
    /if \(autoSubmit\) \{[\s\S]*?requestHostTaskConversationStart\([\s\S]*?bind-native-claim/,
  );
  assert.match(source, /data-composer-navigation-target="run-location"/);
  assert.match(createThreadSource, /await selectNativeWorktree\(payload\.useWorktree !== false\)/);
  assert.match(injectorSource, /nativeDevelopmentContext\([\s\S]*?result\.thread\.cwd/);
  assert.match(injectorSource, /gitValue\(root, \["branch", "--show-current"\]\)/);
  assert.match(createThreadSource, /if \(!autoSubmit\) setPendingThreadAssociation\(\{/);
  assert.doesNotMatch(createThreadSource, /Input\.dispatchKeyEvent/);
  assert.doesNotMatch(openRemoteThreadSource, /moveTaskRequest/);
  assert.match(webApp, /remoteTaskInstruction\(latestTask, comments, textRef\.current\)/);
  assert.match(webApp, /Panel claims the issue and binds the new SSH conversation only after this draft is sent/);
  assert.match(source, /type: "panel:thread-prepared", payload: \{ taskId \}/);
  assert.match(source, /requestHost\("confirm-task-conversation"/);
  assert.match(injectorSource, /item\?\.type === "userMessage"/);
  assert.match(injectorSource, /firstUserText\.includes\(request\.identifier\)/);
  assert.match(bindRemoteThreadSource, /latestTask\.projectId !== pending\.projectId/);
  assert.match(bindRemoteThreadSource, /JSON\.stringify\(latestTask\.developmentContext\) !== pending\.developmentContext/);
});

test("native worktree selection skips stale covered controls", async () => {
  let staleClicks = 0;
  let triggerClicks = 0;
  let itemClicks = 0;
  let timestamp = 0;
  const staleTrigger = nativeControl({
    textContent: "本地",
    style: { opacity: "0", pointerEvents: "none" },
    onClick: () => { staleClicks += 1; },
  });
  const trigger = nativeControl({
    textContent: "本地",
    left: 140,
    onClick: () => {
      triggerClicks += 1;
      trigger.attributes["aria-expanded"] = "true";
    },
  });
  const item = nativeControl({
    textContent: "新建本地工作树",
    left: 280,
    onClick: () => {
      itemClicks += 1;
      trigger.textContent = "新建本地工作树";
    },
  });

  await selectNativeWorktreeHarness({
    triggers: [staleTrigger, trigger],
    item,
    now: () => { timestamp += 40; return timestamp; },
  });

  assert.equal(staleClicks, 0);
  assert.equal(triggerClicks, 1);
  assert.equal(itemClicks, 1);
});

test("local preparation reads visible labels instead of hidden responsive text", async () => {
  for (const [textContent, innerText] of [
    ["本地模式本地", "本地"],
    ["Work locallyLocal", "Local"],
    ["本機作業本機", "本機"],
    ["本地模式", "本地模式"],
  ]) {
    let timestamp = 0;
    const trigger = nativeControl({ textContent });
    trigger.innerText = innerText;
    await selectNativeWorktreeHarness({
      triggers: [trigger], item: null, useWorktree: false,
      now: () => { timestamp += 1_000; return timestamp; },
    });
  }
});

test("native worktree selection waits for the menu to open", async () => {
  let itemClicks = 0;
  let timestamp = 0;
  const trigger = nativeControl({ textContent: "本地" });
  const item = nativeControl({
    textContent: "新建本地工作树",
    left: 140,
    onClick: () => { itemClicks += 1; },
  });

  await assert.rejects(
    selectNativeWorktreeHarness({
      triggers: [trigger],
      item,
      now: () => { timestamp += 1_000; return timestamp; },
    }),
    /Codex 运行位置菜单未打开/,
  );
  assert.equal(itemClicks, 0);
});

test("execution prepares location before prefill and submits only automatic claims", async () => {
  for (const mode of ["manual", "automatic", "location-failure", "bind-failure"]) {
    const calls = [];
    let pending = null;
    const run = vm.runInNewContext(`(() => {
      let pendingThreadCreation = null;
      let lastNativeProjectId = "project";
      let lastNativeThreadId = "";
      ${createThreadSource}
      return createThreadForTask;
    })()`, {
      window: { electronBridge: { sendMessageFromView() {} } },
      normalizeThreadId: (id) => id || "",
      threadIdFromLocation: () => "",
      setPendingThreadAssociation: (value) => { pending = value; },
      resolveNativeProject: async () => ({ projectId: "project", targetRoot: "/disposable/repo" }),
      waitForNativeProject: async () => "project",
      closePanel() {}, dispatchHostMessage() {}, nativeThreadIds: () => new Set(),
      hostText: (chinese) => chinese,
      selectNativeWorktree: async (value) => {
        calls.push(["location", value]);
        if (mode === "location-failure") throw new Error("menu did not open");
      },
      requestHostTaskComposerPrefill: async () => { calls.push(["prefill"]); },
      waitForPreparedComposer: async () => ({}),
      selectNativeCollaborationMode: async () => {},
      selectedNativeProjectId: async () => "project",
      requestHostTaskConversationStart: async (draft) => {
        calls.push(["send", draft.skills]);
        return { threadBinding: { threadId: "started-thread" } };
      },
      requestHost: async (action, payload) => {
        calls.push([action, payload]);
        if (mode === "bind-failure" && action === "bind-native-claim") throw new Error("Network timeout");
      },
      publishPendingThreadAssociation() {},
      postToFrame: (message) => { calls.push([message.type]); },
      THREAD_ASSOCIATION_TIMEOUT_MS: 60_000,
    });
    await run({
      taskId: "task", identifier: "TEST-1", title: "Test", instruction: "Execute TEST-1",
      workspacePath: "/disposable/repo", codexProjectId: "project",
      executionPreparation: true, autoSubmit: mode === "automatic" || mode === "bind-failure", useWorktree: mode !== "manual",
      reservationId: "reservation",
      skillReferences: [{ name: "manage-panel", displayName: "Manage Panel", path: "/fake/SKILL.md" }],
    });
    assert.deepEqual(calls.map(([action]) => action), mode === "location-failure"
      ? ["location", "panel:thread-create-error"]
      : mode === "automatic" ? ["location", "prefill", "send", "bind-native-claim"]
        : mode === "bind-failure" ? ["location", "prefill", "send", "bind-native-claim", "fail-native-claim"]
        : ["location", "prefill", "panel:thread-prepared"]);
    if (mode === "manual") {
      assert.equal(calls[0][1], false);
      assert.equal(pending.submitted, false);
      assert.equal(pending.executionPreparation, true);
    }
    if (mode === "automatic") {
      assert.equal(calls[2][1][0].path, "/fake/SKILL.md");
    }
    if (mode === "bind-failure") {
      assert.match(calls[4][1].error, /检查原会话.*started-thread/);
    }
  }
});

test("explicit new conversation waits for its composer and never recovers the old thread", async () => {
  for (const opens of [true, false]) {
    const calls = [];
    let pending, navigated = false, polls = 0, timestamp = 0;
    const run = vm.runInNewContext(`(() => {
      let pendingThreadCreation = null, lastNativeThreadId = "old-thread";
      ${createThreadSource}
      return createThreadForTask;
    })()`, {
      Date: { now: () => timestamp += 1000 },
      window: { electronBridge: { sendMessageFromView() {} }, setTimeout: (callback) => callback() },
      document: { querySelectorAll: (selector) => {
        assert.ok(navigated);
        assert.match(selector, /data-composer-placement="home"/);
        return opens && ++polls >= 2 ? [{ getClientRects: () => [1] }] : [];
      } },
      normalizeThreadId: (id) => id || "",
      threadIdFromLocation: () => "old-thread",
      setPendingThreadAssociation: (value) => { pending = value; },
      closePanel() {},
      dispatchHostMessage: async (message) => {
        assert.equal(message.path, "/");
        navigated = true;
        calls.push("navigate-new");
      },
      nativeThreadIds: () => new Set(["old-thread"]),
      requestHostTaskComposerPrefill: async (request) => {
        assert.ok(polls >= 2);
        assert.equal(request.threadId, undefined);
        calls.push("prefill-new");
      },
      waitForPreparedComposer: async () => ({}),
      selectNativeCollaborationMode: async () => {},
      requestHost: async () => { throw new Error("must not read the old conversation"); },
      publishPendingThreadAssociation() {},
      postToFrame: (message) => calls.push(message.type),
      THREAD_ASSOCIATION_TIMEOUT_MS: 60_000,
    });
    await run({
      taskId: "task", identifier: "TEST-1", title: "Test", instruction: "Continue TEST-1",
      newConversation: true, recoverExisting: true, projectless: true,
      threadBinding: { threadId: "old-thread" },
      skillReferences: [{ name: "manage-panel", displayName: "Manage Panel", path: "/fake/SKILL.md" }],
    });
    assert.deepEqual(calls, opens
      ? ["navigate-new", "prefill-new", "panel:thread-prepared"]
      : ["navigate-new", "panel:thread-create-error"]);
    if (opens) {
      assert.equal(pending.threadId, undefined);
      assert.equal(pending.submitted, false);
      assert.ok(pending.existingThreadIds.has("old-thread"));
    } else assert.equal(pending, null);
  }
});

test("an update waits for drafts and native submission confirmation before refreshing", async t => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM('<div data-codex-composer-root><div data-codex-composer="true" contenteditable="true"></div></div>');
  t.after(() => dom.window.close());
  const { document } = dom.window;
  Object.defineProperty(document, "readyState", { value: "complete" });
  let threadId = "existing-conversation";
  let blockers = ["tasks.active-turn"];
  let readBlockers = async () => blockers;
  let reloads = 0;
  const start = source.indexOf("  function canReloadNativeAdapters(");
  const end = source.indexOf("  function nativeTodoProgress(", start);
  const startSubmit = source.indexOf("  function markPendingThreadAssociationSubmitted(");
  const endSubmit = source.indexOf("  async function publishPendingThreadAssociation(", startSubmit);
  const context = {
    document,
    window: {
      location: { reload: () => reloads++ },
      __codexPanelRspack__: {
        nativeUpdate: { restartBlockers: { id: "updater", name: "service" } },
        loadModule: async () => ({ service: { getRestartBlockers: () => readBlockers() } }),
      },
    },
    nativeNavigator: {},
    active: false,
    pendingThreadCreation: null,
    pendingThreadAssociation: null,
    nativeClaimPollInFlight: false,
    quickPhraseSending: false,
    nativeComposerSubmitSequence: 0,
    threadIdFromLocation: () => threadId,
    normalizedLabel: value => value?.trim().toLowerCase() || "",
  };
  const { reload, submit } = vm.runInNewContext(`
    ${source.slice(start, end)}
    ${source.slice(startSubmit, endSubmit)}
    ({ reload: reloadNativeAdaptersIfSafe, submit: markPendingThreadAssociationSubmitted })
  `, context);
  const composer = document.querySelector("[data-codex-composer-root]");
  const editor = composer.firstElementChild;
  editor.textContent = "Unsent draft";
  assert.equal(await reload(), false);
  editor.textContent = "";
  composer.insertAdjacentHTML("beforeend", '<span data-composer-attachment-pill></span>');
  assert.equal(await reload(), false);
  composer.lastElementChild.remove();
  threadId = "client-new-thread:fixture";
  assert.equal(await reload(), false);
  threadId = "existing-conversation";
  context.active = true;
  assert.equal(await reload(), false);
  context.active = false;
  for (const kind of ["pending-submission", "pending-start", "pending-send", "unconfirmed-submission"]) {
    blockers = ["tasks.active-turn", `tasks.${kind}`];
    assert.equal(await reload(), false);
  }
  blockers = ["tasks.active-turn"];
  const nativeCheck = Promise.withResolvers();
  readBlockers = () => nativeCheck.promise;
  const refreshing = reload();
  submit({ type: "keydown", key: "Enter", target: editor });
  nativeCheck.resolve(blockers);
  assert.equal(await refreshing, false, "a submit during the native check must postpone the reload");
  assert.equal(reloads, 0);
  composer.insertAdjacentHTML("beforeend", '<button aria-label="Stop generating"></button>');
  assert.equal(await reload(), true, "the accepted turn can keep running through the reload");
  assert.equal(reloads, 1);
});

test("planning and execution prefill the same bound conversation in the requested mode", async () => {
  const modes = [];
  const drafts = [];
  let pending;
  let timestamp = 0;
  let activeId = "planning-thread";
  const errors = [];
  const locationSource = source.slice(source.indexOf("function threadIdFromLocation"), source.indexOf("\n  function activeThreadRow"));
  const run = vm.runInNewContext(`(() => {
    const nativeNavigator = null;
    let pendingThreadCreation = null;
    let pendingThreadAssociation = null;
    function setPendingThreadAssociation(value) { pendingThreadAssociation = value; savePending(value); }
    ${locationSource}
    ${createThreadSource}
    return createThreadForTask;
  })()`, {
    normalizeThreadId: (id) => id,
    window: { location: { pathname: "/index.html", search: "", hash: "" }, setTimeout: (resolve) => resolve() },
    Date: { now: () => { timestamp += 1_000; return timestamp; } },
    activeThreadRow: () => ({ getAttribute: () => activeId }),
    savePending: (value) => { pending = value; },
    persistPendingThreadAssociation() {}, publishPendingThreadAssociation() {},
    openThread: async (binding) => { assert.equal(binding.threadId, "planning-thread"); },
    requestHostTaskComposerPrefill: async (draft) => { drafts.push(draft); return { previousTurnId: "previous" }; },
    waitForPreparedComposer: async () => ({}),
    selectNativeCollaborationMode: async (mode) => { modes.push(mode); },
    nativeThreadIds: () => new Set(["planning-thread"]),
    postToFrame: (message) => { if (message.type === "panel:thread-create-error") errors.push(message.payload.error); },
    THREAD_ASSOCIATION_TIMEOUT_MS: 60_000,
  });
  for (const planning of [true, false]) {
    await run({
      taskId: "task", identifier: "TEST-1", title: "Plan task", instruction: "Read TEST-1 Spec",
      executionPreparation: true, planningPreparation: planning,
      collaborationMode: planning ? "plan" : "default", autoSubmit: false,
      threadBinding: { threadId: "planning-thread", codexProjectId: "project", codexHostId: "local", workspacePath: "/disposable/repo" },
      skillReferences: [{ name: "manage-panel", displayName: "Manage Panel", path: "/fake/SKILL.md" }],
    });
    assert.deepEqual(errors, [], "An already active conversation must reach prefill even when the window URL is unchanged");
    assert.equal(pending.threadId, "planning-thread");
    assert.equal(pending.planningPreparation, planning);
    assert.equal(pending.submitted, false);
  }
  assert.deepEqual(modes, ["plan", "default"]);
  assert.equal(drafts.length, 2);
  assert.ok(drafts.every((draft) => draft.threadId === "planning-thread"));
  activeId = "other-thread";
  await run({
    taskId: "task", identifier: "TEST-1", title: "Plan task", instruction: "Read TEST-1 Spec",
    executionPreparation: true, planningPreparation: true, autoSubmit: false,
    threadBinding: { threadId: "planning-thread", codexProjectId: "project", codexHostId: "local", workspacePath: "/disposable/repo" },
    skillReferences: [{ name: "manage-panel", displayName: "Manage Panel", path: "/fake/SKILL.md" }],
  });
  assert.equal(drafts.length, 2, "Do not prefill a different active conversation");
  assert.deepEqual(errors, ["Codex 未确认已切换到绑定对话"]);
});

test("automatic dispatch leaves a pending manual draft alone", async () => {
  const start = source.indexOf("async function pollNativeClaim");
  const end = source.indexOf("\n  function frameMatchesPanelUrl", start);
  let requests = 0;
  const poll = vm.runInNewContext(`(() => {
    let nativeClaimPollInFlight = false;
    const pendingThreadCreation = null;
    let pendingThreadAssociation = { expiresAt: Date.now() + 60_000 };
    ${source.slice(start, end)}
    return async () => {
      await pollNativeClaim();
      pendingThreadAssociation = null;
      await pollNativeClaim();
    };
  })()`, {
    hasLiveHostBinding: () => true,
    requestHost: async () => { requests += 1; return {}; },
  });
  await poll();
  assert.equal(requests, 1);
});

test("local Jira planning resolves the saved Codex project before applying its workspace", () => {
  assert.match(
    createThreadSource,
    /if \(!projectless\) \{[\s\S]*?resolveNativeProject\(requestedProjectId, workspacePath\)[\s\S]*?state: \{ project: \{ type: "local", projectId: target\.projectId \} \}[\s\S]*?waitForNativeProject\(target\.targetRoot, target\.projectId\)/,
  );
  assert.doesNotMatch(createThreadSource, /electron-add-new-workspace-root-option/);
});

test("Jira planning recovers a stored matching conversation before creating another one", () => {
  assert.match(webApp, /recoverExisting: true/);
  assert.match(
    createThreadSource,
    /recoverExisting === true[\s\S]*?requestHost\("find-task-conversations"[\s\S]*?panel:thread-created[\s\S]*?return;/,
  );
  assert.match(source, /PENDING_THREAD_ASSOCIATION_KEY/);
  assert.match(source, /window\.localStorage\.setItem\(PENDING_THREAD_ASSOCIATION_KEY/);
  assert.match(source, /restorePendingThreadAssociation\(\)/);
});

test('shared native execution resumes and binds without opening a new composer', async () => {
  const calls = [];
  const binding = {
    threadId: 'shared-thread', codexProjectId: 'project', codexProjectKind: 'local',
    codexHostId: 'local', workspacePath: '/disposable/worktree',
  };
  const run = vm.runInNewContext(`(() => {
    let pendingThreadCreation = null;
    ${createThreadSource}
    return createThreadForTask;
  })()`, {
    TASK_CONVERSATION_REQUEST_TIMEOUT_MS: 100,
    setPendingThreadAssociation: () => {},
    publishPendingThreadAssociation() {},
    requestHost: async (action, payload) => {
      calls.push([action, payload]);
      return { threadBinding: binding };
    },
    openThread: async (payload) => calls.push(['open', payload]),
    postToFrame: () => assert.fail('unexpected error'),
  });
  await run({
    taskId: 'task-2', identifier: 'TEST-1', title: 'Second ticket', instruction: 'Continue',
    autoSubmit: true, reservationId: 'reservation', threadBinding: binding,
    developmentContext: { type: 'worktree', path: binding.workspacePath, branch: 'TEST-1' },
    skillReferences: [{ name: 'implement', displayName: 'Implement', path: '/skills/implement/SKILL.md' }],
  });
  assert.deepEqual(calls.map(([action]) => action), ['start-task-conversation', 'bind-native-claim', 'open']);
  assert.equal(calls[0][1].threadId, binding.threadId);
  assert.equal(calls[0][1].useWorktree, false);
  assert.equal(calls[1][1].developmentContext.branch, 'TEST-1');
});

test("an unrelated new thread cannot claim an unsent SSH issue draft", async () => {
  const pending = {
    taskId: "task-1",
    identifier: "REMOTE-7",
    title: "REMOTE-7: Fix bridge",
    existingThreadIds: new Set(["old-thread"]),
    projectId: "ssh-project",
    codexHostId: "ssh-host",
    workspacePath: "/srv/project",
    submitted: false,
    confirming: false,
    expiresAt: Date.now() + 10_000,
    hostRequests: [],
    messages: [],
  };
  const harness = pendingThreadAssociationHarness({
    pending,
    threadId: "unrelated-thread",
  });

  const result = await harness.run();

  assert.equal(result.pendingThreadAssociation.taskId, "task-1");
  assert.deepEqual(pending.hostRequests, []);
  assert.deepEqual(pending.messages, []);
});

test("only the prepared composer submit unlocks thread association", () => {
  const markSubmitted = loadMarkPendingThreadAssociationSubmitted();
  const editor = { isConnected: true };
  const pending = {
    composer: editor,
    submitted: false,
    expiresAt: Date.now() + 10_000,
  };

  markSubmitted(pending, { type: "keydown", target: {}, key: "Enter", shiftKey: false, isComposing: false });
  assert.equal(pending.submitted, false);
  markSubmitted(pending, { type: "keydown", target: editor, key: "Enter", shiftKey: true, isComposing: false });
  assert.equal(pending.submitted, false);
  markSubmitted(pending, { type: "keydown", target: editor, key: "Enter", shiftKey: false, isComposing: false });
  assert.equal(pending.submitted, true);
});

test("manual execution confirms a new user turn before returning its actual binding", async () => {
  const start = injectorSource.indexOf("async function confirmTaskConversationViaCdp");
  const end = injectorSource.indexOf("\nasync function startTaskConversationViaCdp", start);
  let reads = 0;
  const calls = [];
  const confirm = vm.runInNewContext(`(${injectorSource.slice(start, end)})`, {
    setTimeout: (resolve) => resolve(),
    normalizeWorkspaceRoot: (value) => value,
    gitValue: () => "feature",
    requestCodexAppServerViaCdp: async (_cdp, _host, method, payload) => {
      calls.push([method, payload]);
      if (method === "thread/read") {
        reads += 1;
        return { thread: { id: "existing", name: reads >= 3 ? "Execution" : "Skill fallback", cwd: "/disposable/repo", turns: [{
          id: reads === 1 ? "previous" : "submitted",
          items: [{ type: "userMessage", content: [{ type: "text", text: "Execute TEST-1" }] }],
        }] } };
      }
      return {};
    },
  });
  const result = await confirm({}, {
    threadId: "existing", previousTurnId: "previous", identifier: "TEST-1", title: "Execution",
    targetRoot: "/disposable/repo", codexProjectId: "project", codexHostId: "local",
    executionPreparation: true, useWorktree: false,
  });
  assert.equal(reads, 3);
  assert.equal(result.threadBinding.workspacePath, "/disposable/repo");
  assert.equal(result.threadBinding.threadId, "existing");
  assert.equal(result.developmentContext.branch, "feature");
  assert.equal(calls.filter(([method]) => method === "thread/name/set").length, 1);
});

test("a submitted issue draft publishes only after project and host confirmation", async () => {
  const pending = {
    taskId: "task-1",
    identifier: "REMOTE-7",
    title: "REMOTE-7: Fix bridge",
    existingThreadIds: new Set(["old-thread"]),
    projectId: "ssh-project",
    codexHostId: "ssh-host",
    workspacePath: "/srv/project",
    submitted: true,
    confirming: false,
    expiresAt: Date.now() + 10_000,
    hostRequests: [],
    messages: [],
  };
  const harness = pendingThreadAssociationHarness({
    pending,
    threadId: "issue-thread",
  });

  const result = await harness.run();

  assert.deepEqual(JSON.parse(JSON.stringify(pending.hostRequests)), [["confirm-task-conversation", {
    threadId: "issue-thread",
    codexHostId: "ssh-host",
    targetRoot: "/srv/project",
    identifier: "REMOTE-7",
    title: "REMOTE-7: Fix bridge",
  }]]);
  assert.deepEqual(JSON.parse(JSON.stringify(pending.messages)), [{
    type: "panel:thread-created",
    payload: { taskId: "task-1", threadId: "issue-thread" },
  }]);
  assert.equal(result.pendingThreadAssociation, null);
});

test("prepared issue drafts preserve a title for native binding", () => {
  assert.match(source, /title: pendingThreadAssociation\.title/);
  assert.match(source, /title: pending\.title \|\| pending\.identifier/);
  assert.match(source, /title,\s*composer,\s*existingThreadIds/);
});

test("long conversation handoffs use the Panel UI language for truncation", () => {
  const latestAiChatHandoff = loadLatestAiChatHandoff();
  const comments = [{
    body: `<!-- codex-panel:ai-chat-handoff:v1 -->${"x".repeat(12_001)}`,
  }];

  const chinese = latestAiChatHandoff(comments, (zh) => zh);
  const english = latestAiChatHandoff(comments, (_zh, en) => en);

  assert.match(chinese, /\[交接内容已截断，请使用 panelctl 读取完整评论\]$/);
  assert.doesNotMatch(chinese, /Conversation handoff truncated/);
  assert.match(english, /\[Conversation handoff truncated; use panelctl to read the full comment\]$/);
  assert.doesNotMatch(english, /交接内容已截断/);
});

test("issue composer instructions use only the Panel UI language", () => {
  const issueThreadInstruction = loadIssueThreadInstruction();
  const task = { identifier: "LOCAL-42", title: "Preserve context" };

  assert.equal(
    issueThreadInstruction(task, "交接正文", (zh) => zh),
    [
      "处理 Panel 议题 LOCAL-42：Preserve context",
      "开始前，使用 panelctl 读取 LOCAL-42 的最新议题内容和全部评论。将最新的“AI 对话交接”评论视为上一段 Codex 对话的交接信息；更新的议题内容或评论优先。",
      "最新对话交接，供立即参考：\n\n交接正文",
    ].join("\n\n"),
  );
  assert.equal(
    issueThreadInstruction(task, "Handoff body", (_zh, en) => en),
    [
      "Continue work on issue LOCAL-42: Preserve context",
      "Before acting, use panelctl to read the latest issue content and every comment for LOCAL-42. Treat the latest \"AI conversation handoff\" comment as the handoff from the prior Codex conversation; newer issue content or comments take precedence.",
      "Latest conversation handoff for immediate context:\n\nHandoff body",
    ].join("\n\n"),
  );
});

test("SSH issue drafts remain unsent and use only the Panel UI language", () => {
  const remoteTaskInstruction = loadRemoteTaskInstruction();
  const task = {
    identifier: "REMOTE-7",
    title: "Preserve SSH context",
    description: "Issue body",
    developmentContext: { type: "branch", branch: "fix/remote" },
  };
  const comments = [{ authorName: "Shay", createdAt: "2026-08-19", body: "Latest comment" }];

  const chinese = remoteTaskInstruction(task, comments, (zh) => zh);
  const english = remoteTaskInstruction(task, comments, (_zh, en) => en);

  assert.match(chinese, /^处理 Panel 议题 REMOTE-7：Preserve SSH context/);
  assert.match(chinese, /发送这份草稿后，Panel 才会认领议题并绑定新的 SSH 对话/);
  assert.match(chinese, /完整描述：\nIssue body/);
  assert.doesNotMatch(chinese, /Panel claims the issue/);
  assert.match(english, /^Continue work on Panel issue REMOTE-7: Preserve SSH context/);
  assert.match(english, /Panel claims the issue and binds the new SSH conversation only after this draft is sent/);
  assert.match(english, /Full description:\nIssue body/);
  assert.doesNotMatch(english, /发送这份草稿后/);
});

test("the standalone web page opens linked Codex tasks through the app deep link", () => {
  assert.match(webApp, /window\.location\.assign\(`codex:\/\/threads\/\$\{encodeURIComponent\(threadId\.trim\(\)\)\}`\)/);
});

test("the injected app opens an existing local Codex task instead of a new composer", () => {
  const openThreadSource = source.slice(
    source.indexOf("async function openThread"),
    source.indexOf("function projectRowById"),
  );
  assert.match(openThreadSource, /if \(row\?\.isConnected\) \{\s*row\.click\?\.\(\);\s*return;/);
  assert.match(openThreadSource, /await dispatchHostMessage\(\{\s*type: "navigate-to-route",\s*path: routeForThread\(normalizedThreadId\)/);
  assert.match(source, /return `\/local\/\$\{encodeURIComponent\(threadId\)\}`/);
  assert.doesNotMatch(source, /return `\/thread\/\$\{encodeURIComponent\(threadId\)\}`/);
  assert.doesNotMatch(openThreadSource, /focusComposerNonce/);
});

test("host navigation follows Codex's renderer message bus", () => {
  assert.match(source, /function dispatchHostMessage\(message\)/);
  assert.match(source, /window\.postMessage\(message, window\.location\.origin\)/);
  assert.doesNotMatch(source, /new CustomEvent\("codex-message-from-view"/);
});

test("the standalone web page opens unlinked issues as prefilled empty Codex tasks", () => {
  assert.match(webApp, /const query = new URLSearchParams\(\)/);
  assert.match(webApp, /query\.set\("path", workspacePath\)/);
  assert.match(webApp, /query\.set\("prompt", prompt\)/);
  assert.match(webApp, /window\.location\.assign\(`codex:\/\/new\?/);
});

test("native fetch preserves successful null bodies and returns undefined when unavailable", async () => {
  const functionSource = source.slice(
    source.indexOf("async function requestNativeFetch"),
    source.indexOf("\n\n  async function selectedNativeProjectId"),
  );
  const loadRequestNativeFetch = (window) => vm.runInNewContext(`(${functionSource})`, {
    crypto: { randomUUID: () => "request-id" },
    window,
  });
  const responseWindow = (status, bodyJsonString) => {
    let onMessage;
    return {
      electronBridge: {
        sendMessageFromView(message) {
          onMessage({
            data: {
              type: "fetch-response",
              requestId: message.requestId,
              status,
              bodyJsonString,
            },
          });
        },
      },
      setTimeout,
      clearTimeout,
      addEventListener(_type, listener) { onMessage = listener; },
      removeEventListener() {},
    };
  };

  assert.equal(await loadRequestNativeFetch({})("get-global-state", {}), undefined);
  assert.equal(
    await loadRequestNativeFetch(responseWindow(200, "null"))("get-global-state", {}),
    null,
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(
      await loadRequestNativeFetch(responseWindow(200, '{"value":null}'))("get-global-state", {}),
    )),
    { value: null },
  );
  assert.equal(
    await loadRequestNativeFetch(responseWindow(500, '{"value":{}}'))("get-global-state", {}),
    undefined,
  );
  assert.equal(
    await loadRequestNativeFetch(responseWindow(200, "{"))("get-global-state", {}),
    undefined,
  );

  let expire;
  const timeoutWindow = {
    electronBridge: { sendMessageFromView() {} },
    setTimeout(callback) { expire = callback; return 1; },
    clearTimeout() {},
    addEventListener() {},
    removeEventListener() {},
  };
  const timeoutRequest = loadRequestNativeFetch(timeoutWindow)("get-global-state", {});
  expire();
  assert.equal(await timeoutRequest, undefined);

  const throwingWindow = {
    electronBridge: { sendMessageFromView() { throw new Error("unavailable"); } },
    setTimeout,
    clearTimeout,
    addEventListener() {},
    removeEventListener() {},
  };
  assert.equal(
    await loadRequestNativeFetch(throwingWindow)("get-global-state", {}),
    undefined,
  );

  for (const message of ["HTTP requests must use the HTTP fetch service.", "Temporary bridge failure"]) {
    let calls = 0, timers = 0, listeners = 0;
    const request = loadRequestNativeFetch({
      electronBridge: { sendMessageFromView() { calls++; return Promise.reject(new Error(message)); } },
      setTimeout() { timers++; return 1; },
      clearTimeout() { timers--; },
      addEventListener() { listeners++; },
      removeEventListener() { listeners--; },
    });
    assert.equal(await request("get-global-state", {}), undefined);
    assert.equal(await request("get-global-state", {}), undefined);
    assert.equal(calls, message.includes("HTTP fetch service") ? 1 : 2);
    assert.equal(timers, 0, "a rejected bridge request must cancel its timeout");
    assert.equal(listeners, 0, "a rejected bridge request must remove its listener");
  }
});

test("host context captures all Codex projects even when the sidebar section is collapsed", () => {
  assert.match(source, /async function readCodexProjectMetadata\(\)/);
  assert.match(source, /await window\.electronBridge\?\.getInitialSidebarBootstrap\?\.\(\)/);
  assert.match(source, /requestNativeFetch\("get-global-state", \{ key: "local-projects" \}\)/);
  assert.match(source, /requestNativeFetch\("get-global-state", \{ key: "remote-projects" \}\)/);
  assert.match(source, /currentLocalProjects === undefined\s*\? entries\.get\("local-projects"\)\s*: currentLocalProjects\?\.value/);
  assert.match(source, /currentRemoteProjects === undefined\s*\? entries\.get\("remote-projects"\)\s*: currentRemoteProjects\?\.value/);
  assert.match(source, /entries\.get\("local-projects"\)/);
  assert.match(source, /entries\.get\("remote-projects"\)/);
  assert.match(source, /projectKind: "remote"/);
  assert.match(source, /workspacePath,[\s\S]*?hostId/);
  assert.match(source, /function readCodexProjects\(metadata = codexProjectMetadata\)/);
  assert.match(source, /metadata\.set\(id, \{[\s\S]*?projectKind: "remote",[\s\S]*?workspacePath,[\s\S]*?hostId/);
  assert.match(source, /\[data-app-action-sidebar-project-row\]/);
  assert.match(source, /data-app-action-sidebar-project-id/);
  assert.match(source, /function findProjectsSection\(\)/);
  assert.match(source, /data-app-action-sidebar-section-collapsed/);
  assert.match(source, /async function captureHostContext\(\)/);
  assert.match(source, /while \(!section && Date\.now\(\) < sectionDeadline\)/);
  assert.match(source, /isTrustedPanelOrigin\(panelUrl\.origin\)\s*\? captureHostContext\(\)\s*:\s*Promise\.resolve\(null\)/);
  assert.match(source, /let lastNativeThreadId = ""/);
  assert.match(source, /function syncNativeNavigation[\s\S]*lastNativeThreadId = normalizeThreadId/);
  assert.match(source, /const currentThreadId = activeThreadId \|\| runningThreadId \|\| lastNativeThreadId/);
  assert.match(source, /const threadId = currentThreadId \|\| lastNativeThreadId \|\| normalizeThreadId\(threadIdFromLocation\(\)\)/);
  assert.match(source, /replace\(\/\^\(\?:local\|cloud\):\/i, ""\)/);
  assert.match(source, /function findTasksSection\(\)/);
});

test("Codex bootstrap metadata resolves local roots and SSH remote roots asynchronously", async () => {
  const functionSource = source.slice(
    source.indexOf("async function readCodexProjectMetadata"),
    source.indexOf("\n\n  async function activeNativeWorkspaceRoots"),
  );
  const readCodexProjectMetadata = vm.runInNewContext(`(${functionSource})`, {
    requestNativeFetch: async () => undefined,
    window: {
      electronBridge: {
        getInitialSidebarBootstrap: async () => ({
          globalStateEntries: [
            {
              key: "local-projects",
              value: {
                local: { rootPaths: ["/Users/example/project"] },
              },
            },
            {
              key: "remote-projects",
              value: [{
                id: "remote-project",
                hostId: "remote-ssh-discovered:example",
                remotePath: "/srv/example/project",
              }],
            },
          ],
        }),
      },
    },
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify([...(await readCodexProjectMetadata()).entries()])),
    [
      ["local", {
        projectKind: "local",
        hostId: "local",
        workspacePath: "/Users/example/project",
      }],
      ["remote-project", {
        projectKind: "remote",
        workspacePath: "/srv/example/project",
        hostId: "remote-ssh-discovered:example",
        name: "remote-project",
      }],
    ],
  );
});

test("Codex project metadata prefers the live global state over the startup bootstrap", async () => {
  const functionSource = source.slice(
    source.indexOf("async function readCodexProjectMetadata"),
    source.indexOf("\n\n  async function activeNativeWorkspaceRoots"),
  );
  const readCodexProjectMetadata = vm.runInNewContext(`(${functionSource})`, {
    requestNativeFetch: async (_path, body) => ({
      value: body.key === "local-projects"
        ? { live: { rootPaths: ["/Users/example/live"] } }
        : [{
          id: "live-remote",
          hostId: "remote-ssh-discovered:live",
          remotePath: "/srv/live",
          label: "Live Remote",
        }],
    }),
    window: {
      electronBridge: {
        getInitialSidebarBootstrap: async () => ({
          globalStateEntries: [
            {
              key: "local-projects",
              value: { stale: { rootPaths: ["/Users/example/stale"] } },
            },
            {
              key: "remote-projects",
              value: [{
                id: "stale-remote",
                hostId: "remote-ssh-discovered:stale",
                remotePath: "/srv/stale",
              }],
            },
          ],
        }),
      },
    },
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify([...(await readCodexProjectMetadata()).entries()])),
    [
      ["live", {
        projectKind: "local",
        hostId: "local",
        workspacePath: "/Users/example/live",
      }],
      ["live-remote", {
        projectKind: "remote",
        workspacePath: "/srv/live",
        hostId: "remote-ssh-discovered:live",
        name: "Live Remote",
      }],
    ],
  );
});

test("successful empty Codex project state does not revive startup metadata", async () => {
  const functionSource = source.slice(
    source.indexOf("async function readCodexProjectMetadata"),
    source.indexOf("\n\n  async function activeNativeWorkspaceRoots"),
  );
  const bootstrap = {
    globalStateEntries: [
      {
        key: "local-projects",
        value: { stale: { rootPaths: ["/Users/example/stale"] } },
      },
      {
        key: "remote-projects",
        value: [{
          id: "stale-remote",
          hostId: "remote-ssh-discovered:stale",
          remotePath: "/srv/stale",
        }],
      },
    ],
  };
  const loadMetadata = (requestNativeFetch) => vm.runInNewContext(`(${functionSource})`, {
    requestNativeFetch,
    window: {
      electronBridge: { getInitialSidebarBootstrap: async () => bootstrap },
    },
  });

  for (const requestNativeFetch of [
    async () => null,
    async () => ({ value: null }),
    async (_path, body) => ({ value: body.key === "local-projects" ? {} : [] }),
  ]) {
    assert.deepEqual(
      JSON.parse(JSON.stringify([...(await loadMetadata(requestNativeFetch)()).entries()])),
      [],
    );
  }
});

test("new Codex conversations resolve projects added after startup", async () => {
  const functionSource = source.slice(
    source.indexOf("async function nativeProjectContext"),
    source.indexOf("\n\n  async function resolveNativeProject"),
  );
  const nativeProjectContext = vm.runInNewContext(`(${functionSource})`, {
    requestNativeFetch: async () => ({
      value: {
        "live-project": { rootPaths: ["/Users/example/live"] },
      },
    }),
    window: {
      electronBridge: {
        getInitialSidebarBootstrap: async () => ({
          globalStateEntries: [{
            key: "local-projects",
            value: { stale: { rootPaths: ["/Users/example/stale"] } },
          }],
        }),
      },
    },
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify((await nativeProjectContext()).projects)),
    [{ id: "live-project", rootPaths: ["/Users/example/live"] }],
  );
});

test("new Codex conversations only use startup projects when the live request is unavailable", async () => {
  const functionSource = source.slice(
    source.indexOf("async function nativeProjectContext"),
    source.indexOf("\n\n  async function resolveNativeProject"),
  );
  const bootstrap = {
    globalStateEntries: [{
      key: "local-projects",
      value: { stale: { rootPaths: ["/Users/example/stale"] } },
    }],
  };
  const loadContext = (response) => vm.runInNewContext(`(${functionSource})`, {
    requestNativeFetch: async () => response,
    window: {
      electronBridge: { getInitialSidebarBootstrap: async () => bootstrap },
    },
  });

  for (const response of [null, { value: null }, { value: {} }, { value: [] }]) {
    assert.deepEqual(
      JSON.parse(JSON.stringify((await loadContext(response)()).projects)),
      [],
    );
  }
  assert.deepEqual(
    JSON.parse(JSON.stringify((await loadContext(undefined)()).projects)),
    [{ id: "stale", rootPaths: ["/Users/example/stale"] }],
  );
});

test("native root canonicalization follows the filesystem's case sensitivity", async () => {
  const start = source.indexOf("function normalizeNativeRootPath");
  const functionSource = source.slice(
    start,
    source.indexOf("\n\n  function readCodexProjects", start),
  );
  const roots = [
    "/private/tmp/LOCAL344-default/Project",
    "/private/tmp/local344-default/project",
    "/Volumes/LOCAL344CASE/Project",
    "/Volumes/LOCAL344CASE/project",
  ];
  const loadCanonicalizer = (requestNativeFetch) => vm.runInNewContext(`(() => {
    ${functionSource}
    return { normalizeNativeRootPath, canonicalNativeRootPaths };
  })()`, { requestNativeFetch });
  const calls = [];
  const canonicalizer = loadCanonicalizer(async (path, body) => {
    calls.push({ path, body: JSON.parse(JSON.stringify(body)) });
    return {
      canonicalPathByRoot: {
        [roots[0]]: roots[0],
        [roots[1]]: roots[0],
        [roots[2]]: roots[2],
        [roots[3]]: roots[3],
      },
    };
  });
  const canonicalRoots = await canonicalizer.canonicalNativeRootPaths(roots);

  assert.equal(canonicalRoots[0], canonicalRoots[1]);
  assert.notEqual(canonicalRoots[2], canonicalRoots[3]);
  assert.notEqual(
    canonicalizer.normalizeNativeRootPath(roots[2]),
    canonicalizer.normalizeNativeRootPath(roots[3]),
  );
  assert.deepEqual(calls, [{
    path: "workspace-root-options",
    body: { hostId: "local", canonicalizeRoots: roots },
  }]);

  const unavailable = loadCanonicalizer(async () => undefined);
  assert.deepEqual(
    JSON.parse(JSON.stringify(await unavailable.canonicalNativeRootPaths([roots[2], roots[3]]))),
    [roots[2], roots[3]],
  );
  const missingMapping = loadCanonicalizer(async () => ({
    canonicalPathByRoot: { [roots[0]]: "/private/tmp/LOCAL344-default/Project" },
  }));
  assert.deepEqual(
    JSON.parse(JSON.stringify(await missingMapping.canonicalNativeRootPaths([roots[0], roots[1]]))),
    [roots[0], roots[1]],
  );
});

test("native project resolution gives the explicit project ID priority over path candidates", async () => {
  const functionSource = source.slice(
    source.indexOf("async function resolveNativeProject"),
    source.indexOf("\n\n  async function ensureProjectRows"),
  );
  let canonicalCalls = 0;
  const resolveNativeProject = vm.runInNewContext(`(${functionSource})`, {
    nativeProjectContext: async () => ({
      projects: [
        { id: "wrong", rootPaths: ["/Volumes/LOCAL344CASE/project"] },
        { id: "expected", rootPaths: ["/Volumes/LOCAL344CASE/Project"] },
      ],
    }),
    normalizeNativeRootPath: (value) => String(value || "").replace(/\/+$/, ""),
    canonicalNativeRootPaths: async () => { canonicalCalls += 1; return []; },
  });

  assert.deepEqual(
    JSON.parse(JSON.stringify(
      await resolveNativeProject("expected", "/Volumes/LOCAL344CASE/project"),
    )),
    { projectId: "expected", targetRoot: "/Volumes/LOCAL344CASE/project" },
  );
  assert.equal(canonicalCalls, 0);
});

test("native project confirmation composes exact IDs, root availability, and canonical roots", async () => {
  const normalizeStart = source.indexOf("function normalizeNativeRootPath");
  const canonicalSource = source.slice(
    normalizeStart,
    source.indexOf("\n\n  function readCodexProjects", normalizeStart),
  );
  const waitStart = source.indexOf("async function waitForNativeProject");
  const waitSource = source.slice(
    waitStart,
    source.indexOf("\n\n  async function createThreadForTask", waitStart),
  );
  const loadWait = ({ projectId, activeWorkspace, canonicalPathByRoot }) => {
    let now = 0;
    const canonicalCalls = [];
    const api = vm.runInNewContext(`(() => {
      ${canonicalSource}
      ${waitSource}
      return { waitForNativeProject };
    })()`, {
      Date: { now: () => now },
      activeNativeWorkspaceRoots: async () => activeWorkspace,
      hostText: (_chinese, english) => english,
      requestNativeFetch: async (path, body) => {
        canonicalCalls.push({ path, body: JSON.parse(JSON.stringify(body)) });
        return canonicalPathByRoot === undefined ? undefined : { canonicalPathByRoot };
      },
      selectedNativeProjectId: async () => projectId,
      window: {
        setTimeout(resolve) { now = 8_001; resolve(); },
      },
    });
    return { waitForNativeProject: api.waitForNativeProject, canonicalCalls };
  };

  const unavailable = loadWait({
    projectId: "expected",
    activeWorkspace: { available: false, roots: [] },
  });
  assert.equal(
    await unavailable.waitForNativeProject("/Volumes/LOCAL344CASE/Project", "expected"),
    "expected",
  );
  assert.deepEqual(unavailable.canonicalCalls, []);

  const defaultTarget = "/private/tmp/LOCAL344-default/Project";
  const defaultActive = "/private/tmp/local344-default/project";
  const canonicalMatch = loadWait({
    projectId: "expected",
    activeWorkspace: { available: true, roots: [defaultActive] },
    canonicalPathByRoot: {
      [defaultTarget]: defaultTarget,
      [defaultActive]: defaultTarget,
    },
  });
  assert.equal(
    await canonicalMatch.waitForNativeProject(defaultTarget, "expected"),
    "expected",
  );
  assert.deepEqual(canonicalMatch.canonicalCalls, [{
    path: "workspace-root-options",
    body: { hostId: "local", canonicalizeRoots: [defaultTarget, defaultActive] },
  }]);

  const emptyRoots = loadWait({
    projectId: "expected",
    activeWorkspace: { available: true, roots: [] },
    canonicalPathByRoot: {},
  });
  await assert.rejects(
    emptyRoots.waitForNativeProject("/Volumes/LOCAL344CASE/Project", "expected"),
  );

  const sensitiveTarget = "/Volumes/LOCAL344CASE/Project";
  const sensitiveOther = "/Volumes/LOCAL344CASE/project";
  const mismatch = loadWait({
    projectId: "expected",
    activeWorkspace: { available: true, roots: [sensitiveOther] },
    canonicalPathByRoot: {
      [sensitiveTarget]: sensitiveTarget,
      [sensitiveOther]: sensitiveOther,
    },
  });
  await assert.rejects(mismatch.waitForNativeProject(sensitiveTarget, "expected"));

  const duplicateProject = loadWait({
    projectId: "duplicate",
    activeWorkspace: { available: true, roots: [defaultTarget] },
    canonicalPathByRoot: { [defaultTarget]: defaultTarget },
  });
  assert.equal(
    await duplicateProject.waitForNativeProject(defaultTarget, "expected"),
    "duplicate",
  );
  assert.deepEqual(duplicateProject.canonicalCalls, [{
    path: "workspace-root-options",
    body: { hostId: "local", canonicalizeRoots: [defaultTarget, defaultTarget] },
  }]);
});

test("SSH task project selection uses its stable ID and local project IDs use bootstrap keys", () => {
  assert.match(source, /row = projectRowById\(projectId\)/);
  assert.doesNotMatch(source, /projectRowForTask|projectRowByLabel/);
  assert.match(source, /Object\.entries\(localProjects\)/);
  assert.match(source, /\[\{ \.\.\.project, id \}\]/);
});

test("cleanup removes observers, listeners, timers and owned DOM", () => {
  assert.match(source, /observer\?\.disconnect\(\)/);
  assert.match(source, /window\.removeEventListener\("message", onFrameMessage\)/);
  assert.match(source, /detachNativeNavigation\?\.\(\)/);
  assert.doesNotMatch(source, /onNativeRouteChange|NATIVE_HISTORY_LABELS|NATIVE_DESTINATION_COMMAND_LABELS/);
  assert.match(source, /window\.clearTimeout\(reattachTimer\)/);
  assert.match(source, /data-codex-panel-owned/);
  assert.match(source, /delete window\[SENTINEL_KEY\]/);
});

test("host integration stays thin", () => {
  assert.match(source, /new MutationObserver\(scheduleRefresh\)/);
  assert.match(source, /type: "panel:host-context"/);
  assert.match(source, /type: "panel:theme"/);
  assert.match(source, /type: "navigate-to-route"/);
  assert.doesNotMatch(source, /__codexSessionDeleteBridge/);
  assert.equal((source.match(/import\s*\(/g) || []).length, 1, "only the native project catalog imports a host module");
  assert.doesNotMatch(source, /window\.fetch\s*=/);
});

test("Panel immediately reuses a ready frame and rechecks on a native account notification", async () => {
  const { JSDOM } = await import("jsdom");
  const { window } = new JSDOM('<section id="page"><div id="status"></div></section>', { url: "https://codex.invalid/" });
  const { document } = window;
  const page = document.getElementById("page");
  const status = document.getElementById("status");
  const functions = [
    source.slice(source.indexOf("  function showLoading()"), source.indexOf("  function cancelFrameReadyWaiters")),
    source.slice(source.indexOf("  function loadPanelFrame("), source.indexOf("  function managedPanelOrigin(")),
    source.slice(source.indexOf("  function frameMatchesPanelUrl("), source.indexOf("  function onHostResponse(")),
    source.slice(source.indexOf("  async function preparePanel("), source.indexOf("  function restoreNativeContent()")),
    source.slice(source.indexOf("  function closePanel("), source.indexOf("  function connectNativeNavigation()")),
  ].join("\n");
  let connected = false, attempts = 0, captures = 0, loads = 0;
  const initialContext = { user: { id: "first-user" }, projects: [{ id: "fixture-project" }] };
  let context = initialContext;
  let service = Promise.resolve();
  let frameLoad = Promise.resolve();
  const publications = [];
  const api = vm.runInNewContext(`(() => {
    let active = true, destroyed = false, openGeneration = 1, frameReady = false;
    let frame = null, framePanelUrl = "", frameCapability = "", frameChallenge = "";
    let panelOrigin = "", frameOrigin = "";
    const dragRegion = null, noDragLeft = null, noDragRight = null;
    let hostContextSnapshot = {}, currentCodexUser = null, lastFocusedElement = null;
    let accountNeedsConfirmation = false;
    const waitForFrameReady = async () => { frameReady = true; };
    const postHostContext = () => publications.push([currentCodexUser?.id, frame.hidden, hostContextSnapshot?.projects?.[0]?.id]);
    ${functions}
    window.addEventListener("message", onCodexAccountNotification);
    return { prepare: () => preparePanel(++openGeneration), reloadFrame, showPanel, closePanel };
  })()`, {
    window, document, page, status, publications, URL, crypto,
    FRAME_ID: "fixture-frame",
    FRAME_REFRESH_PARAM: "__codex_panel_refresh",
    resolvePanelUrl: () => new URL("http://127.0.0.1:1"),
    hasLiveHostBinding: () => connected,
    requestHostEnsure: async () => { attempts++; await service; return { restarted: false }; },
    isTrustedPanelOrigin: () => true,
    captureHostContext: async () => { captures++; return context; },
    usesPrivateFrame: () => true,
    cancelFrameReadyWaiters() {}, challengeFrameDocument() {},
    requestHostLoadFrame: async () => {
      loads++;
      if (!connected) throw Error("bridge unavailable");
      await frameLoad;
    },
    closeNativeBrowserPanel() {}, ensureEntry() {}, mountActivePage() { page.hidden = false; }, syncEntryState() {},
    restoreNativeContent() {}, restoreNativeBrowserPanel() {}, restoreNativeRailIcons() {}, readHostContext() { return { projects: [] }; },
    connectNativeNavigation() { throw Error("retry must not navigate"); },
  });
  try {
    await api.prepare();
    assert.match(status.textContent, /启动或重启服务/);
    for (const expectedAttempts of [2, 3]) {
      status.querySelector("button").click();
      assert.equal(status.textContent, "正在启动任务面板…");
      await new Promise(setImmediate);
      assert.equal(attempts, expectedAttempts);
      assert.equal(page.querySelector("iframe").hidden, true);
      assert.equal(status.querySelector("button").textContent, "重新加载");
    }
    connected = true;
    status.querySelector("button").click();
    await new Promise(setImmediate);
    assert.equal(attempts, 4);
    assert.equal(loads, 4);
    assert.equal(status.hidden, true);
    assert.equal(page.querySelector("iframe").hidden, false);

    assert.equal(api.reloadFrame(), true);
    await new Promise(setImmediate);
    const cachedFrame = page.querySelector("iframe");
    const pendingChecks = Promise.withResolvers();
    service = context = pendingChecks.promise;
    api.closePanel(false);
    assert.equal(page.hidden, true);
    api.showPanel();
    assert.equal(page.hidden, false);
    assert.equal(status.hidden, true);
    assert.equal(cachedFrame.hidden, false, "reveal the ready frame synchronously");
    await new Promise(setImmediate);
    assert.equal(attempts, 4, "opening a ready frame should not check the service again");
    assert.equal(captures, 4, "opening a ready frame should not reread account or projects");
    assert.equal(loads, 5);
    assert.equal(page.querySelector("iframe"), cachedFrame, "reuse the cache-busted frame");
    assert.deepEqual([...publications.at(-1)], ["first-user", false, "fixture-project"]);
    pendingChecks.resolve();

    const notifyAccount = (source = window) => window.dispatchEvent(new window.MessageEvent("message", {
      source, origin: window.location.origin,
      data: { type: "mcp-notification", hostId: "local", method: "account/updated" },
    }));
    notifyAccount(cachedFrame.contentWindow);
    assert.equal(page.querySelector("iframe"), cachedFrame);

    const accountRead = Promise.withResolvers();
    context = accountRead.promise;
    notifyAccount();
    assert.equal(cachedFrame.hidden, true, "hide the old actor while native identity is unconfirmed");
    accountRead.resolve(initialContext);
    await new Promise(setImmediate);
    assert.equal(page.querySelector("iframe"), cachedFrame, "keep the frame when rechecking confirms the same actor");
    assert.equal(cachedFrame.hidden, false);
    assert.equal(attempts, 5);
    assert.equal(captures, 5);
    assert.equal(loads, 5);

    for (const [user, closed] of [[{ id: "next-user" }, false], [undefined, true]]) {
      const previousFrame = page.querySelector("iframe");
      const nextFrameLoad = Promise.withResolvers();
      frameLoad = nextFrameLoad.promise;
      context = { user };
      if (closed) api.closePanel(false);
      const previousAttempts = attempts;
      notifyAccount();
      assert.equal(previousFrame.hidden, true, "hide the old frame as soon as an account notification arrives");
      if (closed) {
        assert.equal(attempts, previousAttempts);
        api.showPanel();
      }
      await new Promise(setImmediate);
      assert.equal(attempts, previousAttempts + 1);
      assert.equal(status.hidden, false);
      assert.equal(status.textContent, "正在启动任务面板…");
      assert.equal(previousFrame.isConnected, false, "retire the old frame after confirming a different account");
      assert.equal(page.querySelector("iframe").hidden, true);
      nextFrameLoad.resolve();
      await new Promise(setImmediate);
      assert.equal(publications.at(-1)[0], user?.id);
      assert.equal(publications.at(-1)[1], true);
      assert.equal(publications.at(-1)[2], undefined, "do not fall back to the previous account's projects");
      assert.equal(status.hidden, true);
      assert.equal(page.querySelector("iframe").hidden, false);
    }
  } finally {
    window.close();
  }
});

test("Panel participates in the native memory router and restores its original methods", async () => {
  const { JSDOM } = await import("jsdom");
  const { act, createElement, createContext } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const dom = new JSDOM('<div id="root"></div><main><section id="native"></section><section id="panel" hidden></section></main>');
  const previousWindow = globalThis.window;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window = dom.window;
  const { document } = dom.window;
  const native = document.getElementById("native");
  const panel = document.getElementById("panel");
  let nextKey = 0;
  const entries = [{ key: "initial", pathname: "/local/task-1", search: "?view=review", hash: "", state: { prefillPrompt: "do not replay" } }];
  let index = 0, renderCount = 0;
  const render = () => { native.textContent = navigator.location.pathname; renderCount++; };
  // Same contract as Codex's MemoryRouter: one React listener; location changes synchronously.
  const navigator = {
    get location() { return entries[index]; },
    push(path, state) { entries.splice(++index, entries.length, { ...path, state, key: String(++nextKey) }); render(); },
    replace(path, state) { entries[index] = { ...path, state, key: String(++nextKey) }; render(); },
    go(delta) { index = Math.max(0, Math.min(entries.length - 1, index + delta)); render(); },
    listen() { throw Error("must not replace React's listener"); },
  };
  const originals = { push: navigator.push, replace: navigator.replace, go: navigator.go };
  const root = createRoot(document.getElementById("root"));
  const NavigationContext = createContext(null);
  await act(() => root.render(createElement(NavigationContext.Provider, { value: { navigator } }, createElement("aside"))));
  const start = source.indexOf("  function connectNativeNavigation()");
  const end = source.indexOf("  function scheduleRefresh()", start);
  const api = vm.runInNewContext(`(() => {
    let nativeNavigator = null, detachNativeNavigation = null, lastNativeLocation = null, active = false, destroyed = false, lastNativeThreadId = "";
    const panelLocationKeys = new Set(); let pendingPanelNavigation = false, pendingPanelClose = null;
    const PANEL_ROUTE_STATE = "__codexPanel";
    const normalizeThreadId = value => value;
    const publishPendingThreadAssociation = () => {};
    const syncQuickPhrases = () => {};
    const showPanel = () => { active = true; panel.hidden = false; native.hidden = true; };
    const closePanel = () => { active = false; panel.hidden = true; native.hidden = false; };
    ${source.slice(start, end)}
    return { openPanel, leavePanel, closePanel, syncNativeNavigation, detach: () => detachNativeNavigation(), thread: () => lastNativeThreadId };
  })()`, { document, panel, native });
  const visible = (isPanel, pathname) => {
    assert.equal(panel.hidden, !isPanel);
    assert.equal(native.hidden, isPanel);
    assert.equal(navigator.location.pathname, pathname);
  };
  try {
    api.openPanel();
    visible(true, "/local/task-1");
    assert.equal(navigator.location.search, "?view=review");
    assert.equal(navigator.location.state.prefillPrompt, undefined);
    api.openPanel();
    assert.equal(entries.length, 2, "opening an active Panel does not add history");
    navigator.go(-1);
    visible(false, "/local/task-1");
    navigator.go(1);
    visible(true, "/local/task-1");
    navigator.push({ pathname: "/automations", search: "", hash: "" });
    visible(false, "/automations");
    navigator.go(-1);
    visible(true, "/local/task-1");
    navigator.go(1);
    visible(false, "/automations");
    api.openPanel();
    navigator.replace({ pathname: "/local/task-2", search: "", hash: "" });
    visible(false, "/local/task-2");
    assert.equal(api.thread(), "task-2");
    navigator.go(-1);
    api.openPanel();
    assert.equal(entries.length, 4, "opening Panel after Back discards the forward destination");
    api.leavePanel();
    visible(false, "/automations");
    navigator.go(1);
    visible(true, "/automations");
    assert.equal(renderCount, 12, "each action invokes native navigation exactly once");
    api.closePanel();
    api.syncNativeNavigation();
    visible(false, "/automations");
    api.detach();
    assert.equal(navigator.push, originals.push);
    assert.equal(navigator.replace, originals.replace);
    assert.equal(navigator.go, originals.go);
  } finally {
    await act(() => root.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    globalThis.window = previousWindow;
    dom.window.close();
  }
});

test("conversation content frames can host Panel when they include the native header", () => {
  const findPageHostSource = source.slice(
    source.indexOf("const pageViewportSelector"),
    source.indexOf("function findPageMount"),
  );
  const conversationFrame = {
    kind: "conversation-frame",
    getBoundingClientRect: () => ({ top: 0, width: 1_000, height: 800 }),
  };
  const viewport = {
    children: [conversationFrame],
    querySelector: () => null,
    getBoundingClientRect: () => ({ top: 0, width: 1_000, height: 800 }),
  };
  const nativeHeader = {
    getBoundingClientRect: () => ({ bottom: 48 }),
  };
  const document = {
    querySelectorAll: () => [{ getBoundingClientRect: () => ({ width: 0, height: 0 }) }, viewport],
    querySelector: (selector) => {
      if (selector === "[data-app-shell-main-content-layout]") return viewport;
      if (selector === "main > header") return nativeHeader;
      return null;
    },
  };
  const findPageHost = vm.runInNewContext(`(() => { ${findPageHostSource} return findPageHost; })()`, { document, page: null });

  assert.equal(findPageHost().kind, "conversation-frame");
});


test("private Panel uses CDP while ordinary Panel retains loopback permission", () => {
  assert.match(source, /requestHostLoadFrame\(frameRequest\)/);
  assert.match(source, /if \(usesPrivateFrame\(\)\) await requestHostLoadFrame\(frameRequest\)/);
  assert.match(source, /local-network-access; loopback-network; local-network/);
  assert.match(source, /if \(!usesPrivateFrame\(\)\)[\s\S]*?panel:frame-awaiting-challenge[\s\S]*?postFrameChallenge\(\)/);
});


test("entry recognizes known Plugins labels and structurally anchors an unenumerated locale", () => {
  const normalizedLabelSource = source.slice(
    source.indexOf("function normalizedLabel"),
    source.indexOf("\n\n  function normalizeThreadId"),
  );
  const referenceSource = source.slice(
    source.indexOf("function buttonMatches"),
    source.indexOf("\n\n  function replaceEntryIcon"),
  );
  let currentButtons;
  let currentSection;
  const scroll = {
    closest: () => null, getBoundingClientRect: () => ({height:30}),
    querySelector: (selector) => selector === "[data-app-action-sidebar-section]" ? currentSection : null,
    querySelectorAll: (selector) => selector.startsWith("button") ? currentButtons : [],
  };
  const findReferenceButton = vm.runInNewContext(`(() => {
    const EXPLORE_LABELS = ["探索", "explore"];
    const PLUGIN_LABELS = ["插件", "外掛程式", "plugins", "プラグイン"];
    const OWNED_ATTRIBUTE = "data-codex-panel-owned";
    ${normalizedLabelSource}
    ${referenceSource}
    return findReferenceButton;
  })()`, {
    document: { querySelectorAll: (selector) => selector === "[data-app-action-sidebar-scroll]" ? [scroll] : [] },
  });

  for (const textContent of ["插件", "外掛程式", "プラグイン", "Plugins"]) {
    const currentButton = {
      textContent,
      closest: () => null, getBoundingClientRect: () => ({height:30}),
      getAttribute: () => null,
      parentElement: {},
    };
    currentButtons = [currentButton];
    currentSection = null;
    assert.equal(findReferenceButton(), currentButton);
  }

  const topButton = (textContent, top, owned = false) => ({
    textContent,
    closest: () => null,
    getAttribute: (name) => name === "data-codex-panel-owned" && owned ? "true" : null,
    getBoundingClientRect: () => ({ top, bottom: top + 30, height: 30 }),
    parentElement: {},
  });
  const unenumeratedPlugin = topButton("Приклучоци", 160);
  currentButtons = [
    topButton("Барања за повлекување", 100),
    topButton("Локации", 120),
    topButton("Закажано", 140),
    unenumeratedPlugin,
    topButton("Panel", 180, true),
  ];
  currentSection = { getBoundingClientRect: () => ({ top: 200 }) };
  assert.equal(findReferenceButton(), unenumeratedPlugin);
});

test("Panel follows Data Router navigation without navigator.location and unsubscribes", async () => {
  let nextKey = 0;
  const entries = [{ key: "initial", pathname: "/local/task-1", search: "", hash: "", state: null }];
  let index = 0;
  const listeners = new Set();
  const router = {
    get state() { return { location: entries[index] }; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async navigate(path, options) {
      // 模拟新版导航异步提交，不能把调用 navigate 当成页面已经切换。
      await Promise.resolve();
      if (typeof path === "number") index += path;
      else entries.splice(++index, entries.length, { ...path, state: options?.state, key: String(++nextKey) });
      listeners.forEach((listener) => listener(router.state));
    },
  };
  const surface = { __reactFiber$fixture: {
    memoizedProps: { navigator: { push() {}, replace() {}, go() {} } },
    return: { memoizedProps: { router }, return: null },
  } };
  const start = source.indexOf("  function connectNativeNavigation()");
  const end = source.indexOf("  function scheduleRefresh()", start);
  const api = vm.runInNewContext(`(() => {
    let nativeNavigator = null, detachNativeNavigation = null, lastNativeLocation = null;
    let active = false, destroyed = false, lastNativeThreadId = "";
    const panelLocationKeys = new Set(); let pendingPanelNavigation = false, pendingPanelClose = null;
    const PANEL_ROUTE_STATE = "__codexPanel";
    const normalizeThreadId = (id) => id;
    function showPanel() { active = true; }
    function closePanel() { active = false; }
    function publishPendingThreadAssociation() {}
    function syncQuickPhrases() {}
    ${source.slice(start, end)}
    return { openPanel, leavePanel, visible: () => active, detach: () => detachNativeNavigation() };
  })()`, { document: { querySelector: () => surface } });
  api.openPanel();
  assert.equal(api.visible(), false);
  await Promise.resolve();
  assert.equal(api.visible(), true);
  api.openPanel();
  assert.equal(entries.length, 2);
  api.leavePanel();
  await Promise.resolve();
  assert.equal(api.visible(), false);
  await router.navigate(1);
  assert.equal(api.visible(), true);
  await router.navigate({ pathname: "/automations", search: "", hash: "" });
  assert.equal(api.visible(), false);
  api.detach();
  assert.equal(listeners.size, 0);
});

test("Panel replaces a cloned pet avatar with its own board icon", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM('<button><span class="icon-leading-slot"><div data-codex-pet-id="pet" style="background-image:url(pet.png)"></div></span><span>任务面板</span></button>');
  try {
    const { document } = dom.window;
    const start = source.indexOf("  function replaceEntryIcon(");
    const end = source.indexOf("  function createEntry(", start);
    const replaceIcon = vm.runInNewContext(`(${source.slice(start, end).trim()})`, { document });
    const button = document.querySelector("button");
    replaceIcon(button);
    assert.equal(button.querySelector("[data-codex-pet-id]"), null);
    assert.equal(button.querySelector("svg").namespaceURI, "http://www.w3.org/2000/svg");
    assert.equal(button.querySelector("svg").getAttribute("aria-hidden"), "true");
    assert.equal(button.querySelectorAll("svg rect, svg path").length, 3);
    replaceIcon(button);
    assert.equal(button.querySelectorAll("svg").length, 1);
    assert.equal(button.textContent.trim(), "任务面板");
  } finally {
    dom.window.close();
  }
});

test("native project reads use Rspack services without legacy asset names", async () => {
  let selection = { type: "local", projectId: "before" };
  const services = {
    projectCatalog: {
      readSelection: async () => selection,
      readLocalProjects: async () => ({ fixture: { rootPaths: ["/disposable/project"] } }),
      readRemoteProjects: async () => [],
    },
  };
  const start = source.indexOf("  let nativeDesktopServicesPromise;");
  const code = source.slice(start, source.indexOf("  async function readCodexProjectMetadata(", start));
  const roots = source.slice(source.indexOf("  async function activeNativeWorkspaceRoots("), source.indexOf("  function readCodexProjects("));
  const wait = source.slice(source.indexOf("  async function waitForNativeProject("), source.indexOf("  async function selectNativeWorktree("));
  const api = vm.runInNewContext(`(() => {
    ${code}
    ${roots}
    ${wait}
    return { requestNativeFetch, selectedNativeProjectId, waitForNativeProject };
  })()`, {
    window: {
      __codexPanelRspack__: {
        nativeServices: { desktopServices: { id: "native-services", exportName: "renamedServiceExport" } },
        async loadModule(id) {
          assert.equal(id, "native-services");
          return { renamedServiceExport: services };
        },
      },
    },
  });
  api.requestNativeFetch.nativeFetchUnavailable = true;
  assert.equal(await api.selectedNativeProjectId(), "before");
  selection = { type: "local", projectId: "fixture" };
  assert.equal(await api.selectedNativeProjectId(), "fixture");
  assert.deepEqual((await api.requestNativeFetch("active-workspace-roots", {})).roots, ["/disposable/project"]);
  assert.equal(await api.waitForNativeProject("/disposable/project", "fixture"), "fixture");
});

test("Codex update checks read the account through the native account manager on Build 36969", async () => {
  const bridge = await readFile(new URL("../runtime/src/injector/assets/app_server_0.js", import.meta.url), "utf8");
  const start = source.indexOf("  let nativeDesktopServicesPromise;");
  const serviceSource = source.slice(start, source.indexOf("  async function requestNativeFetch(", start));
  const hosts = [];
  let requests = 0;
  let releasedRequests = 0;
  let releasedClients = 0;
  let releasedManagers = 0;
  let legacyCalls = 0;
  const account = {
    getAccount() {
      requests++;
      return Object.assign(Promise.resolve({ account: { planType: "pro" } }), {
        [Symbol.dispose]() { releasedRequests++; },
      });
    },
    [Symbol.dispose]() { releasedClients++; },
  };
  const openAccount = hostId => { hosts.push(hostId); return account; };
  const appServices = {
    projectCatalog: { readSelection() {}, readLocalProjects() {}, readRemoteProjects() {} },
    appServerManagers: {
      openAccount,
      dup: () => ({ openAccount, [Symbol.dispose]() { releasedManagers++; } }),
    },
  };
  const window = {
    __codexPanelRspack__: { require: { c: { desktop: { exports: { appServices } } } } },
    setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
    electronBridge: { async sendMessageFromView() {
      legacyCalls++;
      throw new Error("HTTP requests must use the HTTP fetch service.");
    } },
  };
  const context = vm.createContext({ window, document: { readyState: "complete" } });
  window.__codexPanelInjection__ = vm.runInContext(`${serviceSource}; ({ requestNativeAppServer })`, context);
  const input = {
    requestId: "update-fixture", hostId: "local", method: "account/read",
    params: { refreshToken: false }, timeoutMs: 1000,
  };
  const request = bridge.replace(/__JSON_(\w+)__/g, (_, key) => JSON.stringify(input[key]));
  const reply = await vm.runInContext(request, context);
  assert.equal(reply.ok, true, reply.error);
  assert.equal(reply.result.account.planType, "pro");
  assert.deepEqual(hosts, ["local"]);
  assert.equal(requests, 1);
  assert.equal(legacyCalls, 0);
  assert.equal(releasedRequests, 1);
  assert.equal(releasedClients, 1);
  assert.equal(releasedManagers, 1);
});

test("native services discovered after connection can be used without reloading Panel", async () => {
  const start = source.indexOf("  let nativeDesktopServicesPromise;");
  const end = source.indexOf("  async function requestNativeFetch(", start);
  const window = {};
  const readServices = vm.runInNewContext(`${source.slice(start, end)}; nativeDesktopServices`, {
    window, URL, location: { href: "app://-/index.html" }, document: { querySelectorAll: () => [] },
  });
  assert.equal(await readServices(), null);
  const services = { projectCatalog: { readSelection() {}, readLocalProjects() {}, readRemoteProjects() {} } };
  window.__codexPanelRspack__ = {
    nativeServices: { desktopServices: { id: "services", exportName: "app" } },
    loadModule: async () => ({ app: services }),
  };
  assert.equal(await readServices(), services);
});

test("native project reads use the live catalog when legacy fetch handlers were removed", async () => {
  const projects = { fixture: { rootPaths: ["/disposable/project"] } };
  let selection = { type: "local", projectId: "before" };
  const catalog = {
    readSelection: async () => selection,
    readLocalProjects: async () => projects,
    readRemoteProjects: async () => [],
  };
  let imports = 0;
  const rootCalls = [];
  const workspaceRoots = { read: async (requestId, body) => {
    assert.equal(typeof requestId, "string");
    rootCalls.push(body);
    return { canonicalPathByRoot: { "/disposable/link": "/disposable/project" } };
  } };
  const start = source.indexOf("  let nativeDesktopServicesPromise;");
  const code = source.slice(start, source.indexOf("  async function readCodexProjectMetadata(", start));
  const api = vm.runInNewContext(`(() => {
    ${code.replaceAll("import(url)", "importModule(url)")}
    return { requestNativeFetch, selectedNativeProjectId };
  })()`, {
    URL, crypto, setTimeout, clearTimeout,
    performance: { getEntriesByType: () => [
      { name: "app://-/classic-script.js" },
    ] },
    document: { querySelectorAll: () => [
      { src: "https://unrelated.example/ignore.js" },
      { src: "app://-/modules/unavailable" },
      { src: "app://-/modules/current-services?v=fixture" },
    ] },
    location: { href: "app://-/index.html", origin: "app://-" },
    importModule: async url => {
      if (url === "app://-/modules/unavailable") throw new Error("Fixture module unavailable");
      assert.equal(url, "app://-/modules/current-services?v=fixture");
      imports++;
      return { changedExportName: { projectCatalog: catalog, workspaceRoots } };
    },
    window: {
      setTimeout, clearTimeout,
      electronBridge: { sendMessageFromView: message => listener({ data: {
        type: "fetch-response", requestId: message.requestId, status: 432,
      } }) },
      addEventListener: (_, fn) => { listener = fn; }, removeEventListener() {},
    },
  });
  let listener;
  assert.equal(await api.selectedNativeProjectId(), "before");
  selection = { type: "local", projectId: "fixture" };
  assert.equal(await api.selectedNativeProjectId(), "fixture", "read selection live after navigation");
  assert.equal((await api.requestNativeFetch("get-global-state", { key: "local-projects" })).value, projects);
  assert.deepEqual((await api.requestNativeFetch("get-global-state", { key: "remote-projects" })).value, []);
  assert.deepEqual((await api.requestNativeFetch("active-workspace-roots", {})).roots, ["/disposable/project"]);
  selection = { type: "local", projectId: "missing" };
  assert.equal((await api.requestNativeFetch("active-workspace-roots", {})).roots.length, 0);
  const body = { hostId: "local", canonicalizeRoots: ["/disposable/link"] };
  const roots = await api.requestNativeFetch("workspace-root-options", body);
  assert.equal(roots.canonicalPathByRoot["/disposable/link"], "/disposable/project");
  assert.equal(rootCalls[0], body);
  assert.equal(imports, 1, "cache the service, not its selection or roots");
});

test("native project reads discover cached exports without executing other factories", async () => {
  const start = source.indexOf("  let nativeDesktopServicesPromise;");
  const code = source.slice(start, source.indexOf("  async function readCodexProjectMetadata(", start));
  const services = { projectCatalog: {
    readSelection: async () => ({ type: "local", projectId: "cached-project" }),
    readLocalProjects: async () => ({}),
    readRemoteProjects: async () => [],
  } };
  const load = () => { throw new Error("Unrequested factory executed"); };
  load.c = { initialized: { exports: { appServices: services } } };
  load.m = { unrelated() { throw new Error("Unrequested factory executed"); } };
  const api = vm.runInNewContext(`(() => {
    ${code}
    return { selectedNativeProjectId };
  })()`, { window: { __codexPanelRspack__: { require: load } } });
  assert.equal(await api.selectedNativeProjectId(), "cached-project");
});
