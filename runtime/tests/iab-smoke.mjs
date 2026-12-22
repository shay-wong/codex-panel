// 在隔离的 Codex 会话中通过 cua_repl 手动运行。首次使用时先单独调用 await cua.getState()。
// 仅访问普通示例页，不会关闭或刷新用户打开的标签。
const iabState = await cua.getState({ emit: false });
const iab = iabState.browsers.find(browser => browser.id === "iab" || browser.type === "iab");
if (!iab) throw new Error(`内置浏览器不可用：${iabState.errors?.join(", ") ?? "未注册"}`);
const page = await cua.createBrowserTab("iab", "https://example.com", { visible: false });
try {
  const tabs = await cua.listTabs({ browser: "iab", emit: false });
  const current = tabs.find(tab => tab.id === page.id);
  const body = await page.getAXState({ emit: false, disableDiffing: true });
  if (current?.url !== "https://example.com/" || !body.includes("Example Domain")) {
    throw new Error("普通页面的地址或正文读取失败");
  }
  nodeRepl.write({ url: current.url, title: current.title });
} finally {
  await page.close();
}
const remaining = await cua.listTabs({ browser: "iab", emit: false });
if (remaining.some(tab => tab.id === page.id) ||
    iab.tabs.some(previous => !remaining.some(tab => tab.id === previous.id))) {
  throw new Error("测试标签未关闭或原有标签丢失");
}
