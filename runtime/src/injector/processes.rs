use super::{
    cdp::Connection,
    config::{Environment, Options},
};
use crate::{native_cli, ApiError};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
};
use tokio::process::{Child, Command};

pub enum ManagedProcess {
    Child(Child),
    #[cfg(windows)]
    Activated {
        pid: u32,
        executable: PathBuf,
        profile: PathBuf,
    },
}

impl ManagedProcess {
    #[cfg(windows)]
    pub fn id(&self) -> Option<u32> {
        match self {
            Self::Child(child) => child.id(),
            #[cfg(windows)]
            Self::Activated { pid, .. } => Some(*pid),
        }
    }
    pub async fn exited(&mut self) -> Result<Option<bool>, ApiError> {
        match self {
            Self::Child(child) => Ok(child.try_wait()?.map(|status| status.success())),
            #[cfg(windows)]
            Self::Activated {
                pid,
                executable,
                profile,
            } => {
                let running = crate::windows_codex::windows_codex_processes(executable)
                    .await?
                    .into_iter()
                    .any(|process| {
                        process.pid == *pid
                            && crate::windows_codex::profile_argument(&process.command, profile)
                    });
                Ok((!running).then_some(true))
            }
        }
    }
}

pub fn command(executable: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(executable);
    for (key, _) in std::env::vars() {
        if key.starts_with("CODEX_PANEL_") || key.starts_with("CODEX_TASKBOARD_") {
            command.env_remove(&key);
        }
    }
    for key in ["CODEX_CLI_PATH", "CODEX_APP_RUNTIME_CLI_PATH"] {
        if std::env::var_os(key).is_some_and(|path| native_cli::is_proxy_alias(Path::new(&path))) {
            command.env_remove(key);
        }
    }
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
}

