# Flowday Legacy Bug Regression Matrix

版本：2026-08-25

來源基準：Legacy PWA `50967dca15914a8114c49958faee1943390c4a76`、完整39-commit歷史、目前tests與Master Specification v1.0 RC

目的：把舊技術故障轉成Native產品invariant與可重建測試；Legacy JS test不算Native pass。

## 1. 使用規則

- `Fixed in Legacy` 只代表目前自動化證據通過；未做實機／live provider時不得寫成全面驗收。
- Root Cause 只採source、commit diff或test能支持的結論。無法完整證明時明寫「推定／證據不足」。
- Native Regression Test是下一階段測試契約，不是本階段已建立的XCTest。
- PWA專屬原因（Service Worker、hash route、Google PKCE）不逐行搬到Swift；只遷移其資料安全、navigation、versioning、identity invariant。

## 2. 最高風險回歸摘要

1. Account switch時舊runtime沒有先freeze/release，存在A sync/realtime與B initialization短暫重疊的順序風險。
2. Purge只有RPC/tombstone，沒有Purge Ledger/generation/compaction floor；無法抵抗幾個月後上線的stale device復活資料。
3. local pending mutation被remote pull/echo覆蓋是歷史高風險區；雖有unit regression，真實多裝置尚未驗證。
4. migration的resume/checksum已有測試，但沒有真實process kill、disk failure或old-client/new-field round trip。
5. Google OAuth callback/PKCE/return route曾反覆修正；Native雖改Apple identity，仍須保留「一次交換、正確environment、session restore不丟local data」invariant。
6. Timetable/Home/Calendar語意曾多次回歸：Sunday→Monday、ended class、course污染Calendar、週末欄與窄螢幕。
7. Service Worker stale cache是PWA-only，但抽象後仍是「app/version/state migration後不得顯示舊UI解讀新資料」。

## 3. Legacy → Native Bug Regression Matrix

