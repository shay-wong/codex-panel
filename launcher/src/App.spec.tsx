import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Theme } from "@radix-ui/themes";
import { afterEach, expect, it, vi } from "vitest";
import App, { type LauncherPreferences, type LauncherSnapshot, type LauncherState, type NativeSettingsMode, type TauriBridge } from "./App";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("can close usage settings while a position save is pending", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const scroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = () => {};
  let finishSave!: (value: unknown) => void;
  let preferences = { showThreadUsage: true, threadUsageAboveComposer: true, usageDotMatrix: false };
  const invoke = vi.fn((command: string, args?: Record<string, unknown>) => {
    if (command === "launcher_ui_state") return Promise.resolve({
      snapshot: { phase: "waiting", childPid: 1, nativeAdaptersFeatures: [] }, preferences,
      dataDirectory: "/disposable/panel-data", logPath: "/disposable/panel.log",
    });
    if (command === "set_launcher_preference") return new Promise(resolve => {
      preferences = { ...preferences, [args!.key as string]: args!.enabled };
      finishSave = resolve;
    });
    return Promise.resolve([]);
  });
  vi.stubGlobal("__TAURI__", { core: { invoke }, event: { listen: async () => () => {} } });
  try {
    render(<Theme><App /></Theme>);
    await act(async () => {});
    fireEvent.mouseDown(screen.getByRole("tab", { name: /偏好设置/ }), { button: 0 });
    fireEvent.mouseDown(screen.getByRole("tab", { name: /聊天/ }), { button: 0 });
    fireEvent.click(screen.getByRole("button", { name: "配置会话用量" }));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "会话用量位置" }), { key: "Enter" });
    await act(async () => { fireEvent.click(screen.getByRole("option", { name: "输入框工具栏" })); });
    expect(invoke).toHaveBeenLastCalledWith("set_launcher_preference", { key: "threadUsageAboveComposer", enabled: false });
    expect((screen.getByRole("button", { name: "关闭" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => { finishSave(preferences); });
    fireEvent.click(screen.getByRole("button", { name: "配置会话用量" }));
    expect(screen.getByRole("combobox", { name: "会话用量位置" }).textContent).toBe("输入框工具栏");
  } finally { HTMLElement.prototype.scrollIntoView = scroll; }
});

it("changes launcher preferences through their controls", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  let preferences = { autoConnectCodex: false, customProviderQuotaFix: false, nativeSettingsMode: "system" as NativeSettingsMode };
  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    if (command === "launcher_ui_state") return {
      snapshot: { phase: "waiting", childPid: 1, nativeAdaptersPhase: "waiting", nativeAdaptersMessage: "", nativeAdaptersFeatures: [] }, preferences,
      dataDirectory: "/disposable/panel-data", logPath: "/disposable/panel.log",
    };
    if (command === "set_launcher_preference") return preferences = { ...preferences, [args!.key as string]: args!.enabled };
    if (command === "set_native_settings_mode") return preferences = { ...preferences, nativeSettingsMode: args!.mode as NativeSettingsMode };
    throw new Error(command);
  });
  vi.stubGlobal("__TAURI__", { core: { invoke }, event: { listen: async () => () => {} } });
  render(<Theme><App /></Theme>);
  await act(async () => {});
  fireEvent.mouseDown(screen.getByRole("tab", { name: /偏好设置/ }), { button: 0, ctrlKey: false });
  const saves = () => invoke.mock.calls.filter(([command]) => command === "set_launcher_preference");
  for (const [id, title, tab] of [
    ["autoConnectCodex", "启动时连接 Codex", "常用"],
    ["customProviderQuotaFix", "移除账号额度不足时 API 发送限制", "模型与高级"],
  ]) {
    fireEvent.mouseDown(screen.getByRole("tab", { name: new RegExp(tab) }), { button: 0, ctrlKey: false });
    const toggle = screen.getByRole("switch", { name: title });
    const row = toggle.closest(".preference-row")!;
    const previousSaves = saves().length;
    for (const target of [within(row as HTMLElement).getByText(title), document.getElementById(`${id}Detail`)!, row]) {
      await act(async () => { fireEvent.click(target); });
    }
    expect(saves()).toHaveLength(previousSaves);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.getAttribute("aria-describedby")).toBe(`${id}Detail`);
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    await act(async () => { fireEvent.click(toggle); });
    expect(saves()).toHaveLength(previousSaves + 1);
    expect(saves().at(-1)).toEqual(["set_launcher_preference", { key: id, enabled: true }]);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  }
  fireEvent.mouseDown(screen.getByRole("tab", { name: /常用/ }), { button: 0, ctrlKey: false });
  const settingsMode = screen.getByRole("combobox", { name: "Codex 设置界面" });
  expect(settingsMode.textContent).toBe("跟随 Codex");
  const scrollIntoView = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = () => {};
  try {
    for (const [mode, label] of [["dialog", "弹窗"], ["page", "整页"], ["system", "跟随 Codex"]]) {
      fireEvent.keyDown(settingsMode, { key: "Enter" });
      await act(async () => { fireEvent.click(screen.getByRole("option", { name: label })); });
      expect(invoke).toHaveBeenLastCalledWith("set_native_settings_mode", { mode });
      expect(settingsMode.textContent).toBe(label);
    }
  } finally { HTMLElement.prototype.scrollIntoView = scrollIntoView; }
});

