use super::cdp::Connection;
use crate::ApiError;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::{io::ErrorKind, path::Path};
use tokio::{fs, io::AsyncReadExt};

const PRESET: &str = "preset-gothic-void-crusade";
const PRESET_THEME: &str = include_str!("../../../inject/dream-skin/theme.json");
const PRESET_ART: &[u8] = include_bytes!("../../../inject/dream-skin/background.jpg");
const RENDERER: &str = include_str!("../../../inject/dream-skin/renderer-inject.js");
const STYLE: &str = include_str!("../../../inject/dream-skin/dream-skin.css");
const VALIDATOR: &str = include_str!("../../../inject/dream-skin/safe-css-validator.mjs");
const ART_ANALYSIS: &str = include_str!("../../../inject/dream-skin/art-analysis.mjs");
pub(super) const STATE: &str = "window.__CODEX_PANEL_DREAM_SKIN_STATE__";
const VERSION: &str = "1.5.21";
const STYLE_REVISION: u8 = 19;
const MIB: u64 = 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 3 * MIB;
const MAX_LEGACY_ASSET_BYTES: u64 = 16 * MIB + (20 * MIB).div_ceil(3) * 4;

struct SkinPayload {
    theme: Value,
    css: String,
    art_url: String,
    video_url: Option<String>,
}

#[derive(Deserialize)]
struct FileAsset {
    theme: Value,
    css: String,
    video: Option<VideoFormat>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum VideoFormat {
    Mp4,
    Webm,
}

#[derive(Deserialize)]
struct LegacyAsset {
    theme: Value,
    image: String,
    css: String,
    video: Option<WallpaperVideo>,
}

#[derive(Deserialize)]
struct WallpaperVideo {
    mime: String,
    data: String,
}

async fn read_json(path: &Path, limit: u64) -> Result<Option<Vec<u8>>, ApiError> {
    match fs::symlink_metadata(path).await {
        Ok(metadata) if !metadata.is_file() => return Err(skin_error("皮肤文件无效")),
        Ok(metadata) if metadata.len() > limit => return Err(skin_error("皮肤文件大小超限")),
        Ok(_) => {}
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    }
    let mut file = fs::File::open(path).await?.take(limit + 1);
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).await?;
    if bytes.len() as u64 > limit {
        return Err(skin_error("皮肤文件大小超限"));
    }
    Ok(Some(bytes))
}

fn skin_error(message: &str) -> ApiError {
    ApiError::new(400, "DREAM_SKIN", message)
}

fn background_media(theme: &Value) -> Result<(&'static str, &'static str), ApiError> {
    match theme["image"].as_str() {
        Some("background.jpg") => Ok(("background.jpg", "image/jpeg")),
        Some("background.png") => Ok(("background.png", "image/png")),
        Some("background.webp") => Ok(("background.webp", "image/webp")),
        _ => Err(skin_error("皮肤背景图格式无效")),
    }
}

async fn media_url(directory: &Path, filename: &str) -> Result<String, ApiError> {
    let path = directory.join(filename);
    let metadata = fs::symlink_metadata(&path).await?;
    if !metadata.is_file() || metadata.len() == 0 {
        return Err(skin_error("皮肤媒体文件无效"));
    }
    #[cfg(unix)]
    if path.to_str().is_none_or(|path| path.contains('\\')) {
        return Err(skin_error("皮肤媒体路径无效"));
    }
    let url = url::Url::from_file_path(path).map_err(|()| skin_error("皮肤媒体路径无效"))?;
    if url.has_host() {
        return Err(skin_error("皮肤媒体必须位于本机"));
    }
    // Use Codex's native media protocol, which streams files and handles byte ranges.
    Ok(format!("app://fs/@fs{}", url.path()))
}

