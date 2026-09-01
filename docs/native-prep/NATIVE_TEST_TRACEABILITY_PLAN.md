# Native Test Traceability Plan

狀態：DESIGN ONLY；目前不新增複雜CI。

## 1. Required chain

```text
REQ
  → SPEC
  → NATIVE MODULE
  → CODE
  → TEST
  → ACCEPTANCE EVIDENCE
```

任何`ACTIVE` Requirement在Foundation/feature gate宣告完成前，鏈上每一段都必須有可解析identifier；「README說完成」不算evidence。

## 2. 建議資料模型

未來Native repo在`docs/traceability/`維護machine-readable manifest（格式於bootstrap時決定，JSON/YAML/CSV皆可，但只能有一個authoritative manifest）：

| Field | Purpose |
|---|---|
| `requirement_id` | `FD-*` stable ID |
| `requirement_status` | ACTIVE/DEFERRED/FUTURE/REJECTED/SUPERSEDED/NEEDS_CONFIRMATION |
| `spec_location` | Master/feature spec anchor |
| `native_module` | target/module owner |
| `implementation_symbols` | code symbol/file IDs；未實作時empty＋status |
| `test_ids` | unit/integration/UI/performance/chaos IDs |
| `regression_ids` | `LBUG-*`或Native regression ID |
| `acceptance_evidence` | run/artifact IDs，不直接存私人資料 |
| `scope` | V1/Future/Migration/Foundation |
| `decision_id` | supersede/reject/exception decision |
| `last_verified_commit` | full Native commit SHA |

## 3. ID conventions

- Requirement：沿用`FD-*`，不可重編或刪除歷史ID。
- Legacy regression：沿用`LBUG-001..050`。
- Native tests：`DOM-*`、`PST-*`、`SYP-*`、`AIS-*`、`UI-*`、`A11Y-*`、`PERF-*`、`CHAOS-*`。
- Acceptance run：`EVID-YYYYMMDD-device-build-testid-sequence`。
- Architecture decision：`NADR-*`，需指向受影響REQ/Test IDs。

## 4. Completion states

| State | Meaning |
|---|---|
| MAPPED | REQ已有spec/module/test design，尚無code |
| IMPLEMENTED_UNVERIFIED | code存在但所需test/evidence未完成 |
| VERIFIED | required tests在指定environment通過且有evidence |
| BLOCKED | 明確外部/environment blocker；不得假裝完成 |
| SUPERSEDED | 有decision ID及replacement/negative guard |
| NOT_IN_SCOPE | DEFERRED/FUTURE/REJECTED，仍保留history |

## 5. 最小自動檢查設計

初期只需一個read-only validation script加現有test command，不建立重型CI。檢查輸入是RC Requirement inventory、traceability manifest、test discovery及target/source symbol index。

### Requirement沒有test

- 對每個ACTIVE REQ要求至少一個`test_id`或明確`test_not_applicable_reason`。
- Data safety、Auth、Sync、Delete、Migration、Security、Known Bugs不得使用N/A。
- Failure輸出REQ-ID與owner module，exit non-zero。

### Active requirement沒有implementation

- 當state宣告`IMPLEMENTED_UNVERIFIED`或`VERIFIED`時，至少一個implementation symbol/file必須存在。
- Foundation尚未實作可維持MAPPED，不得宣告feature complete。
- 刪除/rename symbol須同步manifest，否則fail。

### Superseded requirement被重新實作

- SUPERSEDED/REJECTED項目必須有forbidden symbol/import/pattern guard或architecture test。
- Examples：Google OAuth provider、Supabase canonical client、Service Worker、email account key、hash router不得出現在Native targets。
- 若有合理歷史fixture，只能在test resource並加allowlist reason。

### Regression test消失

- 每個`LBUG-*` mapping至少指向一個Native regression test或documented future gate。
- 比較base/default branch manifest；test ID刪除需同commit附decision與replacement。
- 測試檔存在但test disabled/skipped無expiry/reason，視為未覆蓋。

### Spec與code漂移

- Traceability manifest保存`spec_version`／spec content hash及`last_verified_commit`。
- Spec status/location/requirement text改變時，受影響mapping標為needs-review。
- Code change觸及module/security/persistence boundary時，要求相關REQ/Test IDs出現在commit/PR metadata。
- Generated summary列出orphan REQ、orphan test、unknown REQ reference及stale evidence。

## 6. Pull request / commit evidence template

```text
Requirements: FD-...
Legacy regressions: LBUG-...
Modules: ...
Tests run: ...
Evidence IDs: ...
Data/migration/account/purge impact: ...
Spec change required: yes/no
```

不得把未執行測試填為pass。Platform test若因Xcode/device缺失，狀態為BLOCKED/NOT RUN並保留原因。

## 7. Acceptance evidence最低欄位

- Test ID、REQ IDs、Native commit full SHA。
- device/OS/Xcode/build configuration。
- dataset version/hash及account topology。
- steps/failure injection、expected/actual、pass/fail。
- raw log/trace/screenshot路徑與privacy/redaction結果。
- reviewer/date及waiver（若有）；P0 data safety不得以一般waiver通過。

## 8. Foundation gate reports

未來自動產生：

1. Requirement Coverage：605總數、各status、mapped/implemented/verified。
2. Regression Coverage：50個Legacy bug scenario的Native mapping/test state。
3. Architecture Boundary：forbidden dependency/import結果。
4. Data Safety：PST/SYP/AIS/Purge/Migration/Backup P0結果。
5. Evidence Freshness：是否由目前commit/device/build產生。

只有人工審查以上報告，才能進Task Vertical Slice。
