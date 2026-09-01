# Flowday Native Repository Bootstrap Plan

狀態：PREPARATION ONLY — NOT EXECUTED

Legacy Reference SHA：`50967dca15914a8114c49958faee1943390c4a76`

Legacy Audit Commit：`fe95ef494ed8c8afd221b4d7b02b4dd56805ef1e`

## 1. 目的與不可跨越的邊界

未來 Native app 必須建立在獨立路徑：

`/Users/Aaron/Documents/Flowday-Native`

並與 Legacy PWA：

`/Users/Aaron/Documents/Flowday`

完全分離。本文件只定義未來人工批准後的 bootstrap 步驟；目前沒有建立資料夾、Git repository、GitHub repository或Xcode project。

禁止：

- 將 Native project 建在 Legacy repository內。
- 複製 `.git`、PWA branch history、HTML、CSS、JavaScript、Service Worker、Supabase implementation或Google OAuth implementation。
- 讓Native repository把Legacy repository當submodule、package dependency或runtime data source。
- 在bootstrap期間連線Legacy Supabase production或匯入未審查的production資料。
- 在完整Xcode/iOS 26驗證前把Architecture A或performance budget標成FINAL。

## 2. 未來bootstrap gate

只有全部滿足才可執行：

1. 人工批准本Preparation Pack。
2. 完整Xcode與iOS 26 SDK/Simulator runtime可用。
3. Apple Developer Team、development signing與獨立bundle identifier已決定。
4. 獨立CloudKit development container及測試Apple IDs已準備。
5. 明確批准建立 `/Users/Aaron/Documents/Flowday-Native` 與獨立Git repository。
6. 確認Legacy production資料存在性及migration eligibility；未知時不可連production猜測。
7. Foundation branch名稱、commit規則與no-deploy/no-production規則已確認。

## 3. 預計repository properties

| Property | Decision |
|---|---|
| Local path | `/Users/Aaron/Documents/Flowday-Native` |
| Git | 全新獨立repository，沒有Legacy PWA Git history |
| GitHub | 未來獨立private repository；本階段不建立 |
| Language | Swift |
| UI | SwiftUI |
| Primary baseline | iOS 26 |
| Initial branch | `codex/flowday-native-foundation-spike` |
| Cloud | CloudKit Private Database development environment only |
| Canonical persistence | PREFERRED / PROVISIONAL；由A/B/C spike決定 |
| Search | 若使用GRDB，只能是derived/disposable index |
| Production access | Foundation期間禁止 |

## 4. 預計目錄結構與責任

```text
Flowday-Native/
├── App/
├── Core/
├── Domain/
├── Data/
├── Sync/
├── Search/
├── Modules/
├── DesignSystem/
├── System/
├── Tests/
└── docs/
```

### App

- Composition root、app lifecycle、scene wiring、dependency injection與top-level tab shell。
- 組裝Today／Plan／Inbox／My、Global Search、Global Quick Capture。
- 不放domain rules、SQL、CloudKit record mapping或provider-specific business logic。

### Core

- Identity、account namespace、permissions/privacy contracts、typed routing、operation/change set、common state/error model、clock/UUID abstractions。
- 只放跨feature且穩定的contracts/value types；不得變成無邊界的utilities雜物箱。
- 不直接importSwiftUI presentation、CloudKit、HealthKit、WeatherKit或GRDB。

### Domain

- Task、Event、ScheduleBlock、Routine、Goal、Context、Signal、Memory、Reminder、Attachment、ExternalBinding及School domain types/rules。
- 純Swift domain semantics、validation、stable IDs、local-date/timezone rules、conflict sensitivity metadata。
- 不依賴Data、Sync、Search、Modules、System或Apple provider frameworks。

### Data

- Canonical repository implementation、transactions、schema/migrations、operation log、pending operations、backup/restore、integrity validation、Safe Mode read path。
- 只能有一個canonical persistence authority。
- 不可把CloudKit或Search index當canonical store。

### Sync

- CKSyncEngine orchestration、CloudKit mapping、outbox/pending operations、3-way merge、conflict records、Purge Ledger、generation/floor/watermark/full reconciliation。
- Flowday operation recovery boundary必須與CKSyncEngine serialized state分開定義。
- 不得直接控制SwiftUI或在provider callback內繞過canonical repository寫第二套資料。

### Search

- Derived index schema、indexer、query parsing/ranking與rebuild coordinator。
- Search result只回canonical entity ID、type及非authoritative snippet；正式內容回Repository取得。
- 整個Search DB可刪除重建，不得持有唯一正式資料。

