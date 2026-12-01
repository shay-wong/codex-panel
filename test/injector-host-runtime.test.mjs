import assert from "node:assert/strict";
import { test } from "node:test";

import {
  continueTaskConversation,
  findTaskConversations,
  findResidentInjectorPids,
  handleHostBindingPayload,
  injectionReadinessMatches,
  interruptNativeCodexThread,
  managedInjectorCommandMatches,
  reconcileInjectionRuntime,
  residentInjectorCommandMatches,
  restartResidentInjector,
  sameFrameDocumentUrl,
} from "../scripts/codex-injector-runtime.mjs";

test('shared execution continues the saved native thread with structured skills', async () => {
  const request = {
    threadId: 'shared-thread', targetRoot: '/disposable/worktree',
    codexProjectId: 'test-project', codexHostId: 'local', instruction: 'Execute TEST-2',
    skills: [{ name: 'implement', path: '/skills/implement/SKILL.md' }],
  };
  const calls = [];
  const call = async (method, params) => {
    calls.push([method, params]);
    return method === 'turn/start' ? { turn: { id: 'next-turn' } }
      : { thread: { id: request.threadId, cwd: request.targetRoot, status: { type: 'idle' } } };
  };
  const result = await continueTaskConversation(request, call);
  assert.equal(result.threadBinding.threadId, request.threadId);
  assert.deepEqual(calls.map(([method]) => method), ['thread/read', 'thread/resume', 'turn/start']);
  assert.equal(calls[2][1].input[1].type, 'skill');
  await assert.rejects(continueTaskConversation(request, async () => ({
    thread: { id: request.threadId, cwd: '/wrong-workspace' },
  })), /workspace does not match/);
  await assert.rejects(continueTaskConversation(request, async () => ({
    thread: { id: request.threadId, cwd: request.targetRoot, status: { type: 'active' } },
  })), /temporarily busy/);
  await assert.rejects(continueTaskConversation(request, async () => ({
    thread: { id: request.threadId, cwd: request.targetRoot, turns: [{ status: 'inProgress' }] },
  })), /temporarily busy/);
  await assert.rejects(continueTaskConversation(request, async (method, params) => {
    if (method === 'turn/start') throw new Error('Thread already has an active turn');
    return call(method, params);
  }), /temporarily busy/);
  await assert.rejects(continueTaskConversation(request, async (method, params) => {
    if (method === 'turn/start') throw new Error('connection timed out');
    return call(method, params);
  }), (error) => error.uncertain === true && error.threadId === request.threadId
    && !/connection|timed? out|temporar/i.test(error.message));
});
import { parsePanelAutomationHostRequest } from "../shared/panel-automation.mjs";

const currentAutomationRequest = {
  id: "host-request-1",
  action: "automation",
  requestId: "automation-request-1",
  operation: "ensure-active",
  panelProjectId: "local",
  codexProjectId: "codex-project",
  projectName: "Local",
  workspacePath: "/tmp/project",
  skillPath: "/tmp/manage-panel/SKILL.md",
  enabledByUser: true,
  quotaAware: false,
  intervalMinutes: 10,
  model: "gpt-5.6-sol",
  reasoningEffort: "ultra",
};

test("stored Codex conversations can be recovered by their exact issue identifier", async () => {
  const calls = [];
  const result = await findTaskConversations({
    codexHostId: "local",
    identifier: "TAPON-8776",
  }, async (method, params) => {
    calls.push([method, params]);
    if (method === "thread/list") {
      return {
        data: [
          { id: "matching-thread", name: "TAPON-8776 · Jira 规划", createdAt: 10 },
          { id: "wrong-thread", name: "TAPON-8776 notes", createdAt: 9 },
        ],
        nextCursor: null,
      };
    }
    return {
      thread: {
        id: params.threadId,
        cwd: params.threadId === "matching-thread" ? "/tmp/project" : "/tmp/other",
        turns: [{
          items: [{
            type: "userMessage",
            content: [{
              type: "text",
              text: params.threadId === "matching-thread"
                ? "规划 TAPON-8776"
                : "规划 TAPON-87760",
            }],
          }],
        }],
      },
    };
  });

  assert.deepEqual(result, {
    matches: [{
      threadId: "matching-thread",
      name: "TAPON-8776 · Jira 规划",
      cwd: "/tmp/project",
      createdAt: 10,
    }],
  });
  assert.deepEqual(calls[0], ["thread/list", {
    cursor: null,
    limit: 50,
    sortKey: "created_at",
    sortDirection: "desc",
    searchTerm: "TAPON-8776",
  }]);
});

