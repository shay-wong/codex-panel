import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { DOMSerializer, Schema } from "prosemirror-model";
import { AllSelection, EditorState, TextSelection } from "prosemirror-state";

const source = await readFile(new URL("../inject/codex-panel.user.js", import.meta.url), "utf8");
const threadId = "11111111-1111-4111-8111-111111111111";

for (const placement of ["thread", "home"]) {
test(`quick phrases stay available and send from ${placement} without a project summary`, async () => {
  const dom = new JSDOM(`<html lang="zh-CN"><body>
    <div class="flex flex-col gap-3"><aside data-summary-panel-variant="summary" hidden></aside></div>
    <div data-codex-composer-root data-composer-placement="${placement}">
      <span data-above-composer-conversation-id="${placement === "thread" ? threadId : ""}"></span>
      <div><div data-codex-composer="true" contenteditable="true"></div></div>
      <button aria-label="发送" disabled>发送</button>
    </div>
  </body></html>`, { url: `http://localhost/${placement === "thread" ? `local/${threadId}` : ""}`, runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  try {
    window.setTimeout = () => 1;
    let frames = [];
    window.requestAnimationFrame = callback => { frames.push(callback); return frames.length; };
    const flushFrames = () => { const pending = frames; frames = []; pending.forEach(callback => callback(0)); };
    window.Element.prototype.getClientRects = function () {
      return this.closest("[hidden]") ? [] : [this.getBoundingClientRect()];
    };
    window.Element.prototype.getBoundingClientRect = () => ({ left: 700, top: 52, width: 300, height: 100, bottom: 152 });
    const editor = window.document.querySelector("[contenteditable]");
    const send = window.document.querySelector('button[aria-label="发送"]');
    const submitted = [];
    editor.parentElement.__reactFiber$fixture = { memoizedProps: { composerController: {
      view: { dom: editor, focus: () => editor.focus() },
      getText: () => editor.textContent,
      setPromptText: text => { editor.textContent = text; send.disabled = !text; },
    } }, return: null };
    let receiveCommand;
    window.addEventListener("message", event => {
      if (event.data?.type !== "run-command") return;
      assert.equal(window.document.activeElement, editor, "native commands target the focused composer");
      assert.ok(["composer.queue", "composer.steer"].includes(event.data.id));
      send.click();
      receiveCommand?.(event.data.id);
    });
    send.addEventListener("click", () => { submitted.push(editor.textContent); editor.textContent = ""; send.disabled = true; });
    window.__CODEX_PANEL_SOURCE_HASH__ = "independent-quick-phrases-test";
    window.eval(source);
    flushFrames();
    const panel = window.document.getElementById("codex-panel-quick-phrases");
    assert.ok(panel && !panel.hidden, "quick phrases must mount without a visible summary");

    const summary = window.document.querySelector("aside");
    summary.hidden = false;
    window.__codexPanelInjection__.refresh();
    flushFrames();
    assert.equal(panel.hidden, false);
    assert.equal(panel.parentElement, summary.parentElement, "visible summary and phrases share the native animation container");
    assert.equal(panel.style.position, "");
    const stack = summary.parentElement;
    stack.setAttribute("inert", "");
    stack.setAttribute("aria-hidden", "true");
    window.__codexPanelInjection__.refresh();
    flushFrames();
    assert.equal(panel.parentElement, window.document.body, "a closed summary can retain its layout during exit");
    assert.equal(panel.hidden, false);
    stack.removeAttribute("inert");
    stack.removeAttribute("aria-hidden");
    window.__codexPanelInjection__.refresh();
    flushFrames();
    assert.equal(panel.parentElement, stack, "reopening the summary brings the same card back");
    summary.hidden = true;
    window.__codexPanelInjection__.refresh();
    flushFrames();
    assert.equal(panel.hidden, false);
    assert.equal(panel.parentElement, window.document.body, "hidden summary restores independent placement");
    summary.remove();
    window.__codexPanelInjection__.refresh();
    flushFrames();
    assert.equal(panel.hidden, false);
    assert.ok(Number.parseFloat(panel.style.left) >= 0);
    assert.ok(Number.parseFloat(panel.style.left) + Number.parseFloat(panel.style.width) <= window.innerWidth);

    const command = new Promise(resolve => { receiveCommand = resolve; });
    panel.querySelector(".codex-panel-phrase").click();
    flushFrames();
    assert.equal(await command, "composer.queue");
    assert.deepEqual(submitted, ["继续"]);

    send.setAttribute("aria-label", "排队");
    const action = panel.querySelector(".codex-panel-phrases-action-switch");
    action.click();
    assert.equal(panel.querySelector(".codex-panel-phrases-action-mode").textContent, "直接引导");
    const steer = new Promise(resolve => { receiveCommand = resolve; });
    panel.querySelector(".codex-panel-phrase").click();
    flushFrames();
    assert.equal(await steer, "composer.steer", "running turns use native steer without looking for a Send button");
    assert.deepEqual(submitted, ["继续", "继续"]);

    action.click();
    assert.equal(panel.querySelector(".codex-panel-phrases-action-mode").textContent, "填入输入框");
    panel.querySelector(".codex-panel-phrase").click();
    assert.equal(editor.textContent, "继续");
    assert.equal(window.document.activeElement, editor);
    assert.deepEqual(submitted, ["继续", "继续"], "fill mode must keep the draft without submitting");
    assert.equal(window.localStorage.getItem("codex-panel.quick-phrases.action.v1"), "fill");
    action.click();
    assert.equal(panel.querySelector(".codex-panel-phrases-action-mode").textContent, "加入队列");

    const sidebar = window.document.createElement("aside");
    sidebar.setAttribute("data-app-shell-focus-area", "right-panel");
    window.document.body.append(sidebar);
    window.__codexPanelInjection__.refresh();
    flushFrames();
    assert.equal(panel.hidden, true, "quick phrases must not cover an open right sidebar");
    sidebar.remove();
    window.__codexPanelInjection__.refresh();
    flushFrames();
    assert.equal(panel.hidden, false, "closing the right sidebar restores quick phrases");
  } finally {
    window.__codexPanelInjection__?.destroy();
    window.close();
  }
});
}

test("recent local conversations use the repository of their native workspace", async t => {
  for (const scenario of ["registered workspace", "explicitly projectless", "ambiguous workspace"]) {
    await t.test(scenario, async () => {
      const projectless = scenario === "explicitly projectless";
      const usesRepository = scenario === "registered workspace";
      const firstRoot = "/isolated/first-root";
      const repository = "/isolated/repository";
      const nextThreadId = "22222222-2222-4222-8222-222222222222";
      const dom = new JSDOM(`<html lang="zh-CN"><body>
        <nav><button data-app-action-sidebar-thread-id="local:${threadId}">Recent chat</button></nav>
        <div data-codex-composer-root data-composer-placement="thread">
          <span data-above-composer-conversation-id="${threadId}"></span>
          <div data-codex-composer="true" contenteditable="true"></div>
        </div>
      </body></html>`, { url: `http://localhost/local/${threadId}`, runScripts: "outside-only" });
      const { window } = dom;
      try {
        let frame;
        window.requestAnimationFrame = callback => { frame = callback; return 1; };
        window.Element.prototype.getClientRects = () => [{}];
        window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        window.HTMLDialogElement.prototype.close = function () {
          this.open = false;
          this.dispatchEvent(new window.Event("close"));
        };
        const editor = window.document.querySelector("[contenteditable]");
        let configurationEditor;
        const composerController = {
          view: {
            dom: editor,
            focus() {},
            state: { constructor: { create: options => options } },
            constructor: class {
              constructor(dom, { dispatchTransaction }) {
                this.dom = dom;
                this.dispatchTransaction = dispatchTransaction;
                configurationEditor = this;
              }
              updateState(state) { this.state = state; }
              hasFocus() { return true; }
              coordsAtPos() { return { left: 0, top: 0, bottom: 0 }; }
              destroy() {}
            },
          },
          inlineMentionIconRegistry: { createPlugin() {}, publish() {} },
          parsePromptText: text => text,
          getText: () => editor.textContent,
          setPromptText: text => { editor.textContent = text; },
        };
        const queryClient = { getQueryCache: () => ({ findAll: () => [{
          queryKey: ["skills", "local", [firstRoot, repository]],
          state: { data: { data: [{ skills: [
            { name: "first-root-skill", enabled: true, path: `${firstRoot}/SKILL.md` },
          ] }] } },
        }] }) };
        editor.__reactFiber$fixture = { memoizedProps: { composerController, hostId: "local", queryClient } };
        const projects = { repository: { name: "Fixture repository", rootPaths: [firstRoot, repository] } };
        if (scenario === "ambiguous workspace") projects.other = { name: "Other project", rootPaths: [repository] };
        window.__codexPanelRspack__ = {
          nativeServices: { desktopServices: { id: "fixture", exportName: "appServices" } },
          loadModule: async () => ({ appServices: {
            threadProjectAssignments: { readMemberships: async () => ({
              assignments: projectless ? { [threadId]: { projectId: "repository" } } : {},
              projectlessThreadIds: projectless ? [threadId] : [],
            }) },
            projectCatalog: {
              readLocalProjects: async () => projects,
              readRemoteProjects: async () => [],
              readSelection: async () => null,
            },
            workspaceRoots: { read: async (_id, { canonicalizeRoots }) => ({
              canonicalPathByRoot: Object.fromEntries(canonicalizeRoots.map(root => [root, root])),
            }) },
          } }),
        };
        const requests = [];
        let finishNextThreadRead;
        window.electronBridge = { sendMessageFromView: ({ type, hostId, request }) => {
          if (type !== "mcp-request") return;
          requests.push({ hostId, method: request.method, params: JSON.parse(JSON.stringify(request.params)) });
          if (request.method === "skills/list") {
            window.dispatchEvent(new window.MessageEvent("message", { data: {
              type: "mcp-response", hostId, message: { id: request.id, result: { data: [{ skills: [
                { name: "repository-skill", enabled: true, path: `${repository}/SKILL.md` },
              ] }] } },
            } }));
            return;
          }
          const id = request.params.threadId;
          const reply = workDir => window.dispatchEvent(new window.MessageEvent("message", { data: {
            type: "mcp-response", hostId, message: { id: request.id, result: { thread: { id, cwd: workDir } } },
          } }));
          if (id === nextThreadId) finishNextThreadRead = () => reply("/isolated/unregistered");
          else reply(repository);
        } };
        window.localStorage.setItem("codex-panel.quick-phrases.v1", "基础短语");
        window.localStorage.setItem("codex-panel.quick-phrases.v1.project.repository", "仓库短语");
        window.__CODEX_PANEL_SOURCE_HASH__ = "quick-phrases-project-test";
        window.eval(source);
        frame();
        window.document.querySelector(".codex-panel-phrases-config").click();
        await new Promise(setImmediate);

        const tab = window.document.getElementById("codex-panel-phrases-tab-repository");
        assert.equal(tab?.textContent, usesRepository ? "当前仓库：Fixture repository" : undefined);
        assert.equal(window.document.querySelector(".codex-panel-phrase").title, usesRepository ? "仓库短语" : "基础短语");
        assert.deepEqual(requests, projectless ? [] : [{
          hostId: "local", method: "thread/read", params: { threadId, includeTurns: false },
        }]);
        if (usesRepository) {
          const schema = new Schema({ nodes: {
            doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {},
          } });
          configurationEditor.state = EditorState.create({ schema });
          window.Element.prototype.scrollIntoView = () => {};
          configurationEditor.dispatchTransaction(configurationEditor.state.tr.insertText("@"));
          await new Promise(setImmediate);
          assert.deepEqual(requests.slice(1), [{ hostId: "local", method: "skills/list", params: { cwds: [repository] } }]);
          assert.equal(window.document.querySelector('[role="option"]')?.textContent, "$repository-skill");
        }
        if (usesRepository || projectless) {
          window.document.querySelector(".codex-panel-phrases-dialog[open]").close();
          window.localStorage.setItem("codex-panel.quick-phrases.action.v1", "fill");
          const previousPhrase = window.document.querySelector(".codex-panel-phrase");
          window.history.pushState({}, "", `/local/${nextThreadId}`);
          window.document.querySelector("[data-above-composer-conversation-id]")
            .setAttribute("data-above-composer-conversation-id", nextThreadId);
          previousPhrase.click();
          assert.equal(editor.textContent, "", "a retained chip must not fill the next conversation");
          window.__codexPanelInjection__.refresh();
          frame();
          await new Promise(setImmediate);
          assert.equal(typeof finishNextThreadRead, "function");
          assert.equal(window.document.querySelector(".codex-panel-phrase").title, "基础短语");
          finishNextThreadRead();
          await new Promise(setImmediate);
          window.document.querySelector(".codex-panel-phrase").click();
          assert.equal(editor.textContent, "基础短语", "the current conversation can still use base phrases");
        }
      } finally {
        window.__codexPanelInjection__?.destroy();
        window.close();
      }
    });
  }
});

test("command search ranks names before descriptions and filters each new query", () => {
  const start = source.indexOf("  function quickPhraseCommandRank(");
  const end = source.indexOf("  function quickPhrasesDocument(", start);
  const rank = vm.runInNewContext(`(${source.slice(start, end).trim()})`);
  const skills = [
    { name: "openai-template:alpha", description: "Use this to review drafts" },
    { name: "shay-skills:code-review" },
    { name: "shay-skills:review-game" },
    { name: "shay-skills:review" },
    { name: "shay-skills:commit", interface: { displayName: "提交代码" } },
  ];
  const matches = query => skills.filter(skill => rank(skill, query) >= 0)
    .sort((left, right) => rank(left, query) - rank(right, query) || left.name.localeCompare(right.name))
    .map(skill => skill.name);
  assert.deepEqual(matches("review"), ["shay-skills:review", "shay-skills:review-game", "shay-skills:code-review", "openai-template:alpha"]);
  assert.deepEqual(matches("review-g"), ["shay-skills:review-game"]);
  assert.deepEqual(matches("提交"), ["shay-skills:commit"]);
  assert.deepEqual(matches("missing-command"), []);
});

test("quick phrase Backspace and Delete remove multiline and whole-document selections", () => {
  const start = source.indexOf("      handleKeyDown(view, event) {", source.indexOf("  function configureQuickPhrases("));
  const end = source.indexOf("      handlePaste(", start);
  const { handleKeyDown } = vm.runInNewContext(`({${source.slice(start, end)}})`, { commands: { hidden: true } });
  const schema = new Schema({ nodes: {
    doc: { content: "paragraph+" }, paragraph: { content: "inline*" }, text: { group: "inline" },
    skillMention: { inline: true, group: "inline", atom: true },
  } });
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("Alpha")]),
    schema.node("paragraph", null, [schema.nodes.skillMention.create()]),
    schema.node("paragraph", null, [schema.text("Gamma")]),
  ]);
  for (const key of ["Backspace", "Delete"]) {
    for (const selection of [TextSelection.create(doc, 3, doc.content.size - 3), new AllSelection(doc)]) {
      const view = {
        state: EditorState.create({ schema, doc, selection }),
        dispatch(transaction) { this.state = this.state.apply(transaction); },
      };
      assert.equal(handleKeyDown(view, { key }), true, `${key} must handle the selected range`);
      assert.equal(view.state.doc.childCount, 1);
      assert.equal(view.state.doc.textContent, selection instanceof AllSelection ? "" : "Alma");
      assert.equal(view.state.doc.firstChild.childCount, selection instanceof AllSelection ? 0 : 1);
      assert.equal(view.state.selection.empty, true);
    }
  }
});

