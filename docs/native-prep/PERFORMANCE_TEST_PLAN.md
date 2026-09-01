# Native Performance Test Plan

狀態：TEMPLATE ONLY；`FD-PERF-015`保持開放，沒有final performance budget。

## 1. 原則

- iOS 26是主要設計與驗收baseline。
- 真機Release build是launch、memory、energy、scrolling與CloudKit結論的必要證據。
- Simulator/Debug可找regression，但不可取代final baseline。
- 先保存raw samples、P50/P95與outliers，再由人工審查決定budget。
- Cloud/Weather/Health/AI不得阻塞first interactive Today。
- 測量不能使用production data/account/container。

## 2. Run metadata template

| Field | Required value |
|---|---|
| Run ID | `PERF-YYYYMMDD-device-build-sequence` |
| Test ID | `PERF-001`等 |
| Device | model、identifier、chip、RAM |
| iOS | version＋build number |
| App commit | full SHA |
| Xcode / Swift | version＋build |
| Build configuration | Release/Profile/Debug；optimization flags |
| Install state | fresh install、upgraded、warm cache |
| Account | synthetic test account/namespace |
| Dataset | fixture version/hash、10k/50k/100k counts |
| Network | offline/Wi-Fi/cellular profile/latency/loss |
| Thermal/battery | starting state、Low Power Mode、thermal state |
| Method | signpost、XCTest metric、Instruments template |
| Samples | warm-up count、measured N、discard policy |
| Result | raw values、P50、P95、max、failure count |
| Artifact | Instruments trace/log/report path |

## 3. Dataset profiles

| Profile | Canonical entities | Operations/history | Search corpus | Attachments | Purpose |
|---|---:|---:|---:|---:|---|
| Small | 100 | 1,000 | 100 | 10 metadata | smoke/control |
| Standard | 10,000 | 100,000 | 10,000 | 300 metadata | requiredbaseline |
| Search scale | 10,000 | 100,000 | 50,000 | 300 metadata | FTS/rebuild/memory |
| Migration | V1/V2/V3 10,000 | 100,000 | rebuild required | 300 metadata | upgrade/recovery |
| Conflict/Purge | 10,000 | 100,000 mixed states | 10,000 | purge cascade | sync stress |

## 4. Performance scenarios（16 cases）

