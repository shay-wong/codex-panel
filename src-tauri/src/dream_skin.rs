use crate::LauncherState;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::Path,
    sync::{Arc, Mutex},
};
use tauri::State;
use uuid::Uuid;

const BUILTIN_ID: &str = "preset-gothic-void-crusade";
const BUILTIN_THEME: &str = include_str!("../../inject/dream-skin/theme.json");
const BUILTIN_IMAGE: &[u8] = include_bytes!("../../inject/dream-skin/background.jpg");
const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;
const MAX_IMAGE_BASE64: usize = MAX_IMAGE_BYTES.div_ceil(3) * 4;
const MAX_THEME_BYTES: usize = 1024 * 1024;
const MAX_CSS_BYTES: usize = 256 * 1024;
const MAX_ASSET_BYTES: usize = MAX_IMAGE_BASE64 + MAX_THEME_BYTES + 6 * MAX_CSS_BYTES + 1024;
const COLOR_KEYS: [&str; 10] = [
    "background",
    "panel",
    "panelAlt",
    "accent",
    "accentAlt",
    "secondary",
    "highlight",
    "text",
    "muted",
    "line",
];
const MAX_LIBRARY_BYTES: usize = 256 * 1024;
static LIBRARY_LOCK: Mutex<()> = Mutex::new(());

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Theme {
    id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    source_id: Option<String>,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    home_title: Option<String>,
    builtin: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    background_opacity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    overlay_opacity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    composer_opacity: Option<f64>,
    #[serde(default)]
    accent: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    color_overrides: BTreeMap<String, String>,
    #[serde(default = "default_background_opacity")]
    default_background_opacity: u8,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Library {
    selected_id: String,
    enabled: bool,
    themes: Vec<Theme>,
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    imported_id: Option<String>,
}

#[derive(Deserialize, PartialEq, Serialize)]
struct Asset {
    theme: Value,
    image: String,
    css: String,
}

fn local_id(id: &str) -> bool {
    id.len() == 36 && Uuid::parse_str(id).is_ok_and(|uuid| uuid.to_string() == id)
}

fn valid_opacity(value: Option<f64>) -> bool {
    value.is_none_or(|value| (0.0..=100.0).contains(&value))
}

fn theme_text(value: Option<&str>, limit: usize) -> Option<&str> {
    value.map(str::trim).filter(|text| {
        !text.is_empty() && text.chars().count() <= limit && !text.chars().any(char::is_control)
    })
}

fn hex_color(value: &str) -> Option<&str> {
    value.strip_prefix('#').filter(|digits| {
        matches!(digits.len(), 3 | 4 | 6 | 8) && digits.as_bytes().iter().all(u8::is_ascii_hexdigit)
    })
}

fn normalize_custom_color(color: Option<String>) -> Result<Option<String>, String> {
    color
        .map(|value| {
            if hex_color(&value).is_some_and(|digits| digits.len() == 6) {
                Ok(value.to_ascii_lowercase())
            } else {
                Err("自定义颜色须为六位十六进制颜色。".into())
            }
        })
        .transpose()
}

fn css_alpha(value: &str) -> Option<f64> {
    let value = value.trim();
    let alpha = match value.strip_suffix('%') {
        Some(percent) => percent.parse::<f64>().ok()? / 100.0,
        None => value.parse().ok()?,
    };
    (0.0..=1.0).contains(&alpha).then_some(alpha)
}

fn color_function(value: &str) -> Option<(&str, Option<&str>)> {
    let (body, has_alpha) = if let Some(body) = value.strip_prefix("rgba(") {
        (body.strip_suffix(')')?, true)
    } else {
        (value.strip_prefix("rgb(")?.strip_suffix(')')?, false)
    };
    let (channels, alpha) = if has_alpha {
        let (channels, alpha) = body.rsplit_once(if body.contains('/') { '/' } else { ',' })?;
        css_alpha(alpha)?;
        (channels, Some(alpha))
    } else {
        (body, None)
    };
    let mut channels = channels
        .split([',', ' '])
        .filter(|part| !part.trim().is_empty());
    ((0..3).all(|_| {
        channels
            .next()
            .is_some_and(|channel| channel.trim().parse::<u8>().is_ok())
    }) && channels.next().is_none())
    .then_some((body, alpha))
}

fn default_background_opacity() -> u8 {
    70
}

fn theme_background_opacity(theme: &Value) -> u8 {
    let Some(panel) = theme["colors"]["panel"].as_str() else {
        return default_background_opacity();
    };
    let panel = panel.trim().to_ascii_lowercase();
    let alpha = match hex_color(&panel) {
        Some(digits) if digits.len() == 4 => u8::from_str_radix(&digits[3..], 16)
            .ok()
            .map(|value| f64::from(value) / 15.0),
        Some(digits) if digits.len() == 8 => u8::from_str_radix(&digits[6..], 16)
            .ok()
            .map(|value| f64::from(value) / 255.0),
        _ => color_function(&panel).and_then(|(_, alpha)| alpha.and_then(css_alpha)),
    };
    alpha.map_or_else(default_background_opacity, |value| (value * 100.0).round() as u8)
}

fn read_json<T: DeserializeOwned>(path: &Path, limit: usize) -> Result<Option<T>, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() && meta.len() <= limit as u64 => {}
        Ok(_) => return Err("皮肤文件无效或超过允许的大小。".into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take((limit + 1) as u64).read_to_end(&mut bytes))
        .map_err(|error| error.to_string())?;
    if bytes.len() > limit {
        return Err("皮肤文件超过允许的大小。".into());
    }
    serde_json::from_slice(&bytes)
        .map(Some)
        .map_err(|error| format!("皮肤文件无法读取：{error}"))
}

