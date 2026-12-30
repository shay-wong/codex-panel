import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { Schema } from "prosemirror-model";
import { EditorState } from "prosemirror-state";

const source = await readFile(new URL("../inject/codex-panel.user.js", import.meta.url), "utf8");
function functionsBetween(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}

function composerHarness(t, {
  hiddenFirst = false, sharedPlanning = false, bound = false, localProject = false,
  projectSwitchFails = false, newConversation = false, globalPlanning = false, projects = {},
  prepared = { previousTurnId: "previous-turn" }, onPrefill = () => {}, probeResult,
} = {}) {
  const dom = new JSDOM(`<section data-codex-composer-root data-composer-placement="${bound ? "thread" : "home"}">
    ${bound ? '<span data-above-composer-conversation-id="existing-thread"></span>' : ""}
    ${hiddenFirst ? '<div id="hidden" data-codex-composer="true" contenteditable="true"></div>' : ""}
    <div id="visible" data-codex-composer="true" contenteditable="true"></div>
    <button aria-label="Send">Send</button>
  </section>`, { url: "https://fixture.invalid" });
  t.after(() => dom.window.close());
  const { document } = dom.window;
  const editor = document.getElementById("visible");
  editor.getClientRects = () => [{ width: 300, height: 80 }];
  const messages = [], requests = [], modes = [], navigation = [];
  // Build 42668 可以把快捷命令交给 Plan 技能，当前输入框也不一定显示模式徽标。
  const plan = { providePlanCommand: true, onEnablePlanMode: () => modes.push("enable") };
  plan.modeControls = {
    isPlanMode: false, hasPlanMode: true, isLoading: true,
    setSelectedMode(mode) {
      assert.equal(this.isLoading, false);
      modes.push(mode);
      plan.modeControls = { ...this, isPlanMode: mode === "plan" };
    },
  };
  editor.parentElement.getClientRects = () => [1];
  const schema = new Schema({ nodes: {
    doc: { content: "paragraph+" }, paragraph: { content: "inline*" }, text: { group: "inline" },
    skillMention: { inline: true, group: "inline", attrs: { name: {}, displayName: {}, path: {} } },
  } });
  class Composer {
    getText() { return this.view.dom.textContent; }
    parsePromptText(text) {
      const doc = (...content) => schema.node("doc", null, [schema.node("paragraph", null, content)]);
      if (!text.startsWith("[$")) return doc(schema.text(text));
      const [, label, path, textContent] = /^\[\$manage-panel\?label=([^\]]+)\]\(([^)]+)\) (.+)$/s.exec(text);
      const attrs = { name: "manage-panel", displayName: new URLSearchParams("label=" + label).get("label"), path };
      return doc(schema.node("skillMention", attrs), schema.text(" " + textContent));
    }
    setPromptText(text) {
      const { state } = this.view;
      this.view.dispatch(state.tr.replaceWith(0, state.doc.content.size, this.parsePromptText(text).content));
    }
  }
  const controller = new Composer();
  controller.view = {
    dom: editor, state: EditorState.create({ schema }),
    dispatch(transaction) {
      assert.deepEqual(modes, ["enable", "plan"], "select mode on the visible composer before prefilling");
      if (!sharedPlanning) assert.equal(api.pending()?.composer, editor);
      this.state = this.state.apply(transaction);
      this.state.doc.descendants(({ type, attrs, textContent }) => {
        if (type.name === "text") return editor.append(textContent);
        if (type.name !== "skillMention") return;
        const mention = document.createElement("span");
        mention.setAttribute("skill-mention-name", attrs.name);
        mention.setAttribute("skill-mention-path", attrs.path);
        mention.textContent = attrs.displayName;
        editor.append(mention);
      });
    },
    focus() { onPrefill({ api, editor, submit }); },
  };
  editor.__reactFiber$fixture = {
    memoizedProps: { composerController: controller, selectedProject: null },
    return: { sibling: { memoizedProps: plan } },
  };
  const created = Promise.withResolvers();
  let threadId = bound ? "existing-thread" : "";
  let now = Date.now();
  const submit = (target = editor, method = "enter") => {
    if (method === "click") target.closest("[data-codex-composer-root]").querySelector("button").click();
    else target.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    target.textContent = "";
    threadId = bound ? "existing-thread" : "created-thread";
  };
  let api;
  api = vm.runInNewContext(`(() => {
    let pendingThreadCreation = null, pendingThreadAssociation = null;
    const taskPanelFailures = new Set();
    let lastNativeThreadId = "", lastNativeProjectId = "";
    ${functionsBetween("  function persistPendingThreadAssociation()", "  function restorePendingThreadAssociation()")}
    ${functionsBetween("  function restorePendingThreadAssociation()", "  restorePendingThreadAssociation();")}
    ${functionsBetween("  function markPendingThreadAssociationSubmitted(event)", "  function dispatchHostMessage(message)")}
    ${functionsBetween("  function normalizeNativeRootPath(", "  function readCodexProjects(")}
    ${functionsBetween("  async function nativeProjectContext(", "  async function ensureProjectRows(")}
    ${functionsBetween("  function taskComposerEditor(", "  async function selectNativeWorktree(")}
    ${functionsBetween("  function quickPhraseComposer(", "  function quickPhraseLabel(")}
    ${functionsBetween("  function currentComposerFiber(", "  async function requestComposerRpc(")}
    ${functionsBetween("  async function readTaskTurn(", "  function requestHostTaskConversationStart(")}
    ${functionsBetween("  async function selectNativeCollaborationMode(", "  async function createThreadForTask(")}
    ${functionsBetween("  async function createThreadForTask(payload)", "  function buildAutomationHostPayload(payload)")}
    return {
      prepare: createThreadForTask,
      failures: taskPanelFailures,
      check: checkTaskPanel,
      recheck: () => Boolean(taskPanelCanRecheck?.()),
      publish: publishPendingThreadAssociation,
      submitted: markPendingThreadAssociationSubmitted,
      restore: restorePendingThreadAssociation,
      pending: () => pendingThreadAssociation,
    };
  })()`, {
    document, Error, URLSearchParams,
    Date: { now: () => now },
    window: {
      localStorage: dom.window.localStorage,
      electronBridge: { sendMessageFromView() {} },
      setTimeout: (callback, delay) => { now += delay; plan.modeControls.isLoading = false; callback(); },
    },
    PENDING_THREAD_ASSOCIATION_KEY: "fixture-pending",
    THREAD_ASSOCIATION_TIMEOUT_MS: 60_000,
    TASK_CONVERSATION_REQUEST_TIMEOUT_MS: 60_000,
    nativeDesktopServices: async () => ({ threadProjectAssignments: {
      readMemberships: async () => ({
        assignments: {
          "existing-thread": { projectId: "fixture-project", projectKind: "local" },
          remote: { projectId: "fixture-project", projectKind: "remote" },
          removed: { projectId: "removed", projectKind: "local" },
          ungrouped: { projectId: "fixture-project", projectKind: "local" },
        }, projectlessThreadIds: ["ungrouped"],
      }),
    } }),
    waitForLiveHostBinding: async () => {},
    requestNativeFetch: async (path, body) => {
      if (path === "workspace-root-options") return {};
      assert.equal(path, "get-global-state");
      if (body.key === "remote-projects") return { value: [] };
      assert.equal(body.key, "local-projects");
      return { value: localProject ? { "fixture-project": { rootPaths: ["/disposable/fixture"] } } : projects };
    },
    SEND_LABELS: ["send"],
    normalizedLabel: (value) => String(value || "").trim().toLowerCase(),
    normalizeThreadId: (value) => value || "",
    nativeThreadIds: () => new Set(bound ? ["existing-thread"] : []),
    threadIdFromLocation: () => threadId,
    closePanel() {},
    hostText: (chinese) => chinese,
    dispatchHostMessage(message) {
      navigation.push(message);
      if (!projectSwitchFails) editor.__reactFiber$fixture.memoizedProps.selectedProject = message.state?.project;
    },
    selectedNativeProjectId: async () => "previous-global-project",
    openThread: async () => {},
    isTrustedPanelOrigin: () => true,
    findThreadRow: () => null, threadRowProjectId: () => "", findThreadRowInProject: () => null,
    requestHost: async (action, payload) => {
      if (action === "check-task-panel") {
        assert.deepEqual(Object.keys(payload.assignments), localProject ? ["existing-thread"] : []);
        return probeResult ?? { identityChecked: Boolean(payload.currentThreadId), managePanelSkillPath: "/fixture/SKILL.md" };
      }
      if (action === "read-task-turn") {
        assert.ok(bound && !sharedPlanning);
        assert.deepEqual({ ...payload }, { threadId: "existing-thread" });
        return prepared;
      }
      requests.push({ action, payload });
      return { threadBinding: { threadId } };
    },
    postToFrame: (message) => {
      messages.push(message);
      if (message.type === "panel:thread-created") created.resolve(message);
    },
  });
  document.addEventListener("keydown", api.submitted, true);
  document.addEventListener("click", api.submitted, true);
  return {
    ...api, editor, submit, messages, requests, navigation, plan, created: created.promise,
    stored: () => JSON.parse(dom.window.localStorage.getItem("fixture-pending")),
    run: () => api.prepare({
      taskId: "fixture-task", identifier: "LOCAL-42", title: "Plan fixture task",
      instruction: "Read LOCAL-42 and prepare its plan", collaborationMode: "plan",
      projectless: !bound && !localProject,
      ...(globalPlanning ? { executionPreparation: true, planningPreparation: true, codexProjectId: "local" } : {}),
      ...(sharedPlanning ? { existingPlanningThreadId: "existing-thread" } : {}),
      ...(localProject ? { codexProjectId: "fixture-project", workspacePath: "/disposable/fixture", newConversation } : {}),
      ...(bound ? {
        executionPreparation: true, planningPreparation: true,
        threadBinding: {
          threadId: "existing-thread", codexProjectId: "fixture-project",
          codexHostId: "local", workspacePath: "/disposable/fixture",
        },
      } : {}),
      skillReferences: [{ name: "manage-panel", displayName: "Manage Panel", path: "/fixture/SKILL.md" }],
    }),
  };
}

