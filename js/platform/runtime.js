import { AuthController } from "../auth/auth-controller.js";
import { RUNTIME_CONFIG } from "../config/runtime-config.js";
import {
  createLocalDatabase,
  listLocalAccounts,
} from "../data/indexed-db.js";
import { inspectLegacyData } from "../data/legacy-migration.js";
import { repositoryToStateInput } from "../data/mappers.js";
import { FlowdayRepository } from "../data/repository.js";
import { migrateSchema2EntitiesToSchema3 } from "../data/schema3-migration.js";
import { SyncEngine } from "../sync/sync-engine.js";
import { SyncCoordinator } from "../sync/sync-coordinator.js";

let runtime = null;

async function releaseRuntimeResources(target, { includeAuth = false } = {}) {
  if (!target) return;
  target.legacyProjection?.unsubscribe?.();
  target.legacyProjection = null;
  target.syncCoordinator?.stop?.();
  await target.sync?.stop?.();
  target.local?.close?.();
  if (includeAuth) target.auth?.destroy?.();
}

async function installLegacyStateProjection(repository) {
  const state = await import("../state.js");
  const project = (snapshot = repository.snapshot(), {
    sourceAction = "manual",
    preserveUi = true,
  } = {}) => {
    state.hydrateDurableState(repositoryToStateInput(snapshot), {
      sourceAction,
      preserveUi,
    });
  };
  project(repository.snapshot(), { sourceAction: "initialize", preserveUi: false });
  const unsubscribe = repository.subscribe((snapshot, action) => project(snapshot, {
    sourceAction: action,
    preserveUi: true,
  }));
  return { project, unsubscribe };
}

async function safelyMigrateSchema3(repository, local) {
  try {
    const result = await migrateSchema2EntitiesToSchema3({
      repository,
      localDatabase: local,
    });
    await local.putMetadata("schema3EntityMigration", {
      ok: result.ok,
      migrated: result.migrated,
      reason: result.reason ?? null,
      issueCount: result.inspection?.issues?.length ?? 0,
      checkedAt: new Date().toISOString(),
    });
    return result;
  } catch (error) {
    const summary = String(error?.message ?? error).slice(0, 300);
    await local.putMetadata("schema3EntityMigration", {
      ok: false,
      migrated: false,
      error: summary,
      checkedAt: new Date().toISOString(),
    });
    return {
      ok: false,
      migrated: false,
      error,
    };
  }
}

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
      cloudSchemaVersion: config.cloudDbSchema,
    })
    : null;
  const syncCoordinator = sync ? new SyncCoordinator({ syncEngine: sync }) : null;
  repository.syncEngine = sync;
  if (sync) {
    const initialSync = await syncCoordinator.syncNow("session-restore");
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
  const schema3Migration = await safelyMigrateSchema3(repository, local);
  const legacyProjection = await installLegacyStateProjection(repository);
  return {
    accountId,
    local,
    repository,
    sync,
    syncCoordinator,
    offline,
    schema3Migration,
    legacyProjection,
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
    await releaseRuntimeResources(runtime, { includeAuth: true });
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
    await releaseRuntimeResources(runtime, { includeAuth: true });
    runtime = { config, auth, authState, ...account };
    return runtime;
  }
  await releaseRuntimeResources(runtime, { includeAuth: true });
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
  await releaseRuntimeResources(runtime);
  runtime = { ...runtime, ...offlineRuntime };
  return runtime;
}

export function flowdayRuntime() {
  return runtime;
}

export async function shutdownFlowdayRuntime() {
  const target = runtime;
  runtime = null;
  await releaseRuntimeResources(target, { includeAuth: true });
}

export async function migrateSchema3EntitiesFromRuntime(targetRuntime = runtime) {
  if (!targetRuntime?.repository || !targetRuntime?.local) {
    throw new Error("Flowday runtime 尚未準備好，無法更新統一資料模型");
  }
  const result = await safelyMigrateSchema3(
    targetRuntime.repository,
    targetRuntime.local,
  );
  targetRuntime.schema3Migration = result;
  if (result.ok) {
    targetRuntime.legacyProjection?.project?.(
      targetRuntime.repository.snapshot(),
    );
  }
  return result;
}

export async function hydrateLegacyStateFromRuntime() {
  if (!runtime?.repository) return false;
  if (runtime.legacyProjection?.project) {
    runtime.legacyProjection.project();
    return true;
  }
  const projection = await installLegacyStateProjection(runtime.repository);
  runtime.legacyProjection = projection;
  return true;
}