test("quick phrase cards use native mention views without changing the composer or retaining old icons", () => {
  const dom = new JSDOM(`<html lang="zh-CN"><body>
    <div data-codex-composer-root data-composer-placement="home">
      <div data-codex-composer="true" contenteditable="true"></div>
    </div>
  </body></html>`, { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  const entries = new Set();
  const schema = new Schema({ nodes: {
    doc: { content: "paragraph+" }, paragraph: { content: "inline*", toDOM: () => ["p", 0] }, text: { group: "inline" },
    skillMention: { inline: true, group: "inline", attrs: { name: {}, displayName: {} },
      toDOM: node => ["span", { "skill-mention-name": node.attrs.name }, node.attrs.displayName] },
  } });
  let frames = [];
  const editor = window.document.querySelector("[contenteditable]");
  const controller = {
    plainTextMode: false,
    view: { dom: editor },
    setPromptText() { assert.fail("rendering a label must not change the composer draft"); },
    parsePromptText() {
      assert.equal(this.plainTextMode, true);
      return schema.node("doc", null, [schema.node("paragraph", null, [
        schema.nodes.skillMention.create({ name: "shay-skills:commit", displayName: "Shay Skills: Commit" }),
        schema.text(" 请提交"),
      ])]);
    },
    inlineMentionIconRegistry: {
      createView(document, spec) {
        const { dom } = DOMSerializer.renderSpec(document, spec);
        entries.add(dom);
        return { dom, destroy: () => entries.delete(dom) };
      },
      publish() {},
    },
  };
  try {
    window.setTimeout = () => 1;
    window.requestAnimationFrame = callback => { frames.push(callback); return frames.length; };
    window.Element.prototype.getClientRects = function () { return [this.getBoundingClientRect()]; };
    window.Element.prototype.getBoundingClientRect = () => ({ left: 700, top: 52, width: 300, height: 100, bottom: 152 });
    editor.__reactFiber$fixture = { memoizedProps: { composerController: controller }, return: null };
    window.localStorage.setItem("codex-panel.quick-phrases.v1", "[$shay-skills:commit?label=Shay+Skills%3A+Commit](/test/SKILL.md) 请提交");
    window.__CODEX_PANEL_SOURCE_HASH__ = "native-quick-phrase-labels-test";
    window.eval(source);
    const pending = frames; frames = []; pending.forEach(callback => callback(0));
    const panel = window.document.getElementById("codex-panel-quick-phrases");
    assert.equal(panel.querySelector(".codex-panel-phrase > span").textContent, "Shay Skills: Commit 请提交");
    assert.equal(panel.querySelector(".codex-panel-phrase").title, "Shay Skills: Commit 请提交");
    assert.ok(panel.querySelector('[skill-mention-name="shay-skills:commit"]'));
    assert.equal(controller.plainTextMode, false);
    for (let index = 0; index < 3; index++) {
      panel.querySelector(".codex-panel-phrases-action-switch").click();
      assert.equal(entries.size, 1, "rerendering must unregister the previous native mention");
    }
    window.__codexPanelInjection__.destroy();
    assert.equal(entries.size, 0, "injection cleanup must unregister card mentions");
  } finally {
    window.__codexPanelInjection__?.destroy();
    window.close();
  }
});

test("saving a selected skill preserves its native display name and icon when parsed again", () => {
  const start = source.indexOf("  function quickPhrasesDocument(");
  const end = source.indexOf("  function renderQuickPhrases(", start);
  const api = vm.runInNewContext(`(() => { ${source.slice(start, end)} return { quickPhrasesText, quickPhrasesDocument }; })()`, { URLSearchParams });
  const schema = new Schema({ nodes: {
    doc: { content: "paragraph+" }, paragraph: { content: "inline*" }, text: { group: "inline" },
    skillMention: { inline: true, group: "inline", attrs: {
      name: {}, displayName: {}, path: {}, skillIcon: { default: null }, promptLinkLabel: { default: "" },
    } },
  } });
  const mention = schema.nodes.skillMention.create({ name: "shay-skills:commit", displayName: "Commit", path: "/isolated/SKILL.md", skillIcon: "pencil-sparkle" });
  const state = EditorState.create({ schema, doc: schema.node("doc", null, [schema.node("paragraph", null, [mention])]) });
  const controller = {
    getPersistedText(doc, options) {
      assert.equal(options.format, "plain");
      const node = doc.firstChild.firstChild;
      return `[${node.attrs.promptLinkLabel || `$${node.attrs.name}`}](${node.attrs.path})`;
    },
    parsePromptText(text) {
      const [, label, path] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(text);
      const [name, query] = label.slice(1).split("?");
      const params = new URLSearchParams(query);
      return schema.node("doc", null, [schema.node("paragraph", null, [schema.nodes.skillMention.create({
        name, path, displayName: params.get("label") || name, skillIcon: params.get("icon"), promptLinkLabel: label,
      })])]);
    },
  };
  const saved = api.quickPhrasesText(controller, state);
  assert.equal(saved, "[$shay-skills:commit?label=Commit&icon=pencil-sparkle](/isolated/SKILL.md)");
  const restored = api.quickPhrasesDocument(controller, saved).firstChild.firstChild;
  assert.equal(restored.attrs.displayName, "Commit");
  assert.equal(restored.attrs.skillIcon, "pencil-sparkle");
  assert.equal(state.doc.firstChild.firstChild.attrs.promptLinkLabel, "", "serialization must leave the active editor document unchanged");
});
