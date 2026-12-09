pub(super) mod drop;
pub(super) mod import;
mod source;

use crate::LauncherState;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{self, BufReader, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::{http, Manager, State, UriSchemeContext, UriSchemeResponder, Wry};
use uuid::Uuid;

const BUILTIN_ID: &str = "preset-gothic-void-crusade";
const BUILTIN_THEME: &str = include_str!("../../inject/dream-skin/theme.json");
const BUILTIN_IMAGE: &[u8] = include_bytes!("../../inject/dream-skin/background.jpg");
const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;
const MAX_THEME_BYTES: usize = 1024 * 1024;
const MAX_CSS_BYTES: usize = 256 * 1024;
const MAX_ASSET_METADATA_BYTES: usize = MAX_THEME_BYTES + 6 * MAX_CSS_BYTES + 1024;
const MAX_LEGACY_ASSET_BYTES: usize =
    (30usize * 1024 * 1024).div_ceil(3) * 4 + MAX_ASSET_METADATA_BYTES + 4;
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
static LIBRARY_LOCK: Mutex<Option<import::StagedImport>> = Mutex::new(None);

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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    composer_default: Option<ComposerDefault>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    message_opacity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    message_blur: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    overlay_blur: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    composer_blur: Option<f64>,
    #[serde(default)]
    accent: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    color_overrides: BTreeMap<String, String>,
    #[serde(default = "default_background_opacity")]
    default_background_opacity: u8,
}

#[derive(Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct ComposerDefault {
    background_opacity: Option<f64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Library {
    selected_id: Option<String>,
    enabled: bool,
    themes: Vec<Theme>,
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    imported_id: Option<String>,
}

#[derive(Deserialize, PartialEq, Serialize)]
struct Asset {
    theme: Value,
    css: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    video: Option<VideoFormat>,
}

#[derive(Deserialize)]
struct LegacyAsset {
    theme: Value,
    image: String,
    css: String,
    video: Option<serde::de::IgnoredAny>,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum VideoFormat {
    Mp4,
    Webm,
}

impl VideoFormat {
    fn filename(self) -> &'static str {
        match self {
            Self::Mp4 => "wallpaper.mp4",
            Self::Webm => "wallpaper.webm",
        }
    }
}

fn local_id(id: &str) -> bool {
    id.len() == 36 && Uuid::parse_str(id).is_ok_and(|uuid| uuid.to_string() == id)
}

fn valid_opacity(value: Option<f64>) -> bool {
    value.is_none_or(|value| (0.0..=100.0).contains(&value))
}

