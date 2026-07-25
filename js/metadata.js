import { PARSER_VERSION } from "./parser/parser-version.js";

export const APP_METADATA = Object.freeze({
  appVersion: "0.2.0",
  buildId: "20260725-001",
  gitCommit: "000a7a4",
  serviceWorkerCache: "flowday-shell-v16",
  parserVersion: PARSER_VERSION,
  preferenceSchemaVersion: 1,
  diagnosticsSchemaVersion: 1,
});

export function shortGitCommit() {
  return APP_METADATA.gitCommit.slice(0, 8);
}
