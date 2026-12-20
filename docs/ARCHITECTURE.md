# Operational Core Architecture

Operational Core is the technical foundation for an official operational data source. It stores configurable operational records, validates their values, relates records, audits changes, and isolates information by organization and contract.

It is not an ERP. The Core should not own workflows, approvals, generic business processes, notifications, or broad business-state engines.

## Tenancy And Context

`Organization` is the tenant boundary. Users gain access through `Membership`; the current roles are `ADMIN` and `MEMBER`.

`Contract` is the operational context. Authenticated app routes use the contract id in the URL, but server-side helpers always validate the session, membership, contract status, and resource ownership before returning data.

`User.platformRole` is the platform-level authorization flag. It is separate from organization membership and currently has the values `NONE` and `PLATFORM_ADMIN`. `PLATFORM_ADMIN` is reserved for global platform administration such as future organization administration. `Membership.role = ADMIN` remains scoped to one `Organization`; it does not grant platform privileges.

`Organization.active` is the tenant-level availability switch. Inactive organizations remain in the database with their contracts, records, configuration, and audit history intact, but they are not considered operationally available. Normal contract selectors and protected contract access exclude inactive organizations. External API authentication also revalidates organization availability so login, refresh, bearer-token use, and context resolution do not expose inactive organizations as usable operational contexts.

Role summary:

- `PLATFORM_ADMIN`: global platform administrator, stored on `User.platformRole`.
- `ADMIN`: organization administrator, stored on `Membership.role` inside one organization.
- `MEMBER`: operational organization user, stored on `Membership.role` inside one organization.

Platform administrators use `/app/platform/organizations` to list organizations, create additional organizations, edit organization name/slug, and activate or deactivate organizations. This area is platform-scoped: it does not impersonate organization users and does not automatically create `Membership` rows for the platform administrator in every organization.

Creating an organization after bootstrap is transactional: `Organization(active=true)`, the initial `User(active=true, platformRole=NONE)`, and its `Membership(role=ADMIN)` are written together. Web administration may still constrain user creation flows, but the external API does not infer tenant context from "the user's first organization".

Initial setup remains only the bootstrap path. `/setup` creates the first organization, the first `PLATFORM_ADMIN`, and that user's first organization `ADMIN` membership. Subsequent organizations are created from the platform area.

Platform-level audit is pending. The current `AuditEvent` model requires a `contractId`, so organization-level platform events must not be forced into an invented contract history.

## User Administration

`User.active` is the account-level access switch. Active users can authenticate through the Auth.js credentials flow and through `/api/v1/auth/login`; inactive users remain in the database for history and administration but cannot obtain a new login session or API token. Protected API requests also re-read the user on every Bearer token validation, so an already-issued API token stops working after the user becomes inactive.

Disabling a user is the normal offboarding operation. It updates only `User.active = false` and preserves `User`, `Membership`, `AuditEvent`, and `UserAppViewAccess` rows. This keeps operational history and assigned configuration visible.

Permanent deletion is intentionally narrow. A user can be physically deleted only when server-side `canDeleteUser` confirms that the user belongs to the administrator's organization and has no organization-scoped audit history. Administrative rows such as `Membership`, Auth.js sessions/accounts, and `UserAppViewAccess` may be removed through database cascades as part of deleting a history-free user. Operational history must never be deleted merely to make a user deletable.

User creation and editing derive organization server-side from the authenticated ADMIN context. Client-submitted `organizationId`, `userId`, or `role` values are never trusted without re-reading membership and organization ownership. Email is normalized to lowercase, must be unique, and passwords are always stored as bcrypt hashes. Editing a user does not require a password; an empty password field preserves the existing hash.

The organization must always keep at least one active `ADMIN`. Demotion, deactivation, and permanent deletion of an ADMIN all check for another active ADMIN before mutating data.

User experience assignment reuses `UserAppViewAccess`. The user detail screen lists AppViews by contract and lets administrators assign or remove active views that belong to the same organization. It does not create a parallel permission system.

## Configurable Models

`EntityType` defines a record category inside one contract, such as Personas, Equipos, Empresas, or Documentos.

`EntityType.icon` is optional and stores only a stable key from Opco's controlled Lucide-based catalog, such as `warehouse`. It is nullable for existing or unbranded entities. The database does not store SVG, HTML, or React component names.

`EntityType.nature` is a required semantic classification with the stable enum values `MASTER`, `TRANSACTION`, and `REFERENCE`. Existing and newly created entity types default to `MASTER` unless an administrator explicitly chooses another value. Opco does not infer this value from the entity name, fields, icon, or records.

`EntityField` defines active fields for an entity type. Field definitions include type, required, unique, searchable, multiple, sort order, optional JSON config, and active state.

`FieldOption` stores active options for `SELECT` and `MULTISELECT` fields.

Configurable validations are stored inside `EntityField.config.validation`, alongside relation configuration when the field type is `RELATION`. This keeps validation rules versionable without adding schema columns for every rule.

Record presentation is stored inside `EntityField.config.display`:

