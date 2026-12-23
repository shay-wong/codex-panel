#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod menu_diagnostics;
#[cfg(any(target_os = "windows", test))]
mod windows_open;
#[cfg(target_os = "macos")]
mod macos_exit;

mod update_dialog;
mod restart_reminder;
mod shared_cli;
mod github_auth;
mod github_credentials;
mod dream_skin;
mod dream_skin_community;
mod dream_skin_site;
#[cfg(target_os = "macos")]
mod codex_update;

use update_dialog::UpdateDialog;

#[cfg(target_os = "macos")]
use objc2_app_kit::NSRunningApplication;
use serde::{Deserialize, Serialize};
#[cfg(any(target_os = "windows", target_os = "linux", test))]
use sha2::{Digest, Sha256};
#[cfg(any(target_os = "windows", target_os = "linux", test))]
use std::collections::HashSet;
#[cfg(unix)]
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
#[cfg(any(target_os = "macos", target_os = "linux"))]
use std::os::unix::net::UnixStream;
#[cfg(unix)]
use std::os::{fd::AsRawFd, unix::process::CommandExt};
use std::{
    cmp::Ordering as CmpOrdering,
    collections::VecDeque,
    ffi::OsString,
    fs::{self, File, OpenOptions},
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Command as StdCommand, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
#[cfg(target_os = "windows")]
use std::{
    os::windows::{ffi::OsStringExt, fs::OpenOptionsExt, process::CommandExt},
    process::ChildStdin,
};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, State, WebviewEvent, WindowEvent,
};
#[cfg(target_os = "macos")]
use tauri::{ActivationPolicy, Theme};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::{Update, UpdaterExt};
use uuid::Uuid;
#[cfg(target_os = "windows")]
use windows::{
    core::PWSTR,
    Win32::{
        Foundation::{CloseHandle, ERROR_SUCCESS, FILETIME, WAIT_OBJECT_0},
        System::{
            RestartManager::{
                RmEndSession, RmRegisterResources, RmShutdown, RmStartSession, CCH_RM_SESSION_KEY,
                RM_UNIQUE_PROCESS,
            },
            Threading::{
                GetProcessTimes, OpenProcess, WaitForSingleObject, CREATE_NO_WINDOW,
                PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            },
        },
    },
};

const STOP_TIMEOUT: Duration = Duration::from_secs(5);
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
const LAUNCHER_STOP_TIMEOUT: Duration = Duration::from_secs(36);
const RECOVERY_WINDOW: Duration = Duration::from_secs(60);
const RECOVERY_DELAYS: [Duration; 3] = [
    Duration::from_secs(2),
    Duration::from_secs(5),
    Duration::from_secs(15),
];
const RELEASES_ENDPOINT: &str =
    "https://api.github.com/repos/shay-wong/codex-panel/releases?per_page=100";
const RELEASES_API_PATH: &str = "repos/shay-wong/codex-panel/releases?per_page=100";
const UPDATE_CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
const UPDATE_FAILURE_CACHE_INTERVAL: Duration = Duration::from_secs(5 * 60);
// Fork 的公钥可公开发布；流水线变量仍可覆盖它，以便密钥轮换。
const FORK_UPDATER_PUBLIC_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDEzNUVFQzEzNkZGQkE5MzgKUldRNHFmdHZFK3hlRTRwQk1tVnNCUm8yb2t3MGdIbEI4V01NbWhuNWlEeHF2Z2RTUUJBcHNMME4K";
const GH_CHECK_TIMEOUT: Duration = Duration::from_secs(10);
const RENDERER_STATUS_INTERVAL: Duration = Duration::from_secs(2);
#[cfg(any(target_os = "windows", target_os = "linux"))]
const RUNTIME_INTEGRITY_MANIFEST: &str = env!("CODEX_PANEL_RUNTIME_INTEGRITY_MANIFEST");
const PANEL_PREFERRED_PORT: u16 = 47823;
#[cfg(any(target_os = "macos", target_os = "linux"))]
const PANEL_LISTEN_FD: i32 = 5;

#[cfg(target_os = "macos")]
fn set_application_icon(theme: Theme) -> Result<(), String> {
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    let marker = MainThreadMarker::new().ok_or("application icon update left the main thread")?;
    let bytes = match theme {
        Theme::Dark => include_bytes!("../ui/icon-dark.png").as_slice(),
        _ => include_bytes!("../ui/icon-light.png").as_slice(),
    };
    let data = NSData::with_bytes(bytes);
    let image = NSImage::initWithData(NSImage::alloc(), &data)
        .ok_or("unable to decode the application icon")?;
    let application = NSApplication::sharedApplication(marker);
    unsafe { application.setApplicationIconImage(Some(&image)) };
    Ok(())
}

const BUILD_NUMBER: Option<&str> = option_env!("CODEX_PANEL_BUILD_NUMBER");

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LauncherSnapshot {
    phase: String,
    message: String,
    update_message: String,
    update_notes: Option<String>,
    update_available: bool,
    update_ready: bool,
    codex_update_ready: bool,
    codex_update_available: bool,
    codex_update_downloading: bool,
    #[serde(default)]
    codex_update_phase: String,
    codex_update_message: String,
    codex_update_checking: bool,
    codex_update_versions: Vec<CodexUpdateVersion>,
    codex_update_staged_build: Option<String>,
    update_url: Option<String>,
    version: String,
    build_number: Option<&'static str>,
    app_path: Option<String>,
    child_pid: Option<u32>,
    open_signal_pid: Option<u32>,
    open_request_pending: bool,
    embedded_visible: bool,
    dream_skin_palette: Option<serde_json::Value>,
    bundled_cua: bool,
    ultrafast_restart_required: bool,
    ultrafast_unavailable_reason: Option<&'static str>,
    thread_tabs_phase: String,
    thread_tabs_message: String,
    native_adapters_phase: String,
    native_adapters_message: String,
    native_adapters_features: Vec<NativeAdapterFeatureStatus>,
    native_adapters_progress: Option<f64>,
}

#[derive(Clone, Deserialize, Serialize)]
struct NativeAdapterFeatureStatus {
    feature: String,
    phase: String,
    message: String,
}

#[derive(Clone, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct CodexUpdateVersion {
    version: String,
    build: String,
    verified: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    adaptation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    installed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    can_download: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    package_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    package_size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    downgrade: Option<bool>,
}

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RendererStatus {
    ready: bool,
    #[serde(default)]
    thread_tabs_ready: bool,
    #[serde(default)]
    applying_native_adapters: bool,
    page_visible: bool,
    #[serde(default)]
    dream_skin_palette: Option<serde_json::Value>,
    #[serde(default)]
    bundled_cua: bool,
    #[serde(default)]
    ultrafast_restart_required: Option<bool>,
    #[serde(default)]
    codex_update_native_ready: bool,
    #[serde(default)]
    codex_update_native_downloading: bool,
    #[serde(default)]
    codex_update_staged_build: Option<String>,
    #[serde(default)]
    codex_update_ready: bool,
    #[serde(default)]
    codex_update_available: bool,
    #[serde(default)]
    codex_update_downloading: bool,
    #[serde(default)]
    codex_update_phase: String,
    #[serde(default)]
    codex_update_message: String,
    #[serde(default)]
    codex_update_checking: bool,
    #[serde(default)]
    codex_update_versions: Vec<CodexUpdateVersion>,
}

