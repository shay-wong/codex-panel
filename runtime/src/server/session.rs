use super::{store, AppState};
use crate::ApiError;
use serde_json::{json, Value};
use std::{
    io::SeekFrom,
    path::{Path, PathBuf},
};
use tokio::io::{AsyncReadExt, AsyncSeekExt};

async fn find(state: &AppState, thread: &str) -> Result<Option<PathBuf>, ApiError> {
    let suffix = format!("-{thread}.jsonl");
    let mut directories = vec![state.config.codex_home.join("sessions")];
    while let Some(directory) = directories.pop() {
        let mut entries = match tokio::fs::read_dir(directory).await {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        };
        while let Some(entry) = entries.next_entry().await? {
            let kind = entry.file_type().await?;
            if kind.is_dir() {
                directories.push(entry.path());
            } else if kind.is_file() && entry.file_name().to_string_lossy().ends_with(&suffix) {
                return Ok(Some(entry.path()));
            }
        }
    }
    Ok(None)
}

pub async fn binding(
    state: &AppState,
    thread: &str,
    task: &Value,
) -> Result<Option<Value>, ApiError> {
    if let Some(origin) = published_planning_origin(state, thread, task)? {
        return published_planning_binding(state, thread, &origin).await;
    }
    {
        let runtime = state
            .host_runtime
            .lock()
            .map_err(|_| ApiError::new(500, "RUNTIME_LOCK", "Runtime lock was poisoned"))?;
        if let Some(runtime) = runtime
            .as_ref()
            .filter(|runtime| runtime["threadId"] == thread)
        {
            if [
                "codexProjectId",
                "codexProjectKind",
                "codexHostId",
                "workspacePath",
            ]
            .iter()
            .all(|key| runtime[*key].is_string())
            {
                return Ok(Some(
                    json!({"threadId":thread,"codexProjectId":runtime["codexProjectId"],"codexProjectKind":runtime["codexProjectKind"],"codexHostId":runtime["codexHostId"],"workspacePath":runtime["workspacePath"]}),
                ));
            }
        }
    }
    let global = codex_global_state(state).await?;
    let assignment = &global["thread-project-assignments"][thread];
    if task["source"] == "jira" && assignment["projectKind"] != "remote" {
        let native = read_local_thread(state, thread).await;
        return resolve_local_identity(state, &global, thread, native).await;
    }
    assigned_binding(state, thread, assignment).await
}

fn assigned_project(assignment: &Value) -> Option<&str> {
    assignment["projectId"]
        .as_str()
        .filter(|id| assignment["projectKind"] == "local" && !id.trim().is_empty())
}

// App Server 和仓库列表可能使用不同的项目 ID。只允许唯一反查，不能从路径猜项目。
fn catalog_id<'a>(ids: &'a Value, native: &'a str) -> Option<&'a str> {
    let mut matches = ids
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, id)| id.as_str() == Some(native))
        .map(|(id, _)| id.as_str());
    let project = matches.next().unwrap_or(native);
    matches.next().is_none().then_some(project)
}

async fn resolve_local_identity(
    state: &AppState,
    global: &Value,
    thread: &str,
    native: Option<(Value, String)>,
) -> Result<Option<Value>, ApiError> {
    if let Some((Value::String(project), cwd)) = native {
        if !project.trim().is_empty() {
            return Ok(catalog_id(local_project_ids(state, global), &project)
                .map(|id| local_binding(thread, id, &cwd)));
        }
    }
    assigned_binding(state, thread, &global["thread-project-assignments"][thread]).await
}

async fn assigned_binding(
    state: &AppState,
    thread: &str,
    assignment: &Value,
) -> Result<Option<Value>, ApiError> {
    let Some(project) = assigned_project(assignment) else {
        return Ok(None);
    };
    let Some(path) = find(state, thread).await? else {
        return Ok(None);
    };
    let file = tokio::fs::File::open(path).await?;
    let mut data = Vec::new();
    file.take(64 * 1024).read_to_end(&mut data).await?;
    for line in data.split(|b| *b == b'\n') {
        let Ok(record) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        if record["type"] == "session_meta" && record["payload"]["id"] == thread {
            if let Some(cwd) = record["payload"]["cwd"]
                .as_str()
                .filter(|s| Path::new(s).is_absolute())
            {
                return Ok(Some(local_binding(thread, project, cwd)));
            }
        }
    }
    Ok(None)
}

async fn codex_global_state(state: &AppState) -> Result<Value, ApiError> {
    store::codex_global_state(
        &state.config.codex_home,
        &[
            "thread-project-assignments",
            "app-server-project-id-by-legacy-project-id-by-host",
        ],
    )
    .await
}

