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
        if let Some((Value::String(project), cwd)) = read_local_thread(state, thread).await {
            if !project.trim().is_empty() {
                // Codex stores app-server IDs on threads, while linked repositories may still
                // use the local project's legacy ID. Never infer the project from the cwd.
                let mut matches = local_project_ids(state, &global)
                    .as_object()
                    .into_iter()
                    .flatten()
                    .filter(|(_, id)| id.as_str() == Some(project.as_str()))
                    .map(|(id, _)| id);
                let project = matches.next().unwrap_or(&project);
                if matches.next().is_some() {
                    return Ok(None);
                }
                return Ok(Some(local_binding(thread, project, &cwd)));
            }
        }
    }
    let Some(project) = assignment["projectId"]
        .as_str()
        .filter(|id| assignment["projectKind"] == "local" && !id.trim().is_empty())
    else {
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
    let native = &result["thread"];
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
