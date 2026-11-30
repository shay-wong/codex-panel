use super::{adapters::StartupEntry, cdp};
use crate::ApiError;
use base64::Engine;
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tokio::{sync::broadcast, task::JoinHandle, time};
use url::Url;

const STARTUP_WINDOW: Duration = Duration::from_secs(8);
const COMMAND_TIMEOUT: Duration = Duration::from_millis(750);

pub(super) async fn intercept_tcp(
    client: reqwest::Client,
    port: u16,
    entry: StartupEntry,
) -> Result<(), ApiError> {
    struct Browser(cdp::Connection);
    impl Drop for Browser {
        fn drop(&mut self) {
            self.0.close();
        }
    }

    let endpoint = format!("http://127.0.0.1:{port}/json/version");
    let browser = time::timeout(STARTUP_WINDOW, async {
        loop {
            if let Ok(response) = client
                .get(&endpoint)
                .send()
                .await
                .and_then(|value| value.error_for_status())
            {
                let version: Value = response.json().await?;
                let url = version["webSocketDebuggerUrl"].as_str().ok_or_else(|| {
                    ApiError::new(502, "CDP_STARTUP", "Missing Codex browser WebSocket URL")
                })?;
                return cdp::Connection::browser_websocket(url, port).await;
            }
            time::sleep(Duration::from_millis(25)).await;
        }
    })
    .await
    .map_err(|_| ApiError::new(504, "CDP_STARTUP", "Timed out waiting for Codex browser"))??;
    let browser = Browser(browser);
    let events = arm(&browser.0).await?;
    intercept(&browser.0, entry, events).await
}

pub(super) async fn intercept_browser(
    browser: &cdp::Connection,
    entry: StartupEntry,
) -> Result<JoinHandle<()>, ApiError> {
    let events = arm(browser).await?;
    let browser = browser.clone();
    Ok(tokio::spawn(async move {
        if let Err(error) = intercept(&browser, entry, events).await {
            eprintln!("Panel startup interception: {}", error.message);
        }
    }))
}

async fn set_auto_attach(browser: &cdp::Connection, enable: bool) -> Result<(), ApiError> {
    let mut params = json!({
        "autoAttach": enable,
        "waitForDebuggerOnStart": false,
        "flatten": true
    });
    if enable {
        params["filter"] = json!([{"type":"page"},{"exclude":true}]);
    }
    browser
        .send_timeout("Target.setAutoAttach", params, COMMAND_TIMEOUT)
        .await?;
    Ok(())
}

async fn arm(browser: &cdp::Connection) -> Result<broadcast::Receiver<Value>, ApiError> {
    let events = browser.events();
    if let Err(error) = set_auto_attach(browser, true).await {
        let _ = set_auto_attach(browser, false).await;
        return Err(error);
    }
    Ok(events)
}

async fn intercept(
    browser: &cdp::Connection,
    entry: StartupEntry,
    events: broadcast::Receiver<Value>,
) -> Result<(), ApiError> {
    let _ = time::timeout(
        STARTUP_WINDOW,
        serve_entry(browser, Arc::new(entry), events),
    )
    .await;
    set_auto_attach(browser, false).await
}

async fn serve_entry(
    browser: &cdp::Connection,
    entry: Arc<StartupEntry>,
    mut events: broadcast::Receiver<Value>,
) {
    let patterns = json!({
        "patterns": [{
            "urlPattern": format!("app://*{}", entry.url_path),
            "resourceType": "Script",
            "requestStage": "Response"
        }]
    });
    let mut sessions = HashMap::<String, String>::new();
    while let Ok(event) = events.recv().await {
        let params = &event["params"];
        match event["method"].as_str() {
            Some("Target.attachedToTarget") if browser.owns_event(&event) => {
                let Some(id) = params["sessionId"].as_str() else {
                    continue;
                };
                let target = &params["targetInfo"];
                let Some(target_id) = target["targetId"].as_str() else {
                    continue;
                };
                let url = target["url"].as_str().unwrap_or_default();
                if target["type"] == "page"
                    && (url.is_empty() || url == "about:blank" || cdp::is_main_target(target))
                    && !sessions.values().any(|seen| seen == target_id)
                {
                    sessions.insert(id.to_owned(), target_id.to_owned());
                    let _ = browser
                        .session(id)
                        .send_timeout("Fetch.enable", patterns.clone(), COMMAND_TIMEOUT)
                        .await;
                }
            }
            Some("Target.detachedFromTarget") if browser.owns_event(&event) => {
                if let Some(id) = params["sessionId"].as_str() {
                    sessions.remove(id);
                }
            }
            Some("Fetch.requestPaused") => {
                let Some(id) = event["sessionId"]
                    .as_str()
                    .filter(|id| sessions.contains_key(*id))
                else {
                    continue;
                };
                let page = browser.session(id);
                match rewrite_response(&page, &entry, params).await {
                    Ok(true) => break,
                    Ok(false) => {}
                    Err(error) => eprintln!("Panel startup response: {}", error.message),
                }
                let _ = page
                    .send_timeout(
                        "Fetch.continueRequest",
                        json!({"requestId":params["requestId"]}),
                        COMMAND_TIMEOUT,
                    )
                    .await;
            }
            Some("Inspector.detached") if browser.is_closed() => break,
            _ => {}
        }
    }
}