fn save_json(path: &Path, value: &impl Serialize, limit: usize) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|error| error.to_string())?;
    if bytes.len() > limit {
        return Err("本地皮肤库超过允许的大小。".into());
    }
    let parent = path.parent().ok_or("皮肤存储路径无效。")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temporary = parent.join(format!(".{}.tmp", Uuid::new_v4()));
    let mut options = OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(&temporary)
        .map_err(|error| error.to_string())?;
    let written = file.write_all(&bytes).and_then(|()| file.sync_all());
    drop(file);
    if let Err(error) = written.and_then(|()| fs::rename(&temporary, path)) {
        let _ = fs::remove_file(&temporary);
        return Err(error.to_string());
    }
    Ok(())
}

fn remove_asset(path: &Path) {
    if let Err(error) = fs::remove_file(path) {
        if error.kind() != io::ErrorKind::NotFound {
            eprintln!("Dream Skin asset cleanup failed: {error}");
        }
    }
}

fn load_library(directory: &Path) -> Result<Library, String> {
    let Some(library) = read_json::<Library>(&directory.join("library.json"), MAX_LIBRARY_BYTES)?
    else {
        let theme: Value =
            serde_json::from_str(BUILTIN_THEME).map_err(|error| error.to_string())?;
        return Ok(Library {
            selected_id: BUILTIN_ID.into(),
            enabled: false,
            themes: vec![Theme {
                id: BUILTIN_ID.into(),
                source_id: None,
                name: theme["name"].as_str().ok_or("内置皮肤名称无效。")?.into(),
                home_title: None,
                builtin: true,
                background_opacity: None,
                overlay_opacity: None,
                composer_opacity: None,
                accent: None,
                color_overrides: BTreeMap::new(),
                default_background_opacity: theme_background_opacity(&theme),
            }],
            imported_id: None,
        });
    };
    let mut ids = HashSet::new();
    for theme in &library.themes {
        if (theme.id == BUILTIN_ID) != theme.builtin
            || (!theme.builtin && !local_id(&theme.id))
            || !ids.insert(theme.id.as_str())
            || !valid_opacity(theme.background_opacity)
            || !valid_opacity(theme.overlay_opacity)
            || !valid_opacity(theme.composer_opacity)
            || theme.default_background_opacity > 100
        {
            return Err("皮肤库记录无效。".into());
        }
    }
    if !ids.contains(BUILTIN_ID) || !ids.contains(library.selected_id.as_str()) {
        return Err("皮肤库缺少当前选择或内置皮肤。".into());
    }
    Ok(library)
}

