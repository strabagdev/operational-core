# External API

Operational Core exposes an external JSON API under `/api/v1`.

The API is versioned from the first route so future incompatible changes can live under a new prefix without changing existing clients. Business endpoints under `/api/v1` return JSON envelopes:

Success:

```json
{
  "ok": true,
  "data": {}
}
```

Error:

```json
{
  "ok": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable message"
  }
}
```

Temporary infrastructure failures use a stable 503 response:

```json
{
  "ok": false,
  "error": {
    "code": "DB_UNAVAILABLE",
    "message": "Servicio temporalmente no disponible."
  }
}
```

Operational Core may retry read-only Prisma/PostgreSQL validations once when a transient connection error is detected. Writes are not retried automatically; clients must rely on documented idempotency keys or submit a new explicit request.

## Web Auth And API Auth

The existing web login uses Auth.js with the Credentials Provider and JWT sessions stored in Operational Core/Auth.js cookies. That behavior remains separate from the external API.

External API clients do not use Auth.js cookies. They authenticate with `Authorization: Bearer <token>` and tokens signed with `API_AUTH_SECRET`.

`API_AUTH_SECRET` is intentionally separate from `AUTH_SECRET`. Do not reuse `AUTH_SECRET` for external API bearer tokens.

External API sessions use two token types:

- Access token: JWT bearer token, 1 hour.
- Refresh token: opaque random token, 30 days, rotated on every use and stored server-side only as a hash.

Web clients receive the refresh token in an HttpOnly cookie so JavaScript cannot read it. Native clients identify transport with `X-Opco-Client-Platform: native` and receive the refresh token in JSON for storage in the platform secure store.

## Environment

Required for external API authentication:

```bash
API_AUTH_SECRET="set-a-stable-generated-secret"
```

Required for browser clients that call `/api/v1` from a different origin:

```bash
API_ALLOWED_ORIGINS="http://localhost:8081,http://localhost:19006,http://localhost:19102"
```

`API_ALLOWED_ORIGINS` is a comma-separated allowlist of exact origins. Opco does not use `Access-Control-Allow-Origin: *`. When a request includes an `Origin` header that exactly matches one of the configured values, `/api/v1` responses include:

```http
Access-Control-Allow-Origin: <authorized-origin>
Access-Control-Allow-Credentials: true
Vary: Origin
Access-Control-Allow-Methods: GET,POST,PATCH,OPTIONS
Access-Control-Allow-Headers: Authorization,Content-Type,X-Opco-Client-Platform,X-Opco-Request-Id
Access-Control-Expose-Headers: Server-Timing,X-Opco-Request-Id
Access-Control-Max-Age: 600
```

Unauthorized origins still receive the normal API response or preflight status, but without `Access-Control-Allow-Origin`, so browsers block access. Native mobile clients are not governed by browser CORS, but Expo Web is.

Cookie-based refresh and logout additionally reject Web requests whose `Origin` is not present in `API_ALLOWED_ORIGINS`. This protects cross-origin cookie endpoints from CSRF instead of relying only on `SameSite=None`.

Do not commit real secret values.

Clients may send a sanitized `X-Opco-Request-Id` value to correlate browser diagnostics with API responses. Operational Core echoes a valid value or generates a server-side diagnostic id. Workflow diagnostics may also include `Server-Timing`; browsers can read both headers because they are explicitly exposed by CORS. These headers are operational metadata only and must not contain payloads, tokens, names, or raw record identifiers.

## POST /api/v1/auth/login

Authenticates a user with the same email/password credentials used by the web Credentials Provider. Email is trimmed and lowercased before lookup. Password validation uses bcrypt against the stored `User.passwordHash`.

Request:

```json
{
  "email": "usuario@dominio.cl",
  "password": "password"
}
```

The normal client flow does not send `clientId`. The API validates credentials first, then resolves the active organizations and external applications available to that user.

If exactly one active organization has exactly one active `ExternalApp`, login completes immediately.

Success response:

```json
{
  "ok": true,
  "data": {
    "accessToken": "...",
    "tokenType": "Bearer",
    "expiresIn": 3600
  }
}
```

If multiple organizations are available, the response does not issue access or refresh tokens. Instead it returns a short-lived login-selection challenge:

```json
{
  "ok": true,
  "data": {
    "status": "selection_required",
    "challenge": "...",
    "expiresIn": 300,
    "organizations": [
      {
        "selectionId": "...",
        "organization": {
          "name": "Empresa A"
        }
      }
    ],
    "preferredSelectionId": "..."
  }
}
```

The visible selector must use only organization names. `selectionId` is an opaque one-time selection handle for the returned challenge; it is not an organization id. Web responses set an HttpOnly nonce cookie scoped to `/api/v1/auth`; native responses include `challengeNonce` so the native app can keep it only in memory. The password is never sent again during selection.

To complete selection, post:

```json
{
  "challenge": "...",
  "selectionId": "..."
}
```

Native clients also include the in-memory `challengeNonce`. The API verifies the challenge signature, expiry, nonce, selected option, current user state, active app state, and current membership before issuing the final access/refresh session.

For Web or absent platform headers, the response also sets this cookie and does not include `refreshToken` in JSON:

```http
Set-Cookie: opco_api_refresh_token=<opaque-token>; HttpOnly; Secure; SameSite=None; Path=/api/v1/auth; Max-Age=2592000
```

For Native requests:

```http
X-Opco-Client-Platform: native
```

the success body includes `refreshToken` and no refresh cookie is set:

```json
{
  "ok": true,
  "data": {
    "accessToken": "...",
    "tokenType": "Bearer",
    "expiresIn": 3600,
    "refreshToken": "opco_rt_..."
  }
}
```

Errors:

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_JSON` | Request body is not valid JSON. |
| 400 | `INVALID_LOGIN_BODY` | Request body does not match either the credentials or selection shape. |
| 401 | `INVALID_CREDENTIALS` | Email or password is invalid. The response does not reveal which one failed. |
| 401 | `LOGIN_SELECTION_EXPIRED` | The selection challenge expired before completion. |
| 401 | `LOGIN_SELECTION_INVALID` | The selection challenge, nonce, or option is invalid. |
| 401 | `INVALID_CLIENT` | The application is unknown or the user is not a member of the application's organization. |
| 403 | `CLIENT_INACTIVE` | The application exists but is inactive. |
| 500 | `API_AUTH_SECRET_MISSING` | `API_AUTH_SECRET` is not configured at runtime. |

## Access Token

Access tokens are JWTs signed with `jose`.

Algorithm:

```text
HS256
```

Lifetime:

```text
3600 seconds
```

Payload:

```json
{
  "sub": "user_id",
  "email": "usuario@dominio.cl",
  "appId": "external_app_id",
  "clientId": "opco_app_...",
  "type": "access",
  "iat": 1234567890,
  "exp": 1234571490
}
```

The `iat` and `exp` claims are generated by the JWT signer.

`organizationId` is not included in the token. Authorization re-reads the `ExternalApp` and derives the effective organization from `ExternalApp.organizationId` on every protected request.

## Refresh Token

Refresh tokens are opaque random strings with the `opco_rt_` prefix. They are not JWTs and do not carry claims. Operational Core stores only an HMAC-SHA256 hash of the refresh token using `API_AUTH_SECRET`; the plain token is only returned to the client once.

Lifetime:

```text
2592000 seconds
```

Every successful refresh:

- validates that the token exists, is not expired, and is not revoked;
- verifies `User.active`, `ExternalApp.active`, and current membership in the application's organization;
- revokes the used token;
- creates a replacement token in the same `familyId`;
- returns a new 1 hour access token.

If an already-rotated refresh token is reused, Operational Core revokes every active token in that family and rejects the request with `REFRESH_TOKEN_REUSED`.

If a client times out or loses the response after Operational Core has rotated the token, retrying the same refresh token is unsafe. The original token may already be revoked and linked to its replacement, so a second use can look exactly like token theft and produce `REFRESH_TOKEN_REUSED`. Clients should treat refresh timeouts, network errors, `503`, and `DB_UNAVAILABLE` as recoverable uncertainty: preserve local credentials and pending work, do not send business writes for that blocked run, and retry only from a later normal auth path.

Expired refresh token rows can be deleted later by a maintenance task. No cron is required for runtime correctness.

## POST /api/v1/auth/refresh

Web request:

```http
POST /api/v1/auth/refresh
Origin: https://client.opco.cl
Cookie: opco_api_refresh_token=...
```

Native request:

```http
POST /api/v1/auth/refresh
X-Opco-Client-Platform: native
Content-Type: application/json
```

```json
{
  "refreshToken": "opco_rt_..."
}
```

Success response:

```json
{
  "ok": true,
  "data": {
    "accessToken": "...",
    "tokenType": "Bearer",
    "expiresIn": 3600
  }
}
```

Native responses include the rotated `refreshToken` in `data`; Web responses rotate the HttpOnly cookie and never expose the refresh token in JSON.

Refresh responses include sanitized diagnostics headers when possible. A valid `X-Opco-Request-Id` request header is echoed, and `Server-Timing` reports high-level phases such as request parsing, token lookup, validation, rotation, response generation, and result. These headers must never include raw tokens, cookies, token family ids, names, or payload values.

Errors:

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_JSON` | Native request body is not valid JSON. |
| 400 | `INVALID_REFRESH_BODY` | Native request body does not include a refresh token. |
| 401 | `REFRESH_TOKEN_MISSING` | No refresh token was provided. |
| 401 | `REFRESH_TOKEN_INVALID` | Refresh token hash was not found. |
| 401 | `REFRESH_TOKEN_EXPIRED` | Refresh token expired. |
| 401 | `REFRESH_TOKEN_REVOKED` | Refresh token was manually revoked. |
| 401 | `REFRESH_TOKEN_REUSED` | A previously rotated token was reused; the token family was revoked. |
| 401 | `REFRESH_USER_NOT_FOUND` | User no longer exists. |
| 401 | `REFRESH_USER_INACTIVE` | User is inactive. |
| 401 | `REFRESH_APP_INVALID` | App was deleted or the user no longer belongs to the application's organization. |
| 403 | `REFRESH_APP_INACTIVE` | App is inactive. |
| 403 | `REFRESH_ORIGIN_INVALID` | Cookie refresh request came from an unauthorized origin. |
| 500 | `API_AUTH_SECRET_MISSING` | `API_AUTH_SECRET` is not configured at runtime. |

## POST /api/v1/auth/logout

Logout revokes the current refresh token/session and is idempotent.

Web uses the HttpOnly cookie and clears it:

```http
Set-Cookie: opco_api_refresh_token=; HttpOnly; Secure; SameSite=None; Path=/api/v1/auth; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT
```

Native can provide the refresh token in JSON:

```json
{
  "refreshToken": "opco_rt_..."
}
```

Success response:

```json
{
  "ok": true,
  "data": {
    "revoked": true
  }
}
```

## GET /api/v1/me

Returns the authenticated API user.

Required header:

```http
Authorization: Bearer <accessToken>
```

Success response:

```json
{
  "ok": true,
  "data": {
    "app": {
      "id": "external_app_id",
      "clientId": "opco_app_...",
      "name": "Bodega",
      "slug": "bodega"
    },
    "user": {
      "id": "user_id",
      "email": "usuario@dominio.cl",
      "name": "Nombre"
    }
  }
}
```

`name` can be `null` because the Prisma `User.name` field is nullable.

Errors:

| Status | Code | Meaning |
| --- | --- | --- |
| 401 | `TOKEN_MISSING` | Authorization header is missing. |
| 401 | `INVALID_AUTHORIZATION_SCHEME` | Authorization header is not exactly a Bearer token. |
| 401 | `TOKEN_INVALID` | Token cannot be verified or does not contain the expected access-token claims. |
| 401 | `TOKEN_EXPIRED` | Token expiration has passed. |
| 401 | `TOKEN_USER_NOT_FOUND` | Token is valid, but the referenced user no longer exists. |
| 401 | `TOKEN_APP_INVALID` | Token app was deleted, no longer matches its `clientId`, or the user no longer belongs to the application's organization. |
| 403 | `TOKEN_APP_INACTIVE` | Token app is inactive. |
| 500 | `API_AUTH_SECRET_MISSING` | `API_AUTH_SECRET` is not configured at runtime. |

## GET /api/v1/context

Returns the authenticated user's operational context for the organization selected by the authenticated external application and the active contracts available inside that organization.

Required header:

```http
Authorization: Bearer <accessToken>
```

Success response:

```json
{
  "ok": true,
  "data": {
    "organization": {
      "id": "org_id",
      "name": "Organizacion"
    },
    "contracts": [
      {
        "id": "contract_id",
        "name": "Contrato",
        "role": "ADMIN"
      }
    ]
  }
}
```

`organization` is `ExternalApp.organization`, validated through the authenticated user's membership in that organization. `contracts` contains only active contracts from that organization. The `role` value is the effective membership role for that organization and is currently either `ADMIN` or `MEMBER`.

If the user belongs to an organization that has no active contracts, `contracts` is an empty array.

The active contract is not persisted in the API session or token. API clients remain responsible for selecting a contract from this response and sending that `contractId` to contract-scoped endpoints.

The request is authenticated as user plus external application. The app is not duplicated in `/context`; use `/me` to inspect the authenticated app identity.

Errors:

| Status | Code | Meaning |
| --- | --- | --- |
| 401 | `TOKEN_MISSING` | Authorization header is missing. |
| 401 | `INVALID_AUTHORIZATION_SCHEME` | Authorization header is not exactly a Bearer token. |
| 401 | `TOKEN_INVALID` | Token cannot be verified or does not contain the expected access-token claims. |
| 401 | `TOKEN_EXPIRED` | Token expiration has passed. |
| 401 | `TOKEN_USER_NOT_FOUND` | Token is valid, but the referenced user no longer exists. |
| 401 | `TOKEN_APP_INVALID` | Token app was deleted, no longer matches its `clientId`, or the user no longer belongs to the application's organization. |
| 403 | `TOKEN_APP_INACTIVE` | Token app is inactive. Existing tokens stop working after the app is disabled. |
| 404 | `OPERATIONAL_CONTEXT_NOT_FOUND` | The authenticated user has no membership and therefore no organization context. |
| 500 | `API_AUTH_SECRET_MISSING` | `API_AUTH_SECRET` is not configured at runtime. |

## Contract Authorization

Reusable API helpers authenticate the Bearer token, load the real user, validate the token app still exists and is active, load the requested active contract, verify that the contract belongs to the authenticated app organization, and verify server-side that the user has a membership in that organization.

Clients cannot provide `organizationId` or `role`; both are derived server-side from `ExternalApp.organizationId` and `Membership`.

Status policy:

| Status | Meaning |
| --- | --- |
| 401 | The request is not authenticated, the token is invalid/expired, the token user no longer exists, or the token app is invalid/cross-tenant/deleted. |
| 403 | The user and app are authenticated, but the app is inactive, or the active contract exists but belongs to an organization where the user has no membership. |
| 404 | The requested active contract does not exist. Inactive contracts are treated as unavailable. |
| 503 | Operational Core cannot validate the database-backed auth or contract context because PostgreSQL is temporarily unavailable. The response code is `DB_UNAVAILABLE`, not a token or permission error. |

This preserves organization isolation: changing a `contractId` cannot grant access to another organization's contract, even when the same user has memberships in multiple organizations.

## Client Views

### GET /api/v1/contracts/:contractId/views

Returns the active AppViews assigned to the authenticated user inside the requested contract. This endpoint powers Opco Client navigation and experience discovery.

Required header:

```http
Authorization: Bearer <accessToken>
```

Success response:

```json
{
  "ok": true,
  "data": {
    "views": [
      {
        "id": "view_id",
        "name": "Maestro de Materiales",
        "slug": "maestro-materiales",
        "icon": "package",
        "type": "RECORDS",
        "config": {
          "entityTypeId": "entity_type_id"
        },
        "sortOrder": 10
      }
    ]
  }
}
```

Only views that match all of these conditions are returned:

- belong to the requested active contract;
- are assigned to the authenticated user through `UserAppViewAccess`;
- have `active = true`;
- have a valid server-parseable config.

If the user has contract access but no assigned active views, the endpoint returns:

```json
{
  "ok": true,
  "data": {
    "views": []
  }
}
```

Views are ordered by `sortOrder`, then `name`.

Config shapes by `type`:

```json
{
  "RECORDS": {
    "entityTypeId": "entity_type_id"
  },
  "REPORT latest by relation": {
    "sourceMode": "ENTITY",
    "entityTypeId": "source_records_entity_type_id",
    "presentationMode": "LATEST_BY_RELATION",
    "latestByRelation": {
      "relatedEntityTypeId": "grouped_entity_type_id",
      "relationFieldId": "relation_to_grouped_record_field_id",
      "requiredValueFieldId": "optional_field_that_must_have_value",
      "orderFieldId": "optional_field_used_to_pick_latest_record",
      "displayFieldIds": ["relation_to_grouped_record_field_id", "any_other_visible_field_id"]
    }
  },
  "WORKFLOW attendance": {
    "workflowKey": "attendance",
    "sourceEntityTypeId": "source_entity_type_id",
    "targetEntityTypeId": "target_entity_type_id",
    "personFieldId": "person_relation_field_id",
    "dateFieldId": "date_field_id",
    "statusFieldId": "status_select_field_id",
    "defaultCheckInOptionId": "field_option_id_for_default_check_in",
    "observationFieldId": "optional_textarea_field_id"
  },
  "WORKFLOW state-update": {
    "workflowKey": "state-update",
    "sourceEntityTypeId": "source_entity_type_id",
    "targetEntityTypeId": "target_entity_type_id",
    "subjectFieldId": "subject_relation_field_id",
    "stateFields": [
      {
        "fieldId": "state_select_field_id",
        "required": true,
        "defaultOptionId": "optional_field_option_id"
      }
    ],
    "extraFieldIds": ["optional_extra_field_id"],
    "dateFieldId": "optional_date_field_id",
    "uniqueness": {
      "mode": "subject-date"
    },
    "historyMode": "update-current"
  },
  "BOARD": {
    "entityTypeId": "entity_type_id",
    "groupByFieldKey": "estado"
  },
  "DASHBOARD": {
    "entityTypeIds": ["entity_type_id"]
  },
  "PANEL": {
    "schemaVersion": 1,
    "layout": { "columns": 12, "distribution": "AUTO" },
    "filters": [],
    "datasets": [
      {
        "id": "records",
        "source": { "type": "ENTITY", "entityTypeId": "entity_type_id" },
        "transformation": {
          "type": "RECORDS",
          "fieldIds": ["field_id"],
          "pagination": { "pageSize": 25 }
        }
      }
    ],
    "metrics": [],
    "calculatedFields": [],
    "modules": [
      {
        "id": "table",
        "datasetId": "records",
        "visualization": {
          "type": "TABLE",
          "config": {
            "columns": [{ "fieldId": "field_id" }]
          }
        },
        "layout": { "x": 0, "y": 0, "w": 12, "h": 6 }
      }
    ]
  }
}
```

The response does not include `createdAt`, `updatedAt`, assignment ids, users, or administrative metadata.

`PANEL` is returned as an assigned active AppView like the legacy types. It is the migration destination for REPORT/BOARD/DASHBOARD, but it does not replace their endpoints yet.

If a stored AppView has invalid config, Opco omits that view from the response and logs a server-side diagnostic with the view id. This prevents one corrupted view from breaking the whole client navigation payload.

Important: AppView access controls which experience appears to the user. It is not a full data-permission boundary. Entity and record endpoints continue to perform their own server-side authorization. In this stage, data access is still based on contract membership because granular entity permissions do not exist yet.

### GET `/api/v1/contracts/:contractId/reports/:appViewId`

Returns data for a configured `REPORT` AppView assigned to the authenticated user. Query parameters:

- `from`: optional `YYYY-MM-DD`.
- `search`: optional text search. For `LATEST_BY_RELATION` and its `CURRENT_STATUS` compatibility alias, this searches the report record name and the related record display name.
- `to`: optional `YYYY-MM-DD`.

For entity-backed reports, missing `sourceMode` means `ENTITY`. `TABLE` and `MATRIX` date ranges filter records using the report's configured top-level `dateFieldId`; display names such as "Fecha" are not used as identifiers. `LATEST_BY_RELATION` does not require a top-level report date field: it uses `latestByRelation.relatedEntityTypeId` as the grouped entity, `latestByRelation.relationFieldId` to group source rows, required `latestByRelation.orderFieldId` to select the latest row per group and sort descending, optional `latestByRelation.requiredValueFieldId` to include only rows where that field has value, and ordered `latestByRelation.displayFieldIds` to select response columns. Ties on the order field are resolved by record id only; Opco does not use `displayName`, `createdAt`, `updatedAt`, or audit dates to select the latest row. `CURRENT_STATUS` remains accepted as an alias and maps legacy `currentStatus.subjectFieldId`, `currentStatus.stateFieldId`, and `currentStatus.dateFieldId` to the internal latest-by-relation model. The response includes the REPORT config, including `timeFilter` and `valueDisplay`, entity metadata, optional `subjectEntity` metadata when the relation field resolves to a relation target, selected field definitions including option `id`, visible `label`, and internal `value`, and serialized records with relation display names. Record values keep the stored value; clients apply `valueDisplay[fieldId] = LABEL | INTERNAL_VALUE` only when rendering REPORT output. Entity-backed presentation modes are `TABLE`, `MATRIX`, `LATEST_BY_RELATION`, and the `CURRENT_STATUS` alias. Reports stored before `timeFilter` are serialized with `mode = RANGE`, `defaultPeriod = CURRENT_MONTH`, and `allowChange = true`.

### GET `/api/v1/contracts/:contractId/panels/:appViewId`

Returns executable data for a configured `PANEL` AppView assigned to the authenticated user. Query parameters:

- `datasetId`: optional. If omitted, Core executes only the first configured dataset.
- `page`: optional positive integer for the selected dataset, default `1`.
- `pageSize`: optional positive integer capped at `100`; defaults to the dataset pagination page size or `25`.
- `search`: optional text search over record display name and included relation target display names.
- `filters`: optional JSON object keyed by panel filter id. Values are validated by the dataset bindings and translated to typed field filters; SELECT and MULTISELECT filters may use stable option ids. For dataset rows, all provided filters bound by the executed dataset apply. For KPI metrics, only required filters and the optional filters listed in `metric.filterIds` apply.

OPTION bindings must have the same active internal option values across datasets; matching labels alone are insufficient. RECORD bindings must target the same entity. Legacy unbound filters remain accepted but have no effect. A missing required filter returns `PANEL_FILTER_REQUIRED` before the affected dataset is queried. For a composed KPI, a missing required filter on the secondary operand makes that module unavailable with a selection-specific reason without failing independent modules.
DATE-bound `DATETIME` fields accept the ISO instant emitted by Client's date-time control; invalid date values do not become an empty-date comparison.

PANEL v1 supports only `source.type = ENTITY`, transformations `RECORDS` and `LATEST_BY_RELATION`, visualizations `TABLE` and `KPI`, and metric aggregations `COUNT`, `COUNT_VALUES`, `COUNT_DISTINCT`, `SUM`, `AVG`, `MIN`, and `MAX`. `calculatedFields` must remain an empty array until the formula engine exists. `Versionado` entities are normal transactional entities; latest-per-related-record behavior is represented by `LATEST_BY_RELATION`, not by a versioning-specific report type.

Datasets may include `relatedFields: [{ "relationFieldId": "<source relation field id>", "fieldId": "<target field id>" }]`. For each selected direct relation, Core returns the target field in `datasets[].schema.fields` and row `values` under `related:<relationFieldId>:<fieldId>`. That ID can be used by TABLE columns, PANEL_FILTER bindings, and metric conditions. The target field must be active, non-RELATION, and in an active entity of the same contract. Multiple direct relations are independent. A MANY relation returns an array in one source row; filters/conditions match any member and never expand row counts. Related values are fetched from the stored target record IDs before RECORDS/LATEST_BY_RELATION transformation, while metric conditions still run after transformation. Existing configs without `relatedFields` retain their behavior and cache revision changes when related selections change.

`layout.distribution` is optional for older PANEL configs. When present, `AUTO` means Opco Web recalculates module `x/y` positions from the explicit module order while preserving module `w/h`; `MANUAL` means persisted `x/y/w/h` coordinates are edited directly. API consumers should render the coordinates received and do not need to implement the organizer.

Assigned PANEL AppViews in `/views` also include `configRevision`, matching the PANEL response revision. Clients can use it to reject offline snapshots from a different saved configuration before the first PANEL request succeeds.

KPI modules reference metrics by stable id:

```json
{
  "metrics": [
    {
      "id": "total-registros",
      "name": "Total de registros",
      "datasetId": "latest-procedure-status",
      "aggregation": "COUNT",
      "fieldId": null,
      "filterIds": [],
      "conditions": []
    }
  ],
  "modules": [
    {
      "id": "total-kpi",
      "datasetId": "latest-procedure-status",
      "visualization": {
        "type": "KPI",
        "config": {
          "metricId": "total-registros",
          "label": "Total de registros",
          "format": "NUMBER"
        }
      },
      "layout": { "x": 0, "y": 0, "w": 4, "h": 2 }
    }
  ]
}
```

KPI presentation config is explicit by `format`. `MONEY` requires `currencyCode`, an ISO 4217 code of three uppercase letters, for example `"CLP"`. `PERCENT` requires `percentScale`: `"RATIO"` means `0.25` is rendered as `25 %`, and `"WHOLE"` means `25` is rendered as `25 %`. `currencyCode` is not accepted for non-`MONEY` formats, and `percentScale` is not accepted for non-`PERCENT` formats.

Metrics are calculated server-side for the executed dataset. When a KPI module anchored to that dataset has `visualization.config.composition = { metricAId, metricBId, operation }`, Core also executes metric B's dataset in the same request if different, using the same filter/search selection. The response still contains rows only for the requested dataset; `metrics` may additionally contain metric B, and `moduleResults` contains `{ moduleId, value, reason }` for each anchored composed KPI. A missing/non-numeric operand or zero divisor produces `value: null` and a reason; no independent KPI is zero-filled. Modules without `composition` continue using `metricId`. The execution order is: dataset static filters, required panel filters, optional panel filters selected by `metric.filterIds`, search, dataset transformation, `metric.conditions`, aggregation, composition, then pagination for visible rows only. For `LATEST_BY_RELATION`, metric conditions run after grouping. Response pagination only affects `datasets[].rows`, never metric or composed values. `PERCENT` with `percentScale = RATIO` formats a result of `0.75` as `75 %` in Client; Core returns `0.75`. The configuration never accepts SQL, JavaScript, expressions, or field names as logic; all references use ids.