it("keeps launcher feedback, live status and global preferences working through the native bridge", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const current: LauncherState = {
    snapshot: {
      phase: "waiting", message: "Panel 服务已启动，正在等待 Codex 连接。", version: "0.1.0", buildNumber: "42",
      childPid: 123, openRequestPending: false, embeddedVisible: false,
      threadTabsPhase: "waiting", threadTabsMessage: "",
      nativeAdaptersPhase: "waiting", nativeAdaptersMessage: "", nativeAdaptersFeatures: [],
      updateMessage: "尚未检查更新。", updateNotes: null, updateAvailable: false, updateReady: false, codexUpdateReady: false, codexUpdateAvailable: false, codexUpdateDownloading: false, codexUpdatePhase: "", codexUpdateMessage: "", codexUpdateChecking: false,
      appPath: "/disposable/Codex.app",
    },
    preferences: { newChatProjectMode: "system", showForceReloadSkills: false, sharedSessionBackend: false, autoConnectCodex: true, autoOpenPanel: true, autoDownloadUpdates: true, hideUsageBanner: false, showThreadUsage: true, threadUsageAboveComposer: false, usageDotMatrix: true, usageAnimationMode: "smooth", usageAnimationMinSpeed: 5, usageAnimationMaxSpeed: 40, customProviderQuotaFix: false, customProviderUltrafast: false, showCustomProviderDot: false, disableCodexAutoUpdate: false, disableCodexAutoUpdateCheck: false, petSounds: true, nativeSettingsMode: "system", nativeSidebarLayout: "system", nativeSummaryLayout: "system", terminalLayout: "bottom" },
    autostart: true, dataDirectory: "/disposable/panel-data", logPath: "/disposable/panel.log",
  };
  let statusListener!: (event: { payload: LauncherSnapshot }) => void;
  let finishRestart!: () => void;
  let finishRefresh!: () => void;
  let holdRefresh = false;
  let browserShouldFail = false;
  let discovery: boolean | null = null;
  let discoveryShouldFail = false;
  const unlisten = vi.fn();
  const workflowUrl = "http://127.0.0.1:1/?view=workflow-settings";
  const sharedCliCommand = "'/disposable/panel' --shared-cli";
  const writeClipboard = vi.fn();
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: writeClipboard } });
  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    if (command === "list_pet_animations") return [];
    if (command === "copy_shared_cli_command") return sharedCliCommand;
    if (command === "control_codex_update_download" && args?.action === "discard") {
      expect(args.targetBuild).toBe(current.snapshot.codexUpdateStagedBuild);
      Object.assign(current.snapshot, {
        codexUpdateReady: false,
        codexUpdatePhase: "",
        codexUpdateStagedBuild: null,
        codexUpdateMessage: "已删除下载的 Codex 26.1209.41427",
      });
      return structuredClone(current);
    }
    if (command === "open_embedded_panel") current.snapshot.openRequestPending = true;
    if (command === "open_browser_panel" && browserShouldFail) throw new Error("open failed");
    if (command === "reconnect_codex") await new Promise<void>(resolve => { finishRestart = resolve; });
    if (command === "launcher_ui_state" && holdRefresh) await new Promise<void>(resolve => { finishRefresh = resolve; });
    if (command === "read_model_discovery") {
      if (discoveryShouldFail) throw new Error("配置读取失败");
      return discovery;
    }
    if (command === "set_launcher_preference") {
      if (args?.updateModelDiscovery) discovery = args.enabled ? true : null;
      current.preferences = { ...current.preferences, [args?.key as keyof LauncherPreferences]: args?.enabled };
      if (args?.key === "customProviderUltrafast") current.codexRestartReminder = "Ultrafast";
      if (args?.key === "disableCodexAutoUpdate") current.codexRestartReminder = "Codex 自动更新";
      if (args?.key === "disableCodexAutoUpdateCheck") {
        current.codexRestartReminder = "Codex 自动检查更新";
        if (args.enabled) current.snapshot.codexUpdateMessage = "自动检查已关闭，可手动检查更新。";
      }
      return { ...current.preferences };
    }
    if (command === "set_new_chat_project_mode") {
      current.preferences = { ...current.preferences, newChatProjectMode: args?.mode as LauncherPreferences["newChatProjectMode"] };
      return current.preferences;
    }
    if (command === "set_usage_animation_mode") {
      current.preferences = { ...current.preferences, usageAnimationMode: args?.mode as "smooth" | "morph" };
      return current.preferences;
    }
    if (command === "set_usage_animation_speeds") {
      current.preferences = { ...current.preferences, usageAnimationMinSpeed: args?.minimum as number, usageAnimationMaxSpeed: args?.maximum as number };
      return { ...current.preferences };
    }
    if (command === "set_autostart") return args?.enabled;
    if (command === "workflow_settings_url") return workflowUrl;
    return command === "launcher_ui_state" ? structuredClone(current) : undefined;
  });


  vi.stubGlobal("__TAURI__", {
    core: { invoke },
    event: { listen: async (event: string, listener: typeof statusListener) => {
      if (event === "launcher-status") { statusListener = listener; return unlisten; }
      return () => {};
    } },
  } as unknown as TauriBridge);
  const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
  const click = async (element: HTMLElement) => { await act(async () => { fireEvent.click(element); }); };
  const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  const publish = async (patch: Partial<LauncherSnapshot>) => {
    Object.assign(current.snapshot, patch);
    await act(async () => { statusListener({ payload: { ...current.snapshot } }); });
  };
  const view = render(<Theme><App /></Theme>);
  await act(async () => {});
  expect(document.getElementById("codexUpdateComponent")).toBeTruthy();
  expect(screen.getByText(/无需连接 Codex/)).toBeTruthy();
  expect(button("checkCodexUpdates").disabled).toBe(false);
  await click(button("checkCodexUpdates"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("check_codex_updates");
  await publish({ codexUpdateReady: true });
  expect(document.getElementById("installCodexUpdate")).toBeNull();
  await publish({ phase: "running", codexUpdateReady: true });
  expect(button("installCodexUpdate")).toBeTruthy();
  await click(button("installCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("install_codex_update");
  await publish({ phase: "running", codexUpdateReady: false, codexUpdateAvailable: false, codexUpdateDownloading: false, codexUpdatePhase: "", codexUpdateMessage: "当前已是最新版 · 26.1027.61615" });
  expect(screen.getByText("当前已是最新版 · 26.1027.61615")).toBeTruthy();
  await click(button("checkCodexUpdates"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("check_codex_updates");
  await publish({ codexUpdateChecking: true });
  expect(button("checkCodexUpdates").disabled).toBe(true);
  expect(button("checkCodexUpdates").getAttribute("aria-label")).toContain("正在检查");
  await publish({ codexUpdateChecking: false });
  await publish({ codexUpdateAvailable: true, codexUpdateMessage: "发现新版本 26.new" });
  expect(button("checkCodexUpdates")).toBeTruthy();
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  await publish({ codexUpdateVersions: [
    { version: "26.1117.41037", build: "29803", verified: false },
    { version: "26.1117.31558", build: "29513", verified: true },
    { version: "26.1111.71704", build: "29030", verified: false },
  ] });
  const versionPicker = screen.getByRole("combobox", { name: "目标版本" });
  expect(versionPicker.textContent).toContain("26.1117.31558 · Build 29513");
  expect(button("downloadCodexUpdate").getAttribute("aria-label")).toBe("下载更新");
  fireEvent.keyDown(versionPicker, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: /Build 29030.*未验证.*增量包/ }));
  await click(button("downloadCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("download_codex_update", { targetBuild: "29030" });

  const latest = { version: "26.1212.21740", build: "41015", verified: false, canDownload: false };
  const reachable = { version: "26.1209.41427", build: "40556", verified: false, canDownload: true };
  await publish({ codexUpdateVersions: [latest, reachable] });
  expect(screen.getByText("最新版本 26.1212.21740 · Build 41015 · 无可用更新包")).toBeTruthy();
  expect(versionPicker.textContent).toContain("26.1209.41427 · Build 40556");
  fireEvent.keyDown(versionPicker, { key: "Enter" });
  const unavailable = screen.getByRole("option", { name: /Build 41015.*未验证.*无可用更新包/ });
  expect(unavailable.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("option", { name: /26\.1209\.41427\s*Build 40556/ }));
  await click(button("downloadCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("download_codex_update", { targetBuild: "40556" });

  await publish({
    codexUpdateAvailable: false, codexUpdateVersions: [latest],
    codexUpdateMessage: "有新版本，官方未提供可用更新包",
  });
  expect(screen.getByText("最新版本 26.1212.21740 · Build 41015")).toBeTruthy();
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  expect(versionPicker.textContent).toBe("未获取当前版本");
  fireEvent.keyDown(versionPicker, { key: "Enter" });
  expect(screen.getByRole("option", { name: /Build 41015.*未验证.*无可用更新包/ }).getAttribute("aria-disabled")).toBe("true");
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
  await publish({ codexUpdateAvailable: true, codexUpdateVersions: [latest, reachable] });

  const checksBeforeFailure = invoke.mock.calls.filter(([command]) => command === "check_codex_updates").length;
  await publish({ codexUpdatePhase: "failed", codexUpdateAvailable: true, codexUpdateDownloading: false,
    codexUpdateMessage: "Codex 更新下载失败：官方更新清单中未找到已检查到的版本，请重新检查更新" });
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  expect(button("checkCodexUpdates").getAttribute("aria-label")).toBe("检查更新");
  expect(button("checkCodexUpdates").disabled).toBe(false);
  await click(button("checkCodexUpdates"));
  await advance(300);
  expect(invoke.mock.calls.filter(([command]) => command === "check_codex_updates")).toHaveLength(checksBeforeFailure + 1);
  await publish({ codexUpdatePhase: "", codexUpdateAvailable: true, codexUpdateMessage: "发现新版本 26.new" });
  expect(button("downloadCodexUpdate")).toBeTruthy();
  await publish({ codexUpdateDownloading: true, codexUpdateMessage: "正在下载更新 · 42%" });
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  expect(document.getElementById("installCodexUpdate")).toBeNull();
  await publish({ codexUpdatePhase: "downloading" });
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  await click(button("pauseCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("control_codex_update_download", { action: "pause" });
  await publish({ codexUpdatePhase: "paused", codexUpdateDownloading: false });
  expect(document.getElementById("pauseCodexUpdate")).toBeNull();
  await click(button("resumeCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("control_codex_update_download", { action: "resume" });
  await publish({ codexUpdatePhase: "verifying", codexUpdateDownloading: true });
  expect(document.getElementById("pauseCodexUpdate")).toBeNull();
  expect(document.getElementById("resumeCodexUpdate")).toBeNull();
  await click(button("cancelCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("control_codex_update_download", { action: "cancel" });
  await publish({ codexUpdatePhase: "cancelled", codexUpdateDownloading: false });
  expect(button("downloadCodexUpdate")).toBeTruthy();
  const installed = { version: "26.1209.41012", build: "40200", verified: false, adaptation: "unverified" as const, canDownload: false, installed: true };
  await publish({ nativeAdaptersPhase: "ready", codexUpdateReady: true, codexUpdateDownloading: false, codexUpdatePhase: "ready", codexUpdateVersions: [installed] });
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  expect(button("installCodexUpdate")).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "目标版本" }), { key: "Enter" });
  expect(screen.getByRole("option", { name: /26\.1209\.41012\s*Build 40200.*未验证.*当前版本/ }).getAttribute("aria-disabled")).toBe("true");
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });

  const other = { version: "26.1209.32027", build: "39845", verified: false, canDownload: true };
  const unavailableBetween = { version: "26.1209.40545", build: "39700", verified: false, canDownload: false };
  const fullPackage = { ...latest, canDownload: true, packageKind: "full" as const, packageSize: 1_270_000_000, adaptation: "partial" as const };
  const stagedOnly = { ...reachable, canDownload: false };
  await publish({ codexUpdateStagedBuild: "40556", codexUpdateVersions: [stagedOnly] });
  await click(button("checkCodexUpdates"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("check_codex_updates");
  expect(button("installCodexUpdate")).toBeTruthy();
  await publish({ codexUpdateVersions: [latest, stagedOnly] });
  expect(screen.getByText("最新版本 26.1212.21740 · Build 41015 · 无可用更新包")).toBeTruthy();
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  await publish({ codexUpdateVersions: [fullPackage, stagedOnly] });
  expect(screen.getByRole("combobox", { name: "目标版本" }).textContent).toContain("Build 40556");
  expect(button("installCodexUpdate")).toBeTruthy();
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  await publish({ codexUpdateVersions: [reachable, other, fullPackage, unavailableBetween, installed] });
  const stagedPicker = screen.getByRole("combobox", { name: "目标版本" });
  expect(stagedPicker.textContent).toContain("Build 40556");
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  fireEvent.keyDown(stagedPicker, { key: "Enter" });
  expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual([
    expect.stringMatching(/Build 41015.*部分适配.*完整包.*1\.27 GB/),
    expect.stringMatching(/Build 40556.*已下载/),
    expect.stringMatching(/Build 40200.*当前版本/),
    expect.stringMatching(/Build 39700.*无可用更新包/),
    expect.stringMatching(/Build 39845.*增量包/),
  ]);
  fireEvent.click(screen.getByRole("option", { name: /Build 41015.*部分适配.*完整包.*1\.27 GB/ }));
  expect(invoke).not.toHaveBeenCalledWith("download_codex_update", { targetBuild: "41015" });
  expect(document.getElementById("installCodexUpdate")).toBeNull();
  expect(document.getElementById("discardCodexUpdate")).toBeNull();
  expect(button("downloadCodexUpdate").getAttribute("aria-label")).toBe("下载所选版本");
  await click(button("downloadCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("download_codex_update", { targetBuild: "41015" });
  fireEvent.keyDown(stagedPicker, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: /26\.1209\.41427\s*Build 40556/ }));
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  await click(button("installCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("install_codex_update", { targetBuild: "40556" });
  const discardAction = ["control_codex_update_download", { action: "discard", targetBuild: "40556" }] as const;
  await click(button("discardCodexUpdate"));
  expect(screen.getByRole("alertdialog").textContent).toContain("26.1209.41427（Build 40556）");
  await click(screen.getByRole("button", { name: "取消" }));
  expect(invoke).not.toHaveBeenCalledWith(...discardAction);
  await click(button("discardCodexUpdate"));
  await click(screen.getByRole("button", { name: "删除" }));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith(...discardAction);
  expect(screen.getByText("已删除下载的 Codex 26.1209.41427")).toBeTruthy();
  expect(stagedPicker.textContent).toContain("Build 40556");
  expect(document.getElementById("installCodexUpdate")).toBeNull();
  expect(document.getElementById("discardCodexUpdate")).toBeNull();
  expect(button("downloadCodexUpdate")).toBeTruthy();

  await publish({
    codexUpdateReady: false, codexUpdateAvailable: false, codexUpdateStagedBuild: null, codexUpdatePhase: "",
    codexUpdateMessage: "当前已是最新版 · 26.1209.41427",
    codexUpdateVersions: [installed, { ...other, canDownload: false, downgrade: true }],
  });
  expect(screen.getByText("当前已是最新版 · 26.1209.41427")).toBeTruthy();
  expect(screen.queryByText(/最新版本 26\.1209\.32027/)).toBeNull();
  const rollbackPicker = screen.getByRole("combobox", { name: "目标版本" });
  expect(rollbackPicker.textContent).toBe("当前版本 · 26.1209.41012 · Build 40200");
  expect(button("checkCodexUpdates").disabled).toBe(false);
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  fireEvent.keyDown(rollbackPicker, { key: "Enter" });
  expect(screen.getByRole("option", { name: /Build 39845.*未验证.*无可用更新包/ }).getAttribute("aria-disabled")).toBe("true");
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
  const olderFullPackage = { ...other, packageKind: "full" as const, downgrade: true };
  await publish({
    phase: "stopped", childPid: null, nativeAdaptersPhase: "ready",
    codexUpdateAvailable: true,
    codexUpdateVersions: [olderFullPackage, installed],
  });
  expect(rollbackPicker.textContent).toBe("当前版本 · 26.1209.41012 · Build 40200");
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  fireEvent.keyDown(rollbackPicker, { key: "Enter" });
  expect(screen.getByRole("option", { name: /Build 40200.*未验证.*当前版本/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("option", { name: /Build 39845.*可回退.*未验证.*完整包/ }));
  expect(rollbackPicker.textContent).toContain("26.1209.32027 · Build 39845");
  expect(document.getElementById("installCodexUpdate")).toBeNull();
  expect(button("checkCodexUpdates").disabled).toBe(false);
  await click(button("downloadCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("download_codex_update", { targetBuild: "39845" });
  await publish({ codexUpdatePhase: "downloading", codexUpdateDownloading: true, codexUpdateMessage: "正在下载更新 · 42%" });
  expect(screen.getByText("正在下载更新 · 42%")).toBeTruthy();
  expect(button("pauseCodexUpdate").disabled).toBe(false);
  await publish({ codexUpdatePhase: "paused", codexUpdateDownloading: false });
  expect(button("resumeCodexUpdate").disabled).toBe(false);
  await publish({ codexUpdateReady: true, codexUpdateStagedBuild: "39845", codexUpdatePhase: "ready" });
  expect(document.getElementById("downloadCodexUpdate")).toBeNull();
  expect(button("discardCodexUpdate").disabled).toBe(false);
  expect(button("installCodexUpdate").getAttribute("aria-label")).toBe("回退 Codex 并重启");
  await click(button("installCodexUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("install_codex_update", { targetBuild: "39845" });
  await publish({ phase: "running", childPid: 123, nativeAdaptersPhase: "waiting", codexUpdateReady: false, codexUpdateStagedBuild: null, codexUpdateAvailable: false, codexUpdateVersions: [] });
  const autoUpdate = within(document.getElementById("codexUpdateComponent")!).getByRole("switch", { name: "禁止 Codex 自动更新" });
  expect(autoUpdate.getAttribute("aria-checked")).toBe("false");
  await click(autoUpdate);
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "disableCodexAutoUpdate", enabled: true });
  expect(autoUpdate.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText(/Codex 自动更新 设置已保存/)).toBeTruthy();
  await click(autoUpdate);
  expect(current.preferences.disableCodexAutoUpdate).toBe(false);

  const autoCheck = within(document.getElementById("codexUpdateComponent")!).getByRole("switch", { name: "禁止 Codex 自动检查更新" });
  expect(autoCheck.getAttribute("aria-checked")).toBe("false");
  await click(autoCheck);
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "disableCodexAutoUpdateCheck", enabled: true });
  expect(autoCheck.getAttribute("aria-checked")).toBe("true");
  expect(autoUpdate.getAttribute("aria-checked")).toBe("false");
  expect(screen.getByText(/Codex 自动检查更新 设置已保存/)).toBeTruthy();
  expect(screen.getByText("自动检查已关闭，可手动检查更新。")).toBeTruthy();
  expect(button("checkCodexUpdates").disabled).toBe(false);
  await publish({ codexUpdateAvailable: true, codexUpdatePhase: "", codexUpdateMessage: "发现新版本 26.new", codexUpdateVersions: [fullPackage] });
  expect(button("downloadCodexUpdate").disabled).toBe(false);
  expect(button("checkCodexUpdates").disabled).toBe(false);
  const checksWithAutoCheckDisabled = invoke.mock.calls.filter(([command]) => command === "check_codex_updates").length;
  await click(button("checkCodexUpdates"));
  await advance(300);
  expect(invoke.mock.calls.filter(([command]) => command === "check_codex_updates")).toHaveLength(checksWithAutoCheckDisabled + 1);
  await publish({ codexUpdateDownloading: true, codexUpdatePhase: "downloading" });
  expect(button("checkCodexUpdates")).toBeNull();
  await publish({ codexUpdateReady: true, codexUpdateDownloading: false, codexUpdatePhase: "ready", codexUpdateVersions: [] });
  expect(button("installCodexUpdate")).toBeTruthy();
  expect(button("checkCodexUpdates")).toBeNull();
  await publish({ codexUpdateReady: false, codexUpdateAvailable: true, codexUpdatePhase: "", codexUpdateVersions: [fullPackage] });
  await click(autoCheck);
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "disableCodexAutoUpdateCheck", enabled: false });
  expect(autoCheck.getAttribute("aria-checked")).toBe("false");
  expect(button("checkCodexUpdates")).toBeNull();
  await publish({ codexUpdateAvailable: false });

  await publish({ phase: "waiting", codexUpdateReady: false });
  expect(document.getElementById("codexUpdateComponent")).toBeTruthy();
  expect(document.getElementById("installCodexUpdate")).toBeNull();
  expect(document.getElementById("embeddedComponent")?.contains(button("panelAction"))).toBe(true);
  expect(document.getElementById("panelComponent")?.contains(button("serviceToggle"))).toBe(true);
  expect(document.getElementById("panelComponent")?.contains(button("restartService"))).toBe(true);
  expect(document.getElementById("codexComponent")?.contains(button("openCodex"))).toBe(true);
  expect(document.getElementById("codexComponent")?.contains(button("restartCodex"))).toBe(true);
  expect(document.querySelector(".page-heading")?.contains(button("browserPanel"))).toBe(true);
  expect(document.querySelector(".sidebar-footer")).toBeNull();
  expect(button("checkCodexUpdates").disabled).toBe(false);
  fireEvent.mouseDown(screen.getByRole("tab", { name: /关于/ }), { button: 0, ctrlKey: false });
  expect(document.getElementById("version")?.textContent).toBe("版本 0.1.0 · Build 42");
  await publish({ buildNumber: null });
  expect(document.getElementById("version")?.textContent).toBe("版本 0.1.0");
  expect(within(document.getElementById("aboutView")!).getByRole("button", { name: "检查更新" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "版本说明" })).toBeNull();
  await publish({ updateAvailable: true, updateNotes: "## 更新内容\n\n- 恢复 **GPT-6.2** 的 UF 选择。\n- 保留原生安装流程。" });
  const updateNotes = screen.getByRole("region", { name: "版本说明" });
  expect(within(updateNotes).getByRole("heading", { name: "更新内容" })).toBeTruthy();
  expect(within(updateNotes).getAllByRole("listitem")).toHaveLength(2);
  expect(within(updateNotes).getByText("GPT-6.2").tagName).toBe("STRONG");
  await publish({ updateNotes: null });
  expect(within(updateNotes).getByText("该版本暂无版本说明。")).toBeTruthy();
  await publish({ updateAvailable: false, updateNotes: null });
  expect(screen.queryByRole("region", { name: "版本说明" })).toBeNull();
  expect(document.getElementById("installUpdate")).toBeNull();
  await publish({ updateReady: true });
  await click(button("installUpdate"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("install_available_update");
  fireEvent.mouseDown(screen.getByRole("tab", { name: /运行概览/ }), { button: 0, ctrlKey: false });

  await click(button("panelAction"));
  expect(button("panelAction").getAttribute("aria-label")).toBe("等待连接");
  expect(button("panelAction").disabled).toBe(true);
  await advance(300);
  expect(button("panelAction").disabled).toBe(true);
  await publish({ phase: "running", openRequestPending: false });
  expect(button("panelAction").getAttribute("aria-label")).toBe("打开面板");
  expect(button("panelAction").disabled).toBe(false);
  expect(document.getElementById("panelStatus")?.textContent).toBe("运行中 · PID 123");
  expect(document.getElementById("codexStatus")?.textContent).toBe("连接已就绪");
  expect(document.getElementById("embeddedStatus")?.textContent).toBe("可以打开");

  const runtimeRestartNotice = () => screen.queryByText(/Codex 仍在使用旧版 Panel 的启动方式，可能影响内置浏览器/);
  await publish({ ultrafastRestartRequired: true, bundledCua: true });
  expect(runtimeRestartNotice()?.textContent).not.toContain("Fast");
  expect(runtimeRestartNotice()?.textContent).toContain("重启会中断正在运行的任务");
  expect(screen.getByText(/Codex 自动检查更新 设置已保存/)).toBeTruthy();
  current.codexRestartReminder = null;
  await publish({ phase: "waiting", ultrafastRestartRequired: false });
  expect(screen.getByText(/Codex 自动检查更新 设置已保存/)).toBeTruthy();
  await publish({ phase: "running", ultrafastRestartRequired: true });
  expect(runtimeRestartNotice()).toBeTruthy();
  expect(screen.queryByText(/设置已保存/)).toBeNull();
  expect(document.getElementById("codexStatus")?.textContent).toBe("连接已就绪");
  expect(button("panelAction").disabled).toBe(false);
  await click(screen.getByRole("button", { name: "稍后" }));
  await publish({ ultrafastRestartRequired: true });
  expect(runtimeRestartNotice()).toBeNull();
  await publish({ ultrafastRestartRequired: false });
  await publish({ ultrafastRestartRequired: true });
  expect(runtimeRestartNotice()).toBeTruthy();
  await click(screen.getByRole("button", { name: "立即重启 Codex" }));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("restart_codex");
  await publish({ ultrafastRestartRequired: false });
  expect(runtimeRestartNotice()).toBeNull();
  await publish({ ultrafastRestartRequired: true, bundledCua: false });
  expect(screen.getByText(/Fast \/ Ultrafast 的启动配置尚未生效/).textContent).not.toContain("内置浏览器");
  await publish({ phase: "waiting", ultrafastRestartRequired: false });
  expect(screen.queryByText(/Fast \/ Ultrafast 的启动配置尚未生效/)).toBeNull();
  await publish({ phase: "running" });

  await click(button("openCodex"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("open_codex");
  await click(button("restartCodex"));
  await advance(300);
  expect(invoke).toHaveBeenCalledWith("restart_codex");

  await click(button("restartService"));
  expect(button("restartService").getAttribute("aria-busy")).toBe("true");
  expect(button("refresh").getAttribute("aria-busy")).toBeNull();
  expect(button("refresh").disabled).toBe(true);
  await act(async () => { finishRestart(); });
  await advance(299);
  expect(button("restartService").classList.contains("is-busy")).toBe(true);
  await advance(1);
  expect(button("restartService").classList.contains("is-success")).toBe(true);

  // 更新丢失启动参数时，即使此前排队打开面板，恢复按钮也必须可点击。
  await publish({ phase: "restart_required", openRequestPending: true, message: "Codex 已经更新，请点击下方按钮重新启动" });
  expect(button("checkCodexUpdates").disabled).toBe(false);
  expect(screen.getByRole("button", { name: "重启 Codex 并连接" })).toBeTruthy();
  expect(button("panelAction").disabled).toBe(false);
  const recoveryCount = invoke.mock.calls.filter(([command]) => command === "reconnect_codex").length;
  await click(button("panelAction"));
  expect(invoke.mock.calls.filter(([command]) => command === "reconnect_codex")).toHaveLength(recoveryCount + 1);
  await act(async () => { finishRestart(); });
  await advance(300);
  expect(button("panelAction").disabled).toBe(false);
  await publish({ phase: "running", openRequestPending: false });
  expect(button("panelAction").getAttribute("aria-label")).toBe("打开面板");

  holdRefresh = true;
  await click(button("refresh"));
  expect(button("refresh").classList.contains("is-busy")).toBe(true);
  await act(async () => { finishRefresh(); });
  await advance(300);
  expect(button("refresh").classList.contains("is-success")).toBe(true);
  holdRefresh = false;
  await click(button("browserPanel"));
  await advance(299);
  expect(button("browserPanel").classList.contains("is-busy")).toBe(true);
  await advance(1);
  expect(button("browserPanel").classList.contains("is-success")).toBe(true);
  browserShouldFail = true;
  await click(button("browserPanel"));
  await advance(300);
  expect(button("browserPanel").classList.contains("is-failed")).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("open failed");
  await advance(900);
  expect(button("browserPanel").classList.contains("is-failed")).toBe(false);
  await publish({ phase: "waiting" });
  expect(document.getElementById("codexStatus")?.textContent).toBe("正在等待连接");
  expect(document.getElementById("embeddedStatus")?.textContent).toBe("尚未就绪");
  expect(button("panelAction").getAttribute("aria-label")).toContain("等待连接");

  const selectTab = (name: string) => {
    fireEvent.mouseDown(screen.getByRole("tab", { name: new RegExp(name) }), { button: 0, ctrlKey: false });
  };
  selectTab("偏好设置");
  expect(screen.getByRole("tabpanel", { name: /常用/ })).toBeTruthy();
  const autoConnect = screen.getByRole("switch", { name: "启动时连接 Codex" });
  expect(autoConnect.getAttribute("aria-checked")).toBe("true");
  await click(autoConnect);
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "autoConnectCodex", enabled: false });
  const autoOpen = screen.getByRole("switch", { name: "连接后打开任务面板" }) as HTMLButtonElement;
  expect(autoOpen.disabled).toBe(true);
  expect(autoOpen.getAttribute("aria-checked")).toBe("true");
  selectTab("聊天");
  expect(screen.queryByRole("switch", { name: "连接后打开任务面板" })).toBeNull();
  selectTab("常用");
  const reopenedAutoOpen = screen.getByRole("switch", { name: "连接后打开任务面板" }) as HTMLButtonElement;
  expect(reopenedAutoOpen.disabled).toBe(true);
  expect(reopenedAutoOpen.getAttribute("aria-checked")).toBe("true");
  await click(screen.getByRole("switch", { name: "启动时连接 Codex" }));
  expect(reopenedAutoOpen.disabled).toBe(false);
  selectTab("聊天");
  const projectMode = screen.getByRole("combobox", { name: "新聊天默认项目" });
  expect(projectMode.textContent).toBe("沿用上次项目");
  const scrollIntoView = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = () => {};
  try {
    for (const [mode, label] of [["current", "当前会话的项目"], ["projectless", "不带项目"], ["system", "沿用上次项目"]]) {
      fireEvent.keyDown(projectMode, { key: "Enter" });
      await click(screen.getByRole("option", { name: label }));
      expect(invoke).toHaveBeenCalledWith("set_new_chat_project_mode", { mode });
      expect(projectMode.textContent).toBe(label);
    }
  } finally { HTMLElement.prototype.scrollIntoView = scrollIntoView; }
  selectTab("模型与高级");
  const sharedSession = screen.getByRole("switch", { name: "App 与 CLI 共享会话" });
  expect(sharedSession.getAttribute("aria-checked")).toBe("false");
  expect(button("copySharedCliCommand")).toBeNull();
  await click(sharedSession);
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "sharedSessionBackend", enabled: true });
  expect(sharedSession.getAttribute("aria-checked")).toBe("true");
  await click(button("copySharedCliCommand"));
  expect(invoke).toHaveBeenCalledWith("copy_shared_cli_command");
  expect(writeClipboard).toHaveBeenCalledWith(sharedCliCommand);
  expect(button("copySharedCliCommand").textContent).toBe("已复制");
  await click(sharedSession);
  expect(button("copySharedCliCommand")).toBeNull();
  selectTab("聊天");
  await click(screen.getByRole("switch", { name: "隐藏额度耗尽提示" }));
  expect(current.preferences).toEqual({ newChatProjectMode: "system", showForceReloadSkills: false, sharedSessionBackend: false, autoConnectCodex: true, autoOpenPanel: true, autoDownloadUpdates: true, hideUsageBanner: true, showThreadUsage: true, threadUsageAboveComposer: false, usageDotMatrix: true, usageAnimationMode: "smooth", usageAnimationMinSpeed: 5, usageAnimationMaxSpeed: 40, customProviderQuotaFix: false, customProviderUltrafast: false, showCustomProviderDot: false, disableCodexAutoUpdate: false, disableCodexAutoUpdateCheck: false, petSounds: true, nativeSettingsMode: "system", nativeSidebarLayout: "system", nativeSummaryLayout: "system", terminalLayout: "bottom" });
  selectTab("模型与高级");
  const quotaFix = screen.getByRole("switch", { name: "移除账号额度不足时 API 发送限制" });
  const restartCount = invoke.mock.calls.filter(([command]) => command === "reconnect_codex").length;
  await click(quotaFix);
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "customProviderQuotaFix", enabled: true });
  expect(quotaFix.getAttribute("aria-checked")).toBe("true");
  await click(quotaFix);
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "customProviderQuotaFix", enabled: false });
  expect(quotaFix.getAttribute("aria-checked")).toBe("false");
  const dot = screen.getByRole("switch", { name: "恢复 Dot 入口" });
  expect(dot.getAttribute("aria-checked")).toBe("false");
  await click(dot);
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "showCustomProviderDot", enabled: true });
  expect(dot.getAttribute("aria-checked")).toBe("true");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByText(/Ultrafast 设置已保存/)).toBeNull();
  const ultrafast = screen.getByRole("switch", { name: "显示 Fast / Ultrafast 选项" });
  expect(ultrafast.getAttribute("aria-checked")).toBe("false");
  await click(ultrafast);
  expect(invoke).toHaveBeenCalledWith("read_model_discovery");
  expect(within(screen.getByRole("alertdialog")).getAllByRole("button")).toHaveLength(2);
  expect(ultrafast.getAttribute("aria-checked")).toBe("false");
  await act(async () => { fireEvent.keyDown(document.activeElement!, { key: "Escape" }); });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(ultrafast.getAttribute("aria-checked")).toBe("false");
  await click(ultrafast);
  await click(screen.getByRole("button", { name: "仅开启，不改配置" }));
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "customProviderUltrafast", enabled: true });
  expect(ultrafast.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText(/Ultrafast 设置已保存/)).toBeTruthy();
  const codexRestarts = invoke.mock.calls.filter(([command]) => command === "restart_codex").length;
  await click(screen.getByRole("button", { name: "稍后" }));
  expect(screen.queryByText(/Ultrafast 设置已保存/)).toBeNull();
  expect(invoke.mock.calls.filter(([command]) => command === "restart_codex")).toHaveLength(codexRestarts);
  await click(ultrafast); // No persisted setting: disable without a prompt.
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "customProviderUltrafast", enabled: false });
  discovery = true;
  await click(ultrafast); // Already enabled: enable without a prompt.
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(ultrafast.getAttribute("aria-checked")).toBe("true");

  await publish({ appPath: "C:\\Program Files\\WindowsApps\\OpenAI.Codex\\app\\ChatGPT.exe", ultrafastUnavailableReason: null });
  const storeToggle = screen.getByRole("switch", { name: "显示 Fast / Ultrafast 选项" }) as HTMLButtonElement;
  expect(storeToggle.disabled).toBe(false);
  expect(storeToggle.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText(/按本地自定义 API 的模型目录显示可用档位/)).toBeTruthy();
  await click(ultrafast);
  await click(screen.getByRole("button", { name: "仅关闭，保留配置" }));
  await publish({ appPath: "/disposable/Codex.app", ultrafastUnavailableReason: null });
  expect(discovery).toBe(true);
  discovery = false;
  await click(ultrafast);
  await click(screen.getByRole("button", { name: "仅开启，不改配置" }));
  await click(ultrafast); // An explicit false is still a persisted setting.
  expect(within(screen.getByRole("alertdialog")).getAllByRole("button")).toHaveLength(2);
  await click(screen.getByRole("button", { name: "仅关闭，保留配置" }));
  expect(discovery).toBe(false);
  await click(ultrafast);
  await click(screen.getByRole("button", { name: "添加配置并开启" }));
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "customProviderUltrafast", enabled: true, updateModelDiscovery: true });
  await click(ultrafast);
  await click(screen.getByRole("button", { name: "删除配置并关闭" }));
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "customProviderUltrafast", enabled: false, updateModelDiscovery: true });
  await click(screen.getByRole("button", { name: "立即重启 Codex" }));
  await advance(300);
  expect(invoke.mock.calls.filter(([command]) => command === "restart_codex")).toHaveLength(codexRestarts + 1);
  await click(screen.getByRole("button", { name: "稍后" }));
  discoveryShouldFail = true;
  const saveCount = invoke.mock.calls.filter(([command]) => command === "set_launcher_preference").length;
  await click(ultrafast);
  expect(screen.getByText("Error: 配置读取失败")).toBeTruthy();
  expect(ultrafast.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByText(/Ultrafast 设置已保存/)).toBeNull();
  expect(invoke.mock.calls.filter(([command]) => command === "set_launcher_preference")).toHaveLength(saveCount);
  expect(invoke.mock.calls.filter(([command]) => command === "reconnect_codex")).toHaveLength(restartCount);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(current.preferences.hideUsageBanner).toBe(true);
  selectTab("常用");
  await click(screen.getByRole("switch", { name: "登录时启动" }));
  expect(invoke).toHaveBeenCalledWith("set_autostart", { enabled: false });
  expect(screen.getByRole("switch", { name: "登录时启动" }).getAttribute("aria-checked")).toBe("false");
  selectTab("工作流");
  await click(button("configureWorkflows"));
  expect((screen.getByTitle("全局工作流设置") as HTMLIFrameElement).src).toBe(workflowUrl);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.getElementById("preferencesView")?.contains(screen.getByTitle("全局工作流设置"))).toBe(true);
  expect(screen.queryByRole("tablist", { name: "设置分类" })).toBeNull();
  expect(screen.getByTitle("全局工作流设置").closest(".workflow-page")).toBeTruthy();
  await advance(300);
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      source: (screen.getByTitle("全局工作流设置") as HTMLIFrameElement).contentWindow,
      origin: new URL(workflowUrl).origin,
      data: { type: "panel:workflow-settings-close" },
    }));
  });
  expect(screen.queryByTitle("全局工作流设置")).toBeNull();
  expect(screen.getByRole("tab", { name: /工作流/, selected: true })).toBeTruthy();
  expect(screen.getByRole("tabpanel", { name: /工作流/ })).toBeTruthy();
  expect(button("configureWorkflows")).toBeTruthy();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  view.unmount();
  expect(unlisten).toHaveBeenCalledOnce();
}, 15_000);

