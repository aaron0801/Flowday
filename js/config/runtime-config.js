import { environmentByName } from "./environments.js";

// 本檔在 Staging 建置時由 scripts/build.mjs 以明確環境覆寫，不依 hostname 猜測。
export const RUNTIME_ENVIRONMENT_NAME = "local";
export const RUNTIME_CONFIG = environmentByName(RUNTIME_ENVIRONMENT_NAME);