async fn native_cli_enabled(environment: &Environment) -> Result<bool, ApiError> {
    // 宿主把 CODEX_CLI_PATH 同时写入 CUA 配置，且浏览器管道校验整个进程链。
    // 保留宿主直接启动的 app-server；Fast 继续由界面层按会话准备目录。
    if environment.bundled_cua || !environment.ultrafast_supported {
        return Ok(false);
    }
    Ok(match &environment.preferences_file {
        Some(path) => match tokio::fs::read(path).await {
            Ok(bytes) => {
                serde_json::from_slice::<Value>(&bytes)?["customProviderUltrafast"] == true
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
            Err(error) => return Err(error.into()),
        },
        None => false,
    })
}

async fn native_cli_environment(
    environment: &Environment,
) -> Result<Vec<(String, std::ffi::OsString)>, ApiError> {
    if !native_cli_enabled(environment).await? {
        return Ok(Vec::new());
    }
    // 从 Codex 会话启动 Panel 时可能继承上一次的代理路径，只包装实际 CLI。
    let real = std::env::var_os("CODEX_CLI_PATH")
        .map(PathBuf::from)
        .filter(|path| !native_cli::is_proxy_alias(path))
        .or_else(|| environment.codex_executable.clone())
        .ok_or_else(|| ApiError::new(503, "CODEX_UNAVAILABLE", "Codex executable was not found"))?;
    let real = tokio::fs::canonicalize(real).await?;
    let runtime = std::env::current_exe()?;
    let contents = tokio::fs::read(&runtime).await?;
    // 按运行时内容固定别名路径，升级后不复用旧二进制，也不修改用户的 CLI 或模型配置。
    let directory = environment
        .data_dir
        .join("native-cli")
        .join(hex::encode(Sha256::digest(&contents)));
    tokio::fs::create_dir_all(&directory).await?;
    let alias = directory.join(if cfg!(windows) {
        "codex-panel-cli-proxy.exe"
    } else {
        "codex-panel-cli-proxy"
    });
    if !alias.exists() {
        if tokio::fs::hard_link(&runtime, &alias).await.is_err() {
            tokio::fs::copy(&runtime, &alias).await?;
        }
    } else if tokio::fs::read(&alias).await? != contents {
        return Err(ApiError::new(
            500,
            "CODEX_CLI_PROXY",
            "Codex CLI proxy does not match the installed runtime",
        ));
    }
    Ok(vec![
        ("CODEX_CLI_PATH".into(), alias.into_os_string()),
        ("CODEX_PANEL_NATIVE_CLI_REAL".into(), real.into_os_string()),
        (
            "CODEX_PANEL_NATIVE_CLI_DATA".into(),
            environment.data_dir.as_os_str().to_owned(),
        ),
        (
            "CODEX_PANEL_NATIVE_CLI_PREFERENCES".into(),
            environment
                .preferences_file
                .as_ref()
                .unwrap()
                .as_os_str()
                .to_owned(),
        ),
    ])
}

const MACOS_CLI_PATHS: [&str; 2] = [
    "Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
    "Contents/Resources/codex",
];

#[cfg(target_os = "macos")]
fn macos_core_needs_restart(
    listeners: &str,
    processes: &str,
    app: &Path,
    executable: &Path,
    port: u16,
    bundled_cua: bool,
) -> bool {
    fn arguments<'a>(command: &'a str, executable: &Path) -> Option<&'a str> {
        command
            .strip_prefix(executable.to_str()?)
            .filter(|rest| rest.is_empty() || rest.starts_with(char::is_whitespace))
    }

    let listeners = listeners
        .lines()
        .filter_map(|pid| pid.parse::<u32>().ok())
        .collect::<Vec<_>>();
    let processes = processes
        .lines()
        .filter_map(|line| {
            let (pid, rest) = line.trim_start().split_once(char::is_whitespace)?;
            let (parent, arguments) = rest.trim_start().split_once(char::is_whitespace)?;
            Some((
                pid.parse::<u32>().ok()?,
                parent.parse::<u32>().ok()?,
                arguments.trim_start(),
            ))
        })
        .collect::<Vec<_>>();
    let port_argument = format!("--remote-debugging-port={port}");
    let browser = processes.iter().find_map(|&(pid, _, command)| {
        (listeners.contains(&pid)
            && arguments(command, executable)?
                .split_whitespace()
                .any(|argument| argument == port_argument))
        .then_some(pid)
    });
    let Some(browser) = browser else { return false };
    let framework = format!("{}/Contents/Frameworks/", app.display());
    let mut core_parents = vec![browser];
    core_parents.extend(processes.iter().filter_map(|&(pid, parent, command)| {
        (parent == browser
            && command.starts_with(&framework)
            && command
                .split_whitespace()
                .any(|argument| argument == "--utility-sub-type=node.mojom.NodeService"))
        .then_some(pid)
    }));
    if bundled_cua {
        // 重新附着不会更换已启动的会话核心。只有确认当前窗口仍在使用 Panel 代理时才提示。
        core_parents =
            processes
                .iter()
                .filter_map(|&(pid, parent, command)| {
                    (core_parents.contains(&parent)
                        && command.split_once("/codex-panel-cli-proxy ").is_some_and(
                            |(_, args)| args.split_whitespace().any(|arg| arg == "app-server"),
                        ))
                    .then_some(pid)
                })
                .collect();
    }
    let cores = MACOS_CLI_PATHS.map(|path| app.join(path));
    processes.iter().any(|&(_, parent, command)| {
        core_parents.contains(&parent)
            && cores.iter().any(|core| {
                arguments(command, core).is_some_and(|rest| {
                    rest.split_whitespace()
                        .any(|argument| argument == "app-server")
                })
            })
    })
}

