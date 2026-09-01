# Persistence Architecture Spike Test Plan

狀態：TEST DESIGN ONLY；未安裝GRDB、未建立SwiftData/Core Data schema、未執行Apple platform測試。

## 1. 候選架構

| Candidate | Canonical Store | Sync | Search |
|---|---|---|---|
| A | SwiftData/Core Data單一canonical model | CKSyncEngine＋CloudKit Private DB | GRDB/SQLite FTS derived/disposable index |
| B | GRDB/SQLite canonical | CKSyncEngine＋CloudKit Private DB | 同canonical DB內受控search structures；仍不可讓FTS row取代entity |
| C | SwiftData/Core Data單一canonical model | CKSyncEngine＋CloudKit Private DB | 不使用GRDB；以公平可行的native query/index策略達成相同search contract |

Architecture A目前只標`PREFERRED / PROVISIONAL`。每個候選都必須執行同一組36個scenario，合計108個candidate executions；失敗不得以workaround改寫acceptance。

## 2. 固定dataset

- 10,000 domain entities：Task 4,000、Event 1,000、Course 300、CourseSession/occurrence 1,500、Assignment 1,200、ScheduleBlock 800、Reminder 700、Attachment metadata 300、其他200。
- 100,000 operation/history records：含pending、acked、retry、conflict、soft delete、purge marker與migration journal。
- 50,000 search corpus另含繁中、英文、中英混合、emoji、location/person/help/settings/actions。
- Account A/B各有獨立UUID namespace及canary字串。
- Schema V1/V2/V3 fixtures具有expected checksum、entity counts、relations及unknown/new fields。
- 所有資料synthetic，不得使用production export。

## 3. Evidence格式

每次執行保存：Candidate、Test ID、app commit、Xcode/build、device/Simulator、iOS build、configuration、dataset hash、steps log、result、failure injection point、pre/post checksum、counts、duration、memory、artifact links。只有recorded evidence才算PASS。

## 4. 完整測試矩陣

