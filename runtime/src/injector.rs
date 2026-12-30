#[path = "injector/adapters.rs"]
mod adapters;
#[path = "injector/bridge.rs"]
mod bridge;
#[path = "injector/dream_skin.rs"]
mod dream_skin;
#[path = "injector/cdp.rs"]
mod cdp;
#[path = "injector/config.rs"]
mod config;
#[path = "injector/control.rs"]
mod control;
#[path = "injector/features.rs"]
mod features;
#[path = "injector/legacy.rs"]
mod legacy;
#[path = "injector/pets.rs"]
mod pets;
#[path = "injector/processes.rs"]
mod processes;
#[path = "injector/recommendations.rs"]
mod recommendations;
#[path = "injector/repository.rs"]
mod repository;
#[path = "injector/revisions.rs"]
mod revisions;
#[path = "injector/source_ast.rs"]
mod source_ast;
#[path = "injector/startup.rs"]
mod startup;
#[path = "injector/tabs.rs"]
mod tabs;
#[path = "injector/terminal.rs"]
mod terminal;
#[path = "injector/update_bindings.rs"]
mod update_bindings;

use crate::ApiError;
pub(crate) use adapters::prepare_update_cache;
use base64::Engine;
use config::{Environment, Options};
use futures_util::{
    future::{BoxFuture, Shared},
    stream::FuturesUnordered,
    FutureExt, StreamExt,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::OnceLock,
    time::{Duration, Instant},
};
use tokio::{
    process::Child,
    sync::{broadcast, mpsc, oneshot, watch},
    task::JoinHandle,
};

static NOTIFICATIONS: OnceLock<broadcast::Sender<Value>> = OnceLock::new();

pub fn subscribe_notifications() -> broadcast::Receiver<Value> {
    NOTIFICATIONS
        .get_or_init(|| broadcast::channel(512).0)
        .subscribe()
}

pub async fn control_request(
    runtime_file: &Path,
    action: &str,
    mut payload: Value,
) -> Result<Value, ApiError> {
    if !payload.is_object() {
        return Err(ApiError::new(
            400,
            "CONTROL_REQUEST",
            "Control payload must be an object",
        ));
    }
    payload["action"] = json!(action);
    control::request(runtime_file, None, payload).await
}

fn emit(event: &str, mut data: Value) {
    data["launcherEvent"] = json!(event);
    println!("{data}");
}

struct Target {
    connection: cdp::Connection,
    _events: AbortTask,
    skin_refresh: Option<mpsc::Sender<oneshot::Sender<bool>>>,
    adapter_feedback: Option<watch::Sender<Value>>,
    patches: Option<JoinHandle<()>>,
    retry: Arc<tokio::sync::Notify>,
    applying: Arc<AtomicBool>,
    adapting: Arc<AtomicBool>,
}

impl Target {
    fn obsolete(&self, present: bool) -> bool {
        self.connection.is_closed() || !present && !self.applying.load(Ordering::SeqCst)
    }
}

impl Drop for Target {
    fn drop(&mut self) {
        if let Some(task) = &self.patches {
            task.abort();
        }
    }
}

async fn source(environment: &Environment, app: &Path) -> Result<(String, String), ApiError> {
    let script =
        tokio::fs::read_to_string(environment.app_root.join("inject/codex-panel.user.js")).await?;
    let mut digest = Sha256::new();
    digest.update(b"codex-panel-rust-injector-v1\0");
    digest.update(script.as_bytes());
    // 原生桥发生变化也必须更换注入标识，不能仅比较网页脚本。
    digest.update(include_bytes!("injector/bridge.rs"));
    digest.update(include_bytes!("injector/source_ast.rs"));
    digest.update(include_bytes!("injector/adapters.rs"));
    digest.update(include_bytes!("injector/features.rs"));
    digest.update(include_bytes!("injector/tabs.rs"));
    digest.update(include_bytes!("injector/terminal.rs"));
    digest.update(include_bytes!("injector/pets.rs"));
    digest.update(include_bytes!("injector/repository.rs"));
    digest.update(include_bytes!("injector/recommendations.rs"));
    digest.update(include_bytes!("injector/legacy.rs"));
    digest.update(include_bytes!("injector/update_bindings.rs"));
    for asset in [
        include_str!("injector/assets/legacy_tabs_runtime.js"),
        include_str!("injector/assets/legacy_ultrafast_access.js"),
        include_str!("injector/assets/legacy_ultrafast_model.js"),
        include_str!("injector/assets/app_server_0.js"),
        include_str!("injector/assets/automation_0.js"),
        include_str!("injector/assets/find_require.js"),
        include_str!("injector/assets/pet_selection.js"),
    ] {
        digest.update(asset.as_bytes());
    }
    for asset in [
        include_str!("injector/assets/rspack_runtime.js"),
        include_str!("injector/assets/tabs_runtime.js"),
        include_str!("injector/assets/pet_runtime.js"),
        include_str!("injector/assets/repository_runtime.js"),
        include_str!("injector/assets/settings_runtime.js"),
        include_str!("injector/assets/preference_runtime.js"),
        include_str!("injector/assets/terminal_runtime.js"),
    ] {
        digest.update(asset.as_bytes());
    }
    let finder_icon = if cfg!(target_os = "macos") {
        adapters::finder_icon_data_url(app)
    } else {
        None
    };
    digest.update(finder_icon.as_deref().unwrap_or_default());
    let hash = hex::encode(digest.finalize());
    let source = format!(
        "window.__CODEX_PANEL_SOURCE_HASH__={};\n\
         window.__CODEX_PANEL_MANAGED_ORIGIN__={};\n\
         window.__CODEX_PANEL_HOST_CAPABILITY__={};\n\
         window.__CODEX_PANEL_URL__={};\n\
         window.__CODEX_PANEL_PRIVATE_FRAME__={};\n\
         window.__CODEX_PANEL_FILE_PREVIEW_FINDER_ICON__={};\n\
         {script}",
        json!(hash),
        json!(environment.origin()),
        json!(environment.capability),
        json!(environment.page_url()),
        environment.token.is_some(),
        json!(finder_icon),
    );
    Ok((hash, source))
}

