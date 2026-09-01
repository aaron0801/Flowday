# Xcode / iOS 26 Environment Checklist

狀態：未驗證；目前只有Command Line Tools，不得將本表視為完成證據。

## 1. 人工安裝與帳號

- [ ] 從可信Apple來源安裝完整Xcode。
- [ ] 首次啟動Xcode並接受license／完成additional components。
- [ ] 安裝iOS 26 SDK與至少一個iOS 26 Simulator runtime。
- [ ] 以人工方式確認Xcode版本與build number，截圖或文字保存。
- [ ] 在Xcode登入批准的Apple Developer account。
- [ ] 選定Development Team；不得使用Legacy production signing資源。
- [ ] 決定新的bundle identifier、test bundle identifiers與future extension identifiers。
- [ ] 確認開發憑證、provisioning profiles及裝置註冊狀態。
- [ ] 準備至少兩個專用測試Apple IDs／iCloud accounts，不使用主要個人production資料。

## 2. CloudKit development環境

- [ ] 建立獨立CloudKit container，預設只啟用development environment。
- [ ] 驗證Private Database entitlement，不使用Public Database放私人內容。
- [ ] 記錄container identifier、Team、environment及schema owner；不要把credential/token寫進repo。
- [ ] 確認CloudKit Dashboard development存取與schema觀測權限。
- [ ] 準備account change、iCloud unavailable、quota/full、network offline測試方法。
- [ ] 定義production promotion需人工批准且Foundation phase禁止。

## 3. Hardware與OS矩陣

每筆證據必填：

| Role | Device | Chip / RAM | iOS version/build | Storage free | Account | Purpose |
|---|---|---|---|---:|---|---|
| Primary baseline | TBD | TBD | iOS 26 TBD | TBD | Test A | launch/navigation/performance |
| Second device | TBD | TBD | iOS 26 TBD | TBD | Test A | multi-device sync/stale device |
| Account isolation | TBD | TBD | iOS 26 TBD | TBD | Test B | A→B switch |
| Lowest target candidate | TBD | TBD | iOS 26 TBD | TBD | Test A | memory/energy/scrolling |

不得使用Simulator數字取代真機performance或energy結論。

## 4. Toolchain驗證

- [ ] `xcode-select`指向完整Xcode developer directory。
- [ ] `xcodebuild -version`與Xcode UI一致。
- [ ] `xcrun simctl list runtimes`包含指定iOS 26 runtime。
- [ ] 可建立、build、test一個空白throwaway SwiftUI sample；此sample不得放入Legacy repo。
- [ ] Swift與Swift Testing/XCTest版本已記錄。
- [ ] Instruments可開啟Time Profiler、Allocations、Energy Log、Core Data/SwiftData相關工具。
- [ ] OSLog/signpost與MetricKit測量方法可用。
- [ ] Network Link Conditioner或等價可控網路故障方法已批准。
- [ ] 可用低磁碟、disk-full、process kill、background suspension測試harness。

## 5. Repository建立前的人工決策

- [ ] 批准建立 `/Users/Aaron/Documents/Flowday-Native`。
- [ ] 批准初始化獨立Git repository。
- [ ] 批准未來建立private GitHub repository；確認remote名稱與存取權限。
- [ ] 批准branch protection、required review與no-force-push policy。
- [ ] 決定Xcode project/workspace名稱與target naming。
- [ ] 決定是否採多target、Swift Package boundaries或單project分層；不得只因樣板方便決定。
- [ ] 確認Architecture A/B/C仍為公平spike，A僅PREFERRED / PROVISIONAL。

## 6. Test data與故障harness

- [ ] 產生synthetic 10k domain entities；不得使用production export。
- [ ] 產生100k operation/history records。
- [ ] 產生10k/50k中英混合search corpus及expected result oracle。
- [ ] V1/V2/V3 migration fixtures具checksum、counts、relations與unknown fields。
- [ ] A/B兩帳號fixtures具有不同UUID namespace與canary內容。
- [ ] 兩裝置sync fixture含pending op、conflict、tombstone、purge generation/watermark。
- [ ] backup fixtures含encrypted、tampered、wrong-key、partial、old-schema cases。
- [ ] 所有fixture不得含真實私人內容、token、email或health data。

## 7. Security與privacy setup

- [ ] Keychain access group最小化；App Group未需要前不啟用。
- [ ] Development diagnostics預設redaction；release log level另行審查。
- [ ] 檔案保護class、backup exclusion與temporary directory lifecycle測試可執行。
- [ ] Privacy manifests／usage descriptions由實際feature gate決定，不預先索取權限。
- [ ] HealthKit、WeatherKit、AI、Widgets entitlement在其正式phase前不加入。

## 8. Environment exit criteria

只有以下全部完成，才可聲稱「可開始Native Foundation實證」：

- 完整Xcode、iOS 26 SDK/Simulator、至少一台iOS 26真機可用。
- 新bundle/container/signing完全不指向Legacy production。
- 兩測試帳號與多裝置流程可重現。
- synthetic datasets與failure harness可執行。
- repo/bootstrap獲人工批准。

這仍不代表`FD-DATA-020`或`FD-PERF-015`已關閉。