| Test ID | Priority | Related REQ-ID | Setup | Steps | Expected Result | Failure Condition | Evidence Required |
|---|---|---|---|---|---|---|---|
| PST-001 | P0 | FD-DATA-001..019; FD-PERF-015 | Empty store；10k deterministic fixture | Seed in bounded batches；close/reopen；enumerate all types | Exactly 10k canonical entities；IDs/relations/checksum一致 | missing/duplicate/cross-type row；reopen改變資料 | seed manifest、counts、checksum、duration、DB size |
| PST-002 | P0 | FD-SYNC-004..006; FD-PERF-016 | PST-001＋100k op/history | Insert mixed operation states；restart；query pending/history | 100k完整；pending順序與idempotency keys可恢復 | op遺失、重排破壞causality、startup不可用 | operation counts by state、query plans、restart log、memory |
| PST-003 | P0 | FD-DATA-001..004 | Clean account A | Create everycanonical type withstable UUID | Durable read-after-reopen；defaults/PrivacyClass正確 | create只在memory、ID變動、default錯誤 | transaction log、fixture diff、post-reopen snapshot |
| PST-004 | P0 | FD-DATA-001; FD-DATA-015 | 10k store | Read by ID、type/date/index、relations、includeDeleted option | Repository回正式entity；stable deterministic ordering | 查不到存在row、讀到他帳號或deleted normal row | query output hash、account canary scan |
| PST-005 | P0 | FD-DATA-007..010 | Existing typed entities | Update one field thenmultiple fields；reopen | 未修改field/unknown field保留；revision/op正確 | whole-record overwrite、unknown field消失 | before/after canonical JSON snapshot、op record |
| PST-006 | P0 | FD-DEL-001..008 | Normal entity withattachment/reminder projections | Soft delete；query normal/trash；restore | normal surfaces為0；trash可讀；restore同ID/relations | derived surface仍顯示或restore產生新ID | surface scan、counts、ID/checksum evidence |
| PST-007 | P1 | FD-DATA-003; FD-ERR-011 | 10k store；1k mutation batch | Batch create/update/delete混合；注入單row validation error | 定義為atomic的batch全回滾；可分批者明示partial result | 顯示全成功但有缺漏；不可解釋partial commit | batch manifest、failure row、pre/post checksum |
| PST-008 | P0 | FD-DATA-003; FD-SYNC-002..005 | Entity＋child＋reminder＋outbox | Single transaction更新canonical、child、history、outbox | 全部一起commit並durable | 任一store只commit一半 | transaction ID、all-store snapshot、restart verification |
| PST-009 | P0 | FD-MIG-006; FD-ERR-006 | PST-008 fixture | 在每個write phase throw/constraint failure | 全部回到pre-transaction state；可安全retry | partial canonical/outbox/history或double apply | injection matrix、pre/post checksum、retry result |
| PST-010 | P0 | FD-OPS-006..007; FD-ERR-013 | Long atomic write | Force terminate app duringpre-commit/commit boundary；relaunch | 只有old或new完整state；無half-visible state | partial relation、corrupt store、silent reset | kill timestamp、OS/process log、reopen integrity report |
| PST-011 | P1 | FD-DATA-003; FD-PERF-016 | App writer＋read-only simulated extension | Writer holds transaction；reader repeatedlyreads snapshot | Reader只見old或new committed snapshot，不見partial | dirty/partial read、deadlock、另一canonical copy | timestamped read/write trace、lock metrics |
| PST-012 | P0 | FD-MIG-001..011 | Valid V1 fixture | Backup/checkpoint；migrateV1→V2；validate/reopen | counts/relations/unknown fields符合V2 oracle | data loss、ID churn、migration重跑 | fixture hash、journal、before/after counts/checksum |
| PST-013 | P0 | FD-MIG-001..011 | Valid V2 fixture | MigrateV2→V3；validate/reopen | V3 invariant成立且舊資料可讀 | unmapped rows、default誤蓋user data | migration report、schema metadata、oracle diff |
| PST-014 | P0 | FD-MIG-001..011 | V1 fixture | Direct supportedupgrade path V1→V3或sequential coordinator | 結果等價於V1→V2→V3 oracle | 路徑不同導致資料差異 | both-path checksums、normalized snapshot diff |
| PST-015 | P0 | FD-MIG-003..009; FD-MIG-012 | V1/V2 fixtures | Createpre-migration checkpoint；故意破壞working copy | Checkpoint完整、account/schema/dataset identity可驗 | checkpoint不可開、指向錯account或無integrity proof | checkpoint manifest、restore dry-run、hash |
| PST-016 | P0 | FD-MIG-003..009; FD-TEST-019 | Instrumented migration phases | 在prepare/copy/transform/validate/commit逐點kill app | Relaunch能resume或rollback；原資料始終可開/export | loop、partial accept、自動清DB | phase-by-phase kill matrix、journal、reopen screenshots/logs |
| PST-017 | P0 | FD-MIG-006..009 | Invalid relation/unsupported value fixture | 觸發migration failure；選rollback；再reopen舊schema | 舊dataset保持；failure reason可診斷且redacted | 舊資料也損壞、無法retry/export | before/after checksum、error category、Safe Mode state |
| PST-018 | P0 | FD-MIG-003..010 | Kill/crash output fromPST-016 | Reopen 10次；讀全部entity；再次attempt migration | 不重複實體/op；state machine deterministic | 每次reopen新增資料或卡死 | ten-run counts、journal transitions、idempotency IDs |
| PST-019 | P0 | FD-MIG-010; FD-DATA-015 | V3 row帶future/unknown fields；old-compatible reader | Read/update known field；round-trip；V3 reopen | Unknown fieldsbyte/semantic-equivalent preserved | 舊writer清掉新field | raw payload diff、known-field diff、fixture hash |
| PST-020 | P0 | FD-DATA-016; FD-SEARCH-021 | Healthy canonical＋derived search DB | Corrupt/deleteindex；launch/search；request rebuild | Canonical checksum不變；index重建；search恢復 | app刪canonical、search成唯一source、永遠無法rebuild | pre/post canonical hash、rebuild log/result oracle |
| PST-021 | P0 | FD-ERR-015..017 | Canonical metadata damage/invalid relation | Launch；integrity check；attempt safe read/export | Enter Safe Mode；sync/AI/high-risk writespaused；不reset | 自動drop、盲目sync corruption、無export | Safe Mode UI/state、blocked action logs、export validation |
| PST-022 | P0 | FD-MIG-012..018; FD-SEC-013 | 10k dataset | Export encrypted backup；verifychecksum/auth tag/counts/relations | Export可驗、無token、wrong account不可誤認 | plaintext sensitive temp、checksum不符仍接受 | backup manifest、crypto metadata、secret scan、counts |
| PST-023 | P0 | FD-MIG-012..018 | Valid/tampered/wrong-key/old-schema backups | Import to sandbox；validate；previewmerge/new dataset；commit valid only | Invalid cases不碰canonical；valid commit atomic | preview已寫正式store、tampered file被接受 | sandbox report、canonical pre/post hash、user choice record |
| PST-024 | P0 | FD-MIG-014..016; FD-ERR-006 | Valid restore＋failure injection | 在decrypt/parse/validate/commit各phasekill/fail | Original dataset仍可正常開；retry無duplicate | destructive partial overwrite | injection matrix、original checksum、retry counts |
| PST-025 | P0 | FD-AUTH-006..010; FD-ERR-014 | Account A/B fixture | 執行AIS suite全部cases | B對A所有stores0可見；A pending不進B | 任一canary跨界或A callback在Bactive | AIS report、namespace scan、callback trace |
| PST-026 | P0 | FD-SYNC-002..012 | Offline device＋10k store | create/update/complete/reschedule/delete/restore；restart；reconnect | 每項durable、依operation順序sync、無silent overwrite | restart遺失、remote覆蓋pending、duplicate apply | op log、pre/post snapshots、server ack trace |
| PST-027 | P0 | FD-SYNC-013..017; FD-SYNC-026 | Common ancestor；A/B不同fields | Offline mutate；clock skew；sync both orders | 3-way merge保留兩方field | record-level LWW或依device clock丟資料 | ancestor/client/server snapshots、both-order result |
| PST-028 | P0 | FD-SYNC-014..017; FD-SYNC-026 | A/B same low/high-risk fields | Sync withskewed clocks；resolvepolicy/UI | low-risk deterministic且可解釋；high-risk保留三版本等user decision | timestamp silent winner、版本遺失 | conflict record、policy trace、UI evidence |
| PST-029 | P0 | FD-DEL-009..017; FD-SYNC-018..019 | Two devices；B belowfuture floor | A permanent purge/cloud confirm/compact；B reconnect | Purge wins；B先full reconcile再upload；entity永不復活 | purged UUID出現在canonical/search/cloud或B直接upload | Purge Ledger/generation/watermark trace、all-surface scan |
| PST-030 | P0 | FD-DATA-030; FD-SEARCH-001..022 | 10k/50k mixed-language corpus | Cold build；incremental update/delete/restore/purge；delete DB；full rebuild | Result oracle一致；只回canonical ID；account隔離 | canonical loss、deleted result、wrong account、unrebuildable | timings、result precision set、canonical checksum |
| PST-031 | P0 | FD-DATA-031; FD-TEST-022 | App＋future widget/background reader | App write while readersrefresh；terminate/reopen | no partial visibility/deadlock；stale snapshot有version且會refresh | extension建立另一store、dirty read、lock hang | concurrency timeline、store identity、snapshot version |
| PST-032 | P1 | FD-PERF-001..016 | Release build；fixeddevices/datasets | Runlaunch/nav/write/search/scroll/memory/size/migration/rebuild | 產生P50/P95 raw evidence；不先套final門檻 | 只報「順」、缺device/build/dataset或hide outliers | Instruments/signposts/raw samples/statistics |
| PST-033 | P0 | FD-SYNC-004..006; FD-SYNC-025 | Pending operations＋serialized sync state | Mutate；persist；kill before/after engine state save；relaunch | Flowday op與engine state皆可恢復；不丟/重複 | mutation只存在engine memory或double upload | dual-boundary journal、operation IDs、server records |
| PST-034 | P1 | FD-DATA-004..006; FD-SYNC-020 | All canonical types＋Cloud mapping fixture | Encode/decode CKRecord mapping；change tag round-trip | Stable UUID/external binding完整；provider fields不進Domain | ID變動、lossy mapping、CKRecord污染entity | round-trip diff、schema mapping table |
| PST-035 | P0 | FD-ERR-006; FD-OPS-006..007 | Nearly full disk/quota harness | Attempt single/batch write、migration、backup、index rebuild | Canonical write atomic；錯誤可理解；derived failure可retry | partial commit、自動reset、誤報成功 | disk metrics、pre/post checksum、error state |
| PST-036 | P0 | FD-DATA-001..003; FD-PERF-001..004 | 10k/100k release fixture | Cold launch/reopen 30times；first query/writeafterrestart | local snapshot可用、不需cloud；counts/checksum穩定 | startup依賴network、每次repair、資料漂移 | 30-run results、launch signposts、integrity hashes |