test("native thread interruption targets only the active turn", async () => {
  const calls = [];
  const result = await interruptNativeCodexThread(
    { threadId: "thread-1", codexHostId: "local" },
    async (method, params) => {
      calls.push([method, params]);
      if (method === "thread/read") {
        return {
          thread: {
            turns: [
              { id: "turn-done", status: "completed" },
              { id: "turn-active", status: "inProgress" },
            ],
          },
        };
      }
      return {};
    },
  );

  assert.deepEqual(result, { interrupted: true, turnId: "turn-active" });
  assert.deepEqual(calls, [
    ["thread/read", { threadId: "thread-1", includeTurns: true }],
    ["turn/interrupt", { threadId: "thread-1", turnId: "turn-active" }],
  ]);
});

test("a binding call from the wrong execution context cannot reach native actions", async () => {
  const calls = [];
  const result = await handleHostBindingPayload(
    {
      payload: JSON.stringify({ id: "host-request-2", action: "ensure" }),
      executionContextId: 44,
    },
    {
      isAuthorizedContext: (executionContextId) => executionContextId === 12,
      parseAutomationRequest: () => null,
      ensure: async () => calls.push("ensure"),
      runAutomation: async () => calls.push("automation"),
      prefill: async () => calls.push("prefill"),
      sendResponse: async () => calls.push("response"),
    },
  );

  assert.deepEqual(result, { responded: false, accepted: false });
  assert.deepEqual(calls, []);
});

test("frame loading and external links require bounded authenticated values", async () => {
  const calls = [];
  const handlers = {
    parseAutomationRequest: () => null,
    ensure: async () => assert.fail("ensure must not run"),
    loadFrame: async (request) => calls.push(["load", request.frameCapability]),
    openExternal: async (request) => calls.push(["open", request.url]),
    runAutomation: async () => assert.fail("automation must not run"),
    prefill: async () => assert.fail("prefill must not run"),
    sendResponse: async (_executionContextId, response) => calls.push(["response", response.ok]),
  };

  await handleHostBindingPayload({
    payload: JSON.stringify({
      id: "load-request-1",
      action: "load-frame",
      frameName: "codex-panel-8f99fbb3-12d4-48af-8938-89f993fab008",
      frameCapability: "30c3d0c4-aa0f-4169-93c0-bb3da20bc654",
    }),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({
      id: "external-request-http",
      action: "open-external",
      url: "http://10.0.203.86:30842/projects",
    }),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({
      id: "external-request-1",
      action: "open-external",
      url: "https://example.com/review",
    }),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({
      id: "external-request-2",
      action: "open-external",
      url: "javascript:alert(1)",
    }),
    executionContextId: 12,
  }, handlers);

  assert.deepEqual(calls, [
    ["load", "30c3d0c4-aa0f-4169-93c0-bb3da20bc654"],
    ["response", true],
    ["open", "http://10.0.203.86:30842/projects"],
    ["response", true],
    ["open", "https://example.com/review"],
    ["response", true],
    ["response", false],
  ]);
});

test("legacy Taskboard frame names remain accepted during migration", async () => {
  const calls = [];
  await handleHostBindingPayload({
    payload: JSON.stringify({
      id: "legacy-load-request",
      action: "load-frame",
      frameName: "codex-taskboard-8f99fbb3-12d4-48af-8938-89f993fab008",
      frameCapability: "30c3d0c4-aa0f-4169-93c0-bb3da20bc654",
    }),
    executionContextId: 12,
  }, {
    parseAutomationRequest: () => null,
    loadFrame: async () => calls.push("load"),
    sendResponse: async (_executionContextId, response) => calls.push(response.ok),
  });
  assert.deepEqual(calls, ["load", true]);
});