test("task panel probe checks a detached draft without navigating or writing to the active composer", async t => {
  const harness = composerHarness(t, { bound: true, localProject: true });
  harness.editor.parentElement.hidden = true;
  assert.match((await harness.check()).pending, /聊天输入框/);
  harness.editor.parentElement.hidden = false;
  assert.equal(harness.recheck(), true);
  assert.match((await harness.check()).pending, /计划模式/);
  assert.equal(harness.recheck(), false);
  harness.plan.modeControls.isLoading = false;
  assert.equal(harness.recheck(), true);
  assert.equal(await harness.check(), true);
  assert.equal(harness.recheck(), false);
  const native = Object.getPrototypeOf(harness.editor.__reactFiber$fixture.memoizedProps.composerController);
  const write = native.setPromptText;
  native.setPromptText = function () {};
  assert.match(await harness.check(), /写入并回读/);
  native.setPromptText = write;
  harness.plan.modeControls.hasPlanMode = false;
  assert.match(await harness.check(), /无法启用计划模式/);
  harness.plan.modeControls.hasPlanMode = true;
  const fiber = harness.editor.__reactFiber$fixture;
  fiber.return.sibling = null;
  assert.match(await harness.check(), /计划模式/);
  delete fiber.memoizedProps.composerController.view.state.schema.nodes.skillMention;
  assert.match(await harness.check(), /技能引用/);
  harness.editor.parentElement.hidden = true;
  assert.match((await harness.check()).pending, /聊天输入框/);
  const missing = composerHarness(t, { localProject: true, probeResult: { failure: "仓库列表不一致" } });
  missing.editor.parentElement.hidden = true;
  assert.equal(await missing.check(), "仓库列表不一致");
  assert.deepEqual(harness.navigation, []);
  assert.deepEqual(harness.requests, []);
  assert.equal(harness.editor.textContent, "");
  assert.match(await composerHarness(t, { projects: null }).check(), /项目目录/);
});

