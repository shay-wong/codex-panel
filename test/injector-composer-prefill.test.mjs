import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { Schema } from "prosemirror-model";

const source = await readFile(new URL("../inject/codex-panel.user.js", import.meta.url), "utf8");
const start = source.indexOf("  function taskDraft(");
const end = source.indexOf("  async function checkTaskPanelData(", start);
const { taskDraft, fillTaskDraft } = new Function(`${source.slice(start, end)} return { taskDraft, fillTaskDraft };`)();

const skills = [
  { name: "manage-panel", displayName: "Manage Panel", path: "/test/manage-panel/SKILL.md" },
  { name: "shay-skills:grill-me", displayName: "Grill Me", path: "/test/grill-me/SKILL.md" },
];
const instruction = "Plan LOCAL-42\n\nRead the issue and all comments.";
const prompt = `[$manage-panel?label=Manage+Panel](/test/manage-panel/SKILL.md) [$shay-skills:grill-me?label=Grill+Me](/test/grill-me/SKILL.md) ${instruction}`;

const schema = new Schema({ nodes: {
  doc: { content: "paragraph+" }, paragraph: { content: "inline*" }, text: { group: "inline" },
  skillMention: { inline: true, group: "inline", leafText: node => node.attrs.displayName, attrs: { name: {}, displayName: {}, path: {} } },
} });
const doc = (...content) => schema.node("doc", null, [schema.node("paragraph", null, content)]);
const mentions = [schema.node("skillMention", skills[0]), schema.text(" "), schema.node("skillMention", skills[1])];
const complete = doc(...mentions, schema.text(` ${instruction}`));

function composer() {
  const dom = JSDOM.fragment('<div data-codex-composer-root><div contenteditable="true"></div></div>');
  return {
    writes: [],
    getText() { return this.view.state.doc.textContent; },
    parsePromptText(text) { return text === prompt ? complete : doc(schema.text(text)); },
    setPromptText(text) {
      this.writes.push(text);
      this.view.state.doc = this.parsePromptText(text);
    },
    view: {
      dom: dom.querySelector("[contenteditable]"),
      state: { doc: doc() },
      focus() { this.focused = true; },
    },
  };
}

test("task draft checks native skill parsing without editing, then fills both skills and the instruction once", async () => {
  const controller = composer();
  assert.equal(taskDraft(controller, skills, instruction).prompt, prompt);
  assert.deepEqual(controller.writes, []);
  await fillTaskDraft(controller, skills, instruction);
  assert.deepEqual(controller.writes, [prompt]);
  assert.equal(controller.view.focused, true);
});

test("task draft rejects a native parser that leaves only a dollar sign before writing", async () => {
  const controller = composer();
  controller.parsePromptText = () => doc(schema.text("$"));
  await assert.rejects(fillTaskDraft(controller, skills, instruction), /技能和路径/);
  assert.deepEqual(controller.writes, []);
});

test("task draft rejects a composer that retained only the skills without the instruction", async () => {
  const controller = composer();
  controller.setPromptText = text => {
    controller.writes.push(text);
    controller.view.state.doc = doc(...mentions);
  };
  await assert.rejects(fillTaskDraft(controller, skills, instruction), /正文/);
  assert.deepEqual(controller.writes, [prompt]);
});
