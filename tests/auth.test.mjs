import test from "node:test";
import assert from "node:assert/strict";
import {
  AuthController,
  callbackCode,
  callbackError,
  isCallbackRequest,
  publicAuthError,
  redirectUrl,
  safeReturnRoute,
} from "../js/auth/auth-controller.js";
import { ENVIRONMENTS } from "../js/config/environments.js";
import {
  __resetSupabaseClientForTests,
  createSupabaseBrowserClient,
  supabaseAuthStorageKey,
} from "../js/auth/supabase-client.js";

function fakeLocation(value = "https://aaron0801.github.io/Flowday-Staging/#/") {
  const url = new URL(value);
  return {
    origin: url.origin,
    href: url.href,
    pathname: url.pathname,
    search: url.search,
  };
}

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

test("Google OAuth redirect 固定回 Staging base path 且使用 callback 標記", () => {
  const value = redirectUrl(ENVIRONMENTS.staging, fakeLocation());
  assert.match(value, /^https:\/\/aaron0801\.github\.io\/Flowday-Staging\//);
  assert.match(value, /flowday_auth=callback/);
  assert.match(value, /#\/auth\/callback$/);
});

test("Staging OAuth 不受錯誤 HTTP 或 root location 影響", () => {
  const value = new URL(redirectUrl(
    ENVIRONMENTS.staging,
    fakeLocation("http://aaron0801.github.io/#/"),
  ));
  assert.equal(value.protocol, "https:");
  assert.equal(value.hostname, "aaron0801.github.io");
  assert.equal(value.pathname, "/Flowday-Staging/");
  assert.equal(value.searchParams.get("flowday_auth"), "callback");
  assert.equal(value.hash, "#/auth/callback");
});

test("PKCE callback 只讀取 query code", () => {
  assert.equal(callbackCode(fakeLocation("https://example.com/?code=abc#/auth/callback")), "abc");
  assert.equal(callbackCode(fakeLocation("https://example.com/#/?code=abc")), null);
});

test("OAuth return route 只接受已註冊的站內 hash route", () => {
  assert.equal(safeReturnRoute("#/assignments"), "#/assignments");
  assert.equal(safeReturnRoute("#/assignments/assignment-a/edit"), "#/assignments/assignment-a/edit");
  assert.equal(safeReturnRoute("#//example.com"), "#/");
  assert.equal(safeReturnRoute("https://example.com/#/assignments"), "#/");
  assert.equal(safeReturnRoute("#/auth/callback"), "#/");
  assert.equal(safeReturnRoute("#/not-a-flowday-route"), "#/");
});

test("Supabase client 使用 PKCE、session restore 與隔離 storage key", async () => {
  __resetSupabaseClientForTests();
  let captured = null;
  const sdk = {
    createClient: (...args) => {
      captured = args;
      return { auth: {} };
    },
  };
  await createSupabaseBrowserClient({ config: ENVIRONMENTS.staging, sdk });
  assert.equal(captured[0], "https://slkjwutsaztuialmqqwp.supabase.co");
  assert.equal(captured[2].auth.flowType, "pkce");
  assert.equal(captured[2].auth.detectSessionInUrl, false);
  assert.equal(captured[2].auth.persistSession, true);
  assert.equal(captured[2].auth.autoRefreshToken, true);
  assert.equal(captured[2].auth.storageKey, supabaseAuthStorageKey(ENVIRONMENTS.staging));
});

test("Session restore 成功時進入 authenticated", async () => {
  const client = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "user-a", email: "a@example.com" } } },
        error: null,
      }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  };
  const controller = new AuthController({
    config: ENVIRONMENTS.staging,
    clientFactory: async () => client,
    cacheInspector: async () => true,
    location: fakeLocation(),
    history: { replaceState() {}, state: null },
  });
  assert.equal((await controller.initialize()).status, "authenticated");
  assert.equal(controller.getState().user.email, "a@example.com");
});