test("composer prefill requires bounded Panel Skill metadata", async () => {
  const calls = [];
  const handlers = {
    parseAutomationRequest: () => null,
    prefill: async () => calls.push("prefill"),
    sendResponse: async (_executionContextId, response) => calls.push(response.ok),
  };
  const valid = {
    id: "prefill-request-1",
    action: "prefill-task-composer",
    instruction: "Continue issue LOCAL-1",
    skillName: "manage-panel",
    skillDisplayName: "Manage Panel",
    skillPath: "/tmp/manage-panel/SKILL.md",
  };

  await handleHostBindingPayload({
    payload: JSON.stringify(valid),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({ ...valid, id: "prefill-request-long", instruction: "x".repeat(12_500) }),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({ ...valid, id: "prefill-request-oversized", instruction: "x".repeat(16_385) }),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({ ...valid, id: "prefill-request-2", skillPath: "" }),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({ ...valid, id: "prefill-request-3", skillDisplayName: "x".repeat(1_025) }),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({
      ...valid,
      id: "prefill-request-skills",
      skillName: "",
      skillDisplayName: "",
      skillPath: "",
      skills: [
        {
          name: "manage-panel",
          displayName: "Manage Panel",
          path: "/tmp/manage-panel/SKILL.md",
        },
        {
          name: "implement",
          displayName: "Implement",
          path: "/tmp/implement/SKILL.md",
        },
      ],
    }),
    executionContextId: 12,
  }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({
      ...valid,
      id: "prefill-request-invalid-skills",
      skills: [{ name: "", displayName: "Implement", path: "/tmp/implement/SKILL.md" }],
    }),
    executionContextId: 12,
  }, handlers);

  assert.deepEqual(calls, [
    "prefill", true,
    "prefill", true,
    false,
    false,
    false,
    "prefill", true,
    false,
  ]);
});

test("SSH conversation confirmation, start, and attachment open require bounded host payloads", async () => {
  const calls = [];
  const handlers = {
    parseAutomationRequest: () => null,
    startConversation: async (request) => {
      calls.push(["start", request.taskId, request.codexHostId]);
      return { threadId: "thread-1" };
    },
    findConversations: async (request) => {
      calls.push(["find", request.codexHostId, request.identifier]);
      return { matches: [] };
    },
    confirmConversation: async (request) => calls.push(["confirm", request.threadId, request.identifier]),
    openAttachment: async (request) => calls.push(["attachment", request.filename]),
    sendResponse: async (_executionContextId, response) => calls.push(["response", response.ok]),
  };
  const conversation = {
    id: "remote-thread-request",
    action: "start-task-conversation",
    taskId: "task-1",
    previousThreadId: "",
    codexHostId: "ssh-host",
    targetRoot: "/srv/project",
    projectless: false,
    instruction: "Continue REMOTE-1",
    title: "REMOTE-1: Fix bridge",
  };
  const attachment = {
    id: "attachment-request",
    action: "open-attachment",
    attachmentId: "30c3d0c4-aa0f-4169-93c0-bb3da20bc654",
    filename: "evidence.txt",
  };
  const confirmation = {
    id: "remote-thread-confirmation",
    action: "confirm-task-conversation",
    threadId: "thread-1",
    codexHostId: "ssh-host",
    targetRoot: "/srv/project",
    identifier: "REMOTE-1",
    title: "REMOTE-1: Fix bridge",
  };
  const recovery = {
    id: "remote-thread-recovery",
    action: "find-task-conversations",
    codexHostId: "ssh-host",
    identifier: "REMOTE-1",
  };

  await handleHostBindingPayload({ payload: JSON.stringify(recovery), executionContextId: 12 }, handlers);
  await handleHostBindingPayload({ payload: JSON.stringify(confirmation), executionContextId: 12 }, handlers);
  await handleHostBindingPayload({ payload: JSON.stringify(conversation), executionContextId: 12 }, handlers);
  await handleHostBindingPayload({ payload: JSON.stringify(attachment), executionContextId: 12 }, handlers);
  await handleHostBindingPayload({
    payload: JSON.stringify({ ...attachment, id: "bad-attachment", filename: "../evidence.txt" }),
    executionContextId: 12,
  }, handlers);

  assert.deepEqual(calls, [
    ["find", "ssh-host", "REMOTE-1"],
    ["response", true],
    ["confirm", "thread-1", "REMOTE-1"],
    ["response", true],
    ["start", "task-1", "ssh-host"],
    ["response", true],
    ["attachment", "evidence.txt"],
    ["response", true],
    ["response", false],
  ]);
});

