import { PARSER_VERSION } from "./parser/parser-version.js";

export const APP_METADATA = Object.freeze({
  appVersion: "0.1.4",
  buildId: "20260725-001",
  gitCommit: "3b3ce98",
  serviceWorkerCache: "flowday-shell-v15",
  parserVersion: PARSER_VERSION,
  preferenceSchemaVersion: 1,
  diagnosticsSchemaVersion: 1,
});

export function shortGitCommit() {
  return APP_METADATA.gitCommit.slice(0, 8);
}
