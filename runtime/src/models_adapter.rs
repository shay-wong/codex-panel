use crate::{models, server::codex, ApiError};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
};
use tokio::sync::Mutex;

pub struct CatalogAdapter {
    executable: PathBuf,
    data: PathBuf,
    gate: Mutex<()>,
}

async fn read(path: &std::path::Path, fallback: Value) -> Result<Value, ApiError> {
    match tokio::fs::read(path).await {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(fallback),
        Err(e) => Err(e.into()),
    }
}
async fn save(path: &std::path::Path, value: &Value) -> Result<(), ApiError> {
    use tokio::io::AsyncWriteExt;
    let temporary = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let mut options = tokio::fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        options.mode(0o600);
    }
    let result = async {
        let mut file = options.open(&temporary).await?;
        file.write_all(&serde_json::to_vec(value)?).await?;
        file.sync_all().await?;
        tokio::fs::rename(&temporary, path).await?;
        Ok::<_, ApiError>(())
    }
    .await;
    let _ = tokio::fs::remove_file(temporary).await;
    result
}

pub async fn prepare_session_catalog(
    executable: &Path,
    data: &Path,
    cwd: &Path,
    provider: Option<&str>,
) -> Result<PathBuf, ApiError> {
    let cwd = tokio::fs::canonicalize(cwd).await?;
    // 每次按会话实际工作区和服务商读取，保存上下文后不会继续使用旧的全局副本。
    let source = models::native_catalog(executable, &cwd, provider).await?;
    let catalog = models::ultrafast_catalog(&source)?;
    let hash = hex::encode(Sha256::digest(serde_json::to_vec(&(&cwd, provider))?));
    tokio::fs::create_dir_all(data).await?;
    let path = tokio::fs::canonicalize(data)
        .await?
        .join(format!("ultrafast-session-{hash}.json"));
    save(&path, &catalog).await?;
    Ok(path)
}

impl CatalogAdapter {
    pub fn new(executable: PathBuf, data: PathBuf, _preferences: PathBuf) -> Arc<Self> {
        Arc::new(Self {
            executable,
            data,
            gate: Mutex::new(()),
        })
    }

    pub async fn sync(self: &Arc<Self>) -> Result<(), ApiError> {
        let _gate = self.gate.lock().await;
        let cwd = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .unwrap_or(std::env::current_dir()?);
        self.restore_legacy(&cwd).await
    }

    async fn restore_legacy(&self, cwd: &Path) -> Result<(), ApiError> {
        let path = self.data.join("ultrafast-catalog.json");
        let state = read(&path, Value::Null).await?;
        if state.is_null() {
            return Ok(());
        }
        if !state.is_object() {
            return Err(ApiError::new(
                400,
                "MODEL_CONFIGURATION",
                "Invalid Ultrafast catalog state",
            ));
        }
        let client = codex::Connection::start(&self.executable, cwd).await?;
        let result = self.restore_legacy_config(&client, &state).await;
        client.close().await;
        result?;
        // 旧记录只用于一次性撤销自有配置，后续同步不再写入全局配置。
        tokio::fs::remove_file(path).await?;
        Ok(())
    }

    async fn restore_legacy_config(
        &self,
        client: &Arc<codex::Connection>,
        state: &Value,
    ) -> Result<(), ApiError> {
        let response = client
            .request("config/read", json!({"includeLayers":true}))
            .await?;
        let layer = response["layers"]
            .as_array()
            .and_then(|layers| {
                layers.iter().find(|layer| {
                    layer["name"]["type"] == "user" && layer["name"]["profile"].is_null()
                })
            })
            .ok_or_else(|| ApiError::new(409, "MODEL_CONFIGURATION", "无法定位 Codex 用户配置"))?;
        let mut edits = Vec::new();
        let official = &state["official"];
        // 精确比对仍由旧版持有的字段，用户后改的地址不能被恢复记录覆盖。
        if official["path"].is_string() && layer["config"]["model_catalog_json"] == official["path"]
        {
            edits.push(json!({"keyPath":"model_catalog_json","value":official["restoreValue"],"mergeStrategy":"replace"}));
        }
        for (name, entry) in state["providers"].as_object().into_iter().flatten() {
            if entry["url"].is_string()
                && layer["config"]["model_providers"][name]["model_catalog_url"] == entry["url"]
            {
                edits.push(json!({"keyPath":format!("model_providers.{}.model_catalog_url",json!(name)),"value":entry["restoreValue"],"mergeStrategy":"replace"}));
            }
        }
        if !edits.is_empty() {
            let result = client
                .request(
                    "config/batchWrite",
                    json!({
                        "edits":edits,"filePath":layer["name"]["file"],
                        "expectedVersion":layer["version"],"reloadUserConfig":true
                    }),
                )
                .await?;
            if result["status"] != "ok" {
                return Err(ApiError::new(
                    409,
                    "MODEL_CONFIGURATION",
                    "无法恢复旧版 Ultrafast 模型目录配置",
                ));
            }
        }
        Ok(())
    }

