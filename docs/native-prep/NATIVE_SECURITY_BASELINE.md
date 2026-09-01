# Native Foundation Security Baseline

狀態：設計baseline；尚未實作或驗證。

## 1. Identity與account isolation

- Sign in with Apple使用stable Apple subject/identifier映射內部`FlowdayUserID`。
- Email、relay email、display name不得作primary key、namespace key或自動merge依據。
- Legacy Google與Apple identity只可經雙方control proof或批准migration token/process連結。
- 所有canonical、outbox、sync state、Purge Ledger、search、widget snapshot、notification state、cache及temporary export都必須帶account namespace。
- Account switch順序固定：freeze A → persist A pending state → stop A providers/sync → isolate/close A derived state → verify no active callback → initialize B。
- Credential revocation停止authenticated operations，但不得自動刪除local user data。

## 2. Secrets與Keychain

- Identity credential、refresh token、private keys及其他secret只能放Keychain或server-side secure infrastructure。
- Client bundle/repository不得包含production credential、service-role key或API secret。
- Keychain item以environment、account與purpose namespace；access group最小化。
- 不需要App Group前不共享Keychain；extension只取得最低必要capability。
- Secret scan是最低gate，不取代runtime log與binary inspection。

## 3. Canonical storage與CloudKit

- 正式使用者資料只有一個canonical local store。
- CloudKit Private Database只作該account的sync layer；Public Database不得保存私人生活內容。
- Development、staging/TestFlight與production container/schema明確隔離。
- Search index、Spotlight、Widget snapshot、AI context、cache皆為derived projection，可刪除重建。
- Derived corruption不得觸發canonical reset；canonical integrity uncertain進Safe Mode。

## 4. PrivacyClass enforcement

每個entity/field/action定義PrivacyClass，例如：

| Class | Example | Default handling |
|---|---|---|
| P0 Public/Non-personal | static help/feature metadata | 可一般處理 |
| P1 Personal | task title、course name、location | local/private cloud；diagnostics redacted |
| P2 Sensitive | private notes、relationships、precise routine | 不進Spotlight/recent preview，export需明示 |
| P3 Highly Sensitive | raw health、identity credential、secret | 最小存取；raw health不進Flowday canonical/AI/log |

- PrivacyClass由domain/schema定義，不由每個view自行猜。
- Provider、Search、Widget、Spotlight、Notification、AI、Export都必須在boundary檢查PrivacyClass。
- 未知class採較高保護，不採較低保護。

## 5. Logging與diagnostics

禁止記錄：

- OAuth／Apple identity token、authorization code、refresh token。
- 完整private note、task/assignment正文、精確私人位置。
- raw HealthKit samples或health identifiers。
- secret、Keychain payload、encrypted backup key。

允許的診斷優先使用：

- redacted internal ID/hash、schema version、counts、state enum、error category、timing bucket。
- OSLog privacy annotations及release-safe log levels。
- export diagnostics前再次content scan；不得將診斷變成隱藏analytics channel。

## 6. Backup與temporary files

- Export預設具版本、schema、entity/relation counts、checksum與authenticated encryption。
- Encryption policy需決定key derivation、user passphrase／platform key、wrong-key UX與lost-key不可恢復警告。
- Restore先在sandbox驗證checksum、authentication tag、schema、counts、relations、account ownership與preview。
- Restore不得預設destructive overwrite；commit failure保留原canonical dataset。
- Temporary files使用適當file protection、不可被一般backup意外收錄、分享完成或timeout後安全清理。
- 文件picker/share sheet暴露範圍需人工驗收；檔名與metadata不得洩漏private title。

## 7. Safe Mode

觸發：canonical metadata損壞、invalid relation、incomplete/unknown migration、integrity uncertain或無法安全辨識account namespace。

Safe Mode至少：

- 可查看可讀資料。
- 可做驗證過的export。
- 顯示redacted diagnostics與recovery options。
- 暫停Sync、AI與high-risk writes。
- 不自動drop/reset/delete canonical store。
- Derived index corruption只重建index，不升級為canonical loss。

## 8. Deletion與Purge invariants

- Soft-deleted content不出現在Today、Search、AI、Widget、Spotlight、Notification或normal navigation。
- Permanent delete清除canonical content、attachments及所有derived projections。
- Flowday-owned Purge Ledger只保存content-free marker、entity identity proof、generation與confirmation metadata。
- `purgeGeneration`、compaction floor、device watermark與full reconciliation防止stale-device resurrection。
- 落後floor的裝置在任何pending upload前先重建current cloud generation。
- Purge勝過stale edit/pending operation；ambiguous user work只能另行顯示，不可復活原entity。

## 9. Security acceptance gates

- Account A/B canary scan在所有stores為0 cross-account result。
- Log canary scan對token/private note/raw health為0 match。
- Search/Widget/Spotlight/Notification在delete/purge後為0 result。
- Tampered/wrong-key backup不得進canonical transaction。
- Safe Mode測試證明不會自動清DB。
- Repository及built app secret scan通過。
- 以上缺少真機／完整Xcode證據時，只能標NOT VERIFIED。
