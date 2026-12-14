// 保留原生页面执行的 JavaScript；主机协议及调度由 Rust 负责。
(async () => {
      let sequence = 0;
      const call = async (method, params) => {
        const requestId = `${__JSON_requestId__}-${sequence++}`;
        const reply = await window.__codexPanelInjection__?.requestNativeAppServer?.(
          __JSON_hostId__, { id: requestId, method, params }, __JSON_timeoutMs__,
        );
        // 只有宿主未提供原生服务才使用原有通道，避免重复创建会话。
        return reply ?? fetchRequest(requestId, method, params);
      };
      const fetchRequest = (requestId, method, params) => new Promise((resolve) => {
        const bridge = window.electronBridge;
        if (!bridge || typeof bridge.sendMessageFromView !== "function") {
          resolve({ ok: false, error: "Codex App Server bridge is unavailable" });
          return;
        }
        let settled = false;
        const observed = { responses: 0, matchingId: 0, matchingHost: 0 };
        let sent = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeout);
          window.removeEventListener("message", onMessage, true);
          resolve({ ...result, diagnostic: { ...observed, sent, documentReadyState: document.readyState } });
        };
        const onMessage = (event) => {
          const message = event.data;
          if (message?.type === "fetch-response") {
            observed.responses++;
            if (message.requestId === requestId) observed.matchingId++;
          }
          if (
            !message
            || typeof message !== "object"
            || message.type !== "fetch-response"
            || message.requestId !== requestId
          ) return;
          event.stopImmediatePropagation();
          if (!Number.isInteger(message.status) || message.status < 200 || message.status >= 300) {
            finish({
              ok: false,
              error: "Codex App Server request returned HTTP " + message.status,
            });
            return;
          }
          let result;
          try {
            result = JSON.parse(message.bodyJsonString || "null");
          } catch {
            finish({ ok: false, error: "Codex App Server request returned invalid JSON" });
            return;
          }
          if (result?.error) {
            finish({
              ok: false,
              error: result.error.message || "Codex App Server request failed",
              rpcError: result.error,
            });
            return;
          }
          finish({ ok: true, result: result?.result ?? result });
        };
        const timeout = window.setTimeout(
          () => finish({ ok: false, error: "Codex App Server request timed out", failure: "timeout" }),
          __JSON_timeoutMs__,
        );
        window.addEventListener("message", onMessage, true);
        Promise.resolve(bridge.sendMessageFromView({
          type: "fetch",
          requestId,
          method: "POST",
          url: `vscode://codex/${method}`,
          body: JSON.stringify(params),
          source: "panel_thread_create",
        })).then(() => { sent = true; }).catch((error) => {
          finish({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      });
      const method = __JSON_method__, params = __JSON_params__;
      // Panel 自己发送的 RPC 也复用会话目录规则，避免绕过原生发送入口适配。
      const prepared = await window.__codexPanelProviderUltrafastV1__?.prepareCatalog?.(
        __JSON_hostId__, method, params, async (method, params) => {
          const response = await call(method, params);
          if (!response.ok) throw new Error(response.error);
          return response.result;
        },
      );
      return call(method, prepared ?? params);
    })()