it("keeps restart reminders until a confirmed restart starts, including after reopening Panel", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  let reminder: string | null = "模型上下文";
  let restart: "cancelled" | "failed" | "started" = "cancelled";
  let windowOpened!: () => void;
  let statusListener!: (event: { payload: LauncherSnapshot }) => void;
  const snapshot: LauncherSnapshot = {
    phase: "running", version: "test", childPid: 123, appPath: "/disposable/Codex.app", message: "Ready",
    embeddedVisible: true, threadTabsPhase: "ready", threadTabsMessage: "",
    nativeAdaptersPhase: "ready", nativeAdaptersMessage: "", nativeAdaptersFeatures: [],
    openRequestPending: false, updateMessage: "", updateNotes: null, updateAvailable: false, updateReady: false,
    codexUpdateReady: false, codexUpdateAvailable: false, codexUpdateDownloading: false,
    codexUpdatePhase: "", codexUpdateMessage: "", codexUpdateChecking: false,
  };
  const invoke = vi.fn(async (command: string) => {
    if (command === "restart_codex") {
      if (restart === "failed") throw new Error("启动失败");
      if (restart === "started") {
        reminder = null;
        snapshot.phase = "starting";
      }
    }
    return { snapshot: { ...snapshot }, preferences: {}, codexRestartReminder: reminder, autostart: false };
  });
  vi.stubGlobal("__TAURI__", {
    core: { invoke },
    event: { listen: async (event: string, listener: typeof statusListener) => {
      if (event === "launcher-status") statusListener = listener;
      else if (event === "launcher-window-opened") windowOpened = listener as unknown as () => void;
      return () => {};
    } },
  });
  let view = render(<Theme><App /></Theme>);
  await act(async () => {});
  expect(screen.getByText(/模型上下文 设置已保存/)).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "稍后" })); });
  expect(screen.queryByText(/模型上下文 设置已保存/)).toBeNull();
  await act(async () => { windowOpened(); });
  expect(screen.getByText(/模型上下文 设置已保存/)).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "稍后" })); });
  view.unmount();
  view = render(<Theme><App /></Theme>);
  await act(async () => {});
  expect(screen.getByText(/模型上下文 设置已保存/)).toBeTruthy();
  await act(async () => { statusListener({ payload: { ...snapshot, phase: "waiting" } }); });
  expect(screen.getByText(/模型上下文 设置已保存/)).toBeTruthy();

  for (const outcome of ["cancelled", "failed", "started"] as const) {
    restart = outcome;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "立即重启 Codex" })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    if (outcome !== "started") expect(screen.getByText(/模型上下文 设置已保存/)).toBeTruthy();
    else expect(screen.queryByText(/模型上下文 设置已保存/)).toBeNull();
  }
  await act(async () => { windowOpened(); });
  expect(screen.queryByText(/模型上下文 设置已保存/)).toBeNull();

  reminder = "Ultrafast";
  snapshot.phase = "running";
  await act(async () => { windowOpened(); });
  expect(screen.getByText(/Ultrafast 设置已保存/)).toBeTruthy();
  await act(async () => { statusListener({ payload: { ...snapshot, phase: "waiting" } }); });
  reminder = null; // An external Codex restart is still detected by the native layer.
  await act(async () => { statusListener({ payload: snapshot }); });
  expect(screen.queryByText(/Ultrafast 设置已保存/)).toBeNull();
  view.unmount();
});

