import test from "node:test";
import assert from "node:assert/strict";
import {
  ENVIRONMENTS,
  assertEnvironmentIsolation,
  validateEnvironment,
} from "../js/config/environments.js";
import { localDatabaseName } from "../js/data/indexed-db.js";

test("Staging 與 Production 的 base path、scope、cache 及資料庫完全隔離", () => {
  assert.equal(assertEnvironmentIsolation(), true);
  assert.equal(validateEnvironment(ENVIRONMENTS.staging).length, 0);
  assert.equal(ENVIRONMENTS.staging.basePath, "/Flowday-Staging/");
  assert.equal(ENVIRONMENTS.staging.serviceWorkerScope, "/Flowday-Staging/");
  assert.equal(ENVIRONMENTS.staging.cacheName, "flowday-staging-shell-v19");
  assert.notEqual(
    localDatabaseName(ENVIRONMENTS.staging.appId),
    localDatabaseName(ENVIRONMENTS.production.appId),
  );
});

test("Production 不會誤用 Staging Supabase", () => {
  assert.equal(ENVIRONMENTS.production.supabase.enabled, false);
  assert.equal(ENVIRONMENTS.production.supabase.publishableKey, null);
  assert.equal(ENVIRONMENTS.staging.supabase.enabled, true);
  assert.match(ENVIRONMENTS.staging.supabase.publishableKey, /^sb_publishable_/);
});
