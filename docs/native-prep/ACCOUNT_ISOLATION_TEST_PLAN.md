# Account Isolation Test Plan

狀態：P0 TEST DESIGN ONLY。

## 1. Mandatory transition order

```text
Account A active
  → FREEZE A mutations/sync entry
  → persist A pending operations + Flowday sync metadata
  → serialize/reconcile CKSyncEngine state
  → stop A upload/download/realtime/background callbacks
  → close/isolate A canonical/Search/Widget/Notification/cache resources
  → verify A namespace and callbacks are inactive
  → initialize Account B resources
  → render B local snapshot
  → enable B sync
```

不允許先建立B runtime再釋放A。任一A callback在B active window執行即P0 failure，即使key namespace暫時避免資料寫錯。

## 2. Canary設計

- A title/note包含`ACCOUNT_A_CANARY`，B包含`ACCOUNT_B_CANARY`；真實內容不得使用。
- A/B使用不同`FlowdayUserID`、CloudKit account、container zone/state namespace、search DB identifier、widget snapshot、notification identifiers及cache keys。
- 每次test結束掃描canonical、outbox、sync state、conflict、purge、search、widget、notification、cache、temporary/export及logs。

## 3. P0 test matrix（12 cases）

| Test ID | Priority | Related REQ-ID | Setup | Steps | Expected Result | Failure Condition | Evidence Required |
|---|---|---|---|---|---|---|---|
| AIS-001 | P0 | FD-AUTH-008..010; FD-SYNC-023 | A active＋pending＋background sync | Trigger switch；recordmonotonic lifecycle events | freeze/persist/stop/isolate/verify全部早於B init | B init早於任一A stop/isolation | ordered signposts、state machine log |
| AIS-002 | P0 | FD-SYNC-004; FD-SYNC-025 | A has unsent create/update/delete | Switch toB；restart；laterreturn A | A pending durable且只在A恢復；不寫B cloud | A op消失、在B upload或被B ack | operation IDs、account-scoped outbox/server records |
| AIS-003 | P0 | FD-AUTH-009; FD-DATA-017..019 | A/B canonical canaries | Alternate A↔B 20times；query all entity types | 每次只回active account資料 | 任一cross-account entity/relation | per-switch query hashes、canary scan |
| AIS-004 | P0 | FD-AUTH-009; FD-DATA-030; FD-SEARCH-017..022 | A/B search corpora | Build/search A；switch B；corrupt/rebuild B；return A | B結果0 A canary；A index完整不被B rebuild影響 | shared index/path/result leakage | DB identifiers、query result sets、filesystem/container evidence |
| AIS-005 | P0 | FD-AUTH-009; FD-WIDGET-001..007 | A/B widget snapshots | Render A snapshot；switch B beforeextension read | Widget顯示B或privacy placeholder，絕不顯示A | stale A content在B/account-unknown時顯示 | snapshot generation/account metadata、screenshots |
| AIS-006 | P0 | FD-AUTH-009; FD-REM-001..009; FD-NOTIF-001..007 | A pending/scheduled notifications | Switch B；background reconcile/fire | A notification不以B context顯示/開啟；state隔離 | B看到A title/action或A schedule被B mutation | notification identifiers、delivery/open traces |
| AIS-007 | P0 | FD-AUTH-009; FD-SYNC-025 | A/B CKSyncEngine serialized states | Switch/restart/corrupt B state；return A | 狀態files/keys獨立；B recovery不重設A token | shared token導致skip/download/upload錯account | state hashes、container/account IDs、recovery logs |
| AIS-008 | P0 | FD-AUTH-008..010; FD-ERR-014 | A callback delayed untilafter switch | Pause network callback；completeB init attempt | callback被cancel/discard bygeneration/account guard | A callbackwrites/refreshes B runtime | callback generation IDs、repository mutation trace |
| AIS-009 | P0 | FD-AUTH-003..005; FD-AUTH-015..016 | Google legacy與Apple user同email/display name | Attempt automatic link/switch/import | 產生兩個不同internal IDs；無proof不得merge | email/name觸發merge或共用namespace | identity mapping table、rejection/audit event |
| AIS-010 | P0 | FD-AUTH-007..014 | Offline unclaimed vault＋A/B accounts | Createoffline data；sign in A；decline/approve claim；switchB | Claim是explicit/transactional；B永遠不自動取得vault/A | silent claim、duplicate/lost vault、B混入 | decision record、before/after namespace manifests |
| AIS-011 | P0 | FD-SEC-007..012; FD-ERR-017 | A/B diagnostics/cache/temp/export canaries | Switch、error、export diagnostics、inspect files/logs | 無cross-account raw content；redacted IDs可解釋 | A content/token在B diagnostics/temp/cache | full canary scan、file protection metadata、logs |
| AIS-012 | P0 | FD-AUTH-008..010; FD-OPS-006 | Repeated rapid switch＋kill/relaunch | A→B→A，於每phasekill；30 loops | 每次只能有一個active namespace；pending完整 | dual-active runtime、deadlock、資料漂移 | chaos timeline、active-resource count、checksums |

## 4. Required all-store isolation report

| Store / Surface | Required namespace key | Switch action | Pass condition |
|---|---|---|---|
| Canonical store | FlowdayUserID/account namespace | close/freeze A；open B-specific store/context | B query對A canary為0 |
| Operation/outbox | account＋operation ID | persist A；scheduler stop | B uploader不讀A rows |
| CKSyncEngine state | account/container/zone | serialize/close A state | B不讀/覆寫A token |
| Purge Ledger | account＋generation | freeze A purge pipeline | B floor/watermark不受A污染 |
| Search | account-specific DB/index namespace | close A index；open/rebuild B | result/corruption/rebuild不交叉 |
| Widget | account＋snapshot generation | invalidate/replace/privacy placeholder | B/account unknown不顯示A |
| Notification | account＋request/action namespace | cancel/isolate presentation context | B不顯示/開啟A內容 |
| Cache | account＋privacy class | evict/close A handles | B scan為0 A canary |
| Temporary/export | account＋expiry/protection | close handles/cleanup perpolicy | B不可讀A temp |
| Logs/diagnostics | redacted account event ID | finish A lifecycle event | 無raw A/B private content |

## 5. Release blocker

AIS-001至AIS-012任何一項失敗，都阻擋Foundation approval。不得以「canonical key看起來有namespace」忽略Search、Widget、Notification、cache、sync state或callback overlap。
