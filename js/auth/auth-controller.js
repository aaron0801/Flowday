import { RUNTIME_CONFIG } from "../config/runtime-config.js";
import { canonicalRouteHash, isKnownHash } from "../route-definitions.js";
import { createSupabaseBrowserClient } from "./supabase-client.js";

function initialState() {
  return {
    status: "initializing",
    session: null,
    user: null,
    lastVerifiedAt: null,
    error: null,
    offlineEligible: false,
  };
}

function publicAuthError(error) {
  const message = String(error?.message ?? "");
  if (/cancel|denied|access_denied/i.test(message)) {
    return {
      title: "Google 登入已取消",
      message: "資料沒有變更；需要同步時可再次登入。",
      code: "oauth-cancelled",
    };
  }
  if (/redirect|callback|code verifier/i.test(message)) {
    return {
      title: "Google 登入返回位置不一致",
      message: "登入安全驗證沒有在同一台裝置完成，請從 Flowday 重新開始登入。",
      code: "redirect-mismatch",
    };
  }
  if (/network|fetch|offline/i.test(message)) {
    return {
      title: "目前無法連上登入服務",
      message: "確認網路後重試；若這台裝置已有資料，可以選擇離線進入。",
      code: "network",
    };
  }
  return {
    title: "Google 登入無法完成",
    message: "資料沒有被刪除。請稍後重試，或到系統與診斷查看狀態。",
    code: "provider",
  };
}

function callbackCode(location = globalThis.location) {
  if (!location) return null;
  const parameters = new URLSearchParams(location.search);
  return parameters.get("code");
}

function callbackError(location = globalThis.location) {
  if (!location) return null;
  const parameters = new URLSearchParams(location.search);
  const code = parameters.get("error_code") || parameters.get("error");
  if (!code) {
    return parameters.get("flowday_auth") === "callback" && !parameters.get("code")
      ? publicAuthError(new Error("callback response missing authorization code"))
      : null;
  }
  const description = parameters.get("error_description") || "";
  return publicAuthError(new Error(`${code}: ${description}`));
}

function isCallbackRequest(location = globalThis.location) {
  if (!location) return false;
  const parameters = new URLSearchParams(location.search);
  return Boolean(
    parameters.get("code")
    || parameters.get("error")
    || parameters.get("error_code")
    || parameters.get("flowday_auth") === "callback"
  );
}

function safeReturnRoute(value) {
  const route = String(value ?? "").trim();
  if (!route.startsWith("#/") || route === "#/auth/callback") return "#/";
  const canonicalRoute = canonicalRouteHash(route);
  return isKnownHash(canonicalRoute) ? canonicalRoute : "#/";
}

function redirectUrl(config = RUNTIME_CONFIG, location = globalThis.location) {
  const url = new URL(config.publicAppUrl ?? config.basePath, location?.origin);
  if (config.name === "staging") {
    if (url.protocol !== "https:" || url.hostname !== "aaron0801.github.io") {
      throw new Error("Staging OAuth redirect must use the configured HTTPS origin");
    }
    if (url.pathname !== "/Flowday-Staging/") {
      throw new Error("Staging OAuth redirect must preserve the app base path");
    }
  }
  url.searchParams.set("flowday_auth", "callback");
  url.hash = "/auth/callback";
  return url.toString();
}

export class AuthController {
  constructor({
    config = RUNTIME_CONFIG,
    clientFactory = createSupabaseBrowserClient,
    cacheInspector = async () => false,
    location = globalThis.location,
    history = globalThis.history,
    online = () => globalThis.navigator?.onLine !== false,
    returnRouteStorage = globalThis.sessionStorage,
  } = {}) {
    this.config = config;
    this.clientFactory = clientFactory;
    this.cacheInspector = cacheInspector;
    this.location = location;
    this.history = history;
    this.online = online;
    this.returnRouteStorage = returnRouteStorage;
    this.client = null;
    this.unsubscribe = null;
    this.listeners = new Set();
    this.state = initialState();
  }

  notify() {
    const snapshot = this.getState();
    this.listeners.forEach((listener) => listener(snapshot));
  }

  setState(update) {
    this.state = { ...this.state, ...update };
    this.notify();
  }

