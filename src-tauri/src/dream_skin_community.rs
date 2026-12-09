use crate::{dream_skin::import, LauncherState};
use reqwest::header::{ACCEPT, ACCEPT_ENCODING, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{sync::Arc, time::Duration};
use tauri::{State, Webview};

const THEMES_API: &str = "https://api.dreamskin.cc/v1/themes";
const METADATA_LIMIT: usize = 64 * 1024;
const PACKAGE_LIMIT: usize = 32 * 1024 * 1024;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CommunityThemeMetadata {
    id: String,
    theme_id: String,
    name: String,
    version: String,
    author_display_name: String,
    license: String,
    package_sha256: String,
    package_bytes: usize,
    apply_compatible: bool,
}

// Link and metadata contract from DreamSkinCore/CommunityThemeLink.swift (v1.5.21).
pub(super) fn valid_version_id(id: &str) -> bool {
    id.strip_prefix("ver_").is_some_and(|suffix| {
        (8..=64).contains(&suffix.len())
            && suffix
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    })
}

fn valid_package(sha256: &str, bytes: usize) -> bool {
    (1..=PACKAGE_LIMIT).contains(&bytes)
        && sha256.len() == 64
        && sha256
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn valid_version(version: &str) -> bool {
    let mut parts = version.split('.');
    version.len() <= 32
        && (0..3).all(|_| {
            parts.next().is_some_and(|part| {
                !part.is_empty()
                    && (part.len() == 1 || !part.starts_with('0'))
                    && part.bytes().all(|byte| byte.is_ascii_digit())
            })
        })
        && parts.next().is_none()
}

fn safe_display_text(value: &str, maximum: usize) -> bool {
    (1..=maximum).contains(&value.chars().count())
        && value.trim() == value
        && !value.chars().any(|ch| {
            ch.is_control()
                || matches!(ch, '\u{061c}' | '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

async fn read_bounded(
    mut response: reqwest::Response,
    media_type: &str,
    limit: usize,
) -> Result<Vec<u8>, String> {
    if response.status() != reqwest::StatusCode::OK {
        return Err(format!(
            "Dream Skin 服务返回 HTTP {}。",
            response.status().as_u16()
        ));
    }
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok());
    if !content_type
        .and_then(|value| value.split(';').next())
        .is_some_and(|value| value.trim().eq_ignore_ascii_case(media_type))
    {
        return Err("Dream Skin 服务返回的内容类型不符。".into());
    }
    if response
        .content_length()
        .is_some_and(|length| length > limit as u64)
    {
        return Err("Dream Skin 响应超过允许的大小。".into());
    }
    let mut data = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "无法读取 Dream Skin 响应，请重试。")?
    {
        if chunk.len() > limit - data.len() {
            return Err("Dream Skin 响应超过允许的大小。".into());
        }
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}

async fn fetch_theme(
    version_id: &str,
    download: bool,
    media_type: &str,
    limit: usize,
) -> Result<Vec<u8>, String> {
    if !valid_version_id(version_id) {
        return Err("这个一键换肤链接无效。".into());
    }
    let suffix = if download { "/download" } else { "" };
    let response = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(60))
        .user_agent(concat!("codex-panel/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| "无法创建 Dream Skin 连接。")?
        .get(format!("{THEMES_API}/{version_id}{suffix}"))
        .header(ACCEPT, media_type)
        .header(ACCEPT_ENCODING, "identity")
        .send()
        .await
        .map_err(|_| "无法连接 Dream Skin，请检查网络后重试。")?;
    read_bounded(response, media_type, limit).await
}

#[tauri::command]
pub(super) async fn dream_skin_community_metadata(
    version_id: String,
) -> Result<CommunityThemeMetadata, String> {
    let data = fetch_theme(&version_id, false, "application/json", METADATA_LIMIT).await?;
    let metadata: CommunityThemeMetadata =
        serde_json::from_slice(&data).map_err(|_| "Dream Skin 主题元数据无效。")?;
    if metadata.id != version_id {
        return Err("服务端返回的主题版本与链接不一致。".into());
    }
    if !safe_display_text(&metadata.theme_id, 80)
        || !safe_display_text(&metadata.name, 120)
        || !safe_display_text(&metadata.author_display_name, 120)
        || !safe_display_text(&metadata.license, 80)
        || !valid_version(&metadata.version)
        || !valid_package(&metadata.package_sha256, metadata.package_bytes)
    {
        return Err("Dream Skin 主题元数据无效。".into());
    }
    if !metadata.apply_compatible {
        return Err("此主题使用旧格式，可在图库中预览或下载。".into());
    }
    Ok(metadata)
}

#[tauri::command]
pub(super) async fn dream_skin_community_package(
    webview: Webview,
    state: State<'_, Arc<LauncherState>>,
    version_id: String,
    sha256: String,
    bytes: usize,
) -> Result<import::PreparedImport, String> {
    if webview.label() != "main" {
        return Err("只能从皮肤页导入主题。".into());
    }
    if !valid_package(&sha256, bytes) {
        return Err("Dream Skin 主题包大小或 SHA-256 无效。".into());
    }
    let package = fetch_theme(&version_id, true, "application/zip", bytes).await?;
    if package.len() != bytes || format!("{:x}", Sha256::digest(&package)) != sha256 {
        return Err("下载的 Dream Skin 主题包与已确认的大小或 SHA-256 不符。".into());
    }
    import::stage_community_package(&state, package).await
}
