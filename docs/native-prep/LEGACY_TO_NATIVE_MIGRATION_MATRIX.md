# Legacy to Native Migration Matrix

狀態：DEVELOPMENT PREPARATION；來源為Legacy Audit commit `fe95ef494ed8c8afd221b4d7b02b4dd56805ef1e`。

## 1. 規則

- `Legacy Code Reused?`預設為No；HTML/CSS/JavaScript/Service Worker/Supabase/Google OAuth implementation不搬。
- 只遷移requirements、validated behavior、data invariants、仍有效algorithms與test/regression scenarios。
- `Native Rewrite?`表示未來要用Swift/SwiftUI及批准的Apple architecture重新實作，不代表本階段已開始。
- 每列Notes標出所涵蓋的`LEG-*`，本矩陣完整覆蓋`LEG-001..070`。

## 2. Migration matrix

| Legacy Feature | Legacy Classification | Requirement IDs | Native Module | Native Destination | Behavior To Preserve | Legacy Code Reused? | Native Rewrite? | Regression Test IDs | V1 / Future | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| PWA app shell | LEGACY_ONLY | FD-PLAT-001; FD-BUG-011 | App | App lifecycle/bootstrap | Core entry可啟動、offline local snapshot可用 | No | Yes；Native lifecycle | LBUG-022; LBUG-023 | V1 | LEG-001；不搬Manifest |
| Service Worker cache/update | LEGACY_ONLY | FD-BUG-011; FD-MIG-003..010 | App/Data | Version/migration startup gate | 舊binary/state不可錯解新資料；更新失敗不丟pending data | No | Yes；Native upgrade/recovery | LBUG-021; LBUG-022 | V1 | LEG-002；不建立Service Worker |
| Hash router | REFERENCE | FD-NAV-001..022 | Core/App | Core/Routing＋App shell | canonical route resolver、deep link、route guard語意 | No | Yes；typed Destination/NavigationPath | LBUG-001; LBUG-002; LBUG-019 | V1 | LEG-003；hash URL不搬 |
| Back/overlay contract | MIGRATE | FD-NAV-008..014; FD-BUG-010 | Core/App | Routing/modal contract | Back/Close/Done/Cancel正確且visible；edge swipe可用 | No | Yes | LBUG-001; LBUG-002 | V1 | LEG-004 |
| IndexedDB canonical store | SUPERSEDED | FD-DATA-001..031 | Data | Persistence candidate A/B/C | local-first、atomic transaction、account namespace、stable IDs | No | Yes；spike決定engine | LBUG-024..040 | V1 | LEG-005；不搬schema/store code |
| Supabase cloud schema/RLS | SUPERSEDED | FD-SYNC-001..026; FD-SEC-001..020 | Sync/System | CKSyncEngine/CloudKit Private DB | private account isolation、revision/conflict/idempotency tests | No | Yes | LBUG-024..031; LBUG-035..036 | V1 | LEG-006；不搬SQL/RPC |
| Google OAuth PKCE | SUPERSEDED | FD-AUTH-001..016 | Core/System | Identity＋AuthProvider | stable identity、single transaction、safe return、reauth不丟local data | No | Yes；Sign in with Apple | LBUG-017..020; LBUG-030 | V1 | LEG-007；不以email link |
| Account namespace | MIGRATE | FD-AUTH-004..010 | Core/Data | FlowdayUserID/AccountNamespace | canonical與所有derived state完整namespace | No；invariant only | Yes | LBUG-029..031; AIS-001..012 | V1 P0 | LEG-008 |
| Account switch lifecycle | PARTIAL | FD-AUTH-006..010; FD-ERR-014; FD-SYNC-023 | Core/App/Sync | AccountLifecycleCoordinator | freeze A before B；persist/stop/isolate/verify順序 | No | Yes | LBUG-029; AIS-001; AIS-008; AIS-012 | V1 P0 | LEG-009 |
| Offline account vault | PARTIAL | FD-AUTH-007..014 | Core/Data | OfflineStarterVault/claim flow | offline core、explicit safe claim、不能silent merge | No | Yes | AIS-002; AIS-009; AIS-010 | V1 | LEG-010 |
| Legacy Thing envelope | REFERENCE | FD-DATA-004..015 | Domain | Typed domain entities | stable UUID、local date、unknown field/source authority semantics | No | Yes；typed models | LBUG-034; LBUG-046 | V1 | LEG-011；不照搬generic payload |
| Local transaction＋outbox | MIGRATE | FD-DATA-003; FD-SYNC-002..006 | Data/Sync | Repository transaction＋Operation Log | entity/outbox/history同recovery boundary | No；scenario only | Yes | LBUG-024..026; PST-008..010 | V1 P0 | LEG-012 |
| Pending local protection | MIGRATE | FD-SYNC-006..012 | Sync | Pull/apply/rebase policy | remote不得silent overwrite pending local mutation | No；algorithm scenario only | Yes | LBUG-024; SYP-004 | V1 P0 | LEG-013 |
| 3-way different-field merge | MIGRATE | FD-SYNC-013..017; FD-SYNC-026 | Sync/Domain | MergePolicy | ancestor/client/server不同field自動合併 | No；test vectors may migrate | Yes | LBUG-027; SYP-005 | V1 P0 | LEG-014 |
| Same-field conflict | PARTIAL | FD-SYNC-014..017; FD-SYNC-026 | Sync/Modules | ConflictPolicy＋resolution UI | low-risk deterministic；high-riskuser decision；保留三版本 | No | Yes | LBUG-028; SYP-006; SYP-007 | V1 P0 | LEG-015 |
| Retry/idempotent operation | MIGRATE | FD-SYNC-004..006; FD-ERR-012 | Core/Sync | Operation ID/retry coordinator | uncertain outcome以same ID reconcile，不double apply | No；invariant only | Yes | LBUG-025; LBUG-026; SYP-003; SYP-020 | V1 P0 | LEG-016 |
| Supabase Realtime hint | SUPERSEDED | FD-SYNC-020..026 | Sync | CKSyncEngine scheduling | provider hint可降級；中斷不代表canonical loss | No | Yes | SYP-018; SYP-019 | V1 | LEG-017 |
| Recently Deleted/restore | MIGRATE | FD-DEL-001..008 | Data/Modules | DeletionRepository/Recently Deleted UI | soft delete、normal surfaces排除、同ID完整restore | No；tests/scenarios only | Yes | LBUG-035; LBUG-041; SYP-008; SYP-009 | V1 | LEG-018 |
| Legacy permanent-delete RPC | SUPERSEDED | FD-DEL-009..017 | Data/Sync | PurgeCoordinator | canonical/attachment/derived cleanup與cloud confirmation | No | Yes | LBUG-036; SYP-010..015 | V1 P0 | LEG-019 |
| Purge Ledger/generation/floor | PARTIAL | FD-DEL-011..017; FD-SYNC-018..019 | Sync/Data | Purge Ledger＋reconciliation | stale device不得復活；content-free marker | No implementation exists | Yes | LBUG-036; PST-029; SYP-011..015 | V1 P0 | LEG-020 |
| Tombstone semantics | REFERENCE | FD-DEL-002..016 | Data/Sync | SoftDeleteState/Purge transition | delete不是ordinary update；cleanup需safe floor | No | Yes | LBUG-035; LBUG-036 | V1 | LEG-021 |
| 30-day retention | PARTIAL | FD-DEL-001; FD-DEL-008 | Data/Modules | Retention policy/background opportunity | Recently Deleted 30天、local-date可解釋 | No implementation exists | Yes | LBUG-037 | V1 | LEG-022 |
| IndexedDB V2→V3 migration | REFERENCE | FD-MIG-001..018 | Data | Native schema migration coordinator | checkpoint、journal、idempotency、rollback、validation | No；fixtures/invariants only | Yes | LBUG-032..034; PST-012..019 | V1 P0 | LEG-023 |
| Stable migration fingerprint | MIGRATE | FD-MIG-004..011 | Data | Migration identity/idempotency | volatile fields不觸發重跑 | No；algorithm test vectors may migrate | Yes | LBUG-032 | V1 | LEG-024 |
| Unknown field preservation | MIGRATE | FD-MIG-010; FD-DATA-015 | Domain/Data | Versioned codecs/migration fixtures | old writer不清new fields | No；fixture semantics only | Yes | LBUG-034; PST-019 | V1 P0 | LEG-025 |
| Kill/crash migration recovery | PARTIAL | FD-MIG-003..009 | Data/Tests | Migration chaos harness | OS/process kill後safe resume/rollback/reopen | No | Yes | LBUG-033; PST-016..018 | V1 P0 | LEG-026 |
| Backup export/checksum | MIGRATE | FD-MIG-012..018; FD-SEC-013 | Data/System | BackupService | version、counts、relations、integrity、不含token | No；format not assumed compatible | Yes | LBUG-038; PST-022 | V1 | LEG-027 |
| Restore merge/rollback | PARTIAL | FD-MIG-012..018 | Data | SandboxImport/RestoreCommit | validation/preview/non-destructive atomic commit | No | Yes | LBUG-038; PST-023; PST-024 | V1 P0 | LEG-028 |
| Backup encryption | UNKNOWN | FD-SEC-013; FD-MIG-012 | Data/System | Encrypted export/key policy | authenticated encryption、wrong-key/tamper拒絕、temp protection | No | Yes；decision required | PST-022..024 | V1 gap | LEG-029 |
| Diagnostics/Safe Mode | PARTIAL | FD-ERR-015..017 | Core/Data/Modules | IntegrityCheck/SafeMode | view/export/diagnose；pause sync/AI/high-risk writes；不reset | No；behavior/test source only | Yes | LBUG-040; PST-021 | V1 P0 | LEG-030 |
| Redaction/secret discipline | MIGRATE | FD-SEC-007..012 | Core/System | PrivacyLogger/Diagnostics | no token/private note/raw health in logs | No | Yes | LBUG-020; LBUG-048; AIS-011 | V1 P0 | LEG-031 |
| Assignment CRUD/actions | MIGRATE | FD-TASK-001..013; FD-COURSE-031..040 | Domain/Modules | Task/School Assignment | explicit completion、reopen、schedule/deadline分離、undo | No；domain test vectors only | Yes | LBUG-044; LBUG-045 | V1 | LEG-032; LEG-033 |
| Semester/Course/recurrence/exceptions | MIGRATE | FD-COURSE-001..026; FD-COURSE-048 | Domain/School | School domain/repositories | odd/even/specific、local date、stable occurrence、停補改換online | No；algorithms/tests may be translated | Yes | LBUG-014..016; LBUG-049; LBUG-050 | V1 MUST | LEG-034..037 |
| Timetable/preclass/Calendar separation | MIGRATE | FD-COURSE-027..045; FD-BUG-001..009 | Modules/School | Timetable/Preclass queries | 1–9節、conditional weekend、Current/TodayNext/Tomorrow、course不污染Calendar | No；visual/scenario evidence only | Yes | LBUG-004..013 | V1 MUST | LEG-038..042 |
| School calendar dataset/ICS | REFERENCE | FD-SCHOOL-001..007; FD-CAL-007..012 | Modules/School/System | AcademicCalendar provider/CalendarProvider | provenance、多日/local dates、safe export semantics | No；reviewed fixtures may be re-authored | Yes | LBUG-013; Calendar tests TBD | V1/Future | LEG-043; LEG-044 |
| Quick Capture | MIGRATE | FD-INBOX-001..006; FD-NAV-017 | Modules/Inbox/App | Global Quick Capture | visible global entry、fast durable capture、accessible alternative | No | Yes | LBUG-003; LBUG-041 | V1 | LEG-045 |
| Quick Paste parser | REFERENCE | FD-AI-001..012; FD-TASK-009..010 | Modules/Inbox/Core | Proposal/preview/change set | source/confidence/needs-confirmation、cancel不寫、explicit commit | No；test corpus may migrate | Yes | LBUG-044 | V1 support | LEG-046 |
| Inbox conversion | MIGRATE | FD-INBOX-001..006 | Modules/Inbox | Typed conversion use cases | canonical operation、stable ID、undo/idempotency | No | Yes | LBUG-044 | V1 | LEG-047 |
| Search/Command Center | PARTIAL | FD-SEARCH-001..022; FD-DATA-030 | Search/App | Derived index＋Global Search | local deterministic、deleted排除、canonical ID resolution、rebuild | No；query fixtures may migrate | Yes | LBUG-039; PST-030; PERF-007..008 | V1 | LEG-048 |
| Smart views/filters | REFERENCE | FD-SEARCH-001..022; FD-TASK-001..013 | Search/Modules | SavedQuery/Domain query | useful filter/query semantics；不複製canonical data | No | Yes | LBUG-041 | V1/Future | LEG-049 |
| Projects | PARTIAL | FD-PROJ-001..002 | Domain/Modules | Goal/Project-compatible future boundary | 保留data compatibility，不承諾full V1 UI | No | Future rewrite | Tests TBD by gate | Future/Deferred | LEG-050 |
| Exams | MIGRATE | FD-COURSE-031..040; FD-COURSE-048 | Domain/School | Exam entity/use cases | exam date/preparation/course relationship | No | Yes | School regression suite | V1 MUST | LEG-051 |
| Today/Plan schedule semantics | PARTIAL | FD-HOME-001..022; FD-CAL-001..012 | Modules/App | Today/Plan queries | local snapshot、ScheduleBlock與deadline分離、blank time allowed | No | Yes | LBUG-010..012; PERF-003; PERF-009 | V1 | LEG-052 |
| Notification/reminder behavior | PARTIAL | FD-REM-001..009; FD-NOTIF-001..007 | Domain/System | Reminder＋Notification Arbiter | permission-aware、reconcile delete/restore、no spam | No | Yes | LBUG-047; AIS-006 | V1 | LEG-053 |
| Web Push | LEGACY_ONLY | FD-HISTUI-004 | System | No Native destination | 只保留permission/failure invariants | No | No Web Push；Native provider rewrite | LBUG-047 | Not Native | LEG-054 |
| Legacy AI/parser provider | PARTIAL | FD-AI-001..037 | Core/System | AIProvider proposal boundary | AI不直接寫canonical、privacy/consent、preview/undo | No | Future phased rewrite | LBUG-044; security tests | V1 contracts/Future feature | LEG-055 |
| Environment/Weather | UNKNOWN | FD-ENV-001..012 | Modules/System | Environment＋EnvironmentProvider | WeatherKit attribution、context/action、不阻塞core | No | Future phase | Provider/privacy tests TBD | V1 optional module phase | LEG-056 |
| Health | UNKNOWN | FD-HEALTH-001..014 | Modules/System | Health＋HealthProvider | Apple Health raw source of truth、JIT permission、no shadow copy | No | Future phase | Privacy/permission tests TBD | V1 scoped phase | LEG-057 |
| Widgets/App Intents/Siri | UNKNOWN | FD-INTENT-001..009; FD-WIDGET-001..007 | System/App | System surfaces/extensions | canonical snapshot、privacy、visible app alternative、concurrency safety | No | Future phase | AIS-005; PST-031; PERF-016 | Future after Foundation | LEG-058 |
| Help/manual | PARTIAL | FD-HELP-001..011 | Modules/My | Versioned Help definitions | searchable、capability-aware、a11y/privacy/troubleshooting | No；content evidence only | Yes | Help regression tests TBD | V1 | LEG-059 |
| Design tokens/responsive rules | REFERENCE | FD-UI-001..016; FD-A11Y-001..012 | DesignSystem | Native tokens/components/snapshots | hierarchy、touch targets、long text/narrow layout cases | No CSS | Yes SwiftUI | LBUG-004..008; LBUG-042..043 | V1 | LEG-060 |
| Accessibility behavior | PARTIAL | FD-A11Y-001..012 | DesignSystem/Modules | Accessibility contracts/UI tests | VoiceOver core flows、Dynamic Type reflow、visible alternatives | No HTML a11y | Yes SwiftUI | LBUG-001..005; LBUG-041..043 | V1 | LEG-061 |
| Empty states/real buttons | MIGRATE | FD-ERR-002; FD-INT-001..026 | Modules/DesignSystem | EmptyState/Action components | 不顯示假資料/假按鈕；CTA可操作 | No | Yes | LBUG-003; LBUG-041 | V1 | LEG-062 |
| Removed Focus timer | SUPERSEDED | Future scope | None now | No V1 destination | 不從舊code復活；未來需新Feature Gate | No | No in V1 | superseded guard | Future only | LEG-063 |
| Old bottom navigation/Home | SUPERSEDED | FD-NAV-001..007 | App | Today/Plan/Inbox/My shell | 只保留已驗證back/state lessons；舊5-tab不搬 | No | Yes new shell | LBUG-001..003 | V1 | LEG-064 |
| Environment/build isolation | REFERENCE | FD-OPS-001..009 | App/System | Schemes/config/container policy | dev/staging/prod不共用mutable data/config | No config copy | Yes | security/config tests | V1 Foundation | LEG-065 |
| Legacy RLS/RPC security | REFERENCE | FD-SEC-001..020 | Core/Sync/System | CloudKit/account threat model | least privilege、account ownership、no hard-delete bypass | No SQL | Yes | AIS suite; purge suite | V1 Foundation | LEG-066 |
| Staging HTTPS/login artifact | PARTIAL | FD-AUTH-001..016; FD-OPS-001..009 | Tests/Operations | TestFlight/dev environment evidence | environment-correct auth/session restore regression | No | Yes | LBUG-017..020 | V1 Foundation | LEG-067 |
| Real multi-device sync | PARTIAL | FD-SYNC-001..026; FD-AUTH-001..016 | Tests/Sync | Two-account/two-device harness | live conflict/offline/account isolation evidence | No mock pass reuse | Yes | AIS-001..012; SYP-001..020 | V1 P0 | LEG-068 |
| Attachment metadata/lifecycle | PARTIAL | FD-DATA-001..031; FD-DEL-010; FD-SEC-001..020 | Domain/Data/System | AttachmentStore/provider boundary | integrity、ownership、backup、purge cascade、malformed metadata recovery | No | Yes | attachment/purge tests TBD | V1 scoped | LEG-069 |
| Legacy production data significance | UNKNOWN | FD-AUTH-015..016; FD-MIG-017 | Migration/Operations | Conditional migration bridge only ifapproved | audit-first、proof-of-control、sandbox import、no email merge | No direct access | Decision required | migration/account security suite | Migration conditional | LEG-070；目前不得連production |

## 3. Coverage check

- Legacy Audit IDs covered：`LEG-001` through `LEG-070`。
- Legacy code reuse：0 production implementation files。
- Allowed reuse form：requirement text、validated algorithms的重新表述、synthetic/test fixtures、test scenarios、bug invariants及design intent。
- 每個Native destination在實作前必須加入REQ→Module→Code→Test→Evidence manifest。

## 4. Ambiguities requiring human decision

1. Legacy production資料是否存在且值得建立migration bridge（LEG-070）。
2. Backup export encryption/key recovery UX（LEG-029）。
3. Academic calendar dataset的future provider/provenance maintenance方式（LEG-043）。
4. Projects、Environment、Health、Widgets/App Intents/Siri的確切V1 phase boundary。
5. Attachment binary store/provider與CloudKit asset策略。

以上不得由bootstrap或spike自行擴張scope。