`metric.conditions` is optional; absence is equivalent to an empty array. Conditions are combined with AND and affect only their metric. Operators are `EQUALS`, `NOT_EQUALS`, `IN`, `NOT_IN`, `IS_EMPTY`, and `IS_NOT_EMPTY`. SELECT and MULTISELECT conditions use stable `optionId` values, BOOLEAN uses booleans, TEXT/TEXTAREA use strings, INTEGER/DECIMAL/MONEY use numbers, and DATE/DATETIME use canonical date strings. `IS_EMPTY` matches null, absent values, empty strings, and empty arrays; `0` and `false` are not empty. RELATION conditions are not part of this stage until Web has a safe record selector.

Metric value rules are intentionally narrow: `COUNT` counts result rows; `COUNT_VALUES` excludes `null` and empty text but counts `0` and `false`; `COUNT_DISTINCT` deduplicates normalized typed values; `SUM` and `AVG` operate only on numeric field types; `MIN` and `MAX` compare numeric values numerically and `DATE`/`DATETIME` values by canonical ISO representations. Metric responses include `valueType = NUMBER`, `DATE`, or `DATETIME` according to the aggregation and field type.

Response:

```json
{
  "ok": true,
  "data": {
    "appView": {
      "id": "panel_id",
      "name": "Panel Operativo",
      "slug": "panel-operativo"
    },
    "schemaVersion": 1,
    "configRevision": "sha256_config_hash",
    "calculatedAt": "2026-09-09T12:00:00.000Z",
    "filters": [],
    "datasets": [
      {
        "id": "records",
        "schema": {
          "fields": [
            {
              "id": "field_id",
              "name": "Campo",
              "options": [],
              "type": "TEXT"
            }
          ]
        },
        "rows": [
          {
            "id": "record_id",
            "values": { "field_id": "valor" }
          }
        ],
        "pagination": {
          "page": 1,
          "pageSize": 25,
          "total": 1,
          "hasMore": false
        }
      }
    ],
    "metrics": [
      {
        "id": "total-registros",
        "datasetId": "records",
        "value": 3,
        "valueType": "NUMBER",
        "calculatedAt": "2026-09-09T12:00:00.000Z"
      }
    ],
    "modules": []
  }
}
```

TABLE column order is exactly `modules[].visualization.config.columns`. Core does not prepend `relationFieldId` or infer visible columns from `fieldIds`; duplicate TABLE column field ids are rejected at configuration validation time. Date-only values are serialized as `YYYY-MM-DD`; clients may render a TABLE column with `format = DD-MM-YYYY`.

Reports can also use a STATE_UPDATE source in this first shape:

```json
{
  "sourceMode": "STATE_UPDATE",
  "stateUpdateAppViewId": "state_update_view_id",
  "projection": "CURRENT",
  "presentationMode": "TABLE",
  "table": {
    "visibleFieldIds": ["subject.displayName", "state:status_field_id", "state:revision_field_id"],
    "defaultSortFieldId": "subject.displayName",
    "defaultSortDirection": "asc"
  }
}
```

`STATE_UPDATE` reports require the referenced workflow to be active, in the same contract, type `WORKFLOW`, and `workflowKey = state-update`. User access to the REPORT is sufficient for the request; the API does not require the user to have separate access to the referenced workflow. `projection = CURRENT` currently supports only `uniqueness.mode = subject` and returns one row per source subject, including subjects with no current event.

STATE_UPDATE CURRENT field ids are virtual: `subject.displayName`, `state:<fieldId>` for configured state fields, and optional `current.updatedAt`. SELECT state values preserve `{ "optionId": "...", "label": "..." }`; scalar state values preserve their typed value. Each returned record includes the source subject id/display name, `currentRecordId`, `currentUpdatedAt`, `states`, and `values` keyed by the selected virtual field ids.

### GET /api/v1/contracts/:contractId/views/:appViewId/workflow/state-update

Returns the configured generic state-update workflow. The AppView must be active, assigned to the authenticated user, belong to the contract, and use a workflow registered as compatible with the state-update engine. Current compatible keys are `state-update` and the `attendance` preset.

Query:

```http
?date=YYYY-MM-DD&search=excavadora&subjectRecordId=optional_source_record_id
```

`search` returns a limited set of matching source records, currently 20. It searches `displayName` and searchable fields of the source EntityType. Searchable `RELATION` fields match related records by `targetRecord.displayName`, not by raw record id. `subjectRecordId` returns one selected source record. Without `search` or `subjectRecordId`, `subjects` is empty so clients do not accidentally fetch a full roster/catalog.

The response includes workflow metadata, source/target entity metadata, configured state fields, active options, extra field definitions, current state per returned subject when uniqueness applies, latest events, and summary counts.

For `subjects[].current` with `uniqueness.mode = subject` and configured `dateFieldId`, visible current
uses that field's non-null date descending and record id ascending, matching the latest-event order.
Undated records are excluded; current is null if no dated record exists. System timestamps and revision
numbers are not selectors. Subject-date/Attendance and no-date lookup behavior is unchanged. This GET
selection does not change POST mutation/conflict lookup or the separate REPORT projection contract.


For `SELECT` state fields, option ids are `FieldOption.id` values. Clients should cache definitions/options for offline use, but POST must still send option ids for `SELECT` states, not labels or persisted option values.

### POST /api/v1/contracts/:contractId/views/:appViewId/workflow/state-update

Creates a state-update event or updates the current matching target record according to the AppView config. Compatibility presets such as `attendance` keep their stored `workflowKey` but are normalized internally to the state-update config shape for this endpoint.

Request:

```json
{
  "clientRequestId": "device-request-id",
  "subjectRecordId": "source_record_id",
  "date": "2026-08-22",
  "states": {
    "select_state_field_id": "field_option_id",
    "text_state_field_id": "R2",
    "numeric_state_field_id": 12,
    "date_state_field_id": "2026-08-22",
    "boolean_state_field_id": true
  },
  "extraValues": {
    "extra_field_id": "Optional note"
  },
  "overwrite": false,
  "expectedUpdatedAt": "2026-08-22T12:00:00.000Z"
}
```

Only field ids configured on the AppView are accepted. `stateFields` may be `SELECT`, `TEXT`, numeric fields (`INTEGER`, `DECIMAL`, `MONEY`), `DATE`, or `BOOLEAN`. `SELECT` states receive an active option id belonging to that field; `defaultOptionId` is exclusive to `SELECT`. Other state field types receive the same scalar value shape used by generic record validation. `extraValues` may include supported normal target fields: `TEXT`, `TEXTAREA`, `INTEGER`, `DECIMAL`, `MONEY`, `BOOLEAN`, `DATE`, `TIME`, `DATETIME`, `SELECT`, and `RELATION`.

Results use `CREATED`, `UNCHANGED`, `UPDATED`, `CONFLICT`, and `ERROR`. `CREATED`, `UNCHANGED`, and `UPDATED` include `recordId` and the real persisted `updatedAt` from PostgreSQL/Prisma. `UNCHANGED` does not perform an artificial write; its `updatedAt` is the current version of the existing record.

When `historyMode = "update-current"` finds an existing record, Operational Core compares the exact requested intention: `subjectRecordId`, applicable `date`, submitted `states`, and submitted `extraValues`. Without `overwrite`, any differing requested state or extra value returns `CONFLICT`; matching requested values return `UNCHANGED`. For state fields, a missing, `null`, or blank current value is treated as no state yet and accepts the first requested valid value. For `SELECT`, a non-blank current value that cannot be resolved to an active option remains conservative and returns `CONFLICT`. Conflict differences identify `kind: "state"` or `kind: "extra"` plus normalized `currentValue` and `requestedValue`. SELECT state differences also include option ids/labels for compatibility. Conflict responses may include additive `conflictReason` metadata such as `CURRENT_VALUE_DIFFERS` or `EXPECTED_UPDATED_AT_MISMATCH`.

`extraValues` preserve omit-vs-null semantics. An omitted extra field is preserved and is not part of the requested comparison. An explicit `null` clears the value when the field validation allows it. `RELATION` extras compare target record ids, `SELECT` extras compare the canonical persisted option value, and `DATE`/`TIME` compare canonical values.

Overwriting requires `overwrite: true` plus an `expectedUpdatedAt` that still matches the current record. If the version is stale, the API returns a fresh `CONFLICT` and does not perform last-write-wins.

`historyMode = "append"` creates a new event for each new idempotency key. Retrying the same `clientRequestId` with the same semantic payload replays the original event and never creates a second record. Reusing the same key with a different semantic payload returns `IDEMPOTENCY_KEY_REUSED`.

`clientRequestId` is optional but recommended for offline/retryable clients. Its database unique boundary remains external app, workflow operation, contract, and AppView, so clients should generate ids unique per ExternalApp operation. The canonical fingerprint also includes the authenticated user so keys are not replayed across users. The fingerprint includes scope, `subjectRecordId`, normalized date, sorted `states`, sorted `extraValues`, `overwrite`, and `expectedUpdatedAt` when present. Matching payloads replay the stored response without re-running engine writes or audit. Existing historical idempotency rows that lack a durable result are not guessed; they return `IDEMPOTENCY_RESULT_UNAVAILABLE`.

`CONFLICT` and overwrite confirmation are separate commands. Retry the original conflict probe with the same `clientRequestId`; send the confirmed overwrite with a new `clientRequestId`. Reusing the conflict key with `overwrite: true` is rejected as `IDEMPOTENCY_KEY_REUSED`.

### GET /api/v1/contracts/:contractId/views/:appViewId/workflow/attendance

Returns the configured attendance workflow state for one date. The AppView must be active, assigned to the authenticated user, belong to the contract, and use `workflowKey = "attendance"`. Attendance statuses are the active `FieldOption` rows of the configured Estado field. Attendance remains a compatibility adapter over the generic state-update engine and keeps its existing request/response shape.

Query:

```http
?date=YYYY-MM-DD&search=ana&personRecordId=optional_person_record_id
```

`search` returns a limited set of matching people, currently 20. It searches `displayName` and searchable fields of the source EntityType. `personRecordId` returns one selected person. Without `search` or `personRecordId`, `items` is empty so the client can render the checking screen without loading the full roster.

Success response:

```json
{
  "ok": true,
  "data": {
    "appView": {
      "id": "app_view_id",
      "name": "Tomar asistencia",
      "slug": "tomar-asistencia"
    },
    "date": "2026-08-22",
    "statuses": [
      {
        "optionId": "present_option_id",
        "label": "Presente",
        "isDefaultCheckIn": true
      },
      {
        "optionId": "late_option_id",
        "label": "Atraso",
        "isDefaultCheckIn": false
      }
    ],
    "summary": {
      "totalRegistered": 18
    },
    "latest": [
      {
        "attendanceRecordId": "attendance_record_id",
        "person": {
          "id": "person_record_id",
          "displayName": "Ana Pérez"
        },
        "statusOptionId": "present_option_id",
        "statusLabel": "Presente",
        "updatedAt": "2026-08-22T12:00:00.000Z"
      }
    ],
    "sourceEntityType": {
      "id": "people_entity_type_id",
      "name": "Personas"
    },
    "targetEntityType": {
      "id": "attendance_entity_type_id",
      "name": "Asistencias"
    },
    "items": [
      {
        "person": {
          "id": "person_record_id",
          "displayName": "Ana Pérez"
        },
        "attendance": {
          "recordId": "attendance_record_id",
          "statusOptionId": "present_option_id",
          "statusLabel": "Presente",
          "observation": null,
          "updatedAt": "2026-08-22T12:00:00.000Z"
        }
      },
      {
        "person": {
          "id": "person_without_attendance_id",
          "displayName": "Juan Soto"
        },
        "attendance": null
      }
    ]
  }
}
```

### POST /api/v1/contracts/:contractId/views/:appViewId/workflow/attendance

Creates or confirms attendance entries for one date. `clientRequestId` is optional but recommended for retryable clients. The workflow is functionally idempotent for the same Persona + Fecha + status: retries do not create duplicate attendance records.

The API uses `statusOptionId` from the GET `statuses` list. Internally, Operational Core persists the selected option's real `FieldOption.value`. The client does not send or depend on the internal value.

Request:

```json
{
  "clientRequestId": "device-request-id",
  "date": "2026-08-22",
  "entries": [
    {
      "personRecordId": "person_record_id",
      "statusOptionId": "present_option_id",
      "observation": "Opcional"
    }
  ]
}
```

Per-entry result values:

- `CREATED`: no attendance existed for Persona + Fecha and a record was created.
- `UNCHANGED`: an attendance existed with the same status; no write was performed.
- `CONFLICT`: an attendance existed with a different status; no write was performed.
- `UPDATED`: an explicit overwrite was accepted and audited.
- `ERROR`: the entry is invalid, for example the person does not belong to the configured source EntityType.

Conflict response inside a successful batch:

```json
{
  "personRecordId": "person_record_id",
  "result": "CONFLICT",
  "existing": {
    "recordId": "attendance_record_id",
    "statusOptionId": "present_option_id",
    "statusLabel": "Presente",
    "updatedAt": "2026-08-22T12:00:00.000Z"
  },
  "requested": {
    "statusOptionId": "late_option_id",
    "statusLabel": "Atraso"
  }
}
```