// 同一次快照核对仓库和归属。只访问本机存储中的目录，不能用 Panel 自建项目补齐漏读的仓库。
pub(super) async fn check_task_panel(
    state: &AppState,
    probe: &Value,
) -> Result<bool, &'static str> {
    let global = store::codex_global_state(
        &state.config.codex_home,
        &[
            "local-projects",
            "thread-project-assignments",
            "app-server-project-id-by-legacy-project-id-by-host",
        ],
    )
    .await
    .map_err(|_| "无法读取 Codex 项目与会话存储，请检查全局状态表和数据格式")?;
    let projects = &global["local-projects"];
    let assignments = &global["thread-project-assignments"];
    let mappings = "app-server-project-id-by-legacy-project-id-by-host";
    let ids = local_project_ids(state, &global);
    if !global.is_object() || global.get("local-projects").is_some_and(|v| !v.is_object()) {
        return Err("无法识别 Codex 本地项目存储格式");
    }
    if global
        .get("thread-project-assignments")
        .is_some_and(|v| !v.is_object())
    {
        return Err("无法识别 Codex 会话归属存储格式");
    }
    if global.get(mappings).is_some_and(|v| !v.is_object()) || !(ids.is_null() || ids.is_object()) {
        return Err("无法识别 Codex 本机项目 ID 映射格式");
    }

    for (id, roots) in probe["projectRoots"].as_object().unwrap() {
        if projects[id]["rootPaths"] != *roots {
            return Err("Panel 读取的仓库列表或项目根目录与 Codex 不一致");
        }
    }
    let workspaces = super::routes::codex_workspaces(projects).await;
    for id in workspaces.as_object().unwrap().keys() {
        if probe["projectRoots"].get(id).is_none() {
            return Err("Panel 读取的仓库列表或项目根目录与 Codex 不一致");
        }
        if let Some(native) = ids.get(id) {
            let native = native
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .ok_or("无法识别 Codex 本机项目 ID 映射格式")?;
            if catalog_id(ids, native) != Some(id) {
                return Err("Codex 本机项目 ID 映射不唯一，无法确定会话所属仓库");
            }
        }
    }
    let expected = &probe["assignments"];
    for (thread, project) in expected.as_object().unwrap() {
        let project = project.as_str().ok_or("无法识别 Codex 会话归属格式")?;
        if workspaces.get(project).is_some()
            && assigned_project(&assignments[thread]) != Some(project)
        {
            return Err("Panel 读取的本地会话归属与 Codex 不一致");
        }
    }

    // 只验证当前明确属于本机项目的会话，不扫描所有历史会话的日志。
    let current = &probe["current"];
    let Some(thread) = current["id"].as_str() else {
        return Ok(false);
    };
    let project = expected[thread].as_str();
    let native = native_thread_identity(current, thread);
    if let Some(id) = project {
        if workspaces.get(id).is_none() {
            return Ok(false);
        }
    } else {
        // 未写入归属表的新会话，必须由原生项目 ID 唯一对应到仍有效的本地仓库。
        let catalog = current["projectId"]
            .as_str()
            .and_then(|id| catalog_id(ids, id));
        if !catalog.is_some_and(|id| workspaces.get(id).is_some()) {
            return Ok(false);
        }
    }
    let identity = resolve_local_identity(state, &global, thread, native)
        .await
        .ok()
        .flatten()
        .ok_or("无法解析当前本地会话的项目和工作目录，首次绑定可能失败")?;
    if project.is_some_and(|id| identity["codexProjectId"] != id) {
        return Err("当前会话的项目 ID 与 Codex 仓库归属不一致");
    }
    Ok(true)
}

fn published_planning_origin(
    state: &AppState,
    thread: &str,
    task: &Value,
) -> Result<Option<Value>, ApiError> {
    let registered = state.db("getAiChatThread", &[json!(thread)])?;
    let origin = &registered["origin"];
    let Some(project) = origin["projectId"].as_str().filter(|_| {
        registered["codexThreadId"] == thread
            && registered["purpose"] == "formal"
            && registered["archivedAt"].is_null()
            && origin["codexProjectKind"] != "remote"
            && origin["projectId"] == task["projectId"]
    }) else {
        return Ok(None);
    };
    let context = state.db("getJiraContext", &[task["id"].clone()])?;
    let plan = &context["plan"];
    if plan["status"] != "published"
        || plan["threadId"] != thread
        || !plan["items"].as_array().is_some_and(|items| {
            items
                .iter()
                .any(|item| item["taskId"] == task["id"] && item["projectId"] == project)
        })
    {
        return Ok(None);
    }
    Ok(Some(origin.clone()))
}

fn local_project_ids<'a>(state: &AppState, global: &'a Value) -> &'a Value {
    let host = format!("local:{}", state.config.codex_home.display());
    &global["app-server-project-id-by-legacy-project-id-by-host"][host]
}