#[derive(Deserialize)]
#[serde(tag = "launcherEvent", rename_all = "camelCase")]
enum LauncherEvent {
    WaitingForCodex {
        #[serde(default)]
        message: Option<String>,
    },
    ServiceReady,
    OpenSignalReady,
    PanelOpened,
    Injected,
    ThreadTabsStatus {
        phase: String,
        message: String,
    },
    NativeAdaptersStatus {
        phase: String,
        message: String,
        features: Vec<NativeAdapterFeatureStatus>,
        #[serde(default)]
        progress: Option<f64>,
    },
    ManagedStatus {
        #[serde(rename = "panelManagedStatus")]
        status: RendererStatus,
    },
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct LauncherPidRecord {
    pid: u32,
    // 沿用旧记录字段名，升级后仍能识别并清理上一次由启动器拥有的进程。
    node_path: PathBuf,
    injector_path: PathBuf,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum UsageAnimationMode {
    Smooth,
    Morph,
}

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum NativeSettingsMode {
    #[default]
    System,
    Dialog,
    Page,
}

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum NativeSidebarLayout {
    #[default]
    System,
    Legacy,
    Rail,
}

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum NativeSummaryLayout {
    #[default]
    System,
    Floating,
}

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum TerminalLayout {
    System,
    #[default]
    Bottom,
    Right,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
struct LauncherWindowSize {
    width: f64,
    height: f64,
}

impl LauncherWindowSize {
    fn valid(self) -> bool {
        self.width.is_finite() && self.height.is_finite() && self.width >= 620.0 && self.height >= 480.0
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct LauncherPreferences {
    auto_connect_codex: bool,
    auto_open_panel: bool,
    #[serde(default = "enabled_by_default")]
    auto_download_updates: bool,
    #[serde(default)]
    hide_usage_banner: bool,
    #[serde(default = "enabled_by_default")]
    show_thread_usage: bool,
    #[serde(default)]
    thread_usage_above_composer: bool,
    #[serde(default = "enabled_by_default")]
    usage_dot_matrix: bool,
    #[serde(default = "default_usage_animation_mode")]
    usage_animation_mode: UsageAnimationMode,
    #[serde(default = "default_usage_animation_min_speed")]
    usage_animation_min_speed: f64,
    #[serde(default = "default_usage_animation_max_speed")]
    usage_animation_max_speed: f64,
    #[serde(default)]
    custom_provider_quota_fix: bool,
    #[serde(default)]
    custom_provider_ultrafast: bool,
    #[serde(default)]
    show_custom_provider_dot: bool,
    #[serde(default = "default_disable_codex_auto_update")]
    disable_codex_auto_update: bool,
    #[serde(default)]
    disable_codex_auto_update_check: bool,
    #[cfg(target_os = "macos")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    codex_automatic_installation_before_block: Option<codex_update::SavedUpdatePreference>,
    #[cfg(target_os = "macos")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    codex_automatic_checks_before_block: Option<codex_update::SavedUpdatePreference>,
    #[serde(default = "enabled_by_default")]
    pet_sounds: bool,
    #[serde(default)]
    shared_session_backend: bool,
    #[serde(default)]
    default_projectless_chat: bool,
    #[serde(default)]
    show_force_reload_skills: bool,
    #[serde(default)]
    native_settings_mode: NativeSettingsMode,
    #[serde(default)]
    native_sidebar_layout: NativeSidebarLayout,
    #[serde(default)]
    native_summary_layout: NativeSummaryLayout,
    #[serde(default)]
    terminal_layout: TerminalLayout,
    #[serde(default)]
    window_size: Option<LauncherWindowSize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LauncherUiState {
    snapshot: LauncherSnapshot,
    preferences: LauncherPreferences,
    autostart: bool,
    log_path: String,
    data_directory: String,
    codex_restart_reminder: Option<String>,
}

impl Default for LauncherPreferences {
    fn default() -> Self {
        Self {
            auto_connect_codex: true,
            auto_open_panel: true,
            auto_download_updates: true,
            hide_usage_banner: false,
            show_thread_usage: true,
            thread_usage_above_composer: false,
            usage_dot_matrix: true,
            usage_animation_mode: default_usage_animation_mode(),
            usage_animation_min_speed: default_usage_animation_min_speed(),
            usage_animation_max_speed: default_usage_animation_max_speed(),
            custom_provider_quota_fix: false,
            custom_provider_ultrafast: false,
            show_custom_provider_dot: false,
            disable_codex_auto_update: default_disable_codex_auto_update(),
            disable_codex_auto_update_check: false,
            #[cfg(target_os = "macos")]
            codex_automatic_installation_before_block: None,
            #[cfg(target_os = "macos")]
            codex_automatic_checks_before_block: None,
            shared_session_backend: false,
            default_projectless_chat: false,
            show_force_reload_skills: false,
            native_settings_mode: NativeSettingsMode::System,
            native_sidebar_layout: NativeSidebarLayout::System,
            native_summary_layout: NativeSummaryLayout::System,
            terminal_layout: TerminalLayout::Bottom,
            pet_sounds: true,
            window_size: None,
        }
    }
}

fn enabled_by_default() -> bool {
    true
}

fn default_disable_codex_auto_update() -> bool {
    cfg!(any(target_os = "macos", target_os = "windows"))
}

fn default_usage_animation_min_speed() -> f64 {
    5.0
}

fn default_usage_animation_max_speed() -> f64 {
    40.0
}

fn default_usage_animation_mode() -> UsageAnimationMode {
    UsageAnimationMode::Smooth
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeDescriptor {
    url: String,
    #[serde(default)]
    version: Option<u32>,
    #[serde(default)]
    pid: Option<u32>,
    #[serde(default)]
    control_socket: Option<PathBuf>,
    #[serde(default)]
    startup_token: Option<String>,
}

#[cfg(any(target_os = "windows", target_os = "linux", test))]
#[derive(Deserialize)]
struct RuntimeIntegrityManifest {
    version: u32,
    files: Vec<RuntimeIntegrityEntry>,
}

#[cfg(any(target_os = "windows", target_os = "linux", test))]
#[derive(Deserialize)]
struct RuntimeIntegrityEntry {
    path: String,
    sha256: String,
}

#[derive(Clone, Deserialize, Serialize)]
struct GitHubRelease {
    #[serde(rename = "tag_name")]
    tag_name: String,
    #[serde(rename = "html_url")]
    html_url: String,
    draft: bool,
    body: Option<String>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct PanelVersion {
    major: u64,
    minor: u64,
    patch: u64,
}

impl PanelVersion {
    fn parse(value: &str) -> Option<Self> {
        let normalized = value.trim().strip_prefix('v').unwrap_or(value.trim());
        let core = normalized.strip_suffix("-fork").unwrap_or(normalized);
        let mut components = core.split('.');
        let version = Self {
            major: components.next()?.parse().ok()?,
            minor: components.next()?.parse().ok()?,
            patch: components.next()?.parse().ok()?,
        };
        components.next().is_none().then_some(version)
    }

    fn is_release_tag(value: &str) -> bool {
        let Some(version) = Self::parse(value) else {
            return false;
        };
        value == format!("v{}.{}.{}-fork", version.major, version.minor, version.patch)
    }
}

impl Ord for PanelVersion {
    fn cmp(&self, other: &Self) -> CmpOrdering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
    }
}

impl PartialOrd for PanelVersion {
    fn partial_cmp(&self, other: &Self) -> Option<CmpOrdering> {
        Some(self.cmp(other))
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
enum ReleaseCheckResult {
    None,
    Current,
    Available {
        version: String,
        url: String,
        #[serde(default)]
        notes: Option<String>,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize)]
enum ReleaseCheckFailure {
    RateLimited { reset_at: Option<u64> },
    Message(String),
}

impl ReleaseCheckFailure {
    fn message(&self, now: u64, cached: bool) -> String {
        let message = match self {
            Self::RateLimited { reset_at } => {
                let retry_minutes = reset_at
                    .map(|reset| reset.saturating_sub(now).div_ceil(60))
                    .filter(|minutes| *minutes > 0);
                retry_minutes.map_or_else(
                    || "GitHub API 请求额度已用完，请稍后重试。".into(),
                    |minutes| {
                        format!("GitHub API 请求额度已用完，请在约 {minutes} 分钟后重试。")
                    },
                )
            }
            Self::Message(message) => message.clone(),
        };
        if cached {
            format!("上次自动检查失败，可手动重试：{message}")
        } else {
            message
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseCheckCache {
    current_version: String,
    checked_at: u64,
    result: Result<ReleaseCheckResult, ReleaseCheckFailure>,
}

#[derive(Default)]
struct ExitState {
    // 只串行化退出与更新的认领，不在此锁内清理进程或操作 UI。
    transition: Mutex<()>,
    requested: AtomicBool,
    complete: AtomicBool,
}

impl ExitState {
    fn begin_update(&self, installing: &AtomicBool) -> bool {
        let _transition = self.transition.lock().unwrap();
        if self.requested.load(Ordering::SeqCst) {
            return false;
        }
        installing.store(true, Ordering::SeqCst);
        true
    }

    fn begin(
        self: &Arc<Self>,
        installing: &AtomicBool,
        cleanup: impl FnOnce() + Send + 'static,
        finish: impl FnOnce() + Send + 'static,
    ) {
        // 菜单退出、Cmd+Q 和重复点击共用一次清理；主线程不能等待生命周期锁或子进程。
        {
            let _transition = self.transition.lock().unwrap();
            if installing.load(Ordering::SeqCst) || self.requested.swap(true, Ordering::SeqCst) {
                return;
            }
        }
        let state = Arc::clone(self);
        thread::spawn(move || {
            cleanup();
            state.complete.store(true, Ordering::SeqCst);
            finish();
        });
    }
}

struct LauncherState {
    exit: Arc<ExitState>,
    child: Mutex<Option<u32>>,
    snapshot: Mutex<LauncherSnapshot>,
    status_menu: Mutex<Option<MenuItem<tauri::Wry>>>,
    service_control_menu: Mutex<Option<MenuItem<tauri::Wry>>>,
    restart_service_menu: Mutex<Option<MenuItem<tauri::Wry>>>,
    open_browser_menu: Mutex<Option<MenuItem<tauri::Wry>>>,
    intentional_stop: AtomicBool,
    update_flow_in_progress: AtomicBool,
    update_installing: AtomicBool,
    prepared_update: Mutex<Option<(Update, Vec<u8>)>>,
    github_auth: github_auth::GitHubAuth,
    github_update_generation: Mutex<u64>,
    generation: AtomicU64,
    lifecycle: Mutex<()>,
    pet_animation_registry: Mutex<()>,
    preferences: Mutex<LauncherPreferences>,
    preferences_path: PathBuf,
    window_size_save_at: Mutex<Option<Instant>>,
    restart_reminder_guard: Mutex<()>,
    recovery_failures: Mutex<VecDeque<Instant>>,
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    panel_listener: Mutex<Option<TcpListener>>,
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    codex_port: Mutex<Option<u16>>,
    #[cfg(target_os = "windows")]
    child_control: Mutex<Option<ChildStdin>>,
    #[cfg(target_os = "windows")]
    renderer_status: Mutex<Option<(Instant, RendererStatus)>>,
    _instance_lock: File,
    data_directory: PathBuf,
    log_path: PathBuf,
    pid_record_path: PathBuf,
}

impl LauncherState {
    fn new(
        data_directory: PathBuf,
        log_path: PathBuf,
        preferences_path: PathBuf,
        preferences: LauncherPreferences,
        version: String,
        instance_lock: File,
    ) -> Self {
        Self {
            exit: Arc::new(ExitState::default()),
            child: Mutex::new(None),
            snapshot: Mutex::new(LauncherSnapshot {
                phase: "starting".into(),
                message: "正在启动任务面板…".into(),
                update_message: "尚未检查更新。".into(),
                update_notes: None,
                update_available: false,
                update_ready: false,
                codex_update_ready: false,
                codex_update_available: false,
                codex_update_downloading: false, codex_update_phase: String::new(),
                codex_update_message: String::new(),
                codex_update_checking: false,
                codex_update_versions: Vec::new(),
                codex_update_staged_build: None,
                update_url: None,
                version,
                build_number: BUILD_NUMBER,
                app_path: None,
                child_pid: None,
                open_signal_pid: None,
                open_request_pending: false,
                embedded_visible: false,
                dream_skin_palette: None,
                bundled_cua: false,
                ultrafast_restart_required: false,
                ultrafast_unavailable_reason: ultrafast_unavailable_reason(cfg!(target_os = "windows"), None),
                thread_tabs_phase: "waiting".into(),
                thread_tabs_message: String::new(),
                native_adapters_phase: "waiting".into(),
                native_adapters_message: String::new(),
                native_adapters_features: Vec::new(),
                native_adapters_progress: None,
            }),
            status_menu: Mutex::new(None),
            service_control_menu: Mutex::new(None),
            restart_service_menu: Mutex::new(None),
            open_browser_menu: Mutex::new(None),
            intentional_stop: AtomicBool::new(false),
            update_flow_in_progress: AtomicBool::new(false),
            update_installing: AtomicBool::new(false),
            prepared_update: Mutex::new(None),
            github_auth: github_auth::GitHubAuth::new(data_directory.clone()),
            github_update_generation: Mutex::new(0),
            generation: AtomicU64::new(0),
            lifecycle: Mutex::new(()),
            pet_animation_registry: Mutex::new(()),
            preferences: Mutex::new(preferences),
            preferences_path,
            window_size_save_at: Mutex::new(None),
            restart_reminder_guard: Mutex::new(()),
            recovery_failures: Mutex::new(VecDeque::new()),
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            panel_listener: Mutex::new(None),
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            codex_port: Mutex::new(None),
            #[cfg(target_os = "windows")]
            child_control: Mutex::new(None),
            #[cfg(target_os = "windows")]
            renderer_status: Mutex::new(None),
            _instance_lock: instance_lock,
            pid_record_path: data_directory.join("launcher-child.json"),
            data_directory,
            log_path,
        }
    }
}

fn read_preferences(path: &Path) -> Result<LauncherPreferences, String> {
    match fs::read(path) {
        Ok(content) => serde_json::from_slice(&content).map_err(|error| error.to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Ok(LauncherPreferences::default())
        }
        Err(error) => Err(error.to_string()),
    }
}

fn write_preferences(path: &Path, preferences: &LauncherPreferences) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "偏好设置路径无效".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temporary_path = path.with_extension("json.tmp");
    let mut options = OpenOptions::new();
    options.create(true).truncate(true).write(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut file = options
        .open(&temporary_path)
        .map_err(|error| error.to_string())?;
    let content = serde_json::to_vec_pretty(preferences).map_err(|error| error.to_string())?;
    file.write_all(&content)
        .map_err(|error| error.to_string())?;
    file.write_all(b"\n").map_err(|error| error.to_string())?;
    file.sync_all().map_err(|error| error.to_string())?;
    #[cfg(unix)]
    fs::set_permissions(&temporary_path, fs::Permissions::from_mode(0o600))
        .map_err(|error| error.to_string())?;
    fs::rename(temporary_path, path).map_err(|error| error.to_string())
}

fn update_preferences(
    state: &LauncherState,
    update: impl FnOnce(&mut LauncherPreferences),
) -> Result<LauncherPreferences, String> {
    let mut preferences = state.preferences.lock().unwrap();
    let previous = preferences.clone();
    update(&mut preferences);
    if let Err(error) = write_preferences(&state.preferences_path, &preferences) {
        *preferences = previous;
        return Err(error);
    }
    Ok(preferences.clone())
}

fn save_window_size(state: &LauncherState) {
    if let Err(error) = update_preferences(state, |_| {}) {
        append_log(state, &format!("Saving launcher window size failed: {error}"));
    }
}

fn remember_window_size(state: &LauncherState, window: &tauri::Window) -> bool {
    if window.is_maximized().unwrap_or(true) || window.is_fullscreen().unwrap_or(true) {
        return false;
    }
    let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else {
        return false;
    };
    let size = size.to_logical::<f64>(scale);
    let size = LauncherWindowSize { width: size.width, height: size.height };
    let mut preferences = state.preferences.lock().unwrap();
    if !size.valid() || preferences.window_size == Some(size) {
        return false;
    }
    preferences.window_size = Some(size);
    true
}

fn schedule_window_size_save(state: &Arc<LauncherState>, window: &tauri::Window) {
    // 同一次拖动只启动一个保存任务，后续尺寸变化只推迟写入时间。
    let deadline = Instant::now() + Duration::from_millis(300);
    if state.window_size_save_at.lock().unwrap().replace(deadline).is_some() {
        return;
    }
    let state = Arc::clone(state);
    let window = window.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut next = deadline;
        loop {
            thread::sleep(next.saturating_duration_since(Instant::now()));
            let mut pending = state.window_size_save_at.lock().unwrap();
            match *pending {
                Some(at) if at > Instant::now() => next = at,
                Some(_) => {
                    *pending = None;
                    break;
                }
                None => return,
            }
        }
        // macOS 的 Resized 可能仍携带上一次的尺寸。拖动停止后再读取窗口实际大小。
        let _ = window.clone().run_on_main_thread(move || {
            if remember_window_size(&state, &window) {
                tauri::async_runtime::spawn_blocking(move || save_window_size(&state));
            }
        });
    });
}

#[cfg(target_os = "macos")]
fn apply_saved_codex_update_preferences(state: &LauncherState) {
    use codex_update::AutomaticUpdatePreference::{Checks, Installation};

    let mut preferences = state.preferences.lock().unwrap();
    for (preference, blocked) in [
        (Installation, preferences.disable_codex_auto_update),
        (Checks, preferences.disable_codex_auto_update_check),
    ] {
        if !blocked {
            continue;
        }
        if let Err(error) = codex_update::set_automatic_update_blocked(
            &state.preferences_path,
            &mut preferences,
            codex_update::CODEX_PREFERENCES_DOMAIN,
            preference,
            true,
        ) {
            append_log(state, &format!("无法同步 Codex 更新偏好。{error}"));
        }
    }
}

fn process_environment_key_is_blocked(key: &str, case_insensitive: bool) -> bool {
    const BLOCKED: [&str; 7] = [
        "NODE_OPTIONS",
        "NODE_PATH",
        "NPM_CONFIG_NODE_OPTIONS",
        "BASH_ENV",
        "ENV",
        "ZDOTDIR",
        "CODEX_API_KEY",
    ];
    let normalized;
    let key = if case_insensitive {
        normalized = key.to_ascii_uppercase();
        normalized.as_str()
    } else {
        key
    };
    BLOCKED.contains(&key)
        || key.starts_with("CODEX_PANEL_")
        || key.starts_with("CODEX_TASKBOARD_")
        || key.starts_with("DYLD_")
        || key.starts_with("LD_")
}

fn sanitized_process_environment() -> Vec<(OsString, OsString)> {
    std::env::vars_os()
        .filter(|(key, _)| {
            let key = key.to_string_lossy();
            !process_environment_key_is_blocked(&key, cfg!(target_os = "windows"))
        })
        .collect()
}

fn next_recovery_delay(state: &LauncherState) -> Option<Duration> {
    let now = Instant::now();
    let mut failures = state.recovery_failures.lock().unwrap();
    while failures
        .front()
        .is_some_and(|failure| now.duration_since(*failure) >= RECOVERY_WINDOW)
    {
        failures.pop_front();
    }
    let delay = RECOVERY_DELAYS.get(failures.len()).copied()?;
    failures.push_back(now);
    Some(delay)
}

fn reset_recovery(state: &LauncherState) {
    state.recovery_failures.lock().unwrap().clear();
}

#[cfg(target_os = "macos")]
fn open_with_system(target: &str) -> Result<(), String> {
    let status = StdCommand::new("/usr/bin/open")
        .arg(target)
        .status()
        .map_err(|error| error.to_string())?;
    status
        .success()
        .then_some(())
        .ok_or_else(|| format!("无法打开 {target}"))
}

#[cfg(target_os = "windows")]
fn open_with_system(target: &str) -> Result<(), String> {
    windows_open::open(target)
}

#[cfg(target_os = "linux")]
fn open_with_system(target: &str) -> Result<(), String> {
    let status = StdCommand::new("xdg-open")
        .arg(target)
        .status()
        .map_err(|error| error.to_string())?;
    status
        .success()
        .then_some(())
        .ok_or_else(|| format!("无法打开 {target}"))
}

fn panel_browser_url(state: &LauncherState) -> Result<String, String> {
    let runtime_path = state.data_directory.join("launcher-runtime.json");
    let descriptor: RuntimeDescriptor =
        serde_json::from_slice(&fs::read(&runtime_path).map_err(|error| error.to_string())?)
            .map_err(|error| error.to_string())?;
    trusted_panel_browser_url(&descriptor.url)
}

fn trusted_panel_browser_url(value: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(value).map_err(|error| error.to_string())?;
    let instance_token = url.path().strip_prefix('/').unwrap_or_default();
    let trusted_token = (16..=128).contains(&instance_token.len())
        && instance_token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || !url.username().is_empty()
        || url.password().is_some()
        || !trusted_token
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Panel 运行地址不是可信的本机地址".into());
    }
    Ok(url.to_string())
}

fn trusted_release_url(value: &str, expected_tag: &str) -> bool {
    value == format!("https://github.com/shay-wong/codex-panel/releases/tag/{expected_tag}")
}

fn find_gh_executable() -> Option<PathBuf> {
    let binary = if cfg!(target_os = "windows") {
        "gh.exe"
    } else {
        "gh"
    };
    if let Some(path) = std::env::var_os("PATH").and_then(|value| {
        std::env::split_paths(&value)
            .map(|path| path.join(binary))
            .find(|path| path.is_file())
    }) {
        return Some(path);
    }
    #[cfg(target_os = "macos")]
    {
        ["/opt/homebrew/bin/gh", "/usr/local/bin/gh"]
            .into_iter()
            .map(PathBuf::from)
            .find(|path| path.is_file())
    }
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("ProgramFiles")
            .map(PathBuf::from)
            .map(|path| path.join(r"GitHub CLI\gh.exe"))
            .filter(|path| path.is_file())
    }
    #[cfg(target_os = "linux")]
    {
        None
    }
}

fn releases_from_gh() -> Option<Vec<GitHubRelease>> {
    let mut command = StdCommand::new(find_gh_executable()?);
    // 后台更新检查不能为控制台程序弹出独立窗口。
    #[cfg(target_os = "windows")]
    command.creation_flags(CREATE_NO_WINDOW.0);
    let mut child = command
        .args([
            "api",
            "--hostname",
            "github.com",
            RELEASES_API_PATH,
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            "X-GitHub-Api-Version: 2022-11-28",
        ])
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_HTTP_TIMEOUT", "8")
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let stdout_reader = thread::spawn(move || {
        let mut output = Vec::new();
        stdout.read_to_end(&mut output).map(|_| output)
    });
    let deadline = Instant::now() + GH_CHECK_TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = stdout_reader.join();
                return None;
            }
        }
    };
    let output = stdout_reader.join().ok()?.ok()?;
    if !status.success() {
        return None;
    }
    serde_json::from_slice(&output).ok()
}

fn github_api_error_message(
    status: reqwest::StatusCode,
    headers: &reqwest::header::HeaderMap,
    _now: u64,
) -> ReleaseCheckFailure {
    let rate_limited = status == reqwest::StatusCode::FORBIDDEN
        && headers
            .get("x-ratelimit-remaining")
            .and_then(|value| value.to_str().ok())
            == Some("0");
    if rate_limited {
        let reset_at = headers
            .get("x-ratelimit-reset")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok());
        return ReleaseCheckFailure::RateLimited { reset_at };
    }
    ReleaseCheckFailure::Message(format!("更新服务返回 HTTP {status}"))
}

fn github_network_error_message(error: &reqwest::Error) -> ReleaseCheckFailure {
    ReleaseCheckFailure::Message(if error.is_timeout() {
        "连接 GitHub 超时，请检查网络后重试。".into()
    } else if error.is_connect() {
        "无法连接 GitHub，请检查网络或代理设置后重试。".into()
    } else {
        format!("GitHub 更新请求失败：{error}")
    })
}

fn release_check_result(
    current_version: &str,
    releases: Vec<GitHubRelease>,
) -> Result<ReleaseCheckResult, String> {
    let installed = PanelVersion::parse(current_version)
        .ok_or_else(|| format!("无法识别当前版本：{current_version}"))?;
    let latest = releases
        .into_iter()
        .filter(|release| {
            !release.draft
                && PanelVersion::is_release_tag(&release.tag_name)
                && trusted_release_url(&release.html_url, &release.tag_name)
        })
        .filter_map(|release| {
            PanelVersion::parse(&release.tag_name).map(|version| (version, release))
        })
        .max_by_key(|(version, _)| *version);
    let Some((version, release)) = latest else {
        return Ok(ReleaseCheckResult::None);
    };
    if installed >= version {
        return Ok(ReleaseCheckResult::Current);
    }
    Ok(ReleaseCheckResult::Available {
        version: release.tag_name,
        url: release.html_url,
        notes: release.body,
    })
}

fn cached_release_check(
    path: &Path,
    now: u64,
    current_version: &str,
) -> Option<Result<ReleaseCheckResult, ReleaseCheckFailure>> {
    let cache: ReleaseCheckCache = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    if cache.current_version != current_version {
        return None;
    }
    let cache_interval = match &cache.result {
        Ok(_) => UPDATE_CHECK_INTERVAL.as_secs(),
        Err(ReleaseCheckFailure::RateLimited {
            reset_at: Some(reset_at),
        }) => reset_at.checked_sub(cache.checked_at)?,
        Err(_) => UPDATE_FAILURE_CACHE_INTERVAL.as_secs(),
    };
    if now.checked_sub(cache.checked_at)? >= cache_interval {
        return None;
    }
    if let Ok(ReleaseCheckResult::Available { version, url, .. }) = &cache.result {
        if !PanelVersion::is_release_tag(version) || !trusted_release_url(url, version) {
            return None;
        }
    }
    Some(cache.result)
}

fn release_check_for_request(
    path: &Path,
    now: u64,
    current_version: &str,
    use_cache: bool,
) -> Option<Result<ReleaseCheckResult, ReleaseCheckFailure>> {
    cached_release_check(path, now, current_version)
        .filter(|result| use_cache || matches!(result, Err(ReleaseCheckFailure::RateLimited { .. })))
}

fn write_release_check_cache(
    path: &Path,
    current_version: &str,
    checked_at: u64,
    result: &Result<ReleaseCheckResult, ReleaseCheckFailure>,
) -> Result<(), String> {
    let cache = ReleaseCheckCache {
        current_version: current_version.into(),
        checked_at,
        result: result.clone(),
    };
    let content = serde_json::to_vec_pretty(&cache).map_err(|error| error.to_string())?;
    fs::write(path, content).map_err(|error| error.to_string())
}

async fn check_fork_release(
    current_version: &str,
    access_token: Option<&str>,
) -> Result<ReleaseCheckResult, ReleaseCheckFailure> {
    if access_token.is_none() {
        if let Ok(Some(releases)) = tauri::async_runtime::spawn_blocking(releases_from_gh).await {
            return release_check_result(current_version, releases)
                .map_err(ReleaseCheckFailure::Message);
        }
    }
    let mut request = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent(format!("codex-panel/{current_version}"))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| ReleaseCheckFailure::Message(error.to_string()))?
        .get(RELEASES_ENDPOINT)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(token) = access_token {
        request = request.bearer_auth(token);
    }
    let response = request
        .send()
        .await
        .map_err(|error| github_network_error_message(&error))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(ReleaseCheckResult::None);
    }
    if access_token.is_some() && response.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Err(ReleaseCheckFailure::Message("GitHub 登录已失效，请退出后重新登录。".into()));
    }
    if !response.status().is_success() {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        return Err(github_api_error_message(
            response.status(),
            response.headers(),
            now,
        ));
    }
    let releases: Vec<GitHubRelease> = serde_json::from_str(
        &response
            .text()
            .await
            .map_err(|error| ReleaseCheckFailure::Message(error.to_string()))?,
    )
    .map_err(|error| {
        ReleaseCheckFailure::Message(format!("GitHub Release 响应格式无效：{error}"))
    })?;
    release_check_result(current_version, releases).map_err(ReleaseCheckFailure::Message)
}

#[cfg(target_os = "macos")]
fn verify_signed_component(
    path: &Path,
    expected_identifier: &str,
    expected_team: &str,
    deep: bool,
) -> Result<(), String> {
    if fs::symlink_metadata(path)
        .map_err(|error| error.to_string())?
        .file_type()
        .is_symlink()
    {
        return Err(format!("拒绝符号链接：{}", path.display()));
    }
    let mut verify = StdCommand::new("/usr/bin/codesign");
    verify.args(["--verify", "--strict"]);
    if deep {
        verify.arg("--deep");
    }
    if !verify
        .arg(path)
        .status()
        .map_err(|error| error.to_string())?
        .success()
    {
        return Err(format!("签名验证失败：{}", path.display()));
    }
    let output = StdCommand::new("/usr/bin/codesign")
        .args(["-dv", "--verbose=4"])
        .arg(path)
        .output()
        .map_err(|error| error.to_string())?;
    let details = String::from_utf8_lossy(&output.stderr);
    if !details
        .lines()
        .any(|line| line == format!("Identifier={expected_identifier}"))
        || !details
            .lines()
            .any(|line| line == format!("TeamIdentifier={expected_team}"))
    {
        return Err(format!("签名身份不匹配：{}", path.display()));
    }
    Ok(())
}

fn reject_runtime_symlinks(root: &Path) -> Result<(), String> {
    let mut pending = vec![root.to_path_buf()];
    while let Some(path) = pending.pop() {
        let metadata = fs::symlink_metadata(&path).map_err(|error| error.to_string())?;
        if metadata.file_type().is_symlink() {
            return Err(format!("拒绝运行符号链接：{}", path.display()));
        }
        if metadata.is_dir() {
            for entry in fs::read_dir(&path).map_err(|error| error.to_string())? {
                pending.push(entry.map_err(|error| error.to_string())?.path());
            }
        }
    }
    Ok(())
}

#[cfg(any(target_os = "windows", target_os = "linux", test))]
fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

#[cfg(any(target_os = "windows", target_os = "linux", test))]
fn verified_runtime_relative_path(value: &str) -> Result<&Path, String> {
    let path = Path::new(value);
    if value.is_empty()
        || value.len() > 1_024
        || path
            .components()
            .any(|component| !matches!(component, std::path::Component::Normal(_)))
    {
        return Err(format!("打包 runtime 清单路径无效：{value}"));
    }
    Ok(path)
}

#[cfg(any(target_os = "windows", target_os = "linux", test))]
fn collect_protected_runtime_files(
    resource_directory: &Path,
    relative_directory: &Path,
    files: &mut HashSet<String>,
) -> Result<(), String> {
    let directory = resource_directory.join(relative_directory);
    if !directory.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(&directory).map_err(|error| error.to_string())? {
        let path = entry.map_err(|error| error.to_string())?.path();
        let metadata = fs::symlink_metadata(&path).map_err(|error| error.to_string())?;
        if metadata.file_type().is_symlink() {
            return Err(format!("拒绝运行符号链接：{}", path.display()));
        }
        let relative_path = path
            .strip_prefix(resource_directory)
            .map_err(|error| error.to_string())?;
        if metadata.is_dir() {
            collect_protected_runtime_files(resource_directory, relative_path, files)?;
        } else if metadata.is_file() {
            files.insert(relative_path.to_string_lossy().replace('\\', "/"));
        } else {
            return Err(format!("拒绝未知 runtime 文件类型：{}", path.display()));
        }
    }
    Ok(())
}

#[cfg(any(target_os = "windows", target_os = "linux", test))]
fn verify_runtime_integrity(
    resource_directory: &Path,
    node_path: &Path,
    manifest_json: &str,
) -> Result<(), String> {
    let manifest: RuntimeIntegrityManifest =
        serde_json::from_str(manifest_json).map_err(|error| error.to_string())?;
    if manifest.version != 1 || manifest.files.is_empty() || manifest.files.len() > 10_000 {
        return Err("打包 runtime 完整性清单无效".into());
    }
    let node_name = node_path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "无法识别打包 Node 文件名".to_string())?;
    let mut paths = HashSet::new();
    for entry in &manifest.files {
        let relative_path = verified_runtime_relative_path(&entry.path)?;
        if !paths.insert(entry.path.clone())
            || entry.sha256.len() != 64
            || !entry.sha256.bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            return Err(format!("打包 runtime 清单条目无效：{}", entry.path));
        }
        let path = if entry.path == node_name {
            node_path.to_path_buf()
        } else {
            resource_directory.join(relative_path)
        };
        let actual = sha256_file(&path)
            .map_err(|error| format!("无法校验打包 runtime {}：{error}", entry.path))?;
        if !actual.eq_ignore_ascii_case(&entry.sha256) {
            return Err(format!("打包 runtime 完整性校验失败：{}", entry.path));
        }
    }
    let entry = "app/inject/codex-panel.user.js";
    if !paths.contains(node_name) || !paths.contains(entry) {
        return Err("打包 runtime 清单缺少启动入口".into());
    }
    let mut actual_protected_paths = HashSet::new();
    collect_protected_runtime_files(
        resource_directory,
        Path::new("app"),
        &mut actual_protected_paths,
    )?;
    collect_protected_runtime_files(
        resource_directory,
        Path::new("bin"),
        &mut actual_protected_paths,
    )?;
    let expected_protected_paths = paths
        .iter()
        .filter(|path| path.starts_with("app/") || path.starts_with("bin/"))
        .cloned()
        .collect::<HashSet<_>>();
    if actual_protected_paths != expected_protected_paths {
        return Err("打包 runtime 文件集合与完整性清单不匹配".into());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn verify_launcher_runtime(resource_directory: &Path, node_path: &Path) -> Result<(), String> {
    let app_bundle = resource_directory
        .parent()
        .and_then(Path::parent)
        .filter(|path| path.extension().is_some_and(|extension| extension == "app"))
        .ok_or_else(|| "无法定位 Codex Panel.app".to_string())?;
    if !StdCommand::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict"])
        .arg(app_bundle)
        .status()
        .map_err(|error| error.to_string())?
        .success()
    {
        return Err("Codex Panel.app 签名验证失败，请重新运行 npm run codex:install".into());
    }
    reject_runtime_symlinks(&resource_directory.join("app"))?;
    reject_runtime_symlinks(node_path)
}

#[cfg(target_os = "windows")]
fn verify_launcher_runtime(resource_directory: &Path, node_path: &Path) -> Result<(), String> {
    verify_windows_launcher_signature()?;
    reject_runtime_symlinks(resource_directory)?;
    reject_runtime_symlinks(node_path)?;
    verify_runtime_integrity(resource_directory, node_path, RUNTIME_INTEGRITY_MANIFEST)
}

#[cfg(target_os = "linux")]
fn verify_launcher_runtime(resource_directory: &Path, node_path: &Path) -> Result<(), String> {
    reject_runtime_symlinks(resource_directory)?;
    reject_runtime_symlinks(node_path)?;
    verify_runtime_integrity(resource_directory, node_path, RUNTIME_INTEGRITY_MANIFEST)
}

#[cfg(target_os = "windows")]
fn windows_directory() -> Result<PathBuf, String> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetWindowsDirectoryW(buffer: *mut u16, size: u32) -> u32;
    }

    let mut buffer = vec![0_u16; 32_768];
    // SAFETY: The buffer is writable for the supplied length and remains alive for the call.
    let length = unsafe { GetWindowsDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) };
    if length == 0 || length as usize >= buffer.len() {
        return Err("无法定位受信任的 Windows 系统目录".into());
    }
    Ok(PathBuf::from(OsString::from_wide(
        &buffer[..length as usize],
    )))
}

#[cfg(target_os = "windows")]
fn verify_windows_launcher_signature() -> Result<(), String> {
    let Some(expected) = option_env!("CODEX_PANEL_WINDOWS_CERTIFICATE_THUMBPRINT")
        .filter(|value| !value.trim().is_empty()) else {
        return Ok(());
    };
    if expected.len() != 40 || !expected.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("Windows 代码签名证书指纹无效，拒绝启动打包 runtime".into());
    }
    let windows = windows_directory()?;
    let powershell_directory = windows.join("System32/WindowsPowerShell/v1.0");
    let powershell = powershell_directory.join("powershell.exe");
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    let output = StdCommand::new(powershell)
        .creation_flags(CREATE_NO_WINDOW.0)
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "$signature = Microsoft.PowerShell.Security\\Get-AuthenticodeSignature -LiteralPath $args[0]; if ($signature.Status -ne 'Valid' -or $null -eq $signature.SignerCertificate) { exit 1 }; [Console]::Out.Write($signature.SignerCertificate.Thumbprint)",
        ])
        .arg(executable)
        .env_clear()
        .env("SystemRoot", &windows)
        .env("WINDIR", &windows)
        .env("PATH", windows.join("System32"))
        .env("PSModulePath", powershell_directory.join("Modules"))
        .output()
        .map_err(|error| error.to_string())?;
    let actual = String::from_utf8_lossy(&output.stdout);
    if !output.status.success() || !actual.trim().eq_ignore_ascii_case(expected) {
        return Err("Codex Panel Windows 签名验证失败，请重新安装正式签名版本".into());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn verify_codex_app(path: &Path) -> Result<(), String> {
    verify_signed_component(path, "com.openai.codex", "2DC432GLL2", true)?;
    let packaged = path.join("Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex");
    let executable = if packaged.exists() {
        packaged
    } else {
        path.join("Contents/Resources/codex")
    };
    verify_signed_component(
        &executable,
        "codex",
        "2DC432GLL2",
        false,
    )
}

#[cfg(target_os = "windows")]
fn verify_codex_app(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "linux")]
fn verify_codex_app(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn acquire_instance_lock(path: &Path) -> Result<Option<File>, std::io::Error> {
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(path)?;
    let result = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) };
    if result == 0 {
        Ok(Some(file))
    } else {
        let error = std::io::Error::last_os_error();
        if error.kind() == std::io::ErrorKind::WouldBlock {
            Ok(None)
        } else {
            Err(error)
        }
    }
}

#[cfg(target_os = "windows")]
fn acquire_instance_lock(path: &Path) -> Result<Option<File>, std::io::Error> {
    match OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .share_mode(0)
        .open(path)
    {
        Ok(file) => Ok(Some(file)),
        Err(error) if error.raw_os_error() == Some(32) => Ok(None),
        Err(error) => Err(error),
    }
}

fn loopback_listener() -> Result<TcpListener, String> {
    TcpListener::bind(("127.0.0.1", 0)).map_err(|error| error.to_string())
}

fn panel_loopback_listener() -> Result<TcpListener, String> {
    TcpListener::bind(("127.0.0.1", PANEL_PREFERRED_PORT))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
        .map_err(|error| error.to_string())
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn panel_listener(state: &LauncherState) -> Result<(Option<i32>, u16), String> {
    let mut listener = state.panel_listener.lock().unwrap();
    if listener.is_none() {
        *listener = Some(panel_loopback_listener()?);
    }
    let listener = listener.as_ref().unwrap();
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    Ok((Some(listener.as_raw_fd()), port))
}

#[cfg(target_os = "windows")]
fn panel_listener(_state: &LauncherState) -> Result<(Option<i32>, u16), String> {
    let listener = panel_loopback_listener()?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    drop(listener);
    Ok((None, port))
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn codex_port(state: &LauncherState) -> Result<u16, String> {
    let mut port = state.codex_port.lock().unwrap();
    if let Some(port) = *port {
        return Ok(port);
    }
    let listener = loopback_listener()?;
    let selected = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    *port = Some(selected);
    Ok(selected)
}

fn status_menu_label(phase: &str) -> &'static str {
    match phase {
        "running" => "运行状态：正常",
        "waiting" => "运行状态：等待 Codex",
        "restart_required" => "运行状态：需要重启 Codex",
        "error" => "运行状态：异常",
        "stopped" => "运行状态：已停止",
        _ => "运行状态：启动中",
    }
}

fn update_snapshot(
    app: &AppHandle,
    state: &Arc<LauncherState>,
    update: impl FnOnce(&mut LauncherSnapshot),
) -> LauncherSnapshot {
    let snapshot = {
        let mut snapshot = state.snapshot.lock().unwrap();
        update(&mut snapshot);
        snapshot.clone()
    };
    let status_menu = state.status_menu.lock().unwrap().clone();
    let service_control_menu = state.service_control_menu.lock().unwrap().clone();
    let restart_service_menu = state.restart_service_menu.lock().unwrap().clone();
    let open_browser_menu = state.open_browser_menu.lock().unwrap().clone();
    let menu_snapshot = snapshot.clone();
    let diagnostic = menu_diagnostics::tracking().then(|| {
        menu_diagnostics::Span::new(&state.log_path, "status_refresh dispatch")
    });
    let diagnostic_path = diagnostic.as_ref().map(|_| state.log_path.clone());
    let _ = app.run_on_main_thread(move || {
        let _dispatch = diagnostic;
        let _diagnostic = diagnostic_path.as_ref().map(|path| menu_diagnostics::Span::new(path, "status_refresh apply"));
        if let Some(status_menu) = status_menu {
            let _ = status_menu.set_text(status_menu_label(&menu_snapshot.phase));
        }
        let running = menu_snapshot.child_pid.is_some();
        if let Some(service_control_menu) = service_control_menu {
            let _ = service_control_menu.set_text(if running {
                "停止服务"
            } else {
                "启动服务"
            });
        }
        if let Some(restart_service_menu) = restart_service_menu {
            let _ = restart_service_menu.set_enabled(running);
        }
        if let Some(open_browser_menu) = open_browser_menu {
            let _ = open_browser_menu.set_enabled(running);
        }
    });
    let _ = app.emit("launcher-status", snapshot.clone());
    snapshot
}

fn append_log(state: &LauncherState, line: &str) {
    if let Ok(mut file) = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&state.log_path)
    {
        let _ = writeln!(file, "{line}");
    }
}