To overwrite, resend that entry with `overwrite: true` and `expectedUpdatedAt` from the conflict. If the existing attendance changed again before confirmation, the API returns a fresh `CONFLICT` instead of overwriting blindly.

## Dynamic Entities

All dynamic entity endpoints require:

```http
Authorization: Bearer <accessToken>
```

The Bearer token must identify a valid user and an active `ExternalApp`. The requested `contractId` must be an active contract in the authenticated user's organization.

### GET /api/v1/contracts/:contractId/entities

Lists active dynamic entity types available in a contract.

Success response:

```json
{
  "ok": true,
  "data": {
    "entities": [
      {
        "id": "entity_type_id",
        "name": "Equipos",
        "slug": "equipos",
        "icon": "warehouse",
        "nature": "MASTER",
        "active": true
      }
    ]
  }
}
```

Only active `EntityType` rows are returned. Inactive entity types remain stored in Opco but are not exposed by this normal external API view.

### GET /api/v1/contracts/:contractId/entities/:entityTypeId

Returns the active entity definition needed by a generic external client.

Success response:

```json
{
  "ok": true,
  "data": {
    "entity": {
      "id": "entity_type_id",
      "name": "Equipos",
      "slug": "equipos",
      "icon": "warehouse",
      "nature": "MASTER",
      "active": true,
      "fields": [
        {
          "id": "field_id",
          "key": "codigo",
          "name": "Código",
          "type": "TEXT",
          "required": true,
          "unique": false,
          "searchable": true,
          "multiple": false,
          "active": true,
          "order": 1,
          "config": {
            "validation": {},
            "display": {}
          }
        }
      ]
    }
  }
}
```

The entity DTO uses `icon` as a nullable stable key from Opco's controlled entity-icon catalog. It is never SVG, HTML, or a React component name. Clients can map keys such as `warehouse` to their own local icon library. Entities without a configured icon return `icon: null`.

The entity DTO uses `nature` as a required stable enum string. Current values are `MASTER`, `TRANSACTION`, and `REFERENCE`. This classifies the semantic nature of the entity type itself; it is not a view type and does not define client navigation, permissions, or workflows.

The field DTO uses `EntityField.key` as the stable external key. Record DTOs use the same key inside `values`.

Only active `EntityField` rows are included. Historical values for inactive fields remain stored in Opco but are not returned by this normal external API view.

Field `config.display` may include presentation metadata such as `primary`, `showInList`, `showInClient`, and legacy `listOrder`. `showInList` controls Opco Web record-list columns. `showInClient` controls compact record summaries in generic clients and must not hide fields from full record detail views.

Attendance AppViews use semantic field ids in `appView.config`: `personFieldId`, `dateFieldId`, `statusFieldId`, optional `observationFieldId`, and optional ordered `contextFieldIds`. Context fields are additional simple `SELECT` fields from the attendance target entity. They are transported as regular STATE_UPDATE extra values, so required-field validation, offline sync, and reconciliation remain owned by the generic record/state-update pipeline. If `observationFieldId` is absent, no observation input or value is produced.

For `SELECT` and `MULTISELECT`, fields include options:

```json
{
  "options": [
    {
      "id": "option_id",
      "label": "Activo",
      "value": "activo",
      "active": true,
      "order": 1
    }
  ]
}
```

For `RELATION`, fields include relation metadata inside `config.relation`:

```json
{
  "config": {
    "relation": {
      "targetEntityTypeId": "target_entity_type_id",
      "relationKind": "MANY"
    },
    "validation": {},
    "display": {}
  }
}
```

Entity definitions do not include related records.

### GET /api/v1/contracts/:contractId/entities/:entityTypeId/records

Lists records for an active entity type.

Query params:

| Param | Default | Meaning |
| --- | --- | --- |
| `page` | `1` | Positive page number. |
| `pageSize` | `50` | Positive page size, maximum `100`. |
| `search` | none | Text search using the current Opco searchable-field rules. Searchable `RELATION` fields match related records by `targetRecord.displayName`, not by raw record id. |
| `fieldIdHasValue` | none | Optional active `EntityField.id`. When present, only records with a stored value for that field are returned. It is evaluated before pagination. |
| `sort` | `createdAt DESC, id DESC` | `displayName`, `updatedAt`, `field:<fieldKey>`, or `fieldId:<fieldId>`. New field-backed queries should use `fieldId:<fieldId>` for stable field identity. |
| `direction` | `desc` | `asc` or `desc`. Used only with explicit `sort`. |

Success response:

```json
{
  "ok": true,
  "data": {
    "records": [
      {
        "id": "record_id",
        "displayName": "EQ-001",
        "updatedAt": "2026-08-19T18:32:10.123Z",
        "values": {
          "codigo": "EQ-001",
          "monto": "123.45"
        }
      }
    ],
    "pagination": {
      "page": 1,
      "pageSize": 50,
      "total": 1,
      "totalPages": 1
    }
  }
}
```

Records are never returned as raw `EntityRecord`/`EntityValue` Prisma objects. `values` is keyed by `EntityField.key`.

Clients can use `fieldIdHasValue=<fieldId>` with normal RECORDS queries and combine it with `sort=fieldId:<fieldId>&direction=desc` where a field-backed listing needs this generic filtering or ordering. Latest-per-related-record consultation belongs to REPORT `LATEST_BY_RELATION` or its `CURRENT_STATUS` compatibility alias, not to an embedded RECORDS subview.

`updatedAt` is an ISO 8601 UTC string generated by the server/database from `EntityRecord.updatedAt`, for example `2026-08-19T18:32:10.123Z`. It represents the last server-side modification of the record and can be used by clients as the remote version observed for optimistic offline conflict detection. It is observable only in this stage; record write endpoints do not yet enforce it as a server-side precondition.

### POST /api/v1/contracts/:contractId/entities/:entityTypeId/records

Creates one record in an active entity type.

Request:

```json
{
  "clientRequestId": "external-system-request-123",
  "displayName": "Nombre opcional",
  "values": {
    "codigo": "EQ-001",
    "monto": "123.45"
  }
}
```

`clientRequestId` is mandatory and is used for persistent idempotency. It must be unique per external app, operation, and entity type. Repeating the same `clientRequestId` with the same payload returns the existing created record. Repeating it with a different payload returns `409 IDEMPOTENCY_CONFLICT`.

`values` must be a JSON object keyed by `EntityField.key`. Only active fields can be written. Inactive fields remain stored historically but are rejected for new API writes.

Success response:

```json
{
  "ok": true,
  "data": {
    "record": {
      "id": "record_id",
      "displayName": "EQ-001",
      "updatedAt": "2026-08-19T18:32:10.123Z",
      "values": {
        "codigo": "EQ-001",
        "monto": "123.45"
      }
    }
  }
}
```

New writes return status `201`. Idempotent replays of the same request return status `200` and do not create a second record or audit event.

### GET /api/v1/contracts/:contractId/entities/:entityTypeId/records/:recordId

Returns one record from an active entity type.

Success response:

```json
{
  "ok": true,
  "data": {
    "record": {
      "id": "record_id",
      "displayName": "EQ-001",
      "updatedAt": "2026-08-19T18:32:10.123Z",
      "values": {
        "codigo": "EQ-001"
      }
    }
  }
}
```

The record must belong to the requested `entityTypeId`, and the entity type must belong to the requested `contractId`.

### PATCH /api/v1/contracts/:contractId/entities/:entityTypeId/records/:recordId

Updates one existing record in an active entity type.

Request:

```json
{
  "clientRequestId": "stable-command-id",
  "expectedUpdatedAt": "2026-08-19T18:30:00.000Z",
  "displayName": "Nombre visible opcional",
  "values": {
    "monto": null,
    "estado": "vigente"
  }
}
```

PATCH is partial:

- omitted fields are left unchanged;
- `null` clears the value when the field validation allows it;
- `displayName` changes only when the request includes it;
- active field validation, unique checks, option validation, relation validation, and cross-contract isolation use the same server-side domain helpers as the web UI.

Success response:

```json
{
  "ok": true,
  "data": {
    "record": {
      "id": "record_id",
      "displayName": "Nombre visible opcional",
      "updatedAt": "2026-08-19T18:32:10.123Z",
      "values": {
        "monto": null,
        "estado": "vigente"
      }
    }
  }
}
```

#### PATCH idempotency and version contract

`clientRequestId` and `expectedUpdatedAt` are optional as a pair. Omitting both preserves the legacy
PATCH behavior. Sending only one, an empty `clientRequestId`, or an invalid timestamp returns
`400 INVALID_RECORD_BODY`. A new client assigns one key per immutable update command, keeps that key
for retries, and uses a different key for a later edit.

Idempotent PATCH reuses `ApiIdempotencyKey` with
`operation = record:patch:<contractId>:<entityTypeId>:<recordId>` and the existing uniqueness on
`externalAppId + operation + clientRequestId`. Its canonical fingerprint includes the key, authenticated
user, contract/entity/record scope, `expectedUpdatedAt`, semantic partial values, and whether
`displayName` was omitted or supplied. Reusing a key with another fingerprint returns
`409 IDEMPOTENCY_KEY_REUSED`; the authenticated route performs current user, app, contract, and
membership checks before replay lookup.

A new key is inserted as the first write in the same transaction that locks and checks the record,
applies the mutation, audits it, and stores the response. All idempotent PATCH commands acquire locks in
that order: idempotency key, then entity record. An equal concurrent INSERT waits on PostgreSQL's unique
index. If the first transaction commits, the waiter receives the uniqueness error outside its aborted
transaction and reads the immutable result with a fresh query; if the first transaction rolls back, the
waiter's INSERT succeeds and it becomes the executor. The code never continues issuing queries in a
transaction aborted by a uniqueness violation.

Expected success and functional 4xx results are finalized with the key in that transaction. Any
unexpected failure rolls back the key, record values, relations, audit, and result together, so an exact
retry can execute. A completed duplicate is resolved before any version check and replays the original
HTTP status/body, including after a later command changed the record. Historical incomplete or malformed
rows created by an earlier implementation remain conservative: replay reads once and polls up to 11
times at 50 ms intervals, then returns `409 IDEMPOTENCY_RESULT_UNAVAILABLE`. They are not deleted or
automatically taken over because the existing row has no reliable liveness marker; operational review is
still required.

For a new command, PostgreSQL `SELECT ... FOR UPDATE` locks the row scoped by record and entity. Core
then rereads it and compares `expectedUpdatedAt` inside the transaction. A mismatch stores and returns
`409 REMOTE_VERSION_CHANGED` with the current serialized record in `error.details.record`. A match
writes values, relations, audit, `responseBody`, `entityRecordId`, and `completedAt` in that same
transaction. The external PATCH legacy path and Core web editor now acquire the same row lock and reread
before calculating their mutation, so they cannot interleave between the version check and write.
Legacy writes still have no precondition and remain last-writer-wins after serialization.

No database migration is required: `ApiIdempotencyKey` already contains `requestHash`, `responseBody`,
`completedAt`, `entityRecordId`, and the required unique boundary. The STATE_UPDATE
reserve/fingerprint/wait/replay/finalize mechanism is the implementation reference. CREATE contributes
the operation scoping pattern, but its replay by record id is insufficient for PATCH because it does not
preserve an immutable historical response.

Clients that omit both fields continue to work, but their prior or future operations do not acquire
idempotency retroactively. Core must be deployed before Client starts sending the pair. Focused unit tests exercise orchestration
with mocked Prisma calls. The opt-in
`api-record-writes.postgres.test.ts` separately verifies real local PostgreSQL row-lock chains, replay,
version conflicts, legacy/web serialization, rollback before commit, and waiter recovery after executor
rollback using independent connections.


### POST /api/v1/contracts/:contractId/entities/:entityTypeId/records/validate-unique

Checks active unique fields before a client stores or syncs a record. This endpoint is advisory for user experience only: record create and patch endpoints remain authoritative and repeat the same server-side unique validation inside the write path.

Request:

```json
{
  "recordId": "existing_record_id_when_editing",
  "fields": [
    {
      "fieldId": "field_id",
      "value": "EQ-001"
    }
  ]
}
```

`recordId` is optional and excludes that existing record from the conflict lookup during edits. When present, it must belong to the requested active entity type and contract. `fields` must include one to twenty active fields from the requested entity type where `unique = true`; each field can appear only once and each submitted value is size-limited. Preventive validation supports the same writable scalar field types as record writes except `RELATION`, `FILE`, and `IMAGE`; those types are rejected until a safe preflight contract exists for them. Empty values do not participate in uniqueness and return available when no other requested field conflicts.

Values are normalized with the same dynamic field validation used by record writes: text values are trimmed, numeric/date/time values use the canonical storage representation, `SELECT` uses option value, and `MULTISELECT` uses the validated option-value array. Clients should send exactly the value they plan to submit in `values`.

This endpoint is authenticated with the normal external API bearer token and contract/app membership checks. It is generic for any `EntityField.isUnique`; clients must not hardcode explanations to RUT or any other domain-specific identifier. It can report only conflicts visible through the requested contract/entity context and only for values included in the request. It does not reserve values and cannot prevent a second device from creating the same value while offline; create/update writes remain authoritative and can still return a unique conflict later.

Success response:

```json
{
  "ok": true,
  "data": {
    "available": false,
    "conflicts": [
      {
        "fieldId": "field_id",
        "fieldName": "Código",
        "rejectedValue": "EQ-001",
        "conflictingRecordId": "record_id",
        "message": "Ya existe un registro con este valor en \"Código\"."
      }
    ]
  }
}
```

`conflictingRecordId` is scoped to the authenticated app/user contract context and never points outside the requested entity type.

Expected error handling:

- `400 INVALID_UNIQUE_VALIDATION_BODY`: malformed body, duplicate field ids, unsupported field type, inactive/non-unique field, too many fields, or a submitted `recordId` outside the requested active entity type.
- `401` API auth codes: missing, invalid, expired, or stale bearer token. Clients may run the normal refresh path when applicable; this endpoint does not create a local validation success.
- `403 CONTRACT_FORBIDDEN` or app inactive errors: caller cannot validate this contract/entity context.
- `404 CONTRACT_NOT_FOUND`, `ENTITY_NOT_FOUND`, or `RECORD_NOT_FOUND`: active contract/entity or submitted edit record is unavailable.
- `5xx` and network/timeouts: retryable service/connectivity failures. Clients should keep the form editable and either fall back to local-only advisory checks or defer to authoritative write validation.

Late responses are advisory. Clients should bind a validation response to the current field value/request generation before displaying it; a stale response for an older value must not overwrite newer form state.

### Record Value Serialization

| EntityField type | JSON value |
| --- | --- |
| `TEXT`, `TEXTAREA`, `EMAIL`, `PHONE`, `URL`, `SELECT` | `string` or `null` from `textValue`. |
| `INTEGER` | `number` or `null`. |
| `DECIMAL`, `MONEY` | `string` or `null` to avoid silent precision loss. |
| `BOOLEAN` | `boolean` or `null`. |
| `DATE` | `YYYY-MM-DD` string or `null`. |
| `DATETIME` | ISO 8601 timestamp string or `null`. |
| `TIME` | `HH:mm` string or `null`. |
| `MULTISELECT` | JSON array. Missing values return `[]`. |
| `RELATION` | A clean record reference, an array of references for `MANY`, or `null`. |
| `FILE`, `IMAGE` | Stored JSON value or `null`. Upload/storage behavior is not implemented by these read endpoints. |

Relation values are serialized as:

```json
{
  "id": "target_record_id",
  "displayName": "Persona 1",
  "entityTypeId": "target_entity_type_id"
}
```

### Record Write Value Input

| EntityField type | JSON input |
| --- | --- |
| `TEXT`, `TEXTAREA`, `EMAIL`, `PHONE`, `URL`, `DATE`, `DATETIME`, `TIME`, `SELECT` | `string` or `null`. |
| `INTEGER` | integer `number` or `null`. |
| `DECIMAL`, `MONEY` | decimal `string` or `number`, or `null`. |
| `BOOLEAN` | `boolean` or `null`. |
| `MULTISELECT` | array of option-value strings, or `null` to clear. |
| `RELATION` | target record id string, array of target record ids, or `null` to clear. |
| `FILE`, `IMAGE` | Not writable through the JSON API in this stage because upload/storage behavior is not implemented. |

All relation target ids are validated server-side. The target record must belong to the configured target entity type inside the same contract.

When an entity uses a `RELATION ONE` field as its primary display field, record create and patch requests still submit the relation value as the target record id. Operational Core resolves that id server-side and persists `EntityRecord.displayName` from the target record's `displayName`; raw target record ids are not used as visible identity.

`TIME` values represent a local time of day without date or timezone. API clients must send canonical `HH:mm`, for example:

```json
{
  "values": {
    "hora_inicio": "08:30"
  }
}
```

Invalid hours, full dates, timestamps, and free text are rejected with the standard `INVALID_FIELD_VALUE` response. Opco clients should render `TIME` as a time picker/input and preserve the `HH:mm` contract.

### Dynamic Entity Errors

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_JSON` | Request body is not valid JSON. |
| 400 | `INVALID_RECORD_BODY` | Request body shape is invalid. |
| 400 | `UNKNOWN_FIELD` | A value key does not match an entity field. |
| 400 | `INACTIVE_FIELD` | A value key matches an inactive field and cannot be written. |
| 400 | `INVALID_FIELD_VALUE` | A field value fails type or configured validation. |
| 400 | `INVALID_RELATION` | Relation input points to an invalid, incompatible, cross-contract, or self-referential record. |
| 400 | `INVALID_UNIQUE_VALIDATION_BODY` | Preventive unique validation references an unsupported, missing, or non-unique field. |
| 400 | `UNIQUE_CONSTRAINT` | Legacy unique field conflict response. New explicit field conflicts use `UNIQUE_FIELD_CONFLICT`. |
| 400 | `INVALID_PAGINATION` | `page` or `pageSize` is invalid, or `pageSize` exceeds `100`. |
| 400 | `INVALID_SORT` | `sort` or `direction` is invalid. |
| 401 | API auth codes | Missing, invalid, expired, or stale Bearer token. |
| 409 | `UNIQUE_FIELD_CONFLICT` | A unique field value conflicts with an existing record. |
| 403 | `CONTRACT_FORBIDDEN` / `TOKEN_APP_INACTIVE` | Authenticated caller cannot access the contract, or the app is inactive. |
| 409 | `IDEMPOTENCY_CONFLICT` | Record POST reused `clientRequestId` with a different payload. |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Workflow POST reused `clientRequestId` with a different semantic payload. |
| 409 | `IDEMPOTENCY_RESULT_UNAVAILABLE` | Workflow idempotency row exists but has no valid durable result to replay. |
| 404 | `CONTRACT_NOT_FOUND` | Active contract does not exist. |
| 404 | `ENTITY_NOT_FOUND` | Active entity type does not exist in the contract. |
| 404 | `RECORD_NOT_FOUND` | Record does not exist inside the requested entity type. |

`INVALID_RELATION` predates the newer field-specific relation diagnostics and remains a 400 compatibility code for relation inputs that point to invalid, incompatible, cross-contract, or self-referential records. `UNIQUE_CONSTRAINT` is the legacy unique response retained for older clients. New explicit unique field conflicts use `409 UNIQUE_FIELD_CONFLICT` and include field conflict details when available. Clients should treat both unique codes as definitive write failures, surface the affected field when details exist, and preserve local intent for explicit user recovery rather than silently discarding a pending operation.

## Multiple Memberships

Operational Core supports a user with memberships in more than one organization for the external API. The external API never silently chooses the first organization. Neutral login validates credentials first, then offers only organizations where the user has membership and exactly one active `ExternalApp`. After selection, `ExternalApp.organizationId` is the effective organization and every protected request revalidates membership inside that organization.

## External Applications

Operational Core can register external applications for an organization. An `ExternalApp` represents an application that may consume Opco through the external API in later stages, such as Bodega, Mensuras, Maquinaria, or Relaciones Laborales.

Current model:

```text
Organization 1 -> N ExternalApp
```

Fields implemented:

| Field | Meaning |
| --- | --- |
| `id` | Internal application identifier. |
| `organizationId` | Owning organization. It is assigned server-side. |
| `clientId` | Public, non-secret client identifier generated server-side. |
| `name` | Human-readable application name. |
| `slug` | Normalized application identifier, unique within the organization. |
| `active` | General enabled/disabled switch for the application. |
| `createdAt` | Creation timestamp. |
| `updatedAt` | Update timestamp. |

`clientId` remains the internal external-application identifier carried in issued API tokens. It is not a secret and must not be used as proof of trust by itself. The normal Client access URL is `https://client.opco.cl`; users do not need `clientId` links.

`active = true` means the application is enabled. `active = false` means the application is disabled but its configuration remains stored. Inactive apps cannot log in. If an app is disabled after an access token has been issued, subsequent protected API calls reject that token with `TOKEN_APP_INACTIVE`.

Administration is available in the web app at `/app/settings/apps` for organization `ADMIN` users. `MEMBER` users cannot administer external applications. Admin users must select an explicitly authorized organization when more than one is available.

This stage does not expose public `/api/v1/apps` endpoints.

The current migration backfills existing apps with `opco_app_` plus a random PostgreSQL `gen_random_uuid()` value. New apps use the same `opco_app_` prefix with server-side Node crypto randomness. Both values are non-secret identifiers and are not based on the app slug.

Current limitations:

- No client credentials or client secrets exist yet.
- No scopes exist yet.
- No contracts are restricted by application yet.
- Audit events for external applications are not implemented because the current audit model is contract-centered through `AuditEvent.contractId`.

## API Idempotency

`POST /api/v1/contracts/:contractId/entities/:entityTypeId/records` and state-update workflow POSTs persist idempotency keys in `ApiIdempotencyKey`.

The unique key is:

```text
externalAppId + operation + clientRequestId
```

The operation currently includes the contract id and entity type id for record creation. The persisted request hash is a SHA-256 hash of a stable JSON representation of the accepted create payload. The table stores the created `entityRecordId` after the record write succeeds.

This model makes retries safe after network failures and protects concurrent duplicate POSTs. Replays with the same payload return the original record. Replays with a different payload are rejected with `409 IDEMPOTENCY_CONFLICT`.

For state-update workflows, the operation includes contract, AppView, and workflow adapter. The request fingerprint includes the authenticated user. The table stores a minimal replayable response body, the affected record id when one exists, and completion time. Replays return that stored response, including the original remote `updatedAt`, and do not create additional `EntityRecord` or `AuditEvent` rows. Changed-payload replays return `409 IDEMPOTENCY_KEY_REUSED`; incomplete or invalid legacy rows return `409 IDEMPOTENCY_RESULT_UNAVAILABLE`.

`clientRequestId`, request hashes, response metadata, and `entityRecordId` are not secrets, but logs should still avoid dumping full request bodies from external systems.

## Health

`GET /api/v1/health` is public liveness only. It does not query PostgreSQL and returns:

```json
{
  "ok": true,
  "data": {
    "service": "opco-api",
    "version": "v1"
  }
}
```

`GET /api/v1/ready` is public readiness. It performs a minimal PostgreSQL check through Prisma.

Ready:

```json
{
  "status": "ready"
}
```

Database unavailable:

```json
{
  "status": "not_ready",
  "reason": "database"
}
```

Readiness never runs migrations or modifies data.

## Current Limitations

- No refresh tokens.
- Organization and contract context is available only through `GET /api/v1/context`.
- No batch endpoints for external dynamic records yet.
- No delete endpoints for external dynamic records yet.
- Legacy PATCH requests without `clientRequestId` and `expectedUpdatedAt` are not idempotent; clients
  using the paired contract receive the durable replay guarantees documented above.
- `FILE` and `IMAGE` fields are not writable through JSON API.
- No granular permission model for external API endpoints yet.
- No API-specific CORS policy yet.
- No API keys.
- No OAuth.


### STATE_UPDATE composite identity — first stage, local implementation 2026-10-18

New opt-in `uniqueness.mode=subject-date-fields` requires update-current, an explicit DATE and
registered simple SELECT identity field IDs. It does not change none/subject/subject-date/append.
The editor returns definitionId/identityVersion; clients send:

```json
{"date":"2026-10-18","identity":{"version":1,"definitionId":"registered-id","values":{"context-field-id":"option-id"}}}
```

GET uses JSON `identity` in the query, POST in the body alongside existing subjectRecordId,
clientRequestId, states, extraValues, overwrite and expectedUpdatedAt. Missing/incomplete/unknown
identity is rejected for writes. Omitting identity in GET is metadata-only (`contextRequired=true`),
not complete report coverage. With context, subjects[].reports contains one identity/current pair,
including explicit null; latest and summary are context-scoped. No cross-context implicit aggregate.
POST echoes identity. New-mode conflict.existing includes full configured stateValues/extraValues
and exact updatedAt, as well as existing differences/requested fields; Client must not refresh the
confirmed base to bypass a conflict. Idempotent retries preserve one effect across AppViews' shared
report identity. A request key reused with another payload returns IDEMPOTENCY_KEY_REUSED.

Generic create/update API paths on a governed entity return controlled
COMPOSITE_WORKFLOW_REQUIRED when they attempt to write; database guards also block web/import/bulk
and deletion bypasses. Identity roles/option values are immutable. Stage1 activates only on a new
empty target without legacy workflows. No generic/report deletion adaptation is implemented yet.
Requires the additive Core migration, applied only to local development in this task. Not deployed.

## STATE_UPDATE: SELECT extras — corrección 2026-10-24

GET del workflow publica extraFields SELECT con el serializador de campos existente, incluidas
opciones `{id,value,label,active,order}`, multiple y config. No habilita MULTISELECT como extra.
Estados conservan optionId. extraValues usa claves fieldId y valores FieldOption.value en GET/POST;
current/latest y el remoto de conflictos pueden añadir `extraValuesFormat: "field-value"`.
Las diferencias de conflictos SELECT extras entregan valores canónicos, sin alterar su resolución.
Clientes que lean cachés/respuestas anteriores sin esa marca deben resolver ID/valor sólo cuando
sea inequívoco; no deben aplicar la marca de una definición nueva a snapshots antiguos ni reescribir
comandos pendientes. No cambian permisos, scopes, idempotencia ni requisitos overwrite/base.