#[derive(Clone, Copy)]
enum ImageKind {
    Jpeg,
    Png,
    Webp,
}

impl ImageKind {
    fn from_theme(theme: &Value) -> Result<Self, String> {
        match theme["image"].as_str() {
            Some("background.jpg") => Ok(Self::Jpeg),
            Some("background.png") => Ok(Self::Png),
            Some("background.webp") => Ok(Self::Webp),
            _ => Err("请选择 JPG、PNG 或 WebP 背景图。".into()),
        }
    }

    fn mime(self) -> &'static str {
        match self {
            Self::Jpeg => "image/jpeg",
            Self::Png => "image/png",
            Self::Webp => "image/webp",
        }
    }

    fn dimensions(self, bytes: &[u8]) -> Option<(u32, u32)> {
        match self {
            Self::Jpeg => jpeg_dimensions(bytes),
            Self::Png => {
                let header = bytes.strip_prefix(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")?;
                let width = u32::from_be_bytes(header.get(..4)?.try_into().ok()?);
                let height = u32::from_be_bytes(header.get(4..8)?.try_into().ok()?);
                Some((width, height))
            }
            Self::Webp => webp_dimensions(bytes),
        }
    }
}

fn jpeg_dimensions(mut bytes: &[u8]) -> Option<(u32, u32)> {
    bytes = bytes.strip_prefix(b"\xff\xd8")?;
    loop {
        bytes = bytes.strip_prefix(b"\xff")?;
        while let Some(rest) = bytes.strip_prefix(b"\xff") {
            bytes = rest;
        }
        let (&marker, rest) = bytes.split_first()?;
        match marker {
            0xd9 | 0xda => return None,
            0x01 | 0xd0..=0xd8 => bytes = rest,
            _ => {
                let size = usize::from(u16::from_be_bytes(rest.get(..2)?.try_into().ok()?));
                if size < 2 {
                    return None;
                }
                let segment = rest.get(..size)?;
                if matches!(marker, 0xc0..=0xcf) && !matches!(marker, 0xc4 | 0xc8 | 0xcc) {
                    let height = u16::from_be_bytes(segment.get(3..5)?.try_into().ok()?);
                    let width = u16::from_be_bytes(segment.get(5..7)?.try_into().ok()?);
                    return Some((u32::from(width), u32::from(height)));
                }
                bytes = rest.get(size..)?;
            }
        }
    }
}

fn webp_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    let header = bytes.strip_prefix(b"RIFF")?;
    let size = u32::from_le_bytes(header.get(..4)?.try_into().ok()?);
    let end = (size as usize).checked_add(8)?.min(bytes.len());
    let mut chunks = bytes.get(8..end)?.strip_prefix(b"WEBP")?;
    while chunks.len() >= 8 {
        let size = u32::from_le_bytes(chunks.get(4..8)?.try_into().ok()?) as usize;
        let (chunk, rest) = chunks.get(8..)?.split_at_checked(size)?;
        match chunks.get(..4)? {
            b"VP8X" if chunk.len() >= 10 => {
                let dimension =
                    |i: usize| 1 + u32::from_le_bytes([chunk[i], chunk[i + 1], chunk[i + 2], 0]);
                return Some((dimension(4), dimension(7)));
            }
            b"VP8L" if chunk.len() >= 5 && chunk[0] == 0x2f => {
                let bits = u32::from_le_bytes(chunk.get(1..5)?.try_into().ok()?);
                return Some((1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)));
            }
            b"VP8 " if chunk.len() >= 10 && chunk.get(3..6)? == b"\x9d\x01\x2a" => {
                let width = u16::from_le_bytes(chunk.get(6..8)?.try_into().ok()?) & 0x3fff;
                let height = u16::from_le_bytes(chunk.get(8..10)?.try_into().ok()?) & 0x3fff;
                return Some((u32::from(width), u32::from(height)));
            }
            _ => chunks = rest.get(size % 2..)?,
        }
    }
    None
}