test("native claim host actions require bounded reservation and thread identities", async () => {
  const calls = [];
  const handlers = {
    parseAutomationRequest: () => null,
    claimNext: async () => calls.push(["next"]),
    bindClaim: async (request) => calls.push(["bind", request.reservationId, request.threadBinding.threadId]),
    failClaim: async (request) => calls.push(["fail", request.reservationId, request.error]),
    sendResponse: async (_executionContextId, response) => calls.push(["response", response.ok]),
  };
  const binding = {
    threadId: "thread-1",
    codexProjectId: "project-1",
    codexProjectKind: "local",
    codexHostId: "local",
    workspacePath: "/tmp/repository",
  };
  const reservationId = "8f99fbb3-12d4-48af-8938-89f993fab008";

  for (const request of [
    { id: "claim-next", action: "next-native-claim" },
    { id: "claim-bind", action: "bind-native-claim", reservationId, taskId: "task-1", threadBinding: binding },
    { id: "claim-fail", action: "fail-native-claim", reservationId, taskId: "task-1", error: "composer failed" },
  ]) {
    await handleHostBindingPayload({ payload: JSON.stringify(request), executionContextId: 12 }, handlers);
  }
  await handleHostBindingPayload({
    payload: JSON.stringify({ id: "claim-invalid", action: "bind-native-claim", reservationId, taskId: "task-1", threadBinding: { ...binding, workspacePath: "" } }),
    executionContextId: 12,
  }, handlers);

  assert.deepEqual(calls, [
    ["next"], ["response", true],
    ["bind", reservationId, "thread-1"], ["response", true],
    ["fail", reservationId, "composer failed"], ["response", true],
    ["response", false],
  ]);
});

test("a stale automation parser receives an immediate host error instead of timing out", async () => {
  const responses = [];
  const staleParser = () => null;

  const result = await Promise.race([
    handleHostBindingPayload(
      {
        payload: JSON.stringify(currentAutomationRequest),
        executionContextId: 12,
      },
      {
        parseAutomationRequest: staleParser,
        ensure: async () => assert.fail("ensure must not run"),
        runAutomation: async () => assert.fail("automation must not run"),
        prefill: async () => assert.fail("prefill must not run"),
        sendResponse: async (_executionContextId, response) => responses.push(response),
      },
    ),
    new Promise((_, reject) => setTimeout(() => reject(new Error("host response timed out")), 50)),
  ]);

  assert.deepEqual(result, { responded: true, accepted: false });
  assert.deepEqual(responses, [{
    id: currentAutomationRequest.id,
    ok: false,
    error: "Panel 与 Codex 宿主协议不匹配，请重启 Codex Panel 后重试",
    diagnosticCode: "AUTOMATION_SCHEMA_MISMATCH",
  }]);
});


test("attach replaces an old runtime with the current source and restores an open page", async () => {
  const calls = [];
  const result = await reconcileInjectionRuntime({
    currentStatus: {
      version: "0.6.7",
      sourceHash: null,
      pageVisible: true,
      scriptIdentifier: "old-registration",
    },
    source: "current-source",
    sourceHash: "current-hash",
    removeRegisteredSource: async (identifier) => calls.push(["remove", identifier]),
    registerCurrentSource: async (source) => {
      calls.push(["register", source]);
      return "current-registration";
    },
    reloadRenderer: async () => calls.push(["reload"]),
    evaluateCurrentSource: async (source) => calls.push(["evaluate", source]),
    publishRegistration: async (identifier) => calls.push(["publish", identifier]),
    reopen: async () => calls.push(["open"]),
  });

  assert.deepEqual(result, {
    replaced: true,
    scriptIdentifier: "current-registration",
    shouldRemainOpen: true,
  });
  assert.deepEqual(calls, [
    ["remove", "old-registration"],
    ["register", "current-source"],
    ["reload"],
    ["evaluate", "current-source"],
    ["publish", "current-registration"],
    ["open"],
  ]);
});

