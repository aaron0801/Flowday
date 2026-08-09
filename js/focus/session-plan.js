import { stablePlanId } from "../inbox/conversion-plan.js";

export function buildFocusSessionPlan({
  thing,
  assignmentDetail = null,
  itemBlock = null,
  result,
  accountId = thing?.user_id,
  now = new Date().toISOString(),
} = {}) {
  if (!thing?.id || !accountId || thing.user_id !== accountId) {
    throw new TypeError("Focus session needs an owned Thing");
  }
  if (!result || result.thingId !== thing.id || !Number.isFinite(result.actualMinutes)) {
    throw new TypeError("Focus session result is invalid");
  }
  const actualMinutes = Math.max(1, Math.round(result.actualMinutes));
  const operations = [];
  if (thing.type === "assignment") {
    const detailId = assignmentDetail?.id ?? thing.id;
    operations.push(Object.freeze({
      action: "upsert",
      entityType: "assignment_details",
      id: detailId,
      value: Object.freeze({
        ...(assignmentDetail ?? {}),
        id: detailId,
        user_id: accountId,
        thing_id: thing.id,
        actual_minutes: Math.max(0, Number(assignmentDetail?.actual_minutes) || 0) + actualMinutes,
        created_at: assignmentDetail?.created_at ?? now,
        updated_at: now,
        revision: Number(assignmentDetail?.revision) || 0,
        deleted_at: null,
        client_mutation_id: stablePlanId(
          "flowday-focus-detail-mutation-v1",
          thing.id,
          now,
          actualMinutes,
        ),
        last_modified_device_id: assignmentDetail?.last_modified_device_id ?? null,
      }),
    }));
  }
  if (itemBlock?.id && result.itemBlockId === itemBlock.id) {
    operations.push(Object.freeze({
      action: "upsert",
      entityType: "item_blocks",
      id: itemBlock.id,
      value: Object.freeze({
        ...itemBlock,
        user_id: accountId,
        actual_minutes: Math.max(0, Number(itemBlock.actual_minutes) || 0) + actualMinutes,
        updated_at: now,
        client_mutation_id: stablePlanId(
          "flowday-focus-block-mutation-v1",
          itemBlock.id,
          now,
          actualMinutes,
        ),
      }),
    }));
  }
  if (!operations.length) {
    return Object.freeze({
      status: "unsupported",
      targetThingId: thing.id,
      operations: Object.freeze([]),
    });
  }
  return Object.freeze({
    status: "ready",
    targetThingId: thing.id,
    operations: Object.freeze(operations),
  });
}