## 5. Architecture-specific observations

### A — SwiftData/Core Data canonical＋GRDB derived

- 證明SwiftData/Core Data只有一套正式entities；不可另建第二套Core Data tables。
- 額外要求Search DB physically delete/rebuild及canonical checksum不變。
- 評估雙database transaction/recovery boundary、index lag、App/Widget coordination成本。

### B — GRDB canonical＋CKSyncEngine

- 證明CKRecord mapping、change tracking、migration ergonomics與Swift concurrency不造成自製框架風險。
- FTS即使同database，也不得成為authoritative entity representation。
- 評估Widget/read concurrency、manual relationship/inverse/delete rule負擔。

### C — SwiftData/Core Data canonical＋無GRDB

- 必須以同一50k corpus滿足search correctness/rebuild/privacy contract，不可縮小需求取得優勢。
- 評估tokenization、ranking、incremental update、corruption isolation是否足夠。
- 若沒有獨立index，仍需證明search schema/migration不傷canonical內容。

## 6. Scoring與決策門檻

| Criterion | Weight | Automatic reject condition |
|---|---:|---|
| Canonical data safety / recovery | 25 | 任一不可解釋資料遺失或partial commit |
| Account isolation | 15 | 任一cross-account exposure/write |
| Purge anti-resurrection | 15 | stale device可復活purged entity |
| Migration / backup / Safe Mode | 15 | failure需reset canonical store |
| Sync/conflict mapping | 10 | same-field或pending mutation silent loss |
| Search correctness/rebuild | 8 | index不可刪重建或成為source of truth |
| Performance/energy/size | 7 | 缺raw真機證據或不可接受scale behavior |
| Complexity/maintenance | 5 | recovery boundaries無法清楚document/test |

分數不能抵銷P0 reject condition。完成108次candidate execution與實機證據前，`FD-DATA-020`保持開放。