test("attach is idempotent for the same source hash and does not open a closed page", async () => {
  const calls = [];
  const result = await reconcileInjectionRuntime({
    currentStatus: {
      version: "0.6.8",
      sourceHash: "current-hash",
      pageVisible: false,
      scriptIdentifier: "old-registration",
    },
    source: "current-source",
    sourceHash: "current-hash",
    removeRegisteredSource: async (identifier) => calls.push(["remove", identifier]),
    registerCurrentSource: async (source) => {
      calls.push(["register", source]);
      return "current-registration";
    },
    reloadRenderer: async () => calls.push(["reload"]),
    evaluateCurrentSource: async (source) => calls.push(["evaluate", source]),
    publishRegistration: async (identifier) => calls.push(["publish", identifier]),
    reopen: async () => calls.push(["open"]),
  });

  assert.deepEqual(result, {
    replaced: false,
    scriptIdentifier: "current-registration",
    shouldRemainOpen: false,
  });
  assert.deepEqual(calls, [
    ["remove", "old-registration"],
    ["register", "current-source"],
    ["evaluate", "current-source"],
    ["publish", "current-registration"],
  ]);
});

test("an explicit attach open request reopens a previously closed page", async () => {
  const calls = [];
  const result = await reconcileInjectionRuntime({
    currentStatus: {
      version: "0.6.13",
      sourceHash: "current-hash",
      pageVisible: false,
      scriptIdentifier: "current-registration",
    },
    source: "current-source",
    sourceHash: "current-hash",
    shouldOpen: true,
    removeRegisteredSource: async (identifier) => calls.push(["remove", identifier]),
    registerCurrentSource: async (source) => {
      calls.push(["register", source]);
      return "replacement-registration";
    },
    reloadRenderer: async () => calls.push(["reload"]),
    evaluateCurrentSource: async (source) => calls.push(["evaluate", source]),
    publishRegistration: async (identifier) => calls.push(["publish", identifier]),
    reopen: async () => calls.push(["open"]),
  });

  assert.deepEqual(result, {
    replaced: false,
    scriptIdentifier: "replacement-registration",
    shouldRemainOpen: true,
  });
  assert.deepEqual(calls.at(-1), ["open"]);
});

test("attach preserves the renderer and restores an open page when the source is current", async () => {
  const calls = [];
  const result = await reconcileInjectionRuntime({
    currentStatus: {
      version: "0.6.8",
      sourceHash: "current-hash",
      pageVisible: true,
      scriptIdentifier: "current-registration",
    },
    source: "current-source",
    sourceHash: "current-hash",
    removeRegisteredSource: async (identifier) => calls.push(["remove", identifier]),
    registerCurrentSource: async (source) => {
      calls.push(["register", source]);
      return "replacement-registration";
    },
    reloadRenderer: async () => calls.push(["reload"]),
    evaluateCurrentSource: async (source) => calls.push(["evaluate", source]),
    publishRegistration: async (identifier) => calls.push(["publish", identifier]),
    reopen: async () => calls.push(["open"]),
  });

  assert.deepEqual(result, {
    replaced: false,
    scriptIdentifier: "replacement-registration",
    shouldRemainOpen: true,
  });
  assert.deepEqual(calls, [
    ["remove", "current-registration"],
    ["register", "current-source"],
    ["evaluate", "current-source"],
    ["publish", "replacement-registration"],
    ["open"],
  ]);
});