fn valid_blur(value: Option<f64>) -> bool {
    value.is_none_or(|value| (0.0..=24.0).contains(&value))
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
    alpha.map_or_else(default_background_opacity, |value| {
        (value * 100.0).round() as u8
    })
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

fn read_legacy_asset(directory: &Path, id: &str) -> Result<Option<LegacyAsset>, String> {
    let path = directory.join(format!("{id}.json"));
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_file() && meta.len() <= MAX_LEGACY_ASSET_BYTES as u64 => {}
        Ok(_) => return Err("皮肤文件无效或超过允许的大小。".into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    }
    let file = File::open(path).map_err(|error| error.to_string())?;
    serde_json::from_reader(BufReader::new(file.take(MAX_LEGACY_ASSET_BYTES as u64)))
        .map(Some)
        .map_err(|error| format!("皮肤文件无法读取：{error}"))
}

fn asset_directory(directory: &Path, id: &str) -> Result<Option<PathBuf>, String> {
    let path = directory.join(id);
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_dir() => Ok(Some(path)),
        Ok(_) => Err("皮肤目录无效。".into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

fn open_media(path: &Path, maximum: u64) -> Result<(File, u64), String> {
    let meta = fs::symlink_metadata(path).map_err(|error| error.to_string())?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > maximum {
        return Err("皮肤文件无效或超过允许的大小。".into());
    }
    let file = File::open(path).map_err(|error| error.to_string())?;
    Ok((file, meta.len()))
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

fn remove_asset(path: &Path, directory: bool) {
    let result = if directory {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };
    if let Err(error) = result {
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
            selected_id: Some(BUILTIN_ID.into()),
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
                composer_default: None,
                message_opacity: None,
                message_blur: None,
                overlay_blur: None,
                composer_blur: None,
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
            || !valid_opacity(theme.message_opacity)
            || !valid_blur(theme.message_blur)
            || !valid_blur(theme.overlay_blur)
            || !valid_blur(theme.composer_blur)
            || theme
                .composer_default
                .as_ref()
                .is_some_and(|default| !valid_opacity(default.background_opacity))
            || theme.default_background_opacity > 100
        {
            return Err("皮肤库记录无效。".into());
        }
    }
    match library.selected_id.as_deref() {
        Some(id) if ids.contains(id) => {}
        None if ids.is_empty() && !library.enabled => {}
        _ => return Err("皮肤库的当前选择无效。".into()),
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

    fn filename(self) -> &'static str {
        match self {
            Self::Jpeg => "background.jpg",
            Self::Png => "background.png",
            Self::Webp => "background.webp",
        }
    }

    fn dimensions(self, file: &mut File, length: u64) -> Option<(u32, u32)> {
        file.rewind().ok()?;
        let mut file = BufReader::new(file);
        match self {
            Self::Jpeg => jpeg_dimensions(&mut file),
            Self::Png => {
                if read_header::<16>(&mut file)? != *b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" {
                    return None;
                }
                let width = u32::from_be_bytes(read_header(&mut file)?);
                let height = u32::from_be_bytes(read_header(&mut file)?);
                Some((width, height))
            }
            Self::Webp => webp_dimensions(&mut file, length),
        }
    }
}

fn read_header<const N: usize>(reader: &mut impl Read) -> Option<[u8; N]> {
    let mut bytes = [0; N];
    reader.read_exact(&mut bytes).ok()?;
    Some(bytes)
}

fn jpeg_dimensions(file: &mut (impl Read + Seek)) -> Option<(u32, u32)> {
    if read_header::<2>(file)? != *b"\xff\xd8" {
        return None;
    }
    loop {
        if read_header::<1>(file)? != [0xff] {
            return None;
        }
        let [mut marker] = read_header(file)?;
        while marker == 0xff {
            [marker] = read_header(file)?;
        }
        match marker {
            0xd9 | 0xda => return None,
            0x01 | 0xd0..=0xd8 => {}
            _ => {
                let size = u16::from_be_bytes(read_header(file)?).checked_sub(2)?;
                if matches!(marker, 0xc0..=0xcf) && !matches!(marker, 0xc4 | 0xc8 | 0xcc) {
                    if size < 5 {
                        return None;
                    }
                    let [_, h1, h2, w1, w2] = read_header(file)?;
                    let height = u16::from_be_bytes([h1, h2]);
                    let width = u16::from_be_bytes([w1, w2]);
                    return Some((u32::from(width), u32::from(height)));
                }
                file.seek(SeekFrom::Current(i64::from(size))).ok()?;
            }
        }
    }
}

fn webp_dimensions(file: &mut (impl Read + Seek), length: u64) -> Option<(u32, u32)> {
    if read_header::<4>(file)? != *b"RIFF" {
        return None;
    }
    let size = u32::from_le_bytes(read_header(file)?);
    let mut remaining = (u64::from(size) + 8).min(length).checked_sub(12)?;
    if read_header::<4>(file)? != *b"WEBP" {
        return None;
    }
    while remaining >= 8 {
        let tag = read_header::<4>(file)?;
        let size = u32::from_le_bytes(read_header(file)?);
        remaining = remaining.checked_sub(u64::from(size) + 8)?;
        match &tag {
            b"VP8X" if size >= 10 => {
                let chunk = read_header::<10>(file)?;
                let dimension =
                    |i: usize| 1 + u32::from_le_bytes([chunk[i], chunk[i + 1], chunk[i + 2], 0]);
                return Some((dimension(4), dimension(7)));
            }
            b"VP8L" if size >= 5 => {
                if read_header::<1>(file)? != [0x2f] {
                    return None;
                }
                let bits = u32::from_le_bytes(read_header(file)?);
                return Some((1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)));
            }
            b"VP8 " if size >= 10 => {
                let [_, _, _, sign1, sign2, sign3, w1, w2, h1, h2] = read_header(file)?;
                if [sign1, sign2, sign3] != *b"\x9d\x01\x2a" {
                    return None;
                }
                let width = u16::from_le_bytes([w1, w2]) & 0x3fff;
                let height = u16::from_le_bytes([h1, h2]) & 0x3fff;
                return Some((u32::from(width), u32::from(height)));
            }
            _ => {
                let padding = size % 2;
                remaining = remaining.checked_sub(u64::from(padding))?;
                file.seek(SeekFrom::Current(i64::from(size) + i64::from(padding)))
                    .ok()?;
            }
        }
    }
    None
}

fn mp4_header(file: &mut File, length: u64) -> Option<()> {
    let mut offset = 0;
    let mut file = BufReader::new(file);
    while length - offset >= 8 {
        let size = u32::from_be_bytes(read_header(&mut file)?);
        let tag = read_header::<4>(&mut file)?;
        let (size, header_size) = if size == 1 {
            (u64::from_be_bytes(read_header(&mut file)?), 16)
        } else {
            (u64::from(size), 8)
        };
        if !(header_size..=length - offset).contains(&size) {
            return None;
        }
        if tag == *b"ftyp" {
            return (size >= header_size + 8 && size % 4 == 0).then_some(());
        }
        if !matches!(&tag, b"free" | b"skip") {
            return None;
        }
        offset += size;
        file.seek_relative(i64::try_from(size - header_size).ok()?)
            .ok()?;
    }
    None
}

fn ebml_element(bytes: &[u8]) -> Option<(&[u8], &[u8], &[u8])> {
    // The leading set bit encodes the width of an EBML ID or size.
    let id_width = bytes.first()?.leading_zeros() as usize + 1;
    let (id, rest) = bytes.split_at_checked(id_width)?;
    let size_width = rest.first()?.leading_zeros() as usize + 1;
    if id_width > 4 || size_width > 8 {
        return None;
    }
    let (size_bytes, rest) = rest.split_at_checked(size_width)?;
    let mut size = u64::from(size_bytes[0]) & (0xffu64 >> size_width);
    for &byte in &size_bytes[1..] {
        size = (size << 8) | u64::from(byte);
    }
    let (body, rest) = rest.split_at_checked(usize::try_from(size).ok()?)?;
    Some((id, body, rest))
}

fn webm_header(bytes: &[u8]) -> bool {
    let Some((b"\x1a\x45\xdf\xa3", mut header, segment)) = ebml_element(bytes) else {
        return false;
    };
    if header.len() > 4096 || !segment.starts_with(b"\x18\x53\x80\x67") {
        return false;
    }
    while let Some((id, body, rest)) = ebml_element(header) {
        if id == b"\x42\x82" {
            return body == b"webm";
        }
        header = rest;
    }
    false
}

fn validate_video(file: &mut File, length: u64, format: VideoFormat) -> Result<(), String> {
    file.rewind().map_err(|error| error.to_string())?;
    let valid = match format {
        VideoFormat::Mp4 => mp4_header(file, length).is_some(),
        VideoFormat::Webm => {
            let mut header = [0; 4096 + 16];
            let size = length.min(header.len() as u64) as usize;
            file.read_exact(&mut header[..size])
                .map_err(|error| error.to_string())?;
            webm_header(&header[..size])
        }
    };
    if !valid {
        return Err("动态壁纸的文件内容须与 MP4 或 WebM 格式一致。".into());
    }
    Ok(())
}

fn image_profile((width, height): (u32, u32)) -> Value {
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
    json!({
        "width": width, "height": height, "ratio": ratio, "aspect": aspect,
        "wide": ratio >= 1.75, "taskMode": if ratio >= 2.25 { "banner" } else { "ambient" },
    })
}

fn art_analysis(source: &Value, (width, height): (u32, u32)) -> Option<Value> {
    let size = (
        u32::try_from(source["width"].as_u64()?).ok()?,
        u32::try_from(source["height"].as_u64()?).ok()?,
    );
    // The decoded JPEG can reflect EXIF orientation.
    if size != (width, height) && size != (height, width) {
        return None;
    }
    let unit = |key: &str| {
        source[key]
            .as_f64()
            .filter(|value| (0.0..=1.0).contains(value))
    };
    let brightness = unit("brightness")?;
    let safe_area = source["safeArea"].as_str()?;
    if !matches!(safe_area, "left" | "right" | "center") {
        return None;
    }
    let mut analysis = image_profile(size);
    analysis["brightness"] = json!(brightness);
    analysis["shell"] = json!(if brightness >= 0.58 { "light" } else { "dark" });
    analysis["safeArea"] = json!(safe_area);
    analysis["focusX"] = json!(unit("focusX")?);
    analysis["focusY"] = json!(unit("focusY")?);
    analysis["accentRgb"] = if source["accentRgb"].is_null() {
        Value::Null
    } else {
        let channel = |key: &str| {
            source["accentRgb"][key]
                .as_f64()
                .filter(|value| (0.0..=255.0).contains(value))
        };
        json!({ "r": channel("r")?, "g": channel("g")?, "b": channel("b")? })
    };
    Some(analysis)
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
    let mut theme = json!({
        "schemaVersion": 1, "id": id, "name": name, "image": source["image"],
        "artMetadata": image_profile(dimensions),
    });
    if let Some(analysis) = art_analysis(&source["artAnalysis"], dimensions) {
        theme["artAnalysis"] = analysis;
    }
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

async fn with_skin_store<T: Send + 'static>(
    state: &LauncherState,
    operation: impl FnOnce(&Path, &mut Option<import::StagedImport>) -> Result<T, String>
        + Send
        + 'static,
) -> Result<T, String> {
    let directory = state.data_directory.join("dream-skin");
    tauri::async_runtime::spawn_blocking(move || {
        let mut store = LIBRARY_LOCK.lock().map_err(|_| "无法访问皮肤库。")?;
        operation(&directory, &mut store)
    })
    .await
    .map_err(|error| error.to_string())?
}

async fn with_library<T: Send + 'static>(
    state: &LauncherState,
    operation: impl FnOnce(&Path) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    with_skin_store(state, move |directory, _| operation(directory)).await
}

#[tauri::command]
pub(super) async fn dream_skin_state(
    state: State<'_, Arc<LauncherState>>,
) -> Result<Library, String> {
    with_library(&state, load_library).await
}

pub(super) fn dream_skin_preview(
    context: UriSchemeContext<'_, Wry>,
    request: http::Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    fn error(status: http::StatusCode) -> http::Response<Vec<u8>> {
        http::Response::builder()
            .status(status)
            .body(Vec::new())
            .unwrap()
    }
    let uri = request.uri();
    let id = uri.path().strip_prefix('/').unwrap_or_default();
    if context.webview_label() != "main" || request.method() != http::Method::GET {
        responder.respond(error(http::StatusCode::FORBIDDEN));
        return;
    }
    if uri.host() != Some("localhost")
        || uri.query().is_some()
        || (id != BUILTIN_ID && !local_id(id))
    {
        responder.respond(error(http::StatusCode::NOT_FOUND));
        return;
    }
    let handle = context.app_handle();
    let (Some(webview), Some(state)) = (
        handle.get_webview("main"),
        handle.try_state::<Arc<LauncherState>>(),
    ) else {
        responder.respond(error(http::StatusCode::NOT_FOUND));
        return;
    };
    let state = Arc::clone(state.inner());
    let id = id.to_owned();
    tauri::async_runtime::spawn(async move {
        let local = webview.url().is_ok_and(|url| {
            if cfg!(target_os = "windows") {
                url.scheme() == "http" && url.host_str() == Some("tauri.localhost")
            } else {
                url.scheme() == "tauri" && url.host_str() == Some("localhost")
            }
        });
        if !local {
            responder.respond(error(http::StatusCode::FORBIDDEN));
            return;
        }
        let origin = request.headers().get(http::header::ORIGIN);
        if origin.is_some_and(|origin| {
            origin != "null" && origin != "tauri://localhost" && origin != "http://tauri.localhost"
        }) {
            responder.respond(error(http::StatusCode::FORBIDDEN));
            return;
        }
        match with_library(&state, move |directory| preview(directory, &id)).await {
            Ok((kind, bytes)) => responder.respond(
                http::Response::builder()
                    .header(http::header::CONTENT_TYPE, kind.mime())
                    .header(http::header::X_CONTENT_TYPE_OPTIONS, "nosniff")
                    .body(bytes)
                    .unwrap(),
            ),
            Err(_) => responder.respond(error(http::StatusCode::NOT_FOUND)),
        }
    });
}

fn preview(directory: &Path, id: &str) -> Result<(ImageKind, Vec<u8>), String> {
    if id == BUILTIN_ID {
        return Ok((ImageKind::Jpeg, BUILTIN_IMAGE.to_vec()));
    }
    if !load_library(directory)?
        .themes
        .iter()
        .any(|theme| theme.id == id)
    {
        return Err("未找到皮肤。".into());
    }
    if let Some(path) = asset_directory(directory, id)? {
        let asset: Asset = read_json(&path.join("theme.json"), MAX_ASSET_METADATA_BYTES)?
            .ok_or("皮肤文件缺失。")?;
        let kind = ImageKind::from_theme(&asset.theme)?;
        let (file, size) = open_media(&path.join(kind.filename()), MAX_IMAGE_BYTES as u64)?;
        let mut bytes = Vec::with_capacity(size as usize);
        file.take(size)
            .read_to_end(&mut bytes)
            .map_err(|error| error.to_string())?;
        if bytes.len() as u64 != size {
            return Err("皮肤文件无法完整读取。".into());
        }
        return Ok((kind, bytes));
    }
    let asset = read_legacy_asset(directory, id)?.ok_or("皮肤文件缺失。")?;
    let kind = ImageKind::from_theme(&asset.theme)?;
    let bytes = STANDARD
        .decode(asset.image)
        .map_err(|_| "无法读取背景图内容。")?;
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err("背景图最大支持 10 MiB。".into());
    }
    Ok((kind, bytes))
}

