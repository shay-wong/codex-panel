use crate::{models, models_adapter, ApiError};
use futures_util::FutureExt;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::ExitStatus,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, Command},
    sync::{oneshot, Mutex},
    task::JoinSet,
    time::Instant,
};

const SPEED_REQUEST_LIMIT: Duration = Duration::from_secs(9);

pub fn is_proxy_alias(executable: &std::path::Path) -> bool {
    executable
        .file_stem()
        .is_some_and(|name| name == "codex-panel-cli-proxy")
}

struct SpeedChoice {
    scope: String,
    path: PathBuf,
    tier: Value,
}

#[derive(Clone)]
struct Settings {
    real: PathBuf,
    data: PathBuf,
    preferences: PathBuf,
}

impl Settings {
    fn read() -> Result<Self, ApiError> {
        let path = |name| {
            let value = std::env::var_os(name)
                .map(PathBuf::from)
                .filter(|path| path.is_absolute())
                .ok_or_else(|| {
                    ApiError::new(
                        400,
                        "NATIVE_CLI_PATH",
                        format!("{name} must be an absolute path"),
                    )
                })?;
            Ok::<_, ApiError>(value)
        };
        let settings = Self {
            real: path("CODEX_PANEL_NATIVE_CLI_REAL")?,
            data: path("CODEX_PANEL_NATIVE_CLI_DATA")?,
            preferences: path("CODEX_PANEL_NATIVE_CLI_PREFERENCES")?,
        };
        if std::fs::canonicalize(&settings.real)?
            == std::fs::canonicalize(std::env::current_exe()?)?
        {
            return Err(ApiError::new(
                400,
                "NATIVE_CLI_PATH",
                "Native CLI proxy cannot invoke itself",
            ));
        }
        Ok(settings)
    }
}

fn command(settings: &Settings, args: &[String]) -> Command {
    let mut command = Command::new(&settings.real);
    command.args(args).kill_on_drop(true);
    // 子核心与目录读取只运行真实 CLI，避免继承代理入口后递归调用自身。
    for (name, _) in std::env::vars_os() {
        let key = name.to_string_lossy();
        if key.starts_with("CODEX_PANEL_")
            || key.starts_with("CODEX_TASKBOARD_")
            || key == "CODEX_CLI_PATH"
        {
            command.env_remove(name);
        }
    }
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
}

fn stdio_server(args: &[String]) -> bool {
    let Some(index) = args.iter().position(|arg| arg == "app-server") else {
        return false;
    };
    let tail = &args[index + 1..];
    if tail.first().is_some_and(|arg| !arg.starts_with('-')) {
        return false;
    }
    if let Some(index) = tail.iter().position(|arg| arg == "--listen") {
        return tail.get(index + 1).is_some_and(|value| value == "stdio://");
    }
    !tail
        .iter()
        .any(|arg| arg.starts_with("--listen=") && arg != "--listen=stdio://")
}

fn exit_code(status: ExitStatus) -> i32 {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        status
            .code()
            .unwrap_or_else(|| 128 + status.signal().unwrap_or(1))
    }
    #[cfg(not(unix))]
    status.code().unwrap_or(1)
}