Orden de despliegue SELECT extras acreditado en el cierre 2026-10-24: Core corregido antes de Client.
El Client publicado conserva estados optionId y acepta los valores canónicos de lectura; su
formulario key/fieldId aún defectuoso se rechaza sin mutación. Client nuevo sobre Core anterior
puede enviar null cuando current omite un SELECT opcional; no utilizar ese orden ni volver a Core
anterior con Client nuevo activo. Verificar SHA/health/readiness y metadata antes de actualizar
Client; no dar por disponible la edición de extras en la transición. Sin migraciones ni activación
de configuraciones. Detalle/evidencia local y límites en STATE_UPDATE.

### STATE_UPDATE extras tipados / DECIMAL — candidato local 2026-10-25

Extras MULTISELECT: extraValues[fieldId] es un arreglo de valores canónicos de opciones, no optionId.
SELECT extra sigue siendo canónico; estados SELECT conservan optionId. Metadata extra incluye opciones,
actividad, configuración y cardinalidad mediante serializeApiEntityField. RELATION extra lee ID/label
(o arreglo para MANY) y escribe ID(s), validados en el contrato; etiquetas no son identidad.
Current/latest/conflicto incluyen los extras configurados. No se incorporan MULTISELECT a identidad.

EntityField.config.validation.decimalPlaces es opcional sólo para DECIMAL, entero 0–6; exceso devuelve
INVALID_FIELD_VALUE sin redondear ni modificar la fila. Transporte decimal número/string sigue admitido.
No hay cambios de schema, horarios ni DELETE remoto. Core corregido debe preceder a Client nuevo y la
activación de campos; no se certifica completitud de un catálogo por una página de resultados.

Errores conocidos de validación de extras en la transacción compuesta se mapean tras rollback al
mismo HTTP400 INVALID_FIELD_VALUE usado por el motor común; no quedan reservas ni idempotencia
parciales. No se transforma una excepción inesperada en resultado exitoso.


### STATE_UPDATE schedule metadata — compatibility boundary, disabled (2026-10-25)

POST workflow/state-update rejects own top-level schedule and scheduleApplication properties,
including null, with HTTP400 SCHEDULE_NOT_SUPPORTED before idempotency reservation or writes.
No schedule processing or activation is available in this release; unsupported metadata is not silently
discarded and acknowledged. Commands without these properties keep their existing contract/hash/replay.
Clients must retain the rejected intention/reference/snapshot for explicit review, without replacing
its authorization, base or clientRequestId. This adds no schedule fields to the legacy Attendance API.

### STATE_UPDATE: horarios opt-in (candidato local, no publicado)

Sólo destinos subject-date-fields/update-current activados explícitamente. GET añade
`schedulePolicy` y `scheduleResolution` del contexto seleccionado (resolved/unavailable/context-required).
Una resolución resolved transporta referencia/digest y aplicación inmutable; una unavailable
no autoriza altas. Current/latest y recibos llevan `scheduleApplication` individual o legacy
explícito en registros anteriores. No cambia selección de current, identidad, estados ni extras.

POST acepta `schedule: {schemaVersion:1,bindingId,revisionId,revisionDigest}` o legacy únicamente
para editar un registro previo sin aplicación. No acepta `scheduleApplication` del cliente.
Core construye el snapshot y lo persiste con contenido/auditoría/idempotencia, conserva el
aplicado al editar y reproduce recibos exactos. SCHEDULE_CLIENT_UPDATE_REQUIRED para escrituras
nuevas incompletas; SCHEDULE_REVISION_CHANGED si una alta guardada dejó de corresponder;
referencias inválidas no se aplican. Horario diferente al ya aplicado produce conflicto sin
reasignación. Sin política continúa el rechazo SCHEDULE_NOT_SUPPORTED del puente; solicitudes
sin horario y sus hashes conservan el contrato previo. La API genérica rechaza mutaciones a
entidades administradas con SCHEDULE_WRITE_REQUIRES_EDITOR.

No hay activación productiva ni API paralela de sincronización. El catálogo se administra por
acciones autorizadas del editor; sus revisiones se preparan en el GET del contexto, no mediante
una descarga de todas las combinaciones. SQLite v10/epoch2 y outbox existentes en Client.

### Optional configured field search for code readers — local candidate, 2026-10-27

WORKFLOW attendance/state-update config may include `codeSearch: { "fieldId": "source_text_field_id" }`.
Only a single active searchable TEXT/TEXTAREA source field is supported initially. The ID is stable;
labels, tenant names and particular credential formats are not rules. No automatic selection/write.

Existing workflow GET routes accept `searchFieldId` together with nonempty `search`. Core validates
it against the configured field under the existing assignment/user/contract guards. Incompatible IDs,
missing search text or combined personRecordId/subjectRecordId return a controlled400 response;
the requested filter is never silently dropped. Manual queries without searchFieldId retain global search.
Successful field responses include `searchFieldId` and `codeSearchField: { id, key, name, type }`.
The descriptor also accompanies ordinary reads for preparation/cache; the echo means the field branch ran.

The predicate is case-insensitive literal substring with trim exterior, no RUT/number/format conversion;
`_`, `%` and backslash are literal characters. Subject and latest matching use the same source field,
including composite identity. Limits/order/pagination remain unchanged (20 matching subjects online);
no proof of complete catalog/history/freshness follows from this query. POST bodies, optionId/value
contracts, expected versions, authorization and idempotency are unchanged. No schema migration.

Core must precede Client; new Client requires the echo and descriptor, while old Clients continue to
use manual/global search. Feature remains unconfigured in production. Scope and evidence are in
STATE_UPDATE, «Optional code-reader field search»; physical camera/original credential are not accredited.


### Comparación de búsquedas WORKFLOW v1 — candidato local, 2026-10-28

GET attendance/state-update añade searchComparison, opcional para consumidores anteriores:
{version:1,sourceEntityTypeId,fields:[{id,key,type,primary,policy,options?}],fingerprint,
applied:{mode:"definition"|"global"|"field"|"record",fieldId?}}. policy es null (legacy) o la regla
completa EntityField.config.searchComparison v1. fingerprint es JSON canónico de entidad/metadata,
no hash de datos ni garantía de frescura. `record` confirma lectura por ID, no ejecución de búsqueda.
searchComparisonVersion=1 es opcional; versión distinta se rechaza. Client nuevo lo solicita con texto
y exige modo/versión/source/fingerprint confirmados: el eco searchFieldId anterior resulta insuficiente.
Los POST, idempotencia y conflictos conservan sus contratos. Sin reglas, Core nuevo mantiene semántica
legacy; Client nuevo + Core anterior falla explícitamente en búsqueda no confirmada. Publicar Core antes
que Client; no activar reglas para lectores antiguos offline. Alcance/predicados y límites en STATE_UPDATE.
Sin migraciones; RECORDS, RELATION, REPORT/PANEL no aplican esta regla en esta etapa.


## STATE_UPDATE current por lotes v1 — IMPLEMENTADO LOCALMENTE, NO PUBLICADO — 2026-10-29

GET individual se conserva. Añade `currentBatchCapabilities: {version:1,maxSubjects:100,
configurationFingerprint:<sha256 de configuración/metadata>}` cuando el workflow define current.
GET del mismo endpoint con `currentBatchVersion=1`, `currentBatchFingerprint` anunciado y parámetros
`subjectRecordIds` repetidos pide de1a100IDs distintos (máximo200caracteres por ID). Conserva `date` e
`identity`; rechaza search/searchFieldId/subjectRecordId/page/pageSize combinados con lote. No consulta
latest ni summary. No modifica registros ni utiliza idempotencia de escrituras.

La respuesta incluye contrato/AppView, definición/configuración efectiva, fecha/contexto, capability y
`currentBatch:{version:1,requestedSubjectIds:[...],results:[{subjectRecordId,status:"resolved"|"error",code?}]}`.
`subjects` contiene sólo los resueltos, cada uno con propiedad current explícita: evento o null confirmado.
ID inexistente/fuera del origen autorizado: error SUBJECT_UNAVAILABLE sin datos; nunca current=null.
Error de serialización por sujeto: CURRENT_UNAVAILABLE. Fallo DB rechaza la petición, no acredita ausencias.
403 conserva asignación/permisos;409 CURRENT_BATCH_CONFIGURATION_CHANGED exige renovar metadata/reintentar;
400 rechaza contexto incompleto, versión, tamaño o combinación de parámetros. Contexto compuesto acota
slots por IDs de sujeto y fecha/combinación. No se devuelve producto cartesiano ni se consulta por sujeto.

Se reutiliza getStateUpdateWorkflowContext/findExistingStateUpdates(selection:workflow-current) y sus
serializadores. Criterio de fecha/ID/ausentes y modos existentes intacto; ninguna consulta de contenido
por fila. Core conserva las validaciones de contrato y asignación de AppView. El hash de configuración
no es autorización; el servidor relee y valida el contexto en cada lote.

Orden futuro Core→Client. Core nuevo/Client publicado sigue individual. Client nuevo/Core anterior sin
capability utiliza el contrato individual explícitamente negociado; respuesta de lote sin ACK/version/
fingerprint/resultados completos se rechaza, sin fallback masivo. Capabilities viejas tras rollback de Core
pueden provocar error de lectura hasta renovar metadata/reintentar; conservar Core compatible hasta vaciar
lecturas en vuelo o retroceder Client primero. No migración/configuración/activación nueva; Client nuevo
elige lotes automáticamente donde ya se preparaba current y existe capability. No cambia cuándo Inicio
prepara todas las experiencias. No altera horarios, pendientes ni contratos de escritura.


## Lectura opcional de sujetos por experiencia — subjectPresentation v1 (LOCAL, NO ACTIVADO)

Las respuestas GET Attendance/STATE_UPDATE pueden incluir subjectPresentation: descriptor v1 con
sourceEntityTypeId, config {version:1,titleFieldIds,secondaryFieldIds}, fields y fingerprint. Cada person/
subject seleccionado puede incluir presentation {version:1,subjectId,fingerprint,sourceUpdatedAt?,
capturedAt?,cells:[{fieldId,status,value?}]}. status distingue value/empty/unavailable/inaccessible.
Valores SELECT son canónicos con labels en descriptor; RELATION contiene etiquetas autorizadas, nunca
se solicita otra API por fila. La proyección es de lectura, no un registro ni permiso/identidad nueva.
subjectPresentationIssue comunica degradación visual segura. Sin config no se enriquece la respuesta.

Los comandos, query params, búsqueda/paginación y guardado existentes no cambian. Datos visuales
jamás se agregan a clientRequestId/overwrite/baseUpdatedAt ni snapshots de intención. No supone
cobertura completa/frescura y no sustituye displayName durable. Compatibilidad/validación y límites en
STATE_UPDATE, «subjectPresentation v1». Sin migración, activación o configuración productiva.


Cierre de convivencia29-10: el endpoint current por lotes también aplica withSubjectPresentation sobre
los sujetos resueltos autorizados. Descriptor/proyección idénticos al camino individual (salvo instante
de captura), preservando evento/null y recibo del lote. No altera búsquedas, escrituras ni permisos;
regresión PostgreSQL real local RED→GREEN. Detalle en STATE_UPDATE,cierre de convivencia29-10.


### Attendance: contexto SELECT/RELATION simple — implementación local 03-11-2026

Ampliación del contrato contextFieldIds: además de SELECT simple admite RELATION ONE. No cambia
persona+fecha ni los endpoints. contextFields SELECT y contextValues {optionId,label} conservan su
forma. RELATION entrega type=RELATION, multiple=false y config.relation con targetEntityTypeId y
relationKind=ONE; contextValues[fieldId] devuelve {id,displayName} o null (sin inventar etiquetas).
GET actual/latest resuelve las relaciones junto con Persona mediante sourceFieldId.

POST Attendance conserva contextValues[fieldId] como cadena/null: SELECT recibe optionId; RELATION
recibe targetRecordId. El adaptador escribe el valor SELECT canónico o el ID RELATION en extraValues.
POST STATE_UPDATE (camino Client) usa el mismo extraValues por ID y el motor existente valida destino,
contrato, cardinalidad y obligatorios, conserva omisión/null, revisión base, confirmación y replay.
No se eluden permisos del endpoint de catálogo ni se certifica catálogo offline desde esta metadata.
Sin schema/migraciones ni cambio de asignaciones. Requiere Client nuevo para configurar contextos
RELATION; no activar con runtimes anteriores. Evidencia local y límites en el respaldo de este lote.

### STATE_UPDATE — exclusión concurrente legacy (local 03-11-2026)

Sin cambiar el body ni las identidades existentes, subject/subject-date + update-current serializan
lookup/compare/escritura en PostgreSQL entre requests y AppViews con la misma identidad configurada.
Attendance usa el mismo camino, incluido POST legacy. Repetición igual devuelve UNCHANGED; diferencias
CONFLICT; corrección explícita valida expectedUpdatedAt. none/append y Definition/Slot v1 conservados.
Si una mutación subject-date encuentra varias filas, el resultado funcional ERROR incluye código
DUPLICATE_STATE_UPDATE_IDENTITY y conserva los registros. Client debe conservar la intención para
revisión, igual que otros errores funcionales; no resolverlo sobrescribiendo una fila arbitraria.
No cambia cobertura/frescura/preparación ni contrato SQLite/outbox. Esta garantía es cooperativa del
workflow: las escrituras genéricas legacy no adquieren el lock y un Core anterior tampoco. La política
universal por entidad/v2 queda propuesta en STATE_UPDATE.md, sin activar ni migrar entidades existentes.