test("local planning and new drafts select the project without any sidebar rows", async t => {
  for (const newConversation of [false, true]) {
    const harness = composerHarness(t, { localProject: true, newConversation });
    await harness.run();
    assert.equal(harness.navigation.length, 1);
    const { focusComposerNonce } = harness.navigation[0].state;
    assert.equal(typeof focusComposerNonce, "number");
    assert.deepEqual(JSON.parse(JSON.stringify(harness.navigation[0])), {
      type: "navigate-to-route", path: "/",
      state: { focusComposerNonce, project: { type: "local", projectId: "fixture-project" } },
    });
    assert.equal(harness.pending().projectId, "fixture-project");
    assert.match(harness.editor.textContent, /Read LOCAL-42/);
    assert.deepEqual(harness.messages.map(({ type }) => type), ["panel:thread-prepared"]);
  }
});

test("failed project confirmation prevents filling a draft in the wrong project", async t => {
  const harness = composerHarness(t, { localProject: true, projectSwitchFails: true });
  await harness.run();
  assert.equal(harness.editor.textContent, "");
  assert.equal(harness.pending(), null);
  assert.equal(harness.messages[0].type, "panel:thread-create-error");
  assert.match(harness.messages[0].payload.error, /切换到目标项目/);
  assert.deepEqual([...harness.failures], ["切换项目或工作树"]);
});