it("opens pets from its own navigation page and refreshes the real selection when the launcher reopens", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const state: LauncherState = {
    snapshot: { phase: "running", version: "test", message: "Ready", childPid: 1, embeddedVisible: true, threadTabsPhase: "ready", threadTabsMessage: "", nativeAdaptersPhase: "ready", nativeAdaptersMessage: "", nativeAdaptersFeatures: [], openRequestPending: false, updateMessage: "", updateNotes: null, updateAvailable: false, updateReady: false, codexUpdateReady: false, codexUpdateAvailable: false, codexUpdateDownloading: false, codexUpdatePhase: "", codexUpdateMessage: "", codexUpdateChecking: false, appPath: "/disposable/Codex.app" },
    preferences: { newChatProjectMode: "system", showForceReloadSkills: false, sharedSessionBackend: false, autoConnectCodex: true, autoOpenPanel: true, autoDownloadUpdates: true, hideUsageBanner: false, showThreadUsage: true, threadUsageAboveComposer: false, usageDotMatrix: true, usageAnimationMode: "smooth", usageAnimationMinSpeed: 5, usageAnimationMaxSpeed: 40, customProviderQuotaFix: false, customProviderUltrafast: false, showCustomProviderDot: false, disableCodexAutoUpdate: false, disableCodexAutoUpdateCheck: false, petSounds: true, nativeSettingsMode: "system", nativeSidebarLayout: "system", nativeSummaryLayout: "system", terminalLayout: "bottom" },
    autostart: false, dataDirectory: "/disposable/panel-data", logPath: "/disposable/panel.log",
  };
  let selected: string | null = "panel-lumi";
  let windowOpened!: () => void;
  const invoke = vi.fn(async (command: string, args?: { key: keyof LauncherPreferences; enabled: boolean }) => {
    if (command === "launcher_ui_state") return structuredClone(state);
    if (command === "set_launcher_preference") return state.preferences = { ...state.preferences, [args!.key]: args!.enabled };
    if (command === "list_pet_animations") return [];
    if (command === "read_pet_selection") return { petId: selected };
    throw new Error(command);
  });
  vi.stubGlobal("__TAURI__", { core: { invoke }, event: { listen: async (event: string, listener: () => void) => {
    if (event === "launcher-window-opened") windowOpened = listener;
    return () => {};
  } } });
  render(<Theme><App /></Theme>);
  await act(async () => {});
  fireEvent.mouseDown(screen.getByRole("tab", { name: /偏好设置/ }), { button: 0, ctrlKey: false });
  await act(async () => {});
  expect(within(document.getElementById("preferencesView")!).queryByText("Lumi")).toBeNull();
  expect(invoke).not.toHaveBeenCalledWith("read_pet_selection");
  fireEvent.mouseDown(screen.getByRole("tab", { name: /宠物/ }), { button: 0, ctrlKey: false });
  await act(async () => {});
  expect(document.getElementById("petsView")?.getAttribute("data-state")).toBe("active");
  expect(within(document.getElementById("petsView")!).getByRole("button", { name: "取消使用" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "宠物" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "导入宠物包" })).toBeTruthy();
  const sounds = screen.getByRole("switch", { name: "播放宠物声音" });
  expect(sounds.getAttribute("aria-checked")).toBe("true");
  await act(async () => {
    fireEvent.click(screen.getByText("播放宠物声音"));
    fireEvent.click(sounds.parentElement!);
  });
  expect(invoke).not.toHaveBeenCalledWith("set_launcher_preference", expect.anything());
  expect(sounds.getAttribute("aria-checked")).toBe("true");
  await act(async () => { fireEvent.click(sounds); });
  expect(invoke).toHaveBeenCalledWith("set_launcher_preference", { key: "petSounds", enabled: false });
  expect(sounds.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByText(/设置已保存/)).toBeNull();
  selected = null;
  await act(async () => { windowOpened(); });
  expect(screen.getByRole("button", { name: "使用 Lumi" })).toBeTruthy();
  selected = "panel-lumi";
  await act(async () => { fireEvent.click(document.getElementById("refresh")!); });
  await screen.findByRole("button", { name: "取消使用" });
});

