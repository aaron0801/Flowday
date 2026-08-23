const SHARED = Object.freeze({
  appName: "Flowday",
  localDbSchema: 3,
  cloudDbSchema: 2,
  parserVersionTarget: "2.0.0",
  webPushEnabled: false,
  aiParserEnabled: false,
});

export const ENVIRONMENTS = Object.freeze({
  local: Object.freeze({
    ...SHARED,
    name: "local",
    appId: "flowday-local",
    basePath: "/",
    manifestPath: "./manifest.webmanifest",
    serviceWorkerPath: "./service-worker.js",
    serviceWorkerScope: "./",
    cacheName: "flowday-local-shell-v20",
    supabase: Object.freeze({
      enabled: false,
      projectRef: null,
      url: null,
      publishableKey: null,
    }),
  }),
  staging: Object.freeze({
    ...SHARED,
    name: "staging",
    appId: "flowday-staging",
    publicAppUrl: "https://aaron0801.github.io/Flowday-Staging/",
    basePath: "/Flowday-Staging/",
    manifestPath: "/Flowday-Staging/manifest.webmanifest",
    serviceWorkerPath: "/Flowday-Staging/service-worker.js",
    serviceWorkerScope: "/Flowday-Staging/",
    cacheName: "flowday-staging-shell-v21",
    supabase: Object.freeze({
      enabled: true,
      projectRef: "slkjwutsaztuialmqqwp",
      url: "https://slkjwutsaztuialmqqwp.supabase.co",
      publishableKey: "sb_publishable_awwyg2J4J8plTanoL4M6Yw_V_7cd__1",
    }),
  }),
  production: Object.freeze({
    ...SHARED,
    name: "production",
    appId: "flowday",
    basePath: "/Flowday/",
    manifestPath: "/Flowday/manifest.webmanifest",
    serviceWorkerPath: "/Flowday/service-worker.js",
    serviceWorkerScope: "/Flowday/",
    cacheName: "flowday-shell-v20",
    supabase: Object.freeze({
      enabled: false,
      projectRef: null,
      url: null,
      publishableKey: null,
    }),
  }),
});

export function environmentByName(name) {
  const environment = ENVIRONMENTS[name];
  if (!environment) throw new Error(`Unknown Flowday environment: ${String(name)}`);
  return environment;
}

export function validateEnvironment(environment) {
  const errors = [];
  if (!environment || typeof environment !== "object") return ["環境設定不存在"];
  if (!["local", "staging", "production"].includes(environment.name)) {
    errors.push("環境名稱不在允許清單");
  }
  if (!String(environment.appId ?? "").startsWith("flowday")) {
    errors.push("App ID 格式不正確");
  }
  if (!String(environment.basePath ?? "").startsWith("/")) {
    errors.push("Base Path 必須是絕對站內路徑");
  }
  if (environment.name === "staging") {
    if (environment.publicAppUrl !== "https://aaron0801.github.io/Flowday-Staging/") {
      errors.push("Staging 公開網址不正確");
    }
    if (environment.basePath !== "/Flowday-Staging/") errors.push("Staging Base Path 不正確");
    if (environment.cacheName !== "flowday-staging-shell-v21") {
      errors.push("Staging Cache 名稱未隔離");
    }
    if (environment.serviceWorkerScope !== "/Flowday-Staging/") {
      errors.push("Staging Service Worker Scope 不正確");
    }
  }
  if (environment.supabase?.enabled) {
    const expectedSupabaseUrl = `https://${environment.supabase.projectRef}.supabase.co`;
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(environment.supabase.url ?? "")) {
      errors.push("Supabase URL 格式不正確");
    }
    if (environment.supabase.url !== expectedSupabaseUrl) {
      errors.push("Supabase URL 與 Project Ref 不一致");
    }
    if (!String(environment.supabase.publishableKey ?? "").startsWith("sb_publishable_")) {
      errors.push("Supabase 必須使用 Publishable Key");
    }
  }
  if (/service_role|sb_secret_/i.test(JSON.stringify(environment))) {
    errors.push("環境設定包含不可公開的 Supabase Key");
  }
  return errors;
}

export function assertEnvironmentIsolation() {
  const staging = ENVIRONMENTS.staging;
  const production = ENVIRONMENTS.production;
  return (
    staging.appId !== production.appId
    && staging.basePath !== production.basePath
    && staging.cacheName !== production.cacheName
    && staging.serviceWorkerScope !== production.serviceWorkerScope
  );
}
