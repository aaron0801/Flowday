import { AuthController } from "../auth/auth-controller.js";
import { RUNTIME_CONFIG } from "../config/runtime-config.js";
import {
  createLocalDatabase,
  listLocalAccounts,
} from "../data/indexed-db.js";
import { inspectLegacyData } from "../data/legacy-migration.js";
import { repositoryToStateInput } from "../data/mappers.js";
import { FlowdayRepository } from "../data/repository.js";
import { SyncEngine } from "../sync/sync-engine.js";

let runtime = null;

async function hasCachedAccount(config) {
  const accounts = await listLocalAccounts({ appId: config.appId });
  return accounts.some((account) => account.hasCompleteCache === true);
}

async function accountRuntime({
  accountId,
  profile = {},
  client = null,
  config = RUNTIME_CONFIG,
  offline = false,
}) {
  const local = await createLocalDatabase({
    appId: config.appId,
    accountId,
    deviceId: profile.deviceId,
  });
  const previousAccount = await local.getAccount();
  await local.putAccount({
    id: accountId,
    emailHint: profile.emailHint ?? "",
    displayName: profile.displayName ?? "",
    hasCompleteCache: offline || previousAccount?.hasCompleteCache === true,
    lastAuthenticatedAt: offline ? profile.lastAuthenticatedAt : new Date().toISOString(),
    lastOpenedAt: new Date().toISOString(),
  });
  const repository = new FlowdayRepository(local, { accountId });
  await repository.initialize();
  const sync = client
    ? new SyncEngine({
      client,
      repository,
      localDatabase: local,
      accountId,
    })
    : null;
  repository.syncEngine = sync;
  if (sync) {
    const initialSync = await sync.sync("session-restore");
    if (initialSync.ok) {
      await local.putAccount({
        id: accountId,
        emailHint: profile.emailHint ?? "",
        displayName: profile.displayName ?? "",
        hasCompleteCache: true,
        lastAuthenticatedAt: new Date().toISOString(),
        lastOpenedAt: new Date().toISOString(),
      });
    } else if (!previousAccount?.hasCompleteCache) {
      local.close();
      const error = new Error("首次登入尚未完成雲端資料下載");
      error.cause = initialSync.error;
      throw error;
    }
  }
  return {
    accountId,
    local,
    repository,
    sync,
    offline,
    legacy: await inspectLegacyData(),
  };
}

export async function initializeFlowdayRuntime({
  config = RUNTIME_CONFIG,
  authController,
} = {}) {
  const auth = authController ?? new AuthController({
    config,
    cacheInspector: () => hasCachedAccount(config),
  });
  const authState = await auth.initialize();
  if (config.name === "local" && authState.status === "disabled") {
    const account = await accountRuntime({
      accountId: "local-preview",
      profile: { displayName: "本機預覽" },
      config,
      offline: true,
    });
    runtime = { config, auth, authState, ...account };
    return runtime;
  }
  if (authState.status === "authenticated" && authState.user?.id) {
    const account = await accountRuntime({
      accountId: authState.user.id,
      profile: {
        emailHint: authState.user.email ?? "",
        displayName: authState.user.user_metadata?.full_name ?? "",
      },
      client: auth.client,
      config,
    });
    runtime = { config, auth, authState, ...account };
    return runtime;
  }
  runtime = { config, auth, authState, accountId: null, local: null, repository: null, sync: null };
  return runtime;
}

export async function activateOfflineAccount(accountId, {
  config = RUNTIME_CONFIG,
} = {}) {
  const accounts = await listLocalAccounts({ appId: config.appId });
  const account = accounts.find((item) => item.id === accountId && item.hasCompleteCache);
  if (!account) throw new Error("這台裝置沒有可離線使用的完整資料");
  const offlineRuntime = await accountRuntime({
    accountId,
    profile: account,
    config,
    offline: true,
  });
  runtime = { ...runtime, ...offlineRuntime };
  return runtime;
}

export function flowdayRuntime() {
  return runtime;
}

export async function hydrateLegacyStateFromRuntime() {
  if (!runtime?.repository) return false;
  const state = await import("../state.js");
  state.hydrateDurableState(repositoryToStateInput(runtime.repository.snapshot()));
  return true;
}