- `primary`: marks the field used to calculate the persisted `EntityRecord.displayName`;
- `showInList`: marks a dynamic field as a visible record-list column;
- `showInClient`: marks a dynamic field for compact record summaries in Opco Client;
- `listOrder`: legacy compatibility data only; official field order is `EntityField.sortOrder`.

`EntityField.sortOrder` is the single official order for field configuration, record forms, record-list dynamic columns, Excel templates, and Excel imports. `display.listOrder` must not create a different order.

Attendance AppViews use stable semantic field ids in `AppView.config`: `personFieldId`, `dateFieldId`, `statusFieldId`, optional `observationFieldId`, and optional ordered `contextFieldIds`. `observationFieldId` is not inferred or auto-created; without it, clients do not render or persist observations. `contextFieldIds` points to additional simple `SELECT` fields on the attendance target entity, and their values travel as normal STATE_UPDATE extra values.

Dynamic fields support two different lifecycle operations:

- deactivation keeps the `EntityField` row and preserves all historical data while removing the field from new operational use;
- permanent deletion removes the `EntityField` only when it has never been used.

Permanent deletion is intentionally conservative. A field is not deletable when any `EntityValue`, `EntityRelation`, or `AuditChange` references it. This includes inactive fields and values that may look empty at presentation time but still exist as persisted rows. `FieldOption` rows for unused `SELECT` or `MULTISELECT` fields are configuration only and do not block deletion; they are deleted together with the field. Operational Core does not currently implement destructive deletion of fields with history, nor does the audit enum include a dedicated configuration-deletion event for this operation.

Only one active field should be primary for each `EntityType`. The server unmarks any previous primary field when a new one is saved. If no primary field is configured, records keep the legacy display-name fallback: first required `TEXT`, then first `TEXT`, then `Registro sin nombre`.

Supported validation rules are constrained by field type:

- text-like fields: required, minimum length, maximum length, regex, default value;
- numeric fields: required, minimum, maximum, default value;
- boolean, date, datetime, select, and multiselect fields: required and default value;
- relation fields: required, with relation targets stored in `EntityRelation`.

Validation is centralized in the server-side dynamic field validation layer. Server Actions treat submitted values as untrusted, re-read field definitions through authorized contract/entity helpers, normalize form input, apply defaults only during creation, and then validate before any record/value/relation/audit write occurs.

## Dynamic Records

`EntityRecord` stores the operational record identity, display name, and timestamps. It has no technical status, archive state, or soft-delete flag.

`EntityRecord.displayName` remains the common visible identity used by lists, relation selectors, breadcrumbs, activity, and audit summaries. List screens use it as the first column and do not repeat the primary field among dynamic columns.

Business states are modeled with dynamic fields owned by the entity, usually `SELECT` or `MULTISELECT`. For example, a Persona can define Estado = Vigente / Finiquitado, and an Equipo can define Estado = Operativo / Mantención / Fuera de servicio. Operational Core does not impose that semantic on every record.

`EntityValue` stores dynamic values using typed columns. Relations are not stored in `EntityValue`.

Supported value columns are text, integer, decimal, boolean, date, and JSON. `MULTISELECT` uses JSON. `FILE` and `IMAGE` are not implemented beyond disabled form placeholders.

`MONEY` represents a monetary value or financial unit. Its canonical value is numeric and is stored in the same decimal value channel used for numeric precision; symbols, currency labels, and unit suffixes are presentation only. The presentation currency/unit is defined by `EntityField.config.money.currency`, currently `CLP`, `USD`, `EUR`, or `UF`, with `CLP` as the fallback for existing fields without money config.

`TIME` represents a local time of day without date or timezone. It is stored in the EAV `textValue` channel as canonical `HH:mm` because the current value model has no dedicated time column and adding one would not improve the field semantics for this architecture. Server-side validation always treats it as `TIME`, not generic `TEXT`; no fake dates are introduced. With canonical `HH:mm`, lexicographic sort matches time-of-day order.

Changing `config.money.currency` does not convert existing values. It only changes how those numeric values are interpreted and displayed. Future APIs must expose the numeric value as data and the currency/unit through the field definition, not only a formatted string. Keep this rule separate from `INTEGER` and `DECIMAL`: they may share infrastructure, but `MONEY` has currency/unit presentation semantics.

Dynamic record writes classify validation failures by backend error code and, when available, field-level details. `INVALID_RELATION` is retained for compatibility with older relation failures. Unique field conflicts are now explicit as `UNIQUE_FIELD_CONFLICT`; legacy `UNIQUE_CONSTRAINT` remains a compatibility code and must be treated as the same class of definitive unique failure. Preventive uniqueness checks are advisory for clients, but the create/update write paths remain authoritative and re-run validation inside the transaction before values, relations, idempotency rows, and audit events are committed.

Client-side recovery of retained RECORDS errors depends on this classification but does not change Core semantics. Correcting a failed create/update should submit through the normal write path with the same business payload semantics; discarding local intent is a Client/local-storage action and must not mutate Core unless the user explicitly performs a normal server write. The reported field/code/message should come from the real HTTP response when present, not from a hardcoded domain explanation.

## Semántica de fechas

### DATE