| Bug ID | Old Bug | Legacy evidence / Current state | Root Cause | Product Invariant | Native REQ-ID | Native Regression Test |
|---|---|---|---|---|---|---|
| LBUG-001 | 返回按鈕不可按、遺失或被safe area遮住 | `9069cc0`; `50967dc`; router/navigation tests目前通過；無實機 | route history、overlay stack與responsive header曾分散管理 | detail hierarchy永遠有可操作Back；iPhone edge swipe維持標準語意且不被overlay破壞 | FD-BUG-010; FD-NAV-008..014 | XCUITest：每個typed destination以按鈕與edge swipe各返回一次；含sheet覆蓋、safe-area、重啟state restoration |
| LBUG-002 | Cancel／Close按了不生效 | navigation-contract與browser flows目前通過；歷史commit `9069cc0` | modal/overlay dismissal與route mutation耦合，handler或focus cleanup可漏掉 | Cancel只放棄未commit draft；Close關閉資訊surface；兩者必須有可見可點操作 | FD-NAV-011..014; FD-INT-010..014 | UI test：編輯dirty draft按Cancel不改canonical；Close不觸發save；重複present/dismiss 30次 |
| LBUG-003 | 部分Button沒有綁定、看似可按卻無行為 | empty-state/button binding tests、`1920d4a`、`50967dc` | markup與事件綁定分離，條件render後可能漏bind | 所有可見action都有handler、disabled reason或明確非interactive樣式 | FD-INT-001..009; FD-BUG-013 | View contract test枚舉Button accessibility identifiers；逐一tap並assert action/state或disabled explanation |
| LBUG-004 | 文字超出容器 | `de28813`; responsive tests；Chromium通過、Dynamic Type未驗 | fixed width/min-width與長字串未共同約束 | 內容在窄iPhone與最大Dynamic Type可reflow、wrap/truncate，不遮操作 | FD-BUG-001; FD-COURSE-033; FD-A11Y-004 | Snapshot矩陣：320/375/430pt、繁中長課名、AX5文字、light/dark；assert無clip/overlap |
| LBUG-005 | 卡片／格子重疊 | course editor/timetable CSS修正；`50967dc` | dense CSS grid加固定row/column尺寸 | 卡片與controls不可重疊；layout可垂直延展 | FD-BUG-001; FD-BUG-006; FD-COURSE-032..034 | SwiftUI visual regression＋hit-test：每個frame不相交，所有controls可觸及 |
| LBUG-006 | 課表格子黏在一起、資訊密度過高 | `4221918`; `1920d4a`; `50967dc`; timetable E2E通過 | 週視圖預設、窄viewport固定欄寬及缺少segment分區 | iPhone預設Today；週視圖仍可讀、間距與欄位語意清楚 | FD-BUG-008; FD-COURSE-027..033 | UI test：首次開啟顯示Today；切Week後1–9節可scroll且不重疊 |
| LBUG-007 | 週課表一到五顯示不完整 | timetable tests目前通過 | column sizing/overflow strategy在iPhone截斷weekday | Mon–Fri皆可到達；不可用裁切假裝顯示完整 | FD-COURSE-030; FD-COURSE-032; FD-BUG-009 | XCUITest在最小iPhone依序選Mon–Fri並驗證各日資料；portrait/landscape |
| LBUG-008 | 有六日課程時週末不顯示或浪費空間 | `1920d4a`; `50967dc`; explicit weekend tests通過 | 固定Mon–Fri schema或永遠七欄均不符合conditional weekend | 無週末課時不浪費主要空間；存在週末課時六日可見且可操作 | FD-COURSE-031; FD-BUG-009 | fixture A無週末assert無segment；fixture B有六/日課assertweekend segment及正確occurrence |
| LBUG-009 | 星期日錯把星期一標成「今天下一堂」 | `50967dc`; preclass service tests目前通過 | generic future lookup跨越local day，沒有TodayNextClass邊界 | TodayNextClass只描述今天；TomorrowFirstClass獨立 | FD-COURSE-045; FD-BUG-004 | frozen clock：Sunday各時段皆不以Monday標TodayNext；Monday可由TomorrowFirstClass顯示 |
| LBUG-010 | 已下課課程仍顯示為下一堂 | preclass tests目前通過 | 比較start time而未正確處理current/end time或stale projection | Current維持到end；ended session不得當upcoming | FD-COURSE-043..045; FD-BUG-004 | table-driven clock：start前、進行中、end瞬間、end後；assert三種class selector |
| LBUG-011 | 固定課程污染一般Calendar | `50967dc`; `calendarAgendaItems`與agenda tests通過 | recurrence materialization共用generic agenda/event projection | 一般Calendar預設只含personal event、exam、official school event；固定課程留在School/Timetable | FD-COURSE-037..038; FD-BUG-003 | repository fixture同時含course/event/exam/school；Calendar query排除course，Timetable仍取得course |
| LBUG-012 | 「下一堂課」概念混用今天、明天、目前課程 | `50967dc`; preclass tests | 單一nextCourse API承擔三種產品語意 | CurrentClass、TodayNextClass、TomorrowFirstClass為不同query/type | FD-COURSE-045 | compile-time/domain test：三個query各自回傳；after-final-class TodayNext=nil、TomorrowFirst可有值 |
| LBUG-013 | 課程時間顯示成「晚上20:27」等混合格式 | date/course tests；RC明列regression | 手寫day-period字串與24-hour formatter重複套用 | 完全遵守locale與system 12/24 preference，不混搭 | FD-COURSE-046; FD-BUG-007 | Locale `zh-Hant-TW`，12h/24h各snapshot；禁止regex命中「上午/下午/晚上 + 13–23時」 |
| LBUG-014 | odd/even週在缺semester anchor時猜測 | course schedule tests | recurrence engine以calendar week替代academic anchor | anchor缺失必須顯示validation，不得產生猜測occurrence | FD-COURSE-012..013 | domain test：無anchor回validation error且zero occurrences；有anchor跨年仍正確 |
| LBUG-015 | 改期後occurrence變成另一筆、exception失聯 | course schedule tests | 用materialized date當identity，而非original occurrence identity | occurrence ID由rule＋original local date穩定決定，reschedule不換identity | FD-COURSE-014..015; FD-COURSE-022..024 | 同一occurrence改時間/教室/跨query range仍同ID；重算兩次idempotent |
| LBUG-016 | 課程exception改type後殘留隱藏replacement欄位 | course schedule tests | UI只隱藏不清理舊payload | exception type transition須原子清除不適用欄位 | FD-COURSE-020..021 | cancel→reschedule→location change逐步驗schema；禁止obsolete fields持久化 |
| LBUG-017 | Google OAuth callback在base path／staging失敗 | `9069cc0`; `9bb95ca`; auth與staging tests | callback URL、GitHub Pages base path與environment route不一致 | auth callback必須綁正確environment，失敗可恢復且不丟local data | FD-BUG-012; FD-AUTH-001..003; FD-ERR-008 | Native SIWA測試替代：wrong callback/environment拒絕；reauth後回合法route且local snapshot不變 |
| LBUG-018 | PKCE code被重複交換 | `9069cc0`; auth callback tests | bootstrap、auth listener、router可同時處理同一callback | 單一auth transaction只consume一次；重試具idempotent guard | FD-BUG-012; FD-AUTH-001..003 | inject相同credential callback兩次；identity exchange service只被呼叫一次且無loop |
| LBUG-019 | 登入後返回錯頁或非法return route | auth route whitelist tests | 未驗證的returnTo/hash state直接復原 | 只restore已註冊typed destination；非法／跨帳號route回安全首頁 | FD-NAV-015..016; FD-BUG-012; FD-AUTH-006 | valid deep link復原；unknown route、A-owned entity route登入B時都回安全root |
| LBUG-020 | OAuth/session錯誤顯示raw provider資料或洩漏token | auth public-error與secret tests通過 | provider error直接串到UI/log的歷史風險 | user-facing error可行動且不含token/code/private note | FD-ERR-018; FD-SEC-007..012 | log capture/assert secrets與rawcredential不存在；UI只顯示mapped code/copy |
| LBUG-021 | PWA stale cache／更新後仍顯示舊UI | `sw.js`; `50967dc`; service-worker reliability tests | app shell/runtime cache與build identity不一致 | app binary/schema/state版本不一致時要安全migrate或阻擋，不可用舊UI錯解新data | FD-BUG-011; FD-MIG-003..010 | Native upgrade test：舊app data→新build；migration未完成前不開主UI，失敗進Safe Mode而不清DB |
| LBUG-022 | Offline安裝／子路徑asset不可達 | `8632f33`; service-worker app-shell tests | hard-coded root path與GitHub Pages subpath差異 | 核心app resources在支援的installation context可開啟；失敗有recovery UI | FD-BUG-011; FD-ERR-003 | Native對應為resource bundle integrity test＋cold launch offline；不建立Service Worker test |
| LBUG-023 | Safari browser與standalone行為不同 | README/manual checklist仍未驗 | browser lifecycle、storage、safe area、auth return context不同 | supported app context不得因lifecycle差異丟local mutation或卡在舊screen | FD-BUG-011..013; FD-DATA-003 | Native lifecycle chaos：background/terminate/relaunch於write、modal、sync中；durable data一致 |
| LBUG-024 | remote pull覆蓋local pending data | `86f3376`; sync regression tests通過 | pull/apply未先檢查outbox／pending base | durable local mutation在server ack/conflict前不得被remote snapshot靜默蓋掉 | FD-SYNC-002..012; FD-SYNC-026 | integration：offline edit→server stale record→pull；local仍在、conflict/outbox完整 |
| LBUG-025 | server echo被誤判成conflict | sync tests | ack/realtime echo與新remote mutation未以op/revision區分 | 自己已ack operation的echo須idempotent；真正異動才merge/conflict | FD-SYNC-004..006; FD-ERR-012 | duplicate upload/echo N次只產生一個committed state，無假conflict |
| LBUG-026 | 連續offline mutations使用錯base revision | sync tests與`86f3376` | 每次local edit重設base，破壞ancestor | 同一pending chain保留可重建ancestor與operation order | FD-SYNC-004..017 | offline連改三fields＋restart；outbox recovery後3-way merge使用原ancestor且不丟任一field |
| LBUG-027 | 同一record不同fields conflict被整筆LWW覆蓋 | merge tests | record-levellast-write-wins沒有field causality | known ancestor時不同field必須3-way merge | FD-SYNC-013..017; FD-SYNC-026 | A改title、B改dueDate；任意upload順序最終含兩者，device wall clock偏移不影響 |
| LBUG-028 | 同一high-risk field衝突被timestamp靜默決定 | Legacy目前manual conflict；Native policy未完成 | 以device Date.now推定真正最新不可靠 | ambiguity/high-impact需要user decision；不得靜默資料損失 | FD-SYNC-014..017; FD-SYNC-026 | A/B離線改同一private note/deadline且clock skew；進conflict UI並保留ancestor/client/server |
| LBUG-029 | Account A pending sync在切到B後繼續活動 | `js/platform/runtime.js`先建new runtime再release old；缺序列test | lifecycle teardown ordering不符合freeze-first | 切帳號第一步freeze A sync/outbox/realtime；B所有store/index/cache另namespace | FD-AUTH-006..010; FD-ERR-014; FD-SYNC-023 | spy/chaos test：switch後A不得發upload/download callback；B永遠查不到A entity或pending op |
| LBUG-030 | 相同email的Google舊帳號與Apple新帳號被誤合併 | Legacy無Apple flow；RC明確禁止 | email/display name不是stable identity且可能變更／共享 | 只有proof-of-control或approved migration token能link identities | FD-AUTH-004..006; FD-AUTH-015..016 | 兩identity同email仍得不同FlowdayUserID；無雙向proof時merge API拒絕且audit event無敏感內容 |
| LBUG-031 | relation／cache／search跨帳號洩漏 | Legacynamespace tests部分涵蓋；search/widget不存在完整測試 | 只namespace主entity，derived/store state可能漏account key | canonical、outbox、sync state、search、widget、notification、cache全部同account boundary | FD-AUTH-006..010; FD-DATA-017..019 | A/B交錯fixture；逐store/query掃描，B結果不得包含A UUID/content；switch後清除derived projection |
| LBUG-032 | legacy migration因volatile fingerprint重跑 | `50967dc`; legacy-migration tests | fingerprint包含會變動欄位，造成同dataset被判新資料 | migration identity只基於stable source facts；重跑idempotent | FD-MIG-004..011 | 同fixture改volatile metadata後reopen 10次；entity count/IDs不變，journal顯示already applied |
| LBUG-033 | migration journal顯示完成但資料缺漏 | migration-security/data-safety tests | completion marker與entity transaction/checksum邊界不一致 | commit marker只能與verified migrated dataset同一recovery boundary | FD-MIG-003..009 | 每個phase注入crash；reopen不是完整舊資料就是完整新資料，永不接受partial count/checksum |
| LBUG-034 | 舊程式讀寫新schema時清掉unknown fields | schema/migration tests部分涵蓋 | decoder重建known shape時丟棄未知payload | unknown/new fieldsround-trip不得被舊client清除 | FD-MIG-010; FD-DATA-015 | V3 fixture帶future field→V2 read/edit known field→V3 reopen；future field仍原樣 |
| LBUG-035 | delete vs stale edit使soft-deleted資料復活 | sync/trash tests有部分情境 | stale client把舊snapshot當authoritative update | delete/tombstone與stale edit必須進deterministic policy，不能silent resurrection | FD-SYNC-018..019; FD-DEL-002..008 | A delete、B離線edit、B reconnect；normal surfaces仍不可見且resolution保留B edit供明確restore決策 |
| LBUG-036 | permanent purge後舊裝置數月上線復活資料 | Legacy沒有Purge Ledger/generation test | tombstone compact後失去anti-entropy proof，stale snapshot被當新record | purge generation/floor以下device先full reconcile，purge永遠勝過舊snapshot | FD-DEL-009..017; FD-SYNC-018..019 | Device B watermark落後floor；A purge＋compact；B reconnect時先重建cloud generation，pending upload不得含purged UUID |
| LBUG-037 | 30天Recently Deleted不會自動到期或錯誤時區提前處理 | Legacy查無retention scheduler | retention policy未落地，或用UTC工作日期計算 | retention期限可解釋、local-date一致；永久purge仍需明確流程／pending狀態 | FD-DEL-001; FD-DEL-008..017 | frozen calendar跨DST/timezone；第29天可restore，第30天行為符合spec且不直接full-swipe purge |
| LBUG-038 | restore/replace中斷破壞原資料 | backup tests僅application-level；無process kill | import直接作用canonical，validation與commit邊界不足 | restore先sandbox驗checksum/schema/count/relation；commit失敗原store可開 | FD-MIG-012..018; FD-ERR-006 | 每個import phase kill app/throw/disk-full；原dataset checksum保持，preview不寫canonical |
| LBUG-039 | corrupt search index導致正式資料被當成遺失 | Legacy沒有derived persistent FTS | 若UI把index當source of truth，corruption會隱藏或刪正式資料 | Search只回canonical ID；index可全刪重建而canonical不變 | FD-DATA-016; FD-SEARCH-001..022 | delete/corrupt search DB→rebuild 10k/50k→entity checksums不變、results回repository resolve |
| LBUG-040 | canonical corruption被自動清DB「修好」 | diagnostics有基礎，完整Safe Mode未證實 | recovery path以reset為fallback掩蓋integrity uncertainty | canonical不確定即Safe Mode；可view/export/diagnose，pause sync/AI/high-risk writes | FD-ERR-015..017 | injectinvalid relation/damaged metadata；assert無delete/reset、readable subset可export、sync未啟動 |
| LBUG-041 | 空狀態顯示假資料、假按鈕或沒有下一步 | `1920d4a`; empty-state/button tests | placeholder/demo data與production empty state共用render path | empty state明確為空、有可用visible CTA且不偽造user data | FD-ERR-002; FD-INT-001..009 | fresh account screenshot＋tap CTA；canonical entity count保持0直到user commit |
| LBUG-042 | keyboard遮住表單／safe area擋住主要操作 | mobile E2E與CSS checks有限；實機未驗 | viewport高度與fixed footer未跟keyboard/safe-area變化 | focused field與primary action可被scroll到可見，dismiss keyboard不丟draft | FD-BUG-010; FD-A11Y-004; FD-UI-* | XCUITest各iPhone尺寸開keyboard、rotate、最大文字；assertfield/action hittable與draft retained |
| LBUG-043 | iPad／landscape／responsive版面回歸 | Legacy主要iPhone Chromium evidence | breakpoint導向CSS，不代表Native size class正確 | iPhone first但支援的size/rotation不可遮control或破壞navigation | FD-COURSE-032..034; FD-A11Y-004 | snapshot及UI smoke：iPhone portrait/landscape；未正式支援iPad前至少不crash/資料錯置 |
| LBUG-044 | parser一次貼上造成duplicate assignment或未確認直接寫入 | quick-paste safety/parser tests | parse、preview與commit邊界曾混合；重試可能重複commit | parser/AI只產proposal；explicit commit、stable operation ID、undo | FD-AI-001..012; FD-INBOX-001..006 | 相同input/operation重試兩次只commit一次；cancel/preview不改canonical；undo完整回復 |
| LBUG-045 | assignment完成度100%與status不一致 | assignment regression tests | derived progress與canonical status各自更新 | status/progress transition具單一domain rule且可undo | FD-TASK-*; FD-BUG-013 | table-driven transition：0/partial/100/reopen；transaction失敗不出現half state |
| LBUG-046 | child entity ID未含parent語意而跨課程碰撞 | data-safety/course tests | deterministic ID輸入不足或只用display/date | 所有domain object stable UUID；deterministic occurrence ID包含rule＋original date＋account namespace | FD-DATA-004..006; FD-COURSE-014 | 同名兩courses同日生成不同IDs；重算同一occurrence ID穩定；不同account永不相同namespace key |
| LBUG-047 | background notification用stale snapshot復活已刪內容 | notification reconcile tests部分涵蓋 | derived notification未在delete/purge transaction後reconcile | soft-delete/purge內容不得出現在notification/widget/search/AI等derived surface | FD-DEL-003..010; FD-REM-* | delete/restore/purge各phase驗pending notifications；purge後任何background refresh不能重建該content |
| LBUG-048 | diagnostics記錄完整private note或auth token | secret scan通過但不是runtime privacy proof | exception/context序列化未做privacy classification與redaction | diagnostics只含IDs/hash/狀態；不得含token、raw note、raw health data | FD-SEC-007..012; FD-ERR-017 | seeded canary secrets/private text觸發每類error/export log；掃描所有log/crash attachment皆無canary |
| LBUG-049 | fixed class非標準時間經period UI編輯後被silent snap | course schedule tests | UI period picker把既有custom time映射為最近節次並直接存 | 既有custom time需明示保留或經user確認轉換 | FD-COURSE-035 | fixture 09:17–10:03開啟/取消/存其他欄位後時間不變；轉period需confirmation |
| LBUG-050 | moved occurrence原日在range外時新日期查不到 | course schedule tests | materializer只從query range內original occurrences套exception | replacement date在range內就必須materialize，即使original date在range外 | FD-COURSE-022..024 | original Jan 31移到Feb 1；Feb-only query仍回同stable occurrence ID一次 |

