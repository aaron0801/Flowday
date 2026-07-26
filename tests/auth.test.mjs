import test from "node:test";
import assert from "node:assert/strict";
import {
  AuthController,
  callbackCode,
  publicAuthError,
  redirectUrl,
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

test("Google OAuth redirect 固定回 Staging base path 且使用 callback 標記", () => {
  const value = redirectUrl(ENVIRONMENTS.staging, fakeLocation());
  assert.match(value, /^https:\/\/aaron0801\.github\.io\/Flowday-Staging\//);
  assert.match(value, /flowday_auth=callback/);
  assert.match(value, /#\/auth\/callback$/);
});

test("PKCE callback 只讀取 query code", () => {
  assert.equal(callbackCode(fakeLocation("https://example.com/?code=abc#/auth/callback")), "abc");
  assert.equal(callbackCode(fakeLocation("https://example.com/#/?code=abc")), null);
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
  assert.equal(captured[2].auth.flowType, "pkce");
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

test("OAuth 取消與 redirect mismatch 轉成可理解產品文案", () => {
  assert.equal(publicAuthError(new Error("access_denied")).code, "oauth-cancelled");
  assert.equal(publicAuthError(new Error("code verifier missing")).code, "redirect-mismatch");
});