test("local prefill prepares the visible composer when a hidden editor comes first", async (t) => {
  const harness = composerHarness(t, { hiddenFirst: true });
  harness.plan.modeControls.isLoading = false;
  assert.match((await harness.check()).pending, /本地项目/);
  await harness.run();
  assert.deepEqual(harness.messages.map(({ type }) => type), ["panel:thread-prepared"]);
  assert.equal(harness.pending().composer, harness.editor);
  assert.match(harness.editor.textContent, /LOCAL-42/);
});

test("unbound global planning prepares a projectless draft and binds only after sending", async t => {
  const harness = composerHarness(t, { globalPlanning: true });
  await harness.run();
  assert.equal(harness.navigation[0].state.project, null);
  assert.equal(harness.navigation.length, 1);
  assert.equal(harness.requests.length, 0);
  assert.equal(harness.pending().projectId, "local");
  harness.submit();
  await harness.publish();
  assert.equal(harness.requests[0].payload.codexProjectId, "local");
  assert.equal(harness.requests[0].payload.targetRoot, "");
  assert.equal((await harness.created).payload.planningPreparation, true);
});

test("an existing planning draft requires evidence of its previous turn", async t => {
  const missing = composerHarness(t, { bound: true, prepared: {} });
  await missing.run();
  assert.equal(missing.messages[0].type, "panel:thread-create-error");
  assert.equal(missing.pending(), null);
  assert.equal(missing.requests.length, 0);

  const empty = composerHarness(t, { bound: true, prepared: { previousTurnId: null } });
  await empty.run();
  empty.submit();
  await empty.publish();
  assert.equal(empty.requests[0].payload.previousTurnId, null);
});

