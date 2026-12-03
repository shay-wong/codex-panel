(() => {
  // WebKit 的自定义协议请求可能一直挂起；使用 Tauri 原生消息通道并保留鉴权与回调。
  const invokeKey = __INVOKE_KEY__;
  Object.defineProperty(window.__TAURI_INTERNALS__, 'postMessage', {
    value(message) {
      window.ipc.postMessage(JSON.stringify({
        ...message,
        options: { ...message.options, customProtocolIpcBlocked: true },
        __TAURI_INVOKE_KEY__: invokeKey,
      }, (_key, value) => {
        // 沿用 Tauri 的载荷转换，文件字节、Map 和 Channel 不能变成空对象。
        if (value instanceof Map) return Object.fromEntries(value);
        if (value instanceof Uint8Array) return Array.from(value);
        if (value instanceof ArrayBuffer) return Array.from(new Uint8Array(value));
        if (value && typeof value === 'object' && '__TAURI_TO_IPC_KEY__' in value) {
          return value.__TAURI_TO_IPC_KEY__();
        }
        return value;
      }));
    },
  });
})();
