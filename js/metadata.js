import { PARSER_VERSION } from "./parser/parser-version.js";

export const APP_METADATA = Object.freeze({
  appVersion: "0.3.0",
  buildId: "20260727-001",
  gitCommit: "development",
  serviceWorkerCache: "flowday-local-shell-v18",
  parserVersion: PARSER_VERSION,
  preferenceSchemaVersion: 1,
  diagnosticsSchemaVersion: 1,
  schoolCalendarSchemaVersion: 1,
  schoolCalendarDataVersion: "stust-115-v1",
});

export function shortGitCommit() {
  return APP_METADATA.gitCommit.slice(0, 8);
}