test("a draft sent during focus is named and confirmed even without sidebar rows", { timeout: 1_000 }, async (t) => {
  for (const bound of [false, true]) {
    let submitted;
    const harness = composerHarness(t, { bound, onPrefill: ({ api, submit }) => {
      submit();
      submitted = api.pending();
      assert.equal(submitted.submitted, true);
      void api.publish();
      assert.equal(harness.requests.length, 0, "do not confirm until preparation supplies previousTurnId");
    } });
    await harness.run();
    assert.equal(harness.editor.textContent, "");
    assert.equal(submitted.submitted, true);
    if (bound) assert.equal(submitted.previousTurnId, "previous-turn");
    assert.equal(harness.requests.length, 1);
    assert.equal(harness.requests[0].action, "confirm-task-conversation");
    assert.equal(harness.requests[0].payload.title, "Plan fixture task");
    if (bound) assert.equal(harness.requests[0].payload.previousTurnId, "previous-turn");
    await harness.created;
    assert.deepEqual(harness.messages.map(({ type }) => type), ["panel:thread-prepared", "panel:thread-created"]);
    assert.equal(harness.pending(), null);
  }
});

test("a composer replaced during prefill still confirms the issue after Enter or clicking Send", async (t) => {
  for (const method of ["enter", "click"]) {
    let replacement;
    const harness = composerHarness(t, { onPrefill: async ({ editor }) => {
      replacement = editor.cloneNode(true);
      replacement.getClientRects = () => [{ width: 300, height: 80 }];
      editor.replaceWith(replacement);
    } });
    await harness.run();
    assert.equal(harness.editor.isConnected, false);
    harness.submit(replacement, method);
    await harness.publish();
    await harness.publish();
    assert.equal(harness.requests.length, 1, method);
    assert.equal(harness.requests[0].action, "confirm-task-conversation");
    assert.equal(harness.requests[0].payload.identifier, "LOCAL-42");
  }
});

test("an unsent draft restored from storage confirms the issue after Enter or clicking Send", async (t) => {
  for (const method of ["enter", "click"]) {
    const harness = composerHarness(t);
    await harness.run();
    harness.restore();
    assert.equal(harness.pending().composer, null);
    harness.submit(harness.editor, method);
    await harness.publish();
    await harness.publish();
    assert.equal(harness.requests.length, 1, method);
    assert.equal(harness.requests[0].action, "confirm-task-conversation");
    assert.equal(harness.requests[0].payload.identifier, "LOCAL-42");
  }
});

test("a restored pending issue does not claim a different issue draft", async (t) => {
  for (const method of ["enter", "click"]) {
    const harness = composerHarness(t);
    await harness.run();
    harness.restore();
    harness.editor.textContent = "Read LOCAL-420 and prepare its plan";
    harness.submit(harness.editor, method);
    await harness.publish();
    assert.equal(harness.requests.length, 0, method);
    assert.equal(harness.pending().submitted, false);
  }
});

test("draft write failure preserves the actual error and removes pending submission state", async (t) => {
  for (const bound of [false, true]) {
    let failed = false;
    const harness = composerHarness(t, { bound });
    const controller = harness.editor.__reactFiber$fixture.memoizedProps.composerController;
    const write = controller.setPromptText;
    controller.setPromptText = function (prompt) {
      if (failed) return write.call(this, prompt);
      failed = true;
      throw new Error("Fixture host could not insert the selected skill");
    };
    await harness.run();
    assert.deepEqual(harness.messages.map(({ type }) => type), ["panel:thread-create-error"]);
    assert.equal(harness.messages[0].payload.error, "Fixture host could not insert the selected skill");
    assert.equal(harness.pending(), null);
    assert.equal(harness.stored(), null);
    await harness.publish();
    assert.equal(harness.requests.length, 0);
    assert.deepEqual([...harness.failures], ["填入技能和草稿"]);
    await harness.run();
    assert.equal(harness.messages.at(-1).type, "panel:thread-prepared");
    assert.deepEqual([...harness.failures], []);
  }
});

