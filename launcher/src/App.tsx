import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import ReactMarkdown from "react-markdown";
import { AlertDialog, Badge, Box, Button, Callout, Dialog, Flex, Heading, IconButton, Select, Separator, Switch, Tabs, Text, TextField, Tooltip } from "@radix-ui/themes";
import { LinearIcon } from "../../web/src/components/LinearIcon";
import { DeleteIcon } from "../../web/src/components/SemanticIcons";
import { ModelContextSettings } from "./ModelContextSettings";
import { PetAnimationSettings } from "./PetAnimationSettings";
import { NativeAdapterGraph } from "./NativeAdapterGraph";
import { GitHubLogin } from "./GitHubLogin";
import { DreamSkin, type DreamSkinPalette } from "./DreamSkin";

type CodexUpdateVersion = {
  version: string;
  build: string;
  verified: boolean;
  adaptation?: "verified" | "partial" | "unverified";
  installed?: boolean;
  canDownload?: boolean;
  packageKind?: "full";
  packageSize?: number;
  downgrade?: boolean;
};

export type LauncherSnapshot = {
  phase: string;
  version: string;
  buildNumber?: string | null;
  message: string;
  childPid: number | null;
  embeddedVisible: boolean;
  dreamSkinPalette?: DreamSkinPalette | null;
  bundledCua?: boolean;
  ultrafastRestartRequired?: boolean;
  ultrafastUnavailableReason?: string | null;
  threadTabsPhase: string;
  threadTabsMessage: string;
  nativeAdaptersPhase: string;
  nativeAdaptersMessage: string;
  nativeAdaptersProgress?: number | null;
  nativeAdaptersFeatures: { feature: string; phase: string; message: string }[];
  openRequestPending: boolean;
  updateMessage: string;
  updateNotes: string | null;
  updateAvailable: boolean;
  updateReady: boolean;
  codexUpdateReady: boolean;
  codexUpdateAvailable: boolean;
  codexUpdateDownloading: boolean;
  codexUpdatePhase: string;
  codexUpdateMessage: string;
  codexUpdateChecking: boolean;
  codexUpdateVersions?: CodexUpdateVersion[];
  codexUpdateStagedBuild?: string | null;
  appPath: string | null;
};
export type NewChatProjectMode = "system" | "current" | "projectless";
export type NativeSettingsMode = "system" | "dialog" | "page";
export type NativeSidebarLayout = "system" | "legacy" | "rail";
export type NativeSummaryLayout = "system" | "floating";
export type TerminalLayout = "system" | "bottom" | "right";
export type LauncherPreferences = { newChatProjectMode: NewChatProjectMode; showForceReloadSkills: boolean; sharedSessionBackend: boolean; autoConnectCodex: boolean; autoOpenPanel: boolean; autoDownloadUpdates: boolean; hideUsageBanner: boolean; showThreadUsage: boolean; threadUsageAboveComposer: boolean; usageDotMatrix: boolean; usageAnimationMode: "smooth" | "morph"; usageAnimationMinSpeed: number; usageAnimationMaxSpeed: number; customProviderQuotaFix: boolean; customProviderUltrafast: boolean; showCustomProviderDot: boolean; disableCodexAutoUpdate: boolean; disableCodexAutoUpdateCheck: boolean; petSounds: boolean; nativeSettingsMode: NativeSettingsMode; nativeSidebarLayout: NativeSidebarLayout; nativeSummaryLayout: NativeSummaryLayout; terminalLayout: TerminalLayout };
export type LauncherState = {
  snapshot: LauncherSnapshot;
  preferences: LauncherPreferences;
  autostart: boolean;
  dataDirectory: string;
  logPath: string;
  codexRestartReminder?: string | null;
};
export type TauriBridge = {
  core: {
    invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
    convertFileSrc(path: string, protocol?: string): string;
  };
  event: { listen<T>(event: string, callback: (event: { payload: T }) => void): Promise<() => void> };
};
declare global { interface Window { __TAURI__: TauriBridge } }

const labels: Record<string, string> = { running: "运行正常", waiting: "等待 Codex", restart_required: "需要重启 Codex", error: "运行异常", stopped: "已停止", starting: "启动中" };
const titles: Record<string, string> = { running: "Panel 已就绪", waiting: "服务已启动", restart_required: "需要重启 Codex", error: "服务需要处理", stopped: "服务已停止", starting: "正在建立连接" };
const initialSnapshot: LauncherSnapshot = {
  phase: "starting", version: "—", message: "正在读取服务状态…", childPid: null,
  embeddedVisible: false, threadTabsPhase: "waiting", threadTabsMessage: "", openRequestPending: false, updateMessage: "尚未检查更新。", updateNotes: null,
  nativeAdaptersPhase: "waiting", nativeAdaptersMessage: "", nativeAdaptersFeatures: [],
  updateAvailable: false, updateReady: false, codexUpdateReady: false, codexUpdateAvailable: false, codexUpdateDownloading: false, codexUpdatePhase: "", codexUpdateMessage: "", codexUpdateChecking: false, appPath: null,
};

const adaptationLabels = {
  verified: { label: "已适配", color: "green" },
  checking: { label: "待验证", color: "gray" },
  partial: { label: "部分适配", color: "amber" },
  failed: { label: "适配失败", color: "red" },
  unverified: { label: "未验证", color: "gray" },
} as const;

function CodexVersionOption({ item, staged, phase }: { item: CodexUpdateVersion; staged: boolean; phase: string }) {
  const { version, build, installed, canDownload, packageKind, packageSize, downgrade } = item;
  const unavailable = !installed && !staged && canDownload === false;
  let adaptation: keyof typeof adaptationLabels = item.adaptation ?? (item.verified ? "verified" : "unverified");
  if (installed && phase === "ready") adaptation = "verified";
  if (installed && (phase === "checking" || phase === "partial" || phase === "failed")) adaptation = phase;
  const { color, label } = adaptationLabels[adaptation];
  const size = packageSize && (packageSize >= 1e9 ? `${(packageSize / 1e9).toFixed(2)} GB` : `${(packageSize / 1e6).toFixed(1)} MB`);
  const hasPackage = !staged || packageKind || size;
  return <Select.Item value={build} disabled={installed || unavailable} data-installed={installed} textValue={version}>
    <span className="codex-version-option">
      <span className="codex-version-number">
        <Text weight="medium">{version}</Text>
        <Text size="1" color="gray">Build {build}{staged && hasPackage ? " · 已下载" : downgrade && !unavailable ? " · 可回退" : ""}</Text>
      </span>
      <Badge size="1" color={color}>{label}</Badge>
      <span className="codex-version-package">
        {installed ? <Badge color="blue" size="1">当前版本</Badge> : unavailable ? <Text size="1">无可用更新包</Text> :
          !hasPackage ? <Badge color="blue" size="1">已下载</Badge> : <>
          <Text size="1" color="gray">
            <LinearIcon name={packageKind === "full" ? "package" : "download"} />
            {packageKind === "full" ? "完整包" : "增量包"}
          </Text>
          {size && <Text size="1">{size}</Text>}
        </>}
      </span>
    </span>
  </Select.Item>;
}

function Setting({ id, title, detail, checked, disabled, onChange }: {
  id: string; title: string; detail: ReactNode; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void;
}) {
  return <Flex className={`preference-row${disabled ? " is-disabled" : ""}`} align="center" justify="between" gap="4">
    <Box><Text as="div" size="2" weight="medium">{title}</Text><Text as="p" size="1" color="gray" mt="1" id={`${id}Detail`}>{detail}</Text></Box>
    <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={title} aria-describedby={`${id}Detail`} highContrast size="1" />
  </Flex>;
}