## 4. Native Test Migration Grouping

| Test suite | 必收案例 |
|---|---|
| Domain Unit | LBUG-009..016、024..028、032..037、044..050 |
| Persistence / Migration | LBUG-021、026、032..034、038..040 |
| Sync / Conflict / Purge | LBUG-024..031、035..037、047 |
| Account Isolation / Security | LBUG-017..020、029..031、048 |
| Navigation / UI | LBUG-001..008、041..043 |
| Accessibility | LBUG-001..005、041..043，另加VoiceOver visible-action parity |
| Snapshot / Visual | LBUG-004..008、013、041..043 |
| Chaos / Interruption | LBUG-002、023、026、029、033、036、038、040 |
| Performance | 以上資料安全tests在10k entities／100k op log資料量下重跑；門檻仍由FD-PERF-015實測決定 |

## 5. 不可沿用為Native pass的Legacy測試

- Service Worker cache、GitHub Pages base path、Web Push、hash routing、DOM/CSS selector、Google PKCE是技術forensics或invariant來源，不是Swift／Apple平台驗證。
- Chromium E2E不能取代XCUITest、VoiceOver、Dynamic Type、edge swipe、sheet semantics或iOS lifecycle。
- fake IndexedDB/Supabase client不能取代SwiftData/Core Data、SQLite/GRDB、CKSyncEngine、CloudKit Private DB與兩裝置實測。
- unit test模擬throw/retry不能取代process kill、disk-full、iCloud unavailable、account change或幾個月stale-device reconciliation。

因此下一階段必須建立 `REQ-ID → SPEC → Native code → Native test` traceability；本文件只提供scenario與歷史root-cause來源。