`DATE` representa una fecha de calendario, no un instante temporal.

Reglas:

- No aplica conversión de zona horaria.
- Debe conservar exactamente año, mes y día ingresados.
- Internamente debe normalizarse como `YYYY-MM-DD` cuando corresponda.
- La presentación puede usar `DD-MM-YYYY`.
- No usar `new Date("YYYY-MM-DD")` para presentación si eso introduce conversión UTC/local.
- Listados, detalle, formularios, Excel, API futura y cualquier otra interfaz deben respetar esta semántica.

Ejemplo:

Entrada:

```text
2026-01-21
```

Debe seguir representando:

```text
2026-01-21
```

independientemente de que el usuario esté en UTC-4, UTC, UTC+10, etc.

### DATETIME

`DATETIME` representa fecha y hora.

Reglas:

- Mantiene una semántica temporal distinta de DATE.
- Puede involucrar timezone según el contexto.
- No reutilizar helpers de DATE si eso elimina o altera información horaria.

### Principio arquitectónico

Nunca tratar DATE y DATETIME como equivalentes.

La infraestructura común puede compartirse, pero su semántica debe permanecer separada.

## Relations

`EntityRelation` stores real links between records for `EntityField` definitions of type `RELATION`.

The source field config defines the target entity type and relation kind:

- `ONE` allows one selected target.
- `MANY` allows multiple selected targets.

Server-side validation ensures source and target records belong to the same contract and compatible entity types. Inverse relations are queried from `EntityRelation`; inverse fields are not created automatically.

## Audit

`AuditEvent` records who changed a resource, what action occurred, the contract, optional entity type and record, summary, metadata, and timestamp.

`AuditChange` records concrete field-level changes with old and new JSON values. Decimal and money values are serialized as strings. Date and datetime values are serialized as ISO strings. Relation changes store referenced ids and display names.

Record mutations and audit writes run in the same Prisma transaction where applicable.

Historical audit actions such as `RECORD_STATUS_CHANGED` and `RECORD_ARCHIVED` may remain in the `AuditAction` enum for legacy events, but new EntityRecord mutations no longer generate technical status audit events.

## External API

The external API lives under `/api/v1` and uses JSON response envelopes. It is separate from the Auth.js web session flow: API clients authenticate protected resources with Bearer JWT access tokens signed by `API_AUTH_SECRET`, not with Auth.js cookies or `AUTH_SECRET`.

External API sessions are extended with `ApiRefreshToken`. Access tokens remain short-lived JWTs with a 1 hour lifetime. Refresh tokens are 30 day opaque random tokens, stored server-side only as an HMAC-SHA256 hash, and rotated on every `/api/v1/auth/refresh` call. A reused rotated token revokes the whole `familyId`, which gives the client a clear session-compromise signal without keeping refresh tokens readable in the database.

Because refresh rotates the credential, clients must not blindly retry `/api/v1/auth/refresh` after a timeout or lost response. The server may already have revoked the old refresh token and issued a replacement cookie/token. Reusing the old token is intentionally treated as `REFRESH_TOKEN_REUSED` and revokes the family. Clients should preserve local session state on network/timeout/`DB_UNAVAILABLE` refresh failures and wait for a later authenticated recovery path instead of turning uncertainty into logout.

Web and native clients use different refresh-token transports. Web receives `opco_api_refresh_token` as `HttpOnly; Secure; SameSite=None; Path=/api/v1/auth`, and `/api/v1/auth/refresh` plus `/api/v1/auth/logout` validate `Origin` against `API_ALLOWED_ORIGINS` before accepting the cookie. Native clients send `X-Opco-Client-Platform: native` and receive/send the refresh token in JSON so Android/iOS can store it in SecureStore. The platform header only selects transport; authorization still comes from the persisted token, user, app, and organization checks.

Contract-scoped API access derives app, effective organization, contract, and membership from the database on every protected request. Neutral Client login validates user credentials first, then resolves the user's eligible organizations and the single active `ExternalApp` for the selected organization. `ExternalApp.organizationId` selects the effective organization; clients cannot choose organization or role through protected-resource payloads.

Prisma/PostgreSQL transient connection failures are treated as infrastructure errors, not authentication or authorization failures. Central read-only helpers may retry a failed read once after a connection reset/disconnect. Persistent database unavailability is surfaced as `DB_UNAVAILABLE`/503 for `/api/v1` and as a recoverable web error state. Mutations and write transactions are not retried automatically.

Dynamic entity definitions and records are exposed through `/api/v1/contracts/:contractId/entities`. Record write endpoints reuse the same server-side validation layer used by the web UI instead of maintaining a parallel validation engine. `EntityField.key` is the external JSON key for record values.

External clients can call the preventive unique-field endpoint before saving local RECORDS operations. It reuses the same normalization and unique lookup as server writes and returns field-level conflicts for active `EntityField.isUnique` fields, excluding `RELATION`, `FILE`, and `IMAGE` in this stage. The endpoint is advisory only: create and update still perform authoritative validation inside the write transaction, so offline clients may proceed when local coverage or connectivity is inconclusive and reconcile against the server later.