export function App() {
  const [state, setState] = useState<LauncherState | null>(null);
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [error, setError] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [selectedCodexBuild, setSelectedCodexBuild] = useState("");
  const [feedback, setFeedback] = useState<Record<string, "success" | "failed">>({});
  const [savingPreference, setSavingPreference] = useState(false);
  const [sharedCliCopied, setSharedCliCopied] = useState(false);
  const [usageMinimum, setUsageMinimum] = useState("5");
  const [usageMaximum, setUsageMaximum] = useState("40");
  const [usageAnimationMode, setUsageAnimationMode] = useState<"smooth" | "morph">("smooth");
  const [ultrafastChoice, setUltrafastChoice] = useState<boolean | null>(null);
  const [restartReminder, setRestartReminder] = useState("");
  const [restartReminderDismissed, setRestartReminderDismissed] = useState(false);
  const [dismissedCoreRestart, setDismissedCoreRestart] = useState("");
  const [modelContextOpen, setModelContextOpen] = useState(false);
  const [usageSettingsOpen, setUsageSettingsOpen] = useState(false);
  const [workflowUrl, setWorkflowUrl] = useState("");
  // 编辑页会重新挂载正文，分类状态留在启动器以便返回原标签。
  const [preferenceTab, setPreferenceTab] = useState("general");
  const [view, setView] = useState("overview");
  const [skinCommunityLink, setSkinCommunityLink] = useState<string | null>(null);
  const [petRefreshKey, setPetRefreshKey] = useState(0);
  const workflowFrame = useRef<HTMLIFrameElement>(null);
  const panelButton = useRef<HTMLButtonElement>(null);
  const keepDiscoveryButton = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);
  const feedbackTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const busy = Boolean(busyAction);
  const preferences = state?.preferences;
  useEffect(() => {
    setUsageMinimum(String(preferences?.usageAnimationMinSpeed ?? 5));
    setUsageMaximum(String(preferences?.usageAnimationMaxSpeed ?? 40));
    setUsageAnimationMode(preferences?.usageAnimationMode ?? "smooth");
  }, [preferences?.usageAnimationMinSpeed, preferences?.usageAnimationMaxSpeed, preferences?.usageAnimationMode]);
  const hasProcess = snapshot.childPid !== null && snapshot.childPid !== undefined;
  const ready = snapshot.phase === "running";
  const ultrafastUnavailableReason = snapshot.ultrafastUnavailableReason;
  const needsCoreRestart = ready && snapshot.ultrafastRestartRequired;
  let coreRestart = "";
  if (needsCoreRestart && snapshot.bundledCua) {
    coreRestart = "Codex 仍在使用旧版 Panel 的启动方式，可能影响内置浏览器。";
  } else if (needsCoreRestart && !ultrafastUnavailableReason) {
    coreRestart = "Fast / Ultrafast 的启动配置尚未生效。";
  }
  const showSavedRestartReminder = restartReminder && !restartReminderDismissed
    && (restartReminder !== "Ultrafast" || !ultrafastUnavailableReason);
  const showCoreRestart = coreRestart && coreRestart !== dismissedCoreRestart;
  const restartNotice = [
    showSavedRestartReminder && `${restartReminder} 设置已保存。`,
    showCoreRestart && coreRestart,
  ].filter(Boolean).join(" ");
  const sidebarLayoutFailure = snapshot.nativeAdaptersFeatures?.find(feature =>
    feature.feature === "sidebarLayout" && feature.phase === "failed"
  );
  const summaryLayout = snapshot.nativeAdaptersFeatures?.find(feature => feature.feature === "summaryLayout");
  const summaryLayoutUnavailable = summaryLayout?.phase === "failed"
    || (!summaryLayout && ["ready", "checking", "partial", "failed"].includes(snapshot.nativeAdaptersPhase));
  const showThreadTabsRetry = snapshot.threadTabsPhase === "failed";
  const isWindowsCodex = snapshot.appPath?.toLowerCase().endsWith(".exe") ?? false;
  const codexUpdateVersions = snapshot.codexUpdateVersions ?? [];
  const codexUpdateOptions = [...codexUpdateVersions].sort((left, right) =>
    right.version.localeCompare(left.version, "en", { numeric: true }) ||
    right.build.localeCompare(left.build, "en", { numeric: true })
  );
  const latestCodexUpdate = codexUpdateOptions.find(({ downgrade, installed }) => !downgrade && !installed);
  const stagedCodexBuild = snapshot.codexUpdateReady ? snapshot.codexUpdateStagedBuild : null;
  const selectableCodexVersions = codexUpdateOptions.filter(({ build, canDownload, installed }) =>
    !installed && (canDownload !== false || build === stagedCodexBuild)
  );
  const upgradeCodexVersions = selectableCodexVersions.filter(({ downgrade }) => !downgrade);
  const targetCodexVersion = selectableCodexVersions.find(({ build }) => build === selectedCodexBuild)
    ?? selectableCodexVersions.find(({ build }) => build === stagedCodexBuild)
    ?? upgradeCodexVersions.find(({ verified }) => verified)
    ?? upgradeCodexVersions[0];
  const targetCodexBuild = targetCodexVersion?.build;
  const displayedCodexVersion = targetCodexVersion ?? codexUpdateOptions.find(({ installed }) => installed);
  const codexDownloadInProgress = ["preparing", "downloading", "paused", "verifying"].includes(snapshot.codexUpdatePhase);
  const codexUpdateBusy = codexDownloadInProgress || (ready && snapshot.codexUpdateDownloading);
  const canChooseCodexUpdate = !snapshot.codexUpdateChecking && !codexUpdateBusy && snapshot.codexUpdatePhase !== "failed";
  const selectedCodexVersionIsStaged = !!targetCodexBuild && targetCodexBuild === stagedCodexBuild;
  const nativeCodexUpdateReady = ready && snapshot.codexUpdateReady && !stagedCodexBuild
    && codexUpdateOptions.every(({ installed }) => installed);
  const showCodexDownloadAction = canChooseCodexUpdate && !!targetCodexBuild && !selectedCodexVersionIsStaged;
  const showCodexInstallAction = canChooseCodexUpdate && (selectedCodexVersionIsStaged || nativeCodexUpdateReady);
  const showCodexCheckAction = !nativeCodexUpdateReady && !codexUpdateBusy
    && (!ready || !!stagedCodexBuild || !showCodexDownloadAction || !upgradeCodexVersions.length || preferences?.disableCodexAutoUpdateCheck);
  const codexDownloadLabel = stagedCodexBuild || targetCodexVersion?.downgrade ? "下载所选版本" : "下载更新";
  const codexInstallLabel = targetCodexVersion?.downgrade ? "回退 Codex 并重启" : "安装 Codex 更新并重启";
  const needsRestart = snapshot.phase === "restart_required";
  const needsStart = snapshot.phase === "stopped" || snapshot.phase === "error";
  const opening = !needsStart && snapshot.openRequestPending && ready;
  const queued = !needsStart && !needsRestart && snapshot.openRequestPending && !ready;
  const panelLabel = needsStart
    ? "启动服务并打开"
    : opening
      ? "正在打开…"
      : queued
        ? "等待连接"
        : ready
          ? "打开面板"
          : snapshot.phase === "waiting"
            ? "等待连接"
            : "打开面板";

  const [followSystemAppearance, setFollowSystemAppearance] = useState(() => window.localStorage.getItem("codex-panel.follow-system-appearance") !== "false");

  useEffect(() => {
    // 恢复提示只切换一次，用户仍可稍后处理或继续查看其他页面。
    if (needsRestart) { setView("overview"); setWorkflowUrl(""); }
  }, [needsRestart]);

  useEffect(() => {
    if (!coreRestart) setDismissedCoreRestart("");
  }, [coreRestart]);

  function acceptState(next: LauncherState) {
    setState(next);
    setSnapshot(next.snapshot);
    setRestartReminder(next.codexRestartReminder ?? "");
    setPetRefreshKey(current => current + 1);
    if (next.snapshot.phase === "error") setError(next.snapshot.message);
  }

  useEffect(() => {
    if (snapshot.phase !== "running" || !restartReminder) return;
    let cancelled = false;
    window.__TAURI__.core.invoke<LauncherState>("launcher_ui_state").then(next => {
      if (!cancelled) acceptState(next);
    }).catch(cause => { if (!cancelled) setError(String(cause)); });
    return () => { cancelled = true; };
  }, [snapshot.phase, restartReminder]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    let unlistenWindow: (() => void) | undefined;
    let unlistenSkin: (() => void) | undefined;
    const timers = feedbackTimers.current;
    window.__TAURI__.core.invoke<LauncherState>("launcher_ui_state").then(next => {
      if (!cancelled) acceptState(next);
    }).catch(cause => { if (!cancelled) setError(String(cause)); });
    window.__TAURI__.event.listen<LauncherSnapshot>("launcher-status", event => {
      if (cancelled) return;
      setSnapshot(event.payload);
      if (event.payload.phase === "error") setError(event.payload.message);
    }).then(stop => { if (cancelled) stop(); else unlisten = stop; })
      .catch(cause => { if (!cancelled) setError(String(cause)); });
    window.__TAURI__.event.listen("launcher-window-opened", () => {
      if (cancelled) return;
      setRestartReminderDismissed(false);
      setDismissedCoreRestart("");
      window.__TAURI__.core.invoke<LauncherState>("launcher_ui_state").then(next => {
        if (!cancelled) acceptState(next);
      }).catch(cause => { if (!cancelled) setError(String(cause)); });
    }).then(stop => { if (cancelled) stop(); else unlistenWindow = stop; })
      .catch(cause => { if (!cancelled) setError(String(cause)); });
    window.__TAURI__.event.listen<string>("dream-skin-community-link", event => {
      if (cancelled || typeof event.payload !== "string") return;
      setView("skins");
      setWorkflowUrl("");
      setSkinCommunityLink(event.payload);
    }).then(stop => { if (cancelled) stop(); else unlistenSkin = stop; })
      .catch(cause => { if (!cancelled) setError(String(cause)); });
    function onKey(event: KeyboardEvent) {
      if (event.metaKey && event.shiftKey && event.key.toLowerCase() === "p") {
        event.preventDefault();
        panelButton.current?.click();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      unlisten?.();
      unlistenWindow?.();
      unlistenSkin?.();
      document.removeEventListener("keydown", onKey);
      timers.forEach(clearTimeout);
    };
  }, []);

  useEffect(() => {
    if (!workflowUrl) return;
    function onMessage(event: MessageEvent) {
      if (event.source === workflowFrame.current?.contentWindow && event.origin === new URL(workflowUrl).origin
        && event.data?.type === "panel:workflow-settings-close") setWorkflowUrl("");
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [workflowUrl]);

  async function run(action: string, args?: Record<string, unknown>) {
    const actionKey = args?.action ? `${action}:${args.action}` : action;
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyAction(actionKey);
    setError("");
    const started = performance.now();
    let succeeded = false;
    let failure: unknown;
    try {
      if (action === "workflow_settings_url") {
        setWorkflowUrl(await window.__TAURI__.core.invoke<string>(action));
      } else {
        const result = await (args
          ? window.__TAURI__.core.invoke<LauncherState | undefined>(action, args)
          : window.__TAURI__.core.invoke<LauncherState | undefined>(action));
        acceptState(result?.snapshot ? result : await window.__TAURI__.core.invoke<LauncherState>("launcher_ui_state"));
      }
      succeeded = true;
    } catch (cause) { failure = cause; }
    finally {
      const remaining = 300 - (performance.now() - started);
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
      busyRef.current = false;
      setBusyAction("");
      if (!succeeded) setError(String(failure));
      clearTimeout(feedbackTimers.current.get(actionKey));
      setFeedback(current => ({ ...current, [actionKey]: succeeded ? "success" : "failed" }));
      feedbackTimers.current.set(actionKey, setTimeout(() => {
        setFeedback(current => { const next = { ...current }; delete next[actionKey]; return next; });
        feedbackTimers.current.delete(actionKey);
      }, 900));
    }
  }

  async function savePreference(key: keyof LauncherPreferences | "autostart", enabled: boolean, updateModelDiscovery = false) {
    setError("");
    setSavingPreference(true);
    try {
      if (key === "autostart") {
        const autostart = await window.__TAURI__.core.invoke<boolean>("set_autostart", { enabled });
        setState(current => current && ({ ...current, autostart }));
      } else {
        const next = await window.__TAURI__.core.invoke<LauncherPreferences>("set_launcher_preference", { key, enabled, ...(updateModelDiscovery ? { updateModelDiscovery: true } : {}) });
        setState(current => current && ({ ...current, preferences: next }));
      }
      setUltrafastChoice(null);
      if (key === "sharedSessionBackend") setSharedCliCopied(false);
      if (key === "customProviderUltrafast" || key === "disableCodexAutoUpdate" || key === "disableCodexAutoUpdateCheck") {
        acceptState(await window.__TAURI__.core.invoke<LauncherState>("launcher_ui_state"));
        setRestartReminderDismissed(false);
      }
    } catch (cause) { setError(String(cause)); }
    finally { setSavingPreference(false); }
  }

  async function copySharedCliCommand() {
    setError("");
    try {
      const command = await window.__TAURI__.core.invoke<string>("copy_shared_cli_command");
      await navigator.clipboard.writeText(command);
      setSharedCliCopied(true);
    } catch (cause) { setError(String(cause)); }
  }

  async function saveMode(command: "set_native_settings_mode" | "set_new_chat_project_mode", mode: NativeSettingsMode | NewChatProjectMode) {
    setError("");
    setSavingPreference(true);
    try {
      const next = await window.__TAURI__.core.invoke<LauncherPreferences>(command, { mode });
      setState(current => current && ({ ...current, preferences: next }));
    } catch (cause) { setError(String(cause)); }
    finally { setSavingPreference(false); }
  }

  async function saveNativeLayout(command: "set_native_sidebar_layout" | "set_native_summary_layout", layout: NativeSidebarLayout | NativeSummaryLayout) {
    setError("");
    setSavingPreference(true);
    try {
      const next = await window.__TAURI__.core.invoke<LauncherPreferences>(command, { layout });
      setState(current => current && ({ ...current, preferences: next }));
    } catch (cause) { setError(String(cause)); }
    finally { setSavingPreference(false); }
  }

  async function saveTerminalLayout(layout: TerminalLayout) {
    setError("");
    setSavingPreference(true);
    try {
      const next = await window.__TAURI__.core.invoke<LauncherPreferences>("set_terminal_layout", { layout });
      setState(current => current && ({ ...current, preferences: next }));
    } catch (cause) { setError(String(cause)); }
    finally { setSavingPreference(false); }
  }

  async function saveUsageAnimationSpeeds() {
    const minimum = Number(usageMinimum);
    const maximum = Number(usageMaximum);
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum <= 0 || maximum < minimum) {
      setError("最低速度须大于 0，最高速度须不小于最低速度。");
      return;
    }
    setError("");
    setSavingPreference(true);
    try {
      const next = await window.__TAURI__.core.invoke<LauncherPreferences>("set_usage_animation_speeds", { minimum, maximum });
      setState(current => current && ({ ...current, preferences: next }));
    } catch (cause) { setError(String(cause)); }
    finally { setSavingPreference(false); }
  }

  async function saveUsageAnimationMode(mode: "smooth" | "morph") {
    const previous = usageAnimationMode;
    setUsageAnimationMode(mode);
    setError("");
    setSavingPreference(true);
    try {
      const next = await window.__TAURI__.core.invoke<LauncherPreferences>("set_usage_animation_mode", { mode });
      setState(current => current && ({ ...current, preferences: next }));
    } catch (cause) {
      setUsageAnimationMode(previous);
      setError(String(cause));
    } finally { setSavingPreference(false); }
  }

  async function changeUltrafast(enabled: boolean) {
    setError("");
    setSavingPreference(true);
    try {
      const discovery = await window.__TAURI__.core.invoke<boolean | null>("read_model_discovery");
      if (enabled ? discovery !== true : discovery !== null) setUltrafastChoice(enabled);
      else await savePreference("customProviderUltrafast", enabled);
    } catch (cause) { setError(String(cause)); }
    finally { setSavingPreference(false); }
  }

  function actionProps(action: string, disabled = false, args?: Record<string, unknown>) {
    const actionKey = args?.action ? `${action}:${args.action}` : action;
    return {
      "data-action": action,
      disabled: busy || disabled,
      loading: busyAction === actionKey,
      "aria-busy": busyAction === actionKey || undefined,
      className: busyAction === actionKey ? "is-busy" : feedback[actionKey] ? `is-${feedback[actionKey]}` : undefined,
      onClick: () => { void run(action, args); },
    };
  }
  function iconAction(id: string, action: string, title: string, icon: ReactNode, disabled = false) {
    return <Tooltip content={title}><IconButton id={id} aria-label={title} variant="ghost" size="2" {...actionProps(action, disabled)}>{icon}</IconButton></Tooltip>;
  }
  function cardAction(id: string, action: string, title: string, icon: ReactNode, disabled = false, highContrast = false, buttonRef?: Ref<HTMLButtonElement>) {
    return <Tooltip content={title}><IconButton ref={buttonRef} id={id} aria-label={title} variant={highContrast ? "solid" : "soft"} highContrast={highContrast} size="2" {...actionProps(action, disabled)}>{icon}</IconButton></Tooltip>;
  }

  const threadTabsLabels: Record<string, string> = { waiting: "等待连接", loading: "加载中", prepared: "待加载", ready: "已加载", failed: "加载失败" };

  const componentStates = [
    { id: "panel", label: "Panel 服务", text: snapshot.phase === "error" ? "启动异常" : hasProcess ? `运行中 · PID ${snapshot.childPid}` : "未启动", tone: snapshot.phase === "error" ? "error" : hasProcess ? "running" : "stopped" },
    { id: "codex", label: "Codex 连接", text: snapshot.phase === "error" ? "连接失败" : needsRestart ? "需要重启 Codex" : ready ? "连接已就绪" : hasProcess ? "正在等待连接" : "未连接", tone: snapshot.phase === "error" ? "error" : ready ? "running" : hasProcess ? "waiting" : "stopped" },
    { id: "embedded", label: "内嵌面板", text: snapshot.embeddedVisible ? "已在 Codex 中打开" : opening ? "正在打开" : queued ? "等待连接后打开" : ready ? "可以打开" : "尚未就绪", tone: snapshot.embeddedVisible ? "running" : opening || queued ? "waiting" : ready ? "available" : "stopped" },
  ];

  return <div className={`launcher${busy ? " busy" : ""}`}>
    <Tabs.Root value={view} onValueChange={next => { setView(next); setWorkflowUrl(""); }} orientation="vertical" className="launcher-layout">
      <aside className="launcher-sidebar">
        <Flex align="center" gap="2" className="launcher-brand">
          <picture aria-hidden="true"><source srcSet="icon-dark.png" media="(prefers-color-scheme: dark)" /><img className="brand-icon" src="icon-light.png" alt="" /></picture>
          <Box><Heading size="3" as="h1">Panel</Heading><Text size="1" color="gray">Codex</Text></Box>
        </Flex>
        <Tabs.List aria-label="启动器页面" highContrast size="2" className="launcher-navigation">
          <Tabs.Trigger value="overview"><LinearIcon name="home" />运行概览</Tabs.Trigger>
          <Tabs.Trigger value="preferences"><LinearIcon name="settings" />偏好设置</Tabs.Trigger>
          <Tabs.Trigger value="pets"><LinearIcon name="paw" />宠物</Tabs.Trigger>
          <Tabs.Trigger value="skins"><LinearIcon name="sun" />皮肤</Tabs.Trigger>
          <Tabs.Trigger value="about" aria-label={snapshot.updateAvailable ? "关于，有可用的 Panel 更新" : "关于"}>
            <LinearIcon name="file" />关于
            {snapshot.updateAvailable && <span className="status-dot panel-update-dot" aria-hidden="true" />}
          </Tabs.Trigger>
        </Tabs.List>
      </aside>
    <main key={workflowUrl ? "workflow" : view} className={`launcher-main${workflowUrl ? " workflow-page" : view === "skins" ? " skins-page" : ""}`} style={modelContextOpen || usageSettingsOpen ? { overflowY: "hidden" } : undefined}>
      {!workflowUrl && <header className={`page-heading${view === "preferences" ? " preference-heading" : ""}`}>
        <Box>
          <Heading as="h2" size="5">{view === "overview" ? "运行概览" : view === "preferences" ? "偏好设置" : view === "pets" ? "宠物" : view === "skins" ? "皮肤" : "关于"}</Heading>
          <Text as="p" size="1" color="gray" mt="1">{view === "overview" ? "管理本机服务与 Codex 连接" : view === "preferences" ? "管理 Codex Panel 的连接与使用偏好" : view === "pets" ? "管理本地宠物，浏览并安装社区宠物" : view === "skins" ? "Dream Skin" : "应用信息与版本更新"}</Text>
        </Box>
        <Flex className="page-heading-actions" align="center" gap="2">
          {iconAction("refresh", "launcher_ui_state", "刷新状态", <span className="refresh-icon" aria-hidden="true">↻</span>)}
          {iconAction("browserPanel", "open_browser_panel", "在浏览器中打开", <LinearIcon name="openExternal" />, !hasProcess)}
        </Flex>
      </header>}
      {error && !usageSettingsOpen && <Callout.Root id="errorNotice" color="red" size="1" role="alert" mb="4">
        <Callout.Icon><LinearIcon name="alert" /></Callout.Icon>
        <Callout.Text id="errorText" className="launcher-error">{error}</Callout.Text>
        <IconButton id="dismissError" variant="ghost" color="red" size="1" aria-label="关闭提示" onClick={() => setError("")}><LinearIcon name="close" /></IconButton>
      </Callout.Root>}
      {restartNotice && <Callout.Root size="1" role="status" mb="4">
        <Callout.Icon><LinearIcon name="alert" /></Callout.Icon>
        <Box>
          <Callout.Text>{restartNotice} 请重启 Codex。重启会中断正在运行的任务。</Callout.Text>
          <Flex align="center" wrap="wrap" mt="3" style={{ gap: 8 }}>
            <Button size="2" variant="soft" {...actionProps("restart_codex", savingPreference)}>立即重启 Codex</Button>
            <Button size="2" variant="outline" onClick={() => {
              if (showSavedRestartReminder) setRestartReminderDismissed(true);
              if (showCoreRestart) setDismissedCoreRestart(coreRestart);
            }}>稍后</Button>
          </Flex>
        </Box>
      </Callout.Root>}
          <Tabs.Content value="overview" id="overviewView">
            <section className="status-panel">
              <Flex className="status-panel-content" align="center" justify="between" gap="4">
                <Box className="status-panel-summary">
                  <Flex align="center" gap="3">
                    <div className={`status-symbol ${snapshot.phase}`}><LinearIcon name={snapshot.phase === "error" ? "alert" : ready ? "check" : "terminal"} /></div>
                    <Box>
                      <Badge id="status" variant="soft" color={snapshot.phase === "error" ? "red" : "gray"} size="1" mb="2"><span id="statusText">{labels[snapshot.phase] || "启动中"}</span></Badge>
                      <Heading id="overviewTitle" as="h3" size="4">{titles[snapshot.phase] || "正在建立连接"}</Heading>
                    </Box>
                  </Flex>
                  <Text as="p" id="message" size="2" color="gray" mt="2" aria-live="polite">{snapshot.message}</Text>
                </Box>
                <NativeAdapterGraph
                  enabled={!["error", "restart_required", "stopped"].includes(snapshot.phase)}
                  phase={snapshot.nativeAdaptersPhase}
                  message={snapshot.nativeAdaptersMessage}
                  progress={snapshot.nativeAdaptersProgress}
                  features={snapshot.nativeAdaptersFeatures}
                />
              </Flex>
            </section>
            <section className="overview-section" aria-labelledby="connectionStatusTitle">
              <Heading as="h3" size="2" id="connectionStatusTitle" mb="3">服务与连接</Heading>
              <div className="status-card-grid" aria-label="组件状态">{componentStates.map(component => <div className={`status-card ${component.tone}`} key={component.id} id={`${component.id}Component`}>
                <div className="status-row-copy">
                  <Flex align="center" gap="2"><span className={`status-dot ${component.tone}`} /><Text size="2" weight="medium">{component.label}</Text></Flex>
                  <Text id={`${component.id}Status`} as="p" size="1" color="gray" mt="1">{component.text}</Text>
                </div>
                {component.id === "panel" && <Flex className="card-actions" gap="2" wrap="wrap" aria-label="服务控制">
                  {cardAction("serviceToggle", hasProcess ? "stop_service" : "start_service", hasProcess ? "停止服务" : "启动服务", <LinearIcon name={hasProcess ? "pause" : "play"} />)}
                  {cardAction("restartService", "reconnect_codex", "重启服务", <span className="action-icon" aria-hidden="true">↻</span>, !hasProcess)}
                </Flex>}
                {component.id === "codex" && <Flex className="card-actions" gap="2" wrap="wrap">
                  {cardAction("openCodex", "open_codex", "打开 Codex", <LinearIcon name="openExternal" />)}
                  {cardAction("restartCodex", "restart_codex", "重启 Codex", <span className="action-icon" aria-hidden="true">↻</span>)}
                </Flex>}
                {component.id === "embedded" && <Flex className="card-actions">{needsRestart ? cardAction("panelAction", "reconnect_codex", "重启 Codex 并连接", <span className="action-icon" aria-hidden="true">↻</span>, false, true, panelButton) : cardAction("panelAction", "open_embedded_panel", panelLabel, <LinearIcon name="panel" />, opening || queued, true, panelButton)}</Flex>}
              </div>)}</div>
            </section>
            <section className="overview-section" aria-labelledby="extensionStatusTitle">
              <Heading as="h3" size="2" id="extensionStatusTitle" mb="3">功能与维护</Heading>
              <div className="maintenance-card-grid">
                <div className="maintenance-card" id="threadTabsComponent">
                  <div className="status-row-copy" aria-live="polite">
                    <Flex align="center" gap="2"><Text size="2" weight="medium">会话菜单</Text><Badge size="1" color={snapshot.threadTabsPhase === "failed" ? "red" : snapshot.threadTabsPhase === "ready" ? "green" : "gray"}>{threadTabsLabels[snapshot.threadTabsPhase] || "等待连接"}</Badge></Flex>
                    <Text as="p" size="1" color="gray" mt="1">新标签页与并排会话</Text>
                    {snapshot.threadTabsMessage && <Text as="p" size="1" color="gray" mt="2">{snapshot.threadTabsMessage}</Text>}
                    {showThreadTabsRetry && <Text as="p" size="1" color="gray" mt="1">重试会在适配完成后刷新一次 Codex 界面。</Text>}
                  </div>
                  {showThreadTabsRetry && <Flex className="card-actions">{cardAction("retryThreadTabs", "retry_thread_tabs", "重试加载", <span className="action-icon" aria-hidden="true">↻</span>, !ready || snapshot.threadTabsPhase === "loading")}</Flex>}
                </div>
                {(isWindowsCodex || snapshot.appPath?.endsWith(".app")) && <div className="maintenance-card codex-update-card" id="codexUpdateComponent">
                  <Flex align="center" justify="between" gap="4">
                    <div className="status-row-copy">
                      <Text size="2" weight="medium">Codex 更新</Text>
                      {!isWindowsCodex && <Text as="p" size="1" color="gray" mt="1">{snapshot.codexUpdateMessage || (ready ? "正在读取更新状态…" : "无需连接 Codex，点击检查更新可选择版本。")}</Text>}
                      {!isWindowsCodex && canChooseCodexUpdate && latestCodexUpdate?.canDownload === false && latestCodexUpdate.build !== stagedCodexBuild &&
                        <Text as="p" size="1" color="gray" mt="1">
                          最新版本 {latestCodexUpdate.version} · Build {latestCodexUpdate.build}{(targetCodexBuild || stagedCodexBuild) ? " · 无可用更新包" : ""}
                        </Text>}
                      {!isWindowsCodex && canChooseCodexUpdate && codexUpdateOptions.length > 0 && <Flex align="center" wrap="wrap" gap="2" mt="2">
                        <Text as="label" htmlFor="codexUpdateVersion" size="1" color="gray">目标版本</Text>
                        <Select.Root value={displayedCodexVersion?.build ?? ""} onValueChange={setSelectedCodexBuild} disabled={busy} size="2">
                          <Select.Trigger id="codexUpdateVersion" placeholder="未获取当前版本">
                            {displayedCodexVersion && `${displayedCodexVersion.installed ? "当前版本 · " : ""}${displayedCodexVersion.version} · Build ${displayedCodexVersion.build}`}
                          </Select.Trigger>
                          <Select.Content className="codex-version-list" position="popper" variant="soft" color="blue" collisionPadding={10}>
                            {codexUpdateOptions.map(item => <CodexVersionOption key={item.build} item={item}
                              staged={item.build === stagedCodexBuild} phase={ready ? snapshot.nativeAdaptersPhase : "waiting"} />)}
                          </Select.Content>
                        </Select.Root>
                      </Flex>}
                    </div>
                    {!isWindowsCodex && <Flex className="card-actions" gap="2">
                      {codexDownloadInProgress ? <>
                        {snapshot.codexUpdatePhase === "downloading" && <Tooltip content="暂停下载"><IconButton id="pauseCodexUpdate" aria-label="暂停下载" size="2" variant="soft" {...actionProps("control_codex_update_download", false, { action: "pause" })}><LinearIcon name="pause" /></IconButton></Tooltip>}
                        {snapshot.codexUpdatePhase === "paused" && <Tooltip content="继续下载"><IconButton id="resumeCodexUpdate" aria-label="继续下载" size="2" variant="soft" {...actionProps("control_codex_update_download", false, { action: "resume" })}><LinearIcon name="play" /></IconButton></Tooltip>}
                        <Tooltip content="取消下载"><IconButton id="cancelCodexUpdate" aria-label="取消下载" size="2" variant="soft" {...actionProps("control_codex_update_download", false, { action: "cancel" })}><LinearIcon name="close" /></IconButton></Tooltip>
                      </> : <>
                          {showCodexCheckAction &&
                            <Tooltip content={snapshot.codexUpdateChecking ? "正在检查更新…" : "检查更新"}><IconButton id="checkCodexUpdates" aria-label={snapshot.codexUpdateChecking ? "正在检查更新…" : "检查更新"} size="2" variant="soft" {...actionProps("check_codex_updates", snapshot.codexUpdateChecking)} loading={busyAction === "check_codex_updates" || snapshot.codexUpdateChecking}><span className="action-icon" aria-hidden="true">↻</span></IconButton></Tooltip>}
                          {showCodexDownloadAction &&
                            <Tooltip content="直接下载所选版本，完成后可安装并重启">
                              <IconButton id="downloadCodexUpdate" aria-label={codexDownloadLabel} size="2" variant="soft"
                                {...actionProps("download_codex_update", false, { targetBuild: targetCodexBuild })}>
                                <LinearIcon name="download" />
                              </IconButton>
                            </Tooltip>}
                          {showCodexInstallAction && <Tooltip content={codexInstallLabel}>
                            <IconButton id="installCodexUpdate" aria-label={codexInstallLabel} size="2" variant="soft"
                              {...actionProps("install_codex_update", false, targetCodexBuild ? { targetBuild: targetCodexBuild } : undefined)}>
                              <LinearIcon name="package" />
                            </IconButton>
                          </Tooltip>}
                          {canChooseCodexUpdate && selectedCodexVersionIsStaged && targetCodexVersion &&
                            <AlertDialog.Root key={targetCodexVersion.build}>
                              <Tooltip content="删除安装包">
                                <AlertDialog.Trigger>
                                  <IconButton id="discardCodexUpdate" aria-label="删除安装包" size="2" variant="soft" disabled={busy}>
                                    <DeleteIcon color="currentColor" />
                                  </IconButton>
                                </AlertDialog.Trigger>
                              </Tooltip>
                              <AlertDialog.Content maxWidth="400px">
                                <AlertDialog.Title>删除安装包</AlertDialog.Title>
                                <AlertDialog.Description size="2">
                                  删除已下载的 Codex {targetCodexVersion.version}（Build {targetCodexVersion.build}）安装包？
                                </AlertDialog.Description>
                                <Flex gap="2" justify="end" mt="4">
                                  <AlertDialog.Cancel><Button variant="soft">取消</Button></AlertDialog.Cancel>
                                  <AlertDialog.Action>
                                    <Button color="red" onClick={() => {
                                      setSelectedCodexBuild(targetCodexVersion.build);
                                      void run("control_codex_update_download", { action: "discard", targetBuild: targetCodexVersion.build });
                                    }}>删除</Button>
                                  </AlertDialog.Action>
                                </Flex>
                              </AlertDialog.Content>
                            </AlertDialog.Root>}
                        </>}
                    </Flex>}
                  </Flex>
                  <div className="preference-rows">
                    <Setting id="disableCodexAutoUpdate" title="禁止 Codex 自动更新" detail={isWindowsCodex ? (
                      <span>开启后，通过 Panel 重启 Codex 即可停用内置更新器。Microsoft Store 的自动更新由商店设置控制。</span>
                    ) : <>
                      <span style={{ display: "block" }}>保存时关闭 Codex 自动安装。通过 Panel 重启后停用内置更新器，仍可在 Panel 手动更新。</span>
                      <span style={{ display: "block" }}>关闭开关可恢复原来的自动安装偏好。已下载的更新仍可能在本次退出时安装。</span>
                    </>} checked={preferences?.disableCodexAutoUpdate ?? true} disabled={!state || savingPreference} onChange={enabled => void savePreference("disableCodexAutoUpdate", enabled)} />
                    {!isWindowsCodex && <Setting id="disableCodexAutoUpdateCheck" title="禁止 Codex 自动检查更新" detail={<>
                      <span style={{ display: "block" }}>开启后暂停自动查询。通过 Panel 重启 Codex 后停用内置更新器，仍可在这里手动检查。</span>
                      <span style={{ display: "block" }}>关闭开关可恢复原来的自动检查偏好。</span>
                    </>} checked={preferences?.disableCodexAutoUpdateCheck ?? false} disabled={!state || savingPreference} onChange={enabled => void savePreference("disableCodexAutoUpdateCheck", enabled)} />}
                  </div>
                </div>}
              </div>
            </section>
            <Box mt="4">
              <Flex gap="2" wrap="wrap">
                <Button variant="outline" {...actionProps("open_log")}>运行日志</Button>
                <Button variant="outline" {...actionProps("reveal_data")}>数据目录</Button>
              </Flex>
            </Box>
            <details className="runtime-details"><summary>运行详情</summary><div className="runtime-grid">{[
              ["appPath", "Codex 应用", snapshot.appPath || "尚未检测"],
              ["childPid", "服务进程", hasProcess ? `PID ${snapshot.childPid}` : "尚未启动"],
              ["dataDirectory", "数据目录", state?.dataDirectory || "正在读取"],
              ["logPath", "运行日志", state?.logPath || "正在读取"],
            ].map(([id, label, value]) => <Box key={id}><Text as="div" size="1" color="gray">{label}</Text><code id={id} title={value}>{value}</code></Box>)}</div></details>
          </Tabs.Content>
          <Tabs.Content value="preferences" id="preferencesView">
            {workflowUrl ? (
              <iframe ref={workflowFrame} id="workflowFrame" src={workflowUrl} title="全局工作流设置" sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="no-referrer" />
            ) : (
              <Tabs.Root value={preferenceTab} onValueChange={setPreferenceTab}>
                <Tabs.List aria-label="设置分类" highContrast size="2" className="preference-navigation">
                  <Tabs.Trigger value="general">常用</Tabs.Trigger>
                  <Tabs.Trigger value="chat">聊天</Tabs.Trigger>
                  <Tabs.Trigger value="advanced">模型与高级</Tabs.Trigger>
                  <Tabs.Trigger value="workflow">工作流</Tabs.Trigger>
                </Tabs.List>
                <Tabs.Content value="general">
                  <div className="preference-rows">
                    <Setting id="autostart" title="登录时启动" detail="登录电脑后自动运行 Codex Panel" checked={state?.autostart ?? false} disabled={!state || savingPreference} onChange={enabled => void savePreference("autostart", enabled)} />
                    <Separator size="4" />
                    <Setting id="autoConnectCodex" title="启动时连接 Codex" detail="打开启动器时，自动连接 Codex" checked={preferences?.autoConnectCodex ?? false} disabled={!state || savingPreference} onChange={enabled => void savePreference("autoConnectCodex", enabled)} />
                    <Separator size="4" />
                    <Setting id="autoOpenPanel" title="连接后打开任务面板" detail={preferences?.autoConnectCodex ? "连接就绪后自动显示 Panel" : "需先开启“启动时连接 Codex”"} checked={preferences?.autoOpenPanel ?? false} disabled={!preferences?.autoConnectCodex || savingPreference} onChange={enabled => void savePreference("autoOpenPanel", enabled)} />
                    <Separator size="4" />
                    <Setting id="followSystemAppearance" title="跟随系统外观" detail="随系统在浅色与深色之间切换" checked={followSystemAppearance} onChange={enabled => { setFollowSystemAppearance(enabled); window.localStorage.setItem("codex-panel.follow-system-appearance", String(enabled)); window.dispatchEvent(new CustomEvent("codex-panel-appearance-preference", { detail: enabled })); }} />
                    <Separator size="4" />
                    <Flex className="preference-row" align="center" justify="between" gap="4">
                      <Box><Text as="div" size="2" weight="medium">Codex 设置界面</Text><Text as="p" size="1" color="gray" mt="1" id="nativeSettingsModeDetail">选择 Codex 设置的打开方式；重新打开设置后生效。</Text></Box>
                      <Select.Root value={preferences?.nativeSettingsMode ?? "system"} disabled={!state || savingPreference} onValueChange={value => void saveMode("set_native_settings_mode", value as NativeSettingsMode)}>
                        <Select.Trigger id="nativeSettingsMode" aria-label="Codex 设置界面" aria-describedby="nativeSettingsModeDetail" />
                        <Select.Content><Select.Item value="system">跟随 Codex</Select.Item><Select.Item value="dialog">弹窗</Select.Item><Select.Item value="page">整页</Select.Item></Select.Content>
                      </Select.Root>
                    </Flex>
                    <Separator size="4" />
                    <Flex className={`preference-row${sidebarLayoutFailure ? " is-disabled" : ""}`} align="center" justify="between" gap="4">
                      <Box><Text as="div" size="2" weight="medium">侧边栏布局</Text><Text as="p" size="1" color="gray" mt="1" id="nativeSidebarLayoutDetail">
                        {sidebarLayoutFailure ? `当前无法切换布局。 ${sidebarLayoutFailure.message}。` : "选择 Codex 主窗口的侧边栏布局。"}
                      </Text></Box>
                      <Select.Root value={preferences?.nativeSidebarLayout ?? "system"} disabled={!state || savingPreference || Boolean(sidebarLayoutFailure)} onValueChange={value => void saveNativeLayout("set_native_sidebar_layout", value as NativeSidebarLayout)}>
                        <Select.Trigger id="nativeSidebarLayout" aria-label="侧边栏布局" aria-describedby="nativeSidebarLayoutDetail" />
                        <Select.Content>
                          <Select.Item value="system">跟随 Codex</Select.Item>
                          <Select.Item value="legacy">经典侧边栏</Select.Item>
                          <Select.Item value="rail">图标栏与侧边栏</Select.Item>
                        </Select.Content>
                      </Select.Root>
                    </Flex>
                    <Separator size="4" />
                    <Flex className={`preference-row${summaryLayoutUnavailable ? " is-disabled" : ""}`} align="center" justify="between" gap="4">
                      <Box><Text as="div" size="2" weight="medium">摘要布局</Text><Text as="p" size="1" color="gray" mt="1" id="nativeSummaryLayoutDetail">
                        {summaryLayoutUnavailable ? summaryLayout?.message || "当前版本无法切换摘要布局。" : "选择「浮层」可在会话上方显示摘要，不占用右侧栏。"}
                      </Text></Box>
                      <Select.Root value={preferences?.nativeSummaryLayout ?? "system"} disabled={!state || savingPreference || summaryLayoutUnavailable} onValueChange={value => void saveNativeLayout("set_native_summary_layout", value as NativeSummaryLayout)}>
                        <Select.Trigger id="nativeSummaryLayout" aria-label="摘要布局" aria-describedby="nativeSummaryLayoutDetail" />
                        <Select.Content><Select.Item value="system">跟随 Codex</Select.Item><Select.Item value="floating">浮层</Select.Item></Select.Content>
                      </Select.Root>
                    </Flex>
                    <Separator size="4" />
                    <Flex className="preference-row" align="center" justify="between" gap="4">
                      <Box><Text as="div" size="2" weight="medium">终端布局</Text><Text as="p" size="1" color="gray" mt="1" id="terminalLayoutDetail">切换后即时生效，保留已打开的终端会话。</Text></Box>
                      <Select.Root value={preferences?.terminalLayout ?? "bottom"} disabled={!state || savingPreference} onValueChange={value => void saveTerminalLayout(value as TerminalLayout)}>
                        <Select.Trigger id="terminalLayout" aria-label="终端布局" aria-describedby="terminalLayoutDetail" />
                        <Select.Content><Select.Item value="system">跟随 Codex</Select.Item><Select.Item value="bottom">底部</Select.Item><Select.Item value="right">右侧</Select.Item></Select.Content>
                      </Select.Root>
                    </Flex>
                    <Separator size="4" />
                  </div>
                </Tabs.Content>
                <Tabs.Content value="chat">
                  <div className="preference-rows">
                    <Flex className="preference-row" align="center" justify="between" gap="4">
                      <Box><Text as="div" size="2" weight="medium">新聊天默认项目</Text><Text as="p" size="1" color="gray" mt="1" id="newChatProjectModeDetail">适用于普通新聊天和“最近”中的新聊天。从具体项目新建时始终使用该项目。</Text></Box>
                      <Select.Root value={preferences?.newChatProjectMode ?? "system"} disabled={!state || savingPreference} onValueChange={value => void saveMode("set_new_chat_project_mode", value as NewChatProjectMode)}>
                        <Select.Trigger id="newChatProjectMode" aria-label="新聊天默认项目" aria-describedby="newChatProjectModeDetail" />
                        <Select.Content>
                          <Select.Item value="system">沿用上次项目</Select.Item>
                          <Select.Item value="current">当前会话的项目</Select.Item>
                          <Select.Item value="projectless">不带项目</Select.Item>
                        </Select.Content>
                      </Select.Root>
                    </Flex>
                    <Separator size="4" />
                    <Setting id="showForceReloadSkills" title="在本地聊天中显示技能重载命令" detail="从 Codex 的“操作”菜单选择“强制重新加载技能”，重新读取当前工作目录的技能。" checked={preferences?.showForceReloadSkills ?? false} disabled={!state || savingPreference} onChange={enabled => void savePreference("showForceReloadSkills", enabled)} />
                    <Separator size="4" />
                    <Flex className="preference-row" align="center" justify="between" gap="4">
                      <Box><Text as="div" size="2" weight="medium">会话用量</Text><Text as="p" size="1" color="gray" mt="1">显示位置、数字样式与动画速度</Text></Box>
                      <Button id="configureThreadUsage" variant="soft" disabled={!state || savingPreference} onClick={() => {
                        setUsageMinimum(String(preferences?.usageAnimationMinSpeed ?? 5));
                        setUsageMaximum(String(preferences?.usageAnimationMaxSpeed ?? 40));
                        setError("");
                        setUsageSettingsOpen(true);
                      }}>配置会话用量<LinearIcon name="chevronRight" /></Button>
                    </Flex>
                    <Separator size="4" />
                    <Setting id="hideUsageBanner" title="隐藏额度耗尽提示" detail="收起对话中的额度横幅，不改变实际额度" checked={preferences?.hideUsageBanner ?? false} disabled={!state || savingPreference} onChange={enabled => void savePreference("hideUsageBanner", enabled)} />
                    <Separator size="4" />
                  </div>
                </Tabs.Content>
                <Tabs.Content value="advanced">
                  <section className="preference-section" aria-labelledby="modelContextTitle">
                    <Heading as="h3" size="2" id="modelContextTitle" mb="2">模型</Heading>
                    <div className="preference-rows">
                      <Flex className="preference-row" align="center" justify="between" gap="3">
                        <Box><Text as="div" size="2" weight="medium">模型上下文与子代理</Text><Text as="p" size="1" color="gray" mt="1">配置上下文、自动压缩、子代理模型和推荐档位</Text></Box>
                        <Button variant="soft" disabled={!state || savingPreference} onClick={() => setModelContextOpen(true)}>配置上下文<LinearIcon name="chevronRight" /></Button>
                      </Flex>
                    </div>
                  </section>
                  <section className="preference-section" aria-labelledby="compatibilityTitle">
                    <Heading as="h3" size="2" id="compatibilityTitle" mb="2">模型能力与兼容</Heading>
                    <div className="preference-rows">
                      <Setting id="customProviderUltrafast" title="显示 Fast / Ultrafast 选项" detail={ultrafastUnavailableReason ?? <>
                        <span style={{ display: "block" }}>适用于 GPT-6 Astra、GPT-6.1 Sol、GPT-6.2 Astra / Sol 和 GPT-6.3 Astra。Windows 商店版使用内置会话核心，按本地自定义 API 的模型目录显示可用档位。其他版本沿用原有 Fast 和 Ultrafast 设置。</span>
                        <span style={{ display: "block" }}>需启用 <code>features.api_key_model_discovery = true</code>。</span>
                        <span style={{ display: "block" }}>保存后重启 Codex，使用时保持 Panel 运行。</span>
                        <span style={{ display: "block" }}>实际支持、速度和计费以服务端为准。</span>
                      </>} checked={preferences?.customProviderUltrafast ?? false} disabled={!state || Boolean(ultrafastUnavailableReason) || savingPreference} onChange={enabled => void changeUltrafast(enabled)} />
                      <Separator size="4" />
                      <Setting id="customProviderQuotaFix" title="移除账号额度不足时 API 发送限制" detail="仅限自定义 API；首次安装适配时重载一次，之后开关即时生效" checked={preferences?.customProviderQuotaFix ?? false} disabled={!state || savingPreference} onChange={enabled => void savePreference("customProviderQuotaFix", enabled)} />
                      <Separator size="4" />
                      <Setting id="showCustomProviderDot" title="恢复 Dot 入口" detail="跳过 Dot 的客户端账号权限与 Provider 限制；连接 Panel 时生效，实际使用仍可能被服务端拒绝" checked={preferences?.showCustomProviderDot ?? false} disabled={!state || savingPreference} onChange={enabled => void savePreference("showCustomProviderDot", enabled)} />
                    </div>
                  </section>
                  <section className="preference-section" aria-labelledby="sharedSessionTitle">
                    <Heading as="h3" size="2" id="sharedSessionTitle" mb="2">共享会话</Heading>
                    <div className="preference-rows">
                      <Setting id="sharedSessionBackend" title="App 与 CLI 共享会话" detail="让终端通过共享 CLI 命令继续已有会话；新建与审批在 App 中完成。" checked={preferences?.sharedSessionBackend ?? false} disabled={!state || savingPreference} onChange={enabled => void savePreference("sharedSessionBackend", enabled)} />
                      {preferences?.sharedSessionBackend && <Flex justify="end" pb="2">
                        <Button id="copySharedCliCommand" variant="soft" disabled={savingPreference || busy} onClick={() => void copySharedCliCommand()}>{sharedCliCopied ? "已复制" : "复制共享 CLI 命令"}</Button>
                      </Flex>}
                    </div>
                  </section>
                </Tabs.Content>
                <Tabs.Content value="workflow">
                    <div className="preference-rows">
                      <Flex className="preference-row" align="center" justify="between" gap="3">
                        <Box><Text as="div" size="2" weight="medium">全局工作流</Text><Text as="p" id="workflowDetail" size="1" color="gray" mt="1">{hasProcess ? "选择规划、执行、审核与交接的 Skill" : "启动 Panel 服务后可配置"}</Text></Box>
                        <Button id="configureWorkflows" variant="soft" {...actionProps("workflow_settings_url", !hasProcess)}>配置工作流<LinearIcon name="chevronRight" /></Button>
                      </Flex>
                    </div>
                </Tabs.Content>
              </Tabs.Root>
            )}
          </Tabs.Content>
          <Tabs.Content value="pets" id="petsView">
            <PetAnimationSettings disabled={!state || savingPreference} connected={ready} refreshKey={petRefreshKey} soundsEnabled={preferences?.petSounds ?? true} onSoundsChange={enabled => void savePreference("petSounds", enabled)} />
          </Tabs.Content>
          <Tabs.Content value="skins" id="skinsView">
            <DreamSkin connected={ready} palette={snapshot.dreamSkinPalette} communityLink={skinCommunityLink} onDismissCommunityLink={versionId => setSkinCommunityLink(current => current === versionId ? null : current)} />
          </Tabs.Content>
          <Tabs.Content value="about" id="aboutView">
            <Flex align="center" gap="4" mb="5">
              <picture aria-hidden="true"><source srcSet="icon-dark.png" media="(prefers-color-scheme: dark)" /><img width="52" height="52" src="icon-light.png" alt="" /></picture>
              <Box><Heading as="h3" size="5">Codex Panel</Heading><Text as="p" id="version" size="2" color="gray" mt="2">版本 {snapshot.version}{snapshot.buildNumber && ` · Build ${snapshot.buildNumber}`}</Text></Box>
            </Flex>
            <Text as="p" size="2" color="gray">在 Codex 中管理任务与工作流。</Text>
            <Separator size="4" my="5" />
            <Flex justify="between" align="center" mb="3"><Heading as="h3" size="2">版本更新</Heading>{snapshot.updateAvailable && <Badge id="updateBadge">有新版本</Badge>}</Flex>
            <Setting id="autoDownloadUpdates" title="自动下载" detail="发现 Panel 新版本后自动下载，安装前仍需确认。" checked={preferences?.autoDownloadUpdates ?? true} disabled={!state || savingPreference} onChange={enabled => void savePreference("autoDownloadUpdates", enabled)} />
            <Text as="p" size="2" color="gray" mb="4" id="updateMessage">{snapshot.updateMessage || "尚未检查更新。"}</Text>
            {snapshot.updateAvailable && <Box mb="4">
              <Heading as="h4" size="2" mb="2" id="updateNotesTitle">版本说明</Heading>
              <div className="update-notes" role="region" aria-labelledby="updateNotesTitle" tabIndex={0}>
                {snapshot.updateNotes?.trim()
                  // 说明只在页内阅读；外部跳转沿用发布页按钮，避免替换管理窗口。
                  ? <ReactMarkdown skipHtml components={{ a: ({ children }) => <>{children}</>, img: () => null }}>{snapshot.updateNotes}</ReactMarkdown>
                  : <Text as="p" color="gray">该版本暂无版本说明。</Text>}
              </div>
            </Box>}
            <Flex gap="2" wrap="wrap">
              <Button variant="soft" {...actionProps("check_for_updates")}>检查更新</Button>
              {snapshot.updateAvailable && !snapshot.updateReady && preferences?.autoDownloadUpdates === false && <Button id="downloadUpdate" {...actionProps("download_available_update")}>下载更新</Button>}
              {snapshot.updateReady && <Button id="installUpdate" highContrast {...actionProps("install_available_update")}>安装并重启</Button>}
              {snapshot.updateAvailable && <Button id="openRelease" variant="soft" {...actionProps("open_available_release")}>查看发布说明</Button>}
            </Flex>
            <GitHubLogin />
          </Tabs.Content>
    </main>
    </Tabs.Root>
    <Dialog.Root open={usageSettingsOpen} onOpenChange={open => {
      // 即时设置保存不应锁住退出；关闭弹窗不会取消或重复提交已发出的写入。
      setUsageSettingsOpen(open); if (!open) setError("");
    }}>
      <Dialog.Content className="usage-settings-dialog" maxWidth="540px" size="2" style={{ maxHeight: "calc(100dvh - 24px)", overflowY: "auto" }}>
        <Dialog.Title mb="1">会话用量设置</Dialog.Title>
        <Dialog.Description size="1" color="gray">显示选项即时生效；修改数字速度后点击“保存速度”。</Dialog.Description>
        <div className="preference-rows" style={{ marginTop: 16 }}>
          <Setting id="showThreadUsage" title="显示会话用量" detail="显示速度与缓存命中率，关闭后停止统计读取；无需重启" checked={preferences?.showThreadUsage ?? true} disabled={!state || savingPreference} onChange={enabled => void savePreference("showThreadUsage", enabled)} />
          <Separator size="4" />
          <Flex className="preference-row" align="center" justify="between" gap="4">
            <Box><Text as="label" htmlFor="threadUsagePosition" size="2" weight="medium">会话用量位置</Text><Text as="p" id="threadUsagePositionDetail" size="1" color="gray" mt="1">切换统计的显示位置，无需重启</Text></Box>
            <Select.Root value={preferences?.threadUsageAboveComposer ? "above" : "below"} disabled={!state || savingPreference} onValueChange={value => void savePreference("threadUsageAboveComposer", value === "above")}>
              <Select.Trigger id="threadUsagePosition" aria-describedby="threadUsagePositionDetail" />
              <Select.Content><Select.Item value="above">输入框上方</Select.Item><Select.Item value="below">输入框工具栏</Select.Item></Select.Content>
            </Select.Root>
          </Flex>
          <Separator size="4" />
          <Setting id="usageDotMatrix" title="使用点阵数字" detail="关闭后使用普通数字，变化时渐隐渐显；无需重启" checked={preferences?.usageDotMatrix ?? true} disabled={!state || savingPreference} onChange={enabled => void savePreference("usageDotMatrix", enabled)} />
          {(preferences?.usageDotMatrix ?? true) && <>
          <Separator size="4" />
          <Box className="preference-row">
            <Text as="div" size="2" weight="medium">点阵动画</Text>
            <Text as="p" id="usageSpeedDetail" size="1" color="gray" mt="1">连续追踪平滑滚动；点阵变换用 500ms 重组为新数字。</Text>
            <Flex align="center" gap="3" mt="3">
              <Text as="label" htmlFor="usageAnimationMode" size="1">动画效果</Text>
              <Select.Root value={usageAnimationMode} disabled={!state || savingPreference} onValueChange={value => void saveUsageAnimationMode(value as "smooth" | "morph")}>
                <Select.Trigger id="usageAnimationMode" aria-describedby="usageSpeedDetail" />
                <Select.Content><Select.Item value="smooth">连续追踪</Select.Item><Select.Item value="morph">点阵变换</Select.Item></Select.Content>
              </Select.Root>
            </Flex>
            {usageAnimationMode === "smooth" && <><Text as="p" size="1" color="gray" mt="3">数字变化速度 · 刻度/秒，TPS 与缓存命中率共用</Text>
            <Flex gap="3" align="end" wrap="wrap" mt="2">
              <Box><Text as="label" htmlFor="usageMinimumSpeed" size="1">最低速度</Text><TextField.Root id="usageMinimumSpeed" type="number" min="0.1" step="0.1" value={usageMinimum} onChange={event => setUsageMinimum(event.target.value)} disabled={!state || savingPreference} aria-describedby="usageSpeedDetail" style={{ width: 100 }} /></Box>
              <Box><Text as="label" htmlFor="usageMaximumSpeed" size="1">最高速度</Text><TextField.Root id="usageMaximumSpeed" type="number" min="0.1" step="0.1" value={usageMaximum} onChange={event => setUsageMaximum(event.target.value)} disabled={!state || savingPreference} aria-describedby="usageSpeedDetail" style={{ width: 100 }} /></Box>
              <Button variant="soft" disabled={!state || savingPreference} onClick={() => void saveUsageAnimationSpeeds()}>保存速度</Button>
            </Flex></>}
          </Box>
          </>}
        </div>
        {error && <Text as="p" size="2" color="red" role="alert" mt="3">{error}</Text>}
        <Flex justify="end" mt="3"><Dialog.Close><Button variant="soft">关闭</Button></Dialog.Close></Flex>
      </Dialog.Content>
    </Dialog.Root>
    <ModelContextSettings open={modelContextOpen} onOpenChange={setModelContextOpen} onSaved={() => {
      setRestartReminderDismissed(false);
      window.__TAURI__.core.invoke<LauncherState>("launcher_ui_state").then(acceptState).catch(cause => setError(String(cause)));
    }} />
    <AlertDialog.Root open={ultrafastChoice !== null} onOpenChange={open => { if (!open && !savingPreference) setUltrafastChoice(null); }}>
      <AlertDialog.Content maxWidth="520px" onOpenAutoFocus={event => { event.preventDefault(); keepDiscoveryButton.current?.focus(); }}>
        <AlertDialog.Title>{ultrafastChoice ? "开启 Ultrafast" : "关闭 Ultrafast"}</AlertDialog.Title>
        <AlertDialog.Description size="2">
          {ultrafastChoice
            ? "是否同时在 Codex 用户 config.toml 的 [features] 下设置 api_key_model_discovery = true？模型发现未开启时，模型列表可能为空。已有值将被设为 true。"
            : "是否同时删除 Codex 用户 config.toml 中的 [features].api_key_model_discovery？删除后恢复默认或其他配置层的行为，可能影响其他自定义模型服务；也可以保留此设置。"}
          {" 更改后需重启 Codex。"}
        </AlertDialog.Description>
        {error && <Text as="p" color="red" size="2" role="alert" mt="3">{error}</Text>}
        <Flex gap="3" mt="4" justify="end" wrap="wrap">
          <Button ref={keepDiscoveryButton} variant="soft" disabled={savingPreference} onClick={() => void savePreference("customProviderUltrafast", ultrafastChoice === true)}>
            {ultrafastChoice ? "仅开启，不改配置" : "仅关闭，保留配置"}
          </Button>
          <Button disabled={savingPreference} onClick={() => void savePreference("customProviderUltrafast", ultrafastChoice === true, true)}>
            {savingPreference ? "正在保存…" : ultrafastChoice ? "添加配置并开启" : "删除配置并关闭"}
          </Button>
        </Flex>
      </AlertDialog.Content>
    </AlertDialog.Root>
  </div>;
}

export default App;