test("resident discovery is scoped to the exact current injector path and port", () => {
  const projectRoot = "/workspace/codex-panel";
  const injectorPath = `${projectRoot}/scripts/codex-injector.mjs`;
  const processList = [
    `101 node ${injectorPath} --watch --port 9231`,
    "102 node scripts/codex-injector.mjs --watch",
    "103 node ./scripts/codex-injector.mjs --watch --port=9231",
    "104 node scripts/codex-injector.mjs --watch",
    `105 node ${injectorPath} --watch --port 9229`,
    `106 node ${injectorPath} --port 9231`,
    "107 node /Users/example/Library/Application Support/Codex Panel/runtime/scripts/codex-injector.mjs --watch --port 9231",
    "108 node /workspace/another-clone/scripts/codex-injector.mjs --watch --port 9229",
  ].join("\n");
  assert.deepEqual(findResidentInjectorPids({
    processList,
    currentPid: 999,
    injectorPath,
    port: 9231,
    defaultPort: 9229,
  }), [101]);
  assert.deepEqual(findResidentInjectorPids({
    processList,
    currentPid: 999,
    injectorPath,
    port: 9229,
    defaultPort: 9229,
  }), [105]);
  assert.equal(
    residentInjectorCommandMatches(
      `node ${injectorPath} --watch --port 9231`,
      injectorPath,
    ),
    true,
  );
  assert.equal(
    residentInjectorCommandMatches(
      "node /workspace/another-clone/scripts/codex-injector.mjs --watch --port 9231",
      injectorPath,
    ),
    false,
  );
  assert.equal(
    residentInjectorCommandMatches("node scripts/codex-injector.mjs --watch", injectorPath),
    false,
  );
  assert.equal(
    residentInjectorCommandMatches(
      `node ${injectorPath} --watch --port 9229`,
      injectorPath,
      9231,
      9229,
    ),
    false,
  );
});

test("managed injector ownership pins Node, the absolute injector, and watch mode", () => {
  const nodePath = "/opt/homebrew/Cellar/node/24.14.1/bin/node";
  const injectorPath = "/Users/example/Library/Application Support/Codex Panel/runtime/scripts/codex-injector.mjs";
  const command = `${nodePath} ${injectorPath} --launch --watch --cdp-pipe --startup-token managed-token`;

  assert.equal(managedInjectorCommandMatches(command, {
    nodePath,
    injectorPath,
    startupToken: "managed-token",
  }), true);
  assert.equal(managedInjectorCommandMatches(`"${nodePath}" "${injectorPath}" --launch --watch --cdp-pipe --startup-token managed-token`, {
    nodePath,
    injectorPath,
    startupToken: "managed-token",
  }), true);
  assert.equal(managedInjectorCommandMatches(
    command.replace(nodePath, "/usr/local/bin/node"),
    { nodePath, injectorPath },
  ), false);
  assert.equal(managedInjectorCommandMatches(
    command.replace(injectorPath, "/workspace/other/scripts/codex-injector.mjs"),
    { nodePath, injectorPath },
  ), false);
  assert.equal(managedInjectorCommandMatches(
    command.replace(" --watch", ""),
    { nodePath, injectorPath },
  ), false);
  assert.equal(managedInjectorCommandMatches(command, {
    nodePath,
    injectorPath,
    startupToken: "another-token",
  }), false);
});

test("renderer readiness requires the current source, manager token, mounted entry, and fresh heartbeat", () => {
  const expected = {
    expectedSourceHash: "current-source",
    expectedStartupToken: "manager-token",
    now: 10_000,
    maxHeartbeatAgeMs: 5_000,
  };
  const ready = {
    sourceHash: "current-source",
    startupToken: "manager-token",
    entryMounted: true,
    heartbeatAt: 9_000,
  };

  assert.equal(injectionReadinessMatches(ready, expected), true);
  assert.equal(injectionReadinessMatches({ ...ready, entryMounted: false }, expected), false);
  assert.equal(injectionReadinessMatches({ ...ready, sourceHash: "stale" }, expected), false);
  assert.equal(injectionReadinessMatches({ ...ready, startupToken: "other" }, expected), false);
  assert.equal(injectionReadinessMatches({ ...ready, heartbeatAt: 4_999 }, expected), false);
});

test("refresh stops every stale resident before starting one token-verified replacement", async () => {
  const calls = [];
  const startupToken = "replacement-token";
  const replacement = await restartResidentInjector(9231, {
    findResidents: () => [4321, 5432],
    stopResident: async (pid) => calls.push(["stop", pid]),
    createStartupToken: () => startupToken,
    startResident: (port, token) => {
      calls.push(["start", port, token]);
      return { pid: 9876, started: true };
    },
    waitUntilReady: async (port, pid, token) => calls.push(["ready", port, pid, token]),
  });

  assert.deepEqual(replacement, {
    previousPids: [4321, 5432],
    pid: 9876,
    restarted: true,
  });
  assert.deepEqual(calls, [
    ["stop", 4321],
    ["stop", 5432],
    ["start", 9231, startupToken],
    ["ready", 9231, 9876, startupToken],
  ]);
});

