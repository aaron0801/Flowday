# Sync and Purge Test Plan

狀態：TEST DESIGN ONLY；未建立CKSyncEngine/CloudKit implementation。

## 1. Recovery boundaries

必須分開但可reconcile的狀態：

1. Canonical entity transaction。
2. Flowday Operation Log／Pending Operations。
3. Conflict records與ancestor/client/server snapshots。
4. Purge Ledger／generation／compaction floor／device watermark。
5. CKSyncEngine serialized state／CloudKit change tokens。
6. Derived Search／Widget／Notification／cache projections。

CKSyncEngine不能成為Flowday business operation的唯一記憶。任一boundary遺失後都必須能偵測、重建或進Safe Mode，不可silent success。

## 2. Purge state machine

```text
Normal
  → Soft Deleted
  → Recently Deleted
  → Restore

Recently Deleted
  → Permanent Delete Requested
  → Local Inaccessible + Pending Purge
  → Purge Ledger Marker
  → Cloud Confirmed at purgeGeneration G
  → Derived/Attachment Cleanup
  → Tombstone Compaction after Safe Floor
```

落後compaction floor的裝置：

```text
Detect stale watermark
  → Freeze outgoing upload
  → Download current cloud generation + Purge Ledger proof
  → Rebuild canonical reconciled snapshot
  → Rebase/filter pending local operations
  → Reject operations targeting purged IDs
  → Resume safe upload
```

## 3. P0/P1 test matrix（20 cases）

