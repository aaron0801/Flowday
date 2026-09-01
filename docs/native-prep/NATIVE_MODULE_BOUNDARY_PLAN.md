# Native Module Boundary Plan

狀態：設計契約；尚無Swift targets或production code。

## 1. Boundary原則

- Canonical user data只有一份權威store。
- Domain model不認識Apple/provider/persistence implementation。
- Modules擁有use cases與presentation，不擁有獨立正式資料庫。
- System adapters只翻譯外部能力；不成為business source of truth。
- 跨module互動透過stable IDs、domain actions、queries或change sets。
- Account namespace、PrivacyClass、source/authority與deletion state是跨層必帶metadata，不得在UI臨時補。

## 2. Core boundaries

| Core capability | Responsibility | May depend on | Must not depend on |
|---|---|---|---|
| Identity | `FlowdayUserID`、AccountNamespace、identity link proof、account lifecycle | Foundation primitives | Sign in with Apple UI、email primary key、Supabase user model |
| Permissions / Privacy | PrivacyClass、permission state、consent/authorization decisions、redaction policy | Identity/common state | HealthKit/WeatherKit concrete objects、feature views |
| Routing | typed Destination、route resolver、modal/sheet contract、tab navigation state | stable IDs/common state | Hash URL、feature concrete view、repository implementation |
| Operation / Change Set | operation ID、proposal、preview、commit/undo metadata、idempotency | Identity、Domain IDs、Clock | AI/provider direct write、view callbacks as persistence contract |
| Common State / Errors | load/empty/offline/partial/conflict/safe-mode state、typed error | Privacy redaction | raw HTTP/CKError/UI copy as domain truth |

## 3. Domain entities

| Entity | Core semantics | Explicit exclusions |
|---|---|---|
| Task | status、priority、deadline、scheduled references、duration、relationships | 不等同Event或ScheduleBlock |
| Event | timed/all-day/timezone semantics、attendance/source authority | 不使用EventKit ID作canonical ID |
| ScheduleBlock | Flowday-authoritative planned time allocation | 不把deadline改成scheduled time |
| Routine | recurrence/template與per-occurrence completion | 不把單次完成寫回全部未來occurrences |
| Goal | outcome/context relationships與progress evidence | 不由AI無依據修改 |
| Context | location/time/role/module context | 不直接內嵌provider DTO |
| Signal | external/derived observation、confidence、source、expiry | 不是canonical user declaration |
| Memory | user-approved durable preference/fact、source/authority | 不等於raw AI conversation log |
| Reminder | trigger/intent/delivery state；可與Task/Event分離 | 不以OS pending request作唯一真相 |
| Attachment | metadata、ownership、integrity、lifecycle、privacy | 不以temporary URL或provider ID作canonical ID |
| ExternalBinding | canonical entity與external record映射、authority、sync token | external ID不得取代Flowday UUID |

School domain另包含Semester、Course、CourseSession／ScheduleRule、OccurrenceException、Assignment、Exam及deterministic occurrence ID；它使用上述Task/Event/Reminder/Attachment contracts，但固定課程不得污染一般Calendar。

## 4. Feature Modules

| Module | Owns | Uses | Must not own |
|---|---|---|---|
| Tasks | task capture/list/detail/complete/reschedule/undo use cases | Task、ScheduleBlock、Reminder、Attachment | School recurrence、CloudKit records |
| School | semester/course/session/assignment/exam/timetable/preclass | School domain、Task、Reminder、Calendar projection | general Calendar canonical events的第二份副本 |
| Environment | weather context/action suggestions | EnvironmentProvider、Context、Signal、Reminder proposal | raw location history或WeatherKit DTO persistence |
| Health | permission-aware health views/actions | HealthProvider、PrivacyClass、Reminder | raw HealthKit shadow canonical store |
| Fitness | workout planning/context | HealthProvider、Task/Routine/Goal | HealthKit ownership或未授權raw data |
| Work | role preset、work context、task/project views | Task/Goal/Context | 不相容的Task model |
| Personal | personal routines/life contexts | Task/Routine/Goal/Context | 任意資料庫builder |

Environment、Health、Fitness、Work、Personal在Foundation階段只允許contracts／placeholder；不得展開完整功能。

## 5. System adapter protocols

| Protocol | Input / Output boundary | Authority rule |
|---|---|---|
| AuthProvider | stable provider subject、credential state；轉internal user mapping | email/display name不作identity key |
| SyncProvider | record envelopes/change tokens/ack/conflict evidence | canonical repository仍是local authority；provider不繞過operation policy |
| CalendarProvider | external event DTO與ExternalBinding operations | Apple-origin fields由Apple Calendar authoritative |
| ReminderProvider | schedule/cancel/reconcile result | Flowday Reminder意圖是canonical；OS request是projection |
| HealthProvider | permission state與minimum necessary samples/actions | Apple Health是raw health source of truth |
| EnvironmentProvider | weather observations/attribution/action context | observations有source/expiry；不阻塞core launch |
| AIProvider | proposal/explanation/confidence；不回傳已commit結果 | AI不得直接寫canonical store |
| NotificationProvider | delivery request/status/capability | Notification Arbiter決定是否送達，provider不自行轟炸 |
| EntitlementProvider | capability/access state | entitlement failure不得刪除或隱藏既有user data |

## 6. 絕對禁止的直接依賴

1. `Domain ↔ SwiftUI/SwiftData/Core Data/GRDB/CloudKit/HealthKit/WeatherKit/EventKit`。
2. `Task Module ↔ School Module` concrete view/model import；共享Assignment/Task關係由Domain IDs與use case協調。
3. `Health Module → Data`寫raw HealthKit shadow rows。
4. `AIProvider → Repository`直接mutation。
5. `Widget → independent canonical store`。
6. `Search → delete/update canonical entity`。
7. `Sync callback → view model`直接改畫面資料；先通過repository transaction/change observation。
8. `AuthProvider email → account namespace`。
9. `CalendarProvider external ID → canonical entity ID`。
10. `Module → Keychain/CKContainer/UNUserNotificationCenter` concrete API；必須經protocol/application service。

## 7. Dependency enforcement設計

- Swift targets/packages明確分層，而非只靠folder名稱。
- 每個target只宣告allowlist dependencies。
- Architecture tests掃描forbidden imports及target dependency graph。
- Domain test target在不link Apple provider frameworks下可執行。
- CI初期只需一個輕量dependency graph檢查；不新增複雜pipeline。
- 例外必須新增architecture decision與REQ impact，不可用temporary import默許。