async fn read_local_thread(state: &AppState, thread: &str) -> Option<(Value, String)> {
    let descriptor = std::env::var_os("CODEX_PANEL_RUNTIME_FILE")
        .or_else(|| std::env::var_os("CODEX_TASKBOARD_RUNTIME_FILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| state.config.data_dir.join("launcher-runtime.json"));
    let result = crate::injector::control_request(
        &descriptor,
        "app-server",
        json!({"hostId":"local","method":"thread/read","params":{"threadId":thread,"includeTurns":false},"timeoutMs":3000}),
    )
    .await.ok()?;
    native_thread_identity(&result["thread"], thread)
}

fn native_thread_identity(native: &Value, thread: &str) -> Option<(Value, String)> {
    let cwd = native["cwd"].as_str().filter(|cwd| {
        native["id"] == thread && Path::new(cwd).is_absolute() && !cwd.contains('\0')
    })?;
    Some((native["projectId"].clone(), cwd.to_owned()))
}

async fn published_planning_binding(
    state: &AppState,
    thread: &str,
    origin: &Value,
) -> Result<Option<Value>, ApiError> {
    let project = origin["projectId"].as_str().unwrap();
    let Some((native_project, cwd)) = read_local_thread(state, thread).await else {
        return Ok(None);
    };
    if native_project.is_null() {
        // The registered plan identifies the project when the native chat is still ungrouped.
        let Some(workspace) = origin["workspacePath"].as_str() else {
            return Ok(None);
        };
        let Ok(actual) = tokio::fs::canonicalize(&cwd).await else {
            return Ok(None);
        };
        if tokio::fs::canonicalize(workspace).await.ok().as_ref() != Some(&actual) {
            return Ok(None);
        }
    } else if native_project != project {
        let global = codex_global_state(state).await?;
        let mapped = &local_project_ids(state, &global)[project];
        if !native_project.is_string() || native_project != *mapped {
            return Ok(None);
        }
    }
    Ok(Some(local_binding(thread, project, &cwd)))
}

fn local_binding(thread: &str, project: &str, cwd: &str) -> Value {
    json!({"threadId":thread,"codexProjectId":project,"codexProjectKind":"local","codexHostId":"local","workspacePath":cwd})
}

pub async fn progress(state: &AppState, thread: &str) -> Result<Value, ApiError> {
    let Some(path) = find(state, thread).await? else {
        return Ok(Value::Null);
    };
    let mut file = tokio::fs::File::open(path).await?;
    let size = file.metadata().await?.len();
    let length = size.min(16 * 1024 * 1024);
    file.seek(SeekFrom::Start(size - length)).await?;
    let mut data = Vec::new();
    file.take(length).read_to_end(&mut data).await?;
    let mut lines = data.split(|b| *b == b'\n');
    if length < size {
        lines.next();
    }
    let records = lines
        .filter_map(|line| serde_json::from_slice::<Value>(line).ok())
        .collect::<Vec<_>>();
    let mut running = None;
    for record in &records {
        let payload = &record["payload"];
        if record["type"] != "event_msg" || !payload["turn_id"].is_string() {
            continue;
        }
        if payload["type"] == "task_started" {
            running = payload["turn_id"].as_str().map(str::to_owned);
        }
        if ["task_complete", "turn_aborted"].contains(&payload["type"].as_str().unwrap_or(""))
            && payload["turn_id"].as_str() == running.as_deref()
        {
            running = None;
        }
    }
    for record in records.iter().rev() {
        let payload = &record["payload"];
        if payload["type"] != "custom_tool_call" {
            continue;
        }
        let Some(input) = payload["input"].as_str() else {
            continue;
        };
        let statuses = if payload["name"] == "update_plan" {
            serde_json::from_str::<Value>(input)
                .ok()
                .and_then(|v| {
                    v["plan"].as_array().map(|plan| {
                        plan.iter()
                            .filter_map(|item| item["status"].as_str().map(str::to_owned))
                            .collect::<Vec<_>>()
                    })
                })
                .unwrap_or_default()
        } else if payload["name"] == "exec" {
            let Some((_, tail)) = input.rsplit_once("tools.update_plan(") else {
                continue;
            };
            regex::Regex::new(r#"["']?status["']?\s*:\s*["'](completed|in_progress|pending)["']"#)
                .unwrap()
                .captures_iter(tail)
                .map(|capture| capture[1].to_owned())
                .collect()
        } else {
            continue;
        };
        if !statuses.is_empty() {
            return Ok(
                json!({"completed":statuses.iter().filter(|s|*s=="completed").count(),"total":statuses.len(),"running":running.is_some()}),
            );
        }
    }
    Ok(json!({"completed":null,"total":null,"running":running.is_some()}))
}
