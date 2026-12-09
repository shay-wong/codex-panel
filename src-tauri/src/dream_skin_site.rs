use serde::Deserialize;
use tauri::{
    async_runtime::{self, Mutex},
    webview::{DownloadEvent, NewWindowResponse},
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Rect, State, Url,
    Webview, WebviewBuilder, WebviewUrl,
};

use crate::{dream_skin_community::valid_version_id, open_with_system};

const SITE_WEBVIEW: &str = "dream-skin-site";
const DREAM_SKIN_SITE: &str = "dreamskin.cc";
const DREAM_SKIN_API: &str = "api.dreamskin.cc";

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub(super) enum SitePage {
    Gallery,
    Studio,
}

impl SitePage {
    fn url(self) -> Url {
        match self {
            Self::Gallery => "https://dreamskin.cc/gallery",
            Self::Studio => "https://dreamskin.cc/studio",
        }
        .parse()
        .expect("Dream Skin page URLs are valid")
    }
}

#[derive(Default)]
pub(super) struct SiteState {
    page: Mutex<Option<SitePage>>,
}

#[derive(Deserialize)]
pub(super) struct SiteBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl SiteBounds {
    fn within(self, source: &Webview) -> Result<Rect, String> {
        if ![self.x, self.y, self.width, self.height]
            .into_iter()
            .all(f64::is_finite)
            || self.width <= 0.0
            || self.height <= 0.0
        {
            return Err("Dream Skin 网页区域无效".to_string());
        }

        let window = source.window();
        let scale = window.scale_factor().map_err(|error| error.to_string())?;
        #[cfg(target_os = "macos")]
        let viewport = source.bounds().map_err(|error| error.to_string())?;
        #[cfg(not(target_os = "macos"))]
        let viewport = Rect {
            position: LogicalPosition::new(0.0, 0.0).into(),
            size: window
                .inner_size()
                .map_err(|error| error.to_string())?
                .into(),
        };
        let offset = viewport.position.to_logical::<f64>(scale);
        let size = viewport.size.to_logical::<f64>(scale);
        #[cfg(target_os = "macos")]
        let (offset, size) = {
            // WebKit lays out the launcher DOM within the safe area. Child
            // WebView bounds are relative to the full Cocoa parent view.
            let (top, left, bottom, right) = safe_area_insets(source)?;
            (
                LogicalPosition::new(offset.x + left, offset.y + top),
                LogicalSize::new(size.width - left - right, size.height - top - bottom),
            )
        };
        let x = self.x.max(0.0);
        let y = self.y.max(0.0);
        let width = (self.x + self.width).min(size.width) - x;
        let height = (self.y + self.height).min(size.height) - y;
        if width <= 0.0 || height <= 0.0 {
            return Err("Dream Skin 网页区域超出启动器窗口".to_string());
        }

        Ok(Rect {
            position: LogicalPosition::new(offset.x + x, offset.y + y).into(),
            size: LogicalSize::new(width, height).into(),
        })
    }
}

#[cfg(target_os = "macos")]
pub(super) fn safe_area_insets(source: &Webview) -> Result<(f64, f64, f64, f64), String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    source
        .with_webview(move |webview| {
            // The WKWebView is an NSView and stays alive during this main-thread callback.
            let view = unsafe { &*webview.inner().cast::<objc2_app_kit::NSView>() };
            let insets = view.safeAreaInsets();
            let _ = sender.send((insets.top, insets.left, insets.bottom, insets.right));
        })
        .map_err(|error| error.to_string())?;
    receiver.recv().map_err(|error| error.to_string())
}

fn is_https(url: &Url) -> bool {
    url.scheme() == "https" && url.username().is_empty() && url.password().is_none()
}

fn community_version(url: &Url) -> Option<&str> {
    if url.scheme() != "dreamskin"
        || url.host_str() != Some("apply")
        || !url.path().is_empty()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.fragment().is_some()
    {
        return None;
    }

    let version = url.query()?.strip_prefix("version=")?;
    valid_version_id(version).then_some(version)
}

