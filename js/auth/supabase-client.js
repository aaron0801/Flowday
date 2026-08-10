import { RUNTIME_CONFIG } from "../config/runtime-config.js";

let clientPromise = null;

export function supabaseAuthStorageKey(config = RUNTIME_CONFIG) {
  return `${config.appId}:supabase-auth`;
}

function vendorUrl(config) {
  return `${config.basePath}vendor/supabase.js`;
}

export async function loadSupabaseSdk({
  config = RUNTIME_CONFIG,
  document = globalThis.document,
} = {}) {
  if (globalThis.supabase?.createClient) return globalThis.supabase;
  if (!document) throw new Error("Supabase SDK requires a browser document");
  const existing = document.querySelector('script[data-flowday-supabase-sdk="true"]');
  if (existing) {
    await new Promise((resolve, reject) => {
      if (globalThis.supabase?.createClient) resolve();
      else {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", reject, { once: true });
      }
    });
    return globalThis.supabase;
  }
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = vendorUrl(config);
    script.defer = true;
    script.dataset.flowdaySupabaseSdk = "true";
    script.addEventListener("load", resolve, { once: true });
    script.addEventListener("error", () => reject(new Error("Supabase SDK 無法載入")), {
      once: true,
    });
    document.head.append(script);
  });
  if (!globalThis.supabase?.createClient) throw new Error("Supabase SDK 未正確初始化");
  return globalThis.supabase;
}

export async function createSupabaseBrowserClient({
  config = RUNTIME_CONFIG,
  sdk,
} = {}) {
  if (!config.supabase.enabled) return null;
  if (clientPromise) return clientPromise;
  clientPromise = Promise.resolve(sdk ?? loadSupabaseSdk({ config })).then((library) =>
    library.createClient(
      config.supabase.url,
      config.supabase.publishableKey,
      {
        auth: {
          flowType: "pkce",
          // OAuth callback 由 AuthController 單一處理。若 SDK 同時自動交換 code，
          // 同一個 PKCE verifier 會被消耗兩次，造成已登入卻顯示返回位置不一致。
          detectSessionInUrl: false,
          autoRefreshToken: true,
          persistSession: true,
          storageKey: supabaseAuthStorageKey(config),
        },
        global: {
          headers: {
            "X-Client-Info": `flowday/${config.name}`,
          },
        },
      },
    ));
  return clientPromise;
}

export function __resetSupabaseClientForTests() {
  clientPromise = null;
}