### Modules

- Feature application/use-case與presentation邊界：Tasks、School、Environment、Health、Fitness、Work、Personal等。
- Module透過Core/Domain contracts及application services取得能力。
- Module間不得互相import具體implementation；共享行為下沉Domain/Core contract。

### DesignSystem

- Tokens、typography、spacing、components、accessibility defaults、snapshot fixtures。
- 不擁有business state、repository或provider。

### System

- Apple platform adapters與external provider adapters：Auth、Calendar、Reminder、Health、Environment、AI、Notification、Entitlement。
- Provider DTO不得滲入Domain entity；用mapping/binding隔離。
- Raw HealthKit資料不得建立Flowday shadow canonical store。

### Tests

- Unit、Integration、Persistence、Migration、Sync、Conflict、Purge、Account Isolation、Offline、Search、Backup/Restore、UI、Navigation、Accessibility、Snapshot、Performance、Chaos。
- Fixtures需標示schema version、account、privacy class、dataset size及expected checksum。

### docs

- Master spec snapshot/reference、architecture decisions、REQ traceability、spike reports、performance evidence、security model及release gates。
- 不以README聲稱未經測試的完成狀態。

## 5. Dependency direction

允許的主要方向：

```text
App ──> Modules ──> Domain
 │         │          ▲
 │         └────> Core│
 ├──> Data ───────────┤
 ├──> Sync ───────────┤
 ├──> Search ─────────┤
 ├──> System ─────────┘
 └──> DesignSystem
```

實際組裝只在App composition root。Domain/Core定義內向contracts，外層Data/Sync/Search/System提供implementation。

## 6. 禁止的跨層dependency

- `Domain → Data/Sync/Search/System/Modules/App/SwiftUI/CloudKit/HealthKit/WeatherKit/GRDB`。
- `Core → feature module concrete types`。
- `Modules → another Module concrete implementation`。
- `Modules → CKRecord/ModelContext/SQL/HealthKit samples`。
- `Search → direct authoritative writes`。
- `Sync → SwiftUI view state`或直接建立第二份canonical entity table。
- `System provider → canonical database`；provider response必須經application use case/repository policy。
- `DesignSystem → Domain repository/provider`。
- Widget/App extension自行建立另一套正式store。
- AIProvider直接寫canonical repository；只能回proposal/change set，由policy/preview/commit流程處理。

## 7. 未來bootstrap執行順序（本次未執行）

1. 建立獨立資料夾與Git repository。
2. 建立Foundation branch；記錄空白baseline commit。
3. 由完整Xcode建立SwiftUI app與test targets。
4. 建立目錄/targets及dependency guard tests。
5. 先加入Core/Domain contracts與最小App shell，不加入完整功能。
6. 建立A/B/C persistence spike harness與synthetic dataset。
7. 完成實機／Simulator evidence後才提出architecture decision。
8. 人工審查Foundation reports；通過前不得進Task Vertical Slice。

## 8. 回復與隔離策略

- Bootstrap每個commit單一目的、可revert。
- CloudKit只用development container/test accounts；production schema不動。
- 若Xcode project生成錯誤，回復該獨立repository的單一commit，不影響Legacy repository。
- Legacy Reference SHA只供requirements/forensics比對，不作Git ancestry或source merge base。

## 9. Preparation階段發現的待決問題

以下是人工審查候選，不在本文自行定案：

1. **Purge compaction device-retirement policy**：若裝置永久不再回來，何時可把它排除於safe floor計算；必須同時保持stale-device anti-resurrection。
2. **Sign in with Apple與iCloud account change關係**：SIWA identity未變但iCloud account改變時，local vault、CloudKit namespace、freeze及user choice流程需要明確state machine。
3. **Backup encryption/key recovery**：passphrase、Keychain-wrapped key、跨裝置restore、失鑰與分享UX尚需決策。
4. **Attachment binary authority/storage**：CloudKit Asset、local file、external binding的ownership、checksum、backup、purge與quota策略尚需spike。
5. **Target/package boundary**：目錄邊界已定，但Xcode targets與Swift Packages的實際拆分需依build/test/extension需求決定。
6. **Legacy migration eligibility**：production資料存在性與合法identity proof未知；不得先建migration bridge。
7. **Architecture C search feasibility**：不用GRDB仍須公平通過50k繁中/混合語言、corruption及rebuild契約，不能降低search需求。

目前沒有發現與已批准Master Specification直接互斥的新Requirement；`FD-DATA-020`與`FD-PERF-015`仍保持開放。