async fn load_asset(root: &Path, id: &str) -> Result<SkinPayload, ApiError> {
    if id == PRESET {
        return Ok(SkinPayload {
            theme: serde_json::from_str(PRESET_THEME)?,
            css: String::new(),
            art_url: format!("data:image/jpeg;base64,{}", STANDARD.encode(PRESET_ART)),
            video_url: None,
        });
    }

    let uuid = id.strip_prefix("local-").unwrap_or(id);
    if !uuid::Uuid::parse_str(uuid).is_ok_and(|parsed| parsed.to_string() == uuid) {
        return Err(skin_error("皮肤 ID 无效"));
    }
    if !fs::symlink_metadata(root).await?.is_dir() {
        return Err(skin_error("皮肤库目录无效"));
    }
    let root = fs::canonicalize(root).await?;
    if uuid == id {
        let directory = root.join(id);
        match fs::symlink_metadata(&directory).await {
            Ok(metadata) => {
                if !metadata.is_dir() || fs::canonicalize(&directory).await? != directory {
                    return Err(skin_error("皮肤目录无效"));
                }
                let bytes = read_json(&directory.join("theme.json"), MAX_MANIFEST_BYTES)
                    .await?
                    .ok_or_else(|| skin_error("皮肤文件不存在"))?;
                let FileAsset { theme, css, video } = serde_json::from_slice(&bytes)?;
                let (background, _) = background_media(&theme)?;
                let art_url = media_url(&directory, background).await?;
                let video_url = match video {
                    Some(VideoFormat::Mp4) => Some(media_url(&directory, "wallpaper.mp4").await?),
                    Some(VideoFormat::Webm) => Some(media_url(&directory, "wallpaper.webm").await?),
                    None => None,
                };
                return Ok(SkinPayload {
                    theme,
                    css,
                    art_url,
                    video_url,
                });
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
    }

    let bytes = read_json(&root.join(format!("{id}.json")), MAX_LEGACY_ASSET_BYTES)
        .await?
        .ok_or_else(|| skin_error("皮肤文件不存在"))?;
    let LegacyAsset { theme, image, css, video } = serde_json::from_slice(&bytes)?;
    let (_, mime) = background_media(&theme)?;
    let video_url = match video {
        Some(video) if matches!(video.mime.as_str(), "video/mp4" | "video/webm") => {
            Some(format!("data:{};base64,{}", video.mime, video.data))
        }
        Some(_) => return Err(skin_error("动态壁纸格式无效")),
        None => None,
    };
    Ok(SkinPayload {
        theme,
        css,
        art_url: format!("data:{mime};base64,{image}"),
        video_url,
    })
}

fn is_custom_color(value: &Value) -> bool {
    value
        .as_str()
        .and_then(|color| color.strip_prefix('#'))
        .is_some_and(|digits| digits.len() == 6 && digits.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

// The standalone renderer and Panel's isolated world still share a document.
fn owned_markers(source: &str) -> String {
    source
        .replace("__CODEX_DREAM_SKIN_", "__CODEX_PANEL_DREAM_SKIN_")
        .replace("codex-dream-skin-style", "codex-panel-dream-skin-style")
        .replace("data-dream-", "data-panel-dream-")
        .replace("data-ds-", "data-panel-ds-")
        .replace("--dream-", "--panel-dream-")
        .replace("--ds-", "--panel-ds-")
        .replace("dreamskin-community", "panel-dreamskin-community")
}

pub(super) async fn clear(cdp: &Connection, context: i64) -> Result<(), ApiError> {
    cdp.evaluate(&format!("{STATE}?.cleanup()"), Some(context))
        .await?;
    Ok(())
}

pub(super) async fn refresh(
    cdp: &Connection,
    context: i64,
    data_dir: &Path,
) -> Result<(), ApiError> {
    let installed = cdp
        .evaluate(&format!("{STATE}?.revision"), Some(context))
        .await?;
    sync(cdp, context, data_dir, installed.as_str()).await
}

pub(super) async fn sync(
    cdp: &Connection,
    context: i64,
    data_dir: &Path,
    installed: Option<&str>,
) -> Result<(), ApiError> {
    let root = data_dir.join("dream-skin");
    let library: Value = match read_json(&root.join("library.json"), MIB).await? {
        Some(bytes) => serde_json::from_slice(&bytes)?,
        None => Value::Null,
    };
    if library["enabled"] != true {
        if installed.is_some() {
            clear(cdp, context).await?;
        }
        return Ok(());
    }

    let id = library["selectedId"]
        .as_str()
        .ok_or_else(|| skin_error("皮肤未选中"))?;
    let entry = library["themes"]
        .as_array()
        .and_then(|themes| themes.iter().find(|entry| entry["id"] == id))
        .ok_or_else(|| skin_error("所选皮肤不存在"))?;
    let background_opacity = entry["backgroundOpacity"]
        .as_f64()
        .filter(|value| (0.0..=100.0).contains(value));
    let overlay_opacity = entry["overlayOpacity"]
        .as_f64()
        .filter(|value| (0.0..=100.0).contains(value));
    let composer_opacity = entry["composerOpacity"]
        .as_f64()
        .filter(|value| (0.0..=100.0).contains(value));
    let composer_default = entry["composerDefault"].as_object();
    let surface_preferences = json!({
        "messageOpacity": entry["messageOpacity"].as_f64().filter(|value| (0.0..=100.0).contains(value)),
        "messageBlur": entry["messageBlur"].as_f64().filter(|value| (0.0..=24.0).contains(value)),
        "overlayBlur": entry["overlayBlur"].as_f64().filter(|value| (0.0..=24.0).contains(value)),
        "composerBlur": entry["composerBlur"].as_f64().filter(|value| (0.0..=24.0).contains(value)),
    });
    let home_title = entry["homeTitle"].as_str();
    let mut colors: Map<String, Value> = entry["colorOverrides"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, color)| is_custom_color(color))
        .map(|(name, color)| (name.clone(), color.clone()))
        .collect();
    if is_custom_color(&entry["accent"]) {
        colors.insert("accent".into(), entry["accent"].clone());
    }
    let theme_revision = format!("{VERSION}:{STYLE_REVISION}:{id}:");
    let revision = format!(
        "{theme_revision}{}",
        json!([
            background_opacity,
            overlay_opacity,
            composer_opacity,
            composer_default,
            &colors,
            home_title,
            &surface_preferences
        ])
    );
    if installed == Some(revision.as_str()) {
        return Ok(());
    }
    if installed.is_some_and(|installed| installed.starts_with(&theme_revision)) {
        let updated = cdp
            .evaluate(
                &format!(
                    "{STATE}?.setPreferences?.({}, {}, {}, {}, {}, {}, {}, {})",
                    json!(background_opacity),
                    json!(overlay_opacity),
                    json!(composer_opacity),
                    Value::Object(colors.clone()),
                    json!(home_title),
                    json!(revision),
                    json!(composer_default),
                    surface_preferences,
                ),
                Some(context),
            )
            .await?;
        if updated == true {
            return Ok(());
        }
    }
    let SkinPayload {
        mut theme,
        css,
        art_url,
        video_url,
    } = load_asset(&root, id).await?;
    let theme_fields = theme
        .as_object_mut()
        .ok_or_else(|| skin_error("皮肤配置无效"))?;
    let follow_native_accent = id != PRESET && css.is_empty()
        && ["colors", "palette"].iter().all(|key| {
            theme_fields.get(*key).and_then(Value::as_object).is_none_or(|colors| colors.is_empty())
        });
    theme_fields.insert("userBackgroundOpacity".into(), json!(background_opacity));
    theme_fields.insert("userOverlayOpacity".into(), json!(overlay_opacity));
    theme_fields.insert("userComposerOpacity".into(), json!(composer_opacity));
    theme_fields.insert("userComposerDefault".into(), json!(composer_default));
    theme_fields.insert("userSurfacePreferences".into(), surface_preferences);
    theme_fields.insert("userHomeTitle".into(), json!(home_title));
    theme_fields.insert("userColors".into(), Value::Object(colors));
    theme_fields.insert("followNativeAccent".into(), json!(follow_native_accent));
    theme_fields.insert("artKey".into(), json!(id));

    let mut stylesheet = STYLE.to_string();
    if !css.is_empty() {
        let validator = VALIDATOR.replace("\nexport ", "\n");
        let expression = format!(
            "(() => {{\n{validator}\nreturn compileSafeCss({});\n}})()",
            json!(css)
        );
        let compiled = cdp.evaluate(&expression, Some(context)).await?;
        stylesheet.push_str(
            compiled
                .as_str()
                .ok_or_else(|| skin_error("皮肤 CSS 无法编译"))?,
        );
    }

    let renderer = owned_markers(RENDERER)
        .replace(
            "__DREAM_SKIN_ART_ANALYSIS_SOURCE__",
            &ART_ANALYSIS.replace("export function ", "function "),
        )
        .replace("__DREAM_SKIN_VERSION_JSON__", &json!(VERSION).to_string())
        .replace(
            "__DREAM_SKIN_STYLE_REVISION_JSON__",
            &json!(STYLE_REVISION).to_string(),
        )
        .replace(
            "__DREAM_SKIN_PAYLOAD_REVISION_JSON__",
            &json!(revision).to_string(),
        )
        .replace("__DREAM_SKIN_CSS_JSON__", "css")
        .replace("__DREAM_SKIN_ART_JSON__", "art")
        .replace("__DREAM_SKIN_THEME_JSON__", "theme")
        .replace("__DREAM_SKIN_VIDEO_JSON__", "video");
    let expression = format!(
        "((css, art, theme, video) => {{ if ({STATE}?.revision === {}) return true; return (\n{renderer}\n)?.installed === true; }})({}, {}, {theme}, {})",
        json!(revision),
        json!(owned_markers(&stylesheet)),
        json!(art_url),
        serde_json::to_string(&video_url)?
    );
    if cdp.evaluate(&expression, Some(context)).await? != true {
        return Err(skin_error("Codex 未确认应用皮肤"));
    }
    Ok(())
}