it("shows adapter progress inside the status panel alongside the independent connection status", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const snapshot: LauncherSnapshot = {
    phase: "running", version: "test", message: "Codex 连接和 Panel 注入已就绪。", childPid: 1,
    embeddedVisible: true, threadTabsPhase: "loading", threadTabsMessage: "正在准备会话菜单",
    nativeAdaptersPhase: "reading", nativeAdaptersMessage: "正在读取 Codex 资源（7369/9599） · webview/assets/async/79584.107a3o8b22.js", nativeAdaptersFeatures: [],
    openRequestPending: false, updateMessage: "", updateNotes: null, updateAvailable: false, updateReady: false,
    codexUpdateReady: false, codexUpdateAvailable: false, codexUpdateDownloading: false, codexUpdatePhase: "", codexUpdateMessage: "", codexUpdateChecking: false, appPath: null,
  };
  let statusListener!: (event: { payload: LauncherSnapshot }) => void;
  const invoke = vi.fn(async () => ({ snapshot, preferences: {}, autostart: false, dataDirectory: "/disposable/panel-data", logPath: "/disposable/panel.log" }));
  vi.stubGlobal("__TAURI__", {
    core: { invoke },
    event: { listen: async (event: string, listener: typeof statusListener) => {
      if (event === "launcher-status") statusListener = listener;
      return () => {};
    } },
  });
  render(<Theme><App /></Theme>);
  await act(async () => {});
  const progress = document.getElementById("nativeAdaptersComponent")!;
  expect(progress.textContent).toContain("读取资源");
  expect(document.getElementById("nativeAdaptersMessage")?.textContent).toBe("正在读取 Codex 资源（7369/9599）\nwebview/assets/async/79584.107a3o8b22.js");
  expect(document.getElementById("nativeAdaptersMessage")?.title).toBe(snapshot.nativeAdaptersMessage);
  expect(progress.closest(".status-panel")).toBe(document.querySelector(".status-panel"));
  expect(document.getElementById("overviewTitle")?.textContent).toBe("Panel 已就绪");
  expect(document.getElementById("message")?.textContent).toBe(snapshot.message);
  expect(document.querySelector(".status-symbol")?.classList.contains("running")).toBe(true);
  expect(within(progress).getByRole("progressbar")).toBe(screen.getByRole("progressbar"));
  expect(document.getElementById("nativeAdaptersMessage")?.parentElement).toBe(progress);
  expect(document.getElementById("message")?.closest("#nativeAdaptersComponent")).toBeNull();
  expect(screen.getByRole("progressbar").hasAttribute("aria-valuenow")).toBe(false);
  const visibleModuleNames = () => progress.querySelectorAll(".native-adapter-node-name:not([hidden])");
  expect(visibleModuleNames()).toHaveLength(10);
  const extraModule = within(progress).getByRole("button", { name: "设置界面：等待适配" });
  expect(extraModule.querySelector(".native-adapter-node-name")?.hasAttribute("hidden")).toBe(true);
  fireEvent.mouseEnter(extraModule);
  expect(visibleModuleNames()).toHaveLength(10);
  expect(extraModule.querySelector(".native-adapter-node-name")?.hasAttribute("hidden")).toBe(false);
  fireEvent.mouseLeave(extraModule);
  expect(within(progress).getByLabelText("适配状态图例").textContent).toBe("等待适配适配中待应用已启用适配失败");
  await act(async () => { statusListener({ payload: { ...snapshot,
    nativeAdaptersPhase: "adapting", nativeAdaptersMessage: "正在并行适配 2 项功能",
    nativeAdaptersProgress: 42,
    nativeAdaptersFeatures: [
      { feature: "quota", phase: "loading", message: "模块 42 · 2/10" },
      { feature: "tabs", phase: "loading", message: "模块 75 · 3/10" },
      { feature: "pets", phase: "ready", message: "已启用" },
    ],
  } }); });
  expect(document.getElementById("statusText")?.textContent).toBe("运行正常");
  expect(document.getElementById("overviewTitle")?.textContent).toBe("Panel 已就绪");
  expect(document.getElementById("message")?.textContent).toBe(snapshot.message);
  expect(document.getElementById("codexStatus")?.textContent).toBe("连接已就绪");
  expect(document.getElementById("embeddedStatus")?.textContent).toBe("已在 Codex 中打开");
  expect(progress.textContent).toContain("正在并行适配 2 项功能");
  expect(progress.textContent).toContain("模块 42 · 2/10");
  expect(progress.textContent).toContain("模块 75 · 3/10");
  expect(within(progress).getByRole("button", { name: "宠物：已启用" }).getAttribute("data-phase")).toBe("ready");
  expect(within(progress).getByRole("button", { name: "会话菜单：适配中" }).getAttribute("data-phase")).toBe("loading");
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("42");
  expect(within(progress).getByText("适配中 · 阶段进度 42%")).toBeTruthy();
  expect(document.getElementById("threadTabsComponent")?.querySelector("details")).toBeNull();
  await act(async () => { statusListener({ payload: { ...snapshot,
    nativeAdaptersPhase: "ready", nativeAdaptersMessage: "Codex 适配已结束",
    nativeAdaptersFeatures: [{ feature: "quota", phase: "ready", message: "已启用" }],
  } }); });
  expect(progress.classList.contains("collecting")).toBe(true);
  await act(async () => { vi.advanceTimersByTime(1050); });
  expect(progress.classList.contains("success")).toBe(true);
  await act(async () => { vi.advanceTimersByTime(750); });
  expect(document.getElementById("nativeAdaptersComponent")).toBeNull();
  expect(document.getElementById("overviewTitle")?.textContent).toBe("Panel 已就绪");
  await act(async () => { statusListener({ payload: { ...snapshot,
    nativeAdaptersPhase: "checking", nativeAdaptersMessage: "部分功能待验证。",
    nativeAdaptersFeatures: [{ feature: "taskPanel", phase: "checking", message: "等待聊天输入框加载后检查计划模式和草稿接口" }],
  } }); });
  expect(screen.getByText("功能适配待验证")).toBeTruthy();
  expect(screen.getByText(/任务面板功能 · 等待聊天输入框/)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  for (const phase of ["partial", "failed"]) {
    await act(async () => { statusListener({ payload: snapshot }); });
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => { statusListener({ payload: { ...snapshot,
      nativeAdaptersPhase: phase, nativeAdaptersMessage: phase === "failed" ? "Codex 资源缺失：webview/index.html" : "部分模块适配失败。",
      nativeAdaptersFeatures: phase === "failed" ? [] : [
        { feature: "ultrafast", phase: "failed", message: "未找到兼容的速度菜单" },
        { feature: "tabs", phase: "failed", message: "未找到兼容的会话菜单" },
        { feature: "sidebarEntry", phase: "ready", message: "已启用" },
        { feature: "taskPanel", phase: "failed", message: "切换项目或工作树失败" },
        { feature: "quota", phase: "ready", message: "已启用" },
      ],
    } }); });
    await act(async () => { vi.advanceTimersByTime(2500); });
    const alert = screen.getByRole("alert");
    if (phase === "failed") {
      expect(within(alert).getByText("Codex 资源缺失：webview/index.html")).toBeTruthy();
    } else {
      expect(within(alert).getByText("Ultrafast · 未找到兼容的速度菜单")).toBeTruthy();
      expect(within(alert).getByText("会话菜单 · 未找到兼容的会话菜单")).toBeTruthy();
      expect(within(alert).getByText("任务面板功能 · 切换项目或工作树失败")).toBeTruthy();
      expect(alert.textContent).not.toContain("任务面板入口");
      expect(alert.textContent).not.toContain("API 发送限制");
    }
    expect(document.getElementById("nativeAdaptersComponent")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(document.getElementById("overviewTitle")?.textContent).toBe("Panel 已就绪");
    expect(document.getElementById("message")?.textContent).toBe(snapshot.message);
  }
  await act(async () => { statusListener({ payload: { ...snapshot, nativeAdaptersPhase: "waiting" } }); });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  await act(async () => { statusListener({ payload: { ...snapshot, nativeAdaptersPhase: "ready", threadTabsPhase: "ready" } }); });
  expect(within(document.getElementById("threadTabsComponent")!).getByText("已加载")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "重试加载" })).toBeNull();
  await act(async () => { statusListener({ payload: { ...snapshot, nativeAdaptersPhase: "partial", threadTabsPhase: "failed" } }); });
  const retry = screen.getByRole("button", { name: "重试加载" });
  await act(async () => { fireEvent.click(retry); });
  expect(invoke).toHaveBeenCalledWith("retry_thread_tabs");
  await act(async () => { statusListener({ payload: { ...snapshot,
    phase: "error", message: "连接失败", nativeAdaptersPhase: "adapting",
  } }); });
  expect(document.getElementById("nativeAdaptersComponent")).toBeNull();
  expect(document.getElementById("statusText")?.textContent).toBe("运行异常");
  expect(document.getElementById("message")?.textContent).toBe("连接失败");
});
