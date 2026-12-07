#![cfg(unix)]
use axum::{
    extract::{ws::Message, State, WebSocketUpgrade},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use base64::Engine;
use codex_panel_runtime::database::Database;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, VecDeque},
    io::{BufRead, BufReader, Read},
    path::Path,
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

#[derive(Default)]
struct Page {
    hash: String,
    heartbeat: i64,
    startup: Option<String>,
    mounted: bool,
    visible: bool,
    csp_bypassed: bool,
    navigation_waits: usize,
    open_attempts: usize,
    connections: usize,
    script_sequence: usize,
    scripts: BTreeMap<String, String>,
    script_identifier: Option<String>,
    native_revision: Option<String>,
    native_prepared: Value,
    native_entry_wrapped: bool,
    tabs_mounted: bool,
    reloads: usize,
    reload_delay_ms: u64,
    submission_pending: bool,
    submission_interrupted: bool,
    reloading: bool,
    hidden_target_polls: usize,
    fetch_enabled: bool,
    cache_disabled: bool,
    fetch_enables: usize,
    fetch_disables: usize,
    fulfilled_scripts: usize,
    rewritten_entry: bool,
    planning_thread: Value,
    planning_thread_reads: usize,
}
#[derive(Clone)]
struct Fake {
    page: Arc<Mutex<Page>>,
    port: u16,
    disconnect: Arc<tokio::sync::Notify>,
    reload_probe: Arc<tokio::sync::Notify>,
}

async fn targets(State(state): State<Fake>) -> Json<Value> {
    {
        let mut page = state.page.lock().unwrap();
        if page.reloading {
            page.hidden_target_polls += 1;
            return Json(json!([]));
        }
    }
    Json(
        json!([{"id":"fake","type":"page","url":"app://-/index.html","webSocketDebuggerUrl":format!("ws://127.0.0.1:{}/devtools/page/fake",state.port)}]),
    )
}