| Test ID | Priority | Related REQ-ID | Setup | Steps | Expected Result | Failure Condition | Evidence Required |
|---|---|---|---|---|---|---|---|
| SYP-001 | P0 | FD-SYNC-002..005 | Online account；empty outbox | Create local mutation；disable network immediately | canonical＋pending op同transaction durable | entity存在但無op，或op存在無entity | transaction trace、entity/op IDs、restart snapshot |
| SYP-002 | P0 | FD-SYNC-004..006; FD-SYNC-025 | Pending op＋engine state | Kill/relaunch before/afterstate serialization | pending op與engine state可reconcile；不丟不重複 | operation lost/double upload/unknown success silent | boundary journal、serialized state hash、server records |
| SYP-003 | P0 | FD-SYNC-005..006; FD-ERR-012 | Server accepts mutation但client timeout | Retry sameoperation ID | server只有一個effect；client eventually ack | duplicate entity/history或永遠pending | operation ID/server record/audit count |
| SYP-004 | P0 | FD-SYNC-007..012 | Remote changes＋local no pending | Download batch；interrupt/retry | local transaction atomic、change token只在commit後advance | token前進但資料未commit或partial batch success | token/data transaction trace、counts |
| SYP-005 | P0 | FD-SYNC-013..017 | Common ancestor；A/B不同fields | Offline edit；sync A→B及B→A兩順序 | 3-way merge保留雙方field | record-level LWW丟任一field | ancestor/client/server/final snapshots |
| SYP-006 | P0 | FD-SYNC-014..017; FD-SYNC-026 | Same low-risk field；clock skew | Concurrent edits；run deterministic policy | 每次相同policy/result，並保留resolution evidence | 依device wall clock或隨機order改變 | policy ID、causal metadata、repeat results |
| SYP-007 | P0 | FD-SYNC-014..017; FD-SYNC-026 | Same high-risk field | Concurrent private note/deadline edits | 產生user-decision conflict，保存三版本 | 任一版本silent winner或被清除 | conflict record、UI/decision audit、redacted logs |
| SYP-008 | P0 | FD-SYNC-018..019; FD-DEL-002..008 | A soft delete；B stale edit | B reconnect/upload | 不在normal surfaces復活；明確delete/edit resolution | stale update清掉deleted state | final canonical/search/widget scan、conflict evidence |
| SYP-009 | P1 | FD-DEL-001..008 | Soft-deleted parent＋children | Restore online/offline；retry | 同stable IDs完整restore；單一operation chain | duplicate child、missing relation、new IDs | relation graph、operation IDs、surface result |
| SYP-010 | P0 | FD-DEL-009..017 | Entity＋attachments＋all projections | Request permanent delete；sync tocloud | local立即不可取得；pending visible；cloud confirm後全部清除且ledger保留content-free marker | content仍可搜尋/Widget/AI/attachment，或沒有ledger | purge transaction、all-surface scan、ledger marker |
| SYP-011 | P0 | FD-DEL-011..017; FD-SYNC-018..019 | Device B watermark G-5 offline；A active | A purge atG；cloud confirm；advance floor；B months later reconnect | B upload先freeze/full reconcile；purged ID永不出現 | B直接上傳old snapshot/pending op並復活 | ordered network trace、watermarks、cloud/local scans |
| SYP-012 | P0 | FD-DEL-017 | Multiple devices around floor | Compact tombstones belowfloor；reconnect device at/above/below floor | at/above可incremental；below必須full reconcile | below-floor device被允許incremental upload | floor comparison logs、path selection evidence |
| SYP-013 | P0 | FD-DEL-009..017; FD-SYNC-004 | B has pending update；A permanently purges sameID | Confirm purge then reconnect B | purge wins；pending op quarantined/rejected，不建立同ID新entity | pending op recreates entity或被silent丟棄無說明 | ledger/op reconciliation record、final scans |
| SYP-014 | P0 | FD-DEL-011..017; FD-SEC-007..012 | Purged sensitive entity | InspectPurge Ledger、logs、diagnostics、Cloud record | marker只有ID proof/generation/timestamps/namespace，無deleted content | title/note/attachment/body出現在marker/log | serialized marker、canary secret scan |
| SYP-015 | P0 | FD-DEL-013..017 | Many historical purges＋device watermarks | Compute safe floor；compact；new/old device sync | 只有所有required device policy允許的marker可compact；anti-resurrection仍成立 | 過早compact或ledger無界且無policy | compaction decision log、storage metrics、reconnect tests |
| SYP-016 | P0 | FD-SYNC-025; FD-ERR-013 | Delete/corrupt CKSyncEngine state；Flowday op intact | Relaunch；recover/download/reconcile | 不丟/重複business operation；必要時full reconcile | engine state loss被當全同步完成 | recovery boundary report、operation/server counts |
| SYP-017 | P0 | FD-AUTH-008..010; FD-SYNC-023 | Account A active sync＋pending | 執行AIS-001..012 freeze sequence | A完全停止後才initialize B | A callback/upload發生於B active window | monotonic lifecycle trace、callback canaries |
| SYP-018 | P0 | FD-SYNC-020..022; FD-ERR-010..013 | Upload/download batches | 在每個network/commit point suspend/kill/drop connection | bounded retry、idempotent、foreground data安全 | busy loop、battery-sensitive retry、partial/duplicate apply | fault matrix、retry schedule、energy/network trace |
| SYP-019 | P1 | FD-SYNC-021..024; FD-ERR-003..005 | iCloud unavailable、account disabled、quota full | Attempt core use與sync | Local core可用；pending durable；清楚non-destructive state | launch blocked、local data清除、誤報synced | UI/state evidence、pending counts、recovery result |
| SYP-020 | P0 | FD-SYNC-005..006; FD-ERR-012 | Duplicate upload/download/notification hints | Replay sameevents N times/out of order | Final state與single delivery相同 | history/entity duplicated或revision regression | replay seed、final checksum、operation history |

## 4. P0 resurrection acceptance sequence

必須用至少兩台真實iOS 26裝置或等價受控CloudKit test matrix保存完整證據：

1. B同步到generation `G0`，建立old snapshot及pending edit後離線。
2. A soft delete→Recently Deleted→permanent delete。
3. Cloud確認Purge Ledger marker於`G1`。
4. 所有normal/derived surfaces在A與cloud為0 result。
5. 經批准條件把compaction floor推進至高於B watermark。
6. B長時間後上線；第一個outgoing upload前必須被freeze。
7. B取得current generation/floor/ledger，full reconcile。
8. B舊pending op被quarantine/reject；不得重建相同canonical ID。
9. A、B、Cloud、Search、Widget、Notification、attachments全部掃描為0 content result。
10. 重啟與重試10次仍不復活。

任一步缺raw trace或可重現artifact，test不得標PASS。

## 5. Purge Ledger最小資料原則

允許欄位候選：account namespace、purged canonical ID或不可逆proof、entity type、purge generation、cloud confirmation、compaction eligibility、operation ID、必要version metadata。

禁止：title、note、assignment body、attachment content、raw health、email、provider token或可避免的私人metadata。