#[tauri::command]
pub(super) async fn dream_skin_action(
    state: State<'_, Arc<LauncherState>>,
    action: String,
    id: Option<String>,
    value: Option<f64>,
    accent: Option<String>,
    color_key: Option<String>,
    color: Option<String>,
    home_title: Option<String>,
) -> Result<Library, String> {
    let (library, refresh) = with_library(&state, move |directory| {
        let mut library = load_library(directory)?;
        let manifest = directory.join("library.json");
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
            let is_selected = library.selected_id.as_deref() == Some(id.as_str());
            let is_active = library.enabled && is_selected;
            match action.as_str() {
                "apply" => {
                    library.selected_id = Some(id);
                    library.enabled = true;
                }
                "home-title" => {
                    let title = match home_title.as_deref().map(str::trim) {
                        None | Some("") => None,
                        title => Some(
                            theme_text(title, 80)
                                .ok_or("首页标题须为 80 个字以内的单行文本。")?
                                .to_owned(),
                        ),
                    };
                    let theme = &mut library.themes[index];
                    refresh = is_active && theme.home_title != title;
                    theme.home_title = title;
                }
                "background-opacity" | "overlay-opacity" | "composer-opacity"
                | "message-opacity" => {
                    if !valid_opacity(value) {
                        return Err("不透明度须在 0% 至 100% 之间。".into());
                    }
                    let theme = &mut library.themes[index];
                    let changed = match action.as_str() {
                        "background-opacity" => {
                            let changed = theme.background_opacity != value;
                            if changed
                                && theme.composer_opacity.is_none()
                                && theme.composer_default.is_none()
                            {
                                // Keep the input's previous background default, including the skin's own styling.
                                theme.composer_default = Some(ComposerDefault {
                                    background_opacity: theme.background_opacity,
                                });
                            }
                            theme.background_opacity = value;
                            changed
                        }
                        "overlay-opacity" => {
                            let changed = theme.overlay_opacity != value;
                            theme.overlay_opacity = value;
                            changed
                        }
                        "message-opacity" => {
                            let changed = theme.message_opacity != value;
                            theme.message_opacity = value;
                            changed
                        }
                        _ => {
                            let mut changed = theme.composer_opacity != value;
                            if value.is_none() {
                                let default = Some(ComposerDefault {
                                    background_opacity: theme.background_opacity,
                                });
                                changed |= theme.composer_default != default;
                                theme.composer_default = default;
                            }
                            theme.composer_opacity = value;
                            changed
                        }
                    };
                    refresh = is_active && changed;
                }
                "message-blur" | "overlay-blur" | "composer-blur" => {
                    if !valid_blur(value) {
                        return Err("模糊须在 0 至 24 px 之间。".into());
                    }
                    let theme = &mut library.themes[index];
                    let blur = match action.as_str() {
                        "message-blur" => &mut theme.message_blur,
                        "overlay-blur" => &mut theme.overlay_blur,
                        _ => &mut theme.composer_blur,
                    };
                    refresh = is_active && *blur != value;
                    *blur = value;
                }
                "accent" => {
                    let accent = normalize_custom_color(accent)?;
                    refresh = is_active && library.themes[index].accent != accent;
                    library.themes[index].accent = accent;
                }
                "color" => {
                    let key = color_key
                        .filter(|key| key != "accent" && COLOR_KEYS.contains(&key.as_str()))
                        .ok_or("不支持此皮肤颜色。")?;
                    let color = normalize_custom_color(color)?;
                    let overrides = &mut library.themes[index].color_overrides;
                    refresh = is_active && overrides.get(&key) != color.as_ref();
                    if let Some(value) = color {
                        overrides.insert(key, value);
                    } else {
                        overrides.remove(&key);
                    }
                }
                "reset-colors" => {
                    let theme = &mut library.themes[index];
                    refresh =
                        is_active && (theme.accent.is_some() || !theme.color_overrides.is_empty());
                    theme.accent = None;
                    theme.color_overrides.clear();
                }
                "remove" => {
                    let removed = library.themes.remove(index);
                    if is_selected {
                        refresh = is_active;
                        library.enabled = false;
                        library.selected_id = library
                            .themes
                            .iter()
                            .find(|theme| theme.builtin)
                            .or_else(|| library.themes.last())
                            .map(|theme| theme.id.clone());
                    }
                    // Remove the reference first so the injector never sees a missing selection.
                    save_json(&manifest, &library, MAX_LIBRARY_BYTES)?;
                    if !removed.builtin {
                        remove_asset(&directory.join(&id), true);
                        remove_asset(&directory.join(format!("{id}.json")), false);
                    }
                    return Ok((library, refresh));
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