fn normalize_theme(source: Value, dimensions: (u32, u32)) -> Result<Value, String> {
    let id = source["id"]
        .as_str()
        .filter(|id| {
            (3..=64).contains(&id.len())
                && id.split(['.', '-']).all(|part| {
                    !part.is_empty()
                        && part
                            .bytes()
                            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
                })
        })
        .ok_or("皮肤主题标识无效。")?;
    let name = theme_text(source["name"].as_str(), 80).ok_or("皮肤主题名称无效。")?;
    let (width, height) = dimensions;
    let ratio = f64::from(width) / f64::from(height);
    let aspect = if ratio >= 2.25 {
        "ultrawide"
    } else if ratio >= 1.45 {
        "wide"
    } else if ratio >= 1.08 {
        "landscape"
    } else if ratio >= 0.9 {
        "square"
    } else {
        "portrait"
    };
    let mut theme = json!({
        "schemaVersion": 1, "id": id, "name": name, "image": source["image"],
        "artMetadata": { "width": width, "height": height, "ratio": ratio, "aspect": aspect,
            "wide": ratio >= 1.75, "taskMode": if ratio >= 2.25 { "banner" } else { "ambient" } },
    });
    for key in [
        "brandSubtitle",
        "tagline",
        "projectPrefix",
        "projectLabel",
        "statusText",
        "quote",
    ] {
        if let Some(value) = theme_text(source[key].as_str(), 120) {
            theme[key] = json!(value);
        }
    }
    if matches!(
        source["appearance"].as_str(),
        Some("light" | "dark" | "auto")
    ) {
        theme["appearance"] = source["appearance"].clone();
    }
    let mut art = Map::new();
    for key in ["focusX", "focusY"] {
        if source["art"][key]
            .as_f64()
            .is_some_and(|number| (0.0..=1.0).contains(&number))
        {
            art.insert(key.into(), source["art"][key].clone());
        }
    }
    for (key, choices) in [
        ("safeArea", &["auto", "left", "right", "center", "none"][..]),
        (
            "taskMode",
            &["auto", "ambient", "banner", "full", "off"][..],
        ),
    ] {
        if source["art"][key]
            .as_str()
            .is_some_and(|value| choices.contains(&value))
        {
            art.insert(key.into(), source["art"][key].clone());
        }
    }
    if !art.is_empty() {
        theme["art"] = Value::Object(art);
    }
    let mut colors = Map::new();
    for key in COLOR_KEYS {
        if let Some(color) = theme_text(source["colors"][key].as_str(), 64) {
            let color = color.to_ascii_lowercase();
            if hex_color(&color).is_some() || color_function(&color).is_some() {
                colors.insert(key.into(), json!(color));
            }
        }
    }
    if !colors.is_empty() {
        theme["colors"] = Value::Object(colors);
        theme["colorMode"] = json!("explicit");
    }
    Ok(theme)
}