Client experiences are exposed through `/api/v1/contracts/:contractId/views`. The endpoint returns only active `AppView` rows assigned to the authenticated user through `UserAppViewAccess`.

External record creation is persistently idempotent through `ApiIdempotencyKey`. The unique boundary is external app, operation, and `clientRequestId`; matching payload replays return the original record, while different payloads are rejected as conflicts. The idempotency row points back to the created `EntityRecord` after a successful transaction.

## Entity Nature And Future Views

`EntityType.nature` classifies what the data model represents inside the Core. It is metadata on the entity definition itself and is available to web administration screens and external API entity DTOs.

`AppView.type` classifies how Opco Client should present or use data. It is separate from `EntityType.nature`: the same `MASTER` entity can appear in multiple app views, and a workflow view can combine a master entity with a transactional entity.

`AppView` is scoped to a `Contract` and stores name, slug, optional icon, type, active state, JSON config, sort order, and timestamps. Slugs are unique inside a contract. `sortOrder` is a simple numeric order for future client navigation.

`UserAppViewAccess` assigns one `User` to one `AppView` inside one `Contract`. Its unique boundary is `userId`, `contractId`, and `appViewId`. The database enforces that the assigned `AppView` belongs to the same contract through a composite relation, and domain helpers verify the user belongs to the contract organization before creating assignments.

The intended client flow is:

```text
User -> Contract -> UserAppViewAccess -> AppView -> renderer in Opco Client
```

An AppView assignment means the experience is visible/available to the user. It is not a complete data-permission boundary. Data authorization remains a separate concept: in this stage entity and record API access is still authorized by contract membership because granular entity permissions do not exist yet.

Current `AppView.type` values:

- `RECORDS`: generic listing/detail/edit experience for one `EntityType`; config stores `entityTypeId`.
- `WORKFLOW`: renderer family for operational actions that read one entity and write or update another. `workflowKey` selects the concrete behavior. Current keys are `state-update` and the compatibility preset `attendance`.
- `REPORT`: configurable derived list or matrix consultation experience. Entity-backed table/matrix reports store `entityTypeId`, `dateFieldId`, and `presentationMode`; latest-by-relation reports store `presentationMode = LATEST_BY_RELATION` plus `latestByRelation`; `CURRENT_STATUS` remains a compatibility alias that reads the legacy `currentStatus` shape. State-update reports store `sourceMode = STATE_UPDATE`, `stateUpdateAppViewId`, `projection = CURRENT`, and `presentationMode = TABLE`.
- `BOARD`: visual organization of records by state/group for one `EntityType`; config stores `entityTypeId` and `groupByFieldKey`.
- `DASHBOARD`: composition surface for indicators and reports; config stores `entityTypeIds`.
- `PANEL`: modular composition surface and migration destination for REPORT/BOARD/DASHBOARD. PANEL coexists with legacy types; it does not replace their read paths yet.

Although `AppView.config` is stored as JSON, it is not treated as arbitrary JSON. Server-side validators check the required shape for each type, verify every referenced `EntityType` belongs to the same contract, and for `BOARD` verify the grouping field exists and is active in that entity type. Workflow and PANEL configs are also validated against active target fields, relation targets, and supported field types.

`REPORT` is separate from `RECORDS`, `WORKFLOW`, `BOARD`, and `DASHBOARD`. It is a configurable query/presentation surface, not a traditional table-only view. `sourceMode` selects the report source; missing `sourceMode` means the legacy entity source. Its temporal scope is configured with `timeFilter`: `mode = RANGE | MONTH`, `defaultPeriod = CURRENT_MONTH`, and `allowChange`. SELECT and MULTISELECT presentation is configured with `valueDisplay[fieldId] = LABEL | INTERNAL_VALUE`; missing entries default to `LABEL`. Existing reports without `timeFilter` are read as editable current-month `RANGE` reports for compatibility. The first entity-backed presentation modes are:

- `TABLE`: each row is one record. `table.visibleFieldIds` controls visible columns, and optional `defaultSortFieldId` plus `defaultSortDirection` controls default ordering.
- `MATRIX`: records are transformed into dynamic rows and columns. `matrix.rowFieldId` defines rows, `matrix.columnFieldId` defines generated columns, `matrix.valueFieldId` defines cell values, and optional `summaryFieldId` builds a lateral per-row count summary.
- `LATEST_BY_RELATION`: records are reduced to one row per related record. `latestByRelation.relatedEntityTypeId` identifies the grouped entity, `latestByRelation.relationFieldId` must be a RELATION field in the source entity that points to that entity, `latestByRelation.orderFieldId` is required and selects the latest row per group, `latestByRelation.requiredValueFieldId` optionally filters rows to records where that configured field has value, and `latestByRelation.displayFieldIds` controls the visible columns. Ties on the order field are resolved by record id only. Opco does not use `displayName`, `createdAt`, `updatedAt`, or audit metadata to select the latest row. `CURRENT_STATUS` is accepted as an alias using the legacy `currentStatus.subjectFieldId`, `currentStatus.stateFieldId`, and `currentStatus.dateFieldId` names.