fn show_error_dialog(app: &AppHandle, title: &str, message: &str) {
    show_message_dialog(app, title, message, MessageDialogKind::Error);
}

fn show_message_dialog(app: &AppHandle, title: &str, message: &str, kind: MessageDialogKind) {
    let _diagnostic = app.try_state::<Arc<LauncherState>>().map(|state| {
        menu_diagnostics::Span::new(&state.log_path, "message_dialog show")
    });
    let host = match update_dialog::prepare_dialog_window(app) {
        Ok(host) => host,
        Err(error) => {
            if let Some(state) = app.try_state::<Arc<LauncherState>>() {
                append_log(&state, &format!("{title}: {message}; 无法显示原生提示：{error}"));
            }
            return;
        }
    };
    app.dialog()
        .message(message)
        .parent(&host)
        .title(title)
        .kind(kind)
        .buttons(MessageDialogButtons::OkCustom("关闭".into()))
        // 菜单回调也会走这里，不能阻塞负责处理原生弹窗的主线程。
        .show(|_| {});
}

fn show_main_window(app: &AppHandle) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Codex Panel 管理窗口不可用".to_string())?;
    window.show().map_err(|error| error.to_string())?;
    window.emit("launcher-window-opened", ()).map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn find_codex_app(home_directory: &Path) -> Option<PathBuf> {
    [
        PathBuf::from("/Applications/ChatGPT.app"),
        home_directory.join("Applications/ChatGPT.app"),
        PathBuf::from("/Applications/Codex.app"),
        home_directory.join("Applications/Codex.app"),
    ]
    .into_iter()
    .find(|candidate| candidate.is_dir())
}

#[cfg(target_os = "macos")]
fn codex_process(app_path: &Path, _codex_profile: &Path, include_managed: bool) -> Result<Option<u32>, String> {
    let app_name = app_path
        .file_stem()
        .ok_or_else(|| "无法识别 Codex App 名称".to_string())?;
    let executable = app_path.join("Contents/MacOS").join(app_name);
    let output = StdCommand::new("/bin/ps")
        .args(["-ww", "-axo", "pid=,command="])
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err("无法检查正在运行的 Codex".to_string());
    }

    let executable = executable.to_string_lossy();
    let mut ordinary_pid = None;
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let line = line.trim_start();
        let Some(separator) = line.find(char::is_whitespace) else {
            continue;
        };
        let command = line[separator..].trim_start();
        if command != executable && !command.starts_with(&format!("{executable} ")) {
            continue;
        }
        if !include_managed && command.contains(" --remote-debugging-port=") {
            return Ok(None);
        }
        ordinary_pid = line[..separator].parse().ok();
    }
    Ok(ordinary_pid)
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn process_is_running(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

#[cfg(target_os = "macos")]
fn quit_codex_normally(pid: u32) -> Result<(), String> {
    let application =
        NSRunningApplication::runningApplicationWithProcessIdentifier(pid as libc::pid_t)
            .ok_or_else(|| "无法找到正在运行的 Codex".to_string())?;
    if !application.terminate() {
        return Err("Codex 没有接受退出请求".to_string());
    }
    let deadline = Instant::now() + LAUNCHER_STOP_TIMEOUT;
    while process_is_running(pid) && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(100));
    }
    if process_is_running(pid) {
        return Err("Codex 尚未退出，任务面板没有启动".to_string());
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn find_codex_app(_home_directory: &Path) -> Option<PathBuf> {
    let output = StdCommand::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW.0)
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "(Get-AppxPackage -Name OpenAI.Codex).InstallLocation",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let install_location = String::from_utf8_lossy(&output.stdout);
    let candidate = PathBuf::from(install_location.trim())
        .join("app")
        .join("ChatGPT.exe");
    candidate.is_file().then_some(candidate)
}

fn ultrafast_unavailable_reason(windows: bool, app_path: Option<&str>) -> Option<&'static str> {
    if !windows {
        return None;
    }
    match app_path {
        None => Some("检测到 Codex 安装后可确认此功能是否可用。"),
        _ => None,
    }
}

impl LauncherSnapshot {
    fn set_codex_app_path(&mut self, path: &Path) {
        self.app_path = Some(path.display().to_string());
        self.ultrafast_unavailable_reason = ultrafast_unavailable_reason(
            cfg!(target_os = "windows"),
            self.app_path.as_deref(),
        );
    }
}

#[cfg(target_os = "windows")]
fn detect_codex_app_for_preferences(app: &AppHandle, state: &LauncherState) {
    if state.snapshot.lock().unwrap().app_path.is_some() {
        return;
    }
    if let Some(path) = app.path().home_dir().ok().and_then(|home| find_codex_app(&home)) {
        let mut snapshot = state.snapshot.lock().unwrap();
        if snapshot.app_path.is_none() {
            snapshot.set_codex_app_path(&path);
        }
    }
}

// A restarted launcher must reconnect to the Store instance it already owns.
// Its activation command line can omit the executable name.
#[cfg(target_os = "windows")]
fn managed_store_port(app_path: &Path, profile: &Path) -> Option<u16> {
    if !app_path.components().any(|p| p.as_os_str().eq_ignore_ascii_case("WindowsApps")) {
        return None;
    }
    let output = StdCommand::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW.0)
        .args(["-NoProfile", "-NonInteractive", "-Command", r#"
            $ErrorActionPreference = 'Stop'
            $app = $env:CODEX_PANEL_CODEX_APP_PATH
            $profileArg = '(?:^|\s)"?--user-data-dir(?:=|\s+)"?' + [regex]::Escape($env:CODEX_PANEL_CODEX_PROFILE) + '"?(?:\s|$)'
            $name = [IO.Path]::GetFileName($app)
            $ports = @(Get-CimInstance Win32_Process -Filter "Name = '$name'" | ForEach-Object {
                $line = $_.CommandLine
                if ($_.ExecutablePath -eq $app -and $line -notmatch '--type=' -and
                    $line -match $profileArg -and $line -match '(?:^|\s)--remote-debugging-address=127\.0\.0\.1(?:\s|$)' -and
                    $line -match '(?:^|\s)--remote-debugging-port=(\d+)(?:\s|$)') {
                    $Matches[1]
                }
            })
            if ($ports.Count -eq 1) { [Console]::Out.Write($ports[0]) }
        "#])
        .env("CODEX_PANEL_CODEX_APP_PATH", app_path)
        .env("CODEX_PANEL_CODEX_PROFILE", profile)
        .output().ok()?;
    if !output.status.success() { return None; }
    String::from_utf8_lossy(&output.stdout).trim().parse::<u16>().ok().filter(|port| *port > 0)
}

#[cfg(target_os = "windows")]
fn codex_process(app_path: &Path, codex_profile: &Path, include_managed: bool) -> Result<Option<u32>, String> {
    let output = StdCommand::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW.0)
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "$ErrorActionPreference = 'Stop'; $app = $env:CODEX_PANEL_CODEX_APP_PATH; $profile = $env:CODEX_PANEL_CODEX_PROFILE; $name = [IO.Path]::GetFileName($app); $all = @(Get-CimInstance Win32_Process -Filter \"Name = '$name'\" | Where-Object { $_.ExecutablePath -eq $app }); $pids = @{}; foreach ($item in $all) { $pids[[uint32]$item.ProcessId] = $true }; $process = $all | Where-Object { $command = [string]$_.CommandLine; $isRoot = -not $pids.ContainsKey([uint32]$_.ParentProcessId); $usesManagedProfile = $command.IndexOf('--user-data-dir', [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $command.IndexOf($profile, [StringComparison]::OrdinalIgnoreCase) -ge 0; $usesPrivateCdp = $command.IndexOf('--remote-debugging-pipe', [StringComparison]::OrdinalIgnoreCase) -ge 0 -or $command.IndexOf('--remote-debugging-port', [StringComparison]::OrdinalIgnoreCase) -ge 0; $isManaged = $usesManagedProfile -and $usesPrivateCdp; $isRoot -and ($env:CODEX_PANEL_INCLUDE_MANAGED -eq '1' -or -not $isManaged) } | Select-Object -First 1; if ($null -ne $process) { [Console]::Out.Write($process.ProcessId) }",
        ])
        .env("CODEX_PANEL_CODEX_APP_PATH", app_path)
        .env("CODEX_PANEL_CODEX_PROFILE", codex_profile)
        .env("CODEX_PANEL_INCLUDE_MANAGED", if include_managed { "1" } else { "0" })
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err("无法检查正在运行的 Codex".to_string());
    }
    let pid = String::from_utf8_lossy(&output.stdout);
    let pid = pid.trim();
    if pid.is_empty() {
        return Ok(None);
    }
    pid.parse()
        .map(Some)
        .map_err(|_| "无法检查正在运行的 Codex".to_string())
}

#[cfg(target_os = "windows")]
fn quit_codex_normally(pid: u32) -> Result<(), String> {
    let process = unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            false,
            pid,
        )
    }
    .map_err(|error| error.to_string())?;
    let mut creation_time = FILETIME::default();
    let mut exit_time = FILETIME::default();
    let mut kernel_time = FILETIME::default();
    let mut user_time = FILETIME::default();
    if unsafe {
        GetProcessTimes(
            process,
            &mut creation_time,
            &mut exit_time,
            &mut kernel_time,
            &mut user_time,
        )
    }
    .is_err()
    {
        let _ = unsafe { CloseHandle(process) };
        return Err("无法检查正在运行的 Codex".to_string());
    }

    let mut session = 0;
    let mut session_key = [0u16; CCH_RM_SESSION_KEY as usize + 1];
    let started = unsafe { RmStartSession(&mut session, None, PWSTR(session_key.as_mut_ptr())) };
    if started != ERROR_SUCCESS {
        let _ = unsafe { CloseHandle(process) };
        return Err("无法请求 Codex 退出".to_string());
    }
    let application = RM_UNIQUE_PROCESS {
        dwProcessId: pid,
        ProcessStartTime: creation_time,
    };
    let registered = unsafe { RmRegisterResources(session, None, Some(&[application]), None) };
    let shutdown = if registered == ERROR_SUCCESS {
        unsafe { RmShutdown(session, 0, None) }
    } else {
        registered
    };
    let _ = unsafe { RmEndSession(session) };
    if shutdown != ERROR_SUCCESS {
        let _ = unsafe { CloseHandle(process) };
        return Err("Codex 没有接受退出请求".to_string());
    }

    let exited = unsafe {
        WaitForSingleObject(
            process,
            LAUNCHER_STOP_TIMEOUT.as_millis().try_into().unwrap(),
        )
    } == WAIT_OBJECT_0;
    let _ = unsafe { CloseHandle(process) };
    if exited {
        Ok(())
    } else {
        Err("Codex 尚未退出，任务面板没有启动".to_string())
    }
}

#[cfg(target_os = "linux")]
fn find_codex_app(_home_directory: &Path) -> Option<PathBuf> {
    let candidate = PathBuf::from("/usr/lib/chatgpt/ChatGPT");
    candidate.is_file().then_some(candidate)
}

#[cfg(target_os = "linux")]
fn codex_process(app_path: &Path, codex_profile: &Path, include_managed: bool) -> Result<Option<u32>, String> {
    let output = StdCommand::new("/bin/ps")
        .args(["-ww", "-axo", "pid=,ppid=,command="])
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err("无法检查正在运行的 Codex".to_string());
    }

    let executable = app_path.to_string_lossy();
    let mut processes = Vec::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let line = line.trim_start();
        let Some(pid_separator) = line.find(char::is_whitespace) else {
            continue;
        };
        let Some(pid) = line[..pid_separator].parse::<u32>().ok() else {
            continue;
        };
        let parent_and_command = line[pid_separator..].trim_start();
        let Some(parent_separator) = parent_and_command.find(char::is_whitespace) else {
            continue;
        };
        let Some(parent_pid) = parent_and_command[..parent_separator].parse::<u32>().ok() else {
            continue;
        };
        let command = parent_and_command[parent_separator..].trim_start();
        if command != executable && !command.starts_with(&format!("{executable} ")) {
            continue;
        }
        processes.push((pid, parent_pid, command.to_string()));
    }

    let managed_profile = format!("--user-data-dir={}", codex_profile.display());
    Ok(processes
        .iter()
        .find(|(pid, parent_pid, command)| {
            !processes
                .iter()
                .any(|(candidate_pid, _, _)| candidate_pid == parent_pid && candidate_pid != pid)
                && (include_managed || !(command.contains(" --remote-debugging-pipe")
                    && command.contains(&format!(" {managed_profile}"))))
        })
        .map(|(pid, _, _)| *pid))
}

