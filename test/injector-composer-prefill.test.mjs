import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const bridge = await readFile(new URL("../runtime/src/injector/bridge.rs", import.meta.url), "utf8");
const injectedSource = await readFile(new URL("../inject/codex-panel.user.js", import.meta.url), "utf8");
const steps = await Promise.all([0, 1, 2, 3, 4].map(index =>
  readFile(new URL(`../runtime/src/injector/assets/prefill_${index}.js`, import.meta.url), "utf8")));

test("composer prefill queries virtualized Skills by name and waits for the menu to close", () => {
  let selectedAll = false;
  let pendingSkill = null;
  let query = "";
  let overlayClosePolls = 0;
  let delayedMention = null;
  let editorText = "";
  const instruction = [
    "Continue work on issue LOCAL-42: Preserve context",
    "Before acting, use panelctl to read the latest issue content and every comment.",
  ].join("\n\n");
  const skills = [
    { name: "manage-panel", displayName: "Manage Panel", path: "/tmp/links/manage-panel/SKILL.md" },
    { name: "grill-me", displayName: "Grill Me", path: "/tmp/links/grill-me/SKILL.md" },
  ];
  const nativeSkills = [
    { name: "manage-panel", path: "/tmp/source/manage-panel/SKILL.md" },
    { name: "shay-skills:grill-me", path: "/tmp/source/grill-me/SKILL.md" },
  ];
  const mentions = [];
  const editor = {
    get textContent() {
      return editorText;
    },
    getClientRects: () => [1],
    closest: () => null,
    focus() {},
    querySelectorAll(selector) {
      return selector === "[skill-mention-name]" ? mentions : [];
    },
  };
  const button = {
    click() {
      const skill = pendingSkill;
      const nativeSkill = nativeSkills[skills.indexOf(skill)];
      const mention = {
        getAttribute(name) {
          if (name === "skill-mention-name") return nativeSkill.name;
          return name === "skill-mention-path" ? nativeSkill.path : null;
        },
      };
      if (skill.name === "grill-me") {
        delayedMention = mention;
      } else {
        mentions.push(mention);
      }
      editorText += skill.displayName;
      overlayClosePolls = 2;
    },
    querySelectorAll: () => [{ get textContent() { return pendingSkill?.displayName ?? ""; } }],
  };
  const overlay = {
    getClientRects() {
      if (!pendingSkill) return [];
      if (overlayClosePolls > 0 && --overlayClosePolls === 0) pendingSkill = null;
      return pendingSkill ? [1] : [];
    },
    querySelectorAll: () => query === "$" + pendingSkill.name ? [button] : [],
  };
  const document = {
    createRange: () => ({
      selectNodeContents() {
        selectedAll = true;
      },
    }),
    querySelectorAll(selector) {
      return selector === '[data-composer-overlay-floating-ui="true"]' ? [overlay] : [editor];
    },
  };
  const window = {
    getSelection: () => ({ addRange() {}, removeAllRanges() {} }),
  };
  const resolvedSkills = skills.map(skill => ({ ...skill, resolvedPath: skill.path.replace("/links/", "/source/") }));
  const evaluate = (index, skill) => {
    const values = {
      instruction, resolvedSkills, skill_displayName: skill?.displayName, skill_name: skill?.name,
      skill_path: skill?.path, skill_resolvedPath: skill?.resolvedPath,
    };
    const expression = steps[index].replace(/__JSON_(\w+)__/g, (_, key) => JSON.stringify(values[key]));
    return new Function("document", "window", `return (${expression})`)(document, window);
  };
  assert.match(bridge, /format!\("\$\{\}", text\(skill, "name"\)\?\)/);
  assert.match(bridge, /if index \+ 1 < skills\.len\(\) \{\s*wait_evaluation\([\s\S]*?prefill_3\.js[\s\S]*?\.await\?;\s*cdp\.send\("Input\.insertText", json!\(\{"text":" "\}\)\)/);
  assert.deepEqual(evaluate(0), { ready: true, matches: false });
  assert.equal(selectedAll, true);
  for (const skill of resolvedSkills) {
    pendingSkill = skills.find(entry => entry.name === skill.name);
    query = "$";
    assert.deepEqual(evaluate(1, skill), { ready: true, found: false });
    query += skill.name;
    assert.deepEqual(evaluate(1, skill), { ready: true, found: true });
    if (delayedMention) {
      assert.equal(evaluate(2, skill).ready, false);
      mentions.push(delayedMention);
    } else {
      assert.equal(evaluate(3), false);
      assert.equal(evaluate(3), true);
    }
    assert.deepEqual(evaluate(2, skill), { ready: true, pathMatches: true });
  }
  editorText += instruction;
  assert.equal(evaluate(4), true);
  assert.equal(mentions.length, 2);
  assert.match(injectedSource, /const COMPOSER_PREFILL_REQUEST_TIMEOUT_MS = 60_000/);
  assert.match(
    injectedSource,
    /requestHost\("prefill-task-composer", \{[\s\S]*?\}, COMPOSER_PREFILL_REQUEST_TIMEOUT_MS\)/,
  );
});