### Workflow write contract v1 — opt-in local, 04-11-2026

Las lecturas Attendance y STATE_UPDATE, incluido current por lotes, añaden `workflowWriteContract`:
null = sin política; objeto = `{version:1,configurationFingerprint,requiredCapabilities:["relation-context-v1"],authorized,acceptNewCommands}`.
Su origen es la política validada del destino, no headers del cliente. Lecturas y búsquedas conservan
su autorización normal; anunciar metadata no concede escritura.

Para un destino protegido, el comando STATE_UPDATE añade `writeCommand` con versión1, la huella
recibida y `capabilities:["relation-context-v1"]`; cada entry del POST Attendance lo lleva igualmente.
Se exige ID explícito de cada contexto obligatorio en extraValues/contextValues aun con registro
existente. Se conservan los contratos optionId de estados y valor canónico de extras SELECT/ID RELATION.
CREATED/UPDATED/UNCHANGED devuelven el comando reconocido y el recibo idempotente lo conserva.

Rechazos seguros: WORKFLOW_WRITER_REQUIRED, WORKFLOW_NOT_AUTHORIZED,
WORKFLOW_COMMAND_INCOMPATIBLE, WORKFLOW_CONTEXT_REQUIRED y WORKFLOW_WRITES_PAUSED.
Un resultado ERROR de workflow sigue el envelope por sujeto/entry existente; API genérica devuelve
error HTTP400. No es fallo de red ni permiso para retry infinito. La reserva propia sin efecto se
libera al rechazar por guarda; ningún recibo completado se elimina. Replay completado mantiene hash,
autorización y scope previos. Un body que simule capacidades en POST/PATCH genéricos sigue rechazado.

`AppView.config.workflowWritePolicy` v1 es optativo, requiere ADMIN y se guarda por las acciones del
editor. La configuración inicial debe estar pausada y listar la AppView propietaria y los IDs autorizados.
Ausencia de campo en formularios anteriores conserva la política; desarme requiere pausa y confirmación
explícita. Sin política no cambian payloads legacy. No hay nueva migración ni activación por despliegue.


### Compatibilidad de cardinalidad RELATION — 05-11-2026

La semántica proviene de `config.relation.relationKind` (ONE/MANY), no de combinarlo con el booleano genérico `multiple`. Las nuevas definiciones editadas en Core exigen espejos coherentes. El formato histórico de metadata/valores existentes se conserva para clientes anteriores: no se reescriben campos ni registros al leerlos. Un único ID o un arreglo antiguo con un solo ID continúa siendo válido para ONE; dos IDs son rechazados sin mutación. Si un ONE ya contiene múltiples vínculos históricos, la lectura conserva todos para revisión explícita. No se elige uno ni se pierden relaciones al serializar. La revalidación dentro de la transacción impide que un comando validado con metadata antigua eluda una reducción posterior. Idempotencia, permisos, auditoría y contratos de estados/SELECT se conservan.


## Offline revision manifest — shadow diagnostics, 11-11-2026

New authenticated GET `/api/v1/contracts/:contractId/offline/manifest`: optional `version=1`,
`date=YYYY-MM-DD`, `month=YYYY-MM`, repeated `appViewId` (distinct, assigned). Strict query/context
validation; 100 views/200 entity definitions maximum. Response envelope includes scope, epoch,
authorization/views/configuration hashes, entity data revision strings, requested coverage and
tracking status from one read-only REPEATABLE READ snapshot. Coverage is never certified here.

`mode=shadow`, `reuseAllowed=false`, `clientMaySkipReads=false`, `revisionBoundBusinessReads=false`
are unconditional. Existing business APIs and Client downloads are unchanged. No ETag/304 or
public response caching: Cache-Control no-store. Missing migration/database gives 503
OFFLINE_MANIFEST_UNAVAILABLE; authorization/query failures remain explicit. It never returns an
empty manifest as a substitute for those errors. See [shadow contract](OFFLINE_REVISION_SHADOW.md).


## Revision-bound business GETs — shadow negotiation, 11-11-2026

[Protocol and endpoint coverage](REVISION_BOUND_READS.md): optional readRevisionVersion=1
seals existing business GET data in READ ONLY / REPEATABLE READ. Top-level readRevision includes
manifestVectorRevision linked to the shadow manifest's readBindingVector, selection/request/content
hashes and coverageCertified=false. Pages >1 require expectedReadRevision; mismatch is explicit 409,
never a mixed or unversioned page. Existing requests and all writers remain unchanged. No ETag/304,
Client reuse, new report/pagination capability or download omission is enabled.


## Attendance: cobertura de Observación en latest (12-11-2026, local)

GET /api/v1/contracts/:contractId/views/:appViewId/workflow/attendance conserva búsqueda,
filtros, permisos, fecha, orden y límite latest=10. Sin búsqueda/personRecordId, items=[]
es intencional: no acredita ausencia de registros. La cobertura del día usa latest y summary.

Cuando la AppView configura observationFieldId válido, la misma consulta selecciona ese
EntityValue y devuelve observationProjection={version:1,fieldId:<ID configurado>} y
latest[].observation: string|null. Una cadena vacía sigue vacía; sin EntityValue/texto se
representa null explícito. Sin configuración ambas propiedades se omiten. No se infiere
el campo por su nombre ni por otros textos. No cambia la proyección current de items.

El sello readRevision opcional incluye este contenido en la misma transacción RepeatableRead;
no cambia su versión ni habilita reutilización. Clientes anteriores pueden ignorar estas
propiedades aditivas. El Client nuevo acepta latest Observación sólo con versión/fieldId
coincidentes y propiedad string|null presente; Core anterior conserva su fallback current
bajo demanda, pero no obtiene una acreditación mensual a partir de contenido ausente.

latest no es una colección paginada completa: si summary.totalRegistered supera los eventos
devueltos (máximo 10), el día y su recibo mensual siguen incompletos. No hay endpoint, SQL,
esquema, migración, escritor, regla de negocio ni modificación de sincronización nuevos.
La publicación futura requiere primero las etapas Core de revisiones y esta proyección,
después el Client; revertir la proyección retira acreditación nueva, no datos locales.


## Attendance: snapshot diario paginado, 12-11-2026 (local)

El límite legacy de latest=10 pertenece a la vista reciente, no acredita todos los eventos.
El mismo GET anuncia daySnapshotCapabilities={version:1,maxPageSize:100}. Sin opt-in conserva
items/búsqueda, últimas diez filas, orden y summary. Clientes anteriores ignoran la capacidad.

Opt-in: ?date=YYYY-MM-DD&daySnapshotVersion=1&page=1&pageSize=100&readRevisionVersion=1.
Devuelve latest de esa página y daySnapshot={version:1,page,pageSize,total,totalPages,hasMore}.
pageSize admite 1..100; page es entero positivo seguro. No se admite búsqueda/persona/filtro
con este snapshot del día. Conserva estados, contextos SELECT/RELATION, Observación vinculada
y presentación autorizada. Todas las consultas/predicados/count/etiquetas comparten READ ONLY
REPEATABLE READ. El orden sigue updatedAt DESC,id ASC; skip/take se aplican en PostgreSQL.

Toda página posterior exige expectedReadRevision de la primera página; selección incluye
fecha, versión y tamaño, y excluye sólo page. Datos/relaciones/metadata/autorización cambiados
producen HTTP409; no hay retry ni fallback sin revisión. Aun página1 requiere readRevisionVersion=1.
El sello permanece en sombra, coverageCertified=false/reuseAllowed=false. El consumidor acredita
completitud local, no la bandera del servidor. Una página es siempre una parte, no todo el día.

No cambia escritores, unicidad, auditoría, permisos, idempotencia, calendario ni almacenamiento.
No hay esquema ni migración nueva. Requiere las etapas previas de revisiones/Observación. Publicar
Core antes que Client. Core anterior no anuncia la capacidad: Client conserva cobertura legacy
limitada y no inventa un certificado completo. Revertir Core exige retirar antes el Client nuevo
o aceptar fallos explícitos en descargas activas; preservar siempre el snapshot local anterior.


## Offline manifest compatibility negotiation — shadow v2, 13-11-2026

The authenticated manifest accepts opt-in `version=2` plus required `nonce`,
`readRepresentationVersion`, `receiptVersion` and `storagePolicyVersion`. Optional expected scope,
vector, epoch and definitions produce explicit match/mismatch/not-requested comparisons in the same
read-only snapshot. See [full query/response contract](OFFLINE_MANIFEST_NEGOTIATION.md).
V1 JSON and bound business reads remain unchanged; authentication denials now explicitly use no-store.
Compatibility-only, shadow and all omission/reuse permissions remain false. No Client, writer,
migration, storage or policy activation changes. Old Core rejects v2: no legacy response may certify it.


## 13-11-2026 — Gate selectivo local de Attendance

[Contrato y límites](SELECTIVE_OFFLINE_REUSE.md): policy2 optativa Core/Client, apagada por defecto;
recibo mensual íntegro del mismo handle/sesión y consumo dentro de su transacción de inspección.
Rechazo conserva descarga normal; retirada final provoca una sola pasada ordinaria localizada.
Catálogos y otros workflows continúan descargándose. Sin nueva migración, motores offline,
comandos o sincronización; sin producción, commit/push/deploy.


## Attendance repetition policy (local, 2026-11-16)

AppView.config.repetitionPolicy is optional: ONE_PER_DAY (including absent), MULTIPLE_WITH_WARNING,
or MULTIPLE. Existing definitions and data are not rewritten. GET Attendance adds repetitionPolicy,
items[].dailyRecordCount, and (multiple policies plus personRecordId) dailyRecords for the selected day.
Multiple reads retain every recordId/version/context. eventOccurredAt is device capture time from
creation audit, with server createdAt fallback for older events; DATE remains the configured date.

New multiple captures use POST workflow/state-update with clientRequestId and matching repetitionPolicy.
Core requires repetitionAcknowledged=true when the warning policy finds existing records. Targeted edits
require targetRecordId, overwrite=true, expectedUpdatedAt, and matching person/date/target; unavailable
selection never becomes a create. Version conflicts and idempotency remain explicit. eventOccurredAt,
when provided at creation, is canonical UTC ISO text and part of the immutable request hash.
GET STATE_UPDATE exposes workflow.repetitionPolicy for authenticated compatibility checking.
Legacy POST Attendance remains unchanged for ONE_PER_DAY and explicitly rejects multiple policies.
No migration or gate activation is included. Full semantics and rollout/rollback constraints:
[ATTENDANCE_REPETITION.md](ATTENDANCE_REPETITION.md).

### Attendance repetition command transport — 2026-11-17

POST `/api/v1/contracts/:contractId/views/:appViewId/workflow/state-update/repetition` accepts only explicit MULTIPLE or MULTIPLE_WITH_WARNING commands and delegates to the existing authenticated STATE_UPDATE handler. Request/result, permissions, locks, audit and idempotency are shared. It has no GET or alternative persistence engine. Older Core returns 404/405; Client must never fall back to legacy POST for a repeat command, including after a successful compatibility GET. Default Attendance and other STATE_UPDATE consumers retain their existing POST path. Omitted repetition policy and ONE_PER_DAY share the legacy canonical request hash; redundant explicit default does not invalidate a retry across upgrades. Multiple policies remain part of the immutable hash.

### PANEL DATE initial value: TODAY (local additive option, 2026-11-17)

A filter with `valueType: "DATE"` can optionally declare:

```json
{ "id": "date", "valueType": "DATE", "required": true,
  "defaultValue": { "type": "TODAY", "timeZone": "America/Santiago" } }
```

This is a relative configuration descriptor, not a saved calendar date. The filter editor exposes
"Valor inicial: Hoy" and an explicit IANA timezone. Core validates the descriptor on create/update
and read, rejects invalid zones and non-DATE target fields (including DATETIME), and preserves
older configurations without adding any default. The normal panelConfig FormData carries the
object unchanged. No SQL, expression language, schema migration or business-record write is needed.

Client resolves the day when opening the panel/scope, based on its device clock and Intl timezone
rules. Its ordinary `filters` query contains the concrete `YYYY-MM-DD`; required-filter validation,
COUNT/COUNT_DISTINCT/conditions, detail and pagination keep the current semantics. Core intentionally
does not infer TODAY when a request omits a date, so older clients keep their manual selection and
cannot accidentally broaden a required-date query. Exact query receipts and snapshots remain date-bound.

Publish compatible Core, then Client, then configure an experience explicitly. Do not activate this
property while relying on old Client for automatic initial selection. Before rolling Core back to a
strict parser without this property, remove only the descriptor using compatible Core; preserve manual
filters, configuration and all business data. This local change activates no productive configuration.

### PANEL complete relation groups and inverse counts (local additive extension, 2026-11-17)

`RECORDS` datasets may opt into `groupBy: { relationFieldId, primaryFieldId?, secondaryFieldId? }`.
The relation must be ONE and selected in fieldIds; heading fields must be configured direct projections
of that relation. Core groups by stored target ID, never display text. It keeps each source record
independent and paginates complete groups after all configured filters. The response adds `grouping`
with group keys/related IDs, counts and member IDs, and `pagination.unit=GROUP`. Pagination total
counts groups; `grouping.totalRecords` counts all selected records. Every member of each visible group
is returned in rows. Empty days return zero KPIs and no groups. KPI aggregations still operate on the
full selected record set, before pagination; COUNT_DISTINCT of a relation is distinct target IDs.