REPORT queries use `/api/v1/contracts/:contractId/reports/:appViewId?from=YYYY-MM-DD&to=YYYY-MM-DD`. The date range is applied to the configured `dateFieldId`; field names such as "Fecha" are never hardcoded. A monthly Attendance report can be configured generically with `rowFieldId = Persona`, `columnFieldId = Fecha`, `valueFieldId = Estado`, and `summaryFieldId = Estado`.

REPORT value presentation never changes stored option values. API field metadata exposes each option's stable `id`, visible `label`, and internal `value`; serialized records keep the stored value so clients can choose the configured presentation at render time.

STATE_UPDATE-backed REPORT is additive and currently limited to `projection = CURRENT` with `presentationMode = TABLE`. The referenced AppView must be active, belong to the same contract, be a `WORKFLOW`, and use `workflowKey = state-update`; access to the REPORT authorizes the report request and does not require separate user assignment to the referenced workflow. CURRENT reuses the state-update current lookup instead of duplicating that domain logic. In this first version it supports only `uniqueness.mode = subject`, producing one row per source subject. Subjects with no current event are still returned with empty `states`, `currentRecordId = null`, and `currentUpdatedAt = null`. The virtual report columns are `subject.displayName`, `state:<fieldId>` for each configured state field, and optional `current.updatedAt`. `MATRIX`, `HISTORY`, and `subject-date` CURRENT projections are intentionally rejected until their period semantics are designed.

## PANEL

Un dataset PANEL puede declarar `relatedFields: [{ relationFieldId, fieldId }]` para cualquier numero de relaciones directas activas de su entidad fuente. Cada par identifica un campo activo no-RELATION del destino (un solo salto) y expone el ID virtual `related:<relationFieldId>:<fieldId>` para columnas TABLE, filtros interactivos y condiciones de metricas; no habilita agregacion numerica sobre el campo virtual. Core valida las entidades destino en el mismo contrato, obtiene los IDs desde `EntityRelation` de cada registro fuente y consulta por lote solo los valores de destino seleccionados. RECORDS conserva todas las filas fuente. LATEST_BY_RELATION aplica filtros relacionados antes de su reduccion habitual y luego calcula condiciones de metricas sobre las filas retenidas. Una relacion MANY produce una lista en la misma fila; filtros y condiciones tienen semantica de coincidencia con cualquier valor, sin multiplicar filas ni conteos. Los valores vacios siguen siendo vacios, no filas adicionales. Cada relacion se configura independientemente; elegir campos relacionados no exige otro dataset ni modifica la transformacion. El `configRevision` incluye esta seleccion, por lo que snapshots previos son incompatibles.

`PANEL` is the modular AppView foundation for future composed operational experiences. It is intentionally additive: `REPORT`, `BOARD`, `DASHBOARD`, `RECORDS`, `WORKFLOW`, and legacy `CURRENT_STATUS` keep their existing read behavior during migration. `Versionado Procedimientos` or any equivalent versioning table is modeled as an ordinary transactional `EntityType`; it must not become a hardcoded report type, subtype, template, or behavior. The generic equivalent is the `LATEST_BY_RELATION` transformation.

PANEL v1 stores a `schemaVersion = 1`, `layout`, panel-level `filters`, `datasets`, declarative `metrics`, reserved empty `calculatedFields`, and visual `modules`. `layout.distribution` is optional for backward compatibility; when present it is either `AUTO` or `MANUAL`. Opco Web defaults new PANEL configs to `AUTO`; legacy configs without the property are edited as `MANUAL` so hydration never silently rearranges persisted modules. `source.type = ENTITY`, dataset transformations `RECORDS` and `LATEST_BY_RELATION`, module visualizations `TABLE` and `KPI`, and metric aggregations `COUNT`, `COUNT_VALUES`, `COUNT_DISTINCT`, `SUM`, `AVG`, `MIN`, and `MAX` are executable in this stage. CHART, BOARD, GANTT, TEXT, calculated fields, JavaScript, SQL snippets, and arbitrary expressions are rejected as configuration errors instead of falling back silently.

Dataset execution happens in Core under the requesting user's AppView assignment and contract access. Every semantic reference is an `entityTypeId`, `fieldId`, `optionId`, or record id; names and field keys are presentation metadata only. `RECORDS` datasets apply configured static filters, required panel filters, selected optional panel filters, and search before paginating. `LATEST_BY_RELATION` applies those filters before reducing to one record per related record, orders by the configured `orderFieldId` descending, and uses only `record.id` as the tie breaker. KPI metrics are calculated from the complete filtered/reduced dataset before response pagination, so `COUNT` over `LATEST_BY_RELATION` counts grouped related records rather than source rows. A metric's `filterIds` lists which optional panel filters should narrow that metric; optional panel filters not listed do not affect it. Required panel filters are global for any dataset that binds them and are applied once before metric-specific filtering. A metric's optional `conditions` are fixed AND conditions applied after dataset transformation and before aggregation; they affect only that metric and never change TABLE rows or other metrics. Supported condition fields in this stage are SELECT/MULTISELECT by stable `optionId`, BOOLEAN, TEXT/TEXTAREA, numeric fields, DATE, and DATETIME. RELATION conditions are intentionally excluded until Web has a safe record selector. In this first metric engine, Core materializes the complete filtered dataset in memory to preserve generic semantics and avoid configurable SQL; very large datasets may need a later optimized aggregation path. The shared latest-by-relation reducer is reused by PANEL and legacy REPORT so the selection rule stays consistent without changing the public REPORT response.