#[cfg(target_os = "macos")]
pub(super) async fn ultrafast_restart_required(
    options: &Options,
    environment: &Environment,
) -> bool {
    if options.pipe
        || (!environment.bundled_cua && !native_cli_enabled(environment).await.unwrap_or(false))
    {
        return false;
    }
    let Ok(executable) = executable(options).await else {
        return false;
    };
    let mut lsof = command("/usr/sbin/lsof");
    lsof.kill_on_drop(true).args([
        "-nP",
        "-a",
        "-t",
        &format!("-iTCP@127.0.0.1:{}", options.port),
        "-sTCP:LISTEN",
    ]);
    let mut ps = command("/bin/ps");
    ps.kill_on_drop(true)
        .args(["-axww", "-o", "pid=,ppid=,command="]);
    let Ok((Ok(listeners), Ok(processes))) =
        tokio::time::timeout(std::time::Duration::from_secs(1), async {
            tokio::join!(lsof.output(), ps.output())
        })
        .await
    else {
        return false;
    };
    listeners.status.success()
        && processes.status.success()
        && macos_core_needs_restart(
            &String::from_utf8_lossy(&listeners.stdout),
            &String::from_utf8_lossy(&processes.stdout),
            &options.app_path,
            &executable,
            options.port,
            environment.bundled_cua,
        )
}

#[cfg(not(target_os = "macos"))]
pub(super) async fn ultrafast_restart_required(_: &Options, _: &Environment) -> bool {
    false
}

pub async fn executable(options: &Options) -> Result<PathBuf, ApiError> {
    if let Some(path) = &options.app_executable {
        return validate_executable(path);
    }
    #[cfg(target_os = "macos")]
    {
        let plist = options.app_path.join("Contents/Info.plist");
        let output = command("/usr/bin/plutil")
            .args(["-extract", "CFBundleExecutable", "raw", "-o", "-"])
            .arg(&plist)
            .output()
            .await?;
        if !output.status.success() {
            return Err(ApiError::new(
                400,
                "CODEX_APP",
                format!(
                    "Unable to read {}: {}",
                    plist.display(),
                    String::from_utf8_lossy(&output.stderr)
                ),
            ));
        }
        let name = String::from_utf8_lossy(&output.stdout).trim().to_owned();
        if name.is_empty()
            || Path::new(&name).file_name().and_then(|s| s.to_str()) != Some(name.as_str())
        {
            return Err(ApiError::new(
                400,
                "CODEX_APP",
                "Invalid CFBundleExecutable",
            ));
        }
        validate_executable(&options.app_path.join("Contents/MacOS").join(name))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let path = if options.app_path == Path::new("/usr/bin/chatgpt") {
            PathBuf::from("/usr/lib/chatgpt/ChatGPT")
        } else {
            options.app_path.clone()
        };
        validate_executable(&path)
    }
}