    pub async fn close(&self) {
        let _gate = self.gate.lock().await;
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, Write},
        os::unix::fs::PermissionsExt,
    };

    #[test]
    fn mock_app_server() {
        let Ok(root) = std::env::var("PANEL_ADAPTER_FIXTURE") else {
            return;
        };
        let root = Path::new(&root);
        let config = root.join("config.json");
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else {
                break;
            };
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let Some(id) = message.get("id") else {
                continue;
            };
            let result = match message["method"].as_str().unwrap_or("") {
                "initialize" => json!({}),
                "config/read" => {
                    serde_json::from_slice::<Value>(&std::fs::read(&config).unwrap()).unwrap()
                }
                "config/batchWrite" => {
                    let mut current: Value =
                        serde_json::from_slice(&std::fs::read(&config).unwrap()).unwrap();
                    assert_eq!(message["params"]["expectedVersion"], "v1");
                    for edit in message["params"]["edits"].as_array().unwrap() {
                        for user_layer in [false, true] {
                            let target = if user_layer {
                                &mut current["layers"][0]["config"]
                            } else {
                                &mut current["config"]
                            };
                            let field = match edit["keyPath"].as_str().unwrap() {
                                "model_catalog_json" => &mut target["model_catalog_json"],
                                "model_providers.\"custom\".model_catalog_url" => {
                                    &mut target["model_providers"]["custom"]["model_catalog_url"]
                                }
                                key => panic!("Unexpected config mutation {key}"),
                            };
                            *field = edit["value"].clone();
                        }
                    }
                    std::fs::write(&config, serde_json::to_vec(&current).unwrap()).unwrap();
                    let mut writes = std::fs::OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(root.join("writes"))
                        .unwrap();
                    writeln!(writes, "write").unwrap();
                    json!({"status":"ok"})
                }
                method => panic!("Unexpected mock request {method}"),
            };
            println!("{}", json!({"id":id,"result":result}));
            std::io::stdout().flush().unwrap();
        }
    }

    async fn fixture(root: &Path, config: Value, source: &Value) -> Arc<CatalogAdapter> {
        let data = root.join("data");
        tokio::fs::create_dir(&data).await.unwrap();
        let preferences = root.join("preferences.json");
        save(&root.join("native-catalog.json"), source)
            .await
            .unwrap();
        save(&root.join("config.json"), &json!({"config":config,"layers":[{
            "name":{"type":"user","file":root.join("config.toml")},"version":"v1","config":config
        }]})).await.unwrap();
        let quote = |s: &str| format!("'{}'", s.replace('\'', "'\\''"));
        let binary = root.join("codex-mock");
        let script = format!("#!/bin/sh\nif [ \"$1\" = -c ]; then printf '%s' \"$2\" > {}; shift 2; fi\nif [ \"$1\" = debug ]; then /bin/cat \"$PWD/native-catalog.json\"; exit 0; fi\nPANEL_ADAPTER_FIXTURE={}\nexport PANEL_ADAPTER_FIXTURE\nexec {} --exact models_adapter::tests::mock_app_server --nocapture --format terse\n",
            quote(&root.join("provider-override").to_string_lossy()), quote(&root.to_string_lossy()), quote(&std::env::current_exe().unwrap().to_string_lossy()));
        tokio::fs::write(&binary, script).await.unwrap();
        tokio::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o700))
            .await
            .unwrap();
        CatalogAdapter::new(binary, data, preferences)
    }

    fn source() -> Value {
        json!({"source":"user-selected","models":[
            {"slug":"gpt-6-astra","context_window":12345,"base_instructions":"exact instructions",
             "service_tiers":[{"id":"priority","name":"Custom fast"}],"extra":{"keep":true}},
            {"slug":"other","service_tiers":[]}
        ]})
    }

    #[tokio::test]
    async fn session_catalog_uses_current_workspace_and_provider_without_changing_sources() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let source = source();
        let adapter = fixture(
            root,
            json!({"model_provider":"custom","model_catalog_json":"user-selected.json"}),
            &source,
        )
        .await;
        let config_before = tokio::fs::read(root.join("config.json")).await.unwrap();
        let source_before = tokio::fs::read(root.join("native-catalog.json"))
            .await
            .unwrap();
        let first = prepare_session_catalog(&adapter.executable, &adapter.data, root, None)
            .await
            .unwrap();
        assert_eq!(
            read(&first, Value::Null).await.unwrap(),
            models::ultrafast_catalog(&source).unwrap()
        );
        assert_eq!(
            tokio::fs::read(root.join("native-catalog.json"))
                .await
                .unwrap(),
            source_before
        );

        let second_workspace = root.join("second");
        tokio::fs::create_dir(&second_workspace).await.unwrap();
        let mut second_source = source.clone();
        second_source["models"][0]["context_window"] = json!(23456);
        save(
            &second_workspace.join("native-catalog.json"),
            &second_source,
        )
        .await
        .unwrap();
        let second =
            prepare_session_catalog(&adapter.executable, &adapter.data, &second_workspace, None)
                .await
                .unwrap();
        assert_ne!(first, second);
        assert_eq!(
            read(&second, Value::Null).await.unwrap(),
            models::ultrafast_catalog(&second_source).unwrap()
        );

        let provider = "custom-provider";
        let provider_path =
            prepare_session_catalog(&adapter.executable, &adapter.data, root, Some(provider))
                .await
                .unwrap();
        assert_ne!(first, provider_path);
        assert_eq!(
            tokio::fs::read_to_string(root.join("provider-override"))
                .await
                .unwrap(),
            format!("model_provider={}", json!(provider))
        );

        // 同工作区复用稳定文件名，但每次重新读取源，避免保存上下文后的旧值滞留。
        let mut updated = source.clone();
        updated["models"][0]["context_window"] = json!(34567);
        save(&root.join("native-catalog.json"), &updated)
            .await
            .unwrap();
        let source_updated = tokio::fs::read(root.join("native-catalog.json"))
            .await
            .unwrap();
        let refreshed = prepare_session_catalog(&adapter.executable, &adapter.data, root, None)
            .await
            .unwrap();
        assert_eq!(refreshed, first);
        assert_eq!(
            read(&refreshed, Value::Null).await.unwrap(),
            models::ultrafast_catalog(&updated).unwrap()
        );
        assert_eq!(
            tokio::fs::read(root.join("native-catalog.json"))
                .await
                .unwrap(),
            source_updated
        );
        assert_eq!(
            tokio::fs::read(root.join("config.json")).await.unwrap(),
            config_before
        );
        assert!(!root.join("writes").exists());

        let previous = tokio::fs::read(&first).await.unwrap();
        save(&root.join("native-catalog.json"), &json!({"invalid":true}))
            .await
            .unwrap();
        assert!(
            prepare_session_catalog(&adapter.executable, &adapter.data, root, None)
                .await
                .is_err()
        );
        assert_eq!(tokio::fs::read(&first).await.unwrap(), previous);
    }

    #[tokio::test]
    async fn sync_without_legacy_state_does_not_launch_codex_or_write_files() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let adapter = CatalogAdapter::new(
            root.join("missing-codex"),
            root.join("data"),
            root.join("missing-preferences"),
        );
        adapter.sync().await.unwrap();
        assert!(!adapter.data.exists());
    }

    #[tokio::test]
    async fn legacy_restore_only_changes_fields_still_owned_by_panel() {
        for user_changed in [false, true] {
            let directory = tempfile::tempdir().unwrap();
            let root = directory.path();
            let source = source();
            let previous = root.join("previous.json");
            let managed = root.join("data/ultrafast-openai-catalog.json");
            let user_path = root.join("user-changed.json");
            let current = if user_changed { &user_path } else { &managed };
            let current_url = if user_changed {
                "https://user.invalid/models"
            } else {
                "http://127.0.0.1:55836/models/old"
            };
            let adapter = fixture(
                root,
                json!({"model_catalog_json":current,"unrelated":"keep",
                "model_providers":{"custom":{"model_catalog_url":current_url}}}),
                &source,
            )
            .await;
            let before = tokio::fs::read(root.join("config.json")).await.unwrap();
            let source_before = tokio::fs::read(root.join("native-catalog.json"))
                .await
                .unwrap();
            save(&adapter.data.join("ultrafast-catalog.json"), &json!({"port":55836,"official":{
                "path":managed,"restoreValue":previous,"sourceCatalog":source},"providers":{"custom":{
                "url":"http://127.0.0.1:55836/models/old","restoreValue":"https://original.invalid/models"}}})).await.unwrap();
            adapter.sync().await.unwrap();
            let config = read(&root.join("config.json"), Value::Null).await.unwrap();
            if user_changed {
                assert_eq!(
                    tokio::fs::read(root.join("config.json")).await.unwrap(),
                    before
                );
                assert!(!root.join("writes").exists());
            } else {
                assert_eq!(config["config"]["model_catalog_json"], json!(previous));
                assert_eq!(
                    config["config"]["model_providers"]["custom"]["model_catalog_url"],
                    "https://original.invalid/models"
                );
                assert_eq!(config["config"]["unrelated"], "keep");
                assert_eq!(
                    tokio::fs::read_to_string(root.join("writes"))
                        .await
                        .unwrap(),
                    "write\n"
                );
            }
            assert_eq!(
                tokio::fs::read(root.join("native-catalog.json"))
                    .await
                    .unwrap(),
                source_before
            );
            assert!(!adapter.data.join("ultrafast-catalog.json").exists());
            let after = tokio::fs::read(root.join("config.json")).await.unwrap();
            adapter.sync().await.unwrap();
            assert_eq!(
                tokio::fs::read(root.join("config.json")).await.unwrap(),
                after
            );
        }
    }
}
