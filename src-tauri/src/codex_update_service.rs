//! One updater per launcher, independent of the renderer and injector lifetimes.
use super::{
    append_log, find_codex_app, missing_codex_app_message, sanitized_process_environment,
    update_snapshot, verify_codex_app, verify_launcher_runtime, CodexUpdateStatus, LauncherState,
    RENDERER_STATUS_INTERVAL, STOP_TIMEOUT,
};
use serde::Deserialize;
use std::{
    io::{BufRead, BufReader, Write},
    net::Shutdown,
    os::{fd::OwnedFd, unix::fs::MetadataExt, unix::net::UnixStream, unix::process::CommandExt},
    path::{Path, PathBuf},
    process::{Child, Command},
    sync::{atomic::Ordering, Arc},
    thread,
    time::{Duration, Instant, SystemTime},
};
use tauri::{AppHandle, Manager};

pub(super) struct Service {
    child: Child,
    stream: BufReader<UnixStream>,
    installed_app: PathBuf,
    installed_stamp: (u64, SystemTime),
}

#[derive(Deserialize)]
struct Reply {
    ok: bool,
    result: Option<CodexUpdateStatus>,
    error: Option<String>,
}

impl Service {
    fn bundle_stamp(app: &Path) -> std::io::Result<(u64, SystemTime)> {
        let info = std::fs::metadata(app.join("Contents/Info.plist"))?;
        Ok((info.ino(), info.modified()?))
    }

    fn bundle_changed(&self) -> bool {
        Self::bundle_stamp(&self.installed_app).ok() != Some(self.installed_stamp)
    }

    fn start(app: &AppHandle, state: &LauncherState, installed_app: &Path) -> Result<Self, String> {
        let resources = app.path().resource_dir().map_err(|e| e.to_string())?;
        let executable = std::env::current_exe().map_err(|e| e.to_string())?;
        let runtime = executable.with_file_name("codex-panel-runtime");
        verify_launcher_runtime(&resources, &runtime)?;
        verify_codex_app(installed_app)?;
        let root = resources.join("app");
        let mut command = Command::new(runtime);
        command
            .arg("codex-update")
            .arg(installed_app)
            .current_dir(&root)
            .env_clear()
            .envs(sanitized_process_environment())
            .env("CODEX_PANEL_APP_ROOT", root)
            .env("CODEX_PANEL_DATA_DIR", &state.data_directory)
            .env("CODEX_PANEL_PREFERENCES_FILE", &state.preferences_path)
            .env(
                "CODEX_PANEL_RUNTIME_FILE",
                state.data_directory.join("launcher-runtime.json"),
            );
        Self::spawn(command, installed_app).map_err(|e| format!("无法启动 Codex 更新服务：{e}"))
    }

    fn spawn(mut command: Command, installed_app: &Path) -> std::io::Result<Self> {
        let installed_stamp = Self::bundle_stamp(installed_app)?;
        // Private stdio channel. No listener, runtime descriptor or CDP session is required.
        let (socket, peer) = UnixStream::pair()?;
        socket.set_write_timeout(Some(Duration::from_secs(3)))?;
        // First response can include a deep signature check of a restored bundle and CLI.
        socket.set_read_timeout(Some(Duration::from_secs(360)))?;
        let child = command
            .process_group(0)
            .stdin(OwnedFd::from(peer.try_clone()?))
            .stdout(OwnedFd::from(peer))
            .spawn()?;
        Ok(Self {
            child,
            stream: BufReader::new(socket),
            installed_app: installed_app.to_owned(),
            installed_stamp,
        })
    }

    fn exchange(
        &mut self,
        action: &str,
        target: Option<&str>,
        connected: bool,
    ) -> std::io::Result<Reply> {
        let request =
            serde_json::json!({"action": action, "targetBuild": target, "connected": connected});
        writeln!(self.stream.get_mut(), "{request}")?;
        let mut line = String::new();
        self.stream.read_line(&mut line)?;
        self.stream
            .get_ref()
            .set_read_timeout(Some(Duration::from_secs(30)))?;
        Ok(serde_json::from_str(&line)?)
    }
}