pub async fn cli_executable(
    options: &Options,
    environment: &Environment,
) -> Result<PathBuf, ApiError> {
    if let Some(path) = std::env::var_os("CODEX_EXECUTABLE").filter(|value| !value.is_empty()) {
        return validate_executable(Path::new(&path));
    }
    if cfg!(target_os = "macos") {
        for suffix in MACOS_CLI_PATHS {
            let path = options.app_path.join(suffix);
            if path.is_file() {
                return validate_executable(&path);
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        let candidate = Path::new("/usr/lib/chatgpt/resources/codex");
        if candidate.is_file() {
            return validate_executable(candidate);
        }
    }
    #[cfg(windows)]
    {
        // Store 目录不能直接运行辅助 CLI；复用原缓存位置，连同沙箱辅助程序一起复制。
        let executable = executable(options).await?;
        let directory = executable.parent().unwrap_or(Path::new("."));
        let mut candidate = directory.join("resources/codex.exe");
        if !candidate.is_file() {
            candidate = directory.join("codex.exe");
        }
        if candidate.is_file() {
            if crate::windows_codex::is_store_install(&candidate) {
                let cache = environment.data_dir.join("codex-runtime");
                tokio::fs::create_dir_all(&cache).await?;
                for name in [
                    "codex.exe",
                    "codex-code-mode-host.exe",
                    "codex-command-runner.exe",
                    "codex-windows-sandbox-setup.exe",
                ] {
                    let source = candidate.parent().unwrap().join(name);
                    let source_meta = tokio::fs::metadata(&source).await?;
                    let destination = cache.join(name);
                    let copy = tokio::fs::metadata(&destination)
                        .await
                        .map_or(true, |metadata| {
                            metadata.len() != source_meta.len()
                                || metadata.modified().ok() != source_meta.modified().ok()
                        });
                    if copy {
                        tokio::fs::copy(&source, &destination).await?;
                        let modified = source_meta.modified()?;
                        tokio::fs::File::open(&destination)
                            .await?
                            .into_std()
                            .await
                            .set_modified(modified)?;
                    }
                }
                return validate_executable(&cache.join("codex.exe"));
            }
            return validate_executable(&candidate);
        }
    }
    #[cfg(not(windows))]
    let _ = environment;
    crate::server::codex::executable()
}

fn validate_executable(path: &Path) -> Result<PathBuf, ApiError> {
    let metadata = std::fs::metadata(path)?;
    if !metadata.is_file() {
        return Err(ApiError::new(
            400,
            "CODEX_APP",
            "Codex executable is not a regular file",
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o111 == 0 {
            return Err(ApiError::new(
                400,
                "CODEX_APP",
                "Codex executable is not runnable",
            ));
        }
    }
    Ok(path.to_owned())
}

pub async fn discover_ports(preferred: u16) -> Vec<u16> {
    let mut ports = vec![preferred];
    #[cfg(unix)]
    let output = command("/bin/ps").args(["-axo", "command="]).output().await;
    #[cfg(windows)]
    let output = command("powershell.exe").args(["-NoLogo","-NoProfile","-NonInteractive","-Command",
        "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(Codex|ChatGPT)\\.exe$' } | Select-Object -ExpandProperty CommandLine"]).output().await;
    if let Ok(output) = output {
        if output.status.success() {
            for line in String::from_utf8_lossy(&output.stdout).lines() {
                if !(line.contains("/ChatGPT.app/")
                    || line.contains("/Codex.app/")
                    || line.contains("/chatgpt/")
                    || line.to_lowercase().contains("codex.exe"))
                {
                    continue;
                }
                if let Some(tail) = line.split("--remote-debugging-port=").nth(1) {
                    let number: String = tail.chars().take_while(|c| c.is_ascii_digit()).collect();
                    if let Ok(port) = number.parse::<u16>() {
                        if port > 0 && !ports.contains(&port) {
                            ports.push(port);
                        }
                    }
                }
            }
        }
    }
    ports
}

pub async fn main_targets(client: &reqwest::Client, port: u16) -> Result<Vec<Value>, ApiError> {
    page_targets(client, port, super::cdp::is_main_target).await
}

pub async fn avatar_targets(client: &reqwest::Client, port: u16) -> Result<Vec<Value>, ApiError> {
    page_targets(client, port, super::cdp::is_avatar_target).await
}

async fn page_targets(
    client: &reqwest::Client,
    port: u16,
    predicate: fn(&Value) -> bool,
) -> Result<Vec<Value>, ApiError> {
    let response = client
        .get(format!("http://127.0.0.1:{port}/json/list"))
        .send()
        .await
        .map_err(|error| {
            if error.is_connect() {
                ApiError::new(502, "CDP_CONNECT", error.to_string())
            } else {
                error.into()
            }
        })?;
    let value: Value = response.error_for_status()?.json().await?;
    let targets = value
        .as_array()
        .ok_or_else(|| ApiError::new(502, "CDP_TARGETS", "Codex target list is not an array"))?;
    let mut selected = Vec::new();
    for target in targets.iter().filter(|target| predicate(target)) {
        let websocket = target["webSocketDebuggerUrl"].as_str().ok_or_else(|| {
            ApiError::new(502, "CDP_TARGETS", "Codex target has no WebSocket URL")
        })?;
        super::cdp::validate_websocket(websocket, port)?;
        selected.push(target.clone());
    }
    Ok(selected)
}

pub async fn discover_port(client: &reqwest::Client, preferred: u16) -> Option<u16> {
    for port in discover_ports(preferred).await {
        if let Ok(targets) = main_targets(client, port).await {
            if !targets.is_empty() {
                return Some(port);
            }
        }
    }
    None
}

pub async fn codex_running(options: &Options) -> bool {
    #[cfg(unix)]
    {
        let _ = options;
        for name in ["ChatGPT", "Codex"] {
            if let Ok(status) = command("/usr/bin/pgrep")
                .args(["-x", name])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .await
            {
                if status.success() {
                    return true;
                }
            }
        }
        false
    }
    #[cfg(windows)]
    {
        let Ok(executable) = executable(options).await else {
            return false;
        };
        crate::windows_codex::windows_codex_processes(&executable)
            .await
            .is_ok_and(|processes| !processes.is_empty())
    }
}

pub async fn launch_tcp(
    executable: &Path,
    options: &Options,
    environment: &Environment,
) -> Result<ManagedProcess, ApiError> {
    #[cfg(target_os = "macos")]
    {
        let app = executable
            .parent()
            .and_then(Path::parent)
            .and_then(Path::parent)
            .filter(|path| path.extension().is_some_and(|v| v == "app"))
            .ok_or_else(|| {
                ApiError::new(
                    400,
                    "CODEX_APP",
                    "Codex application executable is outside an App bundle",
                )
            })?;
        let mut cmd = command("/usr/bin/open");
        // GUI 的语言取自系统设置，避免继承构建终端的语言。
        for (key, _) in std::env::vars() {
            if key == "LANG" || key == "LANGUAGE" || key.starts_with("LC_") {
                cmd.env_remove(key);
            }
        }
        // Codex 启动时会重新开启 Sparkle 的自动检查。
        if std::env::var("CODEX_SPARKLE_ENABLED").as_deref() == Ok("false")
            || super::config::codex_auto_update_check_disabled(environment.preferences_file.as_deref())
                .await
        {
            cmd.args(["--env", "CODEX_SPARKLE_ENABLED=false"]);
        }
        for (name, value) in native_cli_environment(environment).await? {
            let mut setting = std::ffi::OsString::from(format!("{name}="));
            setting.push(value);
            cmd.arg("--env").arg(setting);
        }
        cmd.args(["-W", "-n", "-a"])
            .arg(app)
            .arg("--args")
            .arg(format!("--user-data-dir={}", environment.profile.display()))
            .arg("--remote-debugging-address=127.0.0.1")
            .arg(format!("--remote-debugging-port={}", options.port))
            .arg(format!(
                "--remote-allow-origins=http://127.0.0.1:{}",
                options.port
            ))
            .arg("--disable-features=LocalNetworkAccessForSubframeNavigations")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        Ok(ManagedProcess::Child(cmd.spawn()?))
    }
    #[cfg(not(target_os = "macos"))]
    {
        #[cfg(windows)]
        let disable_auto_update =
            super::config::codex_auto_update_disabled(environment.preferences_file.as_deref())
                .await?;
        #[cfg(windows)]
        let mut alias = None;
        #[cfg(windows)]
        if crate::windows_codex::is_store_install(executable) {
            if disable_auto_update {
                alias = crate::windows_codex::codex_execution_alias(executable).await?;
            }
            if alias.is_none() {
                if disable_auto_update {
                    eprintln!("Codex 应用包未声明启动别名，本次启动无法停用内置更新器。");
                }
                let pid = crate::windows_codex::activate_windows_codex(
                    executable,
                    &environment.profile,
                    options.port,
                )
                .await?;
                return Ok(ManagedProcess::Activated {
                    pid,
                    executable: executable.into(),
                    profile: environment.profile.clone(),
                });
            }
        }
        #[cfg(not(windows))]
        let alias: Option<PathBuf> = None;
        let mut child = command(alias.as_deref().unwrap_or(executable));
        if alias.is_none() {
            child.envs(native_cli_environment(environment).await?);
        }
        #[cfg(windows)]
        if disable_auto_update {
            child.env("CODEX_SPARKLE_ENABLED", "false");
        }
        child
            .arg(format!("--user-data-dir={}", environment.profile.display()))
            .arg("--remote-debugging-address=127.0.0.1")
            .arg(format!("--remote-debugging-port={}", options.port))
            .arg(format!(
                "--remote-allow-origins=http://127.0.0.1:{}",
                options.port
            ))
            .arg("--disable-features=LocalNetworkAccessForSubframeNavigations")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        Ok(ManagedProcess::Child(child.spawn()?))
    }
}

#[cfg(unix)]
pub async fn launch_pipe(
    executable: &Path,
    environment: &Environment,
) -> Result<(Child, Connection), ApiError> {
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    fn pipe() -> std::io::Result<(OwnedFd, OwnedFd)> {
        let mut fds = [-1; 2];
        // 每个 FD 只交给一个 OwnedFd；spawn 后父进程关闭子端，EOF 才能准确传播。
        if unsafe { libc::pipe(fds.as_mut_ptr()) } != 0 {
            return Err(std::io::Error::last_os_error());
        }
        unsafe {
            libc::fcntl(fds[0], libc::F_SETFD, libc::FD_CLOEXEC);
            libc::fcntl(fds[1], libc::F_SETFD, libc::FD_CLOEXEC);
        }
        Ok(unsafe { (OwnedFd::from_raw_fd(fds[0]), OwnedFd::from_raw_fd(fds[1])) })
    }
    let (child_read, parent_write) = pipe()?;
    let (parent_read, child_write) = pipe()?;
    // 先复制到高位，避免原 FD 恰为 3/4 时 dup2 相互覆盖。
    let read_fd = unsafe { libc::fcntl(child_read.as_raw_fd(), libc::F_DUPFD_CLOEXEC, 10) };
    let write_fd = unsafe { libc::fcntl(child_write.as_raw_fd(), libc::F_DUPFD_CLOEXEC, 10) };
    if read_fd < 0 || write_fd < 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    let read_fd = unsafe { OwnedFd::from_raw_fd(read_fd) };
    let write_fd = unsafe { OwnedFd::from_raw_fd(write_fd) };
    let (read_raw, write_raw) = (read_fd.as_raw_fd(), write_fd.as_raw_fd());
    let mut cmd = command(executable);
    #[cfg(target_os = "macos")]
    if super::config::codex_auto_update_check_disabled(environment.preferences_file.as_deref()).await {
        cmd.env("CODEX_SPARKLE_ENABLED", "false");
    }
    cmd.envs(native_cli_environment(environment).await?);
    cmd.arg(format!("--user-data-dir={}", environment.profile.display()))
        .args([
            "--remote-debugging-pipe",
            "--disable-features=LocalNetworkAccessForSubframeNavigations",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    unsafe {
        cmd.pre_exec(move || {
            if libc::dup2(read_raw, 3) < 0 || libc::dup2(write_raw, 4) < 0 {
                return Err(std::io::Error::last_os_error());
            }
            libc::fcntl(3, libc::F_SETFD, 0);
            libc::fcntl(4, libc::F_SETFD, 0);
            Ok(())
        });
    }
    let child = cmd.spawn()?;
    drop(child_read);
    drop(child_write);
    drop(read_fd);
    drop(write_fd);
    let reader = tokio::fs::File::from_std(std::fs::File::from(parent_read));
    let writer = tokio::fs::File::from_std(std::fs::File::from(parent_write));
    Ok((child, Connection::pipe(reader, writer)))
}

#[cfg(windows)]
pub async fn launch_pipe(_: &Path, _: &Environment) -> Result<(Child, Connection), ApiError> {
    Err(ApiError::new(
        400,
        "CDP_TRANSPORT",
        "Windows Codex uses TCP remote debugging",
    ))
}

pub async fn open_external(value: &str, reveal: bool) -> Result<(), ApiError> {
    #[cfg(target_os = "macos")]
    let mut cmd = command("/usr/bin/open");
    #[cfg(target_os = "macos")]
    if reveal {
        cmd.arg("-R");
    }
    #[cfg(target_os = "linux")]
    let mut cmd = command("xdg-open");
    #[cfg(windows)]
    let mut cmd = command("explorer.exe");
    #[cfg(windows)]
    if reveal {
        cmd.arg("/select,");
    }
    #[cfg(target_os = "linux")]
    let _ = reveal;
    let status = cmd
        .arg(value)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .status()
        .await?;
    if !status.success() {
        return Err(ApiError::new(
            502,
            "OPEN_FAILED",
            "System rejected the open request",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn ultrafast_restart_matches_only_the_connected_core_launch() {
        let app = Path::new("/fixture/Test Codex.app");
        let executable = app.join("Contents/MacOS/Codex");
        let core = app.join(MACOS_CLI_PATHS[0]);
        let helper = app.join("Contents/Frameworks/Codex Helper");
        let browser = format!(
            "  100 1 {} --remote-debugging-port=3456",
            executable.display()
        );
        let utility = format!(
            "  101 100 {} --utility-sub-type=node.mojom.NodeService",
            helper.display()
        );
        let direct = format!("  102 101 {} -c fixture=true app-server", core.display());
        let proxied = format!("  102 103 {} app-server", core.display());
        let proxy = "  103 101 /fixture/data/native-cli/codex-panel-cli-proxy app-server";

        let matches = |listeners: &str, rows: &str| {
            macos_core_needs_restart(listeners, rows, app, &executable, 3456, false)
        };
        let bundled =
            |rows: &str| macos_core_needs_restart("100\n", rows, app, &executable, 3456, true);
        assert!(!bundled(&format!("{browser}\n{utility}\n{direct}")));
        assert!(bundled(&format!(
            "{browser}\n{utility}\n{proxy}\n{proxied}"
        )));
        assert!(!bundled(&format!(
            "{browser}\n{utility}\n{proxy}\n{direct}"
        )));
        assert!(matches(
            "100\n101\n",
            &format!("{browser}\n{utility}\n{direct}")
        ));
        assert!(!matches(
            "101\n",
            &format!("{browser}\n{utility}\n{direct}")
        ));
        assert!(!matches(
            "100\n",
            &format!("{browser}\n{utility}\n{proxy}\n{proxied}")
        ));
        assert!(!matches(
            "100\n",
            &format!("{}\n{utility}\n{direct}", browser.replace("3456", "34560"))
        ));
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn bundled_cua_starts_without_proxy_and_reads_an_offline_tab() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let app = root.join("Test Host.app");
        let node = app.join("Contents/Resources/cua_node/bin/node");
        let repl = app.join("Contents/Resources/cua_node/bin/node_repl");
        let executable = app.join("Contents/MacOS/Host.mjs");
        std::fs::create_dir_all(repl.parent().unwrap()).unwrap();
        std::fs::create_dir_all(executable.parent().unwrap()).unwrap();
        std::fs::write(&node, b"fixture").unwrap();
        std::fs::write(&repl, b"fixture").unwrap();
        std::fs::set_permissions(&node, std::fs::Permissions::from_mode(0o700)).unwrap();
        std::fs::set_permissions(&repl, std::fs::Permissions::from_mode(0o700)).unwrap();
        std::fs::write(
            &executable,
            concat!(
                include_str!("../../tests/fixtures/iab-host.mjs"),
                include_str!("../../tests/iab-smoke.mjs"),
            ),
        )
        .unwrap();
        std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700)).unwrap();
        let preferences = root.join("preferences.json");
        std::fs::write(&preferences, br#"{"customProviderUltrafast":true}"#).unwrap();
        let options = Options::parse(&["--app-path".into(), app.display().to_string()]).unwrap();
        let host = Environment {
            app_root: root.into(),
            data_dir: root.join("data"),
            runtime_file: None,
            preferences_file: Some(preferences),
            profile: root.join("profile"),
            panel_port: 1,
            token: None,
            secret: None,
            version: "fixture".into(),
            capability: "fixture".into(),
            codex_executable: Some(root.join("codex")),
            ultrafast_supported: true,
            bundled_cua: options.has_bundled_cua(),
        };
        // TCP 和 pipe 启动共用的环境必须留给宿主自行选择 CLI。
        assert!(native_cli_environment(&host).await.unwrap().is_empty());
        assert!(!ultrafast_restart_required(&options, &host).await);
        let prefs = host.renderer_preferences().await;
        assert_eq!(prefs["bundledCua"], true);
        assert_eq!(prefs["customProviderUltrafast"], true);
        assert_eq!(prefs["storeCatalogOnly"], false);

        let (mut child, connection) = launch_pipe(&executable, &host).await.unwrap();
        assert!(child.wait().await.unwrap().success());
        connection.close();
        let result = std::fs::read(executable.with_file_name("result.json")).unwrap();
        let page: Value = serde_json::from_slice(&result).unwrap();
        assert_eq!(page["title"], "Example Domain");
        assert!(!host.data_dir.join("native-cli").exists());
    }

    #[tokio::test]
    async fn native_cli_alias_is_scoped_to_the_enabled_app_environment() {
        let directory = tempfile::tempdir().unwrap();
        let cli = directory.path().join("codex");
        let preferences = directory.path().join("preferences.json");
        tokio::fs::write(&cli, b"fixture CLI").await.unwrap();
        tokio::fs::write(&preferences, br#"{"customProviderUltrafast":false}"#)
            .await
            .unwrap();
        let environment = Environment {
            app_root: directory.path().into(),
            data_dir: directory.path().join("data"),
            runtime_file: None,
            preferences_file: Some(preferences.clone()),
            profile: directory.path().join("profile"),
            panel_port: 1,
            token: None,
            secret: None,
            version: "fixture".into(),
            capability: "fixture".into(),
            codex_executable: Some(cli.clone()),
            ultrafast_supported: true,
            bundled_cua: false,
        };
        assert!(native_cli_environment(&environment)
            .await
            .unwrap()
            .is_empty());
        tokio::fs::write(&preferences, br#"{"customProviderUltrafast":true}"#)
            .await
            .unwrap();
        let values = native_cli_environment(&environment).await.unwrap();
        let alias = values
            .iter()
            .find(|(key, _)| key == "CODEX_CLI_PATH")
            .unwrap()
            .1
            .clone();
        assert!(Path::new(&alias).starts_with(&environment.data_dir));
        assert_eq!(
            Path::new(&alias).file_stem().unwrap(),
            "codex-panel-cli-proxy"
        );
        assert_eq!(
            tokio::fs::read(&alias).await.unwrap(),
            tokio::fs::read(std::env::current_exe().unwrap())
                .await
                .unwrap()
        );
        assert_eq!(native_cli_environment(&environment).await.unwrap(), values);
        let store = Environment {
            ultrafast_supported: false,
            ..environment
        };
        assert!(native_cli_environment(&store).await.unwrap().is_empty());
        assert_eq!(store.renderer_preferences().await["storeCatalogOnly"], true);
        assert_eq!(
            store.renderer_preferences().await["customProviderUltrafast"],
            true
        );
        assert_eq!(
            tokio::fs::read(&preferences).await.unwrap(),
            br#"{"customProviderUltrafast":true}"#
        );
    }
}