#[cfg(target_os = "linux")]
fn quit_codex_normally(pid: u32) -> Result<(), String> {
    if unsafe { libc::kill(pid as i32, libc::SIGTERM) } != 0 {
        return Err("Codex 没有接受退出请求".to_string());
    }
    let deadline = Instant::now() + LAUNCHER_STOP_TIMEOUT;
    while process_is_running(pid) && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(100));
    }
    if process_is_running(pid) {
        return Err("Codex 尚未退出，任务面板没有启动".to_string());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn missing_codex_app_message() -> String {
    "未找到官方 ChatGPT.app 或 Codex.app。请先安装到 Applications 文件夹。".to_string()
}

#[cfg(target_os = "windows")]
fn missing_codex_app_message() -> String {
    "未找到官方 Codex App。请先从 Microsoft Store 安装。".to_string()
}

#[cfg(target_os = "linux")]
fn missing_codex_app_message() -> String {
    "未找到官方 ChatGPT App。请先安装 Ubuntu x64 .deb。".to_string()
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn send_process_group_signal(pid: u32, signal: i32) {
    unsafe {
        if libc::kill(-(pid as i32), signal) != 0 {
            libc::kill(pid as i32, signal);
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn process_group_is_running(pid: u32) -> bool {
    unsafe { libc::kill(-(pid as i32), 0) == 0 }
}

#[cfg(target_os = "windows")]
fn process_group_is_running(pid: u32) -> bool {
    StdCommand::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW.0)
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!(
                "if (Get-Process -Id {pid} -ErrorAction SilentlyContinue) {{ exit 0 }} else {{ exit 1 }}"
            ),
        ])
        .status()
        .is_ok_and(|status| status.success())
}

#[cfg(target_os = "macos")]
fn signal_pending_panel_open(app: &AppHandle, state: &Arc<LauncherState>) -> Result<(), String> {
    let snapshot = state.snapshot.lock().unwrap();
    if !snapshot.open_request_pending {
        return Ok(());
    }
    drop(snapshot);
    let result = send_injector_control_request(state, "open", None);
    let mut snapshot = state.snapshot.lock().unwrap();
    if let Ok(status) = &result {
        snapshot.open_request_pending = false;
        snapshot.embedded_visible = status.page_visible;
    } else {
        snapshot.open_signal_pid = None;
    }
    drop(snapshot);
    update_snapshot(app, state, |_| {});
    result.map(|_| ())
}

#[cfg(target_os = "linux")]
fn signal_pending_panel_open(app: &AppHandle, state: &Arc<LauncherState>) -> Result<(), String> {
    let mut snapshot = state.snapshot.lock().unwrap();
    if !snapshot.open_request_pending {
        return Ok(());
    }
    let Some(pid) = snapshot.open_signal_pid else {
        return Ok(());
    };
    if unsafe { libc::kill(pid as i32, libc::SIGUSR2) } != 0 {
        snapshot.open_signal_pid = None;
        return Err(std::io::Error::last_os_error().to_string());
    }
    drop(snapshot);
    update_snapshot(app, state, |_| {});
    Ok(())
}

fn reset_native_adapters_status(snapshot: &mut LauncherSnapshot) {
    snapshot.bundled_cua = false;
    snapshot.ultrafast_restart_required = false;
    snapshot.native_adapters_phase = "waiting".into();
    snapshot.native_adapters_message.clear();
    snapshot.native_adapters_features.clear();
    snapshot.native_adapters_progress = None;
}

fn apply_native_adapters_status(
    snapshot: &mut LauncherSnapshot,
    phase: String,
    message: String,
    features: Vec<NativeAdapterFeatureStatus>,
    progress: Option<f64>,
) {
    snapshot.native_adapters_phase = phase;
    snapshot.native_adapters_message = message;
    snapshot.native_adapters_features = features;
    snapshot.native_adapters_progress = progress;
}

fn apply_renderer_status(snapshot: &mut LauncherSnapshot, pid: u32, status: RendererStatus, include_updates: bool) {
    snapshot.embedded_visible = status.ready && status.page_visible;
    snapshot.dream_skin_palette = if status.ready { status.dream_skin_palette } else { None };
    // 同一受管 CDP 连接应用适配时会短暂重载；连接失效后不再带此标记。
    if !status.ready && status.applying_native_adapters {
        return;
    }
    if !status.ready {
        snapshot.bundled_cua = false;
        snapshot.ultrafast_restart_required = false;
    } else if let Some(restart_required) = status.ultrafast_restart_required {
        snapshot.bundled_cua = status.bundled_cua;
        snapshot.ultrafast_restart_required = restart_required;
    }
    // 连接事件不携带更新字段；只有完整查询或真实断连才能替换更新状态。
    if include_updates || !status.ready {
        snapshot.codex_update_ready = status.ready && status.codex_update_ready;
        snapshot.codex_update_available = status.ready && status.codex_update_available;
        snapshot.codex_update_downloading = status.ready && status.codex_update_downloading;
        snapshot.codex_update_phase = if status.ready { status.codex_update_phase } else { String::new() };
        snapshot.codex_update_message = status.codex_update_message;
        snapshot.codex_update_checking = status.ready && status.codex_update_checking;
        snapshot.codex_update_versions = if status.ready { status.codex_update_versions } else { Vec::new() };
        snapshot.codex_update_staged_build = status.codex_update_staged_build.filter(|_| status.ready && status.codex_update_ready);
    }
    if status.ready {
        // 周期回读也同步菜单，避免启动时错过一次性通知后一直显示等待。
        if status.thread_tabs_ready {
            snapshot.thread_tabs_phase = "ready".into();
            snapshot.thread_tabs_message = "标签页和分栏菜单已加载".into();
        }
        snapshot.phase = "running".into();
        snapshot.message = "Codex 连接和 Panel 注入已就绪。".into();
        snapshot.open_signal_pid = Some(pid);
    } else if snapshot.phase == "running" || snapshot.open_signal_pid == Some(pid) {
        snapshot.thread_tabs_phase = "waiting".into();
        snapshot.thread_tabs_message.clear();
        reset_native_adapters_status(snapshot);
        snapshot.phase = "waiting".into();
        snapshot.message = "Panel 服务已启动，正在等待 Codex 连接。".into();
        snapshot.open_signal_pid = None;
    }
}

fn apply_waiting_for_codex(snapshot: &mut LauncherSnapshot) {
    // 连接轮询仍会报告旧端口错误；不要覆盖已确认的恢复入口。
    if snapshot.phase == "restart_required" {
        return;
    }
    snapshot.phase = "waiting".into();
    snapshot.message = "Panel 服务已启动，正在等待 Codex 连接。".into();
    snapshot.embedded_visible = false;
    snapshot.dream_skin_palette = None;
    snapshot.codex_update_ready = false;
    snapshot.codex_update_available = false;
    snapshot.codex_update_downloading = false;
    snapshot.codex_update_phase.clear();
    snapshot.codex_update_versions.clear();
    snapshot.codex_update_staged_build = None;
    snapshot.thread_tabs_phase = "waiting".into();
    snapshot.thread_tabs_message.clear();
    reset_native_adapters_status(snapshot);
}

fn apply_codex_restart_required(snapshot: &mut LauncherSnapshot) {
    snapshot.phase = "restart_required".into();
    snapshot.message = "Codex 已经更新，请点击下方按钮重新启动".into();
    snapshot.open_signal_pid = None;
    snapshot.embedded_visible = false;
    snapshot.dream_skin_palette = None;
    snapshot.codex_update_ready = false;
    snapshot.codex_update_available = false;
    snapshot.codex_update_downloading = false;
    snapshot.codex_update_phase.clear();
    snapshot.codex_update_versions.clear();
    snapshot.codex_update_staged_build = None;
    snapshot.thread_tabs_phase = "waiting".into();
    snapshot.thread_tabs_message.clear();
    reset_native_adapters_status(snapshot);
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn monitor_renderer_readiness(
    app: AppHandle,
    state: Arc<LauncherState>,
    pid: u32,
    generation: u64,
) {
    thread::spawn(move || loop {
        thread::sleep(RENDERER_STATUS_INTERVAL);
        if state.generation.load(Ordering::SeqCst) != generation
            || state.child.lock().unwrap().as_ref() != Some(&pid)
        {
            return;
        }
        let status = query_renderer_status(&state);
        // 更新器可能以普通方式重开 Codex。按实际启动参数检测，不绑定版本号，
        // 也不自动退出用户正在工作的 Codex；仅在状态首次变化时显示管理窗口。
        #[cfg(target_os = "macos")]
        let restart_required = !status.ready && !status.applying_native_adapters && {
            let app_path = state.snapshot.lock().unwrap().app_path.clone();
            app_path.as_deref().is_some_and(|path| {
                codex_process(Path::new(path), &state.data_directory.join("codex-profile"), false)
                    .ok()
                    .flatten()
                    .is_some()
            })
        };
        #[cfg(not(target_os = "macos"))]
        let restart_required = false;
        let needs_update = {
            let snapshot = state.snapshot.lock().unwrap();
            if restart_required {
                snapshot.phase != "restart_required"
            } else if !status.ready && status.applying_native_adapters {
                snapshot.embedded_visible || snapshot.dream_skin_palette.is_some()
            } else if snapshot.phase == "restart_required" {
                true
            } else if status.ready {
                snapshot.phase != "running"
                    || snapshot.open_signal_pid != Some(pid)
                    || status.ultrafast_restart_required.is_some_and(|required| {
                        required != snapshot.ultrafast_restart_required || status.bundled_cua != snapshot.bundled_cua
                    })
                    || (status.thread_tabs_ready && snapshot.thread_tabs_phase != "ready")
                    || snapshot.embedded_visible != status.page_visible
                    || snapshot.dream_skin_palette != status.dream_skin_palette
                    || snapshot.codex_update_ready != status.codex_update_ready
                    || snapshot.codex_update_available != status.codex_update_available
                    || snapshot.codex_update_downloading != status.codex_update_downloading
                    || snapshot.codex_update_phase != status.codex_update_phase
                    || snapshot.codex_update_message != status.codex_update_message
                    || snapshot.codex_update_checking != status.codex_update_checking
                    || snapshot.codex_update_staged_build != status.codex_update_staged_build
                    || snapshot.codex_update_versions != status.codex_update_versions
            } else {
                snapshot.phase == "running"
                    || snapshot.open_signal_pid == Some(pid)
                    || snapshot.ultrafast_restart_required
                    || snapshot.embedded_visible
            }
        };
        if needs_update {
            let snapshot = update_snapshot(&app, &state, |snapshot| {
                if state.generation.load(Ordering::SeqCst) == generation
                    && snapshot.child_pid == Some(pid)
                {
                    if restart_required {
                        apply_codex_restart_required(snapshot);
                    } else {
                        if snapshot.phase == "restart_required" {
                            snapshot.phase = "waiting".into();
                            apply_waiting_for_codex(snapshot);
                        }
                        apply_renderer_status(snapshot, pid, status.clone(), true);
                    }
                }
            });
            if restart_required && snapshot.phase == "restart_required" {
                let _ = show_main_window(&app);
            }
        }
        #[cfg(target_os = "macos")]
        if status.ready && state.snapshot.lock().unwrap().open_request_pending {
            if let Err(error) = signal_pending_panel_open(&app, &state) {
                append_log(&state, &format!("Panel open signal failed: {error}"));
            }
        }
    });
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn send_injector_control_request(
    state: &LauncherState,
    action: &str,
    target_build: Option<&str>,
) -> Result<RendererStatus, String> {
    let runtime_path = state.data_directory.join("launcher-runtime.json");
    let descriptor: RuntimeDescriptor =
        serde_json::from_slice(&fs::read(&runtime_path).map_err(|error| error.to_string())?)
            .map_err(|error| error.to_string())?;
    let child_pid = state
        .child
        .lock()
        .unwrap()
        .ok_or_else(|| "Panel 服务尚未启动".to_string())?;
    if descriptor.version != Some(2) || descriptor.pid != Some(child_pid) {
        return Err("Panel 控制信息与当前服务不匹配".into());
    }
    let expected_socket = state.data_directory.join(".codex-panel.sock");
    let control_socket = descriptor
        .control_socket
        .as_deref()
        .filter(|path| *path == expected_socket)
        .ok_or_else(|| "Panel 控制通道不是受管路径".to_string())?;
    let startup_token = descriptor
        .startup_token
        .as_deref()
        .filter(|token| {
            !token.is_empty()
                && token.len() <= 100
                && token
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        })
        .ok_or_else(|| "Panel 启动 token 无效".to_string())?;
    let mut stream = UnixStream::connect(control_socket).map_err(|error| error.to_string())?;
    let read_timeout = if action == "discard-staged-codex-update" { 15 } else { 3 };
    stream
        .set_read_timeout(Some(Duration::from_secs(read_timeout)))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(Duration::from_secs(3)))
        .map_err(|error| error.to_string())?;
    let mut request = serde_json::json!({
        "action": action,
        "startupToken": startup_token,
    });
    if let Some(build) = target_build {
        request["targetBuild"] = serde_json::Value::String(build.to_string());
    }
    let mut request = serde_json::to_vec(&request).map_err(|error| error.to_string())?;
    request.push(b'\n');
    stream
        .write_all(&request)
        .and_then(|_| stream.flush())
        .map_err(|error| error.to_string())?;
    let mut response = String::new();
    BufReader::new(stream)
        .read_line(&mut response)
        .map_err(|error| error.to_string())?;
    let response: serde_json::Value =
        serde_json::from_str(&response).map_err(|error| error.to_string())?;
    if response.get("ok").and_then(serde_json::Value::as_bool) == Some(true) {
        let result = response.get("result");
        let status = RendererStatus {
            thread_tabs_ready: result.and_then(|value| value.get("threadTabsReady")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            ready: result
                .and_then(|value| value.get("ready"))
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false),
            applying_native_adapters: result.and_then(|value| value.get("applyingNativeAdapters")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            bundled_cua: result.and_then(|value| value.get("bundledCua")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            ultrafast_restart_required: result.and_then(|value| value.get("ultrafastRestartRequired")).and_then(serde_json::Value::as_bool),
            codex_update_native_ready: result.and_then(|value| value.get("codexUpdateNativeReady")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            codex_update_native_downloading: result.and_then(|value| value.get("codexUpdateNativeDownloading")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            codex_update_staged_build: result
                .and_then(|value| value.get("codexUpdateStagedBuild"))
                .and_then(serde_json::Value::as_str)
                .map(str::to_owned),
            codex_update_versions: result
                .and_then(|value| value.get("codexUpdateVersions"))
                .map(|value| serde_json::from_value(value.clone()))
                .transpose()
                .map_err(|error| error.to_string())?
                .unwrap_or_default(),
            codex_update_checking: result.and_then(|value| value.get("codexUpdateChecking")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            codex_update_message: result.and_then(|value| value.get("codexUpdateMessage")).and_then(serde_json::Value::as_str).unwrap_or_default().to_string(),
            codex_update_available: result.and_then(|value| value.get("codexUpdateAvailable")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            codex_update_downloading: result.and_then(|value| value.get("codexUpdateDownloading")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            codex_update_phase: result.and_then(|value| value.get("codexUpdatePhase")).and_then(serde_json::Value::as_str).unwrap_or_default().to_string(),
            codex_update_ready: result.and_then(|value| value.get("codexUpdateReady")).and_then(serde_json::Value::as_bool).unwrap_or(false),
            dream_skin_palette: result
                .and_then(|value| value.get("dreamSkinPalette"))
                .filter(|value| value.is_object())
                .cloned(),
            page_visible: result
                .and_then(|value| value.get("status"))
                .and_then(|value| value.get("pageVisible"))
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false),
        };
        if action == "open" && (!status.ready || !status.page_visible) {
            return Err("Panel injector 未确认页面实际可见".into());
        }
        Ok(status)
    } else {
        Err(response
            .get("error")
            .and_then(serde_json::Value::as_str)
            .unwrap_or("Panel 控制请求失败")
            .to_string())
    }
}

#[cfg(target_os = "macos")]
fn query_renderer_status(state: &LauncherState) -> RendererStatus {
    send_injector_control_request(state, "status", None).unwrap_or_default()
}

#[cfg(target_os = "windows")]
fn write_windows_control(state: &LauncherState, action: &str) -> Result<(), String> {
    let mut control = state.child_control.lock().unwrap();
    let control = control
        .as_mut()
        .ok_or_else(|| "Launcher control pipe is unavailable".to_string())?;
    control
        .write_all(format!("{action}\n").as_bytes())
        .and_then(|_| control.flush())
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn query_renderer_status(state: &LauncherState) -> RendererStatus {
    let requested_at = Instant::now();
    if write_windows_control(state, "status").is_err() {
        return RendererStatus::default();
    }
    let deadline = requested_at + Duration::from_secs(3);
    while Instant::now() < deadline {
        if let Some((received_at, status)) = state.renderer_status.lock().unwrap().clone() {
            if received_at >= requested_at {
                return status;
            }
        }
        thread::sleep(Duration::from_millis(20));
    }
    RendererStatus::default()
}

#[cfg(target_os = "windows")]
fn signal_pending_panel_open(app: &AppHandle, state: &Arc<LauncherState>) -> Result<(), String> {
    let snapshot = state.snapshot.lock().unwrap();
    if !snapshot.open_request_pending {
        return Ok(());
    }
    drop(snapshot);
    let result = write_windows_control(state, "open");
    if result.is_err() {
        let mut snapshot = state.snapshot.lock().unwrap();
        snapshot.open_signal_pid = None;
    }
    update_snapshot(app, state, |_| {});
    result
}

fn wait_for_process_group_exit(pid: u32, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    while process_group_is_running(pid) && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(100));
    }
    !process_group_is_running(pid)
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn terminate_process_group(pid: u32) {
    send_process_group_signal(pid, libc::SIGTERM);
    if !wait_for_process_group_exit(pid, STOP_TIMEOUT) {
        send_process_group_signal(pid, libc::SIGKILL);
        let _ = wait_for_process_group_exit(pid, Duration::from_secs(1));
    }
}

#[cfg(target_os = "windows")]
fn terminate_process_group(pid: u32) {
    if process_group_is_running(pid) {
        let _ = StdCommand::new("taskkill.exe")
            .creation_flags(CREATE_NO_WINDOW.0)
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .status();
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn stop_launcher_process_group(pid: u32) {
    unsafe {
        libc::kill(pid as i32, libc::SIGTERM);
    }
    if !wait_for_process_group_exit(pid, LAUNCHER_STOP_TIMEOUT) {
        send_process_group_signal(pid, libc::SIGKILL);
        let _ = wait_for_process_group_exit(pid, Duration::from_secs(1));
    }
}

#[cfg(target_os = "windows")]
fn stop_launcher_process_group(pid: u32) {
    terminate_process_group(pid);
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn process_matches_record(record: &LauncherPidRecord) -> bool {
    let output = StdCommand::new("/bin/ps")
        .args(["-p", &record.pid.to_string(), "-o", "command="])
        .output();
    let Ok(output) = output else {
        return false;
    };
    let command = String::from_utf8_lossy(&output.stdout);
    let command = command.trim_start();
    command.starts_with(&*record.node_path.to_string_lossy())
        && command.contains(&*record.injector_path.to_string_lossy())
}

#[cfg(target_os = "windows")]
fn process_matches_record(record: &LauncherPidRecord) -> bool {
    let output = StdCommand::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW.0)
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!(
                "(Get-CimInstance Win32_Process -Filter 'ProcessId = {}').CommandLine",
                record.pid
            ),
        ])
        .output();
    let Ok(output) = output else {
        return false;
    };
    let command = String::from_utf8_lossy(&output.stdout);
    let entry = if record.injector_path == Path::new("inject") {
        " inject "
    } else {
        r"scripts\codex-injector.mjs"
    };
    command.contains(&*record.node_path.to_string_lossy())
        && command.contains(entry)
}

fn stop_recorded_child(state: &LauncherState) {
    let record = fs::read_to_string(&state.pid_record_path)
        .ok()
        .and_then(|content| serde_json::from_str::<LauncherPidRecord>(&content).ok());
    if let Some(record) = record {
        if process_matches_record(&record) {
            stop_launcher_process_group(record.pid);
        }
    }
    let _ = fs::remove_file(&state.pid_record_path);
}

fn write_pid_record(
    state: &LauncherState,
    pid: u32,
    node_path: PathBuf,
    injector_path: PathBuf,
) -> Result<(), String> {
    let record = LauncherPidRecord {
        pid,
        node_path,
        injector_path,
    };
    let content = serde_json::to_vec(&record).map_err(|error| error.to_string())?;
    fs::write(&state.pid_record_path, content).map_err(|error| error.to_string())
}

fn clear_pid_record(state: &LauncherState, pid: u32) {
    let matches = fs::read_to_string(&state.pid_record_path)
        .ok()
        .and_then(|content| serde_json::from_str::<LauncherPidRecord>(&content).ok())
        .is_some_and(|record| record.pid == pid);
    if matches {
        let _ = fs::remove_file(&state.pid_record_path);
    }
}

fn stop_managed_child_locked(app: &AppHandle, state: &Arc<LauncherState>) {
    state.generation.fetch_add(1, Ordering::SeqCst);
    state.intentional_stop.store(true, Ordering::SeqCst);
    #[cfg(target_os = "windows")]
    if let Some(mut control) = state.child_control.lock().unwrap().take() {
        let _ = control.write_all(b"stop\n").and_then(|_| control.flush());
    }
    // 等待进程结束前释放 child 锁，菜单查询状态也会读它，不能间接卡住主线程。
    let child_pid = state.child.lock().unwrap().take();
    if let Some(pid) = child_pid {
        append_log(state, &format!("Stopping launcher child {pid}"));
        #[cfg(target_os = "windows")]
        if !wait_for_process_group_exit(pid, STOP_TIMEOUT) {
            terminate_process_group(pid);
        }
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        stop_launcher_process_group(pid);
        clear_pid_record(state, pid);
    }
    update_snapshot(app, state, |snapshot| {
        snapshot.phase = "stopped".into();
        snapshot.message = "任务面板已停止。".into();
        snapshot.child_pid = None;
        snapshot.open_signal_pid = None;
        snapshot.open_request_pending = false;
        snapshot.embedded_visible = false;
        snapshot.codex_update_ready = false;
        snapshot.codex_update_available = false;
        snapshot.codex_update_downloading = false;
        snapshot.codex_update_phase.clear();
        snapshot.codex_update_versions.clear();
        snapshot.codex_update_staged_build = None;
        snapshot.thread_tabs_phase = "waiting".into();
        snapshot.thread_tabs_message.clear();
        reset_native_adapters_status(snapshot);
    });
}

fn stop_managed_child(app: &AppHandle, state: &Arc<LauncherState>) {
    let _lifecycle = state.lifecycle.lock().unwrap();
    stop_managed_child_locked(app, state);
}

fn watch_launcher_output<R: std::io::Read + Send + 'static>(
    reader: R,
    is_stderr: bool,
    app: AppHandle,
    state: Arc<LauncherState>,
    pid: u32,
    generation: u64,
) {
    thread::spawn(move || {
        for line in BufReader::new(reader).lines().map_while(Result::ok) {
            append_log(&state, &line);
            if is_stderr {
                continue;
            }
            let Ok(event) = serde_json::from_str::<LauncherEvent>(&line) else {
                continue;
            };
            let signal_open = matches!(
                event,
                LauncherEvent::OpenSignalReady | LauncherEvent::Injected
            );
            let snapshot = update_snapshot(&app, &state, |snapshot| {
                if state.generation.load(Ordering::SeqCst) != generation
                    || snapshot.child_pid != Some(pid)
                {
                    return;
                }
                match event {
                    LauncherEvent::WaitingForCodex { message } => {
                        apply_waiting_for_codex(snapshot);
                        if let Some(message) = message.filter(|value| {
                            snapshot.phase != "restart_required" && !value.trim().is_empty()
                        }) {
                            snapshot.message = message;
                        }
                    }
                    LauncherEvent::ServiceReady => {
                        apply_waiting_for_codex(snapshot);
                    }
                    LauncherEvent::OpenSignalReady => {
                        snapshot.open_signal_pid = Some(pid);
                    }
                    LauncherEvent::PanelOpened => {
                        snapshot.open_request_pending = false;
                        snapshot.embedded_visible = true;
                    }
                    LauncherEvent::ThreadTabsStatus { phase, message } => {
                        snapshot.thread_tabs_phase = phase;
                        snapshot.thread_tabs_message = message;
                    }
                    LauncherEvent::NativeAdaptersStatus { phase, message, features, progress } => {
                        apply_native_adapters_status(snapshot, phase, message, features, progress);
                    }
                    LauncherEvent::ManagedStatus { status } => {
                        #[cfg(target_os = "windows")]
                        {
                            *state.renderer_status.lock().unwrap() = Some((Instant::now(), status.clone()));
                        }
                        apply_renderer_status(snapshot, pid, status.clone(), false);
                    }
                    LauncherEvent::Injected => {
                        apply_renderer_status(
                            snapshot,
                            pid,
                            RendererStatus {
                                ready: true,
                                page_visible: snapshot.embedded_visible,
                                ..RendererStatus::default()
                            },
                            false,
                        );
                    }
                }
            });
            // Control requests can block and update the snapshot themselves.
            if signal_open
                && state.generation.load(Ordering::SeqCst) == generation
                && snapshot.child_pid == Some(pid)
                && snapshot.open_signal_pid == Some(pid)
            {
                if let Err(error) = signal_pending_panel_open(&app, &state) {
                    append_log(&state, &format!("Panel open signal failed: {error}"));
                }
            }
        }
    });
}

fn confirm_ordinary_codex_restart(
    app: &AppHandle,
    state: &LauncherState,
    codex_app: &Path,
) -> Result<bool, String> {
    let ordinary_codex_pid =
        codex_process(codex_app, &state.data_directory.join("codex-profile"), false)?;
    if let Some(codex_pid) = ordinary_codex_pid {
        if !UpdateDialog::confirm_codex_restart(app) {
            append_log(state, "Codex restart deferred by user");
            return Ok(false);
        }
        append_log(
            state,
            &format!("Requesting normal Codex exit for PID {codex_pid}"),
        );
        quit_codex_normally(codex_pid)?;
    }
    Ok(true)
}

fn start_launcher_locked(
    app: &AppHandle,
    state: &Arc<LauncherState>,
    should_open: bool,
    apply_adapters_after_update: bool,
) -> Result<LauncherSnapshot, String> {
    if state.exit.requested.load(Ordering::SeqCst) {
        return Err("Codex Panel 正在退出。".into());
    }
    if state.update_installing.load(Ordering::SeqCst) {
        return Err("正在安装更新，请稍候。".into());
    }
    if state.child.lock().unwrap().is_some() {
        if should_open {
            open_panel(app, state)?;
        }
        return Ok(state.snapshot.lock().unwrap().clone());
    }

    let home_directory = app.path().home_dir().map_err(|error| error.to_string())?;
    let codex_app = find_codex_app(&home_directory).ok_or_else(missing_codex_app_message)?;
    verify_codex_app(&codex_app)?;
    let resource_directory = app
        .path()
        .resource_dir()
        .map_err(|error| error.to_string())?;
    // 保留与安装器相同的 Windows 路径形式，不重新解析符号链接。
    let resource_directory = dunce::simplified(&resource_directory);
    let app_root = resource_directory.join("app");
    let injector_path = PathBuf::from("inject");
    let node_path = std::env::current_exe()
        .map_err(|error| error.to_string())?
        .parent()
        .ok_or_else(|| "无法定位 App 可执行文件目录".to_string())?
        .join(if cfg!(target_os = "windows") {
            "codex-panel-runtime.exe"
        } else {
            "codex-panel-runtime"
        });
    verify_launcher_runtime(&resource_directory, &node_path)?;
    stop_recorded_child(state);
    let codex_profile = state.data_directory.join("codex-profile");
    if !confirm_ordinary_codex_restart(app, state, &codex_app)? {
        return Ok(update_snapshot(app, state, |snapshot| {
            snapshot.phase = "stopped".into();
            snapshot.message = "已取消重新启动 Codex，任务面板未注入。".into();
            snapshot.set_codex_app_path(&codex_app);
            snapshot.open_signal_pid = None;
            snapshot.open_request_pending = false;
        }));
    }
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    state.intentional_stop.store(false, Ordering::SeqCst);
    update_snapshot(app, state, |snapshot| {
        snapshot.phase = "starting".into();
        snapshot.message = "正在启动任务面板服务…".into();
        snapshot.set_codex_app_path(&codex_app);
        snapshot.open_signal_pid = None;
        snapshot.embedded_visible = false;
        snapshot.codex_update_ready = false;
        snapshot.codex_update_available = false;
        snapshot.codex_update_downloading = false;
        snapshot.codex_update_phase.clear();
        snapshot.codex_update_versions.clear();
        snapshot.codex_update_staged_build = None;
        snapshot.thread_tabs_phase = "waiting".into();
        snapshot.thread_tabs_message.clear();
        reset_native_adapters_status(snapshot);
    });

    #[cfg(target_os = "macos")]
    let path_value = format!(
        "{}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        resource_directory.join("bin").display()
    );
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    let path_value = {
        let current_path = std::env::var_os("PATH").unwrap_or_default();
        std::env::join_paths(
            std::iter::once(resource_directory.join("bin"))
                .chain(std::env::split_paths(&current_path)),
        )
        .map_err(|error| error.to_string())?
    };
    let (_panel_listener_fd, panel_port) = panel_listener(state)?;
    #[cfg(target_os = "windows")]
    if let Some(port) = managed_store_port(&codex_app, &codex_profile) {
        *state.codex_port.lock().unwrap() = Some(port);
    }
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let codex_port = codex_port(state)?.to_string();
    let instance_token = Uuid::new_v4().to_string();
    let instance_secret = Uuid::new_v4().to_string();
    let version = state.snapshot.lock().unwrap().version.clone();
    #[cfg(target_os = "macos")]
    let codex_source_profile = home_directory.join("Library/Application Support/Codex");
    #[cfg(target_os = "windows")]
    let codex_source_profile = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .ok_or_else(|| "APPDATA is unavailable".to_string())?
        .join("Codex/web/Codex");
    #[cfg(target_os = "linux")]
    let codex_source_profile = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home_directory.join(".config"))
        .join("Codex");
    let mut command = StdCommand::new(&node_path);
    #[cfg(target_os = "windows")]
    command.creation_flags(CREATE_NO_WINDOW.0);
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    command.arg(&injector_path);
    #[cfg(target_os = "windows")]
    command.arg(&injector_path);
    #[cfg(target_os = "macos")]
    command.args([
        "--launch",
        "--watch",
        "--attach-existing",
        "--port",
        &codex_port,
    ]);
    #[cfg(target_os = "windows")]
    command.args(["--launch", "--watch", "--port", &codex_port]);
    #[cfg(target_os = "linux")]
    command.args(["--launch", "--watch", "--cdp-pipe"]);
    if should_open {
        command.arg("--open");
    }
    if apply_adapters_after_update {
        command.arg("--apply-adapters-after-update");
    }
    command
        .args(["--startup-token", &instance_token, "--app-path"])
        .arg(&codex_app)
        .env_clear()
        .envs(sanitized_process_environment())
        .env("CODEX_PANEL_APP_ROOT", &app_root)
        .env("CODEX_PANEL_DATA_DIR", &state.data_directory)
        .env("CODEX_PANEL_PREFERENCES_FILE", &state.preferences_path)
        .env(
            "CODEX_PANEL_RUNTIME_FILE",
            state.data_directory.join("launcher-runtime.json"),
        )
        .env("CODEX_PANEL_HOST", "127.0.0.1")
        .env("CODEX_PANEL_PORT", panel_port.to_string())
        .env("CODEX_PANEL_INSTANCE_TOKEN", &instance_token)
        .env("CODEX_PANEL_INSTANCE_SECRET", &instance_secret)
        .env("CODEX_PANEL_VERSION", &version)
        .env(
            "CODEX_PANEL_SHARED_SESSION_BACKEND",
            if state.preferences.lock().unwrap().shared_session_backend { "1" } else { "0" },
        )
        .env(
            "CODEX_PANEL_CODEX_PROFILE",
            codex_profile.to_string_lossy().as_ref(),
        )
        .env(
            "CODEX_PANEL_CODEX_SOURCE_PROFILE",
            codex_source_profile.to_string_lossy().as_ref(),
        )
        .env("HOST", "127.0.0.1")
        .env("PATH", path_value)
        .current_dir(&app_root)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "macos")]
    if state.preferences.lock().unwrap().disable_codex_auto_update {
        command.env("CODEX_SPARKLE_ENABLED", "false");
    }
    #[cfg(target_os = "windows")]
    command.stdin(Stdio::piped());
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    unsafe {
        let panel_listener_fd = _panel_listener_fd.unwrap();
        command
            .env("CODEX_PANEL_LISTEN_FD", PANEL_LISTEN_FD.to_string())
            .process_group(0);
        command.pre_exec(move || {
            if libc::dup2(panel_listener_fd, PANEL_LISTEN_FD) < 0 {
                return Err(std::io::Error::last_os_error());
            }
            if libc::fcntl(PANEL_LISTEN_FD, libc::F_SETFD, 0) < 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let pid = child.id();
    #[cfg(target_os = "windows")]
    let child_control = child.stdin.take();
    if let Err(error) = write_pid_record(state, pid, node_path, injector_path) {
        terminate_process_group(pid);
        let _ = child.wait();
        return Err(error);
    }
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    *state.child.lock().unwrap() = Some(pid);
    #[cfg(target_os = "windows")]
    {
        *state.child_control.lock().unwrap() = child_control;
    }
    let snapshot = update_snapshot(app, state, |snapshot| {
        snapshot.child_pid = Some(pid);
    });
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    append_log(
        state,
        &format!(
            "Started launcher child {pid} on Panel {panel_port} with preferred Codex CDP {codex_port}"
        ),
    );
    #[cfg(target_os = "linux")]
    append_log(
        state,
        &format!(
            "Started launcher child {pid} on Panel {panel_port} with a private Codex CDP pipe"
        ),
    );
    if let Some(stdout) = stdout {
        watch_launcher_output(stdout, false, app.clone(), state.clone(), pid, generation);
    }
    if let Some(stderr) = stderr {
        watch_launcher_output(stderr, true, app.clone(), state.clone(), pid, generation);
    }
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    monitor_renderer_readiness(app.clone(), state.clone(), pid, generation);

    let event_app = app.clone();
    let event_state = state.clone();
    thread::spawn(move || {
        let status = child.wait();
        let recovery_token = {
            let mut current_child = event_state.child.lock().unwrap();
            if *current_child != Some(pid) {
                None
            } else {
                let recovery_token = generation + 1;
                if event_state
                    .generation
                    .compare_exchange(
                        generation,
                        recovery_token,
                        Ordering::SeqCst,
                        Ordering::SeqCst,
                    )
                    .is_ok()
                {
                    *current_child = None;
                    Some(recovery_token)
                } else {
                    None
                }
            }
        };
        #[cfg(target_os = "windows")]
        if recovery_token.is_some() {
            let _ = event_state.child_control.lock().unwrap().take();
        }
        let Some(recovery_token) = recovery_token else {
            append_log(
                &event_state,
                &format!("Launcher child {pid} exited: {status:?}"),
            );
            terminate_process_group(pid);
            return;
        };
        let intentional = event_state.intentional_stop.load(Ordering::SeqCst);
        update_snapshot(&event_app, &event_state, |snapshot| {
            if event_state.generation.load(Ordering::SeqCst) == recovery_token
                && snapshot.child_pid == Some(pid)
            {
                snapshot.child_pid = None;
                snapshot.open_signal_pid = None;
                snapshot.embedded_visible = false;
                snapshot.codex_update_ready = false;
                snapshot.codex_update_available = false;
                snapshot.codex_update_downloading = false;
                snapshot.codex_update_phase.clear();
                snapshot.codex_update_versions.clear();
                snapshot.codex_update_staged_build = None;
                snapshot.thread_tabs_phase = "waiting".into();
                snapshot.thread_tabs_message.clear();
                reset_native_adapters_status(snapshot);
                if !intentional {
                    snapshot.phase = "error".into();
                    snapshot.message = "任务面板进程已退出，正在恢复…".into();
                }
            }
        });
        append_log(
            &event_state,
            &format!("Launcher child {pid} exited: {status:?}"),
        );
        terminate_process_group(pid);
        clear_pid_record(&event_state, pid);
        if intentional {
            return;
        }
        let Some(recovery_delay) = next_recovery_delay(&event_state) else {
            append_log(
                &event_state,
                "Launcher recovery stopped after four failures within 60 seconds",
            );
            update_snapshot(&event_app, &event_state, |snapshot| {
                snapshot.phase = "error".into();
                snapshot.message = "任务面板在 60 秒内连续退出，已停止自动恢复。".into();
            });
            return;
        };
        thread::sleep(recovery_delay);
        let (recovery_result, recovery_generation) = {
            let _lifecycle = event_state.lifecycle.lock().unwrap();
            if event_state.generation.load(Ordering::SeqCst) != recovery_token
                || event_state.intentional_stop.load(Ordering::SeqCst)
            {
                return;
            }
            let result = start_launcher_locked(&event_app, &event_state, false, false);
            let generation = event_state.generation.load(Ordering::SeqCst);
            (result, generation)
        };
        if let Err(error) = recovery_result {
            append_log(&event_state, &format!("Launcher recovery failed: {error}"));
            update_snapshot(&event_app, &event_state, |snapshot| {
                if event_state.generation.load(Ordering::SeqCst) == recovery_generation
                    && snapshot.child_pid.is_none()
                {
                    snapshot.phase = "error".into();
                    snapshot.message = error.clone();
                    snapshot.open_signal_pid = None;
                }
            });
            show_error_dialog(
                &event_app,
                "Codex Panel 恢复失败",
                &format!("任务面板进程无法恢复：{error}\n\n请重新打开 App。"),
            );
        }
    });
    Ok(snapshot)
}

fn start_launcher(
    app: &AppHandle,
    state: &Arc<LauncherState>,
    should_open: bool,
) -> Result<LauncherSnapshot, String> {
    let _lifecycle = state.lifecycle.lock().unwrap();
    reset_recovery(state);
    start_launcher_locked(app, state, should_open, false)
}

#[derive(Clone, Copy, PartialEq)]
enum RestartTarget<'a> {
    Service,
    Codex,
    CodexUpdate(Option<&'a str>),
}

#[cfg(target_os = "macos")]
fn check_codex_install_source(status: &RendererStatus, target_build: Option<&str>) -> Result<(), String> {
    // Sparkle 可能在退出时安装不同版本，已有指定版本时需要先保留当前会话。
    if target_build.is_some() && (status.codex_update_native_ready || status.codex_update_native_downloading) {
        return Err("Codex 官方更新与选定版本冲突，尚未退出 Codex。请在 Codex 中处理官方更新后重新检查。".into());
    }
    if !status.ready
        || matches!(status.codex_update_phase.as_str(), "preparing" | "downloading" | "paused" | "verifying")
        || target_build != status.codex_update_staged_build.as_deref()
        || (target_build.is_none() && !status.codex_update_native_ready)
    {
        return Err("Codex 更新状态已变化，请重新检查后再试，尚未退出 Codex".into());
    }
    if status.codex_update_native_downloading {
        return Err("Codex 正在下载更新，请下载完成后重试，尚未退出 Codex".into());
    }
    Ok(())
}

fn restart_launcher(
    app: &AppHandle,
    state: &Arc<LauncherState>,
    target: RestartTarget<'_>,
) -> Result<LauncherSnapshot, String> {
    let installing_codex_update = matches!(target, RestartTarget::CodexUpdate(_));
    if installing_codex_update && !cfg!(target_os = "macos") {
        return Err("通过 Panel 安装 Codex 更新目前仅支持 macOS".into());
    }
    let (result, result_generation) = {
        let _lifecycle = state.lifecycle.lock().unwrap();
        if state.exit.requested.load(Ordering::SeqCst) {
            return Err("Codex Panel 正在退出。".into());
        }
        if state.update_installing.load(Ordering::SeqCst) {
            return Err("正在安装更新，请稍候。".into());
        }
        // 先确认再停止服务；选择“稍后”仍保留 Panel 数据服务和自动重连。
        let home_directory = app.path().home_dir().map_err(|error| error.to_string())?;
        let codex_app = find_codex_app(&home_directory).ok_or_else(missing_codex_app_message)?;
        verify_codex_app(&codex_app)?;
        #[cfg(target_os = "macos")]
        let update_info = if let RestartTarget::CodexUpdate(target_build) = target {
            let status = send_injector_control_request(state, "codex-update-status", None)?;
            if !status.ready {
                return Err("Codex 尚无已下载完成的更新".into());
            }
            check_codex_install_source(&status, target_build)?;
            let staged = if let Some(build) = target_build {
                let update = codex_update::prepare_staged_installation(
                    &state.data_directory, &codex_app, verify_codex_app,
                )?
                .filter(|update| update.build() == build)
                .ok_or("选定的 Codex 更新已变化，请重新检查后再试")?;
                Some(update)
            } else {
                None
            };
            Some((fs::read(codex_app.join("Contents/Info.plist")).map_err(|error| error.to_string())?, staged))
        } else { None };
        let should_open = {
            let snapshot = state.snapshot.lock().unwrap();
            snapshot.phase == "restart_required" || snapshot.open_request_pending
        };
        let codex_pid = if target != RestartTarget::Service {
            let pid = codex_process(&codex_app, &state.data_directory.join("codex-profile"), true)?;
            if installing_codex_update && pid.is_none() {
                return Err("Codex 已退出，请重新连接后检查更新状态".into());
            }
            let confirmed = if installing_codex_update {
                #[cfg(target_os = "macos")]
                {
                    let staged = update_info.as_ref().and_then(|(_, staged)| staged.as_ref());
                    UpdateDialog::confirm_codex_update(
                        app,
                        staged.map(|update| update.version()),
                        staged.is_some_and(|update| update.is_downgrade()),
                    )
                }
                #[cfg(not(target_os = "macos"))]
                { false }
            } else { pid.is_none() || UpdateDialog::confirm_codex_restart(app) };
            if !confirmed {
                return Ok(state.snapshot.lock().unwrap().clone());
            }
            pid
        } else {
            if !confirm_ordinary_codex_restart(app, state, &codex_app)? {
                return Ok(state.snapshot.lock().unwrap().clone());
            }
            None
        };
        #[cfg(target_os = "macos")]
        if let Some((_, staged)) = &update_info {
            // 用户确认期间 Sparkle 可能完成自己的下载，退出前再次核对安装来源。
            let status = send_injector_control_request(state, "codex-update-status", None)?;
            check_codex_install_source(&status, staged.as_ref().map(|update| update.build()))?;
        }
        let restart_reminder = if target != RestartTarget::Service {
            let _guard = state.restart_reminder_guard.lock().unwrap();
            restart_reminder::read(&state.data_directory)?
        } else { None };
        // 先停自动重连，避免退出 Codex 时 injector 抢先重新启动旧配置的进程。
        stop_managed_child_locked(app, state);
        reset_recovery(state);
        let result: Result<LauncherSnapshot, String> = (|| {
            if let Some(pid) = codex_pid {
                append_log(state, &format!("Requesting explicit Codex restart for PID {pid}"));
                // Pipe 模式下 Codex 可能已随 injector 的进程组退出。
                if codex_process(&codex_app, &state.data_directory.join("codex-profile"), true)? == Some(pid) {
                    quit_codex_normally(pid)?;
                }
            }
            #[cfg(target_os = "macos")]
            if let Some((original_info, staged)) = update_info {
                update_snapshot(app, state, |snapshot| {
                    snapshot.phase = "starting".into();
                    snapshot.message = "正在等待 Codex 安装更新，完成后将通过 Panel 启动…".into();
                });
                if let Some(staged) = staged {
                    codex_update::install_staged_update(&staged, &codex_app, verify_codex_app)?;
                } else {
                    codex_update::wait_for_installation(&codex_app, &original_info, Duration::from_secs(120), verify_codex_app)?;
                }
            }
            let snapshot = start_launcher_locked(
                app, state, should_open, installing_codex_update,
            )?;
            if snapshot.child_pid.is_some() {
                if let Some(reminder) = restart_reminder {
                    let _guard = state.restart_reminder_guard.lock().unwrap();
                    restart_reminder::clear_if_unchanged(&state.data_directory, &reminder)
                        .map_err(|error| format!("Codex 重启已发起，但无法清除重启提醒：{error}"))?;
                }
            }
            Ok(snapshot)
        })();
        if result.is_err() {
            state.intentional_stop.store(false, Ordering::SeqCst);
        }
        let generation = state.generation.load(Ordering::SeqCst);
        (result, generation)
    };
    if let Err(error) = &result {
        let error = error.clone();
        update_snapshot(app, state, |snapshot| {
            if state.generation.load(Ordering::SeqCst) == result_generation
                && snapshot.child_pid.is_none()
            {
                snapshot.phase = "error".into();
                snapshot.message = format!("任务面板启动失败：{error}");
                snapshot.open_signal_pid = None;
            }
        });
    }
    result
}

fn open_panel(app: &AppHandle, state: &Arc<LauncherState>) -> Result<(), String> {
    update_snapshot(app, state, |snapshot| {
        snapshot.open_request_pending = true;
    });
    match signal_pending_panel_open(app, state) {
        Ok(()) => Ok(()),
        Err(error)
            if state.child.lock().unwrap().is_some()
                && state.snapshot.lock().unwrap().open_request_pending =>
        {
            append_log(
                state,
                &format!("Panel open request queued after control retry: {error}"),
            );
            Ok(())
        }
        Err(error) => Err(error),
    }
}

#[cfg(target_os = "macos")]
fn codex_process_start(pid: u32) -> Option<(String, u64)> {
    let mut info = std::mem::MaybeUninit::<libc::proc_bsdinfo>::zeroed();
    let size = std::mem::size_of::<libc::proc_bsdinfo>();
    let read = unsafe {
        libc::proc_pidinfo(pid as i32, libc::PROC_PIDTBSDINFO, 0, info.as_mut_ptr().cast(), size as i32)
    };
    if read != size as i32 { return None; }
    let info = unsafe { info.assume_init() };
    let micros = info.pbi_start_tvsec.checked_mul(1_000_000)?.checked_add(info.pbi_start_tvusec)?;
    Some((micros.to_string(), micros / 1_000))
}

#[cfg(target_os = "windows")]
fn codex_process_start(pid: u32) -> Option<(String, u64)> {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let mut creation = FILETIME::default();
    let mut exit = FILETIME::default();
    let mut kernel = FILETIME::default();
    let mut user = FILETIME::default();
    let result = unsafe { GetProcessTimes(process, &mut creation, &mut exit, &mut kernel, &mut user) };
    let _ = unsafe { CloseHandle(process) };
    result.ok()?;
    let ticks = ((creation.dwHighDateTime as u64) << 32) | creation.dwLowDateTime as u64;
    Some((ticks.to_string(), ticks.checked_sub(116_444_736_000_000_000)? / 10_000))
}

#[cfg(target_os = "linux")]
fn codex_process_start(pid: u32) -> Option<(String, u64)> {
    let stat = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let ticks = stat.rsplit_once(')')?.1.split_whitespace().nth(19)?.parse::<u64>().ok()?;
    let ticks_per_second = unsafe { libc::sysconf(libc::_SC_CLK_TCK) };
    if ticks_per_second <= 0 { return None; }
    let boot = fs::read_to_string("/proc/stat").ok()?.lines()
        .find_map(|line| line.strip_prefix("btime ").and_then(|value| value.parse::<u64>().ok()))?;
    let boot_id = fs::read_to_string("/proc/sys/kernel/random/boot_id").ok()?;
    Some((format!("{}:{ticks}", boot_id.trim()), boot.checked_mul(1_000)?.checked_add(ticks.checked_mul(1_000)? / ticks_per_second as u64)?))
}

fn current_codex_process(app: &AppHandle, state: &LauncherState) -> Option<restart_reminder::CodexProcess> {
    let configured_path = state.snapshot.lock().unwrap().app_path.clone();
    let path = configured_path.map(PathBuf::from)
        .or_else(|| app.path().home_dir().ok().and_then(|home| find_codex_app(&home)))?;
    let pid = codex_process(&path, &state.data_directory.join("codex-profile"), true).ok()??;
    let (start, started_at) = codex_process_start(pid)?;
    Some(restart_reminder::CodexProcess { identity: format!("{}:{pid}:{start}", path.display()), started_at })
}

fn mark_codex_restart_required(app: &AppHandle, state: &LauncherState, label: &str) -> Result<(), String> {
    let _guard = state.restart_reminder_guard.lock().unwrap();
    restart_reminder::mark(&state.data_directory, label, current_codex_process(app, state))
}

fn current_ui_state(app: &AppHandle, state: &LauncherState) -> Result<LauncherUiState, String> {
    #[cfg(target_os = "windows")]
    detect_codex_app_for_preferences(app, state);
    let codex_restart_reminder = {
        let _guard = state.restart_reminder_guard.lock().unwrap();
        restart_reminder::pending(&state.data_directory, || current_codex_process(app, state))?
    };
    Ok(LauncherUiState {
        snapshot: state.snapshot.lock().unwrap().clone(),
        preferences: state.preferences.lock().unwrap().clone(),
        autostart: app
            .autolaunch()
            .is_enabled()
            .map_err(|error| error.to_string())?,
        log_path: state.log_path.display().to_string(),
        data_directory: state.data_directory.display().to_string(),
        codex_restart_reminder,
    })
}

#[tauri::command]
fn launcher_ui_state(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<LauncherUiState, String> {
    current_ui_state(&app, &state)
}

#[tauri::command]
async fn start_service(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let should_open = state.preferences.lock().unwrap().auto_open_panel;
        start_launcher(&app, &state, should_open)?;
        current_ui_state(&app, &state)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn stop_service(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        stop_managed_child(&app, &state);
        current_ui_state(&app, &state)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn reconnect_codex(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        restart_launcher(&app, &state, RestartTarget::Service)?;
        current_ui_state(&app, &state)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn retry_thread_tabs(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        send_injector_control_request(&state, "retry-thread-tabs", None)?;
        #[cfg(target_os = "windows")]
        write_windows_control(&state, "retry-thread-tabs")?;
        current_ui_state(&app, &state)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn restart_codex(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        restart_launcher(&app, &state, RestartTarget::Codex)?;
        current_ui_state(&app, &state)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn check_codex_updates(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        {
            let status = send_injector_control_request(&state, "check-codex-updates", None)?;
            update_snapshot(&app, &state, |snapshot| {
                snapshot.codex_update_ready = status.codex_update_ready;
                snapshot.codex_update_available = status.codex_update_available;
                snapshot.codex_update_downloading = status.codex_update_downloading;
                snapshot.codex_update_phase = status.codex_update_phase;
                snapshot.codex_update_message = status.codex_update_message;
                snapshot.codex_update_checking = status.codex_update_checking;
                snapshot.codex_update_versions = status.codex_update_versions;
                snapshot.codex_update_staged_build = status.codex_update_staged_build;
            });
            current_ui_state(&app, &state)
        }
        #[cfg(not(target_os = "macos"))]
        { let _ = (app, state); Err("目前仅支持 macOS Codex 更新检查".into()) }
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn download_codex_update(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    target_build: Option<String>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        {
            let _lifecycle = state.lifecycle.lock().unwrap();
            let status = send_injector_control_request(&state, "download-codex-update", target_build.as_deref())?;
            update_snapshot(&app, &state, |snapshot| {
                snapshot.codex_update_ready = status.codex_update_ready;
                snapshot.codex_update_available = status.codex_update_available;
                snapshot.codex_update_downloading = status.codex_update_downloading;
                snapshot.codex_update_phase = status.codex_update_phase;
                snapshot.codex_update_message = status.codex_update_message;
                snapshot.codex_update_checking = status.codex_update_checking;
                snapshot.codex_update_versions = status.codex_update_versions;
                snapshot.codex_update_staged_build = status.codex_update_staged_build;
            });
            current_ui_state(&app, &state)
        }
        #[cfg(not(target_os = "macos"))]
        { let _ = (app, state, target_build); Err("目前仅支持 macOS Codex 更新下载".into()) }
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn control_codex_update_download(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    action: String,
    target_build: Option<String>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        {
            let command = match action.as_str() {
                "pause" => "pause-codex-update",
                "resume" => "resume-codex-update",
                "cancel" => "cancel-codex-update",
                "discard" => "discard-staged-codex-update",
                _ => return Err("无效的 Codex 下载操作".into()),
            };
            let _lifecycle = state.lifecycle.lock().unwrap();
            let status = send_injector_control_request(&state, command, target_build.as_deref())?;
            update_snapshot(&app, &state, |snapshot| {
                snapshot.codex_update_ready = status.codex_update_ready;
                snapshot.codex_update_available = status.codex_update_available;
                snapshot.codex_update_downloading = status.codex_update_downloading;
                snapshot.codex_update_phase = status.codex_update_phase;
                snapshot.codex_update_message = status.codex_update_message;
                snapshot.codex_update_checking = status.codex_update_checking;
                snapshot.codex_update_versions = status.codex_update_versions;
                snapshot.codex_update_staged_build = status.codex_update_staged_build;
            });
            current_ui_state(&app, &state)
        }
        #[cfg(not(target_os = "macos"))]
        { let _ = (app, state, action, target_build); Err("目前仅支持 macOS Codex 更新下载".into()) }
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn install_codex_update(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    target_build: Option<String>,
) -> Result<LauncherUiState, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        restart_launcher(&app, &state, RestartTarget::CodexUpdate(target_build.as_deref()))?;
        current_ui_state(&app, &state)
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn open_embedded_panel(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<(), String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        if state.child.lock().unwrap().is_some() {
            open_panel(&app, &state)
        } else {
            start_launcher(&app, &state, true).map(|_| ())
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn open_browser_panel(state: State<'_, Arc<LauncherState>>) -> Result<(), String> {
    panel_browser_url(&state).and_then(|url| open_with_system(&url))
}

#[tauri::command]
fn open_codex(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<(), String> {
    let app_path = state
        .snapshot
        .lock()
        .unwrap()
        .app_path
        .clone()
        .map(PathBuf::from)
        .or_else(|| {
            app.path()
                .home_dir()
                .ok()
                .and_then(|home| find_codex_app(&home))
        })
        .ok_or_else(missing_codex_app_message)?;
    open_with_system(&app_path.to_string_lossy())
}

#[tauri::command]
fn workflow_settings_url(state: State<'_, Arc<LauncherState>>) -> Result<String, String> {
    if state.child.lock().unwrap().is_none() {
        return Err("请先启动 Panel 服务，再配置工作流".into());
    }
    let mut url = reqwest::Url::parse(&panel_browser_url(&state)?)
        .map_err(|error| error.to_string())?;
    url.query_pairs_mut()
        .append_pair("view", "workflow-settings")
        .append_pair("language", "zh");
    Ok(url.to_string())
}

#[tauri::command]
fn open_log(state: State<'_, Arc<LauncherState>>) -> Result<(), String> {
    open_with_system(&state.log_path.to_string_lossy())
}

#[tauri::command]
fn reveal_data(state: State<'_, Arc<LauncherState>>) -> Result<(), String> {
    open_with_system(&state.data_directory.to_string_lossy())
}

async fn run_model_configuration(
    app: AppHandle,
    operation: &'static str,
    data_directory: Option<PathBuf>,
    input: Option<serde_json::Value>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let home = app.path().home_dir().map_err(|error| error.to_string())?;
        let codex_app = find_codex_app(&home).ok_or_else(missing_codex_app_message)?;
        verify_codex_app(&codex_app)?;
        let resources = app.path().resource_dir().map_err(|error| error.to_string())?;
        // 模型配置入口与服务启动共用相同的原生可执行文件和路径约束。
        let resources = dunce::simplified(&resources);
        let executable = std::env::current_exe().map_err(|error| error.to_string())?;
        let node = executable.parent().ok_or("无法定位 App 可执行文件目录")?
            .join(if cfg!(target_os = "windows") { "codex-panel-runtime.exe" } else { "codex-panel-runtime" });
        verify_launcher_runtime(&resources, &node)?;
        let mut command = StdCommand::new(node);
        #[cfg(target_os = "windows")]
        command.creation_flags(CREATE_NO_WINDOW.0);
        command.arg("models").env("CODEX_PANEL_APP_ROOT", resources.join("app"))
            .arg(operation)
            .arg(codex_app)
            .env("CODEX_PANEL_PREFERENCES_FILE", &app.state::<Arc<LauncherState>>().preferences_path)
            .current_dir(home)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(directory) = data_directory {
            command.arg(directory);
        }
        let output = if let Some(input) = input {
            let mut child = command.stdin(Stdio::piped()).spawn().map_err(|error| error.to_string())?;
            serde_json::to_writer(child.stdin.take().ok_or("无法写入模型配置")?, &input)
                .map_err(|error| error.to_string())?;
            child.wait_with_output().map_err(|error| error.to_string())?
        } else {
            command.output().map_err(|error| error.to_string())?
        };
        if !output.status.success() {
            return Err(format!("读取或修改 Codex 模型配置失败：{}", String::from_utf8_lossy(&output.stderr).trim()));
        }
        String::from_utf8(output.stdout).map_err(|error| error.to_string())
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn read_model_discovery(app: AppHandle) -> Result<Option<bool>, String> {
    let output = run_model_configuration(app, "read-discovery", None, None).await?;
    serde_json::from_str(output.trim()).map_err(|error| format!("读取 Codex 模型发现配置失败：{error}"))
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct PetAnimationSummary {
    pet_id: String,
    name: String,
    states: Vec<String>,
    has_look_frames: bool,
    builtin_lumi: bool,
    selectable: bool,
    preview: PetAnimationPreview,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct PetAnimationPreview {
    spritesheet_url: String,
    columns: u32,
    rows: u32,
    frame: u32,
    aspect_ratio: f64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct CommunityPet {
    id: String,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    thumbnail_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    preview: Option<PetAnimationPreview>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct CommunityPetPage {
    pets: Vec<CommunityPet>,
    total: u32,
    total_pages: u32,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct PetSelection {
    pet_id: Option<String>,
}

async fn run_pet_animation_command<T: serde::de::DeserializeOwned + Send + 'static>(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    operation: &'static str,
    arguments: Vec<OsString>,
) -> Result<T, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let resources = app.path().resource_dir().map_err(|error| error.to_string())?;
        let resources = dunce::simplified(&resources);
        let executable = std::env::current_exe().map_err(|error| error.to_string())?;
        let runtime = executable.parent().ok_or("无法定位 App 可执行文件目录")?
            .join(if cfg!(target_os = "windows") { "codex-panel-runtime.exe" } else { "codex-panel-runtime" });
        verify_launcher_runtime(resources, &runtime)?;
        let mut command = StdCommand::new(runtime);
        #[cfg(target_os = "windows")]
        command.creation_flags(CREATE_NO_WINDOW.0);
        command.arg("pet-animations").env("CODEX_PANEL_APP_ROOT", resources.join("app"))
            .arg(operation).arg(&state.data_directory).args(arguments)
            .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        // 导入和移除使用同一份本地清单，读取也需避开旧资源清理。
        let _registry = if matches!(operation, "list" | "import" | "remove" | "install-community") {
            Some(state.pet_animation_registry.lock().map_err(|_| "无法锁定宠物清单")?)
        } else {
            None
        };
        let output = command.output().map_err(|error| error.to_string())?;
        if !output.status.success() {
            return Err(format!("宠物动画操作失败：{}", String::from_utf8_lossy(&output.stderr).trim()));
        }
        serde_json::from_slice(&output.stdout).map_err(|error| format!("读取宠物动画结果失败：{error}"))
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn list_pet_animations(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<Vec<PetAnimationSummary>, String> {
    run_pet_animation_command(app, state, "list", vec![]).await
}

#[tauri::command]
async fn list_community_pets(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    source: String,
    query: String,
    page: u32,
) -> Result<CommunityPetPage, String> {
    run_pet_animation_command(
        app, state, "list-community", vec![source.into(), query.into(), page.to_string().into()],
    ).await
}

#[tauri::command]
async fn install_community_pet(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    source: String,
    pet_id: String,
) -> Result<Vec<PetAnimationSummary>, String> {
    run_pet_animation_command(app, state, "install-community", vec![source.into(), pet_id.into()]).await
}

#[tauri::command]
async fn read_pet_selection(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<PetSelection, String> {
    run_pet_animation_command(app, state, "pet-selection", vec![]).await
}

#[tauri::command]
async fn use_builtin_lumi(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<PetSelection, String> {
    run_pet_animation_command(app, state, "use-lumi", vec![]).await
}

#[tauri::command]
async fn cancel_builtin_lumi(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<PetSelection, String> {
    run_pet_animation_command(app, state, "cancel-lumi", vec![]).await
}

#[tauri::command]
async fn use_imported_pet(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    pet_id: String,
) -> Result<PetSelection, String> {
    run_pet_animation_command(app, state, "use-pet", vec![pet_id.into()]).await
}

#[tauri::command]
async fn cancel_imported_pet(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    pet_id: String,
) -> Result<PetSelection, String> {
    run_pet_animation_command(app, state, "cancel-pet", vec![pet_id.into()]).await
}

#[tauri::command]
async fn import_pet_animation(
    app: AppHandle,
    webview: tauri::Webview,
    state: State<'_, Arc<LauncherState>>,
) -> Result<Option<Vec<PetAnimationSummary>>, String> {
    let picker = app.dialog().file().set_title("导入宠物包")
        .add_filter("动画清单", &["json"]).set_parent(&webview.window());
    let selected = tauri::async_runtime::spawn_blocking(move || picker.blocking_pick_file())
        .await.map_err(|error| error.to_string())?;
    let Some(selected) = selected else { return Ok(None) };
    let path = selected.into_path().map_err(|error| error.to_string())?;
    run_pet_animation_command(app, state, "import", vec![path.into_os_string()])
        .await.map(Some)
}

#[tauri::command]
async fn remove_pet_animation(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    pet_id: String,
) -> Result<Vec<PetAnimationSummary>, String> {
    run_pet_animation_command(app, state, "remove", vec![pet_id.into()]).await
}

#[tauri::command]
fn copy_shared_cli_command(state: State<'_, Arc<LauncherState>>) -> Result<String, String> {
    if !state.preferences.lock().unwrap().shared_session_backend {
        return Err("请先开启 App 与 CLI 共享会话。".into());
    }
    shared_cli::command(
        &std::env::current_exe().map_err(|error| error.to_string())?,
        &state.data_directory.join("shared-session.json"),
    )
}

#[tauri::command]
async fn set_launcher_preference(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    key: String,
    enabled: bool,
    update_model_discovery: Option<bool>,
) -> Result<LauncherPreferences, String> {
    if !matches!(key.as_str(), "autoConnectCodex" | "autoOpenPanel" | "autoDownloadUpdates" | "hideUsageBanner" | "showThreadUsage" | "threadUsageAboveComposer" | "usageDotMatrix" | "customProviderQuotaFix" | "customProviderUltrafast" | "showCustomProviderDot" | "disableCodexAutoUpdate" | "disableCodexAutoUpdateCheck" | "sharedSessionBackend" | "defaultProjectlessChat" | "showForceReloadSkills" | "petSounds") {
        return Err("未知的偏好设置".to_string());
    }
    #[cfg(target_os = "windows")]
    if key == "customProviderUltrafast" {
        detect_codex_app_for_preferences(&app, &state);
        if let Some(reason) = state.snapshot.lock().unwrap().ultrafast_unavailable_reason {
            return Err(reason.into());
        }
    }
    if update_model_discovery == Some(true) {
        if key != "customProviderUltrafast" {
            return Err("仅 Ultrafast 开关可修改模型发现配置".into());
        }
        run_model_configuration(app.clone(), if enabled { "enable-discovery" } else { "remove-discovery" }, None, None).await?;
    }
    #[cfg(target_os = "macos")]
    if matches!(key.as_str(), "disableCodexAutoUpdate" | "disableCodexAutoUpdateCheck") {
        use codex_update::AutomaticUpdatePreference::{Checks, Installation};

        let (preference, label) = if key == "disableCodexAutoUpdateCheck" {
            (Checks, "Codex 自动检查更新")
        } else {
            (Installation, "Codex 自动更新")
        };
        let preferences = {
            let mut preferences = state.preferences.lock().unwrap();
            codex_update::set_automatic_update_blocked(
                &state.preferences_path,
                &mut preferences,
                codex_update::CODEX_PREFERENCES_DOMAIN,
                preference,
                enabled,
            )?;
            preferences.clone()
        };
        if let Err(error) = mark_codex_restart_required(&app, &state, label) {
            append_log(&state, &format!("无法保存 {label} 的重启提醒。{error}"));
        }
        return Ok(preferences);
    }
    let preferences = update_preferences(&state, |preferences| match key.as_str() {
        "autoConnectCodex" => preferences.auto_connect_codex = enabled,
        "autoOpenPanel" => preferences.auto_open_panel = enabled,
        "autoDownloadUpdates" => preferences.auto_download_updates = enabled,
        "hideUsageBanner" => preferences.hide_usage_banner = enabled,
        "showThreadUsage" => preferences.show_thread_usage = enabled,
        "threadUsageAboveComposer" => preferences.thread_usage_above_composer = enabled,
        "usageDotMatrix" => preferences.usage_dot_matrix = enabled,
        "customProviderQuotaFix" => preferences.custom_provider_quota_fix = enabled,
        "customProviderUltrafast" => preferences.custom_provider_ultrafast = enabled,
        "showCustomProviderDot" => preferences.show_custom_provider_dot = enabled,
        "disableCodexAutoUpdate" => preferences.disable_codex_auto_update = enabled,
        "disableCodexAutoUpdateCheck" => preferences.disable_codex_auto_update_check = enabled,
        "sharedSessionBackend" => preferences.shared_session_backend = enabled,
        "defaultProjectlessChat" => preferences.default_projectless_chat = enabled,
        "showForceReloadSkills" => preferences.show_force_reload_skills = enabled,
        "petSounds" => preferences.pet_sounds = enabled,
        _ => unreachable!(),
    })?;
    if key == "customProviderUltrafast" {
        mark_codex_restart_required(&app, &state, "Ultrafast")?;
    }
    if key == "disableCodexAutoUpdate" {
        mark_codex_restart_required(&app, &state, "Codex 自动更新")?;
    }
    Ok(preferences)
}

#[tauri::command]
fn set_usage_animation_speeds(
    state: State<'_, Arc<LauncherState>>,
    minimum: f64,
    maximum: f64,
) -> Result<LauncherPreferences, String> {
    if !minimum.is_finite() || !maximum.is_finite() || minimum <= 0.0 || maximum < minimum {
        return Err("最低速度须大于 0，最高速度须不小于最低速度。".into());
    }
    update_preferences(&state, |preferences| {
        preferences.usage_animation_min_speed = minimum;
        preferences.usage_animation_max_speed = maximum;
    })
}

#[tauri::command]
fn set_usage_animation_mode(
    state: State<'_, Arc<LauncherState>>,
    mode: String,
) -> Result<LauncherPreferences, String> {
    let mode = match mode.as_str() {
        "smooth" => UsageAnimationMode::Smooth,
        "morph" => UsageAnimationMode::Morph,
        _ => return Err("未知的数字动画效果".into()),
    };
    update_preferences(&state, |preferences| {
        preferences.usage_animation_mode = mode;
    })
}

#[tauri::command]
fn set_native_settings_mode(
    state: State<'_, Arc<LauncherState>>,
    mode: NativeSettingsMode,
) -> Result<LauncherPreferences, String> {
    update_preferences(&state, |preferences| preferences.native_settings_mode = mode)
}

#[tauri::command]
fn set_native_sidebar_layout(
    state: State<'_, Arc<LauncherState>>,
    layout: NativeSidebarLayout,
) -> Result<LauncherPreferences, String> {
    update_preferences(&state, |preferences| preferences.native_sidebar_layout = layout)
}

#[tauri::command]
fn set_native_summary_layout(
    state: State<'_, Arc<LauncherState>>,
    layout: NativeSummaryLayout,
) -> Result<LauncherPreferences, String> {
    update_preferences(&state, |preferences| preferences.native_summary_layout = layout)
}

#[tauri::command]
fn set_terminal_layout(
    state: State<'_, Arc<LauncherState>>,
    layout: TerminalLayout,
) -> Result<LauncherPreferences, String> {
    update_preferences(&state, |preferences| preferences.terminal_layout = layout)
}

#[tauri::command]
async fn read_model_context_settings(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<serde_json::Value, String> {
    let output = run_model_configuration(app, "read-contexts", Some(state.data_directory.clone()), None).await?;
    serde_json::from_str(output.trim()).map_err(|error| error.to_string())
}

#[tauri::command]
async fn refresh_model_catalog(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<serde_json::Value, String> {
    let output = run_model_configuration(app.clone(), "refresh-catalog", Some(state.data_directory.clone()), None).await?;
    let result: serde_json::Value = serde_json::from_str(output.trim()).map_err(|error| error.to_string())?;
    if result.get("catalogChanged").and_then(serde_json::Value::as_bool) == Some(true) {
        mark_codex_restart_required(&app, &state, "模型目录")?;
    }
    Ok(result)
}

#[tauri::command]
async fn set_model_context_windows(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
    context_windows: serde_json::Value,
    auto_compact_token_limits: serde_json::Value,
    multi_agent_reasoning_efforts: serde_json::Value,
    default_subagent_model: Option<String>,
    agent_models: Option<serde_json::Value>,
    default_subagent_reasoning_effort: Option<String>,
    agent_reasoning_efforts: Option<serde_json::Value>,
    selected_models: Option<Vec<String>>,
    recommended_model_tiers: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let mut input = serde_json::json!({ "contextWindows": context_windows, "autoCompactTokenLimits": auto_compact_token_limits, "multiAgentReasoningEfforts": multi_agent_reasoning_efforts });
    if let Some(model) = default_subagent_model {
        input["defaultSubagentModel"] = serde_json::json!(model);
    }
    if let Some(models) = agent_models {
        input["agentModels"] = models;
    }
    if let Some(effort) = default_subagent_reasoning_effort {
        input["defaultSubagentReasoningEffort"] = serde_json::json!(effort);
    }
    if let Some(efforts) = agent_reasoning_efforts {
        input["agentReasoningEfforts"] = efforts;
    }
    if let Some(models) = selected_models {
        input["selectedModels"] = serde_json::json!(models);
    }
    if let Some(tiers) = recommended_model_tiers {
        input["recommendedModelTiers"] = tiers;
    }
    let output = run_model_configuration(app.clone(), "write-contexts", Some(state.data_directory.clone()), Some(input)).await?;
    let result = serde_json::from_str(output.trim()).map_err(|error| error.to_string())?;
    mark_codex_restart_required(&app, &state, "模型上下文")?;
    Ok(result)
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable()
    } else {
        manager.disable()
    }
    .map_err(|error| error.to_string())?;
    manager.is_enabled().map_err(|error| error.to_string())
}

#[tauri::command]
async fn check_for_updates(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<(), String> {
    let state = Arc::clone(state.inner());
    offer_update(&app, &state, false, false).await
}

#[tauri::command]
async fn github_auth_status(state: State<'_, Arc<LauncherState>>) -> Result<github_auth::AuthStatus, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || state.github_auth.status())
        .await.map_err(|_| "无法读取 GitHub 登录状态。".to_string())?
}

#[tauri::command]
async fn github_auth_start(state: State<'_, Arc<LauncherState>>) -> Result<github_auth::DeviceLogin, String> {
    state.github_auth.start().await
}

#[tauri::command]
async fn github_auth_poll(state: State<'_, Arc<LauncherState>>) -> Result<github_auth::LoginResult, String> {
    let result = state.github_auth.poll().await?;
    if result.status == "connected" {
        clear_release_check_cache(&state)?;
    }
    Ok(result)
}

#[tauri::command]
fn github_auth_cancel(state: State<'_, Arc<LauncherState>>) {
    state.github_auth.cancel();
}

#[tauri::command]
fn github_auth_open() -> Result<(), String> {
    open_with_system("https://github.com/login/device")
}

#[tauri::command]
async fn github_auth_logout(state: State<'_, Arc<LauncherState>>) -> Result<github_auth::AuthStatus, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        state.github_auth.logout()?;
        clear_release_check_cache(&state)?;
        Ok(github_auth::AuthStatus { login: None, enabled: false })
    }).await.map_err(|_| "无法退出 GitHub 登录。".to_string())?
}

fn clear_release_check_cache(state: &LauncherState) -> Result<(), String> {
    let mut generation = state.github_update_generation.lock().unwrap();
    *generation = generation.wrapping_add(1);
    match fs::remove_file(state.data_directory.join("update-check.json")) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("GitHub 登录状态已改变，但未能清除旧更新缓存，请手动检查更新。".into()),
    }
}

#[tauri::command]
fn open_available_release(state: State<'_, Arc<LauncherState>>) -> Result<(), String> {
    let url = state
        .snapshot
        .lock()
        .unwrap()
        .update_url
        .clone()
        .ok_or_else(|| "当前没有可打开的更新版本".to_string())?;
    open_with_system(&url)
}

fn updater_endpoint(tag: &str) -> Result<reqwest::Url, String> {
    if !PanelVersion::is_release_tag(tag) {
        return Err("更新版本不是有效的 Fork 版本。".into());
    }
    format!("https://github.com/shay-wong/codex-panel/releases/download/{tag}/latest.json")
        .parse()
        .map_err(|error| format!("更新地址无效：{error}"))
}

fn trusted_update_asset(url: &reqwest::Url, tag: &str) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some("github.com")
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
        && url.path().starts_with(&format!("/shay-wong/codex-panel/releases/download/{tag}/"))
}

async fn prepare_update(
    app: &AppHandle,
    state: &Arc<LauncherState>,
    tag: &str,
) -> Result<(), String> {
    let public_key = option_env!("CODEX_PANEL_UPDATER_PUBLIC_KEY")
        .filter(|key| !key.trim().is_empty())
        .unwrap_or(FORK_UPDATER_PUBLIC_KEY);
    let current_version = state.snapshot.lock().unwrap().version.clone();
    let current = PanelVersion::parse(&current_version)
        .ok_or("当前版本无效，无法安全检查更新。")?;
    if PanelVersion::parse(tag).is_none_or(|candidate| candidate <= current) {
        return Err("该版本不高于当前版本，请重新检查更新。".into());
    }
    if state.prepared_update.lock().unwrap().as_ref()
        .is_some_and(|(update, _)| update.version == tag.trim_start_matches('v'))
    {
        update_snapshot(app, state, |snapshot| {
            snapshot.update_ready = true;
            snapshot.update_message = format!("{tag} 已下载并通过签名验证，等待安装。");
        });
        return Ok(());
    }
    state.prepared_update.lock().unwrap().take();
    let expected_version = tag.trim_start_matches('v').to_string();
    let update = app.updater_builder()
        .pubkey(public_key)
        .configure_client(|client| client
            .connect_timeout(Duration::from_secs(30))
            .timeout(Duration::from_secs(600))
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                let url = attempt.url();
                if attempt.previous().len() >= 10
                    || url.scheme() != "https"
                    || !url.username().is_empty()
                    || url.password().is_some()
                    || url.port().is_some()
                    || !matches!(url.host_str(), Some(
                        "github.com" | "release-assets.githubusercontent.com" | "objects.githubusercontent.com"
                    ))
                {
                    attempt.error("更新重定向地址不受信任")
                } else {
                    attempt.follow()
                }
            })))
        .endpoints(vec![updater_endpoint(tag)?])
        .map_err(|error| error.to_string())?
        .version_comparator(move |_, release| release.version.to_string() == expected_version)
        .build()
        .map_err(|error| error.to_string())?
        .check().await
        .map_err(|error| error.to_string())?
        .ok_or("更新清单与所选 Fork 版本不一致。")?;
    if !trusted_update_asset(&update.download_url, tag) {
        return Err("更新下载地址不属于所选 Fork Release。".into());
    }
    update_snapshot(app, state, |snapshot| {
        snapshot.update_message = format!("正在下载 {tag}…");
    });
    let mut downloaded = 0_u64;
    let mut displayed_progress = None;
    let bytes = update.download(
        |chunk_length, content_length| {
            downloaded = downloaded.saturating_add(chunk_length as u64);
            let progress = content_length.filter(|total| *total > 0)
                .map(|total| downloaded.saturating_mul(100).saturating_div(total).min(100));
            if progress != displayed_progress {
                displayed_progress = progress;
                update_snapshot(app, state, |snapshot| {
                    snapshot.update_message = format!("正在下载 {tag} · {}%", progress.unwrap_or(0));
                });
            }
        },
        || { update_snapshot(app, state, |snapshot| {
            snapshot.update_message = "正在验证更新签名…".into();
        }); },
    ).await.map_err(|error| error.to_string())?;
    *state.prepared_update.lock().unwrap() = Some((update, bytes));
    update_snapshot(app, state, |snapshot| {
        snapshot.update_message = format!("{tag} 已下载并通过签名验证，等待安装。");
        snapshot.update_ready = true;
    });
    Ok(())
}

#[tauri::command]
async fn download_available_update(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<(), String> {
    let state = Arc::clone(state.inner());
    if state.update_flow_in_progress
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err()
    {
        return Err("更新正在准备中，请稍候。".into());
    }
    let url = state.snapshot.lock().unwrap().update_url.clone();
    let tag = url.as_deref().and_then(|url| {
        let tag = url.rsplit('/').next()?;
        (PanelVersion::is_release_tag(tag) && trusted_release_url(url, tag)).then_some(tag)
    });
    let result = match tag {
        Some(tag) => {
            let result = prepare_update(&app, &state, tag).await;
            if let Err(error) = &result {
                append_log(&state, &format!("Update preparation failed: {error}"));
                update_snapshot(&app, &state, |snapshot| {
                    snapshot.update_message = format!("更新下载失败：{error}");
                });
            }
            result
        }
        None => Err("当前没有已检查的更新版本，请先检查更新。".into()),
    };
    state.update_flow_in_progress.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
async fn install_available_update(
    app: AppHandle,
    state: State<'_, Arc<LauncherState>>,
) -> Result<(), String> {
    let state = Arc::clone(state.inner());
    if state.update_flow_in_progress
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err()
    {
        return Err("更新正在准备中，请稍候。".into());
    }
    let result = confirm_prepared_update(&app, &state).await;
    state.update_flow_in_progress.store(false, Ordering::SeqCst);
    result
}

async fn confirm_prepared_update(app: &AppHandle, state: &Arc<LauncherState>) -> Result<(), String> {
    let app = app.clone();
    let state = Arc::clone(state);
    tauri::async_runtime::spawn_blocking(move || install_prepared_update(&app, &state))
        .await
        .map_err(|error| error.to_string())?
}

fn install_prepared_update(app: &AppHandle, state: &Arc<LauncherState>) -> Result<(), String> {
    let prepared = state.prepared_update.lock().unwrap().take();
    let Some((update, bytes)) = prepared else {
        return Err("更新尚未完成下载和签名验证，请先检查更新。".into());
    };
    let Some(dialog) = UpdateDialog::prompt(app, &update.version) else {
        *state.prepared_update.lock().unwrap() = Some((update, bytes));
        return Ok(());
    };
    let lifecycle = state.lifecycle.lock().unwrap();
    if !state.exit.begin_update(&state.update_installing) {
        dialog.close();
        *state.prepared_update.lock().unwrap() = Some((update, bytes));
        return Err("Codex Panel 正在退出。".into());
    }
    let was_running = state.child.lock().unwrap().is_some();
    update_snapshot(app, state, |snapshot| {
        snapshot.update_ready = false;
        snapshot.update_message = "正在安装更新…".into();
    });
    dialog.show_installing("正在安装更新…");
    stop_managed_child_locked(app, state);
    drop(lifecycle);
    if let Err(error) = update.install(&bytes) {
        dialog.close();
        let _lifecycle = state.lifecycle.lock().unwrap();
        state.update_installing.store(false, Ordering::SeqCst);
        let recovery = if was_running {
            start_launcher_locked(app, state, false, false).err()
        } else {
            None
        };
        *state.prepared_update.lock().unwrap() = Some((update, bytes));
        let message = match recovery {
            Some(recovery) => format!("更新安装失败：{error}；服务恢复失败：{recovery}"),
            None => format!("更新安装失败：{error}"),
        };
        update_snapshot(app, state, |snapshot| {
            snapshot.update_ready = true;
            snapshot.update_message = message.clone();
        });
        append_log(state, &message);
        return Err(message);
    }
    update_snapshot(app, state, |snapshot| { snapshot.update_message = "正在重启…".into(); });
    app.restart()
}

async fn offer_update(
    app: &AppHandle,
    state: &Arc<LauncherState>,
    show_result: bool,
    use_cache: bool,
) -> Result<(), String> {
    if state
        .update_flow_in_progress
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("更新检查正在进行中，请稍候。".into());
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let cache_path = state.data_directory.join("update-check.json");
    let version = state.snapshot.lock().unwrap().version.clone();
    let (github_generation, cached) = {
        let generation = state.github_update_generation.lock().unwrap();
        (*generation, release_check_for_request(&cache_path, now, &version, use_cache))
    };
    if cached.is_none() {
        update_snapshot(app, state, |snapshot| {
            snapshot.update_message = "正在检查更新…".into();
            snapshot.update_available = false;
            snapshot.update_ready = false;
            snapshot.update_url = None;
            snapshot.update_notes = None;
        });
    }
    let used_cache = cached.is_some();
    let check_result = match cached {
        Some(result) => result,
        None => {
            let result = match state.github_auth.access_token().await {
                Ok(token) => check_fork_release(&version, token.as_deref()).await,
                Err(error) => Err(ReleaseCheckFailure::Message(error)),
            };
            let generation = state.github_update_generation.lock().unwrap();
            if *generation != github_generation {
                Err(ReleaseCheckFailure::Message("GitHub 登录状态已改变，请重新检查更新。".into()))
            } else {
                if let Err(error) = write_release_check_cache(&cache_path, &version, now, &result) {
                    append_log(state, &format!("Update cache write failed: {error}"));
                }
                result
            }
        }
    };
    let result = match check_result {
        Ok(ReleaseCheckResult::None) => {
            update_snapshot(app, state, |snapshot| {
                snapshot.update_message = "Fork 暂无已发布版本。".into();
                snapshot.update_available = false;
                snapshot.update_ready = false;
                snapshot.update_url = None;
                snapshot.update_notes = None;
            });
            if show_result {
                show_message_dialog(app, "Codex Panel 更新", "Fork 暂无已发布版本。", MessageDialogKind::Info);
            }
            Ok(())
        }
        Ok(ReleaseCheckResult::Current) => {
            update_snapshot(app, state, |snapshot| {
                snapshot.update_message = "当前已是最新版本。".into();
                snapshot.update_available = false;
                snapshot.update_ready = false;
                snapshot.update_url = None;
                snapshot.update_notes = None;
            });
            if show_result {
                show_message_dialog(app, "Codex Panel 更新", "当前已是最新版本。", MessageDialogKind::Info);
            }
            Ok(())
        }
        Ok(ReleaseCheckResult::Available { version, url, notes }) => {
            append_log(state, &format!("Fork release {version} is available"));
            let auto_download = state.preferences.lock().unwrap().auto_download_updates;
            let prepared = state.prepared_update.lock().unwrap().as_ref()
                .is_some_and(|(update, _)| update.version == version.trim_start_matches('v'));
            update_snapshot(app, state, |snapshot| {
                snapshot.update_available = true;
                snapshot.update_message = if prepared {
                    format!("{version} 已下载并通过签名验证，等待安装。")
                } else if auto_download {
                    format!("发现新版本 {version}，正在准备更新…")
                } else {
                    format!("发现新版本 {version}，等待手动下载。")
                };
                snapshot.update_ready = prepared;
                snapshot.update_url = Some(url.clone());
                snapshot.update_notes = notes.clone();
            });
            if show_result {
                let _ = show_main_window(app);
            }
            if !auto_download {
                state.update_flow_in_progress.store(false, Ordering::SeqCst);
                return Ok(());
            }
            let result = match prepare_update(app, state, &version).await {
                Err(error) => {
                    append_log(state, &format!("Update preparation failed: {error}"));
                    update_snapshot(app, state, |snapshot| {
                        snapshot.update_message = format!("发现新版本 {version}。{error}");
                        snapshot.update_ready = false;
                    });
                    Err(error)
                }
                Ok(()) if show_result => confirm_prepared_update(app, state).await,
                Ok(()) => Ok(()),
            };
            state.update_flow_in_progress.store(false, Ordering::SeqCst);
            return result;
        }
        Err(error) => {
            let error = error.message(now, used_cache);
            append_log(state, &format!("Update check failed: {error}"));
            update_snapshot(app, state, |snapshot| {
                snapshot.update_message = format!("更新检查失败：{error}");
                snapshot.update_available = false;
                snapshot.update_ready = false;
                snapshot.update_url = None;
                snapshot.update_notes = None;
            });
            if show_result {
                show_error_dialog(
                    app,
                    "Codex Panel 更新检查失败",
                    &format!("无法检查更新。\n\n{error}"),
                );
            }
            Err(error)
        }
    };
    state.update_flow_in_progress.store(false, Ordering::SeqCst);
    result
}

fn main() {
    if let Some(code) = shared_cli::run_if_requested() {
        std::process::exit(code);
    }
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.invoke_system(include_str!("macos_ipc.js"));
    let app = builder
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(dream_skin_site::SiteState::default())
        .register_asynchronous_uri_scheme_protocol("dreamskin-preview", dream_skin::dream_skin_preview)
        .invoke_handler(tauri::generate_handler![
            launcher_ui_state,
            start_service,
            stop_service,
            reconnect_codex,
            restart_codex,
            install_codex_update,
            check_codex_updates,
            download_codex_update,
            control_codex_update_download,
            retry_thread_tabs,
            open_embedded_panel,
            open_browser_panel,
            open_codex,
            workflow_settings_url,
            open_log,
            reveal_data,
            read_model_discovery,
            list_pet_animations,
            list_community_pets,
            install_community_pet,
            read_pet_selection,
            use_builtin_lumi,
            cancel_builtin_lumi,
            use_imported_pet,
            cancel_imported_pet,
            import_pet_animation,
            remove_pet_animation,
            dream_skin::dream_skin_state,
            dream_skin::import::dream_skin_prepare_import,
            dream_skin::import::dream_skin_import_art_chunk,
            dream_skin::import::dream_skin_commit_import,
            dream_skin::import::dream_skin_cancel_import,
            dream_skin::dream_skin_action,
            dream_skin_site::show_dream_skin_site,
            dream_skin_site::hide_dream_skin_site,
            dream_skin_community::dream_skin_community_metadata,
            dream_skin_community::dream_skin_community_package,
            read_model_context_settings,
            refresh_model_catalog,
            set_model_context_windows,
            set_launcher_preference,
            copy_shared_cli_command,
            set_usage_animation_speeds,
            set_usage_animation_mode,
            set_native_settings_mode,
            set_native_sidebar_layout,
            set_native_summary_layout,
            set_terminal_layout,
            set_autostart,
            check_for_updates,
            github_auth_status,
            github_auth_start,
            github_auth_poll,
            github_auth_cancel,
            github_auth_open,
            github_auth_logout,
            open_available_release,
            download_available_update,
            install_available_update,
        ])
        .on_webview_event(|webview, event| {
            if let WebviewEvent::DragDrop(event) = event {
                dream_skin::drop::emit_file_drag(webview, event);
            }
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                match event {
                    WindowEvent::Resized(_) => {
                        if let Some(state) = window.try_state::<Arc<LauncherState>>() {
                            schedule_window_size_save(state.inner(), window);
                        }
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        if let Some(state) = window.try_state::<Arc<LauncherState>>() {
                            let state = Arc::clone(state.inner());
                            state.window_size_save_at.lock().unwrap().take();
                            remember_window_size(&state, window);
                            tauri::async_runtime::spawn_blocking(move || save_window_size(&state));
                        }
                        let _ = window.hide();
                    }
                    #[cfg(target_os = "macos")]
                    WindowEvent::ThemeChanged(theme) => {
                        let _ = set_application_icon(*theme);
                    }
                    _ => {}
                }
            }
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                let exit_app = app.handle().clone();
                macos_exit::install(move || exit_app.exit(0)).map_err(std::io::Error::other)?;
                app.set_activation_policy(ActivationPolicy::Regular);
                if let Some(window) = app.get_window("main") {
                    if let Ok(theme) = window.theme() {
                        let _ = set_application_icon(theme);
                    }
                }
            }
            let home_directory = app.path().home_dir()?;
            #[cfg(target_os = "macos")]
            let support_root = home_directory.join("Library/Application Support/Codex Panel");
            #[cfg(target_os = "macos")]
            let log_path = home_directory.join("Library/Logs/Codex Panel.log");
            #[cfg(target_os = "windows")]
            let support_root = std::env::var_os("LOCALAPPDATA")
                .map(PathBuf::from)
                .ok_or_else(|| std::io::Error::other("LOCALAPPDATA is unavailable"))?
                .join("Codex Panel");
            #[cfg(target_os = "windows")]
            let log_path = support_root.join("Logs/codex-panel-launcher.log");
            #[cfg(target_os = "linux")]
            let support_root = std::env::var_os("XDG_DATA_HOME")
                .filter(|value| !value.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| home_directory.join(".local/share"))
                .join("Codex Panel");
            #[cfg(target_os = "linux")]
            let log_path = std::env::var_os("XDG_STATE_HOME")
                .filter(|value| !value.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| home_directory.join(".local/state"))
                .join("Codex Panel/codex-panel-launcher.log");
            let data_directory = support_root.join("data");
            let preferences_path = support_root.join("preferences.json");
            let preferences = read_preferences(&preferences_path).map_err(std::io::Error::other)?;
            fs::create_dir_all(&data_directory)?;
            if let Some(parent) = log_path.parent() {
                fs::create_dir_all(parent)?;
            }
            let Some(instance_lock) = acquire_instance_lock(&support_root.join("launcher.lock"))?
            else {
                app.handle().exit(0);
                return Ok(());
            };
            dream_skin::import::discard_interrupted_import(&data_directory);
            let version = app.package_info().version.to_string();
            let state = Arc::new(LauncherState::new(
                data_directory,
                log_path,
                preferences_path,
                preferences.clone(),
                version.clone(),
                instance_lock,
            ));
            app.manage(state.clone());
            #[cfg(target_os = "macos")]
            apply_saved_codex_update_preferences(&state);
            if let (Some(window), Some(size)) = (app.get_window("main"), preferences.window_size.filter(|size| size.valid())) {
                window.set_size(tauri::LogicalSize::new(size.width, size.height))?;
            }

            let build = BUILD_NUMBER.map(|number| format!(" build={number}")).unwrap_or_default();
            menu_diagnostics::log(&state.log_path, &format!("startup version={version}{build} os={} arch={}", std::env::consts::OS, std::env::consts::ARCH));
            #[cfg(target_os = "macos")]
            menu_diagnostics::install(&state.log_path);

            let app_info = MenuItem::with_id(
                app,
                "app-info",
                format!("{} - {version}", app.package_info().name),
                false,
                None::<&str>,
            )?;
            let launcher_status = MenuItem::with_id(
                app,
                "launcher-status",
                "运行状态：启动中",
                false,
                None::<&str>,
            )?;
            *state.status_menu.lock().unwrap() = Some(launcher_status.clone());
            let show_window =
                MenuItem::with_id(app, "show-window", "打开管理窗口", true, None::<&str>)?;
            let open_panel_item =
                MenuItem::with_id(app, "open-panel", "打开内嵌 Panel", true, None::<&str>)?;
            let open_browser =
                MenuItem::with_id(app, "open-browser", "在浏览器中打开", false, None::<&str>)?;
            let service_control =
                MenuItem::with_id(app, "service-control", "启动服务", true, None::<&str>)?;
            let check_update =
                MenuItem::with_id(app, "check-update", "检查更新", true, None::<&str>)?;
            let restart_service =
                MenuItem::with_id(app, "restart-service", "重启服务", false, None::<&str>)?;
            let open_log = MenuItem::with_id(app, "open-log", "打开运行日志", true, None::<&str>)?;
            let reveal_data =
                MenuItem::with_id(app, "reveal-data", "打开数据目录", true, None::<&str>)?;
            let auto_connect = CheckMenuItem::with_id(
                app,
                "auto-connect",
                "启动时连接 Codex",
                true,
                preferences.auto_connect_codex,
                None::<&str>,
            )?;
            let auto_open = CheckMenuItem::with_id(
                app,
                "auto-open",
                "连接后自动打开 Panel",
                true,
                preferences.auto_open_panel,
                None::<&str>,
            )?;
            let autostart_enabled = app.autolaunch().is_enabled()?;
            let autostart = CheckMenuItem::with_id(
                app,
                "autostart",
                "开机自启动",
                true,
                autostart_enabled,
                None::<&str>,
            )?;
            *state.service_control_menu.lock().unwrap() = Some(service_control.clone());
            *state.restart_service_menu.lock().unwrap() = Some(restart_service.clone());
            *state.open_browser_menu.lock().unwrap() = Some(open_browser.clone());
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let separator_one = PredefinedMenuItem::separator(app)?;
            let separator_two = PredefinedMenuItem::separator(app)?;
            let separator_three = PredefinedMenuItem::separator(app)?;
            let tray_menu = Menu::with_items(
                app,
                &[
                    &app_info,
                    &launcher_status,
                    &separator_one,
                    &show_window,
                    &open_panel_item,
                    &open_browser,
                    &service_control,
                    &restart_service,
                    &open_log,
                    &reveal_data,
                    &separator_two,
                    &auto_connect,
                    &auto_open,
                    &autostart,
                    &check_update,
                    &separator_three,
                    &quit,
                ],
            )?;
            let autostart_menu = autostart.clone();
            let auto_connect_menu = auto_connect.clone();
            let auto_open_menu = auto_open.clone();
            let autostart_confirmed = Arc::new(AtomicBool::new(autostart_enabled));
            TrayIconBuilder::new()
                .icon(tauri::include_image!("icons/tray-codex.png"))
                .icon_as_template(true)
                .tooltip("Codex Panel")
                .menu(&tray_menu)
                .on_menu_event(move |app, event| {
                    let _diagnostic = app.try_state::<Arc<LauncherState>>().map(|state| {
                        menu_diagnostics::Span::new(&state.log_path, format!("action id={}", event.id().as_ref()))
                    });
                    match event.id().as_ref() {
                    "show-window" => {
                        if let Err(error) = show_main_window(app) {
                            show_error_dialog(app, "Codex Panel 打开失败", &error);
                        }
                    }
                    "check-update" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        let state = Arc::clone(state.inner());
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _diagnostic = menu_diagnostics::Span::new(&state.log_path, "worker id=check-update");
                            let _ = offer_update(&app, &state, true, false).await;
                        });
                    }
                    "open-panel" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        let state = Arc::clone(state.inner());
                        let app = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _diagnostic = menu_diagnostics::Span::new(&state.log_path, "worker id=open-panel");
                            let running = state.child.lock().unwrap().is_some();
                            let result = if running {
                                open_panel(&app, &state)
                            } else {
                                start_launcher(&app, &state, true).map(|_| ())
                            };
                            if let Err(error) = result {
                                append_log(&state, &format!("Launcher menu open failed: {error}"));
                                show_error_dialog(
                                    &app,
                                    "Codex Panel 打开失败",
                                    &format!("{error}\n\n请确认 Codex 正在运行。"),
                                );
                            }
                        });
                    }
                    "open-browser" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        match panel_browser_url(&state).and_then(|url| open_with_system(&url)) {
                            Ok(()) => {}
                            Err(error) => show_error_dialog(
                                app,
                                "Codex Panel 打开失败",
                                &format!("{error}\n\n请先启动 Panel 服务。"),
                            ),
                        }
                    }
                    "service-control" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        let state = Arc::clone(state.inner());
                        let app = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _diagnostic = menu_diagnostics::Span::new(&state.log_path, "worker id=service-control");
                            if state.child.lock().unwrap().is_some() {
                                stop_managed_child(&app, &state);
                            } else {
                                let should_open = state.preferences.lock().unwrap().auto_open_panel;
                                if let Err(error) = start_launcher(&app, &state, should_open) {
                                    show_error_dialog(&app, "Codex Panel 启动失败", &error);
                                }
                            }
                        });
                    }
                    "restart-service" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        let state = Arc::clone(state.inner());
                        let app = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _diagnostic = menu_diagnostics::Span::new(&state.log_path, "worker id=restart-service");
                            if let Err(error) = restart_launcher(&app, &state, RestartTarget::Service) {
                                append_log(
                                    &state,
                                    &format!("Launcher menu restart failed: {error}"),
                                );
                                show_error_dialog(
                                    &app,
                                    "Codex Panel 启动失败",
                                    &format!("{error}\n\n请确认官方 Codex/ChatGPT App 已安装。"),
                                );
                            }
                        });
                    }
                    "open-log" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        let _ = OpenOptions::new()
                            .create(true)
                            .append(true)
                            .open(&state.log_path);
                        if let Err(error) = open_with_system(&state.log_path.to_string_lossy()) {
                            show_error_dialog(app, "Codex Panel 日志", &error);
                        }
                    }
                    "reveal-data" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        if let Err(error) =
                            open_with_system(&state.data_directory.to_string_lossy())
                        {
                            show_error_dialog(app, "Codex Panel 数据目录", &error);
                        }
                    }
                    "auto-connect" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        let current = state.preferences.lock().unwrap().auto_connect_codex;
                        match update_preferences(&state, |value| {
                            value.auto_connect_codex = !current;
                        }) {
                            Ok(preferences) => auto_connect_menu
                                .set_checked(preferences.auto_connect_codex)
                                .unwrap(),
                            Err(error) => {
                                auto_connect_menu.set_checked(current).unwrap();
                                show_error_dialog(app, "Codex Panel 设置失败", &error);
                            }
                        }
                    }
                    "auto-open" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        let current = state.preferences.lock().unwrap().auto_open_panel;
                        match update_preferences(&state, |value| {
                            value.auto_open_panel = !current;
                        }) {
                            Ok(preferences) => auto_open_menu
                                .set_checked(preferences.auto_open_panel)
                                .unwrap(),
                            Err(error) => {
                                auto_open_menu.set_checked(current).unwrap();
                                show_error_dialog(app, "Codex Panel 设置失败", &error);
                            }
                        }
                    }
                    "autostart" => {
                        let manager = app.autolaunch();
                        let previous = autostart_confirmed.load(Ordering::SeqCst);
                        let mut confirmed_before = previous;
                        let operation_error = match manager.is_enabled() {
                            Ok(enabled) => {
                                confirmed_before = enabled;
                                autostart_confirmed.store(enabled, Ordering::SeqCst);
                                let result = if enabled {
                                    manager.disable()
                                } else {
                                    manager.enable()
                                };
                                result.err().map(|error| error.to_string())
                            }
                            Err(error) => Some(error.to_string()),
                        };
                        let sync_error = match manager.is_enabled() {
                            Ok(enabled) => {
                                autostart_confirmed.store(enabled, Ordering::SeqCst);
                                autostart_menu.set_checked(enabled).unwrap();
                                None
                            }
                            Err(error) => {
                                autostart_menu.set_checked(confirmed_before).unwrap();
                                autostart_confirmed.store(confirmed_before, Ordering::SeqCst);
                                Some(error.to_string())
                            }
                        };
                        if let Some(error) = operation_error.or(sync_error) {
                            show_error_dialog(app, "Codex Panel 自启动设置失败", &error);
                        }
                    }
                    "quit" => {
                        let Some(state) = app.try_state::<Arc<LauncherState>>() else {
                            return;
                        };
                        if state.update_installing.load(Ordering::SeqCst) {
                            return;
                        }
                        // 统一交给 ExitRequested，菜单回调不执行阻塞清理。
                        app.exit(0);
                    }
                    _ => {}
                    }
                })
                .build(app)?;

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let preferences = state.preferences.lock().unwrap().clone();
                if preferences.auto_connect_codex {
                    if let Err(error) =
                        start_launcher(&app_handle, &state, preferences.auto_open_panel)
                    {
                        append_log(&state, &format!("Launcher startup failed: {error}"));
                        update_snapshot(&app_handle, &state, |snapshot| {
                            snapshot.phase = "error".into();
                            snapshot.message = error.clone();
                        });
                        show_error_dialog(
                            &app_handle,
                            "Codex Panel 启动失败",
                            &format!(
                                "{error}\n\n请确认官方 Codex/ChatGPT App 已安装。详情见启动日志。"
                            ),
                        );
                    }
                } else {
                    update_snapshot(&app_handle, &state, |snapshot| {
                        snapshot.phase = "stopped".into();
                        snapshot.message = "自动连接已关闭。".into();
                    });
                }
                let _ = offer_update(&app_handle, &state, false, true).await;
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build Codex Panel");

    app.run(|app_handle, event| match event {
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => {
            if let Err(error) = show_main_window(app_handle) {
                show_error_dialog(app_handle, "Codex Panel 打开失败", &error);
            }
        }
        tauri::RunEvent::ExitRequested { code, api, .. } => {
            if let Some(state) = app_handle.try_state::<Arc<LauncherState>>() {
                if code != Some(tauri::RESTART_EXIT_CODE) && state.update_installing.load(Ordering::SeqCst) {
                    api.prevent_exit();
                    return;
                }
                if let Some(window) = app_handle.get_window("main") {
                    state.window_size_save_at.lock().unwrap().take();
                    remember_window_size(state.inner(), &window);
                }
                // 更新安装已在工作线程停止服务；其重启不能再被普通退出流程拦截。
                if code == Some(tauri::RESTART_EXIT_CODE) && state.update_installing.load(Ordering::SeqCst) {
                    return;
                }
                if !state.exit.complete.load(Ordering::SeqCst) {
                    api.prevent_exit();
                    let state = Arc::clone(state.inner());
                    let exit = Arc::clone(&state.exit);
                    let cleanup_app = app_handle.clone();
                    let exit_app = app_handle.clone();
                    let cleanup_state = Arc::clone(&state);
                    exit.begin(&state.update_installing, move || {
                        let state = cleanup_state;
                        append_log(&state, "Exit cleanup started");
                        let started = Instant::now();
                        stop_managed_child(&cleanup_app, &state);
                        append_log(&state, &format!("Exit cleanup completed in {} ms", started.elapsed().as_millis()));
                    }, move || exit_app.exit(code.unwrap_or(0)));
                }
            }
        }
        tauri::RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<Arc<LauncherState>>() {
                state.window_size_save_at.lock().unwrap().take();
                save_window_size(state.inner());
            }

            if let Some(state) = app_handle.try_state::<Arc<LauncherState>>() {
                // 事件循环结束后不再停服务或更新 UI，避免重复清理及等待已停止的主线程。
                #[cfg(any(target_os = "macos", target_os = "linux"))]
                unsafe {
                    libc::flock(state._instance_lock.as_raw_fd(), libc::LOCK_UN);
                }
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::{
        apply_renderer_status, apply_waiting_for_codex, cached_release_check,
        github_api_error_message, process_environment_key_is_blocked, sha256_file,
        status_menu_label, trusted_panel_browser_url, verify_runtime_integrity,
        write_release_check_cache, LauncherSnapshot, ReleaseCheckFailure, ReleaseCheckResult,
        RendererStatus,
    };
    #[cfg(unix)]
    use std::os::unix::fs::symlink;
    use std::{env, fs};
    use uuid::Uuid;

    #[test]
    fn update_and_exit_claims_are_mutually_exclusive() {
        use std::sync::{Arc, Barrier};
        use std::sync::atomic::{AtomicBool, Ordering};
        for _ in 0..64 {
            let exit = Arc::new(super::ExitState::default());
            let installing = Arc::new(AtomicBool::new(false));
            let start = Arc::new(Barrier::new(2));
            let update_exit = Arc::clone(&exit);
            let update_installing = Arc::clone(&installing);
            let update_start = Arc::clone(&start);
            let update = std::thread::spawn(move || {
                update_start.wait();
                update_exit.begin_update(&update_installing)
            });
            start.wait();
            exit.begin(&installing, || {}, || {});
            let update_started = update.join().unwrap();
            assert_ne!(update_started, exit.requested.load(Ordering::SeqCst),
                "安装更新和退出只能有一方开始");
        }
    }

    #[test]
    fn quit_during_update_does_not_poison_exit_after_failed_install() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let exit = std::sync::Arc::new(super::ExitState::default());
        let installing = AtomicBool::new(false);
        assert!(exit.begin_update(&installing));
        exit.begin(&installing, || panic!("安装时不能清理"), || panic!("安装时不能退出"));
        assert!(!exit.requested.load(Ordering::SeqCst));
        installing.store(false, Ordering::SeqCst);
        let (finished_tx, finished_rx) = std::sync::mpsc::channel();
        exit.begin(&installing, || {}, move || { finished_tx.send(()).unwrap(); });
        finished_rx.recv_timeout(std::time::Duration::from_secs(1)).unwrap();
        assert!(!exit.begin_update(&installing), "退出后不能再开始安装");
    }

    #[test]
    fn exit_does_not_block_ui_on_lifecycle_lock_and_cleans_up_once() {
        use std::sync::{mpsc, Arc, Mutex};
        use std::sync::atomic::Ordering;
        use std::time::Duration;
        let exit = Arc::new(super::ExitState::default());
        let lifecycle = Arc::new(Mutex::new(()));
        // 模拟启动/重连占用生命周期锁，同时 UI 收到退出请求。
        let held = lifecycle.lock().unwrap();
        let (returned_tx, returned_rx) = mpsc::channel();
        let (finished_tx, finished_rx) = mpsc::channel();
        let ui_exit = Arc::clone(&exit);
        let worker_lock = Arc::clone(&lifecycle);
        let ui = std::thread::spawn(move || {
            ui_exit.begin(&super::AtomicBool::new(false), move || { drop(worker_lock.lock().unwrap()); }, move || {
                finished_tx.send(()).unwrap();
            });
            returned_tx.send(()).unwrap();
        });
        returned_rx.recv_timeout(Duration::from_secs(1)).expect("退出不能阻塞 UI");
        exit.begin(&super::AtomicBool::new(false), || panic!("不能重复清理"), || panic!("不能重复退出"));
        assert!(!exit.complete.load(Ordering::SeqCst));
        drop(held);
        finished_rx.recv_timeout(Duration::from_secs(1)).unwrap();
        assert!(exit.complete.load(Ordering::SeqCst));
        ui.join().unwrap();
    }

    #[test]
    fn launcher_window_size_round_trips_preferences() {
        let root = std::env::temp_dir().join(format!("panel-window-size-{}", Uuid::new_v4()));
        let path = root.join("preferences.json");
        let mut preferences = super::LauncherPreferences::default();
        assert!(preferences.window_size.is_none());
        assert!(preferences.auto_download_updates);
        assert_eq!(
            preferences.disable_codex_auto_update,
            cfg!(any(target_os = "macos", target_os = "windows"))
        );
        assert!(!preferences.shared_session_backend);
        assert!(!preferences.default_projectless_chat);
        assert!(matches!(preferences.native_settings_mode, super::NativeSettingsMode::System));
        assert!(preferences.pet_sounds);
        let logical = tauri::PhysicalSize::new(1920, 1440).to_logical::<f64>(2.0);
        preferences.window_size = Some(super::LauncherWindowSize { width: logical.width, height: logical.height });
        preferences.auto_open_panel = false;
        preferences.auto_download_updates = false;
        preferences.disable_codex_auto_update = false;
        preferences.shared_session_backend = true;
        preferences.default_projectless_chat = true;
        preferences.native_settings_mode = super::NativeSettingsMode::Dialog;
        preferences.pet_sounds = false;
        super::write_preferences(&path, &preferences).unwrap();
        let restored = super::read_preferences(&path).unwrap();
        let size = restored.window_size.unwrap();
        assert!(size.valid());
        assert_eq!((size.width, size.height), (960.0, 720.0));
        assert!(!restored.auto_open_panel);
        assert!(!restored.auto_download_updates);
        assert!(!restored.disable_codex_auto_update);
        assert!(restored.shared_session_backend);
        assert!(restored.default_projectless_chat);
        assert!(matches!(restored.native_settings_mode, super::NativeSettingsMode::Dialog));
        assert!(!restored.pet_sounds);
        assert!(!super::LauncherWindowSize { width: 0.0, height: 0.0 }.valid());
        assert!(!super::LauncherWindowSize { width: f64::NAN, height: 720.0 }.valid());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn independent_fork_versions_increase_without_upstream_versions() {
        use super::PanelVersion;
        assert!(PanelVersion::is_release_tag("v0.0.1-fork"));
        for invalid in ["0.0.1-fork", "v0.0.1", "v00.0.1-fork", "v0.0.1-fork.1", "v0.0.1-beta.1"] {
            assert!(!PanelVersion::is_release_tag(invalid));
        }
        assert!(PanelVersion::parse("0.0.2-fork") > PanelVersion::parse("0.0.1-fork"));
        assert!(PanelVersion::parse("0.1.0") > PanelVersion::parse("0.0.1-fork"));
    }

    #[test]
    fn updater_only_uses_selected_fork_release_assets() {
        let tag = "v0.0.1-fork";
        assert_eq!(super::updater_endpoint(tag).unwrap().as_str(),
            "https://github.com/shay-wong/codex-panel/releases/download/v0.0.1-fork/latest.json");
        assert!(super::updater_endpoint("v0.0.1-fork.1").is_err());
        let asset = "https://github.com/shay-wong/codex-panel/releases/download/v0.0.1-fork/Panel.app.tar.gz";
        assert!(super::trusted_update_asset(&asset.parse().unwrap(), tag));
        for url in [asset.replace("shay-wong", "chuspeeism"), asset.replace("https:", "http:"), format!("{asset}?redirect=other"), asset.replace("v0.0.1-fork", "v0.0.2-fork")] {
            assert!(!super::trusted_update_asset(&url.parse().unwrap(), tag));
        }
    }

    #[test]
    fn launcher_events_require_structured_state_not_log_substrings() {
        assert!(matches!(
            serde_json::from_str::<super::LauncherEvent>(
                r#"{"launcherEvent":"managedStatus","panelManagedStatus":{"ready":true,"pageVisible":false}}"#
            ).unwrap(),
            super::LauncherEvent::ManagedStatus { status: RendererStatus { ready: true, page_visible: false, .. } }
        ));
        assert!(serde_json::from_str::<super::LauncherEvent>(
            r#"{"message":"Waiting for Codex","panelManagedReady":true}"#
        )
        .is_err());
        assert!(serde_json::from_str::<super::LauncherEvent>(
            r#"{"launcherEvent":"openSignalQueued"}"#
        )
        .is_err());
    }

    #[test]
    fn github_rate_limit_error_includes_the_retry_delay() {
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert(
            "x-ratelimit-remaining",
            reqwest::header::HeaderValue::from_static("0"),
        );
        headers.insert(
            "x-ratelimit-reset",
            reqwest::header::HeaderValue::from_static("1120"),
        );
        assert_eq!(
            github_api_error_message(reqwest::StatusCode::FORBIDDEN, &headers, 1000)
                .message(1000, false),
            "GitHub API 请求额度已用完，请在约 2 分钟后重试。"
        );
        assert_eq!(
            github_api_error_message(reqwest::StatusCode::FORBIDDEN, &headers, 1000)
                .message(1200, true),
            "上次自动检查失败，可手动重试：GitHub API 请求额度已用完，请稍后重试。"
        );
    }

    #[test]
    fn browser_url_keeps_the_private_local_panel_route() {
        let url = "http://127.0.0.1:47824/01234567-89ab-cdef-0123-456789abcdef";
        assert_eq!(trusted_panel_browser_url(url).unwrap(), url);
        assert!(trusted_panel_browser_url("http://127.0.0.1:47824/").is_err());
        assert!(trusted_panel_browser_url(
            "https://example.com/01234567-89ab-cdef-0123-456789abcdef"
        )
        .is_err());
    }

    #[test]
    fn waiting_status_has_its_own_menu_label() {
        assert_eq!(status_menu_label("waiting"), "运行状态：等待 Codex");
        assert_eq!(status_menu_label("starting"), "运行状态：启动中");
    }

    #[test]
    fn ultrafast_availability_uses_the_windows_installation_path() {
        let store_path = r"C:\Program Files\WindowsApps\OpenAI.Codex_26.1123.13983.0_x64\app\ChatGPT.exe";
        let direct_path = r"C:\Apps\Codex\ChatGPT.exe";
        assert!(super::ultrafast_unavailable_reason(true, Some(store_path)).is_none());
        assert!(super::ultrafast_unavailable_reason(true, None).is_some());
        assert!(super::ultrafast_unavailable_reason(true, Some(direct_path)).is_none());
        assert!(super::ultrafast_unavailable_reason(false, None).is_none());
    }

    #[test]
    fn renderer_readiness_downgrades_without_losing_a_pending_open() {
        let mut snapshot = LauncherSnapshot {
            phase: "waiting".into(),
            message: String::new(),
            update_message: String::new(),
            update_notes: None,
            update_available: false,
            update_ready: false,
            codex_update_ready: false,
            codex_update_available: false,
            codex_update_downloading: false, codex_update_phase: String::new(),
            codex_update_message: String::new(),
            codex_update_checking: false,
            codex_update_versions: Vec::new(),
            codex_update_staged_build: None,
            update_url: None,
            version: "0.1.0".into(),
            build_number: None,
            app_path: None,
            child_pid: Some(42),
            open_signal_pid: None,
            open_request_pending: true,
            embedded_visible: false,
            dream_skin_palette: None,
            bundled_cua: false,
            ultrafast_restart_required: false,
            ultrafast_unavailable_reason: None,
            thread_tabs_phase: "waiting".into(),
            thread_tabs_message: String::new(),
            native_adapters_phase: "waiting".into(),
            native_adapters_message: String::new(),
            native_adapters_features: Vec::new(),
            native_adapters_progress: None,
        };
        apply_renderer_status(
            &mut snapshot,
            42,
            serde_json::from_str(
                r#"{"ready":true,"pageVisible":false,"codexUpdateReady":true,"codexUpdateStagedBuild":"29513","codexUpdateMessage":"更新已下载","codexUpdateVersions":[
                    {"version":"26.1117.31558","build":"29513","verified":true,"canDownload":false,"downgrade":true},
                    {"version":"26.1212.21740","build":"41015","verified":false,"adaptation":"verified","canDownload":true,"packageKind":"full","packageSize":420},
                    {"version":"26.1209.41427","build":"40556","verified":false,"canDownload":false,"installed":true}
                ]}"#,
            )
            .unwrap(),
            true,
        );
        let serialized = serde_json::to_value(&snapshot).unwrap();
        let versions = &serialized["codexUpdateVersions"];
        assert_eq!(serialized["codexUpdateStagedBuild"], "29513");
        assert_eq!(versions[0]["build"], "29513");
        assert_eq!(versions[0]["verified"], true);
        assert_eq!(versions[0]["canDownload"], false);
        assert_eq!(versions[0]["downgrade"], true);
        assert!(versions[0].get("packageKind").is_none());
        assert_eq!(versions[1]["packageKind"], "full");
        assert_eq!(versions[1]["packageSize"], 420);
        assert_eq!(versions[1]["adaptation"], "verified");
        assert!(versions[1].get("downgrade").is_none());
        assert_eq!(versions[2]["installed"], true);
        assert_eq!(snapshot.phase, "running");
        assert_eq!(snapshot.open_signal_pid, Some(42));
        assert!(!snapshot.embedded_visible);
        let heartbeat = serde_json::from_str::<super::LauncherEvent>(
            r##"{"launcherEvent":"managedStatus","panelManagedStatus":{"ready":true,"pageVisible":true,"threadTabsReady":true,"bundledCua":true,"ultrafastRestartRequired":true,"dreamSkinPalette":{"id":"test-skin","colors":{"secondary":"#123456"},"overrides":{}}}}"##,
        ).unwrap();
        let super::LauncherEvent::ManagedStatus { status } = heartbeat else {
            panic!("expected connection status");
        };
        for _ in 0..3 {
            apply_renderer_status(&mut snapshot, 42, status.clone(), false);
            assert_eq!(snapshot.codex_update_message, "更新已下载");
            assert_eq!(snapshot.codex_update_staged_build.as_deref(), Some("29513"));
            assert_eq!(snapshot.codex_update_versions.len(), 3);
            assert!(snapshot.embedded_visible);
            assert_eq!(snapshot.thread_tabs_phase, "ready");
            assert_eq!(snapshot.thread_tabs_message, "标签页和分栏菜单已加载");
            assert_eq!(snapshot.dream_skin_palette.as_ref().unwrap()["colors"]["secondary"], "#123456");
        }
        assert_eq!(snapshot.phase, "running");
        assert_eq!(serde_json::to_value(&snapshot).unwrap()["ultrafastRestartRequired"], true);
        assert_eq!(serde_json::to_value(&snapshot).unwrap()["bundledCua"], true);
        let injected = RendererStatus { ready: true, page_visible: true, ..RendererStatus::default() };
        apply_renderer_status(&mut snapshot, 42, injected, false);
        assert!(snapshot.ultrafast_restart_required);
        assert!(snapshot.dream_skin_palette.is_none());
        let connection_message = snapshot.message.clone();
        let progress = serde_json::from_str::<super::LauncherEvent>(
            r#"{"launcherEvent":"nativeAdaptersStatus","phase":"adapting","message":"正在适配 Codex 模块 42 · 2/10","features":[{"feature":"quota","phase":"loading","message":"模块 42 · 2/10"},{"feature":"tabs","phase":"loading","message":"模块 75 · 3/10"}],"progress":12.5}"#,
        ).unwrap();
        let super::LauncherEvent::NativeAdaptersStatus { phase, message, features, progress } = progress else {
            panic!("expected native adapter progress");
        };
        super::apply_native_adapters_status(&mut snapshot, phase, message, features, progress);
        assert_eq!(snapshot.phase, "running");
        assert_eq!(snapshot.message, connection_message);
        assert_eq!(snapshot.open_signal_pid, Some(42));
        assert_eq!(snapshot.native_adapters_phase, "adapting");
        assert!(snapshot.native_adapters_message.contains("模块 42"));
        assert_eq!(snapshot.native_adapters_features.len(), 2);
        assert_eq!(snapshot.native_adapters_progress, Some(12.5));
        assert!(snapshot.native_adapters_features.iter().all(|feature| feature.phase == "loading"));
        snapshot.native_adapters_phase = "applying".into();
        let applying = serde_json::from_str::<RendererStatus>(
            r#"{"ready":false,"pageVisible":false,"applyingNativeAdapters":true}"#,
        ).unwrap();
        apply_renderer_status(&mut snapshot, 42, applying, false);
        assert_eq!(snapshot.phase, "running");
        assert_eq!(snapshot.open_signal_pid, Some(42));
        assert_eq!(snapshot.native_adapters_phase, "applying");
        assert_eq!(snapshot.native_adapters_features.len(), 2);
        assert_eq!(snapshot.codex_update_versions.len(), 3);
        assert!(snapshot.ultrafast_restart_required);
        apply_renderer_status(&mut snapshot, 42, RendererStatus::default(), false);
        assert!(snapshot.codex_update_versions.is_empty());
        assert!(snapshot.codex_update_staged_build.is_none());
        assert!(!snapshot.ultrafast_restart_required);
        assert_eq!(snapshot.phase, "waiting");
        assert_eq!(snapshot.open_signal_pid, None);
        assert!(snapshot.open_request_pending);
        assert_eq!(snapshot.native_adapters_phase, "waiting");
        assert!(snapshot.native_adapters_features.is_empty());
        assert_eq!(snapshot.native_adapters_progress, None);

        // 更新后的普通进程需要用户确认；后续轮询不能把提示冲掉。
        super::apply_codex_restart_required(&mut snapshot);
        assert_eq!(snapshot.phase, "restart_required");
        assert_eq!(status_menu_label(&snapshot.phase), "运行状态：需要重启 Codex");
        apply_waiting_for_codex(&mut snapshot);
        apply_renderer_status(&mut snapshot, 42, RendererStatus::default(), false);
        assert_eq!(snapshot.phase, "restart_required");
        assert_eq!(snapshot.message, "Codex 已经更新，请点击下方按钮重新启动");
        assert_eq!(snapshot.open_signal_pid, None);
        assert!(snapshot.open_request_pending);
        apply_renderer_status(
            &mut snapshot,
            42,
            RendererStatus {
                ready: true,
                thread_tabs_ready: true,
                applying_native_adapters: false,
                page_visible: true,
                dream_skin_palette: None,
                bundled_cua: false,
                ultrafast_restart_required: Some(false),
                codex_update_native_ready: false,
                codex_update_native_downloading: false,
                codex_update_staged_build: None,
                codex_update_ready: false,
                codex_update_available: false,
                codex_update_downloading: false, codex_update_phase: String::new(),
                codex_update_message: String::new(),
                codex_update_checking: false,
                codex_update_versions: Vec::new(),
            },
            true,
        );
        assert_eq!(snapshot.phase, "running");
        assert!(snapshot.embedded_visible);
    }

    #[test]
    fn waiting_for_codex_hides_embedded_panel_but_keeps_linux_open_signal() {
        let mut snapshot = LauncherSnapshot {
            phase: "running".into(),
            message: String::new(),
            update_message: String::new(),
            update_notes: None,
            update_available: false,
            update_ready: false,
            codex_update_ready: false,
            codex_update_available: false,
            codex_update_downloading: false, codex_update_phase: String::new(),
            codex_update_message: String::new(),
            codex_update_checking: false,
            codex_update_versions: Vec::new(),
            codex_update_staged_build: None,
            update_url: None,
            version: "0.1.0".into(),
            build_number: None,
            app_path: None,
            child_pid: Some(42),
            open_signal_pid: Some(42),
            open_request_pending: false,
            embedded_visible: true,
            dream_skin_palette: None,
            bundled_cua: false,
            ultrafast_restart_required: true,
            ultrafast_unavailable_reason: None,
            thread_tabs_phase: "waiting".into(),
            thread_tabs_message: String::new(),
            native_adapters_phase: "waiting".into(),
            native_adapters_message: String::new(),
            native_adapters_features: Vec::new(),
            native_adapters_progress: None,
        };

        apply_waiting_for_codex(&mut snapshot);

        assert_eq!(snapshot.phase, "waiting");
        assert_eq!(snapshot.open_signal_pid, Some(42));
        assert!(!snapshot.embedded_visible);
        assert!(!snapshot.ultrafast_restart_required);
    }

    #[cfg(unix)]
    #[test]
    fn launcher_runtime_rejects_symbolic_links() {
        let root = env::temp_dir().join(format!("codex-panel-runtime-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("runtime.mjs"), "export {};\n").unwrap();
        symlink(root.join("runtime.mjs"), root.join("linked-runtime.mjs")).unwrap();
        let error = super::reject_runtime_symlinks(&root).unwrap_err();
        assert!(error.contains("拒绝运行符号链接"));
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn node_resource_path_uses_safe_windows_spelling() {
        use std::path::Path;
        let regular = Path::new(r"C:\Users\测试用户\Codex Panel\app");
        assert_eq!(
            dunce::simplified(Path::new(r"\\?\C:\Users\测试用户\Codex Panel\app")),
            regular,
        );
        assert_eq!(dunce::simplified(regular), regular);
        // 不能把真正的网络共享或设备路径当作盘符路径截断。
        let share = Path::new(r"\\server\share\Codex Panel");
        assert_eq!(dunce::simplified(share), share);
        let device = Path::new(r"\\.\pipe\panel");
        assert_eq!(dunce::simplified(device), device);
    }

    #[test]
    fn windows_environment_filter_is_case_insensitive() {
        assert!(process_environment_key_is_blocked("Node_Options", true));
        assert!(process_environment_key_is_blocked(
            "dyld_insert_libraries",
            true
        ));
        assert!(process_environment_key_is_blocked(
            "codex_panel_instance_secret",
            true
        ));
        assert!(!process_environment_key_is_blocked("Node_Options", false));
        assert!(!process_environment_key_is_blocked("PATH", true));
    }

    #[test]
    fn runtime_integrity_rejects_modified_and_unlisted_runtime_files() {
        let root = env::temp_dir().join(format!("codex-panel-integrity-{}", Uuid::new_v4()));
        let entry = "app/inject/codex-panel.user.js";
        let injector = root.join(entry);
        let node = root.join("node");
        fs::create_dir_all(injector.parent().unwrap()).unwrap();
        fs::write(&injector, "export {};\n").unwrap();
        fs::write(&node, "node").unwrap();
        let manifest = serde_json::json!({
            "version": 1,
            "files": [
                { "path": entry, "sha256": sha256_file(&injector).unwrap() },
                { "path": "node", "sha256": sha256_file(&node).unwrap() },
            ],
        })
        .to_string();
        verify_runtime_integrity(&root, &node, &manifest).unwrap();

        fs::write(&injector, "tampered\n").unwrap();
        assert!(verify_runtime_integrity(&root, &node, &manifest).is_err());
        fs::write(&injector, "export {};\n").unwrap();
        fs::write(root.join("app/unlisted.mjs"), "export {};\n").unwrap();
        assert!(verify_runtime_integrity(&root, &node, &manifest).is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn selected_release_notes_survive_the_update_cache() {
        let releases: Vec<super::GitHubRelease> = serde_json::from_value(serde_json::json!([
            { "tag_name": "v0.5.9-fork", "html_url": "https://github.com/shay-wong/codex-panel/releases/tag/v0.5.9-fork", "draft": false, "body": "旧版本说明" },
            { "tag_name": "v0.5.10-fork", "html_url": "https://github.com/shay-wong/codex-panel/releases/tag/v0.5.10-fork", "draft": false, "body": "## 更新内容\n- 在更新界面显示版本说明。" }
        ])).unwrap();
        let result = super::release_check_result("0.5.8-fork", releases).unwrap();
        let path = env::temp_dir().join(format!("codex-panel-update-notes-{}.json", Uuid::new_v4()));
        write_release_check_cache(&path, "0.5.8-fork", 1000, &Ok(result)).unwrap();
        let cached = cached_release_check(&path, 1001, "0.5.8-fork").unwrap().unwrap();
        assert!(matches!(cached, ReleaseCheckResult::Available { version, notes: Some(notes), .. }
            if version == "v0.5.10-fork" && notes == "## 更新内容\n- 在更新界面显示版本说明。"));
        // 旧缓存没有正文；保留检查结果，界面可显示“暂无版本说明”。
        let old: ReleaseCheckResult = serde_json::from_value(serde_json::json!({
            "Available": { "version": "v0.5.9-fork", "url": "https://github.com/shay-wong/codex-panel/releases/tag/v0.5.9-fork" }
        })).unwrap();
        assert!(matches!(old, ReleaseCheckResult::Available { notes: None, .. }));
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn update_cache_uses_result_specific_expiry() {
        let path = env::temp_dir().join(format!("codex-panel-update-{}.json", Uuid::new_v4()));
        write_release_check_cache(&path, "0.4.13-fork", 1000, &Ok(ReleaseCheckResult::Current)).unwrap();
        assert!(cached_release_check(&path, 1000 + 23 * 60 * 60, "0.4.13-fork").is_some());
        assert!(cached_release_check(&path, 1000 + 23 * 60 * 60, "0.4.14-fork").is_none());
        assert!(super::release_check_for_request(&path, 1001, "0.4.13-fork", false).is_none());

        write_release_check_cache(
            &path,
            "0.4.13-fork",
            1000,
            &Err(ReleaseCheckFailure::Message("temporary".into())),
        )
        .unwrap();
        assert!(cached_release_check(&path, 1299, "0.4.13-fork").is_some());
        assert!(cached_release_check(&path, 1300, "0.4.13-fork").is_none());

        write_release_check_cache(
            &path,
            "0.4.13-fork",
            1000,
            &Err(ReleaseCheckFailure::RateLimited {
                reset_at: Some(1120),
            }),
        )
        .unwrap();
        assert!(cached_release_check(&path, 1119, "0.4.13-fork").is_some());
        assert!(cached_release_check(&path, 1120, "0.4.13-fork").is_none());
        assert!(matches!(super::release_check_for_request(&path, 1119, "0.4.13-fork", false),
            Some(Err(ReleaseCheckFailure::RateLimited { .. }))));
        assert!(super::release_check_for_request(&path, 1120, "0.4.13-fork", false).is_none());
        let _ = fs::remove_file(path);
    }
}