impl Drop for Service {
    fn drop(&mut self) {
        // EOF lets the manager cancel unfinished transfers and keep verified packages.
        let _ = self.stream.get_mut().shutdown(Shutdown::Write);
        let deadline = Instant::now() + STOP_TIMEOUT;
        while Instant::now() < deadline {
            if let Ok(Some(_)) = self.child.try_wait() {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        super::send_process_group_signal(self.child.id(), libc::SIGKILL);
        let _ = self.child.wait();
    }
}

fn reset(
    app: &AppHandle,
    state: &Arc<LauncherState>,
    service: &mut Option<Service>,
    message: String,
) {
    service.take();
    let next = CodexUpdateStatus {
        codex_update_message: message,
        ..Default::default()
    };
    if state.snapshot.lock().unwrap().codex_update != next {
        if !next.codex_update_message.is_empty() {
            append_log(state, &next.codex_update_message);
        }
        update_snapshot(app, state, |snapshot| snapshot.codex_update = next);
    }
}

pub(super) fn stop(app: &AppHandle, state: &Arc<LauncherState>) {
    reset(
        app,
        state,
        &mut state.codex_updater.lock().unwrap(),
        String::new(),
    );
}

pub(super) fn request(
    app: &AppHandle,
    state: &Arc<LauncherState>,
    action: &str,
    target: Option<&str>,
) -> Result<CodexUpdateStatus, String> {
    let mut service = state.codex_updater.lock().unwrap();
    if state.exit.requested.load(Ordering::SeqCst) || state.update_installing.load(Ordering::SeqCst)
    {
        return Err("Codex Panel 正在退出或更新。".into());
    }
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let Some(installed) = find_codex_app(&home) else {
        let error = missing_codex_app_message();
        reset(app, state, &mut service, error.clone());
        return Err(error);
    };
    // Sparkle can replace Codex at the same path. Never reuse the old feed or staged state.
    if service
        .as_ref()
        .is_some_and(|s| s.installed_app != installed || s.bundle_changed())
    {
        reset(app, state, &mut service, String::new());
    }
    if service.is_none() {
        *service = Some(Service::start(app, state, &installed).map_err(|error| {
            reset(app, state, &mut service, error.clone());
            error
        })?);
    }
    let connected = state.snapshot.lock().unwrap().phase == "running";
    let reply = match service
        .as_mut()
        .unwrap()
        .exchange(action, target, connected)
    {
        Ok(reply) => reply,
        Err(error) => {
            let message = format!("Codex 更新服务连接中断，请重新检查更新。{error}");
            reset(app, state, &mut service, message.clone());
            return Err(message);
        }
    };
    let status = reply.result.filter(|_| reply.ok).ok_or_else(|| {
        reply
            .error
            .unwrap_or_else(|| "无法读取 Codex 更新状态".into())
    })?;
    if state.snapshot.lock().unwrap().codex_update != status {
        update_snapshot(app, state, |snapshot| {
            snapshot.set_codex_app_path(&installed);
            snapshot.codex_update = status.clone();
        });
    }
    Ok(status)
}

pub(super) fn monitor(app: AppHandle, state: Arc<LauncherState>) {
    thread::spawn(move || {
        let mut restore = state
            .data_directory
            .join("codex-update/staged/metadata.json")
            .is_file();
        let mut was_connected = false;
        while !state.exit.requested.load(Ordering::SeqCst) {
            let (connected, busy, installed) = {
                let snapshot = state.snapshot.lock().unwrap();
                let update = &snapshot.codex_update;
                (
                    snapshot.phase == "running",
                    update.codex_update_checking || update.codex_update_downloading,
                    snapshot.app_path.is_some(),
                )
            };
            // Poll once on disconnect to release native-only state. No idle offline checks.
            if installed
                && !state.update_installing.load(Ordering::SeqCst)
                && (restore
                    || connected
                    || was_connected
                    || busy
                    || state
                        .codex_updater
                        .lock()
                        .unwrap()
                        .as_ref()
                        .is_some_and(Service::bundle_changed))
            {
                let _ = request(&app, &state, "codex-update-status", None);
                restore = false;
            }
            was_connected = connected;
            thread::sleep(RENDERER_STATUS_INTERVAL);
        }
    });
}