async fn rewrite_response(
    page: &cdp::Connection,
    entry: &Arc<StartupEntry>,
    request: &Value,
) -> Result<bool, ApiError> {
    let url = request["request"]["url"]
        .as_str()
        .and_then(|value| Url::parse(value).ok());
    let Some(url) = url.filter(|url| {
        url.scheme() == "app" && url.host().is_some() && url.path() == entry.url_path
    }) else {
        return Ok(false);
    };
    if request["responseStatusCode"] != 200 || request["resourceType"] != "Script" {
        return Ok(false);
    }

    let tree = page
        .send_timeout("Page.getFrameTree", json!({}), COMMAND_TIMEOUT)
        .await?;
    let frame = &tree["frameTree"]["frame"];
    let frame_url = frame["url"]
        .as_str()
        .and_then(|value| Url::parse(value).ok());
    if !frame["id"].is_string()
        || frame["id"] != request["frameId"]
        || !frame_url.is_some_and(|frame_url| {
            frame_url.scheme() == "app"
                && frame_url.host() == url.host()
                && frame_url.port() == url.port()
        })
        || !cdp::is_main_target(&json!({"type":"page","url":frame["url"]}))
    {
        return Ok(false);
    }

    let entry = entry.clone();
    let body = time::timeout(
        COMMAND_TIMEOUT,
        tokio::task::spawn_blocking(move || {
            entry
                .rewrite(&url)
                .map(|source| base64::engine::general_purpose::STANDARD.encode(source))
        }),
    )
    .await
    .map_err(|_| {
        ApiError::new(
            504,
            "CDP_STARTUP",
            "Timed out rewriting Codex startup response",
        )
    })?
    .map_err(|error| ApiError::new(502, "CDP_STARTUP", error.to_string()))??;
    let headers: Vec<_> = request["responseHeaders"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|header| {
            !matches!(
                header["name"]
                    .as_str()
                    .unwrap_or_default()
                    .to_ascii_lowercase()
                    .as_str(),
                "content-length" | "content-encoding"
            )
        })
        .collect();
    page.send_timeout(
        "Fetch.fulfillRequest",
        json!({"requestId":request["requestId"],"responseCode":200,"responseHeaders":headers,"body":body}),
        COMMAND_TIMEOUT,
    )
    .await?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufStream, DuplexStream};

    async fn send(peer: &mut BufStream<DuplexStream>, message: Value) {
        let mut message = message.to_string().into_bytes();
        message.push(0);
        peer.write_all(&message).await.unwrap();
        peer.flush().await.unwrap();
    }

    async fn command(
        peer: &mut BufStream<DuplexStream>,
        method: &str,
        session: Option<&str>,
        result: Value,
    ) -> Value {
        let mut bytes = Vec::new();
        time::timeout(Duration::from_secs(2), peer.read_until(0, &mut bytes))
            .await
            .expect("startup CDP command")
            .unwrap();
        assert_eq!(bytes.pop(), Some(0));
        let request: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(request["method"], method);
        assert_eq!(request["sessionId"].as_str(), session);
        send(peer, json!({"id":request["id"],"result":result})).await;
        request["params"].clone()
    }

    #[tokio::test]
    async fn startup_intercepts_cached_entry_before_application_loads() {
        let (client, server) = tokio::io::duplex(4096);
        let (read, write) = tokio::io::split(client);
        let browser = cdp::Connection::pipe(read, write);
        let entry = StartupEntry {
            url_path: "/assets/main.js".into(),
            source: "globalThis.startupAdapter=true;".into(),
            main_source: "const table={};function load(id){return table[id]}load.m=table;export{load as __webpack_require__};".into(),
        };

        let server = tokio::spawn(async move {
            let mut peer = BufStream::new(server);
            let armed = command(&mut peer, "Target.setAutoAttach", None, json!({})).await;
            assert_eq!(armed["waitForDebuggerOnStart"], false);
            send(&mut peer, json!({
                "method":"Target.attachedToTarget",
                "params":{"sessionId":"main","targetInfo":{"targetId":"startup-page","type":"page","url":"app://-/index.html"}}
            })).await;

            let patterns = command(&mut peer, "Fetch.enable", Some("main"), json!({})).await;
            assert_eq!(
                patterns["patterns"][0]["urlPattern"],
                "app://*/assets/main.js"
            );
            send(
                &mut peer,
                json!({
                    "method":"Fetch.requestPaused","sessionId":"main",
                    "params":{
                        "requestId":"startup-script","frameId":"main-frame","resourceType":"Script",
                        "request":{"url":"app://-/assets/main.js"},"responseStatusCode":200,
                        "responseHeaders":[{"name":"Content-Length","value":"100"}]
                    }
                }),
            )
            .await;
            command(
                &mut peer,
                "Page.getFrameTree",
                Some("main"),
                json!({
                    "frameTree":{"frame":{"id":"main-frame","url":"app://-/index.html"}}
                }),
            )
            .await;
            let response =
                command(&mut peer, "Fetch.fulfillRequest", Some("main"), json!({})).await;
            assert_eq!(response["requestId"], "startup-script");
            assert_eq!(response["responseHeaders"], json!([]));
            let body = base64::engine::general_purpose::STANDARD
                .decode(response["body"].as_str().unwrap())
                .unwrap();
            let body = String::from_utf8(body).unwrap();
            assert!(body.starts_with("globalThis.startupAdapter=true;"));
            assert!(body.contains("wrapFactories"));

            let disarmed = command(&mut peer, "Target.setAutoAttach", None, json!({})).await;
            assert_eq!(disarmed["autoAttach"], false);
            assert!(disarmed.get("filter").is_none());
        });
        intercept_browser(&browser, entry)
            .await
            .unwrap()
            .await
            .unwrap();
        server.await.unwrap();
        browser.close();
    }
}
