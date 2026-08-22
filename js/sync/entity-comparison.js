const SYSTEM_ENTITY_KEYS = new Set([
  "revision",
  "created_at",
  "updated_at",
  "client_mutation_id",
  "last_modified_device_id",
  "user_id",
  "_key",
  "_entityType",
  "_accountId",
]);

function normalizedValue(value) {
  if (Array.isArray(value)) return value.map((item) => normalizedValue(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, normalizedValue(item)]),
    );
  }
  return value;
}

export function comparableEntity(entity = {}) {
  return Object.fromEntries(
    Object.entries(entity ?? {})
      .filter(([key, value]) => !SYSTEM_ENTITY_KEYS.has(key) && value !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => [key, normalizedValue(value)]),
  );
}

export function sameEntityValue(left, right) {
  return JSON.stringify(normalizedValue(left)) === JSON.stringify(normalizedValue(right));
}

export function semanticEntityDifferences(leftEntity, rightEntity) {
  const left = comparableEntity(leftEntity);
  const right = comparableEntity(rightEntity);
  return [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .filter((key) => !sameEntityValue(left[key], right[key]));
}

export function semanticallyEqualEntities(leftEntity, rightEntity) {
  return semanticEntityDifferences(leftEntity, rightEntity).length === 0;
}

export { SYSTEM_ENTITY_KEYS };