fn observe_source(page: &mut Page, expression: &str) {
    if let Some(hash) = regex::Regex::new(r#"window\.__CODEX_PANEL_SOURCE_HASH__="([a-f0-9]+)""#)
        .unwrap()
        .captures(expression)
    {
        page.hash = hash[1].into();
        page.mounted = true;
    }
    if let Some(revision) =
        regex::Regex::new(r#"globalThis\.__codexPanelNativeAdaptersRevision__="([a-f0-9]+)""#)
            .unwrap()
            .captures(expression)
    {
        page.native_revision = Some(revision[1].into());
    }
    if let Some((_, plan)) = expression.split_once("const plan=") {
        if let Some(Ok(plan)) = serde_json::Deserializer::from_str(plan)
            .into_iter::<Value>()
            .next()
        {
            page.native_prepared = plan["prepared"].clone();
        }
    }
    if let Some(identifier) =
        regex::Regex::new(r#"window\.__CODEX_PANEL_SCRIPT_IDENTIFIER__="([^"]+)""#)
            .unwrap()
            .captures(expression)
    {
        page.script_identifier = Some(identifier[1].into());
    }
}

async fn websocket(State(state): State<Fake>, upgrade: WebSocketUpgrade) -> impl IntoResponse {
    {
        let mut page = state.page.lock().unwrap();
        page.connections += 1;
        page.scripts.clear();
        page.script_sequence = 0;
    }
    upgrade.on_upgrade(move|socket|async move{
        let(mut out,mut input)=socket.split();
        let loaded=Arc::new(tokio::sync::Notify::new());
        loop {
            let message=tokio::select! {
                _=state.disconnect.notified()=>{let _=out.send(Message::Close(None)).await;break;},
                _=loaded.notified()=>{
                    {
                        let mut page=state.page.lock().unwrap();
                        page.reloading=false;
                        let scripts=page.scripts.values().cloned().collect::<Vec<_>>();
                        for source in scripts{observe_source(&mut page,&source);}
                    }
                    if out.send(Message::Text(json!({"method":"Page.loadEventFired","params":{"timestamp":1}}).to_string().into())).await.is_err(){break;}
                    continue;
                },
                message=input.next()=>message,
            };
            let Some(Ok(Message::Text(text)))=message else{break;};
            let request:Value=serde_json::from_str(text.as_str()).unwrap();
            let mut reload = request["method"] == "Page.reload";
            let result=match request["method"].as_str().unwrap_or(""){
                "Page.getFrameTree"=>json!({"frameTree":{"frame":{"id":"frame","url":"app://-/index.html"}}}),
                "Page.createIsolatedWorld"=>json!({"executionContextId":1}),
                "Page.addScriptToEvaluateOnNewDocument"=>{
                    let mut page=state.page.lock().unwrap();page.script_sequence+=1;
                    let identifier=format!("test-script-{}",page.script_sequence);
                    page.scripts.insert(identifier.clone(),request["params"]["source"].as_str().unwrap().into());
                    json!({"identifier":identifier})
                },
                "Page.removeScriptToEvaluateOnNewDocument"=>{
                    state.page.lock().unwrap().scripts.remove(request["params"]["identifier"].as_str().unwrap());json!({})
                },
                "Page.setBypassCSP"=>{state.page.lock().unwrap().csp_bypassed=request["params"]["enabled"]==true;json!({})},
                "Fetch.enable"=>{let mut page=state.page.lock().unwrap();page.fetch_enabled=true;page.fetch_enables+=1;json!({})},
                "Fetch.disable"=>{let mut page=state.page.lock().unwrap();page.fetch_enabled=false;page.fetch_disables+=1;json!({})},
                "Network.setCacheDisabled"=>{state.page.lock().unwrap().cache_disabled=request["params"]["cacheDisabled"]==true;json!({})},
                "Fetch.fulfillRequest"=>{
                    let source=base64::engine::general_purpose::STANDARD.decode(request["params"]["body"].as_str().unwrap()).unwrap();
                    let delay={
                        let mut page=state.page.lock().unwrap();
                        page.fulfilled_scripts+=1;
                        let source=String::from_utf8(source).unwrap();
                        page.rewritten_entry=source.contains("wrapFactories");
                        page.native_entry_wrapped=source.find("const plan=").zip(source.find("?.wrapFactories(")).is_some_and(|(bootstrap,registration)|bootstrap<registration);
                        if page.native_entry_wrapped {
                            observe_source(&mut page,&source);
                        }
                        page.reload_delay_ms
                    };
                    let loaded=loaded.clone();tokio::spawn(async move{tokio::time::sleep(Duration::from_millis(delay)).await;loaded.notify_one();});
                    json!({})
                },
                "Runtime.evaluate"=>{
                    let expression=request["params"]["expression"].as_str().unwrap();let mut page=state.page.lock().unwrap();
                    observe_source(&mut page,expression);
                    if expression.contains("__codexPanelHostHeartbeatV1"){
                        if let Some(value)=regex::Regex::new(r#""at":(\d+)"#).unwrap().captures(expression){page.heartbeat=value[1].parse().unwrap();}
                        if let Some(value)=regex::Regex::new(r#""startupToken":"([^"]+)""#).unwrap().captures(expression){page.startup=Some(value[1].into());}
                    }
                    let waiting_for_navigation=if expression.contains("__codexPanelInjection__?.open()") {
                        page.open_attempts+=1;
                        if page.navigation_waits>0{
                            page.navigation_waits-=1;
                            true
                        }else{
                            // 私有 iframe 可写入 HTML，但父页 CSP 未绕过时模块不会执行，不能就绪。
                            page.visible=page.csp_bypassed;
                            false
                        }
                    }else{false};
                    let value=if expression.contains("readyState:document.readyState"){json!({"readyState":"complete","href":"app://-/index.html"})}
                    else if expression.contains("document.querySelectorAll('script[type=\"module\"][src]')"){json!(["app://-/assets/main.js"])}
                    else if expression.contains("sourceHash: window.__codexPanelInjection__"){json!({"sourceHash":page.hash,"startupToken":page.startup,"entryMounted":page.mounted,"heartbeatAt":page.heartbeat,"pageVisible":page.visible,"frameReady":page.visible&&page.csp_bypassed,"scriptIdentifier":page.script_identifier,"nativeAdaptersRevision":page.native_revision,"nativeAdaptersEntryWrapped":page.native_entry_wrapped,"nativeAdaptersPrepared":page.native_prepared,"threadTabsReady":page.native_entry_wrapped&&page.native_prepared["tabs"]==true&&page.tabs_mounted})}
                    else if expression.contains("reloadNativeAdaptersIfSafe"){
                        assert!(page.cache_disabled, "a script-initiated reload must bypass the cache");
                        reload = !page.submission_pending;
                        state.reload_probe.notify_one();
                        json!(reload)
                    }
                    else if let Some((_, call)) = expression.split_once(r#"const method = "thread/read", params = "#) {
                        let (params, _) = call.split_once(';').unwrap();
                        let params: Value = serde_json::from_str(params).unwrap();
                        assert_eq!(params, json!({"threadId":page.planning_thread["id"],"includeTurns":false}));
                        assert!(expression.contains(r#"hostId: "local""#));
                        page.planning_thread_reads += 1;
                        json!({"ok":true,"result":{"thread":page.planning_thread}})
                    }
                    else if expression.contains("__codexPanelInjection__"){json!(true)}else{Value::Null};
                    if waiting_for_navigation{json!({"exceptionDetails":{"exception":{"description":"Error: 无法连接 Codex 原生导航，请等待页面加载后重试"}}})}
                    else{json!({"result":{"type":"object","value":value}})}
                }
                _=>json!({}),
            };
            if reload {
                let mut page = state.page.lock().unwrap();
                if page.submission_pending {
                    page.submission_pending = false;
                    page.submission_interrupted = true;
                }
                page.reloads += 1;
                page.reloading = true;
                page.mounted = false;
                page.visible = false;
                page.hash.clear();
            }
            if out.send(Message::Text(json!({"id":request["id"],"result":result}).to_string().into())).await.is_err(){break;}
            if reload {
                let enabled=state.page.lock().unwrap().fetch_enabled;
                assert!(enabled,"reload must retain native Fetch interception");
                if out.send(Message::Text(json!({"method":"Fetch.requestPaused","params":{"requestId":"reload-main","request":{"url":"app://-/assets/main.js"},"resourceType":"Script","responseStatusCode":200,"responseHeaders":[{"name":"content-type","value":"text/javascript"}]}}).to_string().into())).await.is_err(){break;}
            }
        }
    })
}

struct Child(std::process::Child);
impl Drop for Child {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[derive(Default)]
struct EventLog {
    events: Mutex<VecDeque<Value>>,
    invalid: AtomicBool,
}
impl EventLog {
    fn capture(stdout: std::process::ChildStdout) -> Arc<Self> {
        let log = Arc::new(Self::default());
        let captured = log.clone();
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = Vec::new();
                let read = reader.by_ref().take(64 * 1024).read_until(b'\n', &mut line);
                let Ok(length) = read else {
                    captured.invalid.store(true, Ordering::SeqCst);
                    break;
                };
                if length == 0 {
                    break;
                }
                if line.last() != Some(&b'\n') {
                    captured.invalid.store(true, Ordering::SeqCst);
                    break;
                }
                let Ok(event) = serde_json::from_slice(&line) else {
                    captured.invalid.store(true, Ordering::SeqCst);
                    break;
                };
                let mut events = captured.events.lock().unwrap();
                if events.len() == 256 {
                    events.pop_front();
                }
                events.push_back(event);
            }
        });
        log
    }

    fn snapshot(&self) -> Vec<Value> {
        assert!(
            !self.invalid.load(Ordering::SeqCst),
            "injector stdout must contain bounded JSONL events"
        );
        self.events.lock().unwrap().iter().cloned().collect()
    }
}

fn write_archive(app: &Path, with_tabs: bool) {
    let html = "<script type=\"module\" src=\"/assets/main.js\"></script>";
    let main = "function load(id){return table[id]}const table={};load.m=table;export{load as __webpack_require__}";
    // 复用 adapters 的 factory archive 和 settings_presentation 的已知成功输入。
    let mut chunk = "export const __rspack_esm_ids=[42],__webpack_modules__={12:function(m,e,r){let appServices=null;function setAppServices(value){appServices=value}r.d(e,{appServices:()=>appServices,setAppServices:()=>setAppServices})},settings:function(a,b,c){function Settings(){React.useState(0);return gate('3561799561')}}".to_owned();
    if with_tabs {
        let fixture = include_str!("../../test/codex-rspack-tabs.test.mjs");
        let modules = fixture.split_once("const fixtures = {\n").unwrap().1.split_once("\n};").unwrap().0;
        for line in modules.lines() {
            let (id, source) = line.trim().split_once(": '").unwrap();
            let source = source.trim_end_matches(',').strip_suffix('\'').unwrap();
            chunk.push_str(&format!(",{id}:{source}"));
        }
    }
    chunk.push_str("};");
    let mut files = json!({});
    let mut bytes = Vec::new();
    for (name, source) in [
        ("index.html", html),
        ("assets/main.js", main),
        ("assets/chunk.js", chunk.as_str()),
    ] {
        let entry = json!({"offset":bytes.len().to_string(),"size":source.len()});
        bytes.extend_from_slice(source.as_bytes());
        if let Some((directory, file)) = name.split_once('/') {
            files[directory]["files"][file] = entry;
        } else {
            files[name] = entry;
        }
    }
    let header = serde_json::to_vec(&json!({"files":{"webview":{"files":files}}})).unwrap();
    let mut archive = vec![0u8; 16];
    archive[4..8].copy_from_slice(&((header.len() + 8) as u32).to_le_bytes());
    archive[12..16].copy_from_slice(&(header.len() as u32).to_le_bytes());
    archive.extend(header);
    archive.extend(bytes);
    let directory = app.join("Contents/Resources");
    std::fs::create_dir_all(&directory).unwrap();
    std::fs::write(directory.join("app.asar"), archive).unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn injector_cli_publishes_owned_control_and_cleans_shutdown() {
    run_smoke(Smoke::Startup).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn injector_startup_waits_for_navigation_and_allows_private_frame_scripts() {
    run_smoke(Smoke::DelayedNavigation).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn injector_adapts_after_connecting_and_reuses_revision_across_reconnect() {
    run_smoke(Smoke::Adapters).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn codex_update_applies_prepared_adapters_once_submission_is_confirmed() {
    run_smoke(Smoke::AfterUpdate).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn published_jira_issue_starts_in_the_same_planning_conversation() {
    run_smoke(Smoke::PlanningBinding).await;
}

#[derive(PartialEq)]
enum Smoke {
    Startup,
    DelayedNavigation,
    Adapters,
    AfterUpdate,
    PlanningBinding,
}

async fn run_smoke(scenario: Smoke) {
    let delayed_navigation = scenario == Smoke::DelayedNavigation;
    let after_update = scenario == Smoke::AfterUpdate;
    let adapt_modules = after_update || scenario == Smoke::Adapters;
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path();
    tokio::fs::create_dir(root.join("inject")).await.unwrap();
    tokio::fs::write(
        root.join("inject/codex-panel.user.js"),
        "window.__codexPanelInjection__ = {};",
    )
    .await
    .unwrap();
    let data = root.join("data");
    tokio::fs::create_dir(&data).await.unwrap();
    let app = root.join("Mock.app");
    if adapt_modules {
        write_archive(&app, after_update);
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let planning = (scenario == Smoke::PlanningBinding).then(|| seed_planning(root, &data));
    let panel_port = if planning.is_some() {
        std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port()
    } else {
        port
    };
    let state = Fake {
        page: Arc::new(Mutex::new(Page {
            navigation_waits: if delayed_navigation { 2 } else { 0 },
            reload_delay_ms: if adapt_modules { 2200 } else { 0 },
            submission_pending: adapt_modules,
            tabs_mounted: after_update,
            planning_thread: planning.as_ref().map(|plan| json!({
                "id":PLANNING_THREAD,
                "cwd":plan.workspace,
                "projectId":null
            })).unwrap_or(Value::Null),
            ..Page::default()
        })),
        port,
        disconnect: Arc::new(tokio::sync::Notify::new()),
        reload_probe: Arc::new(tokio::sync::Notify::new()),
    };
    let router = Router::new()
        .route("/json/list", get(targets))
        .route("/devtools/page/fake", get(websocket))
        .route("/health", get(|| async { Json(json!({"status":"ok"})) }))
        .with_state(state.clone());
    let fake_server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let descriptor = data.join("launcher-runtime.json");
    // 使用假的应用路径与既有 mock 服务，绝不启动用户 Codex 或读取用户配置。
    let mut command = Command::new(env!("CARGO_BIN_EXE_codex-panel-runtime"));
    command.env_clear();
    if planning.is_some() {
        command
            .env("CODEX_PANEL_INSTANCE_TOKEN", "isolated-planning-fixture")
            .env("CODEX_PANEL_INSTANCE_SECRET", "fa17decaf17decaf17decaf17decaf17de");
    }
    let mut child = Child(
        command
            .env("HOME", root)
            .env("USERPROFILE", root)
            .env("CODEX_HOME", root.join("codex"))
            .env("CODEX_EXECUTABLE", "/usr/bin/false")
            .env("CODEX_PANEL_APP_ROOT", root)
            .env("CODEX_PANEL_DATA_DIR", &data)
            .env("CODEX_PANEL_CODEX_PROFILE", root.join("profile"))
            .env("CODEX_PANEL_RUNTIME_FILE", &descriptor)
            .env("CODEX_PANEL_HOST", "127.0.0.1")
            .env("CODEX_PANEL_PORT", panel_port.to_string())
            .env("CODEX_PANEL_SHARED_SESSION_BACKEND", "0")
            .current_dir(root)
            .args([
                "inject",
                "--watch",
                "--port",
                &port.to_string(),
                "--startup-token",
                "isolated-smoke-token",
                "--app-path",
            ])
            .arg(&app)
            .args(after_update.then_some("--apply-adapters-after-update"))
            .args(if delayed_navigation {
                vec!["--open"]
            } else {
                vec![]
            })
            .stdin(Stdio::null())
            .stdout(if planning.is_some() { Stdio::null() } else { Stdio::piped() })
            .stderr(if planning.is_some() { Stdio::inherit() } else { Stdio::null() })
            .spawn()
            .unwrap(),
    );
    let log = child.0.stdout.take().map(EventLog::capture);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
    let mut ready = false;
    while tokio::time::Instant::now() < deadline {
        assert!(
            child.0.try_wait().unwrap().is_none(),
            "injector exited before becoming ready"
        );
        if descriptor.exists() {
            if let Ok(status) = exchange(&descriptor, "status").await {
                if status["ready"] == true {
                    ready = true;
                    break;
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
    assert!(ready, "mock renderer did not become ready");
    if after_update {
        verify_adapters_after_update(&mut child, &state, &descriptor, log.as_ref().unwrap()).await;
    } else if adapt_modules {
        verify_adapters(&mut child, &state, &descriptor, log.as_ref().unwrap(), &app).await;
    }
    if delayed_navigation {
        let page = state.page.lock().unwrap();
        assert!(
            page.csp_bypassed,
            "must enable CSP bypass before the private iframe loads"
        );
        assert!(
            page.visible,
            "startup open must succeed after native navigation becomes ready"
        );
        assert_eq!(
            page.open_attempts, 3,
            "retry only the two known navigation readiness failures"
        );
        assert_eq!(
            page.connections, 1,
            "transient navigation readiness must retain the CDP connection"
        );
    }
    let saved: Value =
        serde_json::from_slice(&tokio::fs::read(&descriptor).await.unwrap()).unwrap();
    assert_eq!(saved["pid"], child.0.id());
    let verification = if let Some(plan) = planning {
        assert_eq!(saved["url"], format!("http://127.0.0.1:{panel_port}/isolated-planning-fixture"));
        let descriptor = descriptor.clone();
        let state = state.clone();
        tokio::spawn(async move { verify_planning_binding(&state, &descriptor, &plan).await }).await
    } else {
        let opened = exchange(&descriptor, "open").await.unwrap();
        assert_eq!(opened["status"]["pageVisible"], true);
        Ok(())
    };
    exchange(&descriptor, "shutdown").await.unwrap();
    for _ in 0..100 {
        if child.0.try_wait().unwrap().is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(child.0.try_wait().unwrap().is_some());
    assert!(!descriptor.exists());
    assert!(!data.join(".codex-panel.sock").exists());
    fake_server.abort();
    if let Err(panic) = verification {
        std::panic::resume_unwind(panic.into_panic());
    }
}

const PLANNING_THREAD: &str = "00000000-0000-4000-8000-000000000019";
const PLANNING_PROJECT: &str = "local-fixture-repository";
const NATIVE_PROJECT: &str = "00000000-0000-4000-8000-000000000029";
const JIRA_ID: &str = "jira:fixture:19";

struct PlanningFixture {
    workspace: std::path::PathBuf,
    plan_version: Value,
}

fn seed_planning(root: &Path, data: &Path) -> PlanningFixture {
    let workspace = root.join("workspace");
    let codex_home = root.join("codex");
    std::fs::create_dir(&workspace).unwrap();
    std::fs::create_dir(&codex_home).unwrap();
    std::fs::write(
        codex_home.join(".codex-global-state.json"),
        json!({
            "local-projects":{PLANNING_PROJECT:{"rootPaths":[workspace]}},
            "app-server-project-id-by-legacy-project-id-by-host": {
                (format!("local:{}", codex_home.display())):{PLANNING_PROJECT:NATIVE_PROJECT}
            }
        })
        .to_string(),
    )
    .unwrap();

    let mut database = Database::open(&data.join("panel.sqlite")).unwrap();
    let mut call = |method: &str, args: &[Value]| {
        database
            .call(method, args)
            .unwrap_or_else(|error| panic!("{method}: {error}"))
    };
    let agent = json!({"type":"agent","id":"codex-agent","name":"Codex Agent","avatarUrl":null});
    call(
        "createProject",
        &[json!({"id":PLANNING_PROJECT,"name":"Fixture repository","workspacePath":workspace})],
    );
    call(
        "syncJiraTasks",
        &[
            json!([{"id":JIRA_ID,"identifier":"JIRA:fixture:19","externalId":"19","externalKey":"FIX-19",
            "externalOrigin":"fixture","externalUrl":"https://example.invalid/FIX-19",
            "externalStatus":"Open","title":"Fixture requirement","description":"A planned backend task",
            "status":"backlog","priority":"medium","sortOrder":1000,
            "creator":agent,"assignee":agent,"labels":[],"dueDate":null,
            "externalUpdatedAt":"2026-12-04T09:57:00.000Z","createdAt":"2026-12-04T09:57:00.000Z",
            "updatedAt":"2026-12-04T09:57:00.000Z","archived":false}]),
            json!({"originId":"fixture","projectName":"Fixture Jira"}),
        ],
    );
    let jira = call("getTask", &[json!(JIRA_ID)]);
    call(
        "setJiraProjects",
        &[
            jira["id"].clone(),
            jira["version"].clone(),
            json!([PLANNING_PROJECT]),
            agent,
        ],
    );
    let jira = call("getTask", &[json!(JIRA_ID)]);
    call(
        "createAiChatThread",
        &[json!({
            "id":PLANNING_THREAD,"codexThreadId":PLANNING_THREAD,"title":"Jira planning","purpose":"formal",
            "origin":{"projectId":PLANNING_PROJECT,"projectName":"Fixture repository","workspacePath":workspace},
            "model":"fixture-model","reasoningEffort":"low","sandbox":"read-only"
        })],
    );
    let started = call(
        "beginJiraPlanning",
        &[
            jira["id"].clone(),
            jira["version"].clone(),
            json!(PLANNING_THREAD),
        ],
    );
    let plan = call(
        "saveJiraPlanSpec",
        &[
            jira["id"].clone(),
            started["plan"]["version"].clone(),
            json!("# Fixture Spec"),
        ],
    );
    PlanningFixture {
        workspace,
        plan_version: plan["version"].clone(),
    }
}

async fn verify_planning_binding(state: &Fake, descriptor: &Path, fixture: &PlanningFixture) {
    let saved: Value = serde_json::from_slice(&std::fs::read(descriptor).unwrap()).unwrap();
    let base = saved["url"].as_str().unwrap();
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap();
    let items = ["ungrouped", "assigned"].map(|key| json!({
        "key":key,"projectId":PLANNING_PROJECT,"title":key,"description":"Implement fixture Spec",
        "priority":"medium","labels":[],"blockedBy":[]
    }));
    let response = client
        .post(format!("{base}/api/tasks/{JIRA_ID}/jira-planning/publish"))
        .json(&json!({"version":fixture.plan_version,"items":items}))
        .send()
        .await
        .unwrap();
    let status = response.status();
    let published: Value = response.json().await.unwrap();
    assert_eq!(status, 200, "{published}");
    let binding = json!({
        "threadId":PLANNING_THREAD,"codexProjectId":PLANNING_PROJECT,"codexProjectKind":"local",
        "codexHostId":"local","workspacePath":fixture.workspace
    });
    let items = published["plan"]["items"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    for (item, project_id) in items.iter().zip([Value::Null, json!(NATIVE_PROJECT)]) {
        state.page.lock().unwrap().planning_thread["projectId"] = project_id;
        let issue = item["task"]["identifier"].as_str().unwrap();
        assert_eq!(item["task"]["status"], "backlog");
        let bound = planning_cli(
            descriptor,
            &fixture.workspace,
            &["conversation", "bind", issue],
        )
        .await;
        assert_eq!(bound["task"]["status"], "backlog");
        assert_eq!(bound["task"]["threadBinding"], binding);
        let version = bound["task"]["version"].as_u64().unwrap().to_string();
        let moved = planning_cli(
            descriptor,
            &fixture.workspace,
            &[
                "issue",
                "move",
                issue,
                "--status",
                "in_progress",
                "--if-version",
                &version,
                "--binding-thread-id",
                bound["task"]["threadBinding"]["threadId"].as_str().unwrap(),
                "--binding-codex-project-id",
                bound["task"]["threadBinding"]["codexProjectId"]
                    .as_str()
                    .unwrap(),
                "--binding-codex-project-kind",
                bound["task"]["threadBinding"]["codexProjectKind"]
                    .as_str()
                    .unwrap(),
                "--binding-codex-host-id",
                bound["task"]["threadBinding"]["codexHostId"]
                    .as_str()
                    .unwrap(),
                "--binding-workspace-path",
                bound["task"]["threadBinding"]["workspacePath"]
                    .as_str()
                    .unwrap(),
            ],
        )
        .await;
        assert_eq!(moved["task"]["status"], "in_progress");
        assert_eq!(moved["task"]["threadBinding"], binding);
    }
    let page = state.page.lock().unwrap();
    assert_eq!(page.planning_thread_reads, 2);
    assert!(
        !page.visible,
        "claiming must work before the Panel iframe is opened"
    );
}

async fn planning_cli(descriptor: &Path, workspace: &Path, args: &[&str]) -> Value {
    let output = tokio::process::Command::new(env!("CARGO_BIN_EXE_panelctl"))
        .env_clear()
        .env("CODEX_PANEL_RUNTIME_FILE", descriptor)
        .env("CODEX_THREAD_ID", PLANNING_THREAD)
        .current_dir(workspace)
        .args(args)
        .arg("--json")
        .output()
        .await
        .unwrap();
    assert!(
        output.status.success(),
        "{args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}

fn adapters_finished(event: &Value) -> bool {
    event["launcherEvent"] == "nativeAdaptersStatus"
        && matches!(event["phase"].as_str(), Some("ready" | "partial"))
        && event["features"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|feature| {
                feature["feature"] == "settingsPresentation" && feature["phase"] == "ready"
            })
}

fn adapters_pending_startup(event: &Value) -> bool {
    event["launcherEvent"] == "nativeAdaptersStatus" && event["phase"] == "pendingStartup"
}

async fn wait_adapter_events(
    child: &mut Child,
    log: &EventLog,
    count: usize,
    matching: fn(&Value) -> bool,
) -> Vec<Value> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(20);
    loop {
        assert!(child.0.try_wait().unwrap().is_none(), "injector exited");
        let events = log.snapshot();
        if events
            .iter()
            .filter(|event| matching(event))
            .count()
            >= count
        {
            return events;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "native module adaptation did not finish: {events:?}"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

async fn verify_adapters_after_update(
    child: &mut Child,
    state: &Fake,
    descriptor: &Path,
    log: &EventLog,
) {
    tokio::time::timeout(Duration::from_secs(5), state.reload_probe.notified())
        .await
        .expect("the update must check whether the page can reload");
    {
        let mut page = state.page.lock().unwrap();
        assert_eq!(page.reloads, 0);
        assert!(page.submission_pending && !page.submission_interrupted);
        page.submission_pending = false;
    }
    wait_adapter_events(child, log, 1, adapters_finished).await;
    assert_eq!(
        exchange(descriptor, "status").await.unwrap()["status"]["threadTabsReady"],
        true
    );
    {
        let mut page = state.page.lock().unwrap();
        assert_eq!(page.reloads, 1);
        assert_eq!(page.fulfilled_scripts, 1);
        assert!(!page.cache_disabled, "restore the original cache behavior after reloading");
        assert!(page.rewritten_entry && !page.submission_interrupted);
        page.native_entry_wrapped = false;
    }
    let pending = log.snapshot().iter().filter(|event| adapters_pending_startup(event)).count();
    state.disconnect.notify_one();
    wait_adapter_events(child, log, pending + 1, adapters_pending_startup).await;
    assert_eq!(state.page.lock().unwrap().reloads, 1);
}

async fn verify_adapters(child: &mut Child, state: &Fake, descriptor: &Path, log: &EventLog, app: &Path) {
    let events = wait_adapter_events(child, log, 1, adapters_pending_startup).await;
    let connected = events
        .iter()
        .position(|event| {
            event["launcherEvent"] == "injected" && event["panelManagedReady"] == true
        })
        .expect("base injection must publish its connected state");
    let adapting = events
        .iter()
        .position(|event| event["launcherEvent"] == "nativeAdaptersStatus")
        .expect("background adaptation must publish progress");
    assert!(
        connected < adapting,
        "base connection must precede background adaptation"
    );
    assert!(
        events.iter().any(|event| {
            event["launcherEvent"] == "nativeAdaptersStatus"
                && event["progress"].is_number()
                && event["features"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .any(|feature| {
                        feature["feature"] == "settingsPresentation"
                            && matches!(feature["phase"].as_str(), Some("loading" | "prepared"))
                    })
        }),
        "progress must identify the module being adapted: {events:?}"
    );
    let status = exchange(descriptor, "status").await.unwrap();
    assert_eq!(status["ready"], true, "base connection must remain ready");
    {
        let mut page = state.page.lock().unwrap();
        assert_eq!(page.reloads, 0, "preparing adapters must leave the main window intact");
        assert!(
            page.submission_pending && !page.submission_interrupted,
            "startup adaptation must preserve the first renderer request"
        );
        page.submission_pending = false;
    }
    // 模拟用户收到回复后，从运行概览手动重试会话菜单。
    exchange(descriptor, "open").await.unwrap();
    assert_eq!(exchange(descriptor, "retry-thread-tabs").await.unwrap()["retrying"], true);
    wait_adapter_events(child, log, 1, adapters_finished).await;
    let (revision, fetch_enables) = {
        let page = state.page.lock().unwrap();
        assert!(page.visible, "applying must restore Panel if opened during preparation");
        assert_eq!(
            page.reloads, 1,
            "all prepared modules share one renderer reload"
        );
        assert!(
            page.hidden_target_polls > 0,
            "fixture must observe the transiently absent target"
        );
        assert_eq!(
            page.connections, 1,
            "a target missing during reload must retain its CDP session"
        );
        assert_eq!(
            page.fulfilled_scripts, 1,
            "the retained Fetch handler must serve the reloaded entry"
        );
        assert!(
            page.rewritten_entry,
            "the served entry must wrap native module factories"
        );
        assert!(page.fetch_enabled);
        assert!(page.native_entry_wrapped, "the complete plan must precede native module registration");
        assert_eq!(page.fetch_disables, 0);
        assert_eq!(
            page.fetch_enables, 2,
            "retrying the failed menu must reprepare the plan before reloading"
        );
        (page.native_revision.clone().expect("native adapter revision"), page.fetch_enables)
    };

    // 模拟真正断线后重连，保留 renderer 中的版本和已应用模块。
    state.disconnect.notify_one();
    wait_adapter_events(child, log, 2, adapters_finished).await;
    let status = exchange(descriptor, "status").await.unwrap();
    assert_eq!(status["ready"], true);
    let mut page = state.page.lock().unwrap();
    assert_eq!(page.connections, 2, "fixture must reconnect exactly once");
    assert_eq!(page.scripts.len(), 1, "reconnect must retain the new document script");
    assert_eq!(page.native_revision.as_deref(), Some(revision.as_str()));
    assert_eq!(
        page.reloads, 1,
        "reconnecting with the same revision must not reload again"
    );
    assert_eq!(
        page.fetch_enables, fetch_enables + 1,
        "the new connection must install its Fetch handler"
    );
    assert!(page.fetch_enabled);
    // 同一版本只完成计划初始化时，仍需接管入口才能使用模块。
    page.native_entry_wrapped = false;
    drop(page);
    state.disconnect.notify_one();
    wait_adapter_events(child, log, 2, adapters_pending_startup).await;
    assert_eq!(state.page.lock().unwrap().reloads, 1);
    exchange(descriptor, "retry-thread-tabs").await.unwrap();
    wait_adapter_events(child, log, 3, adapters_finished).await;
    let page = state.page.lock().unwrap();
    assert_eq!(page.reloads, 2, "an unwrapped entry must not reuse the prepared revision");
    assert!(page.native_entry_wrapped);
    drop(page);

    write_archive(app, true);
    exchange(descriptor, "retry-thread-tabs").await.unwrap();
    let waiting = wait_adapter_events(child, log, 1, |event| {
        event["launcherEvent"] == "nativeAdaptersStatus"
            && event["phase"] == "applying"
            && event["message"] == "正在确认会话菜单是否已加载…"
    }).await;
    let previous_finishes = waiting.iter().filter(|event| adapters_finished(event)).count();
    let status = exchange(descriptor, "status").await.unwrap();
    assert_eq!(status["ready"], true, "base connection must stay ready while the menu mounts");
    assert_eq!(status["threadTabsReady"], false);
    let timed_out = wait_adapter_events(child, log, previous_finishes + 1, adapters_finished).await;
    let timeout = timed_out.iter().rev().find(|event| adapters_finished(event)).unwrap();
    assert_eq!(timeout["phase"], "partial");
    assert!(timeout["features"].as_array().unwrap().iter().any(|feature| {
        feature["feature"] == "tabs" && feature["message"] == "原生会话菜单或侧栏未生效，请重试加载"
    }));
    state.page.lock().unwrap().tabs_mounted = true;
    let recovered = wait_adapter_events(child, log, previous_finishes + 2, adapters_finished).await;
    let recovery = recovered.iter().rev().find(|event| adapters_finished(event)).unwrap();
    assert_eq!(recovery["phase"], "partial", "unrelated adapter failures still apply");
    assert!(recovery["features"].as_array().unwrap().iter().any(|feature| {
        feature["feature"] == "tabs" && feature["phase"] == "ready"
    }));
}

async fn exchange(
    path: &std::path::Path,
    action: &str,
) -> Result<Value, Box<dyn std::error::Error>> {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    let saved: Value = serde_json::from_slice(&tokio::fs::read(path).await?)?;
    let mut stream =
        tokio::net::UnixStream::connect(saved["controlSocket"].as_str().unwrap()).await?;
    stream
        .write_all(
            format!(
                "{}\n",
                json!({"action":action,"startupToken":saved["startupToken"]})
            )
            .as_bytes(),
        )
        .await?;
    let mut line = String::new();
    tokio::time::timeout(
        Duration::from_secs(3),
        BufReader::new(stream).read_line(&mut line),
    )
    .await??;
    let response: Value = serde_json::from_str(&line)?;
    if response["ok"] != true {
        return Err(response.to_string().into());
    }
    Ok(response["result"].clone())
}