async fn wait_renderer(cdp: &cdp::Connection, allow_interactive: bool) -> Result<(), ApiError> {
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        if let Ok(value) = cdp
            .evaluate(
                "({readyState:document.readyState,href:location.href})",
                None,
            )
            .await
        {
            if (value["readyState"] == "complete"
                || allow_interactive && value["readyState"] == "interactive")
                && value["href"]
                    .as_str()
                    .is_some_and(|s| s.starts_with("app://"))
            {
                return Ok(());
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    Err(ApiError::new(
        504,
        "CODEX_RENDERER",
        "Timed out waiting for Codex renderer",
    ))
}

struct ConversationOperation {
    started: Instant,
    token: uuid::Uuid,
    future: Shared<BoxFuture<'static, Result<Value, ApiError>>>,
}

async fn bridge_events(
    cdp: cdp::Connection,
    initial_context: i64,
    environment: Environment,
    client: reqwest::Client,
    startup: Option<String>,
    policies: Arc<crate::automation::PolicyManager>,
    mut skin_refresh: mpsc::Receiver<oneshot::Sender<bool>>,
) {
    let mut receiver = cdp.events();
    let mut context = initial_context;
    let mut main_document_context = None;
    let mut heartbeat = tokio::time::interval(Duration::from_secs(2));
    let operations = std::sync::Arc::new(tokio::sync::Mutex::new(std::collections::HashMap::<
        String,
        ConversationOperation,
    >::new()));
    let mut requests = tokio::task::JoinSet::new();
    loop {
        tokio::select! {
            _=requests.join_next(),if !requests.is_empty()=>{},
            _=heartbeat.tick()=>{
                if cdp.is_closed(){break;}
                if let Err(error)=bridge::heartbeat(&cdp,context,&environment,startup.as_deref()).await {eprintln!("Panel heartbeat: {error}");}
            },
            Some(response) = skin_refresh.recv() => {
                let result = dream_skin::refresh(&cdp, context, &environment.data_dir).await;
                if let Err(error) = &result {
                    eprintln!("Panel Dream Skin: {}", error.message);
                }
                let _ = response.send(result.is_ok());
            },
            message=receiver.recv()=>{
                let Ok(message)=message else {break;};
                if !cdp.owns_event(&message){continue;}
                match message["method"].as_str(){
                    Some("Runtime.executionContextCreated")=>{
                        let created=&message["params"]["context"]["auxData"];
                        if created["isDefault"]!=true{continue;}
                        let Some(document_context)=message["params"]["context"]["id"].as_i64()else{continue;};
                        if main_document_context==Some(document_context){continue;}
                        let Some(frame_id)=created["frameId"].as_str()else{continue;};
                        let tree=match cdp.send("Page.getFrameTree",json!({})).await{
                            Ok(tree)=>tree,
                            Err(error)=>{eprintln!("Panel main frame: {error}");continue;}
                        };
                        if tree["frameTree"]["frame"]["id"].as_str()!=Some(frame_id){continue;}
                        // 重载后的预热可能阻塞 load；主文档一出现就恢复桥接，隔离世界事件不再触发安装。
                        match bridge::install(&cdp,&environment).await{
                            Ok(next)=>{
                                context=next;
                                main_document_context=Some(document_context);
                                if let Err(error)=bridge::heartbeat(&cdp,context,&environment,startup.as_deref()).await{eprintln!("Panel heartbeat: {error}");}
                            },
                            Err(error)=>eprintln!("Panel host bridge: {error}")
                        }
                    },
                    Some("Runtime.executionContextsCleared")=>main_document_context=None,
                    Some("Page.loadEventFired")=>{
                        match bridge::install(&cdp,&environment).await {Ok(next)=>context=next,Err(error)=>eprintln!("Panel host bridge: {error}")}
                    },
                    Some("Runtime.bindingCalled")=>{
                        let params=&message["params"];
                        if params["name"]=="__codexPanelPlayPetAudioV1" {
                            if let (Some(id),Some(context))=(params["payload"].as_str().and_then(|value|value.parse::<u64>().ok()).filter(|id|*id>0&&*id<=9_999_999_999),params["executionContextId"].as_i64()) {
                                let _=cdp.send("Runtime.evaluate",json!({"expression":format!("globalThis.__codexPanelPetAnimations__?.playAudio({id})"),"contextId":context,"userGesture":true,"awaitPromise":true,"returnByValue":true})).await;
                            }
                            continue;
                        }
                        if params["executionContextId"].as_i64()!=Some(context){continue;}
                        let Some(payload)=params["payload"].as_str().filter(|s|s.len()<=16*1024*1024&&s.encode_utf16().count()<=4_194_304)else{continue;};
                        let Ok(request)=serde_json::from_str::<Value>(payload)else{continue;};
                        if params["name"]=="__codexPanelCodexNotificationV1" {
                            if request["hostId"].is_string()&&request["method"].is_string(){let _=NOTIFICATIONS.get_or_init(||broadcast::channel(512).0).send(request);}
                            continue;
                        }
                        if params["name"]!="__codexPanelHostV1"{continue;}
                        let (cdp,environment,client,operations,policies)=(cdp.clone(),environment.clone(),client.clone(),operations.clone(),policies.clone());
                        requests.spawn(async move {
                            let id=request["id"].clone();
                            let outcome=if request["action"]=="start-task-conversation" {
                                // 同一任务共享进行中的创建结果；不确定失败保留两分钟，避免 UI 重试生成第二个会话。
                                let key=request["taskId"].as_str().unwrap_or("").to_owned();
                                let(future,token)={
                                    let mut entries=operations.lock().await;
                                    entries.retain(|_,operation|operation.started.elapsed()<Duration::from_secs(120));
                                    let operation=entries.entry(key.clone()).or_insert_with(||{
                                        let cdp=cdp.clone();let environment=environment.clone();let client=client.clone();
                                        ConversationOperation{started:Instant::now(),token:uuid::Uuid::new_v4(),future:async move{bridge::handle(&cdp,context,&environment,&client,request,&policies).await}.boxed().shared()}
                                    });
                                    (operation.future.clone(),operation.token)
                                };
                                let result=future.await;
                                if !result.as_ref().err().is_some_and(|error|error.details.as_ref().is_some_and(|details|details["uncertain"]==true||details["threadId"].is_string())){
                                    let mut entries=operations.lock().await;
                                    if entries.get(&key).is_some_and(|operation|operation.token==token){entries.remove(&key);}
                                }
                                result
                            }else{bridge::handle(&cdp,context,&environment,&client,request,&policies).await};
                            let response=match outcome {
                                Ok(mut value)=>{if !value.is_object(){value=json!({"result":value});}value["id"]=id;value["ok"]=json!(true);value},
                                Err(error)=>{let mut response=json!({"id":id,"ok":false,"error":error.message,"code":error.code});if let Some(details)=error.details{for key in ["threadId","uncertain"]{if let Some(value)=details.get(key){response[key]=value.clone();}}}response},
                            };
                            if let Err(error)=bridge::response(&cdp,context,&environment,response).await{eprintln!("Panel host response: {error}");}
                        });
                    },
                    Some("Inspector.detached")=>break,
                    _=>{},
                }
            }
        }
    }
}

async fn attach(
    connection: cdp::Connection,
    source: &str,
    hash: &str,
    open: bool,
    environment: &Environment,
    options: &Options,
    client: &reqwest::Client,
    policies: Arc<crate::automation::PolicyManager>,
) -> Result<Target, ApiError> {
    // 先安装目录解析 API，避免原生预热等待解析器与 document complete 相互等待。
    wait_renderer(&connection, true).await?;
    let previous = bridge::status(&connection).await?;
    let registration = connection
        .send(
            "Page.addScriptToEvaluateOnNewDocument",
            json!({"source":format!("{source}\n//# sourceURL=codex-panel.user.js")}),
        )
        .await?;
    let context = bridge::install(&connection, environment).await?;
    let (skin_refresh, skin_requests) = mpsc::channel(1);
    let events = AbortTask(tokio::spawn(bridge_events(
        connection.clone(),
        context,
        environment.clone(),
        client.clone(),
        options.startup_token.clone(),
        policies,
        skin_requests,
    )));
    // Reconnecting can reuse the old session's identifier for the new script.
    if let Some(identifier) = previous["scriptIdentifier"]
        .as_str()
        .filter(|_| previous["scriptIdentifier"] != registration["identifier"])
    {
        let _ = connection
            .send(
                "Page.removeScriptToEvaluateOnNewDocument",
                json!({"identifier":identifier}),
            )
            .await;
    }
    connection.evaluate(source, None).await?;
    connection
        .evaluate(
            &format!(
                "window.__CODEX_PANEL_SCRIPT_IDENTIFIER__={}",
                registration["identifier"]
            ),
            None,
        )
        .await?;
    bridge::post_heartbeat(
        &connection,
        context,
        environment,
        options.startup_token.as_deref(),
    )
    .await?;
    let should_open = open || previous["pageVisible"] == true;
    if should_open {
        request_panel_open(&connection, Duration::from_secs(15)).await?;
    }
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        let status = bridge::status(&connection).await?;
        if bridge::ready(&status, hash, options.startup_token.as_deref())
            && (!should_open || status["pageVisible"] == true && status["frameReady"] == true)
        {
            if let Some(path) = &options.screenshot {
                let screenshot = connection
                    .send("Page.captureScreenshot", json!({"format":"png"}))
                    .await?;
                let data = base64::engine::general_purpose::STANDARD
                    .decode(screenshot["data"].as_str().unwrap_or(""))
                    .map_err(|e| ApiError::new(502, "SCREENSHOT", e.to_string()))?;
                tokio::fs::write(path, data).await?;
            }
            let retry = Arc::new(tokio::sync::Notify::new());
            let applying = Arc::new(AtomicBool::new(false));
            let adapting = Arc::new(AtomicBool::new(true));
            let (adapter_feedback, feedback) = watch::channel(Value::Null);
            let patches = Some(tokio::spawn(native_adapters(
                connection.clone(),
                source.to_owned(),
                environment.clone(),
                options.clone(),
                retry.clone(),
                applying.clone(),
                adapting.clone(),
                feedback,
            )));
            return Ok(Target {
                connection,
                _events: events,
                skin_refresh: Some(skin_refresh),
                adapter_feedback: Some(adapter_feedback),
                patches,
                retry,
                applying,
                adapting,
            });
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Err(ApiError::new(
        504,
        "PANEL_INJECTION",
        "Codex 中的任务面板尚未就绪，请稍后重试。",
    ))
}

struct AbortTask(JoinHandle<()>);
impl Drop for AbortTask {
    fn drop(&mut self) {
        self.0.abort();
    }
}

struct Avatar {
    connection: cdp::Connection,
    _events: AbortTask,
    _patches: AbortTask,
}

async fn attach_avatar(
    connection: cdp::Connection,
    hash: &str,
    environment: &Environment,
    options: &Options,
) -> Result<Avatar, ApiError> {
    connection.send("Page.enable", json!({})).await?;
    connection.send("Runtime.enable", json!({})).await?;
    wait_renderer(&connection, false).await?;
    let previous=connection.evaluate("({hash:globalThis.__codexPanelPetAnimationsInjectionHash__,script:globalThis.__codexPanelPetAnimationsScriptIdentifier__,prepared:Boolean(globalThis.__codexPanelRspack__&&globalThis.__codexPanelPetAnimations__)})",None).await?;
    let prepared = adapters::prepare_pets(&connection, &options.app_path, environment)
        .await?
        .ok_or_else(|| ApiError::new(422, "PET_ADAPTER", "此 Codex 版本的宠物窗口尚无兼容适配"))?;
    let patches = AbortTask(prepared.handler);
    if !prepared.status["features"]
        .as_array()
        .is_some_and(|features| {
            features
                .iter()
                .any(|feature| feature["id"] == "pets" && feature["phase"] == "prepared")
        })
    {
        return Err(ApiError::new(422, "PET_ADAPTER", "原生宠物模块未完成识别"));
    }
    let source = format!(
        "{}\nglobalThis.__codexPanelPetAnimationsInjectionHash__={};",
        prepared.source,
        json!(hash)
    );
    if let Some(identifier) = previous["script"].as_str() {
        let _ = connection
            .send(
                "Page.removeScriptToEvaluateOnNewDocument",
                json!({"identifier":identifier}),
            )
            .await;
    }
    connection
        .send("Page.setBypassCSP", json!({"enabled":true}))
        .await?;
    let registration = connection
        .send(
            "Page.addScriptToEvaluateOnNewDocument",
            json!({"source":source}),
        )
        .await?;
    connection
        .send(
            "Runtime.addBinding",
            json!({"name":"__codexPanelPlayPetAudioV1"}),
        )
        .await?;
    if previous["prepared"] != true || previous["hash"] != hash {
        reload_renderer(&connection).await?;
    }
    connection.evaluate(&source, None).await?;
    let publish = format!(
        "globalThis.__codexPanelPetAnimationsScriptIdentifier__={}",
        registration["identifier"]
    );
    connection.evaluate(&publish, None).await?;
    let mut events = connection.events();
    let active = connection.clone();
    let events = AbortTask(tokio::spawn(async move {
        while let Ok(event) = events.recv().await {
            if !active.owns_event(&event) {
                continue;
            }
            match event["method"].as_str() {
                Some("Page.loadEventFired") => {
                    let _ = active.evaluate(&publish, None).await;
                }
                Some("Runtime.bindingCalled")
                    if event["params"]["name"] == "__codexPanelPlayPetAudioV1" =>
                {
                    if let (Some(id), Some(context)) = (
                        event["params"]["payload"]
                            .as_str()
                            .and_then(|value| value.parse::<u64>().ok())
                            .filter(|id| *id > 0 && *id <= 9_999_999_999),
                        event["params"]["executionContextId"].as_i64(),
                    ) {
                        let _=active.send("Runtime.evaluate",json!({"expression":format!("globalThis.__codexPanelPetAnimations__?.playAudio({id})"),"contextId":context,"userGesture":true,"awaitPromise":true,"returnByValue":true})).await;
                    }
                }
                Some("Inspector.detached") => break,
                _ => {}
            }
        }
    }));
    Ok(Avatar {
        connection,
        _events: events,
        _patches: patches,
    })
}

async fn sync_avatars(
    avatars: &mut BTreeMap<String, Avatar>,
    browser: Option<&cdp::Connection>,
    client: &reqwest::Client,
    environment: &Environment,
    options: &Options,
    hash: &str,
) -> Result<bool, ApiError> {
    let available = if let Some(browser) = browser {
        browser.send("Target.getTargets", json!({})).await?["targetInfos"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|target| cdp::is_avatar_target(target))
            .cloned()
            .collect::<Vec<_>>()
    } else {
        processes::avatar_targets(client, options.port).await?
    };
    let ids = available
        .iter()
        .filter_map(|target| {
            target
                .get("id")
                .or_else(|| target.get("targetId"))
                .and_then(Value::as_str)
        })
        .collect::<Vec<_>>();
    let obsolete = avatars
        .iter()
        .filter(|(id, avatar)| !ids.contains(&id.as_str()) || avatar.connection.is_closed())
        .map(|(id, _)| id.clone())
        .collect::<Vec<_>>();
    for id in obsolete {
        if let Some(avatar) = avatars.remove(&id) {
            if browser.is_some() {
                avatar.connection.detach().await;
            } else {
                avatar.connection.close();
            }
        }
    }
    let mut changed = false;
    for target in available {
        let id = target
            .get("id")
            .or_else(|| target.get("targetId"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        if avatars.contains_key(&id) {
            continue;
        }
        let connection = if let Some(browser) = browser {
            browser.attach(&id).await?
        } else {
            cdp::Connection::websocket(
                target["webSocketDebuggerUrl"].as_str().unwrap_or(""),
                options.port,
            )
            .await?
        };
        match attach_avatar(connection.clone(), hash, environment, options).await {
            Ok(avatar) => {
                avatars.insert(id, avatar);
                changed = true;
            }
            Err(error) => {
                if browser.is_some() {
                    connection.detach().await;
                } else {
                    connection.close();
                }
                return Err(error);
            }
        }
    }
    Ok(changed)
}

struct SharedGateway {
    gateway: Arc<crate::shared_session::Gateway>,
    _notifications: AbortTask,
}

async fn primary_connection(
    primary: &Arc<tokio::sync::Mutex<Option<cdp::Connection>>>,
) -> Result<cdp::Connection, ApiError> {
    primary
        .lock()
        .await
        .clone()
        .filter(|connection| !connection.is_closed())
        .ok_or_else(|| ApiError::new(409, "CODEX_NOT_READY", "共享会话正在等待 Codex 主窗口"))
}

async fn sync_shared_session(
    current: &mut Option<SharedGateway>,
    environment: &Environment,
    cli: Option<&Path>,
    primary: &Arc<tokio::sync::Mutex<Option<cdp::Connection>>>,
) -> Result<(), ApiError> {
    let enabled = crate::shared_session::read_enabled(
        environment.preferences_file.as_deref(),
        config::setting("SHARED_SESSION_BACKEND").as_deref() == Some("1"),
    )
    .await?;
    if !enabled {
        if let Some(shared) = current.take() {
            shared.gateway.close().await?;
        }
        return Ok(());
    }
    if current.is_some() {
        return Ok(());
    }
    let cli = cli.ok_or_else(|| {
        ApiError::new(409, "SHARED_SESSION_CLI", "找不到共享会话所需的 Codex CLI")
    })?;
    let request_primary = primary.clone();
    let initialize_primary = primary.clone();
    let retain_primary = primary.clone();
    let retained = Arc::new(tokio::sync::Mutex::new(
        BTreeMap::<String, cdp::Connection>::new(),
    ));
    let callbacks = crate::shared_session::Callbacks {
        request: Arc::new(move |method, params| {
            let primary = request_primary.clone();
            Box::pin(async move {
                bridge::rpc(
                    &primary_connection(&primary).await?,
                    "local",
                    &method,
                    params,
                    30000,
                )
                .await
            })
        }),
        initialize: Arc::new(move || {
            let primary = initialize_primary.clone();
            Box::pin(async move {
                primary_connection(&primary)
                    .await?
                    .evaluate(
                        &crate::shared_session::initialization_expression(include_str!(
                            "injector/assets/find_require.js"
                        )),
                        None,
                    )
                    .await
            })
        }),
        retain: Arc::new(move |thread, retain| {
            let primary = retain_primary.clone();
            let retained = retained.clone();
            Box::pin(async move {
                // 释放必须回到最初保留会话的窗口，不能误作用于后来打开的主窗口。
                let connection = if retain {
                    Some(primary_connection(&primary).await?)
                } else {
                    retained.lock().await.remove(&thread)
                };
                let Some(connection) = connection.filter(|connection| !connection.is_closed())
                else {
                    return Ok(Value::Null);
                };
                let value = connection
                    .evaluate(
                        &crate::shared_session::retention_expression(
                            include_str!("injector/assets/find_require.js"),
                            &thread,
                            retain,
                        ),
                        None,
                    )
                    .await?;
                if retain {
                    retained.lock().await.insert(thread, connection);
                }
                Ok(value)
            })
        }),
    };
    let gateway = Arc::new(
        crate::shared_session::Gateway::start(&environment.data_dir, cli, callbacks).await?,
    );
    let mut notifications = subscribe_notifications();
    let forwarding = gateway.clone();
    let notifications = AbortTask(tokio::spawn(async move {
        loop {
            match notifications.recv().await {
                Ok(value) if value["hostId"] == "local" => forwarding.publish(value).await,
                Ok(_) => {}
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(_) => break,
            }
        }
    }));
    *current = Some(SharedGateway {
        gateway,
        _notifications: notifications,
    });
    Ok(())
}

async fn reload_renderer(connection: &cdp::Connection) -> Result<(), ApiError> {
    let mut events = connection.events();
    connection
        .send("Page.reload", json!({"ignoreCache":true}))
        .await?;
    tokio::time::timeout(Duration::from_secs(15), async {
        while let Ok(event) = events.recv().await {
            if connection.owns_event(&event) && event["method"] == "Page.loadEventFired" {
                return Ok(());
            }
        }
        Err(ApiError::new(
            502,
            "CDP_RELOAD",
            "Codex connection closed during reload",
        ))
    })
    .await
    .map_err(|_| ApiError::new(504, "CDP_RELOAD", "Timed out waiting for the Codex reload"))??;
    wait_renderer(connection, false).await
}

fn adapter_label(feature: &str) -> &str {
    match feature {
        "quota" => "账号额度限制",
        "ultrafast" => "Ultrafast",
        "dot" => "Dot 入口",
        "tabs" => "会话菜单",
        "queue" => "排队消息",
        "pets" => "宠物动画",
        "projectlessChat" => "新聊天默认项目",
        "repositoryBranchPrefix" => "仓库分支前缀",
        "settingsPresentation" => "设置界面",
        "sidebarLayout" => "侧边栏布局",
        "summaryLayout" => "摘要布局",
        "sidebarEntry" => "任务面板入口",
        "taskPanel" => "任务面板功能",
        "forceReloadSkills" => "技能重载命令",
        "recommendedModelTiers" => "推荐档位",
        "terminal" => "底部终端",
        "nativeUpdate" => "Codex 更新",
        "nativeServices" => "原生服务",
        _ => feature,
    }
}

fn publish_adapter_progress(
    phase: &str,
    message: &str,
    features: &BTreeMap<String, Value>,
    progress: Option<f64>,
) {
    emit(
        "nativeAdaptersStatus",
        json!({"phase":phase,"message":message,"features":features.values().collect::<Vec<_>>(),"progress":progress}),
    );
}

async fn apply_native_descriptors(
    connection: &cdp::Connection,
    plan: &Value,
) -> Result<Vec<String>, ApiError> {
    if !["nativeUpdate", "nativeServices"].iter().any(|key| {
        plan[*key]
            .as_object()
            .is_some_and(|values| values.values().any(Value::is_object))
    }) {
        return Ok(Vec::new());
    }
    let descriptors = json!({"chunks":plan["chunks"],"nativeUpdate":plan["nativeUpdate"],"nativeServices":plan["nativeServices"]});
    let expression = format!(
        r#"(async()=>{{
        const load=await ({})();if(!load)return [];
        const descriptors={descriptors};let runtime=globalThis.__codexPanelRspack__;
        if(!runtime?.mergeDescriptors)runtime=globalThis.__codexPanelRspack__=({})({{patches:{{}},prepared:{{}},chunks:{{}},nativeUpdate:{{...runtime?.nativeUpdate}},nativeServices:{{...runtime?.nativeServices}}}});
        runtime.mergeDescriptors(descriptors,load);
        const applied=[];
        if(Object.values(descriptors.nativeServices??{{}}).some(Boolean))applied.push("nativeServices");
        if(["channel","subscription"].every(kind=>{{
            const expected=descriptors.nativeUpdate?.[kind];
            const actual=runtime.nativeUpdate?.[kind];
            return expected?.id&&expected?.name&&actual?.id===expected.id&&actual?.name===expected.name;
        }}))applied.push("nativeUpdate");
        return applied;
    }})()"#,
        include_str!("injector/assets/find_require.js"),
        include_str!("injector/assets/rspack_runtime.js")
    );
    Ok(connection
        .evaluate(&expression, None)
        .await?
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect())
}

fn consume_adapter_progress<'a>(
    connection: &'a cdp::Connection,
    event: Value,
    features: &mut BTreeMap<String, Value>,
    applications: &mut FuturesUnordered<BoxFuture<'a, (String, Result<Vec<String>, ApiError>)>>,
) {
    let phase = event["phase"].as_str().unwrap_or("");
    let feature = event["feature"].as_str().unwrap_or("");
    if phase == "feature" {
        if adapters::optional_feature_unavailable(feature, &event["plan"]) {
            features.remove(feature);
            return;
        }
        let descriptors = &event["plan"][feature];
        let has_descriptors = descriptors.as_object().is_some_and(|values| values.values().any(Value::is_object));
        let prepared = match feature {
            "nativeUpdate" => update_bindings::complete(descriptors),
            "nativeServices" => has_descriptors,
            _ => event["plan"]["prepared"][feature] == true,
        };
        features.insert(feature.into(), json!({"feature":feature,"phase":if prepared{"prepared"}else{"failed"},"message":if prepared{"已适配，等待统一应用"}else{event["plan"]["errors"][feature].as_str().unwrap_or("未找到兼容的原生模块")}}));
        if has_descriptors && matches!(feature, "nativeUpdate" | "nativeServices") {
            let plan = event["plan"].clone();
            let name = feature.to_owned();
            applications.push(async move { (name, apply_native_descriptors(connection, &plan).await) }.boxed());
            if prepared {
                features.insert(feature.into(), json!({"feature":feature,"phase":"applying","message":"正在启用，其他模块继续适配"}));
            }
        }
        publish_adapter_progress(
            "adapting",
            "已完成的模块已准备，其余模块继续适配。",
            features,
            event["percent"].as_f64(),
        );
        return;
    }
    let completed = event["completed"].as_u64();
    let total = event["total"].as_u64();
    let count = match (completed, total) {
        (Some(done), Some(total)) => format!("（{done}/{total}）"),
        _ => String::new(),
    };
    let module = event["moduleId"]
        .as_str()
        .map(|module| format!(" · 模块 {module}"))
        .unwrap_or_default();
    if !feature.is_empty() && phase == "adapt" {
        let message = format!("正在识别{}{count}{module}", adapter_label(feature));
        features.insert(
            feature.into(),
            json!({"feature":feature,"phase":"loading","message":message}),
        );
    }
    let message = match phase {
        "cache" => "正在检查此版本的适配缓存…".into(),
        "read" => format!(
            "正在读取 Codex 资源{count}{}",
            event["asset"]
                .as_str()
                .map(|name| format!(" · {name}"))
                .unwrap_or_default()
        ),
        "adapt" => "正在并发适配原生模块；Panel 已连接。".into(),
        "compose" => format!("正在合并已完成的模块{count}{module}"),
        "write" => "正在保存此版本的适配缓存…".into(),
        "prepared" => "适配已准备，正在应用…".into(),
        _ => "正在适配原生模块…".into(),
    };
    let progress = event["percent"]
        .as_f64()
        .or_else(|| match (completed, total) {
            (Some(done), Some(total)) if total > 0 => Some(done as f64 / total as f64 * 100.),
            _ => None,
        });
    publish_adapter_progress(
        if matches!(phase, "cache" | "read") {
            "reading"
        } else {
            "adapting"
        },
        &message,
        features,
        progress,
    );
}

fn complete_adapter_application(
    (feature, result): (String, Result<Vec<String>, ApiError>),
    features: &mut BTreeMap<String, Value>,
) {
    if features
        .get(&feature)
        .is_some_and(|status| status["phase"] == "failed")
    {
        return;
    }
    match result {
        Ok(applied) => {
            features.insert(
                feature.clone(),
                json!({"feature":feature,"phase":"prepared","message":"已适配，等待统一应用"}),
            );
            for name in applied {
                features.insert(name.clone(), json!({"feature":name,"phase":"ready","message":"已启用"}));
            }
            publish_adapter_progress("adapting", "已完成的原生服务已启用，其余模块继续适配。", features, None);
        }
        Err(error) => {
            features.insert(
                feature.clone(),
                json!({"feature":feature,"phase":"failed","message":error.message}),
            );
            publish_adapter_progress("partial", "原生模块应用失败，其他模块继续适配。", features, None);
        }
    }
}

fn mark_runtime_adapter_failures(features: &mut BTreeMap<String, Value>, status: &Value) {
    for (name, module) in status["nativeAdaptersFailures"]
        .as_object()
        .into_iter()
        .flatten()
    {
        if let (Some(feature), Some(id)) = (features.get_mut(name), module.as_str()) {
            feature["phase"] = json!("failed");
            feature["message"] = json!(format!("Codex 原生模块 {id} 与当前版本不匹配"));
        }
    }
    if let Some(message) = status["taskPanelFailure"].as_str() {
        if let Some(task) = features
            .get_mut("taskPanel")
            .filter(|task| task["phase"] != "failed")
        {
            task["phase"] = json!("failed");
            task["message"] = json!(message);
        }
    }
}

fn set_sidebar_status(feature: &mut Value, ready: bool) {
    let (phase, message) = if ready {
        ("ready", "已启用")
    } else if feature["feature"] == "sidebarEntry" {
        ("failed", "侧边栏尚未加载任务面板入口")
    } else {
        ("failed", "原生侧边栏布局未加载")
    };
    feature["phase"] = json!(phase);
    feature["message"] = json!(message);
}

fn publish_finished_adapters(
    features: &mut BTreeMap<String, Value>,
    tabs_ready: Option<bool>,
    status: &Value,
) {
    let tabs = features.entry("tabs".into()).or_insert_with(
        || json!({"feature":"tabs","phase":"failed","message":"原生会话菜单尚未准备成功"}),
    );
    if let Some(ready) = tabs_ready {
        let (phase, message) = if ready {
            ("ready", "标签页和分栏菜单已加载")
        } else {
            ("failed", "原生会话菜单或侧栏未生效，请重试加载")
        };
        tabs["phase"] = json!(phase);
        tabs["message"] = json!(message);
    }
    // 运行时错误只覆盖展示结果，保留检测结果供操作恢复后使用。
    let mut reported = features.clone();
    mark_runtime_adapter_failures(&mut reported, status);
    let tabs = &reported["tabs"];
    emit(
        "threadTabsStatus",
        json!({"phase":tabs["phase"],"message":tabs["message"]}),
    );
    let failed = reported
        .values()
        .filter(|item| item["phase"] == "failed")
        .count();
    let (phase, message) = if failed == reported.len() {
        ("failed", "原生模块适配全部失败。")
    } else if failed > 0 {
        ("partial", "部分功能适配失败，其他功能仍可使用。")
    } else if reported.values().any(|item| item["phase"] != "ready") {
        ("checking", "部分功能待验证。")
    } else {
        ("ready", "原生模块已全部启用，适配缓存已就绪。")
    };
    publish_adapter_progress(phase, message, &reported, None);
}

async fn check_task_panel(connection: &cdp::Connection) -> Value {
    let result = connection
        .evaluate("typeof window.__codexPanelInjection__?.checkTaskPanel === 'function' && window.__codexPanelInjection__.checkTaskPanel()", None)
        .await;
    let message = match result {
        Ok(value) if value == true => {
            return json!({
                "feature":"taskPanel", "phase":"ready", "message":"已核对仓库、会话归属、搜索、计划模式和草稿接口"
            })
        }
        Ok(value) if value["pending"].is_string() => {
            return json!({
                "feature":"taskPanel", "phase":"checking", "message":value["pending"]
            })
        }
        Ok(value) => value
            .as_str()
            .unwrap_or("任务面板检测接口不可用")
            .to_owned(),
        Err(error) => error
            .message
            .lines()
            .next()
            .unwrap_or("检查任务面板失败")
            .trim_start_matches("Error: ")
            .to_owned(),
    };
    json!({"feature":"taskPanel", "phase":"failed", "message":message})
}

async fn native_adapters(
    connection: cdp::Connection,
    base: String,
    environment: Environment,
    options: Options,
    retry: Arc<tokio::sync::Notify>,
    applying: Arc<AtomicBool>,
    adapting: Arc<AtomicBool>,
    mut feedback: watch::Receiver<Value>,
) {
    let sidebar_features = [
        ("sidebarLayout", "sidebarLayoutApplied", "正在确认侧边栏布局是否已加载…"),
        ("sidebarEntry", "sidebarEntryRegistered", "正在确认侧边栏是否已加载任务面板入口…"),
    ];
    let mut handler: Option<AbortTask> = None;
    retry.notified().await;
    loop {
        let mut awaiting_tabs = false;
        let mut awaiting_sidebar = Vec::new();
        adapting.store(true, Ordering::SeqCst);
        let mut features = BTreeMap::new();
        publish_adapter_progress(
            "reading",
            "Panel 已连接，正在后台准备原生模块…",
            &features,
            None,
        );
        let result = async {
            let (send, mut receive) = mpsc::unbounded_channel();
            let progress: adapters::ProgressCallback = Arc::new(move |event| { let _ = send.send(event); });
            let preparation = adapters::prepare_with_progress(&connection, &options.app_path, &environment, progress);
            tokio::pin!(preparation);
            let mut applications = FuturesUnordered::new();
            let prepared = loop {
                tokio::select! {
                    result = &mut preparation => {
                        while let Ok(event) = receive.try_recv() { consume_adapter_progress(&connection, event, &mut features, &mut applications); }
                        break result?;
                    }
                    Some(event) = receive.recv() => consume_adapter_progress(&connection, event, &mut features, &mut applications),
                    Some(result) = applications.next(), if !applications.is_empty() => complete_adapter_application(result, &mut features),
                }
            };
            while let Some(result) = applications.next().await { complete_adapter_application(result, &mut features); }
            let rspack = prepared.is_some();
            let prepared = match prepared { Some(prepared) => prepared, None => legacy::prepare(&connection, &options.app_path, &environment).await? };
            for feature in prepared.status["features"].as_array().into_iter().flatten() {
                let name = feature["feature"].as_str().or_else(|| feature["id"].as_str()).unwrap_or("");
                if features.get(name).is_none_or(|status| {
                    !matches!(status["phase"].as_str(), Some("ready" | "failed"))
                }) {
                    features.insert(name.into(), feature.clone());
                }
            }
            if !rspack {
                features.insert("sidebarLayout".into(), json!({
                    "feature":"sidebarLayout", "phase":"failed", "message":"未找到兼容的原生模块"
                }));
            }
            handler = Some(AbortTask(prepared.handler));
            let current = bridge::status(&connection).await?;
            // Rspack 自带入口初始化，保留 attach 注册的基础脚本。
            let legacy_script = if rspack {
                None
            } else {
                let source = format!("{}\n{base}", prepared.source);
                let registration = connection.send("Page.addScriptToEvaluateOnNewDocument", json!({"source":format!("{source}\n//# sourceURL=codex-panel.user.js")})).await?;
                if let Some(identifier) = current["scriptIdentifier"].as_str() {
                    let _ = connection.send("Page.removeScriptToEvaluateOnNewDocument", json!({"identifier":identifier})).await;
                }
                Some((source, registration["identifier"].clone()))
            };
            // 每轮准备完毕后统一刷新一次，包括重连和手动重试。加载后的状态回读不启动新一轮。
            let reopen_panel = current["pageVisible"] == true;
            applying.store(true, Ordering::SeqCst);
            publish_adapter_progress("applying", "正在统一应用适配，刷新 Codex 界面一次…", &features, None);
            reload_renderer(&connection).await?;
            if let Some((source, identifier)) = legacy_script {
                connection.evaluate(&source, None).await?;
                connection.evaluate(&format!("window.__CODEX_PANEL_SCRIPT_IDENTIFIER__={identifier}"), None).await?;
            }
            if reopen_panel { request_panel_open(&connection, Duration::from_secs(15)).await?; }
            let mut status = bridge::status(&connection).await?;
            if rspack && (status["nativeAdaptersRevision"] != prepared.revision || status["nativeAdaptersEntryWrapped"] != true) {
                return Err(ApiError::new(502, "NATIVE_ENTRY", "Codex 加载后原生适配未生效，请重试加载。"));
            }
            for (name, feature) in &mut features {
                if matches!(name.as_str(), "tabs" | "sidebarLayout" | "sidebarEntry" | "taskPanel") || feature["phase"] == "failed" {
                    continue;
                }
                // 与宠物设置页共用只读操作。目录可用并不保证能读取当前选择。
                if rspack && name == "pets" {
                    if let Err(error) = native_pet_selection(&connection, "pet-selection", &[], None).await {
                        feature["phase"] = json!("failed");
                        let message = error.message.lines().next().unwrap_or("读取宠物设置失败");
                        feature["message"] = json!(message.trim_start_matches("Error: "));
                        continue;
                    }
                }
                if name == "nativeUpdate" {
                    let error = match update_bindings::applied(&connection).await {
                        Ok(true) => None,
                        Ok(false) => Some("原生更新频道或状态订阅尚未启用".into()),
                        Err(error) => Some(error.message),
                    };
                    if let Some(message) = error {
                        feature["phase"] = json!("failed");
                        feature["message"] = json!(message);
                        continue;
                    }
                }
                if feature["phase"] == "prepared" {
                    feature["phase"] = json!("ready");
                    feature["message"] = json!("已启用");
                }
            }
            applying.store(false, Ordering::SeqCst);
            let tabs_prepared = features.get("tabs").is_some_and(|feature| feature["phase"] == "prepared");
            let mut tabs = tabs_prepared && status["threadTabsReady"] == true;
            if tabs_prepared && !tabs {
                let menu = features.get_mut("tabs").unwrap();
                menu["phase"] = json!("applying");
                menu["message"] = json!("正在确认会话菜单是否已加载…");
                emit("threadTabsStatus", json!({"phase":"loading","message":menu["message"]}));
            }
            // 没有原生快捷方式列表时，按实际挂载的 Panel 按钮验收。
            // 原生模块改写失败仍保留失败状态，不能用临时按钮掩盖。
            let uses_panel_entry = rspack && status["nativeAdaptersPrepared"]["sidebarEntry"] == false
                && !features.contains_key("sidebarEntry");
            if uses_panel_entry {
                features.insert("sidebarEntry".into(), json!({"feature":"sidebarEntry","phase":"prepared"}));
            }
            for (name, field, message) in sidebar_features {
                let field = if uses_panel_entry && name == "sidebarEntry" { "entryMounted" } else { field };
                let Some(feature) = features.get_mut(name).filter(|feature| feature["phase"] == "prepared") else {
                    continue;
                };
                if status[field] == true {
                    set_sidebar_status(feature, true);
                    continue;
                }
                feature["phase"] = json!("applying");
                feature["message"] = json!(message);
                awaiting_sidebar.push((name, field));
            }
            if tabs_prepared && !tabs || !awaiting_sidebar.is_empty() {
                publish_adapter_progress("applying", "正在确认原生模块是否已加载…", &features, None);
                let deadline = Instant::now() + Duration::from_secs(15);
                loop {
                    if Instant::now() >= deadline || connection.is_closed() { break; }
                    tokio::time::sleep(Duration::from_millis(100)).await;
                    status = bridge::status(&connection).await?;
                    tabs = tabs_prepared && status["threadTabsReady"] == true;
                    awaiting_sidebar.retain(|(name, field)| {
                        let ready = status[*field] == true;
                        if ready { set_sidebar_status(features.get_mut(*name).unwrap(), true); }
                        !ready
                    });
                    if (!tabs_prepared || tabs) && awaiting_sidebar.is_empty() { break; }
                }
            }
            awaiting_tabs = tabs_prepared && !tabs;
            for (name, _) in &awaiting_sidebar {
                set_sidebar_status(features.get_mut(*name).unwrap(), false);
            }
            if let Some(task) = features.get_mut("taskPanel").filter(|task| task["phase"] == "prepared") {
                *task = check_task_panel(&connection).await;
            }
            publish_finished_adapters(&mut features, tabs_prepared.then_some(tabs), &status);
            Ok::<_, ApiError>(())
        }.await;
        let was_applying = applying.swap(false, Ordering::SeqCst);
        feedback.borrow_and_update();
        adapting.store(false, Ordering::SeqCst);
        if let Err(error) = result {
            if was_applying || features.get("tabs").is_some_and(|tabs| tabs["phase"] == "applying") {
                emit("threadTabsStatus", json!({"phase":"failed","message":error.message}));
            }
            for (name, _, _) in sidebar_features {
                if let Some(feature) = features.get_mut(name).filter(|feature| {
                    matches!(feature["phase"].as_str(), Some("prepared" | "applying"))
                }) {
                    set_sidebar_status(feature, false);
                }
            }
            publish_adapter_progress("failed", &error.message, &features, None);
            // 本轮没有完成应用，窗口的状态回读无法替代这次错误。
            retry.notified().await;
            continue;
        }
        tokio::select! { _ = retry.notified() => {}, _ = async {
            while !connection.is_closed() {
                tokio::select! {
                    Ok(()) = feedback.changed() => {
                        let status = feedback.borrow_and_update().clone();
                        if status["taskPanelComposerAvailable"] == true {
                            if let Some(task) = features.get_mut("taskPanel").filter(|task| task["phase"] == "checking") {
                                *task = check_task_panel(&connection).await;
                            }
                        }
                        publish_finished_adapters(&mut features, None, &status);
                        continue;
                    }
                    _ = tokio::time::sleep(Duration::from_secs(1)) => {}
                }
                // 原生模块可能延迟挂载，加载后同步更新启动器。
                if !awaiting_tabs && awaiting_sidebar.is_empty() { continue; }
                let Ok(status) = bridge::status(&connection).await else { continue; };
                let tabs_loaded = awaiting_tabs && status["threadTabsReady"] == true;
                let pending_count = awaiting_sidebar.len();
                awaiting_sidebar.retain(|(name, field)| {
                    let ready = status[*field] == true;
                    if ready { set_sidebar_status(features.get_mut(*name).unwrap(), true); }
                    !ready
                });
                if tabs_loaded || awaiting_sidebar.len() < pending_count {
                    publish_finished_adapters(&mut features, tabs_loaded.then_some(true), &status);
                    awaiting_tabs &= !tabs_loaded;
                }
            }
        } => break }
    }
    drop(handler);
}

fn set_core_restart_status(
    status: &mut Value,
    environment: &Environment,
    check: Option<(Instant, bool)>,
) {
    // 内置电脑操作组件的宿主只在仍经旧代理启动时需要重启。
    status["bundledCua"] = json!(environment.bundled_cua);
    status["ultrafastRestartRequired"] =
        json!(status["ready"] == true && check.is_some_and(|(_, required)| required));
}

async fn managed_status(
    targets: &BTreeMap<String, Target>,
    hash: &str,
    startup: Option<&str>,
) -> Result<Value, ApiError> {
    let applying = targets.values().any(|target| !target.connection.is_closed() && target.applying.load(Ordering::SeqCst));
    let mut first_ready = None;
    for (id, target) in targets {
        if target.connection.is_closed() {
            continue;
        }
        if let Ok(status) = bridge::status(&target.connection).await {
            if bridge::ready(&status, hash, startup) {
                // 复用每个窗口的状态回读，补检输入框并接收延迟加载的模块错误。
                if let Some(sender) = &target.adapter_feedback {
                    if !target.adapting.load(Ordering::SeqCst) {
                        let feedback = json!({
                            "taskPanelFailure": status["taskPanelFailure"],
                            "taskPanelComposerAvailable": status["taskPanelComposerAvailable"],
                            "nativeAdaptersFailures": status["nativeAdaptersFailures"],
                        });
                        sender.send_if_modified(|previous| {
                            // 输入框出现、计划模式就绪可能在相邻两次采样都返回 true。
                            // 页面在开始复检时已清空等待条件，不能吞掉下一次就绪信号。
                            if *previous == feedback && feedback["taskPanelComposerAvailable"] != true {
                                return false;
                            }
                            *previous = feedback;
                            true
                        });
                    }
                }
                first_ready.get_or_insert_with(|| json!({
                    "ready": true,
                    "pageVisible": status["pageVisible"] == true,
                    "threadTabsReady": status["threadTabsReady"] == true,
                    "dreamSkinPalette": status["dreamSkinPalette"],
                    "status": status,
                    "targetId": id,
                    "applyingNativeAdapters": applying
                }));
            }
        }
    }
    if let Some(status) = first_ready {
        return Ok(status);
    }
    Ok(json!({"ready":false,"pageVisible":false,"applyingNativeAdapters":applying}))
}

async fn open_panel(
    targets: &BTreeMap<String, Target>,
    hash: &str,
    startup: Option<&str>,
) -> Result<Value, ApiError> {
    for (id, target) in targets {
        let status = bridge::status(&target.connection).await?;
        if !bridge::ready(&status, hash, startup) {
            continue;
        }
        request_panel_open(&target.connection, Duration::from_secs(2)).await?;
        let deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < deadline {
            let status = bridge::status(&target.connection).await?;
            if bridge::ready(&status, hash, startup) && status["pageVisible"] == true {
                emit("panelOpened", json!({"openPanelSignalOpened":true}));
                return Ok(json!({"ready":true,"opened":true,"targetId":id,"status":status}));
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
    Err(ApiError::new(
        409,
        "PANEL_NOT_READY",
        "Managed Panel renderer is not ready to open",
    ))
}

async fn request_panel_open(
    connection: &cdp::Connection,
    timeout: Duration,
) -> Result<(), ApiError> {
    let deadline = Instant::now() + timeout;
    loop {
        match connection
            .evaluate("window.__codexPanelInjection__?.open()", None)
            .await
        {
            Ok(_) => return Ok(()),
            // DOM 加载完成不代表 React 路由已挂载；保留同一个连接，等原生导航就绪再打开。
            Err(error)
                if error.code == "CODEX_EVALUATION_FAILED"
                    && error.message.contains("无法连接 Codex 原生导航")
                    && Instant::now() < deadline =>
            {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            Err(error) => return Err(error),
        }
    }
}

async fn native_pet_selection(
    connection: &cdp::Connection,
    action: &str,
    lumi: &[Value],
    pet: Option<&str>,
) -> Result<Value, ApiError> {
    let expression = format!(
        "(async()=>({})(await ({})(),{},{},{}))()",
        include_str!("injector/assets/pet_selection.js"),
        include_str!("injector/assets/find_require.js"),
        json!(action),
        json!(lumi),
        json!(pet)
    );
    let value = connection.evaluate(&expression, None).await?;
    if !matches!(value.get("petId"), Some(Value::Null | Value::String(_))) {
        return Err(ApiError::new(502, "PET_SELECTION", "Codex 未返回有效的宠物选择"));
    }
    Ok(value)
}

async fn control_action(
    request: &Value,
    targets: &BTreeMap<String, Target>,
    hash: &str,
    startup: Option<&str>,
) -> Result<Value, ApiError> {
    match request["action"].as_str().unwrap_or("") {
        "status" => managed_status(targets, hash, startup).await,
        "open" => open_panel(targets, hash, startup).await,
        "app-server" => {
            let target = targets
                .values()
                .find(|target| !target.connection.is_closed())
                .ok_or_else(|| {
                    ApiError::new(
                        409,
                        "CODEX_NOT_READY",
                        "Panel renderer injection is waiting for Codex",
                    )
                })?;
            bridge::rpc(
                &target.connection,
                request["hostId"].as_str().unwrap_or("local"),
                request["method"].as_str().unwrap_or(""),
                request.get("params").cloned().unwrap_or(json!({})),
                request["timeoutMs"].as_u64().unwrap_or(30000).min(120000),
            )
            .await
        }
        "interrupt-thread" => {
            let target = targets
                .values()
                .find(|target| !target.connection.is_closed())
                .ok_or_else(|| {
                    ApiError::new(
                        409,
                        "CODEX_NOT_READY",
                        "Panel renderer injection is waiting for Codex",
                    )
                })?;
            let host = request["codexHostId"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 256)
                .ok_or_else(|| ApiError::new(400, "THREAD_BINDING", "Invalid native host"))?;
            let id = request["threadId"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 256)
                .ok_or_else(|| ApiError::new(400, "THREAD_BINDING", "Invalid native thread"))?;
            let response = bridge::rpc(
                &target.connection,
                host,
                "thread/read",
                json!({"threadId":id,"includeTurns":true}),
                10000,
            )
            .await?;
            let turn = response["thread"]["turns"].as_array().and_then(|turns| {
                turns
                    .iter()
                    .rev()
                    .find(|turn| turn["status"] == "inProgress")
            });
            if let Some(turn) = turn.filter(|turn| turn["id"].is_string()) {
                bridge::rpc(
                    &target.connection,
                    host,
                    "turn/interrupt",
                    json!({"threadId":id,"turnId":turn["id"]}),
                    10000,
                )
                .await?;
                Ok(json!({"interrupted":true,"turnId":turn["id"]}))
            } else {
                Ok(json!({"interrupted":false}))
            }
        }
        "pet-selection" | "use-lumi" | "cancel-lumi" | "use-pet" | "cancel-pet" => {
            let target = targets
                .values()
                .find(|target| !target.connection.is_closed())
                .ok_or_else(|| {
                    ApiError::new(409, "CODEX_NOT_READY", "请先通过 Panel 连接 Codex")
                })?;
            let environment = Environment::read()?;
            let packs = crate::pets::read(&environment.data_dir, &environment.app_root).await?;
            let action = request["action"].as_str().unwrap();
            let pet = request["petId"].as_str();
            if matches!(action, "use-pet" | "cancel-pet")
                && !packs
                    .as_array()
                    .is_some_and(|packs| packs.iter().any(|pack| pack["petId"].as_str() == pet))
            {
                return Err(ApiError::new(
                    404,
                    "PET_NOT_FOUND",
                    "该宠物尚未导入，请刷新宠物列表",
                ));
            }
            let lumi = packs
                .as_array()
                .into_iter()
                .flatten()
                .filter(|pack| pack["builtinLumi"] == true)
                .map(|pack| pack["petId"].clone())
                .collect::<Vec<_>>();
            target
                .connection
                .evaluate(
                    &format!("globalThis.__codexPanelPetAnimations__?.setPacks({packs})"),
                    None,
                )
                .await?;
            native_pet_selection(&target.connection, action, &lumi, pet).await
        }
        "retry-thread-tabs" => {
            if targets.is_empty() {
                return Err(ApiError::new(
                    409,
                    "CODEX_NOT_READY",
                    "请先通过 Panel 连接 Codex",
                ));
            }
            for target in targets.values() {
                target.retry.notify_one();
            }
            Ok(json!({"retrying":true}))
        }
        _ => Err(ApiError::new(
            400,
            "CONTROL_ACTION",
            "Unsupported Panel control action",
        )),
    }
}

// 注入器仅提供可选的原生信息。更新清单和下载任务由启动器的独立子进程持有。
async fn native_update_context(
    connection: &cdp::Connection,
    adapting: &AtomicBool,
    action: &str,
) -> Result<Value, ApiError> {
    if action == "codex-update-native-state" {
        return update_bindings::native_state(connection).await;
    }
    let channel = match update_bindings::read(connection, "channel").await {
        Err(error) if error.code == "UPDATE_CHANNEL_PENDING"
            || (error.code == "UPDATE_BINDING" && adapting.load(Ordering::SeqCst)) => {
                return Ok(json!({"pending":true}));
            }
        other => other?,
    };
    let beta = channel["beta"].as_bool()
        .ok_or_else(|| ApiError::new(409, "UPDATE_CHANNEL", "无法读取 Codex 更新频道"))?;
    let account = bridge::rpc(connection, "local", "account/read", json!({"refreshToken":false}), 3000)
        .await.ok();
    let plan = normalize_codex_plan_type(
        account.as_ref().and_then(|account| account["account"].get("planType")),
    );
    Ok(json!({"beta":beta, "planType":plan}))
}

#[derive(Default)]
struct UpdateCheck {
    started: Option<Instant>,
    result: Option<Value>,
    working: bool,
    manual: bool,
}

pub async fn run_updates(args: &[String]) -> Result<(), ApiError> {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    if !cfg!(target_os = "macos") {
        return Err(ApiError::new(400, "UPDATE_PLATFORM", "直接下载 Codex 更新目前仅支持 macOS"));
    }
    let [app] = args else {
        return Err(ApiError::new(400, "USAGE_ERROR", "缺少 Codex 应用路径"));
    };
    let environment = Environment::read()?;
    let updates = crate::codex_update::UpdateManager::new(
        app.into(), environment.data_dir, environment.app_root,
    );
    if let Err(error) = updates.restore().await {
        // 未通过校验的暂存包不能安装，仍允许从官方清单重新下载。
        eprintln!("恢复已下载的 Codex 更新失败：{error}");
    }
    let checks = Arc::new(tokio::sync::Mutex::new(UpdateCheck::default()));
    let mut input = BufReader::new(tokio::io::stdin()).lines();
    let mut output = tokio::io::stdout();
    let result = async {
        while let Some(line) = input.next_line().await? {
            let result = match serde_json::from_str(&line) {
                Ok(request) => update_action(
                    &request, &updates, &checks, environment.preferences_file.as_deref(),
                    |action| {
                        let runtime = environment.runtime_file.clone();
                        async move {
                            let runtime = runtime.ok_or_else(|| {
                                ApiError::new(409, "CODEX_NOT_READY", "Codex 尚未连接")
                            })?;
                            control_request(&runtime, action, json!({})).await
                        }
                    },
                ).await,
                Err(error) => Err(ApiError::from(error)),
            };
            let response = match result {
                Ok(value) => json!({"ok":true, "result":value}),
                Err(error) => json!({"ok":false, "error":error.message}),
            };
            output.write_all(format!("{response}\n").as_bytes()).await?;
            output.flush().await?;
        }
        Ok::<_, ApiError>(())
    }.await;
    updates.cancel().await?;
    result
}

async fn update_action<F>(
    request: &Value,
    updates: &Arc<crate::codex_update::UpdateManager>,
    checks: &Arc<tokio::sync::Mutex<UpdateCheck>>,
    preferences_file: Option<&Path>,
    context: impl Fn(&'static str) -> F,
) -> Result<Value, ApiError>
where
    F: std::future::Future<Output = Result<Value, ApiError>> + Send + 'static,
{
    let action = request["action"].as_str().unwrap_or("");
    let direct =
        match action {
            "pause-codex-update" => Some(updates.pause().await.ok_or_else(|| {
                ApiError::new(409, "UPDATE_STATE", "当前没有可暂停的 Codex 下载")
            })?),
            "resume-codex-update" => Some(updates.resume().await.ok_or_else(|| {
                ApiError::new(409, "UPDATE_STATE", "当前没有可继续的 Codex 下载")
            })?),
            "cancel-codex-update" => Some(updates.cancel().await?.ok_or_else(|| {
                ApiError::new(409, "UPDATE_STATE", "当前没有可取消的 Codex 下载")
            })?),
            "discard-staged-codex-update" => {
                let build = request["targetBuild"].as_str()
                    .ok_or_else(|| ApiError::new(400, "UPDATE_STATE", "缺少已下载的 Codex 构建号"))?;
                Some(updates.discard_staged(build).await?)
            }
            "codex-update-status" | "check-codex-updates" | "download-codex-update" => None,
            _ => return Err(ApiError::new(400, "UPDATE_ACTION", "无效的 Codex 更新操作")),
        };
    let connected = request["connected"] == true;
    let native = if connected && direct.is_none() {
        tokio::time::timeout(Duration::from_secs(2), context("codex-update-native-state"))
            .await.ok().and_then(Result::ok)
    } else {
        None
    };
    let native_known = native.is_some();
    let native = native.unwrap_or(json!({"ready":false, "downloading":false}));
    let current = match action {
        "codex-update-status" | "check-codex-updates" => updates.current().await,
        _ => None,
    };
    let mut status = if let Some(status) = direct {
        status
    } else {
        if action == "download-codex-update" {
            updates
                .begin(request["targetBuild"].as_str(), &native)
                .await?
        } else if let Some(current) = current.as_ref().filter(|status| {
            action == "codex-update-status" && !status["stagedBuild"].is_string()
        }) {
            current.clone()
        } else {
            let automatic_checks_blocked =
                config::codex_auto_update_check_disabled(preferences_file).await;
            let mut state = checks.lock().await;
            let expired = state
                .started
                .is_none_or(|started| started.elapsed() >= Duration::from_secs(15 * 60));
            let force = action == "check-codex-updates";
            if force {
                updates.clear_inactive_download_status().await;
                state.result = None;
                // 自动查询正在读频道时，手动请求复用这次查询并允许稳定版清单。
                state.manual = true;
            }
            if !state.working && (force || (connected && expired && !automatic_checks_blocked)) {
                state.manual = force;
                state.working = true;
                let read_channel = connected.then(|| context("codex-update-channel"));
                let updates = updates.clone();
                let checks = checks.clone();
                tokio::spawn(async move {
                    let channel = match read_channel {
                        Some(read) => tokio::time::timeout(Duration::from_secs(7), read).await
                            .unwrap_or_else(|_| Err(ApiError::new(504, "UPDATE_CHANNEL", "读取 Codex 频道超时"))),
                        None => Ok(Value::Null),
                    };
                    let channel = {
                        let mut state = checks.lock().await;
                        let channel = match channel {
                            Ok(channel) if channel["beta"].is_boolean() => {
                                state.started = Some(Instant::now());
                                channel
                            }
                            // 断连时使用的清单不能延迟重连后按实际频道进行的自动检查。
                            _ if state.manual => {
                                state.started = None;
                                json!({"beta":false, "planType":"free"})
                            }
                            unavailable => {
                                state.working = false;
                                // 等待适配期间保留用户已手动检查到的清单。
                                if !state.result.as_ref().is_some_and(|result| result["versions"].is_array()) {
                                    state.result = Some(match unavailable {
                                        Err(error) => json!({"status":"error","error":error.message}),
                                        Ok(_) => json!({"status":"pending"}),
                                    });
                                }
                                return;
                            }
                        };
                        state.result = None;
                        channel
                    };
                    let result = updates.check(channel).await.map(|result| {
                        // 下载器独占完整清单，启动器只接收展示字段。
                        json!({"status":result["status"], "installedVersion":result["installedVersion"], "versions":result["versions"]})
                    });
                    let mut state = checks.lock().await;
                    state.working = false;
                    state.result = Some(match result {
                        Ok(value) => value,
                        Err(error) => json!({"status":"error","error":error.message}),
                    });
                });
            }
            let result = state.result.clone().unwrap_or(Value::Null);
            let checking = result.is_null() && state.working;
            drop(state);
            let message = if native["ready"] == true {
                "更新已下载，可安装并重新连接".to_owned()
            } else if native["downloading"] == true {
                "Codex 正在下载更新".to_owned()
            } else if checking {
                "正在检查更新…".into()
            } else if !connected && (result.is_null() || result["status"] == "pending") {
                "无需连接 Codex，点击检查更新可选择版本。".into()
            } else if result.is_null() || (automatic_checks_blocked && result["status"] == "pending") {
                "自动检查已关闭，可手动检查更新。".into()
            } else {
                match result["status"].as_str() {
                    Some("pending") => "正在等待 Codex 更新接口就绪…".into(),
                    Some("available") => format!(
                        "当前版本 {}",
                        result["installedVersion"].as_str().unwrap_or("")
                    ),
                    Some("rollback_available") => format!(
                        "当前版本 {}，可选择较旧版本",
                        result["installedVersion"].as_str().unwrap_or("")
                    ),
                    Some("up_to_date") => "当前已是最新版".into(),
                    Some("no_package") => "有新版本，官方未提供适用的更新包".into(),
                    _ => format!(
                        "暂时无法检查更新{}",
                        result["error"]
                            .as_str()
                            .map(|value| format!("：{value}"))
                            .unwrap_or_default()
                    ),
                }
            };
            // 官方清单仅供管理器保留；前端只得到版本和显示状态。
            json!({"ready":native["ready"],"available":matches!(result["status"].as_str(), Some("available" | "rollback_available")),"downloading":native["downloading"],"checking":checking&&native["ready"]!=true&&native["downloading"]!=true,"message":message,"versions":if native["ready"]==true||native["downloading"]==true{json!([])}else{result["versions"].clone()}})
        }
    };
    if let Some(staged) = current.filter(|status| status["stagedBuild"].is_string()) {
        status = staged;
    }
    if status["stagedBuild"].is_string() {
        // 检查版本时保留已下载包的安装入口，并提供同一份检查结果供重新选档。
        let state = checks.lock().await;
        status["checking"] = json!(state.working && state.result.is_none());
        if let Some(result) = &state.result {
            if let Some(published) = result["versions"].as_array() {
                let mut versions = published.clone();
                if let Some(staged) = status["versions"].get(0) {
                    if let Some(row) = versions.iter_mut().find(|row| row["build"] == staged["build"]) {
                        // 清单可能已改用另一种包，已下载项应展示实际下载的包。
                        if staged["packageSize"].is_number() {
                            row["packageSize"] = staged["packageSize"].clone();
                            row["packageKind"] = staged["packageKind"].clone();
                        }
                    } else {
                        versions.push(staged.clone());
                    }
                }
                status["versions"] = json!(versions);
            }
            if let Some(error) = result["error"].as_str() {
                status["message"] = json!(format!(
                    "{} · 暂时无法检查更新：{error}",
                    status["message"].as_str().unwrap_or("")
                ));
            }
        }
    }
    let mut versions = status["versions"].as_array().cloned().unwrap_or_default();
    if let Some(installed) = updates.installed_version_row().await {
        versions.retain(|row| row["build"] != installed["build"]);
        versions.push(installed);
    }
    Ok(json!({
        "ready": status["ready"] == true || native["ready"] == true,
        "codexUpdateNativeKnown": native_known,
        "codexUpdateNativeReady": native["ready"] == true,
        "codexUpdateNativeDownloading": native["downloading"] == true,
        "codexUpdateReady": status["ready"] == true,
        "codexUpdateAvailable": status["available"] == true,
        "codexUpdateDownloading": status["downloading"] == true,
        "codexUpdatePhase": status["phase"].as_str().unwrap_or_default(),
        "codexUpdateMessage": status["message"].as_str().unwrap_or_default(),
        "codexUpdateChecking": status["checking"] == true,
        "codexUpdateAdapterWarning": status["adapterWarning"],
        "codexUpdateVersions": versions,
        "codexUpdateStagedBuild": status["stagedBuild"],
    }))
}

fn normalize_codex_plan_type(value: Option<&Value>) -> Value {
    let plan = value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty() && !value.eq_ignore_ascii_case("unknown"));
    json!(plan.unwrap_or("free"))
}

async fn start_server(environment: &Environment, cli: Option<&Path>) -> Result<Child, ApiError> {
    let executable = std::env::current_exe()?;
    let mut command = tokio::process::Command::new(executable);
    command
        .arg("serve")
        .env("CODEX_PANEL_APP_ROOT", &environment.app_root)
        .env("CODEX_PANEL_DATA_DIR", &environment.data_dir)
        .env("CODEX_PANEL_PORT", environment.panel_port.to_string())
        .env("CODEX_PANEL_VERSION", &environment.version)
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    if let Some(token) = &environment.token {
        command.env("CODEX_PANEL_INSTANCE_TOKEN", token);
    }
    if let Some(secret) = &environment.secret {
        command.env("CODEX_PANEL_INSTANCE_SECRET", secret);
    }
    if let Some(cli) = cli {
        command.env("CODEX_EXECUTABLE", cli);
    }
    Ok(command.spawn()?)
}

async fn launch_codex(
    options: &Options,
    environment: &Environment,
    client: &reqwest::Client,
) -> Result<(processes::ManagedProcess, Option<cdp::Connection>, Option<AbortTask>), ApiError> {
    let executable = processes::executable(options).await?;
    let entry = match adapters::startup_entry(
        &options.app_path,
        environment,
        options.apply_adapters_after_update,
    ).await {
        Ok(entry) => entry,
        Err(error) => {
            eprintln!("Panel startup adapter cache: {}", error.message);
            None
        }
    };
    if options.pipe {
        let (child, connection) = processes::launch_pipe(&executable, environment).await?;
        // 自动附着必须先于查询版本发送，才能覆盖首个窗口的入口请求。
        let interception = if let Some(entry) = entry {
            match startup::intercept_browser(&connection, entry).await {
                Ok(task) => Some(AbortTask(task)),
                Err(error) => {
                    eprintln!("Panel startup interception: {}", error.message);
                    None
                }
            }
        } else {
            None
        };
        if let Err(error) = connection.send("Browser.getVersion", json!({})).await {
            connection.close();
            return Err(error);
        }
        return Ok((
            processes::ManagedProcess::Child(child),
            Some(connection),
            interception,
        ));
    }
    // 只有本次启动将使用的新端口才挂载浏览器级观察器。
    let interception = entry.filter(|_| {
        std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, options.port)).is_ok()
    }).map(|entry| {
        let client = client.clone();
        let port = options.port;
        AbortTask(tokio::spawn(async move {
            if let Err(error) = startup::intercept_tcp(client, port, entry).await {
                eprintln!("Panel startup interception: {}", error.message);
            }
        }))
    });
    let child = processes::launch_tcp(&executable, options, environment).await?;
    Ok((child, None, interception))
}

pub async fn run(args: &[String]) -> Result<(), ApiError> {
    let mut options = Options::parse(args)?;
    let mut environment = Environment::read()?;
    environment.bundled_cua = options.has_bundled_cua();
    #[cfg(windows)]
    {
        let app = options.app_executable.as_deref().unwrap_or(&options.app_path);
        environment.ultrafast_supported = !crate::windows_codex::is_store_install(app);
    }
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(3))
        .build()?;
    if options.control.is_some() || options.stop_managed || options.stop_residents {
        let path = environment.runtime_file.as_deref().ok_or_else(|| {
            ApiError::new(
                400,
                "RUNTIME_FILE",
                "Managed control requires CODEX_PANEL_RUNTIME_FILE",
            )
        })?;
        let action = if options.stop_managed || options.stop_residents {
            "shutdown"
        } else {
            options.control.as_deref().unwrap()
        };
        let value = control::request(
            path,
            options.startup_token.as_deref(),
            json!({"action":action}),
        )
        .await?;
        println!("{value}");
        return Ok(());
    }
    if options.discover_port {
        let port = processes::discover_port(&client, options.port)
            .await
            .ok_or_else(|| {
                ApiError::new(404, "CDP_DISCOVERY", "No debuggable Codex window found")
            })?;
        println!("{}", json!({"port":port}));
        return Ok(());
    }
    if options.daemon {
        let mut command = tokio::process::Command::new(std::env::current_exe()?);
        command
            .arg("inject")
            .args(args.iter().filter(|arg| arg.as_str() != "--daemon"));
        if !options.watch {
            command.arg("--watch");
        }
        let child = command
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()?;
        println!(
            "{}",
            json!({"launcher":{"pid":child.id()},"port":options.port})
        );
        return Ok(());
    }
    let (hash, source) = source(&environment, &options.app_path).await?;
    if options.status || options.open_existing {
        if options.startup_token.is_none() {
            return Err(ApiError::new(
                400,
                "STARTUP_TOKEN",
                "Managed inspection requires --startup-token",
            ));
        }
        let mut targets = BTreeMap::new();
        for target in processes::main_targets(&client, options.port).await? {
            let connection = cdp::Connection::websocket(
                target["webSocketDebuggerUrl"].as_str().unwrap(),
                options.port,
            )
            .await?;
            targets.insert(
                target["id"].as_str().unwrap_or("").to_owned(),
                Target {
                    connection,
                    _events: AbortTask(tokio::spawn(async {})),
                    skin_refresh: None,
                    adapter_feedback: None,
                    patches: None,
                    retry: Arc::new(tokio::sync::Notify::new()),
                    applying: Arc::new(AtomicBool::new(false)),
                    adapting: Arc::new(AtomicBool::new(false)),
                },
            );
        }
        let result = if options.open_existing {
            open_panel(&targets, &hash, options.startup_token.as_deref()).await?
        } else {
            managed_status(&targets, &hash, options.startup_token.as_deref()).await?
        };
        for target in targets.values() {
            target.connection.close();
        }
        if result["ready"] != true {
            return Err(ApiError::new(
                409,
                "PANEL_NOT_READY",
                "Panel renderer injection is not ready",
            ));
        }
        println!("{result}");
        return Ok(());
    }
    if !options.pipe {
        if let Some(port) = processes::discover_port(&client, options.port).await {
            options.apply_adapters_after_update &= port == options.port;
            options.port = port;
        } else if options.refresh_if_running {
            println!(
                "{}",
                json!({"refreshed":[],"skipped":"No debuggable Codex window is running"})
            );
            return Ok(());
        }
    }
    let cli = processes::cli_executable(&options, &environment).await.ok();
    environment.codex_executable = cli.clone();
    let policies = match &cli {
        Some(cli) => {
            crate::automation::PolicyManager::new_with_codex(
                &environment.data_dir,
                &std::env::current_exe()?,
                environment.runtime_file.as_deref(),
                cli.clone(),
            )
            .await?
        }
        None => {
            crate::automation::PolicyManager::new(
                &environment.data_dir,
                &std::env::current_exe()?,
                environment.runtime_file.as_deref(),
            )
            .await?
        }
    };
    let catalog =
        cli.as_ref()
            .zip(environment.preferences_file.as_ref())
            .map(|(cli, preferences)| {
                crate::models_adapter::CatalogAdapter::new(
                    cli.clone(),
                    environment.data_dir.clone(),
                    preferences.clone(),
                )
            });
    let mut preferences_revision = environment
        .preferences_file
        .as_ref()
        .and_then(|path| std::fs::metadata(path).ok())
        .and_then(|metadata| metadata.modified().ok());
    if let Some(catalog) = &catalog {
        // 仅恢复旧版占用的配置；会话目录在原生创建或恢复线程时按实际工作区生成。
        if let Err(error) = catalog.sync().await {
            eprintln!("Panel Ultrafast catalog not ready: {error}; Codex will use the current configuration");
        }
    }
    let mut server = if bridge::health(&client, &environment).await.is_ok() {
        None
    } else {
        Some(start_server(&environment, cli.as_deref()).await?)
    };
    let service_deadline = Instant::now() + Duration::from_secs(15);
    loop {
        match bridge::health(&client, &environment).await {
            Ok(()) => break,
            Err(error) if Instant::now() >= service_deadline => return Err(error),
            Err(_) => tokio::time::sleep(Duration::from_millis(100)).await,
        }
    }
    emit("serviceReady", json!({"panelServiceReady":true}));
    let (control_tx, mut control_rx) = mpsc::channel::<control::Request>(64);
    #[cfg(windows)]
    if options.watch {
        let sender = control_tx.clone();
        std::thread::spawn(move || {
            use std::io::BufRead;
            for line in std::io::stdin().lock().lines().map_while(Result::ok) {
                let action = match line.trim() {
                    "open" => "open",
                    "status" => "status",
                    "retry-thread-tabs" => "retry-thread-tabs",
                    "sync-dream-skin" => "sync-dream-skin",
                    "stop" => "shutdown",
                    _ => continue,
                };
                let (response, _) = tokio::sync::oneshot::channel();
                if sender
                    .blocking_send(control::Request {
                        value: json!({"action":action}),
                        response,
                    })
                    .is_err()
                {
                    break;
                }
            }
        });
        emit("openSignalReady", json!({"openPanelSignalReady":true}));
    }
    let mut descriptor = None;
    let mut control_task = None;
    if let (Some(file), Some(startup)) = (&environment.runtime_file, &options.startup_token) {
        let path = control::socket_path(file, startup);
        control_task = Some(control::listen(&path, startup, control_tx.clone()).await?);
        let value = control::Descriptor {
            version: 2,
            pid: std::process::id(),
            url: environment.base_url(),
            control_socket: path.to_string_lossy().into_owned(),
            startup_token: startup.clone(),
            transport: if options.pipe { "pipe" } else { "tcp" }.into(),
            port: (!options.pipe).then_some(options.port),
        };
        control::publish(file, &value).await?;
        descriptor = Some(value);
    }
    let (mut codex, mut browser, mut startup_interception) = if options.pipe
        || options.launch && processes::main_targets(&client, options.port)
            .await
            .map_or(true, |targets| targets.is_empty())
            && !processes::codex_running(&options).await
    {
        let (process, browser, interception) = launch_codex(&options, &environment, &client).await?;
        (Some(process), browser, interception)
    } else {
        (None, None, None)
    };
    let mut targets = BTreeMap::<String, Target>::new();
    let mut avatars = BTreeMap::<String, Avatar>::new();
    let primary = Arc::new(tokio::sync::Mutex::new(None));
    let mut shared = None;
    let mut shared_error = String::new();
    let mut ticker = tokio::time::interval(Duration::from_secs(2));
    let mut open_pending = options.open;
    let mut restart_pending = false;
    let mut pets_revision = None;
    let mut stop = false;
    let mut last_error = String::new();
    let mut ultrafast_check: Option<(Instant, bool)> = None;
    #[cfg(unix)]
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    #[cfg(unix)]
    let mut open_signal =
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::user_defined2())?;
    loop {
        tokio::select! {
            _=tokio::signal::ctrl_c()=>stop=true,
            _=async { #[cfg(unix)] {terminate.recv().await;} #[cfg(not(unix))] {std::future::pending::<()>().await;} }=>stop=true,
            _=async { #[cfg(unix)] {open_signal.recv().await;} #[cfg(not(unix))] {std::future::pending::<()>().await;} }=>open_pending=true,
            request=control_rx.recv()=>{
                if let Some(request)=request {
                    if let Some(action @ ("codex-update-native-state" | "codex-update-channel")) = request.value["action"].as_str() {
                        let Some(target) = targets.values().find(|target| !target.connection.is_closed()) else {
                            let _ = request.response.send(Err(ApiError::new(409, "CODEX_NOT_READY", "Codex 尚未连接")));
                            continue;
                        };
                        let connection = target.connection.clone();
                        let adapting = target.adapting.clone();
                        let action = action.to_owned();
                        // 频道和账号查询不应阻塞渲染器状态轮询。
                        tokio::spawn(async move {
                            let _ = request.response.send(native_update_context(&connection, &adapting, &action).await);
                        });
                        continue;
                    }
                    if request.value["action"] == "sync-dream-skin" {
                        let acknowledgments = targets
                            .values()
                            .filter_map(|target| target.skin_refresh.as_ref())
                            .map(|target| {
                                let (response, acknowledgment) = oneshot::channel();
                                target.try_send(response).ok().map(|_| acknowledgment)
                            })
                            .collect::<Vec<_>>();
                        if !request.response.is_closed() {
                            tokio::spawn(async move {
                                let ready = !acknowledgments.is_empty()
                                    && tokio::time::timeout(Duration::from_millis(2500), async {
                                        for acknowledgment in acknowledgments {
                                            let Some(acknowledgment) = acknowledgment else { return false; };
                                            if !matches!(acknowledgment.await, Ok(true)) {
                                                return false;
                                            }
                                        }
                                        true
                                    }).await.unwrap_or(false);
                                let _ = request.response.send(Ok(json!({"ready":ready})));
                            });
                        }
                        continue;
                    }
                    let mut result=if request.value["action"]=="shutdown"{stop=true;Ok(json!({"stopping":true}))}
                        else if request.value["action"]=="open"&&!targets.values().any(|target|!target.connection.is_closed()){
                            open_pending=true;Ok(json!({"ready":false,"opening":true}))
                        }else{control_action(&request.value,&targets,&hash,options.startup_token.as_deref()).await};
                    if request.value["action"] == "status" {
                        if let Ok(status) = result.as_mut() {
                            set_core_restart_status(status, &environment, ultrafast_check);
                        }
                    }
                    #[cfg(windows)]
                    if request.value["action"]=="open"&&result.is_ok(){if let Some(pid)=codex.as_ref().and_then(processes::ManagedProcess::id){if let Err(error)=crate::windows_codex::activate_windows_window(pid).await{eprintln!("Panel foreground: {error}");}}}
                    let _=request.response.send(result);
                }
            },
            _=ticker.tick()=>{
                if let Some(child)=server.as_mut(){if child.try_wait()?.is_some(){server=Some(start_server(&environment,cli.as_deref()).await?);}}
                let revision=environment.preferences_file.as_ref().and_then(|path|std::fs::metadata(path).ok()).and_then(|metadata|metadata.modified().ok());
                if revision!=preferences_revision{ultrafast_check=None;preferences_revision=revision;if let Some(catalog)=&catalog{let catalog=catalog.clone();tokio::spawn(async move{if let Err(error)=catalog.sync().await{eprintln!("Panel Ultrafast catalog: {error}");}});}}
                let exited=if let Some(process)=codex.as_mut(){process.exited().await?}else{None};
                if let Some(status)=exited{
                    codex=None;
                    ultrafast_check = None;
                    drop(startup_interception.take());
                    for target in targets.values(){if browser.is_some(){target.connection.detach().await;}else{target.connection.close();}}
                    for avatar in avatars.values(){if browser.is_some(){avatar.connection.detach().await;}else{avatar.connection.close();}}
                    targets.clear();avatars.clear();if let Some(connection)=browser.take(){connection.close();}
                    *primary.lock().await=None;
                    // 正常退出保持待机；只有用户再次打开或自有进程异常退出才重新启动。
                    restart_pending=!status&&!cfg!(windows);
                    emit("waitingForCodex",json!({"normalExit":status}));
                }
                if codex.is_none()&&options.launch&&(open_pending||restart_pending)&&!processes::codex_running(&options).await{
                    match launch_codex(&options,&environment,&client).await{
                        Ok((child,connection,interception))=>{codex=Some(child);browser=connection;startup_interception=interception;restart_pending=false;},
                        Err(error)=>{if last_error!=error.message{emit("waitingForCodex",json!({"message":error.message}));last_error=error.message;}}
                    }
                }
                let available=if let Some(browser)=&browser {
                    browser.send("Target.getTargets",json!({})).await.map(|value|value["targetInfos"].as_array().cloned().unwrap_or_default().into_iter().filter(cdp::is_main_target).collect::<Vec<_>>())
                }else{processes::main_targets(&client,options.port).await};
                match available {
                    Ok(available)=>{
                        let ids=available.iter().filter_map(|target|target.get("id").or_else(||target.get("targetId")).and_then(Value::as_str)).collect::<Vec<_>>();
                        let obsolete=targets.iter().filter(|(id,target)|target.obsolete(ids.contains(&id.as_str()))).map(|(id,_)|id.clone()).collect::<Vec<_>>();
                        for id in obsolete{if let Some(target)=targets.remove(&id){if browser.is_some(){target.connection.detach().await;}else{target.connection.close();}}}
                        for target in available {
                            let id=target.get("id").or_else(||target.get("targetId")).and_then(Value::as_str).unwrap_or("").to_owned();
                            if targets.contains_key(&id){continue;}
                            let connection=if let Some(browser)=&browser{browser.attach(&id).await}else{cdp::Connection::websocket(target["webSocketDebuggerUrl"].as_str().unwrap_or(""),options.port).await};
                            let result=match connection {Ok(connection)=>{
                                let result=attach(connection.clone(),&source,&hash,open_pending,&environment,&options,&client,policies.clone()).await;
                                if result.is_err(){if browser.is_some(){connection.detach().await;}else{connection.close();}}result
                            },Err(error)=>Err(error)};
                            match result {
                                Ok(target)=>{
                                    // 更新后的预热只用于首次启动。
                                    options.apply_adapters_after_update = false;
                                    let policy_manager=policies.clone();let rpc=bridge::native_automation_rpc(&target.connection);
                                    tokio::spawn(async move{if let Err(error)=policy_manager.restore(rpc).await{eprintln!("Panel automation policy restore: {}",error.message);}});
                                    let start_adapters=target.retry.clone();
                                    targets.insert(id,target);last_error.clear();
                                    #[cfg(windows)]if open_pending{if let Some(pid)=codex.as_ref().and_then(processes::ManagedProcess::id){if let Err(error)=crate::windows_codex::activate_windows_window(pid).await{eprintln!("Panel foreground: {error}");}}}
                                    open_pending=false;
                                    emit("injected",json!({"panelManagedReady":true}));
                                    start_adapters.notify_one();
                                },
                                Err(error)=>if last_error!=error.message{emit("waitingForCodex",json!({"message":error.message}));last_error=error.message;},
                            }
                        }
                        if open_pending&&!targets.is_empty(){if open_panel(&targets,&hash,options.startup_token.as_deref()).await.is_ok(){
                            #[cfg(windows)]if let Some(pid)=codex.as_ref().and_then(processes::ManagedProcess::id){if let Err(error)=crate::windows_codex::activate_windows_window(pid).await{eprintln!("Panel foreground: {error}");}}
                            open_pending=false;
                        }}
                        *primary.lock().await=targets.values().find(|target|!target.connection.is_closed()).map(|target|target.connection.clone());
                        if let Err(error)=sync_shared_session(&mut shared,&environment,cli.as_deref(),&primary).await{
                            if shared_error!=error.message{eprintln!("Panel shared session: {}",error.message);shared_error=error.message;}
                        }else{shared_error.clear();}
                        if !targets.values().any(|target|target.adapting.load(Ordering::SeqCst)) {
                            match sync_avatars(&mut avatars,browser.as_ref(),&client,&environment,&options,&hash).await{
                                Ok(true)=>pets_revision=None,Ok(false)=>{},Err(error)=>eprintln!("Panel avatar: {}",error.message),
                            }
                        }
                        let index=environment.data_dir.join("pet-animations/index.json");
                        let revision=(std::fs::metadata(index).ok().and_then(|metadata|metadata.modified().ok()),preferences_revision);
                        if pets_revision.as_ref()!=Some(&revision){
                            match crate::pets::read(&environment.data_dir,&environment.app_root).await{
                                Ok(packs)=>{
                                    let preferences=match &environment.preferences_file{Some(path)=>tokio::fs::read(path).await.ok().and_then(|bytes|serde_json::from_slice::<Value>(&bytes).ok()).unwrap_or(Value::Null),None=>Value::Null};
                                    let expression=format!("globalThis.__codexPanelPetAnimations__?.setPacks({packs});globalThis.__codexPanelPetAnimations__?.setSoundEnabled({});",preferences["petSounds"]!=false);
                                    let mut success=true;
                                    for connection in targets.values().map(|target|&target.connection).chain(avatars.values().map(|avatar|&avatar.connection)){if connection.evaluate(&expression,None).await.is_err(){success=false;}}
                                    if success{pets_revision=Some(revision);}
                                },Err(error)=>eprintln!("Panel pet sync: {}",error.message),
                            }
                        }
                        let mut status=managed_status(&targets,&hash,options.startup_token.as_deref()).await?;
                        if status["ready"] == true {
                            if ultrafast_check.is_none_or(|(at, _)| at.elapsed() >= Duration::from_secs(10)) {
                                let restart_required = processes::ultrafast_restart_required(&options, &environment).await;
                                ultrafast_check = Some((Instant::now(), restart_required));
                            }
                        } else {
                            ultrafast_check = None;
                        }
                        set_core_restart_status(&mut status, &environment, ultrafast_check);
                        emit("managedStatus",json!({"panelManagedStatus":status}));
                        if !options.watch {if targets.is_empty(){return Err(ApiError::new(409,"PANEL_INJECTION","No compatible Codex main window could be injected"));}break;}
                    },
                    Err(error)=>{
                        ultrafast_check = None;
                        if !options.watch{return Err(error);}
                        if last_error != error.message {
                            if error.code == "CDP_CONNECT" && codex.is_some() && targets.is_empty() {
                                eprintln!("Panel Codex target discovery: {}", error.message);
                                emit("waitingForCodex", json!({}));
                            } else {
                                emit("waitingForCodex", json!({"message":error.message}));
                            }
                            last_error = error.message;
                        }
                        if options.attach_existing&&!options.pipe {
                            if let Some(port)=processes::discover_port(&client,options.port).await{
                                options.apply_adapters_after_update &= port == options.port;
                                options.port=port;
                                if let (Some(file),Some(descriptor))=(&environment.runtime_file,descriptor.as_mut()){descriptor.port=Some(port);control::publish(file,descriptor).await?;}
                            }
                        }
                    }
                }
            }
        }
        if stop {
            break;
        }
    }
    drop(startup_interception);
    policies.close();
    if let Some(shared) = shared {
        shared.gateway.close().await?;
    }
    for avatar in avatars.values() {
        if browser.is_some() {
            avatar.connection.detach().await;
        } else {
            avatar.connection.close();
        }
    }
    for target in targets.values() {
        if stop {
            // 退出时只断开桥接，当前 Codex 文档继续使用已加载的皮肤。
            target._events.0.abort();
        }
        if browser.is_some() {
            target.connection.detach().await;
        } else {
            target.connection.close();
        }
    }
    if let Some(browser) = browser {
        browser.close();
    }
    if let Some(task) = control_task {
        task.abort();
    }
    if let (Some(file), Some(descriptor)) = (&environment.runtime_file, &descriptor) {
        control::remove(file, descriptor).await?;
        #[cfg(unix)]
        {
            let _ = tokio::fs::remove_file(&descriptor.control_socket).await;
        }
    }
    if let Some(mut child) = server {
        #[cfg(unix)]
        if let Some(pid) = child.id() {
            unsafe {
                libc::kill(pid as i32, libc::SIGTERM);
            }
        }
        #[cfg(windows)]
        {
            let _ = child.start_kill();
        }
        if tokio::time::timeout(Duration::from_secs(5), child.wait())
            .await
            .is_err()
        {
            let _ = child.start_kill();
            let _ = child.wait().await;
        }
    }
    if let Some(catalog) = catalog {
        catalog.close().await;
    }
    // Codex 属于用户应用，关闭 Panel 只释放控制连接，不终止应用本身。
    drop(codex);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    #[test]
    fn missing_or_unknown_codex_plan_uses_free_rollout() {
        assert_eq!(normalize_codex_plan_type(None), json!("free"));
        assert_eq!(normalize_codex_plan_type(Some(&Value::Null)), json!("free"));
        assert_eq!(normalize_codex_plan_type(Some(&json!(""))), json!("free"));
        assert_eq!(normalize_codex_plan_type(Some(&json!("unknown"))), json!("free"));
        assert_eq!(normalize_codex_plan_type(Some(&json!("UNKNOWN"))), json!("free"));
        assert_eq!(normalize_codex_plan_type(Some(&json!("pro"))), json!("pro"));
    }

    #[test]
    fn runtime_patch_failures_mark_the_affected_feature_failed() {
        let mut features = BTreeMap::from([
            (
                "terminal".into(),
                json!({"feature":"terminal","phase":"ready"}),
            ),
            (
                "summaryLayout".into(),
                json!({"feature":"summaryLayout","phase":"ready"}),
            ),
        ]);
        mark_runtime_adapter_failures(
            &mut features,
            &json!({
                "nativeAdaptersFailures": {"terminal": "terminal-module"}
            }),
        );
        assert_eq!(features["terminal"]["phase"], "failed");
        assert_eq!(
            features["terminal"]["message"],
            "Codex 原生模块 terminal-module 与当前版本不匹配"
        );
        assert_eq!(features["summaryLayout"]["phase"], "ready");
    }

    #[tokio::test]
    async fn initial_attachment_accepts_interactive_but_reload_waits_for_complete() {
        for allow_interactive in [true, false] {
            let (client, server) = tokio::io::duplex(4096);
            let (reader, writer) = tokio::io::split(client);
            let connection = cdp::Connection::pipe(reader, writer);
            let peer = tokio::spawn(async move {
                let (reader, mut writer) = tokio::io::split(server);
                let mut reader = BufReader::new(reader);
                let states = if allow_interactive {
                    [("interactive", "about:blank"), ("interactive", "app://-/index.html")]
                } else {
                    [("interactive", "app://-/index.html"), ("complete", "app://-/index.html")]
                };
                for (ready_state, href) in states {
                    let mut bytes = Vec::new();
                    reader.read_until(0, &mut bytes).await.unwrap();
                    bytes.pop();
                    let request: Value = serde_json::from_slice(&bytes).unwrap();
                    assert_eq!(request["method"], "Runtime.evaluate");
                    let response = json!({"id":request["id"],"result":{"result":{"value":{
                        "readyState":ready_state,"href":href
                    }}}});
                    writer.write_all(format!("{response}\0").as_bytes()).await.unwrap();
                }
            });
            tokio::time::timeout(
                Duration::from_secs(1),
                wait_renderer(&connection, allow_interactive),
            ).await.expect("初次挂载不能依赖原生异步入口完成").unwrap();
            connection.close();
            peer.await.unwrap();
        }
    }

    #[tokio::test]
    async fn reloaded_main_context_restores_bridge_before_load_without_recursion() {
        let directory = tempfile::tempdir().unwrap();
        let environment = Environment {
            app_root: directory.path().into(), data_dir: directory.path().into(),
            runtime_file: None, preferences_file: None, profile: directory.path().into(),
            panel_port: 47823, token: None, secret: None, version: "fixture".into(),
            capability: "fixture-capability".into(), codex_executable: None,
            ultrafast_supported: true, bundled_cua: false,
        };
        let policies = crate::automation::PolicyManager::new(
            directory.path(), &directory.path().join("unused-runtime"), None,
        ).await.unwrap();
        let (client, server) = tokio::io::duplex(16384);
        let (reader, writer) = tokio::io::split(client);
        let connection = cdp::Connection::pipe(reader, writer);
        let events = tokio::spawn(bridge_events(
            connection.clone(), 7, environment, reqwest::Client::new(), None, policies.clone(),
            mpsc::channel(1).1,
        ));
        let peer = tokio::spawn(async move {
            let (reader, mut writer) = tokio::io::split(server);
            let mut reader = BufReader::new(reader);
            let mut started = false;
            let mut restored = false;
            let mut frame_reads = 0;
            let mut worlds = 0;
            loop {
                let mut bytes = Vec::new();
                assert_ne!(reader.read_until(0, &mut bytes).await.unwrap(), 0);
                bytes.pop();
                let request: Value = serde_json::from_slice(&bytes).unwrap();
                let method = request["method"].as_str().unwrap();
                let result = match method {
                    "Page.getFrameTree" => {
                        frame_reads += 1;
                        json!({"frameTree":{"frame":{"id":"main","url":"app://-/index.html"}}})
                    },
                    "Page.createIsolatedWorld" => {
                        worlds += 1;
                        assert_eq!(request["params"]["frameId"], "main");
                        // 创建桥接隔离世界也会通知 contextCreated，但不得再次进入安装。
                        let event = json!({"method":"Runtime.executionContextCreated","params":{"context":{"id":42,"auxData":{"isDefault":false,"frameId":"main"}}}});
                        writer.write_all(format!("{event}\0").as_bytes()).await.unwrap();
                        json!({"executionContextId":42})
                    },
                    "Runtime.evaluate" => json!({"result":{"value":null}}),
                    "Runtime.enable" | "Page.enable" | "Page.setBypassCSP" | "Runtime.addBinding" => json!({}),
                    _ => panic!("Unexpected bridge command: {method}"),
                };
                let response = json!({"id":request["id"],"result":result});
                writer.write_all(format!("{response}\0").as_bytes()).await.unwrap();
                if !started && method == "Runtime.evaluate" {
                    started = true;
                    // 故意不发送 loadEventFired，重载桥接必须仅靠主文档上下文恢复。
                    for (id, is_default, frame) in [(10, false, "main"), (11, true, "child"), (12, true, "main"), (12, true, "main")] {
                        let event = json!({"method":"Runtime.executionContextCreated","params":{"context":{"id":id,"auxData":{"isDefault":is_default,"frameId":frame}}}});
                        writer.write_all(format!("{event}\0").as_bytes()).await.unwrap();
                    }
                } else if method == "Runtime.evaluate" && request["params"]["contextId"] == 42
                    && request["params"]["expression"].as_str().unwrap().contains("__codexPanelHostHeartbeatV1") {
                    assert_eq!(worlds, 1);
                    assert_eq!(frame_reads, 3);
                    restored = true;
                    writer.write_all(b"{\"method\":\"Page.loadEventFired\",\"params\":{}}\0").await.unwrap();
                } else if restored && method == "Runtime.evaluate"
                    && request["params"]["expression"].as_str().unwrap().contains("__codexPanelIsolatedBridgeV1") {
                    // 提前安装没有取消原有 load 兜底；重复默认上下文与隔离上下文都没有额外安装。
                    assert_eq!(worlds, 2);
                    assert_eq!(frame_reads, 4);
                    break;
                }
            }
        });
        tokio::time::timeout(Duration::from_secs(2), peer).await
            .expect("主文档的桥接不能等待 load 事件").unwrap();
        connection.close();
        tokio::time::timeout(Duration::from_secs(1), events).await.unwrap().unwrap();
        policies.close();
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn codex_updates_work_without_injection_and_use_native_rollout_when_connected() {
        let (client, server) = tokio::io::duplex(16384);
        let (reader, writer) = tokio::io::split(client);
        let connection = cdp::Connection::pipe(reader, writer);
        let (channel_reads, mut read_channel) = mpsc::unbounded_channel();
        let channel_phase = Arc::new(std::sync::atomic::AtomicU8::new(0));
        let peer_phase = channel_phase.clone();
        let peer = tokio::spawn(async move {
            let (reader, mut writer) = tokio::io::split(server);
            let mut reader = BufReader::new(reader);
            loop {
                let mut bytes = Vec::new();
                if reader.read_until(0, &mut bytes).await.unwrap() == 0 { break; }
                bytes.pop();
                let request: Value = serde_json::from_slice(&bytes).unwrap();
                let expression = request["params"]["expression"].as_str().unwrap();
                let value = if expression.contains(")(\"channel\",null);") {
                    let phase = peer_phase.load(Ordering::SeqCst);
                    channel_reads.send(phase).unwrap();
                    match phase {
                        0 => json!({"needsNativeUpdateBinding":true}),
                        1 => json!({"nativeUpdateChannelPending":true}),
                        _ => json!({"beta":true}),
                    }
                } else if expression.contains("\"account/read\"") {
                    if peer_phase.load(Ordering::SeqCst) == 3 {
                        json!({"ok":true,"result":{"account":{"planType":"plus"}}})
                    } else {
                        json!({"ok":false,"error":"fixture account unavailable"})
                    }
                } else if expression.contains("window.__codexPanelInjection__") {
                    json!({"sourceHash":"fixture","startupToken":null,"entryMounted":true,"pageVisible":true,"threadTabsReady":true,"heartbeatAt":chrono::Utc::now().timestamp_millis()})
                } else { json!({"needsNativeUpdateBinding":true}) };
                writer.write_all(format!("{}\0", json!({"id":request["id"],"result":{"result":{"value":value}}})).as_bytes()).await.unwrap();
            }
        });
        let target = Target {
            connection: connection.clone(),
            _events: AbortTask(tokio::spawn(async {})),
            skin_refresh: None,
            adapter_feedback: None,
            patches: None,
            retry: Arc::new(tokio::sync::Notify::new()),
            applying: Arc::new(AtomicBool::new(false)), adapting: Arc::new(AtomicBool::new(false)),
        };
        let targets = BTreeMap::from([("fixture".into(), target)]);
        let directory = tempfile::tempdir().unwrap();
        let updates = crate::codex_update::UpdateManager::new(directory.path().join("Codex.app"), directory.path().join("data"), directory.path().join("assets"));
        let status = control_action(&json!({"action":"status"}), &targets, "fixture", None).await.unwrap();
        assert_eq!(status["ready"], true);
        assert_eq!(status["pageVisible"], true);
        assert_eq!(status["threadTabsReady"], true);
        assert_eq!(status["status"]["pageVisible"], true);
        assert!(status.get("codexUpdateVersions").is_none());

        let preferences = directory.path().join("preferences.json");
        tokio::fs::write(&preferences, r#"{"disableCodexAutoUpdateCheck":true}"#)
            .await
            .unwrap();
        let checks = Arc::new(tokio::sync::Mutex::new(UpdateCheck::default()));
        let poll = json!({"action":"codex-update-status","connected":true});
        let manual_check = json!({"action":"check-codex-updates","connected":true});
        let request = |request| update_action(request, &updates, &checks, Some(&preferences), |action| {
            let target = &targets["fixture"];
            let connection = target.connection.clone();
            let adapting = target.adapting.clone();
            async move { native_update_context(&connection, &adapting, action).await }
        });
        let status = request(&poll).await.unwrap();
        assert_eq!(status["codexUpdateChecking"], false);
        assert_eq!(status["codexUpdateMessage"], "自动检查已关闭，可手动检查更新。");
        assert_eq!(status["codexUpdateVersions"], json!([]));
        assert!(checks.lock().await.started.is_none());
        assert!(matches!(read_channel.try_recv(), Err(mpsc::error::TryRecvError::Empty)));

        let contents = directory.path().join("Codex.app/Contents");
        tokio::fs::create_dir_all(&contents).await.unwrap();
        tokio::fs::write(
            contents.join("Info.plist"),
            r#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
            <key>CFBundleShortVersionString</key><string>26.1204.1</string>
            <key>CFBundleVersion</key><string>36969</string>
            </dict></plist>"#,
        )
        .await
        .unwrap();
        use base64::{engine::general_purpose::STANDARD, Engine};
        use std::os::unix::fs::PermissionsExt;
        let framework = contents.join("Frameworks/Sparkle.framework");
        tokio::fs::create_dir_all(&framework).await.unwrap();
        let sparkle = framework.join("Sparkle");
        tokio::fs::write(&sparkle, b"fixture").await.unwrap();
        tokio::fs::set_permissions(sparkle, std::fs::Permissions::from_mode(0o755))
            .await
            .unwrap();
        let tools = directory.path().join("assets/tools");
        tokio::fs::create_dir_all(&tools).await.unwrap();
        let transport = tools.join("CodexTransport");
        // 账号读取失败后仍按 free 检查。模拟传输只匹配分流参数，不访问网络。
        let signature = STANDARD.encode([0; 64]);
        tokio::fs::write(
            &transport,
            format!(r#"#!/bin/sh
case "$1" in
  *"beta=false"*'plan_type=free')
    /bin/cat > "$2" <<'ROLLBACK'
<rss xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle"><channel>
  <item><sparkle:version>35000</sparkle:version><sparkle:shortVersionString>26.1201.1</sparkle:shortVersionString>
    <enclosure url="https://persistent.oaistatic.com/35000.zip" length="420" sparkle:edSignature="{signature}"/></item>
</channel></rss>
ROLLBACK
    exit 0 ;;
  *"beta=true"*'plan_type=free') echo "fixture free feed unavailable" >&2; exit 1 ;;
  *"beta=true"*'plan_type=plus') ;;
  "https://persistent.oaistatic.com/35000.zip") echo "requested rollback package" >&2; exit 1 ;;
  *) exit 2 ;;
esac
/bin/cat > "$2" <<'APPCAST'
<rss xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle"><channel>
  <item><sparkle:version>40556</sparkle:version><sparkle:shortVersionString>26.1209.41427</sparkle:shortVersionString>
    <sparkle:deltas><enclosure url="https://updates.oaistatic.com/40556.delta" length="42" sparkle:edSignature="{signature}" sparkle:deltaFrom="36969"/></sparkle:deltas></item>
  <item><sparkle:version>41015</sparkle:version><sparkle:shortVersionString>26.1212.21740</sparkle:shortVersionString>
    <enclosure url="https://persistent.oaistatic.com/41015.zip" length="420" sparkle:edSignature="{signature}"/></item>
</channel></rss>
APPCAST
"#),
        )
        .await
        .unwrap();
        tokio::fs::set_permissions(&transport, std::fs::Permissions::from_mode(0o700))
            .await
            .unwrap();

        let installed = json!({
            "version":"26.1204.1", "build":"36969", "verified":false, "adaptation":"unverified", "canDownload":false, "installed":true
        });
        let adaptation = if cfg!(target_arch = "aarch64") { "verified" } else { "unverified" };
        let mut wait_for_check = async |expected_phase: Option<u8>| {
            let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
            if let Some(phase) = expected_phase {
                assert_eq!(tokio::time::timeout_at(deadline, read_channel.recv()).await.unwrap(), Some(phase));
            }
            tokio::time::timeout_at(deadline, async {
                while checks.lock().await.working {
                    tokio::task::yield_now().await;
                }
            })
            .await
            .unwrap();
        };
        let offline_poll = json!({"action":"codex-update-status","connected":false});
        let offline_check = json!({"action":"check-codex-updates","connected":false});
        let offline_download = json!({"action":"download-codex-update","connected":false,"targetBuild":"35000"});
        let status = request(&offline_poll).await.unwrap();
        assert_eq!(status["codexUpdateNativeKnown"], false);
        assert_eq!(status["codexUpdateVersions"], json!([installed]));
        assert_eq!(request(&offline_check).await.unwrap()["codexUpdateChecking"], true);
        wait_for_check(None).await;
        let status = request(&offline_poll).await.unwrap();
        assert_eq!(status["codexUpdateVersions"][0]["build"], "35000");
        assert_eq!(status["codexUpdateVersions"][0]["downgrade"], true);
        assert_eq!(status["codexUpdateVersions"][0]["packageKind"], "full");
        assert!(!status.to_string().contains("oaistatic"));
        assert!(checks.lock().await.started.is_none());
        assert_eq!(request(&offline_download).await.unwrap()["codexUpdatePhase"], "preparing");
        tokio::time::timeout(Duration::from_secs(2), async {
            loop {
                let status = request(&offline_poll).await.unwrap();
                if status["codexUpdatePhase"] == "failed" {
                    assert!(status["codexUpdateMessage"].as_str().unwrap().contains("requested rollback package"));
                    break;
                }
                tokio::task::yield_now().await;
            }
        }).await.unwrap();

        // 已连接但原生更新接口尚未适配，手动检查仍能读取稳定版清单。
        let status = request(&manual_check).await.unwrap();
        assert_eq!(status["codexUpdateChecking"], true);
        wait_for_check(Some(0)).await;
        let status = request(&poll).await.unwrap();
        assert_eq!(status["codexUpdateChecking"], false);
        assert_eq!(status["codexUpdateVersions"][0]["build"], "35000");

        let expired = Instant::now() - Duration::from_secs(15 * 60);
        checks.lock().await.started = Some(expired);
        let status = request(&poll).await.unwrap();
        assert_eq!(status["codexUpdateChecking"], false);
        assert_eq!(checks.lock().await.started, Some(expired));

        tokio::fs::write(&preferences, r#"{"disableCodexAutoUpdateCheck":false}"#)
            .await
            .unwrap();
        checks.lock().await.result = None;
        targets["fixture"].adapting.store(true, Ordering::SeqCst);
        let status = request(&poll).await.unwrap();
        assert_eq!(status["ready"], false);
        wait_for_check(Some(0)).await;
        assert_eq!(checks.lock().await.started, Some(expired));
        channel_phase.store(1, Ordering::SeqCst);
        targets["fixture"].adapting.store(false, Ordering::SeqCst);
        let status = request(&poll).await.unwrap();
        assert_eq!(status["codexUpdateMessage"], "正在等待 Codex 更新接口就绪…");
        wait_for_check(Some(1)).await;
        assert_eq!(checks.lock().await.started, Some(expired));
        channel_phase.store(2, Ordering::SeqCst);
        let status = request(&poll).await.unwrap();
        assert_eq!(status["ready"], false);
        wait_for_check(Some(2)).await;
        let status = request(&poll).await.unwrap();
        assert_eq!(
            status["codexUpdateMessage"],
            "暂时无法检查更新：fixture free feed unavailable"
        );
        assert!(!checks.lock().await.working);
        assert_eq!(status["codexUpdateVersions"], json!([installed]));

        updates
            .seed_staged_fixture("26.1208.1", "40000", false)
            .await;
        channel_phase.store(3, Ordering::SeqCst);
        for automatic_checks_blocked in [true, false] {
            tokio::fs::write(
                &preferences,
                json!({"disableCodexAutoUpdateCheck":automatic_checks_blocked}).to_string(),
            )
            .await
            .unwrap();
            *checks.lock().await = UpdateCheck::default();

            let mut status = request(&poll).await.unwrap();
            if automatic_checks_blocked {
                assert_eq!(status["codexUpdateChecking"], false);
                assert_eq!(status["codexUpdateReady"], true);
                assert_eq!(status["codexUpdateVersions"], json!([
                    {"version":"26.1208.1","build":"40000","verified":false,"adaptation":"unverified","canDownload":false},
                    installed,
                ]));
                assert!(checks.lock().await.started.is_none());
                status = request(&manual_check).await.unwrap();
            }
            assert_eq!(status["codexUpdateChecking"], true);
            assert_eq!(status["codexUpdateStagedBuild"], "40000");

            wait_for_check(Some(3)).await;
            let status = request(&poll).await.unwrap();
            assert_eq!(status["codexUpdateChecking"], false);
            assert_eq!(status["codexUpdateReady"], true);
            assert_eq!(status["codexUpdateStagedBuild"], "40000");
            assert_eq!(status["codexUpdateVersions"], json!([
                {"version":"26.1212.21740","build":"41015","verified":false,"adaptation":adaptation,"canDownload":true,"packageKind":"full","packageSize":420},
                {"version":"26.1209.41427","build":"40556","verified":false,"adaptation":adaptation,"canDownload":true,"packageSize":42},
                {"version":"26.1208.1","build":"40000","verified":false,"adaptation":"unverified","canDownload":false},
                installed,
            ]));
        }

        let staged = directory.path().join("data/codex-update/staged");
        tokio::fs::create_dir_all(&staged).await.unwrap();
        tokio::fs::write(staged.join("metadata.json"), br#"{"availableBuildVersion":"40000"}"#)
            .await
            .unwrap();
        let neighboring_download = staged.with_file_name(".download-fixture");
        tokio::fs::create_dir(&neighboring_download).await.unwrap();
        let wrong_build = json!({"action":"discard-staged-codex-update","targetBuild":"40556"});
        let stale = request(&wrong_build).await.unwrap_err();
        assert_eq!(stale.status, 409);
        assert!(staged.exists());

        let discard = json!({"action":"discard-staged-codex-update","targetBuild":"40000"});
        let discarded = request(&discard).await.unwrap();
        assert_eq!(discarded["codexUpdateReady"], false);
        assert!(discarded["codexUpdateStagedBuild"].is_null());
        assert_eq!(discarded["codexUpdateMessage"], "已删除下载的 Codex 26.1208.1");
        assert_eq!(discarded["codexUpdateAvailable"], true);
        let official_versions = json!([
            {"version":"26.1212.21740","build":"41015","verified":false,"adaptation":adaptation,"canDownload":true,"packageKind":"full","packageSize":420},
            {"version":"26.1209.41427","build":"40556","verified":false,"adaptation":adaptation,"canDownload":true,"packageSize":42},
            installed,
        ]);
        assert_eq!(discarded["codexUpdateVersions"], official_versions);
        assert!(!staged.exists());
        assert!(neighboring_download.is_dir());
        assert!(contents.join("Info.plist").is_file());
        let status = request(&poll).await.unwrap();
        assert_eq!(status["codexUpdateReady"], false);
        assert_eq!(status["codexUpdateVersions"], official_versions);
        assert_eq!(managed_status(&BTreeMap::new(), "fixture", None).await.unwrap()["pageVisible"], false);
        connection.close();
        peer.await.unwrap();
    }

    #[tokio::test]
    async fn live_adapter_applications_do_not_block_each_other_or_progress() {
        let (client, server) = tokio::io::duplex(16384);
        let (reader, writer) = tokio::io::split(client);
        let connection = cdp::Connection::pipe(reader, writer);
        let (first_sent, first_received) = tokio::sync::oneshot::channel();
        let peer = tokio::spawn(async move {
            let mut first_sent = Some(first_sent);
            let (reader, mut writer) = tokio::io::split(server);
            let mut reader = BufReader::new(reader);
            let mut requests = Vec::new();
            for index in 0..2 {
                let mut bytes = Vec::new();
                reader.read_until(0, &mut bytes).await.unwrap();
                bytes.pop();
                requests.push(serde_json::from_slice::<Value>(&bytes).unwrap());
                if index == 0 { first_sent.take().unwrap().send(()).unwrap(); }
            }
            for (request, feature) in requests.into_iter().zip(["nativeServices", "nativeUpdate"]).rev() {
                assert_eq!(request["method"], "Runtime.evaluate");
                let mut response = json!({"id":request["id"],"result":{"result":{"value":[feature]}}}).to_string().into_bytes();
                response.push(0);
                writer.write_all(&response).await.unwrap();
            }
        });
        let mut applications = FuturesUnordered::new();
        let mut features = BTreeMap::new();
        consume_adapter_progress(&connection, json!({"phase":"feature","feature":"nativeServices","plan":{"nativeServices":{"desktopServices":{"id":"services"}},"nativeUpdate":{},"chunks":{}}}), &mut features, &mut applications);
        tokio::pin!(first_received);
        tokio::select! {
            result = &mut first_received => result.unwrap(),
            _ = applications.next() => panic!("application must remain pending before its CDP response"),
        }
        consume_adapter_progress(&connection, json!({"phase":"adapt","feature":"terminal","completed":1,"total":2}), &mut features, &mut applications);
        assert_eq!(features["terminal"]["phase"], "loading");
        assert_eq!(features["nativeServices"]["phase"], "applying");
        consume_adapter_progress(&connection, json!({"phase":"feature","feature":"nativeUpdate","plan":{"nativeServices":{},"nativeUpdate":{"channel":{"id":"update","name":"channel"},"subscription":{"id":"update","name":"subscription"}},"chunks":{}}}), &mut features, &mut applications);
        tokio::time::timeout(Duration::from_secs(2), async {
            while let Some(result) = applications.next().await { complete_adapter_application(result, &mut features); }
        }).await.expect("both CDP requests must be sent before either response is returned");
        assert_eq!(features["nativeServices"]["phase"], "ready");
        assert_eq!(features["nativeUpdate"]["phase"], "ready");
        connection.close();
        peer.await.unwrap();
    }

    #[tokio::test]
    async fn applying_reload_retains_a_temporarily_missing_target() {
        let (client, _peer) = tokio::io::duplex(4096);
        let (reader, writer) = tokio::io::split(client);
        let connection = cdp::Connection::pipe(reader, writer);
        let applying = Arc::new(AtomicBool::new(true));
        let target = Target {
            connection,
            _events: AbortTask(tokio::spawn(async {})),
            skin_refresh: None,
            adapter_feedback: None,
            patches: None,
            retry: Arc::new(tokio::sync::Notify::new()),
            applying: applying.clone(),
            adapting: Arc::new(AtomicBool::new(false)),
        };
        assert!(!target.obsolete(false));
        applying.store(false, Ordering::SeqCst);
        assert!(target.obsolete(false));
        assert!(!target.obsolete(true));
        applying.store(true, Ordering::SeqCst);
        target.connection.close();
        assert!(target.obsolete(false));
    }

    #[tokio::test]
    async fn opening_does_not_retry_unrelated_renderer_errors() {
        let (client, server) = tokio::io::duplex(4096);
        let (reader, writer) = tokio::io::split(client);
        let connection = cdp::Connection::pipe(reader, writer);
        let peer = tokio::spawn(async move {
            let (reader, mut writer) = tokio::io::split(server);
            let mut reader = BufReader::new(reader);
            let mut command = Vec::new();
            reader.read_until(0, &mut command).await.unwrap();
            command.pop();
            let request: Value = serde_json::from_slice(&command).unwrap();
            let mut response = json!({"id":request["id"],"result":{"exceptionDetails":{"exception":{"description":"TypeError: unexpected renderer failure"}}}}).to_string().into_bytes();
            response.push(0);
            writer.write_all(&response).await.unwrap();
            let mut next = Vec::new();
            let repeated =
                tokio::time::timeout(Duration::from_millis(200), reader.read_until(0, &mut next))
                    .await;
            assert!(
                !matches!(repeated, Ok(Ok(length)) if length > 0),
                "unrelated errors must not be retried"
            );
        });
        let result = request_panel_open(&connection, Duration::from_secs(5))
            .await
            .unwrap_err();
        assert_eq!(result.code, "CODEX_EVALUATION_FAILED");
        assert!(result.message.contains("unexpected renderer failure"));
        connection.close();
        peer.await.unwrap();
    }
}