async fn terminated() -> Result<(), std::io::Error> {
    #[cfg(unix)]
    {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
        tokio::select! { result = tokio::signal::ctrl_c() => result, _ = term.recv() => Ok(()) }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await
}

async fn stop(child: &mut Child) -> Result<ExitStatus, std::io::Error> {
    #[cfg(unix)]
    if let Some(pid) = child.id() {
        unsafe {
            libc::kill(pid as i32, libc::SIGTERM);
        }
    }
    #[cfg(not(unix))]
    child.start_kill()?;
    match tokio::time::timeout(Duration::from_secs(5), child.wait()).await {
        Ok(status) => status,
        Err(_) => {
            child.start_kill()?;
            child.wait().await
        }
    }
}

pub async fn run(args: &[String]) -> Result<i32, ApiError> {
    let settings = Settings::read()?;
    if stdio_server(args) {
        return run_stdio(settings, args, tokio::io::stdin(), tokio::io::stdout()).await;
    }
    // 版本、帮助及其他子命令不解析输出，沿用真实 CLI 的标准流和退出码。
    let mut child = command(&settings, args).spawn()?;
    let status = tokio::select! {
        status = child.wait() => status?,
        result = terminated() => { result?; stop(&mut child).await? },
    };
    Ok(exit_code(status))
}

type PrivateRequests = HashMap<String, Option<oneshot::Sender<Value>>>;

fn deliver_private(pending: &mut PrivateRequests, message: Value) -> bool {
    if message.get("method").is_some() {
        return false;
    }
    let Some(id) = message["id"].as_str() else {
        return false;
    };
    let Some(sender) = pending.get_mut(id) else {
        return false;
    };
    if let Some(sender) = sender.take() {
        let _ = sender.send(message);
    }
    true
}

struct Proxy {
    settings: Settings,
    input: Mutex<Option<ChildStdin>>,
    output: Mutex<Box<dyn AsyncWrite + Send + Unpin>>,
    pending: Mutex<PrivateRequests>,
    private_prefix: String,
    status: Mutex<Value>,
}

impl Proxy {
    async fn send(&self, bytes: &[u8]) -> Result<(), ApiError> {
        let mut input = self.input.lock().await;
        let input = input
            .as_mut()
            .ok_or_else(|| ApiError::new(502, "NATIVE_CLI_PIPE", "Native CLI input is closed"))?;
        input.write_all(bytes).await?;
        input.flush().await?;
        Ok(())
    }

    async fn publish(&self, bytes: &[u8]) -> Result<(), ApiError> {
        let mut output = self.output.lock().await;
        output.write_all(bytes).await?;
        output.flush().await?;
        Ok(())
    }

    async fn query(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, ApiError> {
        let id = format!("{}{}", self.private_prefix, uuid::Uuid::new_v4());
        let (send, receive) = oneshot::channel();
        self.pending.lock().await.insert(id.clone(), Some(send));
        let request = json!({"id":id,"method":method,"params":params});
        if let Err(error) = self.send(&line(&request)?).await {
            self.pending.lock().await.remove(&id);
            return Err(error);
        }
        let result = async {
            let response = tokio::time::timeout(timeout, receive)
                .await
                .map_err(|_| {
                    ApiError::new(
                        504,
                        "NATIVE_CLI_THREAD",
                        format!("Timed out waiting for {method}"),
                    )
                })?
                .map_err(|_| {
                    ApiError::new(
                        502,
                        "NATIVE_CLI_THREAD",
                        format!("Native CLI exited during {method}"),
                    )
                })?;
            if response.get("error").is_some() {
                return Err(ApiError::new(
                    502,
                    "NATIVE_CLI_THREAD",
                    response["error"]["message"]
                        .as_str()
                        .unwrap_or("Native CLI request failed"),
                ));
            }
            Ok(response["result"].clone())
        }
        .await;
        // 已发出的内部 ID 保留到连接结束，超时或重复响应也不能泄漏到原生客户端。
        if let Some(sender) = self.pending.lock().await.get_mut(&id) {
            *sender = None;
        }
        result
    }
}

async fn speed_enabled(preferences: &Path) -> Result<bool, ApiError> {
    let prefs = models::read_json(preferences, Value::Null).await?;
    Ok(prefs["customProviderUltrafast"] == true)
}

// 两条传输路径只替换查询方式，模型范围、档位保存和超时规则保持一致。
pub(crate) struct RequestSpeeds<'a, Q> {
    pub data: &'a Path,
    pub preferences: &'a Path,
    pub query: Q,
}

impl<Q, F> RequestSpeeds<'_, Q>
where
    Q: Fn(&'static str, Value, Duration) -> F,
    F: std::future::Future<Output = Result<Value, ApiError>>,
{
    async fn request_speed_scope(&self, params: &Value) -> Result<Option<String>, ApiError> {
        if !speed_enabled(self.preferences).await? {
            return Ok(None);
        }
        // 预热会话也能通过 thread/read 取得实际模型和服务商。协作模式显式指定的模型优先。
        let thread = if let Some(id) = params["threadId"].as_str() {
            (self.query)(
                "thread/read",
                json!({"threadId":id,"includeTurns":false}),
                Duration::from_secs(3),
            )
            .await?["thread"]
                .clone()
        } else {
            Value::Null
        };
        let Some(model) = params["collaborationMode"]["settings"]["model"]
            .as_str()
            .or(params["model"].as_str())
            .or(thread["model"].as_str())
        else {
            return Ok(None);
        };
        if !models::panel_speed_model(model) {
            return Ok(None);
        }
        let cwd = params["cwd"]
            .as_str()
            .filter(|path| !path.is_empty())
            .or_else(|| thread["cwd"].as_str().filter(|path| !path.is_empty()));
        let response = (self.query)(
            "config/read",
            json!({"cwd":cwd,"includeLayers":false}),
            Duration::from_secs(3),
        )
        .await?;
        let config = &response["config"];
        let provider = thread["modelProvider"]
            .as_str()
            .or(config["model_provider"].as_str());
        let Some(provider) = provider.filter(|name| *name != "openai") else {
            return Ok(None);
        };
        let Some(url) = config["model_providers"][provider]["base_url"]
            .as_str()
            .and_then(|address| reqwest::Url::parse(address).ok())
            .filter(|url| matches!(url.scheme(), "http" | "https"))
        else {
            return Ok(None);
        };
        let Some(host) = url.host_str() else {
            return Ok(None);
        };
        let host = host.trim_end_matches('.');
        if ["openai.com", "chatgpt.com"]
            .iter()
            .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
        {
            return Ok(None);
        }
        // 档位按会话、服务商端点和模型隔离。同一模型在不同会话中的选择不能互相覆盖。
        // 目录只保存摘要和档位，不落盘配置中的 URL 或凭据。
        let thread_id = params["threadId"].as_str().filter(|id| !id.is_empty());
        let key = models::panel_speed_scope(thread_id, provider, url.as_str(), model);
        if params.get("tier").is_some() {
            // 草稿不写共享文件。新会话只能接收同一服务商、端点及模型下确认过的选择。
            let expected = if params["fromDraft"] == true {
                models::panel_speed_scope(None, provider, url.as_str(), model)
            } else {
                key.clone()
            };
            if thread_id.is_none() || params["scope"].as_str() != Some(expected.as_str()) {
                return Ok(None);
            }
        }
        Ok(Some(key))
    }

    async fn resolve_request_speed(&self, params: &Value) -> Result<Option<SpeedChoice>, ApiError> {
        let Some(key) = self.request_speed_scope(params).await? else {
            return Ok(None);
        };
        let path = self.data.join("request-speed").join(format!("{key}.json"));
        let tier = if let Some(tier) = params.get("tier") {
            if !(tier.is_null() || tier == "priority" || tier == "ultrafast") {
                return Err(ApiError::new(400, "REQUEST_SPEED", "Unknown request speed"));
            }
            tier.clone()
        } else if params["threadId"].as_str().is_none_or(str::is_empty) {
            Value::Null
        } else {
            models::read_json(&path, Value::Null).await?
        };
        Ok(Some(SpeedChoice {
            scope: key,
            path,
            tier,
        }))
    }

    pub(crate) async fn request_speed(
        &self,
        params: &Value,
        deadline: Instant,
    ) -> Result<Value, ApiError> {
        if params["forTurn"] == true && !self.has_request_speeds().await {
            return Ok(Value::Null);
        }
        check_speed_deadline(deadline)?;
        let selection = tokio::time::timeout_at(deadline, self.resolve_request_speed(params))
            .await
            .map_err(|_| request_speed_timeout())??;
        let saving = params.get("tier").is_some();
        let Some(choice) = selection else {
            return if saving {
                Err(ApiError::new(
                    409,
                    "REQUEST_SPEED",
                    "Provider or model changed",
                ))
            } else {
                Ok(Value::Null)
            };
        };
        if saving {
            self.save_request_speed(&choice, deadline).await?;
        }
        Ok(json!({"scope":choice.scope,"tier":choice.tier}))
    }

    async fn save_request_speed(
        &self,
        choice: &SpeedChoice,
        deadline: Instant,
    ) -> Result<(), ApiError> {
        check_speed_deadline(deadline)?;
        let path = choice.path.clone();
        let staged = if choice.tier.is_null() {
            None
        } else {
            tokio::fs::create_dir_all(self.data.join("request-speed")).await?;
            let staged = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
            models::atomic_json(&staged, &choice.tier).await?;
            Some(staged)
        };
        // 临时文件准备完成后，在实际改动档位的线程上再次检查截止时间。
        tokio::task::spawn_blocking(move || {
            if let Some(staged) = staged {
                let result = check_speed_deadline(deadline)
                    .and_then(|()| std::fs::rename(&staged, &path).map_err(ApiError::from));
                if result.is_err() {
                    let _ = std::fs::remove_file(staged);
                }
                return result;
            }
            check_speed_deadline(deadline)?;
            match std::fs::remove_file(&path) {
                Ok(()) => Ok(()),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
                Err(error) => Err(error.into()),
            }
        })
        .await
        .map_err(task_error)?
    }

    async fn has_request_speeds(&self) -> bool {
        // 选回默认后目录可能为空，此时发送不需要向核心查询会话和配置。
        match tokio::fs::read_dir(self.data.join("request-speed")).await {
            Ok(mut entries) => matches!(entries.next_entry().await, Ok(Some(_))),
            Err(_) => false,
        }
    }
}

impl Proxy {
    async fn request_speed(&self, params: &Value, deadline: Instant) -> Result<Value, ApiError> {
        RequestSpeeds {
            data: &self.settings.data,
            preferences: &self.settings.preferences,
            query: |method, params, timeout| self.query(method, params, timeout),
        }
        .request_speed(params, deadline)
        .await
    }

    async fn forward_turn(&self, raw: Vec<u8>, mut message: Value) -> Result<(), ApiError> {
        let params = &message["params"];
        // 当前轮次已有原生选择时沿用它。逐轮覆盖也适用于先预热、后在草稿中选档的情况。
        if params["serviceTierForTurn"].is_null()
            && params["serviceTier"].is_null()
            && params["threadId"].is_string()
        {
            let selection = json!({"threadId":params["threadId"],"model":params["model"],
                "collaborationMode":params["collaborationMode"],"cwd":params["cwd"],"forTurn":true});
            match self
                .request_speed(&selection, request_speed_deadline(&selection))
                .await
            {
                Ok(choice) if matches!(choice["tier"].as_str(), Some("priority" | "ultrafast")) => {
                    message["params"]["serviceTierForTurn"] = choice["tier"].clone();
                    self.send(&line(&message)?).await?;
                    self.record(&message, false).await;
                    return Ok(());
                }
                Err(error) => eprintln!("无法读取自定义服务的请求速度：{error}"),
                _ => (),
            }
        }
        self.send(&raw).await?;
        self.record(&message, false).await;
        Ok(())
    }

    async fn prepare(&self, message: &mut Value) -> Result<bool, ApiError> {
        if !speed_enabled(&self.settings.preferences).await? {
            return Ok(false);
        }
        let params = &message["params"];
        if !params.is_object() || explicit_catalog(&params["config"]) {
            return Ok(false);
        }
        let mut cwd = params["cwd"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);
        let mut provider = params["modelProvider"]
            .as_str()
            .or_else(|| params["config"]["model_provider"].as_str())
            .map(str::to_owned);
        if message["method"] == "thread/resume" && (cwd.is_none() || provider.is_none()) {
            let id = params["threadId"].as_str().ok_or_else(|| {
                ApiError::new(400, "NATIVE_CLI_THREAD", "Missing resumed thread ID")
            })?;
            let response = self
                .query(
                    "thread/read",
                    json!({"threadId":id,"includeTurns":false}),
                    Duration::from_secs(30),
                )
                .await?;
            let thread = &response["thread"];
            cwd = cwd.or_else(|| thread["cwd"].as_str().map(PathBuf::from));
            provider = provider.or_else(|| thread["modelProvider"].as_str().map(str::to_owned));
        }
        let cwd = match cwd {
            Some(cwd) => cwd,
            None if message["method"] == "thread/resume" => {
                return Err(ApiError::new(
                    502,
                    "NATIVE_CLI_THREAD",
                    "Resumed thread has no workspace",
                ));
            }
            None => std::env::current_dir()?,
        };
        let path = models_adapter::prepare_session_catalog(
            &self.settings.real,
            &self.settings.data,
            &cwd,
            provider.as_deref(),
        )
        .await?;
        let params = message["params"].as_object_mut().unwrap();
        let config = params.entry("config").or_insert(Value::Null);
        if config.is_null() {
            *config = json!({});
        }
        config["model_catalog_json"] = json!(path);
        Ok(true)
    }

    async fn record(&self, message: &Value, applied: bool) {
        let method = message["method"].as_str().unwrap_or("");
        if !matches!(method, "thread/start" | "thread/resume" | "turn/start") {
            return;
        }
        let mut status = self.status.lock().await;
        status["lastMethod"] = json!(method);
        if applied {
            status["catalogApplied"] = json!(true);
            status["catalogApplications"] =
                json!(status["catalogApplications"].as_u64().unwrap_or(0) + 1);
        }
        status["serviceTier"] = message["params"]["serviceTierForTurn"]
            .as_str()
            .or(message["params"]["serviceTier"].as_str())
            .filter(|tier| {
                matches!(
                    *tier,
                    "default" | "standard" | "priority" | "ultrafast" | "flex" | "auto"
                )
            })
            .map_or(Value::Null, |tier| json!(tier));
        let result = async {
            tokio::fs::create_dir_all(&self.settings.data).await?;
            let path = self.settings.data.join("native-cli-status.json");
            let temporary = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
            tokio::fs::write(&temporary, serde_json::to_vec(&*status)?).await?;
            let result = tokio::fs::rename(&temporary, path).await;
            if result.is_err() {
                let _ = tokio::fs::remove_file(temporary).await;
            }
            result?;
            Ok::<_, ApiError>(())
        }
        .await;
        if let Err(error) = result {
            eprintln!("Native CLI status: {error}");
        }
    }

    async fn forward(&self, raw: Vec<u8>, mut message: Value) -> Result<(), ApiError> {
        let applied = match self.prepare(&mut message).await {
            Ok(applied) => applied,
            Err(error) => {
                self.record(&message, false).await;
                // 只拒绝准备失败的这一条请求，不能丢弃审批回复或中断其他进行中的轮次。
                return self.publish(&line(&json!({"id":message["id"],"error":{"code":-32000,"message":error.message}}))?).await;
            }
        };
        self.send(&if applied { line(&message)? } else { raw })
            .await?;
        self.record(&message, applied).await;
        Ok(())
    }
}

fn explicit_catalog(config: &Value) -> bool {
    if config.is_null() {
        return false;
    }
    let Some(config) = config.as_object() else {
        return true;
    };
    config.keys().any(|key| {
        key == "model_catalog_json"
            || key == "profile"
            || key == "model_providers"
            || key.starts_with("model_providers.")
    })
}

fn line(value: &Value) -> Result<Vec<u8>, ApiError> {
    let mut bytes = serde_json::to_vec(value)?;
    bytes.push(b'\n');
    Ok(bytes)
}

pub(crate) fn request_speed_deadline(params: &Value) -> Instant {
    let remaining = params["deadlineMs"]
        .as_u64()
        .map_or(SPEED_REQUEST_LIMIT, |ms| {
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default();
            Duration::from_millis(ms)
                .saturating_sub(now)
                .min(SPEED_REQUEST_LIMIT)
        });
    Instant::now() + remaining
}

fn request_speed_timeout() -> ApiError {
    ApiError::new(504, "REQUEST_SPEED", "Request speed timed out")
}

fn check_speed_deadline(deadline: Instant) -> Result<(), ApiError> {
    if Instant::now() >= deadline {
        return Err(request_speed_timeout());
    }
    Ok(())
}

async fn run_stdio(
    settings: Settings,
    args: &[String],
    input: impl AsyncRead + Send + Unpin + 'static,
    output: impl AsyncWrite + Send + Unpin + 'static,
) -> Result<i32, ApiError> {
    let mut child = command(&settings, args)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::inherit())
        .spawn()?;
    let stdout = child.stdout.take().unwrap();
    let proxy = Arc::new(Proxy {
        settings,
        input: Mutex::new(child.stdin.take()),
        output: Mutex::new(Box::new(output)),
        pending: Mutex::new(HashMap::new()),
        private_prefix: format!("panel-native-{}:", uuid::Uuid::new_v4()),
        status: Mutex::new(
            json!({"pid":std::process::id(),"lastMethod":null,"catalogApplied":false,"catalogApplications":0,"serviceTier":null}),
        ),
    });
    let reader = proxy.clone();
    let mut output_task = tokio::spawn(async move {
        let mut stdout = BufReader::new(stdout);
        loop {
            let mut raw = Vec::new();
            if stdout.read_until(b'\n', &mut raw).await? == 0 {
                break;
            }
            if let Ok(message) = serde_json::from_slice::<Value>(&raw) {
                if deliver_private(&mut *reader.pending.lock().await, message) {
                    continue;
                }
            }
            reader.publish(&raw).await?;
        }
        reader.pending.lock().await.clear();
        Ok::<_, ApiError>(())
    });
    let writer = proxy.clone();
    let mut input_task = tokio::spawn(async move {
        let mut input = BufReader::new(input);
        let mut requests = JoinSet::new();
        let mut ordered_speed_or_turn = None;
        loop {
            let mut raw = Vec::new();
            if input.read_until(b'\n', &mut raw).await? == 0 {
                break;
            }
            let message = serde_json::from_slice::<Value>(&raw).unwrap_or(Value::Null);
            let speed =
                message.get("id").is_some() && message["method"] == "codexPanel/requestSpeed";
            let turn = message.get("id").is_some() && message["method"] == "turn/start";
            if speed || turn {
                // 菜单回读等待前面的保存，读取速度偏好不阻塞后续发送。
                let previous = ordered_speed_or_turn.clone();
                let completion = if turn || message["params"].get("tier").is_some() {
                    let (completion, next) = oneshot::channel::<()>();
                    ordered_speed_or_turn = Some(next.map(|_| ()).shared());
                    Some(completion)
                } else {
                    None
                };
                let deadline = speed.then(|| request_speed_deadline(&message["params"]));
                let writer = writer.clone();
                requests.spawn(async move {
                    let _completion = completion;
                    if let Some(previous) = previous {
                        previous.await;
                    }
                    let Some(deadline) = deadline else {
                        return writer.forward_turn(raw, message).await;
                    };
                    let response = match writer.request_speed(&message["params"], deadline).await {
                        Ok(choice) => json!({"id":message["id"],"result":choice}),
                        Err(error) => {
                            json!({"id":message["id"],"error":{"code":-32000,"message":error.message}})
                        }
                    };
                    writer.publish(&line(&response)?).await
                });
            } else if message.get("id").is_some()
                && matches!(
                    message["method"].as_str(),
                    Some("thread/start" | "thread/resume")
                )
            {
                let writer = writer.clone();
                requests.spawn(async move { writer.forward(raw, message).await });
            } else {
                writer.send(&raw).await?;
                writer.record(&message, false).await;
            }
            while let Some(result) = requests.try_join_next() {
                result.map_err(task_error)??;
            }
        }
        while let Some(result) = requests.join_next().await {
            result.map_err(task_error)??;
        }
        // ChildStdin 的 shutdown 不关闭文件句柄；必须移出并丢弃才会向核心发送 EOF。
        writer.input.lock().await.take();
        Ok::<_, ApiError>(())
    });
    let mut input_done = false;
    let mut output_done = false;
    let signal = terminated();
    tokio::pin!(signal);
    let result = loop {
        tokio::select! {
            status = child.wait() => break status.map(exit_code).map_err(ApiError::from),
            result = &mut input_task, if !input_done => {
                input_done = true;
                if let Err(error) = result.map_err(task_error).and_then(|value| value) { let _ = stop(&mut child).await; break Err(error); }
            },
            result = &mut output_task, if !output_done => {
                output_done = true;
                if let Err(error) = result.map_err(task_error).and_then(|value| value) { let _ = stop(&mut child).await; break Err(error); }
            },
            result = &mut signal => { result?; break stop(&mut child).await.map(exit_code).map_err(ApiError::from); },
        }
    };
    if !input_done {
        input_task.abort();
        // 等待请求任务释放子进程句柄，避免 CLI 退出时遗留目录读取进程。
        let _ = input_task.await;
    }
    if !output_done {
        output_task.await.map_err(task_error)??;
    }
    result
}

fn task_error(error: tokio::task::JoinError) -> ApiError {
    ApiError::new(502, "NATIVE_CLI_PIPE", error.to_string())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[tokio::test]
    async fn private_response_routing_keeps_issued_ids_after_timeout() {
        let mut pending = PrivateRequests::new();
        let (sent, received) = oneshot::channel();
        pending.insert("panel-native-session:active".into(), Some(sent));
        assert!(!deliver_private(
            &mut pending,
            json!({"id":"panel-native-session:never-issued","result":1})
        ));
        assert!(!deliver_private(
            &mut pending,
            json!({"id":"panel-native-session:active","method":"approval/request"})
        ));
        let active = json!({"id":"panel-native-session:active","result":{"ok":true}});
        assert!(deliver_private(&mut pending, active.clone()));
        assert_eq!(received.await.unwrap(), active);
        assert!(deliver_private(&mut pending, active));
        // 不等待真实 30 秒：移除等待者模拟超时，已发 ID 仍必须吃掉迟到回应。
        let (sent, received) = oneshot::channel();
        pending.insert("panel-native-session:timeout".into(), Some(sent));
        pending
            .get_mut("panel-native-session:timeout")
            .unwrap()
            .take();
        assert!(received.await.is_err());
        assert!(deliver_private(
            &mut pending,
            json!({"id":"panel-native-session:timeout","result":"late"})
        ));
    }

    #[tokio::test]
    async fn proxy_preserves_protocol_and_prepares_only_eligible_catalogs() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let real = root.join("codex-fixture");
        let preferences = root.join("preferences.json");
        let data = root.join("panel");
        tokio::fs::write(&preferences, br#"{"customProviderUltrafast":true}"#)
            .await
            .unwrap();
        tokio::fs::write(&real, r#"#!/usr/bin/env python3
import json,os,sys,time,threading
workspace=os.path.dirname(os.path.realpath(__file__))
if 'debug' in sys.argv and 'models' in sys.argv:
 if os.path.basename(os.getcwd()) == 'broken': print('{invalid')
 else: print(json.dumps({'models':[{'slug':'gpt-6-astra'},{'slug':'gpt-6.3-astra','service_tiers':[{'id':'priority'}]}]}))
 sys.exit(0)
def reply_config(request_id):
 gate=os.path.join(workspace,'slow-config')
 started=os.path.join(workspace,'config-query-started')
 if os.path.isfile(gate) and not os.path.exists(started):
  open(started,'w').close()
  for _ in range(500):
   if not os.path.isfile(gate): break
   time.sleep(.01)
 print(json.dumps({'id':request_id,'result':{'config':{'model_provider':'fixture','model_providers':{'fixture':{'base_url':'http://127.0.0.1:1/v1'}}}}}),flush=True)
sys.stdout.buffer.write(b' { "id": "approval", "method": "item/commandExecution/requestApproval", "params": {} }\n')
sys.stdout.buffer.flush()
for raw in sys.stdin.buffer:
 try: message=json.loads(raw)
 except: message={}
 if message.get('method') == 'thread/read':
  if message['params']['threadId']=='fixture-thread':
   print(json.dumps({'id':message['id']+'-unmatched','result':'unmatched-private-prefix'}),flush=True)
  print(json.dumps({'id':message['id'],'result':{'thread':{'cwd':workspace,'modelProvider':'fixture','model':'gpt-6.1-sol'}}}),flush=True)
 elif message.get('method') == 'config/read':
  threading.Thread(target=reply_config,args=(message['id'],)).start()
 else:
  sys.stdout.buffer.write(raw)
  sys.stdout.buffer.flush()
"#).await.unwrap();
        tokio::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o755))
            .await
            .unwrap();
        let settings = Settings {
            real,
            data: data.clone(),
            preferences: preferences.clone(),
        };
        let (app, proxy_io) = tokio::io::duplex(65536);
        let (input, output) = tokio::io::split(proxy_io);
        let task = tokio::spawn(async move {
            run_stdio(settings, &["app-server".into()], input, output).await
        });
        let (input, mut output) = tokio::io::split(app);
        let mut input = BufReader::new(input);
        let mut receive = String::new();
        input.read_line(&mut receive).await.unwrap();
        assert_eq!(receive, " { \"id\": \"approval\", \"method\": \"item/commandExecution/requestApproval\", \"params\": {} }\n");
        for raw in [
            " { \"id\": \"approval\", \"result\": { \"decision\": \"accept\" } }\n",
            "not-json\n",
            " { \"id\": 9, \"method\": \"model/list\", \"params\": {} }\n",
        ] {
            output.write_all(raw.as_bytes()).await.unwrap();
            receive.clear();
            input.read_line(&mut receive).await.unwrap();
            assert_eq!(receive, raw);
        }
        for (method, params) in [
            (
                "thread/start",
                json!({"cwd":root,"modelProvider":"fixture","config":{"model_reasoning_effort":"high"}}),
            ),
            ("thread/resume", json!({"threadId":"fixture-thread"})),
        ] {
            let request = json!({"id":"public-id","method":method,"params":params,"extra":"keep"});
            output.write_all(&line(&request).unwrap()).await.unwrap();
            receive.clear();
            input.read_line(&mut receive).await.unwrap();
            if method == "thread/resume" {
                let unmatched: Value = serde_json::from_str(&receive).unwrap();
                assert_eq!(unmatched["result"], "unmatched-private-prefix");
                receive.clear();
                input.read_line(&mut receive).await.unwrap();
            }
            let actual: Value = serde_json::from_str(&receive).unwrap();
            assert_eq!(actual["id"], "public-id");
            assert_eq!(actual["extra"], "keep");
            let path = actual["params"]["config"]["model_catalog_json"]
                .as_str()
                .unwrap();
            let catalog: Value =
                serde_json::from_slice(&tokio::fs::read(path).await.unwrap()).unwrap();
            assert!(catalog["models"][0]["service_tiers"]
                .as_array()
                .unwrap()
                .iter()
                .any(|tier| tier["id"] == "ultrafast"));
            let tiers = catalog["models"][1]["service_tiers"].as_array().unwrap();
            assert_eq!(tiers.len(), 2);
            assert_eq!(tiers[0]["id"], "priority");
            assert_eq!(tiers[1]["id"], "ultrafast");
            if method == "thread/start" {
                assert_eq!(actual["params"]["config"]["model_reasoning_effort"], "high");
            }
        }
        // 先预热、再从草稿选档时，最终轮次仍须收到所选速度；重开菜单读回同一值。
        let mut exchange = async |method: &str, params: Value| {
            let message = json!({"id":"speed-check","method":method,"params":params});
            output.write_all(&line(&message).unwrap()).await.unwrap();
            let mut received = String::new();
            input.read_line(&mut received).await.unwrap();
            let reply: Value = serde_json::from_str(&received).unwrap();
            assert_eq!(reply["id"], "speed-check");
            reply
        };
        let method = "codexPanel/requestSpeed";
        let unsent = json!({"model":"gpt-6.3-astra","cwd":root,"threadId":null});
        let draft_scope = exchange(method, unsent.clone()).await["result"]["scope"].clone();
        assert!(draft_scope.is_string());
        let mut bind = json!({"model":"gpt-6.3-astra","cwd":root,"scope":draft_scope,
            "tier":"priority","fromDraft":true});
        assert!(exchange(method, bind.clone()).await.get("error").is_some());
        bind["threadId"] = json!("thread-from-draft");
        bind["model"] = json!("gpt-6.2-sol");
        assert!(exchange(method, bind.clone()).await.get("error").is_some());
        bind["model"] = json!("gpt-6.3-astra");
        let bound = exchange(method, bind).await;
        assert_eq!(bound["result"]["tier"], "priority");
        assert_ne!(bound["result"]["scope"], draft_scope);
        assert!(exchange(method, unsent).await["result"]["tier"].is_null());
        let first = exchange("turn/start", json!({"threadId":"thread-from-draft","model":"gpt-6.3-astra"})).await;
        assert_eq!(first["params"]["serviceTierForTurn"], "priority");
        let draft = json!({"model":"gpt-6.1-sol","threadId":"prewarmed-thread"});
        let initial = exchange(method, draft.clone()).await;
        assert!(initial["result"]["tier"].is_null());
        let scope = &initial["result"]["scope"];
        assert!(scope.is_string());
        let other = exchange(
            method,
            json!({"model":"gpt-6.1-sol","threadId":"other-thread"}),
        )
        .await;
        assert!(other["result"]["tier"].is_null());
        assert_ne!(other["result"]["scope"].as_str(), scope.as_str());
        for tier in [json!("priority"), json!("ultrafast"), Value::Null] {
            let mut select = draft.clone();
            select["scope"] = scope.clone();
            select["tier"] = tier.clone();
            assert_eq!(exchange(method, select).await["result"]["tier"], tier);
            assert_eq!(
                exchange(method, draft.clone()).await["result"]["tier"],
                tier
            );
            let turn = exchange("turn/start", json!({"threadId":"prewarmed-thread"})).await;
            assert_eq!(turn["params"]["serviceTierForTurn"], tier);
        }
        let model = "gpt-6.3-astra";
        let draft = json!({"model":model,"cwd":root,"threadId":"fixture-63"});
        let speed = exchange(method, draft.clone()).await;
        let scope = &speed["result"]["scope"];
        assert!(scope.is_string());
        for tier in ["priority", "ultrafast"] {
            let select =
                json!({"model":model,"cwd":root,"threadId":"fixture-63","scope":scope,"tier":tier});
            assert_eq!(exchange(method, select).await["result"]["tier"], tier);
            assert_eq!(
                exchange(method, draft.clone()).await["result"]["tier"],
                tier
            );
            let turn = exchange("turn/start", json!({"threadId":"fixture-63","model":model})).await;
            assert_eq!(turn["params"]["serviceTierForTurn"], tier);
        }
        let explicit_turn = exchange(
            "turn/start",
            json!({"threadId":"fixture-63","model":model,"serviceTierForTurn":"priority"}),
        )
        .await;
        assert_eq!(explicit_turn["params"]["serviceTierForTurn"], "priority");

        let config_gate = root.join("slow-config");
        let config_started = root.join("config-query-started");
        let wait_for_config = async || {
            tokio::time::timeout(Duration::from_secs(1), async {
                while !config_started.exists() {
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            })
            .await
            .unwrap();
        };
        tokio::fs::write(&config_gate, "").await.unwrap();
        let expires = chrono::Utc::now().timestamp_millis() + 1_500;
        let save = json!({"id":"slow-save","method":method,"params":{
            "cwd":root,"model":model,"threadId":"fixture-63","scope":scope,"tier":null,"deadlineMs":expires
        }});
        output.write_all(&line(&save).unwrap()).await.unwrap();
        wait_for_config().await;
        let list = b"{\"id\":\"while-saving\",\"method\":\"model/list\"}\n";
        output.write_all(list).await.unwrap();
        receive.clear();
        tokio::time::timeout(Duration::from_secs(1), input.read_line(&mut receive))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(receive.as_bytes(), list);
        receive.clear();
        tokio::time::timeout(Duration::from_secs(2), input.read_line(&mut receive))
            .await
            .unwrap()
            .unwrap();
        let expired: Value = serde_json::from_str(&receive).unwrap();
        assert_eq!(expired["id"], "slow-save");
        assert_eq!(expired["error"]["message"], "Request speed timed out");
        tokio::fs::remove_file(&config_gate).await.unwrap();
        let path = data
            .join("request-speed")
            .join(format!("{}.json", scope.as_str().unwrap()));
        assert_eq!(
            models::read_json(&path, Value::Null).await.unwrap(),
            "ultrafast"
        );

        tokio::fs::remove_file(&config_started).await.unwrap();
        tokio::fs::write(&config_gate, "").await.unwrap();
        let clear = json!({"id":"clear-speed","method":method,"params":{
            "cwd":root,"model":model,"threadId":"fixture-63","scope":scope,"tier":null
        }});
        output.write_all(&line(&clear).unwrap()).await.unwrap();
        wait_for_config().await;
        let reopen = json!({"id":"reopen-speed","method":method,"params":draft});
        output.write_all(&line(&reopen).unwrap()).await.unwrap();
        // 配置读取只阻塞第一次调用。如果菜单查询越过保存，这里就会收到旧档位。
        let mut response = Vec::new();
        assert!(tokio::time::timeout(
            Duration::from_millis(300),
            input.read_until(b'\n', &mut response)
        )
        .await
        .is_err());
        tokio::fs::remove_file(&config_gate).await.unwrap();
        for id in ["clear-speed", "reopen-speed"] {
            response.clear();
            tokio::time::timeout(
                Duration::from_secs(2),
                input.read_until(b'\n', &mut response),
            )
            .await
            .unwrap()
            .unwrap();
            let reply: Value = serde_json::from_slice(&response).unwrap();
            assert_eq!(reply["id"], id);
            assert_eq!(reply["result"]["scope"], *scope);
            assert_eq!(reply["result"]["tier"], Value::Null);
        }

        tokio::fs::remove_file(&config_started).await.unwrap();
        tokio::fs::write(&config_gate, "").await.unwrap();
        output.write_all(&line(&reopen).unwrap()).await.unwrap();
        wait_for_config().await;
        let native = json!({"id":"native-tier","method":"turn/start","params":{
            "threadId":"fixture-63","model":model,"serviceTierForTurn":"priority"
        }});
        output.write_all(&line(&native).unwrap()).await.unwrap();
        receive.clear();
        tokio::time::timeout(Duration::from_secs(1), input.read_line(&mut receive))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(serde_json::from_str::<Value>(&receive).unwrap(), native);
        tokio::fs::remove_file(&config_gate).await.unwrap();
        receive.clear();
        input.read_line(&mut receive).await.unwrap();
        let reply: Value = serde_json::from_str(&receive).unwrap();
        assert_eq!(reply["id"], "reopen-speed");
        assert_eq!(reply["result"]["tier"], Value::Null);

        let explicit = " { \"id\": null, \"method\": \"thread/start\", \"params\": { \"config\": { \"model_catalog_json\": null } } }\n";
        output.write_all(explicit.as_bytes()).await.unwrap();
        receive.clear();
        input.read_line(&mut receive).await.unwrap();
        assert_eq!(receive, explicit);
        let broken = root.join("broken");
        tokio::fs::create_dir(&broken).await.unwrap();
        output
            .write_all(
                &line(&json!({"id":42,"method":"thread/start","params":{"cwd":broken}})).unwrap(),
            )
            .await
            .unwrap();
        receive.clear();
        input.read_line(&mut receive).await.unwrap();
        let error: Value = serde_json::from_str(&receive).unwrap();
        assert_eq!(error["id"], 42);
        assert_eq!(error["error"]["code"], -32000);
        tokio::fs::write(&preferences, br#"{"customProviderUltrafast":false}"#)
            .await
            .unwrap();
        let disabled = " { \"id\": 12, \"method\": \"thread/start\", \"params\": {} }\n";
        output.write_all(disabled.as_bytes()).await.unwrap();
        receive.clear();
        input.read_line(&mut receive).await.unwrap();
        assert_eq!(receive, disabled);
        output.shutdown().await.unwrap();
        assert_eq!(
            tokio::time::timeout(Duration::from_secs(5), task)
                .await
                .unwrap()
                .unwrap()
                .unwrap(),
            0
        );
        let status: Value = serde_json::from_slice(
            &tokio::fs::read(data.join("native-cli-status.json"))
                .await
                .unwrap(),
        )
        .unwrap();
        assert_eq!(status["catalogApplied"], true);
        assert_eq!(status["catalogApplications"], 2);
        assert_eq!(status["lastMethod"], "thread/start");
        assert!(status.get("cwd").is_none());
    }
}