test("PKCE callback 成功後回到登入前安全 route 並清除一次性資料", async () => {
  const storageKey = `${ENVIRONMENTS.staging.appId}:auth-return-route`;
  const storage = memoryStorage({ [storageKey]: "#/assignments" });
  let replacedUrl = "";
  let exchangedCode = "";
  const client = {
    auth: {
      exchangeCodeForSession: async (code) => {
        exchangedCode = code;
        return {
          data: { session: { user: { id: "user-a", email: "a@example.com" } } },
          error: null,
        };
      },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  };
  const controller = new AuthController({
    config: ENVIRONMENTS.staging,
    clientFactory: async () => client,
    cacheInspector: async () => true,
    location: fakeLocation(
      "https://aaron0801.github.io/Flowday-Staging/?code=auth-code&flowday_auth=callback#/auth/callback",
    ),
    history: {
      state: { preserved: true },
      replaceState: (_state, _title, value) => {
        replacedUrl = value;
      },
    },
    returnRouteStorage: storage,
  });

  const state = await controller.initialize();
  assert.equal(exchangedCode, "auth-code");
  assert.equal(state.status, "authenticated");
  assert.equal(replacedUrl, "/Flowday-Staging/#/assignments");
  assert.equal(storage.getItem(storageKey), null);
});

test("PKCE callback 只由 AuthController 交換一次", async () => {
  let exchangeCount = 0;
  const client = {
    auth: {
      exchangeCodeForSession: async () => {
        exchangeCount += 1;
        return {
          data: { session: { user: { id: "user-a", email: "a@example.com" } } },
          error: null,
        };
      },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  };
  const controller = new AuthController({
    config: ENVIRONMENTS.staging,
    clientFactory: async () => client,
    cacheInspector: async () => true,
    location: fakeLocation(
      "https://aaron0801.github.io/Flowday-Staging/?code=one-time-code&flowday_auth=callback#/auth/callback",
    ),
    history: { replaceState() {}, state: null },
    returnRouteStorage: memoryStorage(),
  });

  assert.equal((await controller.initialize()).status, "authenticated");
  assert.equal(exchangeCount, 1);
});

test("不可重用的 PKCE callback 失敗後清除暫時 route", async () => {
  let replacedUrl = "";
  const controller = new AuthController({
    config: ENVIRONMENTS.staging,
    clientFactory: async () => ({
      auth: {
        exchangeCodeForSession: async () => ({
          data: { session: null },
          error: new Error("PKCE code verifier missing"),
        }),
      },
    }),
    cacheInspector: async () => false,
    location: fakeLocation(
      "https://aaron0801.github.io/Flowday-Staging/?code=used-code&flowday_auth=callback#/auth/callback",
    ),
    history: {
      state: null,
      replaceState: (_state, _title, value) => { replacedUrl = value; },
    },
    returnRouteStorage: memoryStorage(),
  });

  const state = await controller.initialize();
  assert.equal(state.status, "error");
  assert.equal(state.error.code, "redirect-mismatch");
  assert.equal(replacedUrl, "/Flowday-Staging/#/");
});

test("離線且有完整 cache 時允許離線進入，無 cache 時阻擋空白主畫面", async () => {
  const eligible = new AuthController({
    config: ENVIRONMENTS.staging,
    cacheInspector: async () => true,
    online: () => false,
  });
  const unavailable = new AuthController({
    config: ENVIRONMENTS.staging,
    cacheInspector: async () => false,
    online: () => false,
  });
  assert.equal((await eligible.initialize()).status, "offline-available");
  assert.equal((await unavailable.initialize()).status, "offline-unavailable");
});

test("OAuth callback 離線時保留驗證碼與 return route，並顯示可理解狀態", async () => {
  const storageKey = `${ENVIRONMENTS.staging.appId}:auth-return-route`;
  const storage = memoryStorage({ [storageKey]: "#/courses" });
  const location = fakeLocation(
    "https://aaron0801.github.io/Flowday-Staging/?code=auth-code&flowday_auth=callback#/auth/callback",
  );
  const controller = new AuthController({
    config: ENVIRONMENTS.staging,
    cacheInspector: async () => true,
    location,
    online: () => false,
    returnRouteStorage: storage,
  });
  const state = await controller.initialize();
  assert.equal(state.status, "offline-available");
  assert.equal(state.error.code, "callback-offline");
  assert.equal(callbackCode(location), "auth-code");
  assert.equal(storage.getItem(storageKey), "#/courses");
});

test("OAuth 取消會清除 callback 參數、保留友善錯誤並回到原 route", async () => {
  const storageKey = `${ENVIRONMENTS.staging.appId}:auth-return-route`;
  const storage = memoryStorage({ [storageKey]: "#/settings/account" });
  let replacedUrl = "";
  const location = fakeLocation(
    "https://aaron0801.github.io/Flowday-Staging/?error=access_denied&error_description=User%20denied%20access&flowday_auth=callback#/auth/callback",
  );
  const controller = new AuthController({
    config: ENVIRONMENTS.staging,
    clientFactory: async () => ({ auth: {} }),
    cacheInspector: async () => false,
    location,
    history: {
      state: null,
      replaceState: (_state, _title, value) => {
        replacedUrl = value;
      },
    },
    returnRouteStorage: storage,
  });
  const state = await controller.initialize();
  assert.equal(isCallbackRequest(location), true);
  assert.equal(callbackError(location).code, "oauth-cancelled");
  assert.equal(state.status, "error");
  assert.equal(state.error.code, "oauth-cancelled");
  assert.equal(replacedUrl, "/Flowday-Staging/#/settings/account");
  assert.equal(storage.getItem(storageKey), null);
});

test("開始 Google OAuth 時只保存安全 return route", async () => {
  const storageKey = `${ENVIRONMENTS.staging.appId}:auth-return-route`;
  const storage = memoryStorage();
  const client = {
    auth: {
      signInWithOAuth: async () => ({ data: { url: "https://accounts.google.com/" }, error: null }),
    },
  };
  const controller = new AuthController({
    config: ENVIRONMENTS.staging,
    clientFactory: async () => client,
    location: fakeLocation(),
    returnRouteStorage: storage,
  });
  await controller.signInWithGoogle("https://malicious.example/#/assignments");
  assert.equal(storage.getItem(storageKey), "#/");
  await controller.signInWithGoogle("#/courses");
  assert.equal(storage.getItem(storageKey), "#/courses");
});

test("OAuth 取消與 redirect mismatch 轉成可理解產品文案", () => {
  assert.equal(publicAuthError(new Error("access_denied")).code, "oauth-cancelled");
  assert.equal(
    callbackError(fakeLocation("https://example.com/?flowday_auth=callback#/auth/callback")).code,
    "redirect-mismatch",
  );
  assert.equal(publicAuthError(new Error("code verifier missing")).code, "redirect-mismatch");
});
