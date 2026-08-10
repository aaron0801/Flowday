import { PARSER_VERSION } from "./parser/parser-version.js";

export const APP_METADATA = Object.freeze({
  appVersion: "0.4.0",
  buildId: "20260809-001",
  gitCommit: "development",
  serviceWorkerCache: "flowday-local-shell-v20",
  parserVersion: PARSER_VERSION,
  preferenceSchemaVersion: 1,
  diagnosticsSchemaVersion: 1,
  schoolCalendarSchemaVersion: 1,
  schoolCalendarDataVersion: "stust-115-v1",
});

export function shortGitCommit() {
  return APP_METADATA.gitCommit.slice(0, 8);
}
