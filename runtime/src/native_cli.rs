use crate::{models, models_adapter, ApiError};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, path::PathBuf, process::ExitStatus, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, Command},
    sync::{oneshot, Mutex},
    task::JoinSet,
};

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

    async fn speed_enabled(&self) -> Result<bool, ApiError> {
        let prefs = models::read_json(&self.settings.preferences, Value::Null).await?;
        Ok(prefs["customProviderUltrafast"] == true)
    }

    async fn request_speed_scope(
        &self,
        params: &Value,
        check_catalog: bool,
    ) -> Result<Option<(String, bool)>, ApiError> {
        if !self.speed_enabled().await? {
            return Ok(None);
        }
        // 预热会话也能通过 thread/read 取得实际模型和服务商。协作模式显式指定的模型优先。
        let thread = if let Some(id) = params["threadId"].as_str() {
            self.query(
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
        let fast_only = model == "gpt-6.3-astra";
        if !fast_only && !models::panel_speed_model(model) {
            return Ok(None);
        }
        let cwd = params["cwd"].as_str().or(thread["cwd"].as_str());
        let response = self
            .query(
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
        // 打开菜单和保存时核对目录，发送消息时只读取同服务商、端点和模型的已选档位。
        if fast_only && check_catalog {
            let workspace = match cwd {
                Some(path) => PathBuf::from(path),
                None => std::env::current_dir()?,
            };
            let catalog =
                models::native_catalog(&self.settings.real, &workspace, Some(provider)).await?;
            let supports_fast = catalog["models"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|entry| entry["slug"] == model)
                .and_then(|entry| entry["service_tiers"].as_array())
                .is_some_and(|tiers| tiers.iter().any(|tier| tier["id"] == "priority"));
            if !supports_fast {
                return Ok(None);
            }
        }
        // 同名服务商换端点后重新选档。目录只保存摘要和档位，不落盘配置中的 URL 或凭据。
        let scope = hex::encode(Sha256::digest(serde_json::to_vec(&(
            provider,
            url.as_str(),
            model,
        ))?));
        Ok(Some((scope, fast_only)))
    }

    async fn request_speed(&self, params: &Value, check_catalog: bool) -> Result<Value, ApiError> {
        let selection = self.request_speed_scope(params, check_catalog).await?;
        if params.get("tier").is_some()
            && !selection
                .as_ref()
                .is_some_and(|(scope, _)| Some(scope.as_str()) == params["scope"].as_str())
        {
            return Err(ApiError::new(
                409,
                "REQUEST_SPEED",
                "Provider or model changed",
            ));
        }
        let Some((scope, fast_only)) = selection else {
            return Ok(Value::Null);
        };
        let directory = self.settings.data.join("request-speed");
        let path = directory.join(format!("{scope}.json"));
        let tier = if let Some(tier) = params.get("tier") {
            if tier.is_null() {
                match tokio::fs::remove_file(&path).await {
                    Ok(()) => (),
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
                    Err(error) => return Err(error.into()),
                }
            } else if tier == "priority" || (!fast_only && tier == "ultrafast") {
                tokio::fs::create_dir_all(&directory).await?;
                models::atomic_json(&path, tier).await?;
            } else {
                return Err(ApiError::new(400, "REQUEST_SPEED", "Unknown request speed"));
            }
            tier.clone()
        } else {
            models::read_json(&path, Value::Null).await?
        };
        Ok(json!({"scope":scope,"tier":tier,"fastOnly":fast_only}))
    }

    async fn has_request_speeds(&self) -> bool {
        // 选回默认后目录可能为空，此时发送不需要向核心查询会话和配置。
        match tokio::fs::read_dir(self.settings.data.join("request-speed")).await {
            Ok(mut entries) => matches!(entries.next_entry().await, Ok(Some(_))),
            Err(_) => false,
        }
    }

    async fn forward_turn(&self, raw: Vec<u8>, mut message: Value) -> Result<(), ApiError> {
        let params = &message["params"];
        // 当前轮次已有原生选择时沿用它。逐轮覆盖也适用于先预热、后在草稿中选档的情况。
        if params["serviceTierForTurn"].is_null()
            && params["serviceTier"].is_null()
            && params["threadId"].is_string()
            && self.has_request_speeds().await
        {
            let selection = json!({"threadId":params["threadId"],"model":params["model"],
                "collaborationMode":params["collaborationMode"],"cwd":params["cwd"]});
            match self.request_speed(&selection, false).await {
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
        if !self.speed_enabled().await? {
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
        loop {
            let mut raw = Vec::new();
            if input.read_until(b'\n', &mut raw).await? == 0 {
                break;
            }
            let message = serde_json::from_slice::<Value>(&raw).unwrap_or(Value::Null);
            if message.get("id").is_some() && message["method"] == "codexPanel/requestSpeed" {
                let response = match writer.request_speed(&message["params"], true).await {
                    Ok(choice) => json!({"id":message["id"],"result":choice}),
                    Err(error) => {
                        json!({"id":message["id"],"error":{"code":-32000,"message":error.message}})
                    }
                };
                writer.publish(&line(&response)?).await?;
            } else if message.get("id").is_some() && message["method"] == "turn/start" {
                writer.forward_turn(raw, message).await?;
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
import json,os,sys
if 'debug' in sys.argv and 'models' in sys.argv:
 if os.path.basename(os.getcwd()) == 'broken': print('{invalid')
 else: print(json.dumps({'models':[{'slug':'gpt-6-astra'},{'slug':'gpt-6.3-astra','service_tiers':[{'id':'priority'}]}]}))
 sys.exit(0)
sys.stdout.buffer.write(b' { "id": "approval", "method": "item/commandExecution/requestApproval", "params": {} }\n')
sys.stdout.buffer.flush()
for raw in sys.stdin.buffer:
 try: message=json.loads(raw)
 except: message={}
 if message.get('method') == 'thread/read':
  if message['params']['threadId']=='fixture-thread':
   print(json.dumps({'id':message['id']+'-unmatched','result':'unmatched-private-prefix'}),flush=True)
  print(json.dumps({'id':message['id'],'result':{'thread':{'cwd':os.getcwd(),'modelProvider':'fixture','model':'gpt-6.1-sol'}}}),flush=True)
 elif message.get('method') == 'config/read':
  print(json.dumps({'id':message['id'],'result':{'config':{'model_provider':'fixture','model_providers':{'fixture':{'base_url':'http://127.0.0.1:1/v1'}}}}}),flush=True)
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
        let draft = json!({"model":"gpt-6.1-sol"});
        let method = "codexPanel/requestSpeed";
        let initial = exchange(method, draft.clone()).await;
        assert!(initial["result"]["tier"].is_null());
        let scope = &initial["result"]["scope"];
        assert!(scope.is_string());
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
        let draft = json!({"model":model,"cwd":root});
        let speed = exchange(method, draft.clone()).await;
        assert_eq!(speed["result"]["fastOnly"], true);
        let scope = &speed["result"]["scope"];
        let mut select = json!({"model":model,"cwd":root,"scope":scope,"tier":"ultrafast"});
        assert!(exchange(method, select.clone()).await["error"].is_object());
        select["tier"] = json!("priority");
        assert_eq!(exchange(method, select).await["result"]["tier"], "priority");
        let turn = exchange("turn/start", json!({"threadId":"fixture-63","model":model})).await;
        assert_eq!(turn["params"]["serviceTierForTurn"], "priority");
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