fn import_asset(theme: Value, image: String, css: String) -> Result<Asset, String> {
    if theme["schemaVersion"] != 1 || theme.to_string().len() > MAX_THEME_BYTES {
        return Err("皮肤主题版本无效或超过允许的大小。".into());
    }
    if css.len() > MAX_CSS_BYTES || image.len() > MAX_IMAGE_BASE64 {
        return Err("皮肤 CSS 或背景图超过允许的大小。".into());
    }
    let kind = ImageKind::from_theme(&theme)?;
    let bytes = STANDARD
        .decode(&image)
        .map_err(|_| "无法读取背景图内容。")?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("背景图最大支持 10 MiB。".into());
    }
    let dimensions = kind
        .dimensions(&bytes)
        .filter(|&(width, height)| {
            (1..=16_384).contains(&width)
                && (1..=16_384).contains(&height)
                && u64::from(width) * u64::from(height) <= 50_000_000
        })
        .ok_or("背景图格式或尺寸不受支持。")?;
    let theme = normalize_theme(theme, dimensions)?;
    Ok(Asset { theme, image, css })
}

async fn with_library<T: Send + 'static>(
    state: &LauncherState,
    operation: impl FnOnce(&Path) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let directory = state.data_directory.join("dream-skin");
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = LIBRARY_LOCK.lock().map_err(|_| "无法访问皮肤库。")?;
        operation(&directory)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub(super) async fn dream_skin_state(
    state: State<'_, Arc<LauncherState>>,
) -> Result<Library, String> {
    with_library(&state, load_library).await
}

#[tauri::command]
pub(super) async fn dream_skin_preview(
    state: State<'_, Arc<LauncherState>>,
    id: String,
) -> Result<String, String> {
    with_library(&state, move |directory| {
        let library = load_library(directory)?;
        let theme = library
            .themes
            .iter()
            .find(|theme| theme.id == id)
            .ok_or("未找到皮肤。")?;
        if theme.builtin {
            return Ok(format!(
                "data:image/jpeg;base64,{}",
                STANDARD.encode(BUILTIN_IMAGE)
            ));
        }
        let asset = read_json::<Asset>(&directory.join(format!("{id}.json")), MAX_ASSET_BYTES)?
            .ok_or("皮肤文件缺失。")?;
        Ok(format!(
            "data:{};base64,{}",
            ImageKind::from_theme(&asset.theme)?.mime(),
            asset.image
        ))
    })
    .await
}