TABLE modules render from `visualization.config.columns` exactly as configured. Core does not prepend `relationFieldId`, does not infer columns from dataset `fieldIds`, and rejects duplicate column field ids. A relation column can be included in any configured position as long as the field exists in the dataset schema. KPI modules reference either `visualization.config.metricId` or `composition` with `metricAId`, `metricBId`, and `operation` (`ADD`, `SUBTRACT`, `MULTIPLY`, `DIVIDE`). The metric definition owns its dataset, aggregation, filters, and conditions; the module owns operand choice, operation, and presentation. The module's `datasetId` is metric A's dataset. Core executes metric B's dataset in the same PANEL request when needed and returns `moduleResults` keyed by module id; secondary failure leaves independent modules available. Only numeric metrics compose; absent, non-finite, and zero-divisor results are unavailable with a reason. The result uses complete metric datasets, never a response page. `MONEY` KPI presentation requires an explicit ISO 4217 `currencyCode`; `PERCENT` requires an explicit `percentScale`, where `RATIO` renders `0.75` as `75 %` without another multiplication in Core and `WHOLE` renders `25` as `25 %`. Those properties are rejected on incompatible formats.

Opco Web administration edits PANEL AppViews through a visual configuration form, not through raw JSON. The editor is ordered as data sources, filters, metrics, modules, and layout. Automatic distribution recalculates module `x/y` from the explicit module order whenever size, order, or module count changes, while preserving ids, dataset references, metric references, `w`, and `h`. Manual distribution leaves `x/y/w/h` under direct user control and offers a one-time organize action without changing the persisted mode. Data sources still point to existing configurable `EntityType` definitions; PANEL does not create an entity, mutate records, or store transactional information. The form serializes the same `PanelConfig` contract used by the external API: dataset-level `source`, `filters`, `datasets`, `metrics`, `modules`, and reserved empty `calculatedFields`. Unknown properties are rejected until the published contract adds them explicitly; future compatibility must be introduced by versioning or extending the schema in one place, not by accepting arbitrary JSON.

Panel responses include a stable `configRevision` SHA-256 hash of the effective normalized config and a runtime `calculatedAt` timestamp. `schemaVersion` identifies the contract version only; clients must not use it as the cache invalidator for changes to a specific AppView config. Offline snapshots can key by contract id, AppView id, dataset id, normalized filter values, pagination/search parameters, and `configRevision`.

PANEL filters now bind explicitly to selected datasets in the editor, with a compatible active field per binding. Legacy unbound filters remain valid and are displayed as having no affected modules. OPTION bindings share active internal option values (labels are not identity), and RECORD bindings share a relation target entity. Filter summaries list affected TABLE and KPI modules; an optional filter affects a metric only when its `filterIds` includes it, while a required filter affects every metric on a bound dataset. Metric `conditions` remain the fixed-filter mechanism. Core rejects a missing required selection before querying its dataset; a composed KPI whose secondary dataset lacks one returns a module-level unavailable reason while independent modules remain available.

## Opco Web Administration UX

The recent Web administration pass introduced shared visual primitives instead of one-off page styling. `src/components/admin-ui.tsx` owns the compact administrative surfaces such as page headers, action groups, status badges, summary cards, and empty/action messages. `src/components/operational-ui.tsx` owns the operational shell primitives used by contract-facing pages. These components are presentation boundaries only; they do not own authorization, persistence, or AppView semantics.

The visual language has been applied to the migrated administration and operational screens for Entities, AppViews/Experiencias, Records, contract selection, the contract home page, and the Settings index. Duplicate navigation entries were removed where the same destination was already reachable from the local settings/navigation flow. Remaining screens that still predate the shared language are tracked as visual debt rather than silently considered complete.

Entity and AppView icon selection uses the visual icon picker. Persisted values remain stable icon keys, but normal UI must show the icon glyph/label instead of raw technical keys. Unknown or legacy icon values render a controlled fallback; they must not crash the page and must not expose raw keys as the normal user-facing value.

The PANEL editor is visual and sectioned: data sources, filters, metrics, modules, and layout. Complex edits open in sheets with cancel/close paths that preserve the last saved config unless the user explicitly applies changes. The editor keeps feature-complete hidden form state mounted for submit, shows a preview from the in-memory editor state, and marks unsaved changes without writing them. Canceling a sheet or closing a dirty sheet must not persist defaults over a stored config. Dataset, filter, metric, and module summaries render as compact full-width rows in the central editor area. Each row has a full-available-width header: the complete item name wraps between words while actions remain visible at the right without shrinking. A second row contains the type badge, description, configuration metadata, and warnings; metadata uses broad responsive tracks and stacks at constrained widths instead of compressing dataset names into narrow columns. Exceptionally long unbroken values may wrap only to prevent overflow. This presentation does not change the PANEL layout canvas, preview geometry, serialization, or API contract.

