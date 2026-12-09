use super::{
    asset_directory, load_library, normalize_theme, open_media, read_json, read_legacy_asset,
    remove_asset, save_json, source::Source, theme_background_opacity, validate_video,
    with_skin_store, Asset, ImageKind, Library, Theme, VideoFormat, MAX_ASSET_METADATA_BYTES,
    MAX_CSS_BYTES, MAX_IMAGE_BYTES, MAX_LIBRARY_BYTES, MAX_THEME_BYTES,
};
use crate::LauncherState;
use base64::{engine::general_purpose::STANDARD, read::DecoderReader};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::{AppHandle, State, Webview};
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

const STAGING_DIRECTORY: &str = ".incoming";
const PACKAGE_FILE: &str = "theme.zip";
const ART_FILE: &str = "artwork.tmp";
const MAX_PACKAGE_BYTES: u64 = 32 * 1024 * 1024;
const MAX_ART_CHUNK: usize = 128 * 1024;

#[derive(Clone, Copy)]
enum ImportKind {
    Image(ImageKind),
    Video(VideoFormat),
    Package,
}

impl ImportKind {
    fn from_path(path: &Path) -> Result<Self, String> {
        let extension = path.extension().and_then(|ext| ext.to_str()).unwrap_or("");
        match extension.to_ascii_lowercase().as_str() {
            "jpg" | "jpeg" => Ok(Self::Image(ImageKind::Jpeg)),
            "png" => Ok(Self::Image(ImageKind::Png)),
            "webp" => Ok(Self::Image(ImageKind::Webp)),
            "mp4" => Ok(Self::Video(VideoFormat::Mp4)),
            "webm" => Ok(Self::Video(VideoFormat::Webm)),
            "zip" => Ok(Self::Package),
            _ => Err("请选择 JPG、PNG、WebP、MP4、WebM 或主题 ZIP。".into()),
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Image(_) => "image",
            Self::Video(_) => "video",
            Self::Package => "package",
        }
    }

    fn filename(self) -> &'static str {
        match self {
            Self::Image(kind) => kind.filename(),
            Self::Video(format) => format.filename(),
            Self::Package => PACKAGE_FILE,
        }
    }

    fn mime(self) -> &'static str {
        match self {
            Self::Image(kind) => kind.mime(),
            Self::Video(VideoFormat::Mp4) => "video/mp4",
            Self::Video(VideoFormat::Webm) => "video/webm",
            Self::Package => "application/zip",
        }
    }

    fn limit(self) -> u64 {
        match self {
            Self::Image(_) => MAX_IMAGE_BYTES as u64,
            Self::Video(_) => u64::MAX,
            Self::Package => MAX_PACKAGE_BYTES,
        }
    }
}

#[derive(Serialize)]
pub(crate) struct PreparedImport {
    id: String,
    name: String,
    kind: &'static str,
    url: String,
}

pub(super) struct StagedImport {
    id: String,
    kind: ImportKind,
    source: Source,
}