test("ordinary successful prefill leaves an unsent draft ready without confirming a conversation", async (t) => {
  for (const bound of [false, true]) {
    const harness = composerHarness(t, { bound });
    await harness.run();
    assert.equal(harness.pending().submitted, false);
    assert.equal(harness.stored().submitted, false);
    if (bound) assert.equal(harness.stored().previousTurnId, "previous-turn");
    assert.equal(harness.editor.querySelector("[skill-mention-name]").getAttribute("skill-mention-name"), "manage-panel");
    assert.match(harness.editor.textContent, /Read LOCAL-42 and prepare its plan/);
    await harness.publish();
    assert.equal(harness.requests.length, 0);
    assert.deepEqual(harness.messages.map(({ type }) => type), ["panel:thread-prepared"]);
  }
});


test("submitted planning waits for the real native conversation before confirming", async () => {
  const target = "01a17c3e-683f-7690-863d-21aeae0e05a6";
  const temporaryId = "client-new-thread:01a17c3e-683f-7690-863d-21aeae0e05a7";
  let route = "/local/" + temporaryId;
  let sidebarId = "";
  const requests = [], messages = [];
  const api = vm.runInNewContext(`(() => {
    let pendingThreadCreation = null;
    let pendingThreadAssociation = {
      taskId: "fixture-task", identifier: "FIXTURE-1", title: "FIXTURE-1 · Jira 规划 · Fixture",
      submitted: true, expiresAt: Date.now() + 60000, existingThreadIds: new Set(["old-thread"]),
    };
    let lastNativeThreadId = "";
    function setPendingThreadAssociation(value) { pendingThreadAssociation = value; }
    ${functionsBetween("  function threadIdFromLocation()", "  function activeThreadRow()")}
    ${functionsBetween("  async function publishPendingThreadAssociation()", "  function dispatchHostMessage(message)")}
    return {
      publish: publishPendingThreadAssociation,
      current: threadIdFromLocation,
      pending: () => pendingThreadAssociation,
    };
  })()`, {
    window: { location: { pathname: "/index.html", search: "", hash: "" } },
    nativeNavigator: { get location() { return { pathname: route }; } },
    normalizeThreadId: value => String(value || "").replace(/^local:/, ""),
    activeThreadRow: () => sidebarId ? { getAttribute: () => sidebarId } : null,
    isTrustedPanelOrigin: () => true,
    TASK_CONVERSATION_REQUEST_TIMEOUT_MS: 1000,
    requestHost: async (action, payload) => { requests.push({ action, payload }); return {}; },
    postToFrame: message => messages.push(message),
  });
  assert.equal(api.current(), temporaryId);
  await api.publish();
  assert.equal(requests.length, 0, "the temporary route cannot confirm a conversation");
  assert.equal(api.pending().submitted, true);
  assert.equal(messages.length, 0);

  route = "/local/" + target;
  assert.equal(api.current(), target);
  sidebarId = "local:old-thread";
  assert.equal(api.current(), target, "stale sidebar selection cannot override the current route");
  const confirmation = api.publish();
  await api.publish();
  await confirmation;
  assert.equal(requests.length, 1);
  assert.equal(requests[0].action, "confirm-task-conversation");
  assert.equal(requests[0].payload.threadId, target);
  assert.equal(requests[0].payload.title, "FIXTURE-1 · Jira 规划 · Fixture");
  assert.deepEqual(messages.map(({ type, payload }) => [type, payload.taskId, payload.threadId]), [
    ["panel:thread-created", "fixture-task", target],
  ]);
  assert.equal(api.pending(), null);
});

test("joining a shared Jira planning thread only fills a draft without rebinding or submitting", async t => {
  const harness = composerHarness(t, { bound: true, sharedPlanning: true });
  await harness.run();
  assert.match(harness.editor.textContent, /Read LOCAL-42/);
  assert.equal(harness.pending(), null);
  assert.deepEqual(harness.messages.map(({ type }) => type), ["panel:thread-prepared"]);
  assert.deepEqual(harness.requests, []);
  assert.deepEqual(harness.navigation, []);
});