PANEL layout uses a 12-column grid with integer `x`, `y`, `w`, and `h`. TABLE modules commonly occupy wide rows; newly created KPI modules default to a compact `2x2` footprint before automatic organization. `layout.distribution = AUTO` is the default for new PANEL configs and recalculates `x/y` from explicit module order while preserving ids, dataset references, metric references, `w`, and `h`. Stored legacy configs without `layout.distribution` hydrate as `MANUAL` to avoid silent rearrangement. Manual mode edits persisted coordinates directly and exposes a one-time Organizar action that applies an automatic layout once without changing the saved distribution mode. Reorganization events are UI/editor events; the backend contract remains strict and still rejects unsupported shapes.

Invalid AppView configs are isolated at the AppView boundary. In the admin listing, an expected parse/validation failure for one AppView renders that card with its existing name, type, slug/order, status `Configuracion incompatible o invalida`, a short explanation, and a copyable diagnostic reference. Valid AppViews continue to render with their normal actions and permissions. The detail page for an invalid AppView shows the same controlled state and does not mount the edit form, so it cannot overwrite the stored config with generated defaults. Only expected config validation errors are caught; authentication, database, and unexpected runtime errors continue to propagate. Server diagnostics include AppView id, type, validation code, and validation path only; full config JSON, credentials, and personal data must not be logged.

`state-update` is the generic workflow primitive for operational experiences where one subject record has one or more state fields changed, optional extra fields captured, optional date semantics, configurable uniqueness, and optional current-record update behavior. Its config stores:

- `sourceEntityTypeId`: entity being operated on, such as Equipos or Personas.
- `targetEntityTypeId`: entity where the event/current state is persisted.
- `subjectFieldId`: `RELATION` field on the target entity pointing to the source entity.
- `stateFields`: one or more compatible target fields, each with `required`; supported types are `SELECT`, `TEXT`, numeric fields (`INTEGER`, `DECIMAL`, `MONEY`), `DATE`, and `BOOLEAN`. `defaultOptionId` is exclusive to `SELECT`.
- `extraFieldIds`: supported normal target fields such as text, number, date/time, select, boolean, money, and relation.
- `dateFieldId`: optional `DATE` target field.
- `uniqueness.mode`: `none`, `subject`, or `subject-date`, enforced as domain logic over EAV records.
- `historyMode`: `append` creates a new target record; `update-current` updates the matching current record and returns explicit conflicts before overwriting changed state.

Runtime behavior belongs to the common `state-update` engine: field validation, active option lookup, subject search, current/latest summary, idempotent POST shape, conflict detection, overwrite confirmation with `expectedUpdatedAt`, generic record persistence, relation persistence, and audit writes. Instance-specific behavior belongs in the AppView config. `attendance` remains as a preset/adapter during migration: it keeps `workflowKey = "attendance"` and the existing API response shape, but maps internally to a `state-update` config with Persona, Fecha, Estado, Observación, `subject-date`, and `update-current`.

This is intentionally not a BPM engine. Arbitrary conditions, custom scripts, branching, approvals, timers, escalations, and visual workflow design are outside this primitive.

Example:

- `Personas`: `nature = MASTER`
- `Asistencias`: `nature = TRANSACTION`
- `Directorio Personas`: `type = RECORDS`, `entityTypeId = Personas`
- `Tomar asistencia`: `type = WORKFLOW`, `workflowKey = attendance`, `sourceEntityTypeId = Personas`, `targetEntityTypeId = Asistencias`, plus `personFieldId`, `dateFieldId`, `statusFieldId`, `defaultCheckInOptionId`, and optional `observationFieldId`

Attendance uses the active `FieldOption` rows of the configured `statusFieldId` as its available statuses. The API exposes option ids and labels, while record persistence still stores the selected option's canonical `FieldOption.value`. `defaultCheckInOptionId` marks the primary one-tap check-in status; adding more active options to the Estado field makes them available to the workflow without code changes or a new AppView migration. Legacy AppViews with `presentOptionId` are safely read and migrated by copying that id to `defaultCheckInOptionId`; `absentOptionId` is no longer required.

The current audit system does not yet include dedicated actions for AppView configuration changes. AppView administration reuses contract authorization but does not write audit events in this stage.

## Application Boundaries

The current Core does not implement:

- workflows or approvals;
- business process states; model them as dynamic entity fields instead;
- granular permissions;
- real file storage;
- comments;
- labels or favorites;
- global search;
- shared catalogs.
- conditional validations or a rules engine.

These boundaries keep the Core focused on data integrity, isolation, dynamic structure, relations, and auditability.

## Workflow writer policy — opt-in local 04-11-2026