| Test ID | Related REQ-ID | Setup | Steps | Metrics | Expected Result | Failure Condition | Evidence Required |
|---|---|---|---|---|---|---|---|
| PERF-001 | FD-PERF-001..004; FD-PERF-015 | Standard dataset；terminated app；offline | Launch 30 measured times | process start→first frame→first interactive Today；P50/P95 | local snapshot先呈現；不等cloud | cloud dependency、hang/crash、無signpost | XCTest metric＋signposts＋video/trace |
| PERF-002 | FD-PERF-001..004 | Standard；app in memory/background | Warm launch/foreground 50times | resume→interactive P50/P95 | state/navigation restoration可用 | repeated full rebuild或wrong account flash | signposts、state snapshots、samples |
| PERF-003 | FD-HOME-001..022; FD-PERF-003 | Standard；providers delayed/failed | Launch withCloud/Weather/Health/AI delayed | first interactive、provider task timing | core Today不被optional provider阻塞 | provider timeout卡首屏 | dependency timeline、network stubs、trace |
| PERF-004 | FD-NAV-001..022; FD-PERF-005 | Each tab stack preloaded | Execute100 typed navigations/back/modal | tap→stable destination P50/P95、hitches | independent stacks/state正確 | visible stall、stack reset、route race | signposts、UI test log、hitch trace |
| PERF-005 | FD-DATA-001..003; FD-PERF-006 | Standard canonical store | Create/update/complete/delete one entity 100times | action→durable commit P50/P95 | UI acknowledgement基於durable local result | ack before durability、long stalls | transaction/signpost samples、reopen proof |
| PERF-006 | FD-DATA-003; FD-PERF-006 | Standard＋1k batch plans | Execute bounded batch sizes | throughput、latency、rollback cost、memory | atomic/declared partial semantics保持 | batch為速度犧牲atomicity | DB trace、counts、memory graph |
| PERF-007 | FD-SEARCH-001..022; FD-PERF-007 | Cold 10k index/query cache | Execute fixed繁中/英/混合query set | query→first valid result P50/P95 | result正確且回canonical ID | speed快但漏/錯/跨帳號 | query oracle、timings、repository resolution |
| PERF-008 | FD-DATA-030; FD-PERF-007 | Cold 50k corpus | Same fixed query set＋rapid typing/cancel | first result、complete result、memory、cancel cost | correctness與responsiveness可重現 | stale query覆蓋新query、OOM | Instruments＋oracle＋cancellation trace |
| PERF-009 | FD-HOME-001..022; FD-PERF-008 | Today withmixed modules/signals | Apply100 small updates/large relevant updates | recomposition count、CPU、hitches | irrelevant changes不重排/動畫Home | recomposition storm、unstable ordering | SwiftUI/Instruments trace、state diffs |
| PERF-010 | FD-UI-001..016; FD-A11Y-004..005; FD-PERF-008 | Long lists、AX text sizes | Scroll prescribed traces portrait/landscape | hitch rate、FPS/frame time、memory | 可讀/hittable且無layout thrash | dropped frames伴隨重疊/操作失效 | animation hitch trace、snapshots |
| PERF-011 | FD-PERF-009..010 | Standard/Search scale | Run15min navigation/search/edit/sync | peak/steady memory、leaks、termination | memory回落且無unbounded store/cache | repeated flow線性成長或OS kill | Allocations/leaks trace、memory samples |
| PERF-012 | FD-PERF-011; FD-DATA-031 | All dataset profiles | Measurecanonical/index/oplog/backup sizes | bytes bystore/type、growth per1k ops | growth可解釋；derived可重建/compact | hidden duplicate canonical data、unbounded ledger | file/DB size manifest、row/page counts |
| PERF-013 | FD-MIG-001..011; FD-PERF-012 | V1/V2/V3 Migration profile | Normal migrate＋reopen；repeat30runs | duration P50/P95、disk/memory、integrity validation | 完整安全migration；時間數據可比較 | 超時導致unsafe shortcut或data loss | migration traces、checksums、resource metrics |
| PERF-014 | FD-DATA-030; FD-SEARCH-021; FD-PERF-012 | Delete 10k/50k derived index | Full rebuild＋incremental catch-up | duration P50/P95、CPU/memory/energy、correctness | canonical可用；rebuild可resume | rebuild阻塞core、漏資料或改canonical | rebuild logs、oracle、canonical hashes、trace |
| PERF-015 | FD-SYNC-020..026; FD-PERF-013..014 | Controlled CloudKit dev records/network | Upload/download/retry/conflict/purge batches | payload bytes、requests、retry/backoff、background time | idempotent/bounded/battery-sensitive | retry storm、oversized payload、silent incomplete | CK logs、network trace、operation/server counts |
| PERF-016 | FD-PERF-013..016; FD-WIDGET-001..007 | App write＋widget/background refresh | Executeconcurrency/cadence test overtime | energy、wakeups、lock wait、stale age | system-scheduled、bounded、no duplicate store | polling、lock contention、partial snapshot | Energy Log、signposts、snapshot generations |

## 5. Statistical procedure

1. 明確分開cold/warm/fresh-install/upgraded runs。
2. 先做不計分warm-up；計分sample數需在run metadata記錄。
3. 報P50、P95、max與failure count；不可只報average。
4. Outlier只可依事先規則排除，並保留原始值與理由。
5. 比較candidate A/B/C使用同device、OS、build mode、dataset hash、network及sample count。
6. Correctness failure優先於latency；錯誤但快速不得計優勢。

## 6. Budget decision gate

完成至少：主要真機、較低階候選真機、iOS 26明確build、Release/Profile build、Standard/Search/Migration profiles、16 cases的raw evidence與A/B/C比較後，才可提出`FD-PERF-015` final targets。本文不設定或暗示final數值。