fn private_file(path: &Path, append: bool) -> io::Result<File> {
    let mut options = OpenOptions::new();
    if append {
        options.create(true).append(true);
    } else {
        options.create_new(true).write(true);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

fn clear_staging(path: &Path) -> Result<(), String> {
    match fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

pub(crate) fn discard_interrupted_import(data_directory: &Path) {
    remove_asset(
        &data_directory.join("dream-skin").join(STAGING_DIRECTORY),
        true,
    );
}

fn verify_image(path: &Path, kind: ImageKind) -> Result<(u32, u32), String> {
    let (mut file, size) = open_media(path, MAX_IMAGE_BYTES as u64)?;
    kind.dimensions(&mut file, size)
        .filter(|&(width, height)| {
            (1..=16_384).contains(&width)
                && (1..=16_384).contains(&height)
                && u64::from(width) * u64::from(height) <= 50_000_000
        })
        .ok_or_else(|| "背景图格式或尺寸不受支持。".into())
}

fn copy_original(from: &Path, to: &Path, kind: ImportKind) -> Result<(), String> {
    let (file, length) = open_media(from, kind.limit())?;
    let mut destination = private_file(to, false).map_err(|error| error.to_string())?;
    // Bound the copy by the size at selection time, including when the source is growing.
    let copied = io::copy(&mut file.take(length.saturating_add(1)), &mut destination)
        .map_err(|error| error.to_string())?;
    if copied != length {
        return Err("复制时原文件大小发生变化，请重新导入。".into());
    }
    destination.sync_all().map_err(|error| error.to_string())?;
    drop(destination);
    match kind {
        ImportKind::Image(image) => {
            verify_image(to, image)?;
        }
        ImportKind::Video(format) => {
            let (mut file, length) = open_media(to, u64::MAX)?;
            validate_video(&mut file, length, format)?;
        }
        ImportKind::Package => {}
    }
    Ok(())
}

async fn stage_import(
    state: &LauncherState,
    name: String,
    kind: ImportKind,
    prepare: impl FnOnce(&Path) -> Result<(), String> + Send + 'static,
) -> Result<PreparedImport, String> {
    with_skin_store(state, move |directory, staging| {
        let stage = directory.join(STAGING_DIRECTORY);
        *staging = None;
        clear_staging(&stage)?;
        fs::create_dir_all(directory).map_err(|error| error.to_string())?;
        fs::create_dir(&stage).map_err(|error| error.to_string())?;

        let path = stage.join(kind.filename());
        let id = Uuid::new_v4().to_string();
        let result = prepare(&path).and_then(|()| Source::start(path, kind.mime(), &id));
        match result {
            Ok(source) => {
                let prepared = PreparedImport {
                    id: id.clone(),
                    name,
                    kind: kind.name(),
                    url: source.url().into(),
                };
                *staging = Some(StagedImport { id, kind, source });
                Ok(prepared)
            }
            Err(error) => {
                remove_asset(&stage, true);
                Err(error)
            }
        }
    })
    .await
}

async fn stage_local_file(state: &LauncherState, path: PathBuf) -> Result<PreparedImport, String> {
    let kind = ImportKind::from_path(&path)?;
    let name = path
        .file_name()
        .ok_or("无法读取文件名。")?
        .to_string_lossy()
        .into_owned();
    stage_import(state, name, kind, move |target| {
        copy_original(&path, target, kind)
    })
    .await
}

pub(crate) async fn stage_community_package(
    state: &LauncherState,
    package: Vec<u8>,
) -> Result<PreparedImport, String> {
    stage_import(
        state,
        PACKAGE_FILE.into(),
        ImportKind::Package,
        move |path| {
            let mut file = private_file(path, false).map_err(|error| error.to_string())?;
            file.write_all(&package).map_err(|error| error.to_string())
        },
    )
    .await
}

#[tauri::command]
pub(crate) async fn dream_skin_prepare_import(
    app: AppHandle,
    webview: Webview,
    state: State<'_, Arc<LauncherState>>,
    drop_id: Option<String>,
) -> Result<Option<PreparedImport>, String> {
    if webview.label() != "main" {
        return Err("只能从皮肤页导入文件。".into());
    }
    let path = if let Some(id) = drop_id {
        super::drop::take_dropped_file(&id)?
    } else {
        let picker = app
            .dialog()
            .file()
            .set_title("导入皮肤")
            .add_filter(
                "图片、视频或主题 ZIP",
                &["jpg", "jpeg", "png", "webp", "mp4", "webm", "zip"],
            )
            .set_parent(&webview.window());
        let selected = tauri::async_runtime::spawn_blocking(move || picker.blocking_pick_file())
            .await
            .map_err(|error| error.to_string())?;
        let Some(selected) = selected else {
            return Ok(None);
        };
        selected.into_path().map_err(|error| error.to_string())?
    };
    stage_local_file(&state, path).await.map(Some)
}

#[tauri::command]
pub(crate) async fn dream_skin_import_art_chunk(
    state: State<'_, Arc<LauncherState>>,
    id: String,
    offset: u64,
    bytes: Vec<u8>,
) -> Result<(), String> {
    if bytes.is_empty()
        || bytes.len() > MAX_ART_CHUNK
        || offset.saturating_add(bytes.len() as u64) > MAX_IMAGE_BYTES as u64
    {
        return Err("背景图分块大小或偏移不正确。".into());
    }
    with_skin_store(&state, move |directory, staging| {
        let upload = staging
            .as_ref()
            .filter(|upload| upload.id == id)
            .ok_or("皮肤导入已失效，请重试。")?;
        if matches!(upload.kind, ImportKind::Image(_)) {
            return Err("原始图片已保存。".into());
        }
        let path = directory.join(STAGING_DIRECTORY).join(ART_FILE);
        let mut file = private_file(&path, true).map_err(|error| error.to_string())?;
        if file.metadata().map_err(|error| error.to_string())?.len() != offset {
            return Err("背景图分块偏移不正确。".into());
        }
        file.write_all(&bytes).map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub(crate) async fn dream_skin_cancel_import(
    state: State<'_, Arc<LauncherState>>,
    id: String,
) -> Result<(), String> {
    with_skin_store(&state, move |directory, staging| {
        if staging.as_ref().is_some_and(|upload| upload.id == id) {
            *staging = None;
            clear_staging(&directory.join(STAGING_DIRECTORY))?;
        }
        Ok(())
    })
    .await
}

fn finish_import(
    stage: &Path,
    directory: &Path,
    id: String,
    kind: ImportKind,
    theme: Value,
    css: String,
) -> Result<Library, String> {
    if theme["schemaVersion"] != 1 || theme.to_string().len() > MAX_THEME_BYTES {
        return Err("皮肤主题版本无效或超过允许的大小。".into());
    }
    if css.len() > MAX_CSS_BYTES {
        return Err("皮肤 CSS 超过允许的大小。".into());
    }
    let image = ImageKind::from_theme(&theme)?;
    let target = stage.join(image.filename());
    let video = match kind {
        ImportKind::Image(original) if image.filename() == original.filename() => None,
        ImportKind::Image(_) => return Err("背景图格式与皮肤主题不一致。".into()),
        ImportKind::Video(format) if matches!(image, ImageKind::Jpeg) => Some(format),
        ImportKind::Video(_) => return Err("动态壁纸须包含 JPG 封面。".into()),
        ImportKind::Package => {
            fs::remove_file(stage.join(PACKAGE_FILE)).map_err(|error| error.to_string())?;
            None
        }
    };
    let dimensions = if matches!(kind, ImportKind::Image(_)) {
        verify_image(&target, image)?
    } else {
        let artwork = stage.join(ART_FILE);
        let dimensions = verify_image(&artwork, image)?;
        OpenOptions::new()
            .write(true)
            .open(&artwork)
            .and_then(|file| file.sync_all())
            .and_then(|()| fs::rename(&artwork, target))
            .map_err(|error| error.to_string())?;
        dimensions
    };
    let theme = normalize_theme(theme, dimensions)?;
    publish_import(stage, directory, id, &Asset { theme, css, video })
}

#[tauri::command]
pub(crate) async fn dream_skin_commit_import(
    state: State<'_, Arc<LauncherState>>,
    id: String,
    theme: Value,
    css: String,
) -> Result<Library, String> {
    with_skin_store(&state, move |directory, staging| {
        let StagedImport { id, kind, source } = staging
            .take_if(|upload| upload.id == id)
            .ok_or("皮肤导入已失效，请重试。")?;
        drop(source);
        let stage = directory.join(STAGING_DIRECTORY);
        let result = finish_import(&stage, directory, id, kind, theme, css);
        // A successful publish has already renamed the staging directory.
        remove_asset(&stage, true);
        result
    })
    .await
}

fn same_bytes(mut first: impl Read, mut second: impl Read) -> Result<bool, String> {
    let mut left = [0; 16 * 1024];
    let mut right = [0; 16 * 1024];
    loop {
        let left_size = (&mut first)
            .take(left.len() as u64)
            .read(&mut left)
            .map_err(|error| error.to_string())?;
        if left_size == 0 {
            return second
                .read(&mut right[..1])
                .map(|count| count == 0)
                .map_err(|error| error.to_string());
        }
        let result = second.read_exact(&mut right[..left_size]);
        match result {
            Ok(()) if left[..left_size] == right[..left_size] => {}
            Ok(()) => return Ok(false),
            Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => return Ok(false),
            Err(error) => return Err(error.to_string()),
        }
    }
}

fn same_theme_config(mut existing: Value, mut incoming: Value) -> bool {
    // Import-time image analysis is derived from the same image, and old assets may lack it.
    for theme in [&mut existing, &mut incoming] {
        if let Some(theme) = theme.as_object_mut() {
            theme.remove("artAnalysis");
        }
    }
    existing == incoming
}

fn matching_asset(directory: &Path, id: &str, stage: &Path, asset: &Asset) -> Result<bool, String> {
    let kind = ImageKind::from_theme(&asset.theme)?;
    let incoming_image = stage.join(kind.filename());
    if let Some(path) = asset_directory(directory, id)? {
        let Some(existing) =
            read_json::<Asset>(&path.join("theme.json"), MAX_ASSET_METADATA_BYTES)?
        else {
            return Ok(false);
        };
        if existing.video != asset.video
            || existing.css != asset.css
            || !same_theme_config(existing.theme, asset.theme.clone())
        {
            return Ok(false);
        }
        let image = open_media(&path.join(kind.filename()), MAX_IMAGE_BYTES as u64)?.0;
        let incoming = File::open(incoming_image).map_err(|error| error.to_string())?;
        if !same_bytes(incoming, image)? {
            return Ok(false);
        }
        return if let Some(video) = asset.video {
            let existing = open_media(&path.join(video.filename()), u64::MAX)?.0;
            let incoming =
                File::open(stage.join(video.filename())).map_err(|error| error.to_string())?;
            same_bytes(incoming, existing)
        } else {
            Ok(true)
        };
    }
    let Some(existing) = read_legacy_asset(directory, id)? else {
        return Ok(false);
    };
    if existing.video.is_some()
        || asset.video.is_some()
        || existing.css != asset.css
        || !same_theme_config(existing.theme, asset.theme.clone())
    {
        return Ok(false);
    }
    let incoming = File::open(incoming_image).map_err(|error| error.to_string())?;
    same_bytes(
        incoming,
        DecoderReader::new(existing.image.as_bytes(), &STANDARD),
    )
}

fn publish_import(
    stage: &Path,
    directory: &Path,
    id: String,
    asset: &Asset,
) -> Result<Library, String> {
    let mut library = load_library(directory)?;
    let source_id = asset.theme["id"].as_str().ok_or("皮肤主题标识无效。")?;
    for theme in library
        .themes
        .iter()
        .filter(|theme| theme.source_id.as_deref() == Some(source_id))
    {
        if matching_asset(directory, &theme.id, stage, asset)? {
            library.imported_id = Some(theme.id.clone());
            return Ok(library);
        }
    }
    let new_theme = Theme {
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
        composer_default: None,
        message_opacity: None,
        message_blur: None,
        overlay_blur: None,
        composer_blur: None,
        accent: None,
        color_overrides: BTreeMap::new(),
        default_background_opacity: theme_background_opacity(&asset.theme),
    };
    save_json(&stage.join("theme.json"), asset, MAX_ASSET_METADATA_BYTES)?;
    let asset_path = directory.join(&id);
    // Publish the immutable asset before committing any reference to it.
    fs::rename(stage, &asset_path).map_err(|error| error.to_string())?;
    library.themes.push(new_theme);
    if library.selected_id.is_none() {
        library.selected_id = Some(id.clone());
    }
    if let Err(error) = save_json(&directory.join("library.json"), &library, MAX_LIBRARY_BYTES) {
        remove_asset(&asset_path, true);
        return Err(error);
    }
    library.imported_id = Some(id);
    Ok(library)
}