La política de escritores de una entidad se declara una sola vez en AppView.config, se valida por
IDs/roles y se aplica en funciones servidor/transacciones, independientemente de la UI y del tipo de
cliente. Reutiliza JSON, permisos y auditoría existentes; no agrega un sistema paralelo de colas o
identidad. El contrato de capacidades se captura con cada intención. Detalle y límites de esta primera
etapa: STATE_UPDATE.md, «Política optativa de escritores por destino». Ausente conserva legacy;
ninguna política se activa al desplegar. SQL privilegiado queda fuera de esta guarda de aplicación.


### RELATION: cardinalidad canónica y compatibilidad — 05-11-2026

Para RELATION, `relationKind` es la fuente de cardinalidad; `multiple` es un espejo derivado para nuevas definiciones (ONE=false, MANY=true). Las representaciones plana/anidada históricas se leen sin migrarlas. La incoherencia de un espejo histórico se inventaría y requiere revisión explícita al editar su definición, sin impedir comandos válidos bajo su kind. Ninguna corrección automática de datos/definiciones ni cambio del esquema. Los bloqueos de destino existentes coordinan ediciones de cardinalidad y escrituras, con revalidación de las relaciones por conjunto en la transacción. Véase STATE_UPDATE, sección Cardinalidad RELATION coherente.


## Generic offline revision diagnostics — shadow, 11-11-2026

[Design and limits](OFFLINE_REVISION_SHADOW.md): three additive bookkeeping tables support
per-contract/entity revision strings, an installation epoch, and transaction-private work flushed
in stable order at commit. It is not a workflow, business identity or synchronization queue.
Metadata/authorization hashes and committed revisions are read in one read-only repeatable-read
manifest. Tracking is at the SQL boundary; normal writer services remain unchanged. Reuse by
Client is unconditionally disabled until a separately validated read/receipt protocol exists.


## Optional revision-bound business reads — shadow stage 2, 11-11-2026

[Shared read snapshots and manifest vector](REVISION_BOUND_READS.md) bind endpoint selection,
metadata, authorization and data to one transaction. A conservative contract vector includes
referenced AppViews and related entities; per-experience selective reuse is not certified. The
opt-in protocol adds response metadata without changing business data/queries or legacy clients.
Stage 1's migration is unchanged; Client receipts and read omission remain separately gated.


## Core Contract Presentation Time Zone

Contract.presentationTimeZone is a Core-only consultation preference (UTC by default),
administered by the existing contract editor with IANA validation and preview. It affects
metadata and DATETIME labels, never stored instants, DATE, write parsers or experience zones.
See [CONTRACT_PRESENTATION_TIME_ZONE.md](./CONTRACT_PRESENTATION_TIME_ZONE.md).

## Permanent Excel Round-Trip invariant

Every successful Excel export must be reimportable after edits to editable cells, while entity
structure, permissions and record versions remain compatible. This is an entity-independent Core
contract, including future entities and field types. `src/lib/excel-round-trip.ts` is the shared
compatibility authority for export, templates, preview and confirmation; no separate allowlists or
entity-name exceptions are allowed. Every Prisma field type must declare explicit Excel behavior
and have permanent round-trip coverage before introduction.

Managed, calculated, automatic and read-only columns are recognized but never written from Excel.
Signed original identities/schema/cell baselines plus record versions and EAV/relation fingerprints
prevent guessing identities or overwriting stale data. No-op imports make no writes or audit events;
edited imports persist only canonical value/relation differences, preserving original IDs and all
untouched values. Confirmation revalidates under entity/record fences in a serializable transaction.
Legacy creation templates remain supported; actual updates require a current exported version.
Export and import share the same size/row envelope, and genuine incompatibilities name the offending
columns. Full formats, compatible structure changes, main integration and coverage are defined in
[the Excel contract](PCORE-010-basic-excel-import.md). This does not add entity-specific workflows,
change RELATION persistence or create a second write/authorization engine.

The final Excel audit adds a portable text envelope (32,767 code units per cell, 16,300 per
paragraph, no C0/DEL transport controls), ASCII base64 signed metadata with legacy raw-envelope
reading, ST_Xstring escaping and supplementary-Unicode-safe XML loading. A detected loss of signed
metadata cannot silently downgrade a new OPCO export to a legacy import. Blank-id creation is
identified by empty version/no original identity note, independently of sorted row position.
Decimal edits must fit DECIMAL(20,6) without rounding. Record locks and changed-field deletions are
batched; serializable import has a 30-second bounded write budget. Evidence, compatibility impact
and unverified clients are recorded in [the integration evidence](EXCEL_ROUND_TRIP_INTEGRATION.md).


Excel import preview classifies valid rows as create, actual update or unchanged using the same
canonical scalar/relation comparison as the persistence plan. Invalid rows are a separate count;
any error blocks the whole file. A no-op file disables Web confirmation, and changing the selected
file invalidates its preview. Confirmation remains authoritative and rereads current versions,
permissions and policies. See the Excel contract's preview-counter definitions.


## Consecutive-version compatibility

Current/previous Core and Client compatibility, additive APIs, capability negotiation,
rollback-readable migrations, preserved offline commands and the pre-publication
matrix are mandatory. Exceptions require explicit evidence and recovery; integrity
is never silently reduced. See [VERSION_COMPATIBILITY.md](VERSION_COMPATIBILITY.md).