A dataset based on a master/resource entity may add `relationCounts`:

```json
[{"id":"usage","label":"Historical use","sourceEntityTypeId":"<events>","relationFieldId":"<event-to-resource-ONE>",
  "difference":{"fieldId":"<numeric-initial>","label":"Remaining","emptyLabel":"No initial amount defined"}}]
```

Each descriptor projects `count:<id>` (INTEGER) and, if configured, `difference:<id>` (DECIMAL) into
schema/row values, selectable by the existing TABLE column editor. The difference reuses the existing
SUBTRACT arithmetic. It is never persisted into the initial field. All active source/target definitions
must belong to the same authorized contract. Source relations must be ONE and target this dataset's
entity. Multiple/corrupt destinations fail explicitly instead of multiplying a source record. Master
rows without events remain present with count zero. Missing numeric values remain null; initial and
difference schema fields carry the configured emptyLabel; negative results are preserved. TEXT initial
fields are rejected, with no automatic coercion or configuration/data repair.

Optional `filters` in a count accept only fixed FIELD_VALUE conditions (EQ/IN/HAS_VALUE), using stored
field/option identity. They deliberately reject PANEL_FILTER; view day, search and pagination never
restrict historical counts. Both configured SELECT states count unless the descriptor explicitly says
otherwise. Physical deleted records are absent; no cancellation is inferred from labels or observations.
The result represents existing authorized server records, not deleted audit history or physical stock.

The editor exposes base entity, ONE grouping, related heading fields, inverse source/relation, numeric
initial field, labels, and fixed conditions. Example with fictitious IDs/quantities only:
`docs/examples/panel-daily-resources.json`. It has only the dynamic DATE filter; the resource is event
data and does not filter the daily summary. The historical resource dataset has no day binding.

New results carry `coverage: { source: "SERVER", includesPending: false }`. Clients must not add
unreconciled local workflow intents to counts, nor infer completeness from a group page. Existing
revision-bound routes use the same read snapshot; sourceEntityTypeId is included by current manifest
dependency traversal, including relation edits, deletion, metadata and authorization. No migrations,
writes, new workflow type, offline preparation trigger or synchronization engine is introduced.

Deployment is Core then Client, then explicit configuration. Older Core rejects these descriptors;
older Client lacks group-page semantics, so do not configure them before compatible runtime delivery.
Before rolling Core/Client back, remove new descriptors and dependent columns/modules via compatible
Core while preserving every business record, initial value and local pending operation.

Derived inverse counts/differences are TABLE outputs in this extension. They are not offered as metric
inputs or metric conditions; Core rejects those unsupported configurations. Ordinary source-field
metrics, option conditions and related display-field conditions retain their existing behavior.


### PANEL consumer capabilities — local guard, 2026-11-18

New PANEL descriptors require explicit consumer capabilities, not a bundle-number guess. A capable
consumer sends a standard, CORS-safelisted Accept value (ASCII token parameters, below 128 bytes):

`application/json;opco-panel=1;features=counts-v1.difference-v1.groups-v1.today-v1`

The requirements are derived from the configured TODAY default, groupBy, relationCounts and optional
difference. Missing/malformed/unknown-version advertisements grant no capability. This is content
negotiation, not an authorization grant: contract membership and AppView access are checked first.
Neither a new permission nor an identity, migration, writer or business rule is introduced.

For a compatible definition, all existing responses remain unchanged. A feature-requiring PANEL
response adds panelCompatibility {version:1,status:compatible,required,accepted,definitionRevision}.
Core rejects an insufficient consumer with HTTP426/PANEL_CLIENT_UPDATE_REQUIRED and the ordinary API
error message before selecting datasets, validating filters or querying business records. The guard is
inside getApiPanel, so both direct and revision-bound reads use the same admission rule.

GET views preserves every assignment and all compatible experiences. For an incompatible PANEL it
projects a valid legacy TABLE update shell, with no TODAY, grouping, inverse counts, business rows or
required filters. It retains the real identity and definition revision and adds panelCompatibility
status=update-required. This projection is transport-only; the stored AppView is untouched. An already
open legacy Client is independently denied at the dataset endpoint even if it retains earlier metadata.
The legacy API error envelope carries the user-facing update message; it need not know the new code.
Responses use Cache-Control:no-store and Vary:Accept to prevent cross-consumer HTTP cache variants.

Feature acknowledgements (including per-view projections) are part of effectiveContext for revision
selection/request binding. Legacy representations without these fields keep their original fingerprints.
A consumer cannot combine pages or metadata from different admitted representations under one revision.
Manifest V1/V2, authorization, epoch and data revision tracking retain their existing mechanisms.

A server cannot retract data already interpreted by a disconnected unmodified Client. A legacy tab
with previously cached incompatible data can still read it offline; no server guard or service-worker
installation fixes its running JavaScript. Safe activation therefore deploys this Core guard before
new descriptors are distributed, then a capable Client; verify already-open older Client rejection
and compatible cached consultations before activation. Keep feature-aware rollback versions after
new snapshots exist; do not roll back to a reader lacking group semantics or delete local storage.
No production activation or quantity-field conversion is performed by this local patch.

The Accept advertisement also accompanies manifest V1/V2 requests. The manifest excludes only
feature-incompatible PANEL views from its genericReuse offer; an already-open legacy consumer cannot
use an otherwise current receipt as an online admission bypass. All compatible views and Attendance
negotiation retain their policy. This does not rotate epoch, alter the vector or introduce a new
cache/queue. The route uses no-store and Vary:Accept. Responses/data already admitted before the guard
was deployed, or rendered without a subsequent remote check, cannot be withdrawn retroactively.

## Captura automática opcional de Attendance (candidato local 2026-11-18)

Attendance puede configurar `captureTime: {fieldId, timeZone}`. El editor permite elegir un DATETIME simple, opcional, sin default ni unicidad y una zona IANA (ejemplo America/Santiago). DATE conserva exactamente el día operativo y la identidad existentes. Omitir captureTime mantiene el comportamiento anterior. Un campo con valores anteriores no administrados no puede vincularse como captura; no hay backfill. Una vinculación con historial no puede eliminarse ni cambiar de campo/destino.

La confirmación definitiva del alta genera un solo `eventOccurredAt` UTC ISO con milisegundos. Con advertencia se genera en “Confirmar uno adicional”; cancelar no crea intención. El mismo instante y clientRequestId persisten en el outbox compartido antes de enviar. Ningún reintento recalcula la hora. Core sólo lo copia al DATETIME en CREATED; UPDATED y UNCHANGED devuelven el valor original, incluido null histórico. `createdAt` y `updatedAt` siguen siendo marcas del servidor y no acreditan captura. No se corrigen relojes del dispositivo.

El contrato de lectura y ACK incluye `captureTime:{version:1,fieldId,timeZone,value,source}`, donde source sólo es DEVICE_CONFIRMATION cuando existe valor. El comando envía `captureTime:{version:1,fieldId,timeZone}` y el instante en eventOccurredAt; no se duplica como extraValue. La ruta dedicada `/api/v1/contracts/:contractId/views/:appViewId/workflow/state-update/capture` evita que un Core anterior interprete parcialmente el comando (404/405, sin fallback). Core actualizado rechaza comandos antiguos/incompletos contra una experiencia habilitada con CAPTURE_TIME_REVIEW_REQUIRED o CAPTURE_TIME_REQUIRED. El despliegue debe ser Core → Client → configuración opcional; no activar durante una cola antigua sin revisarla.

Pendientes antiguos sin captura se conservan para revisión explícita, con su clave y datos; no se les asigna la hora de sincronización. Los idempotency receipts completados siguen siendo reejecutables. No hay migraciones de BD, nueva cola, cambios de identidad, política de repetición ni motor de sync.

Las altas por editor/API/import genéricos de un destino con captura automática requieren un workflow compatible. Las actualizaciones de otros campos conservan el DATETIME y siguen sus permisos/versiones habituales; intentar modificar/eliminar el valor automático falla CAPTURE_TIME_IMMUTABLE. El importador no lo expone. Otros workflows no pueden eludir esta protección. Desactivar una AppView no desprotege su historial. El campo vinculado no puede desactivarse ni cambiar a un rol incompatible.

Attendance ordena sus registros por el DATETIME acreditado, descendente, con desempate por identidad, sin usarlo como identidad. PANEL conserva sus ordenamientos configurables; una columna DATETIME puede configurar `captureTime:{timeZone,operationalDateFieldId?}` para presentación compacta y detalle. Requiere la capacidad aditiva PANEL `capture-time-v1`; el guard existente rechaza/proyecta consumidores incompatibles. Los valores y los cálculos no se alteran.


## Calendario operativo opcional — local 2026-11-19

Definición Attendance opcional, DATE automático/manual, franjas SELECT sin sustitución y
PANEL vinculado: [OPERATIONAL_CALENDAR.md](./OPERATIONAL_CALENDAR.md). Transporte único
eventOccurredAt y ruta versionada; pendientes conservados. Sin migración, publicación ni
configuración productiva. Activación captureTime sigue pendiente.


## Aviso de transición configurable — 21-11-2026 (local sin publicar)

[TRANSITION_NOTICES.md](./TRANSITION_NOTICES.md): texto y vigencia por AppView Attendance/PANEL,
conservados en el JSON/caché existente y mostrados en el sector único de comunicaciones.
Sin cambios en negocio, calendario o pendientes. No activa Misceláneos ni certifica las
comprobaciones operativas pendientes de sus dispositivos.

## POST PANEL export

Contrato, cuerpo, autorización, capacidad `range-v1`, snapshot y archivos completos:
[PANEL_EXPORT.md](PANEL_EXPORT.md). Respuesta JSON privada/no-store; no se modifica
el GET paginado ni se admite `complete` desde URL. Errores de volumen/configuración
no autorizan fallback a una exportación parcial o una copia guardada.

### Compatibilidad opt-in de campo entero

Una entidad puede configurar `EntityField.config.integerReplacement` en su INTEGER canónico. El servidor relee metadata bajo el fence de escritura, acepta el alias TEXT retirado para altas y exige versión vigente para cambios de cantidad. Contradicciones o valores archivados ambiguos generan conflicto, no éxito ni descarte. El cuerpo original mantiene su hash idempotente y la traducción se audita. Véase `INTEGER_FIELD_REPLACEMENT.md`, incluyendo importación y restricciones de rollback.

## Entity definition: integer replacement review metadata

An active INTEGER configured with integerReplacement exposes version:1, sourceFieldId and source:{id,key,name,type:"TEXT"} in its serialized config, only when the source is present in the same authorized entity definition. Inactive source fields remain excluded from the writable fields array. This read descriptor enables explicit review of old rejected commands; it does not translate client keys by label, change stored configuration or grant a write permission. The records write/idempotency protocol remains unchanged.


## 18-12-2026 — CREATE original receipt (S01 reconstruction)

`POST /api/v1/contracts/:contractId/entities/:entityTypeId/records` returns
`{ "ok": true, "data": { "record": { ... }, "createReceiptVersion": 1 } }`.
Status remains 201 for creation and 200 for an idempotent replay. `record` is the
original serialized CREATE result, including its original `updatedAt`, captured and
stored in the write transaction. A replay never substitutes a subsequent PATCH state.
GET and PATCH responses retain their existing contracts.

Reusing a different command retains the existing idempotency conflict behavior.
A legacy key without an intact original receipt, or with an incompatible definition,
returns 409 `CREATE_RECEIPT_UNAVAILABLE` without creating another row. The caller must
preserve its local pending intent for explicit recovery; it must not invent another
key to bypass this condition. Deploy Core before a Client requiring this marker.
New Client against old Core retains an unconfirmed CREATE instead of treating the
unversioned response as a verified ACK; that mixed deployment is not fully functional.
See [SYNC_CRITICAL_REBUILT_20261218.md](SYNC_CRITICAL_REBUILT_20261218.md).


## Cross-version CREATE evidence and sync capabilities — 2026-12-19

GET /api/v1/contracts/:contractId/sync-capabilities uses normal contract authorization
and no-store; version-1 capability data is additive, independent of release numbers.
POST records optionally accepts createEvidenceAcceptance:["original-v1","identity-v1"].
Original S01 receipts keep createReceiptVersion:1. Only opted-in Clients can recover
old null-receipt keys as createEvidence:{version:1,kind:"identity-only",clientRequestId,
recordId}; that response is a current representation, never the original write version.
Old Clients keep the safe CREATE_RECEIPT_UNAVAILABLE response for those historical keys.
Payload mismatch/orphans/corrupt modern receipts are not downgraded. No schema change.
Full contract, legacy profile and limits: [VERSION_COMPATIBILITY.md](VERSION_COMPATIBILITY.md).


## S07.4 — conflictos FACT en transporte legacy

Tras persistir atómicamente intención y recibo, POST state-update devuelve426 INDEPENDENT_OPERATION_CLIENT_UPDATE_REQUIRED para un conflicto FACT sin comando independentOperation validado. No altera el recibo central ni respuestas STATE/modernas/aceptadas. V2.1 conserva failed/outbox y requiere actualizar para resolver, sin ofrecer convergencia STATE. Replays mantienen la guarda. Los conflictos ya expuestos por una versión anterior requieren actualizar el perfil. Publicación y activación FACT separadas.
