import { flowdayRuntime, hydrateLegacyStateFromRuntime } from "../platform/runtime.js";

function runtime() {
  const current = flowdayRuntime();
  if (!current?.repository || !current?.local) {
    throw new Error("Flowday 本機資料層尚未啟動");
  }
  return current;
}

export async function listTrash() {
  return (await runtime().local.listTrash()).map((item) => ({
    ...item,
    title: item.value?.title || item.value?.name || "未命名項目",
  }));
}

export async function restoreTrashItem(entityType, entityId) {
  const current = runtime();
  const restored = await current.repository.restore(entityType, entityId);
  if (!restored) return false;
  if (entityType === "assignments") {
    const blocks = current.repository.list("assignment_blocks", { includeDeleted: true })
      .filter((item) => item.assignment_id === entityId && item.deleted_at);
    for (const block of blocks) await current.repository.restore("assignment_blocks", block.id);
  }
  await hydrateLegacyStateFromRuntime();
  return true;
}

export async function permanentlyDeleteTrashItem(entityType, entityId) {
  const current = runtime();
  if (current.sync && navigator.onLine === false) {
    throw new Error("離線時不可永久刪除，避免雲端資料之後重新出現");
  }
  if (current.sync) {
    const { error } = await current.auth.client.rpc("purge_deleted_entity", {
      entity_type: entityType,
      entity_id: entityId,
    });
    if (error) throw error;
  }
  await current.repository.permanentlyDelete(entityType, entityId);
  return true;
}

export async function emptyTrash() {
  const items = await listTrash();
  for (const item of items) {
    await permanentlyDeleteTrashItem(item.entityType, item.entityId);
  }
  return items.length;
}