  getState() {
    return structuredClone(this.state);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async initialize() {
    const offlineEligible = await this.cacheInspector();
    const callbackRequest = isCallbackRequest(this.location);
    if (!this.config.supabase.enabled) {
      this.setState({
        status: "disabled",
        offlineEligible,
        error: null,
      });
      return this.getState();
    }
    if (!this.online()) {
      this.setState({
        status: offlineEligible ? "offline-available" : "offline-unavailable",
        offlineEligible,
        error: isCallbackRequest(this.location)
          ? {
              title: "Google 登入返回仍需要網路",
              message: "驗證碼與原本頁面仍保留；恢復網路後重新開啟 Flowday 即可繼續。",
              code: "callback-offline",
            }
          : null,
      });
      return this.getState();
    }
    try {
      this.client = await this.clientFactory({ config: this.config });
      const callbackFailure = callbackError(this.location);
      if (callbackFailure) {
        this.cleanCallbackUrl();
        this.setState({
          status: "error",
          error: callbackFailure,
          offlineEligible,
        });
        return this.getState();
      }
      const code = callbackCode(this.location);
      if (code) {
        const { data, error } = await this.client.auth.exchangeCodeForSession(code);
        if (error) throw error;
        this.cleanCallbackUrl();
        this.setSession(data.session);
      } else {
        const { data, error } = await this.client.auth.getSession();
        if (error) throw error;
        this.setSession(data.session);
      }
      const { data: subscription } = this.client.auth.onAuthStateChange((_event, session) => {
        this.setSession(session);
      });
      this.unsubscribe = () => subscription?.subscription?.unsubscribe?.();
      return this.getState();
    } catch (error) {
      const friendly = publicAuthError(error);
      // 網路中斷時保留一次性 code，讓同一台裝置恢復網路後可繼續。
      // 其餘 callback 失敗已無法安全重用，應清除暫時 route，避免 App
      // 下一次啟動把 #/auth/callback 誤判為一般失效頁面。
      if (callbackRequest && friendly.code !== "network") this.cleanCallbackUrl();
      this.setState({
        status: offlineEligible ? "offline-available" : "error",
        error: friendly,
        offlineEligible,
      });
      return this.getState();
    }
  }

  setSession(session) {
    const user = session?.user ?? null;
    this.setState({
      status: session ? "authenticated" : "signed-out",
      session: session ?? null,
      user,
      lastVerifiedAt: session ? new Date().toISOString() : this.state.lastVerifiedAt,
      error: user && !user.email
        ? {
            title: "Google 帳號沒有提供 Email",
            message: "Flowday 無法確認測試帳號，請改用已提供 Email 的 Google 帳號。",
            code: "missing-email",
          }
        : null,
    });
  }

  readReturnRoute({ consume = false } = {}) {
    const key = `${this.config.appId}:auth-return-route`;
    let stored = "";
    try {
      stored = this.returnRouteStorage?.getItem?.(key) ?? "";
      if (consume) this.returnRouteStorage?.removeItem?.(key);
    } catch {
      stored = "";
    }
    return safeReturnRoute(stored);
  }

  cleanCallbackUrl() {
    if (!this.history || !this.location) return;
    const clean = new URL(this.location.href);
    clean.searchParams.delete("code");
    clean.searchParams.delete("flowday_auth");
    clean.searchParams.delete("error");
    clean.searchParams.delete("error_code");
    clean.searchParams.delete("error_description");
    const route = this.readReturnRoute({ consume: true });
    this.history.replaceState(this.history.state, "", `${clean.pathname}${clean.search}${route}`);
  }

  async signInWithGoogle(returnRoute = "#/") {
    if (!this.client) this.client = await this.clientFactory({ config: this.config });
    try {
      this.returnRouteStorage?.setItem?.(
        `${this.config.appId}:auth-return-route`,
        safeReturnRoute(returnRoute),
      );
    } catch {
      // 無法使用 sessionStorage 時安全回首頁，不阻斷 OAuth。
    }
    const { data, error } = await this.client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectUrl(this.config, this.location),
        skipBrowserRedirect: false,
      },
    });
    if (error) {
      const friendly = publicAuthError(error);
      this.setState({ status: "error", error: friendly });
      return { ok: false, error: friendly };
    }
    return { ok: true, data };
  }

  async refresh() {
    if (!this.client) return { ok: false, error: "not-initialized" };
    try {
      const { data, error } = await this.client.auth.refreshSession();
      if (error) throw error;
      this.setSession(data.session);
      return { ok: true, session: data.session };
    } catch (error) {
      const friendly = publicAuthError(error);
      this.setState({ status: "expired", session: null, user: null, error: friendly });
      return { ok: false, error: friendly };
    }
  }

  async signOut() {
    if (!this.client) return true;
    const { error } = await this.client.auth.signOut({ scope: "local" });
    if (error) {
      this.setState({ error: publicAuthError(error) });
      return false;
    }
    this.setSession(null);
    return true;
  }

  destroy() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}

export {
  callbackCode,
  callbackError,
  isCallbackRequest,
  publicAuthError,
  redirectUrl,
  safeReturnRoute,
};
