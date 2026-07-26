import { RUNTIME_CONFIG } from "../config/runtime-config.js";

export class WebPushAdapter {
  constructor({
    enabled = RUNTIME_CONFIG.webPushEnabled,
    navigator: navigatorValue = globalThis.navigator,
    window: windowValue = globalThis.window,
  } = {}) {
    this.enabled = enabled;
    this.navigator = navigatorValue;
    this.window = windowValue;
  }

  capability() {
    return {
      enabled: this.enabled,
      supported: Boolean(
        this.navigator
        && this.window
        && "serviceWorker" in this.navigator
        && "PushManager" in this.window,
      ),
      configured: false,
      status: this.enabled ? "missing-server-configuration" : "disabled",
    };
  }

  async subscribe() {
    if (!this.enabled) {
      throw new Error("背景 Web Push 尚未啟用");
    }
    throw new Error("尚未設定 VAPID 與 Push Edge Function");
  }
}