test("resident frame matching accepts Panel route queries but rejects other documents", () => {
  assert.equal(sameFrameDocumentUrl(
    "http://127.0.0.1:47823/?host=codex&project=local&issue=LOCAL-1",
    "http://127.0.0.1:47823/?host=codex",
  ), true);
  assert.equal(sameFrameDocumentUrl(
    "http://127.0.0.1:47824/?host=codex",
    "http://127.0.0.1:47823/?host=codex",
  ), false);
  assert.equal(sameFrameDocumentUrl(
    "chrome-error://chromewebdata/",
    "http://127.0.0.1:47823/?host=codex",
  ), false);
});

test("connected renderer heartbeats continue during window mounting and stop on cleanup", async (t) => {
  const { startPanelHostHeartbeats } = await import("../scripts/codex-injector-runtime.mjs");
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 10_000 });
  let heartbeatAt = 10_000;
  let releaseSlow;
  let slowCalls = 0;
  const connections = new Map([
    ["main", { hostBridge: { async publishHeartbeat() { heartbeatAt = Date.now(); } } }],
    ["slow", { hostBridge: { publishHeartbeat() { slowCalls++; return new Promise(resolve => { releaseSlow = resolve; }); } } }],
  ]);
  const stop = startPanelHostHeartbeats(connections);
  try {
    for (let second = 0; second < 20; second += 2) {
      t.mock.timers.tick(2_000);
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(Date.now() - heartbeatAt, 0, "a busy window must not starve the connected window");
    }
    assert.equal(slowCalls, 1, "pending heartbeats must not overlap");
    stop();
    const lastHeartbeat = heartbeatAt;
    releaseSlow();
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(4_000);
    assert.equal(heartbeatAt, lastHeartbeat);
  } finally { stop(); }
});

test("retrying a still-mounting renderer keeps its current document under the same manager", async () => {
  let reloads = 0;
  let evaluations = 0;
  const currentStatus = { sourceHash: "current", startupToken: "manager", entryMounted: false, scriptIdentifier: "registered" };
  const request = {
    currentStatus, source: "source", sourceHash: "current", startupToken: "manager",
    removeRegisteredSource: async () => {}, registerCurrentSource: async () => "registered",
    reloadRenderer: async () => { reloads++; },
    evaluateCurrentSource: async () => { evaluations++; },
    publishRegistration: async () => {}, reopen: async () => {},
  };
  await reconcileInjectionRuntime(request);
  await reconcileInjectionRuntime(request);
  assert.equal(reloads, 0, "mount timeouts must not restart React initialization");
  assert.equal(evaluations, 2);
  await reconcileInjectionRuntime({ ...request, startupToken: "new-manager" });
  await reconcileInjectionRuntime({ ...request, sourceHash: "new-source" });
  assert.equal(reloads, 1, "only changed code needs a reload; a new manager preserves the document");
  await reconcileInjectionRuntime({ ...request, reloadRequired: true });
  assert.equal(reloads, 2, "a newly prepared quota module needs one reload after a failed preparation");
  await reconcileInjectionRuntime(request);
  assert.equal(reloads, 2, "ordinary mounting retries resume without reloading");
});


test("catalog preparation validates workspace scope before calling the host", async () => {
  const calls = [], responses = [];
  const handlers = {
    isAuthorizedContext: () => true,
    prepareUltrafastCatalog: async scope => { calls.push(scope); return { catalogPath: "/panel/session.json" }; },
    sendResponse: async (_context, value) => responses.push(value),
  };
  const send = (cwd, modelProvider = "custom") => handleHostBindingPayload({ executionContextId: 1, payload: JSON.stringify({
    id: "catalog-request", action: "prepare-ultrafast-catalog", cwd, modelProvider,
  }) }, handlers);
  await send("/project");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cwd, "/project");
  assert.equal(responses.at(-1).catalogPath, "/panel/session.json");
  await send("relative/project");
  assert.equal(calls.length, 1);
  assert.equal(responses.at(-1).ok, false);
  await send("/project", "custom\nprovider");
  assert.equal(calls.length, 1);
  assert.equal(responses.at(-1).ok, false);
});