#[tauri::command]
pub(super) async fn dream_skin_action(
    state: State<'_, Arc<LauncherState>>,
    action: String,
    id: Option<String>,
    value: Option<f64>,
    theme: Option<Value>,
    image: Option<String>,
    css: Option<String>,
    accent: Option<String>,
    color_key: Option<String>,
    color: Option<String>,
    home_title: Option<String>,
) -> Result<Library, String> {
    let (library, refresh) = with_library(&state, move |directory| {
        let mut library = load_library(directory)?;
        let manifest = directory.join("library.json");
        if action == "import" {
            let asset = import_asset(
                theme.ok_or("缺少皮肤主题。")?,
                image.ok_or("缺少皮肤背景图。")?,
                css.unwrap_or_default(),
            )?;
            let source_id = asset.theme["id"].as_str().ok_or("皮肤主题标识无效。")?;
            for theme in library
                .themes
                .iter()
                .filter(|theme| theme.source_id.as_deref() == Some(source_id))
            {
                let path = directory.join(format!("{}.json", theme.id));
                if read_json::<Asset>(&path, MAX_ASSET_BYTES)?.as_ref() == Some(&asset) {
                    library.imported_id = Some(theme.id.clone());
                    return Ok((library, false));
                }
            }
            let id = Uuid::new_v4().to_string();
            let path = directory.join(format!("{id}.json"));
            library.themes.push(Theme {
                id: id.clone(),
                source_id: Some(source_id.into()),
                name: asset.theme["name"]
                    .as_str()
                    .ok_or("皮肤主题名称无效。")?
                    .into(),
                home_title: None,
                builtin: false,
                background_opacity: None,
                overlay_opacity: None,
                composer_opacity: None,
                accent: None,
                color_overrides: BTreeMap::new(),
                default_background_opacity: theme_background_opacity(&asset.theme),
            });
            // Publish the immutable asset before committing any reference to it.
            save_json(&path, &asset, MAX_ASSET_BYTES)?;
            if let Err(error) = save_json(&manifest, &library, MAX_LIBRARY_BYTES) {
                remove_asset(&path);
                return Err(error);
            }
            library.imported_id = Some(id);
            return Ok((library, false));
        }
        let mut refresh = matches!(action.as_str(), "apply" | "pause");
        if action == "pause" {
            library.enabled = false;
        } else {
            let id = id.ok_or("请先选择皮肤。")?;
            let index = library
                .themes
                .iter()
                .position(|theme| theme.id == id)
                .ok_or("未找到皮肤。")?;
            match action.as_str() {
                "apply" => {
                    library.selected_id = id;
                    library.enabled = true;
                }
                "home-title" => {
                    let title = match home_title.as_deref().map(str::trim) {
                        None | Some("") => None,
                        title => Some(theme_text(title, 80)
                            .ok_or("首页标题须为 80 个字以内的单行文本。")?
                            .to_owned()),
                    };
                    let theme = &mut library.themes[index];
                    refresh = library.enabled && library.selected_id == id && theme.home_title != title;
                    theme.home_title = title;
                }
                "background-opacity" | "overlay-opacity" | "composer-opacity" => {
                    if !valid_opacity(value) {
                        return Err("不透明度须在 0% 至 100% 之间。".into());
                    }
                    let theme = &mut library.themes[index];
                    let opacity = if action == "background-opacity" {
                        &mut theme.background_opacity
                    } else if action == "overlay-opacity" {
                        &mut theme.overlay_opacity
                    } else {
                        &mut theme.composer_opacity
                    };
                    refresh = library.enabled && library.selected_id == id && *opacity != value;
                    *opacity = value;
                }
                "accent" => {
                    let accent = normalize_custom_color(accent)?;
                    refresh = library.enabled
                        && library.selected_id == id
                        && library.themes[index].accent != accent;
                    library.themes[index].accent = accent;
                }
                "color" => {
                    let key = color_key
                        .filter(|key| key != "accent" && COLOR_KEYS.contains(&key.as_str()))
                        .ok_or("不支持此皮肤颜色。")?;
                    let color = normalize_custom_color(color)?;
                    let overrides = &mut library.themes[index].color_overrides;
                    refresh = library.enabled
                        && library.selected_id == id
                        && overrides.get(&key) != color.as_ref();
                    if let Some(value) = color {
                        overrides.insert(key, value);
                    } else {
                        overrides.remove(&key);
                    }
                }
                "reset-colors" => {
                    let theme = &mut library.themes[index];
                    refresh = library.enabled
                        && library.selected_id == id
                        && (theme.accent.is_some() || !theme.color_overrides.is_empty());
                    theme.accent = None;
                    theme.color_overrides.clear();
                }
                "remove" => {
                    if library.themes[index].builtin
                        || (library.enabled && library.selected_id == id)
                    {
                        return Err("内置皮肤或正在使用的皮肤无法删除。".into());
                    }
                    if library.selected_id == id {
                        library.selected_id = BUILTIN_ID.into();
                    }
                    library.themes.remove(index);
                    // Remove the reference first so the injector never sees a missing selection.
                    save_json(&manifest, &library, MAX_LIBRARY_BYTES)?;
                    remove_asset(&directory.join(format!("{id}.json")));
                    return Ok((library, false));
                }
                _ => return Err("不支持此皮肤操作。".into()),
            }
        }
        save_json(&manifest, &library, MAX_LIBRARY_BYTES)?;
        Ok((library, refresh))
    })
    .await?;
    if refresh {
        // A saved skin is picked up by the injector when a Codex window reconnects.
        let state = Arc::clone(state.inner());
        let _ = tauri::async_runtime::spawn_blocking(move || {
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            let _ = crate::send_injector_control_request(&state, "sync-dream-skin", None);
            #[cfg(target_os = "windows")]
            let _ = crate::write_windows_control(&state, "sync-dream-skin");
        })
        .await;
    }
    Ok(library)
}