fn emit_community_link(app: &AppHandle, url: &Url) -> bool {
    let Some(version) = community_version(url) else {
        return false;
    };
    let _ = app.emit_to(
        EventTarget::webview("main"),
        "dream-skin-community-link",
        version,
    );
    true
}

fn allow_site_navigation(url: &Url) -> bool {
    // Studio isolates its preview document in an iframe with a srcdoc.
    if matches!(url.as_str(), "about:blank" | "about:srcdoc") {
        return true;
    }
    if url.scheme() == "blob" {
        return url.origin().ascii_serialization() == "https://dreamskin.cc";
    }
    if !is_https(url) || url.port().is_some() {
        return false;
    }

    match url.host_str() {
        Some(DREAM_SKIN_SITE | "accounts.google.com" | "github.com") => true,
        Some(DREAM_SKIN_API) => {
            url.path().starts_with("/v1/auth/oauth/")
                || url
                    .path()
                    .strip_prefix("/v1/themes/")
                    .and_then(|path| path.strip_suffix("/download"))
                    .is_some_and(valid_version_id)
        }
        _ => false,
    }
}

fn site_webview(app: &AppHandle, page: SitePage) -> WebviewBuilder<tauri::Wry> {
    let navigation_app = app.clone();
    let popup_app = app.clone();
    WebviewBuilder::new(SITE_WEBVIEW, WebviewUrl::External(page.url()))
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            emit_community_link(&navigation_app, url);
            allow_site_navigation(url)
        })
        .on_new_window(move |url, _| {
            if !emit_community_link(&popup_app, &url) && is_https(&url) {
                async_runtime::spawn_blocking(move || {
                    let _ = open_with_system(url.as_str());
                });
            }
            NewWindowResponse::Deny
        })
        .on_download(|webview, event| match event {
            DownloadEvent::Requested { url, destination } => {
                let origin = url.origin().ascii_serialization();
                if !matches!(
                    origin.as_str(),
                    "https://dreamskin.cc" | "https://api.dreamskin.cc"
                ) {
                    return false;
                }
                let Ok(downloads) = webview.path().download_dir() else {
                    return false;
                };
                destination.is_absolute() && destination.parent() == Some(downloads.as_path())
            }
            _ => true,
        })
}

#[tauri::command]
pub(super) async fn show_dream_skin_site(
    source: Webview,
    state: State<'_, SiteState>,
    page: SitePage,
    bounds: SiteBounds,
) -> Result<(), String> {
    if source.label() != "main" {
        return Err("仅启动器窗口可以打开 Dream Skin".to_string());
    }

    let mut current_page = state.page.lock().await;
    let window = source.window();
    let bounds = bounds.within(&source)?;
    let app = source.app_handle();
    if let Some(webview) = app.get_webview(SITE_WEBVIEW) {
        webview
            .set_bounds(bounds)
            .map_err(|error| error.to_string())?;
        if *current_page != Some(page) {
            webview
                .navigate(page.url())
                .map_err(|error| error.to_string())?;
        }
    } else {
        window
            .add_child(site_webview(app, page), bounds.position, bounds.size)
            .map_err(|error| error.to_string())?;
    }
    *current_page = Some(page);
    Ok(())
}

#[tauri::command]
pub(super) async fn hide_dream_skin_site(
    source: Webview,
    state: State<'_, SiteState>,
) -> Result<(), String> {
    if source.label() != "main" {
        return Err("仅启动器窗口可以关闭 Dream Skin".to_string());
    }

    let mut current_page = state.page.lock().await;
    if let Some(webview) = source.app_handle().get_webview(SITE_WEBVIEW) {
        webview.close().map_err(|error| error.to_string())?;
    }
    *current_page = None;
    Ok(())
}
