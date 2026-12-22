#!/usr/bin/env node
// 离线宿主夹具。检查 Panel 传入的真实进程环境，不连接用户浏览器或外部网站。
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";

assert.ok(process.argv.includes("--remote-debugging-pipe"));
for (const name of ["CODEX_CLI_PATH", "CODEX_APP_RUNTIME_CLI_PATH"]) {
  assert.doesNotMatch(process.env[name] ?? "", /codex-panel-cli-proxy/);
}
assert.equal(process.env.CODEX_PANEL_NATIVE_CLI_REAL, undefined);
const tabs = [{ id: "existing", url: "about:blank" }];
const cua = {
  async getState() {
    return { browsers: [{ id: "iab", tabs: [...tabs] }] };
  },
  async createBrowserTab(browser, url, options) {
    assert.equal(browser, "iab");
    assert.equal(options.visible, false);
    const target = new URL(url);
    assert.equal(target.href, "https://example.com/");
    const tab = { id: "created", url: target.href, title: "Example Domain" };
    tabs.push(tab);
    return {
      id: tab.id,
      async getAXState() { return `heading "${tab.title}"`; },
      async close() { tabs.splice(tabs.indexOf(tab), 1); },
    };
  },
  async listTabs({ browser }) {
    assert.equal(browser, "iab");
    return [...tabs];
  },
};
const nodeRepl = { write: value => writeFileSync(new URL("./result.json", import.meta.url), JSON.stringify(value)) };
