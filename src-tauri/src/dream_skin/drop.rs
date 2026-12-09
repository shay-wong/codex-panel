use serde_json::{json, Value};
use std::{path::PathBuf, sync::Mutex};
use tauri::{DragDropEvent, Emitter, EventTarget, Webview};
use uuid::Uuid;

static PENDING_DROP: Mutex<Option<(String, PathBuf)>> = Mutex::new(None);

fn file_drag_payload(webview: &Webview, event: &DragDropEvent) -> Option<Value> {
    if webview.label() != "main" {
        return None;
    }
    let (phase, position, paths) = match event {
        DragDropEvent::Enter { paths, position } => ("enter", position, Some(paths)),
        DragDropEvent::Over { position } => ("over", position, None),
        DragDropEvent::Drop { paths, position } => ("drop", position, Some(paths)),
        DragDropEvent::Leave => return Some(json!({ "phase": "leave" })),
        _ => return None,
    };
    // Wry reports AppKit points and GTK widget coordinates as logical units.
    // WebView2 reports physical client pixels in a DPI-aware window.
    #[cfg(target_os = "windows")]
    let position = position.to_logical::<f64>(webview.window().scale_factor().ok()?);
    #[cfg(not(target_os = "windows"))]
    let position = position.to_logical::<f64>(1.0);
    #[cfg(target_os = "macos")]
    let position = {
        // The DOM viewport starts inside the Cocoa safe area.
        let (top, left, _, _) = crate::dream_skin_site::safe_area_insets(webview).ok()?;
        tauri::LogicalPosition::new(position.x - left, position.y - top)
    };
    let mut payload = json!({ "phase": phase, "x": position.x, "y": position.y });
    if let Some(paths) = paths {
        payload["count"] = json!(paths.len());
    }
    if let DragDropEvent::Drop { paths, .. } = event {
        let mut pending = PENDING_DROP.lock().ok()?;
        *pending = match paths.as_slice() {
            [path] if path.is_absolute() => {
                let id = Uuid::new_v4().to_string();
                payload["id"] = json!(id);
                Some((id, path.clone()))
            }
            _ => None,
        };
    }
    Some(payload)
}

pub(crate) fn emit_file_drag(webview: &Webview, event: &DragDropEvent) {
    if let Some(payload) = file_drag_payload(webview, event) {
        let _ = webview.emit_to(
            EventTarget::webview(webview.label()),
            "dream-skin-file-drag",
            payload,
        );
    }
}

pub(super) fn take_dropped_file(id: &str) -> Result<PathBuf, String> {
    let mut pending = PENDING_DROP.lock().map_err(|_| "无法读取拖入的文件。")?;
    pending
        .take_if(|(token, _)| token == id)
        .map(|(_, path)| path)
        .ok_or_else(|| "拖入的文件已失效，请重新拖入。".into())
}
