## Validación heredada y predeterminados — candidato local 27-12-2026

Los estados publicados por el workflow son obligatorios cuando lo exige la entidad o la experiencia. La experiencia sólo añade restricciones: no rebaja la base. La validación autoritativa combina ambas sobre valores existentes y solicitados, manteniendo las comprobaciones previas del comando. No se reescriben masivamente configuraciones. Los defaults automáticos legítimos de campos obligatorios no expuestos se consideran al crear; un flujo nuevo no puede guardarse si omite campos obligatorios sin valor automático disponible. Los roles sujeto/fecha/identidad ya suministrados no se piden otra vez.

El editor recibe required de la entidad, muestra «Obligatorio por la entidad» y bloquea su desactivación. No persiste la regla derivada como restricción nueva del flujo; conserva las restricciones explícitas anteriores. El selector default SELECT tiene estado local editable, permite cambiar/eliminar, recupera la opción guardada y no publica una opción incompatible o inactiva. No se asignan resultados favorables automáticamente. Sin modelos, protocolo ni migraciones nuevos.

La recuperación de altas rechazadas se implementa en Client usando el contrato existente. La prueba dirigida PostgreSQL acredita INVALID_FIELD_VALUE/HTTP400 después del rollback sin registro ni idempotencia aceptada; una sucesora válida crea un registro y su replay es idempotente. Una intención vieja distinta posterior conserva el conflicto FACT. No se amplía este permiso a cualquier error400, conflictos o respuestas inciertas.

Validación dirigida del candidato: tests de configuración/runtime/serialización, PostgreSQL sintético local y SQLite real en Client. Las matrices completas y el recorrido visual del bundle final no se repiten aquí; no constituye autorización de publicación. Los dos fallos de textos REPORT del editor también se reproducen en origin/main y permanecen fuera del alcance.

## S07.1 — integración con Local-first V2.1

Las garantías S07 STATE/FACT se integran sobre Client e7804aa conservando el scheduler y admisión publicados. Sin cambios de esquema ni activación productiva. [Validación por capas y pendientes S07.2](S071_INTEGRATION_20261222.md).

## S07 — desarrollo en validación

La semántica configurable de hechos, procedencia propia, decisiones durables y límites de rollback se documentan en [S07](S07_INDEPENDENT_OPERATIONS.md). No constituye GO mientras la matriz siga pendiente.

# State Update

`state-update` is the official workflow primitive for updating operational state in a configurable target `EntityType`. It supports a source subject record, one or more state fields, optional extra fields, optional date semantics, uniqueness rules, append history, current-record updates, conflicts, audit, and offline-safe idempotency.

## Config

State-update AppViews use `type = WORKFLOW` and `workflowKey = state-update`. The config references only records and fields owned by the same contract:

- `sourceEntityTypeId`: subject entity.
- `targetEntityTypeId`: entity where events/current state are persisted.
- `subjectFieldId`: target `RELATION` field pointing to the source entity.
- `stateFields`: one or more compatible target fields with `required` metadata. Supported state field types are `SELECT`, `TEXT`, numeric fields (`INTEGER`, `DECIMAL`, `MONEY`), `DATE`, and `BOOLEAN`. `defaultOptionId` is only valid for `SELECT`.
- `extraFieldIds`: supported target fields captured with the state update.
- `dateFieldId`: optional target `DATE` field.
- `uniqueness.mode`: `none`, `subject`, or `subject-date`.
- `historyMode`: `append` or `update-current`.

`attendance` remains a compatibility preset. Its AppView keeps `workflowKey = attendance`, while the backend maps Persona, Fecha, Estado, and Observacion into this engine with `subject-date` uniqueness and `update-current` history.

## Operational Diagnostics

Workflow endpoints echo sanitized `X-Opco-Request-Id` values and expose `Server-Timing` for browser diagnostics. `POST /workflow/state-update` reports route, auth/body/engine/serialization phases plus engine timing marks; `GET /workflow/state-update` and Attendance workflow GET/POST expose route-level timing. Timing logs fingerprint contract/appView scope and never include payloads, tokens, names, full IDs, or form values.

## Online/Offline Contract

Clients POST this wire format:

```json
{
  "clientRequestId": "stable-device-request-id",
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
    "extra_field_id": "value"
  },
  "overwrite": false,
  "expectedUpdatedAt": "2026-08-22T12:00:00.000Z"
}
```

Offline clients must keep one stable `clientRequestId` per intended command. A retry with the same semantic payload returns the same stored response. A reused key with a different semantic payload is rejected with `IDEMPOTENCY_KEY_REUSED`.

## Exact Intention

The state-update intention includes:

- ExternalApp, authenticated user, contract, AppView, and workflow operation scope.
- `subjectRecordId`.
- `date`, when configured.
- `states`, sorted by field id.
- `extraValues`, sorted by field id.
- `overwrite`.
- `expectedUpdatedAt`, when present.

Omitted extra fields are preserved and are not compared as requested nulls. Explicit `null` means clear the value when validation allows it. Empty string, `false`, `0`, and `null` remain distinct. JSON key order is not meaningful.

## History Modes

`append` always creates a new target record for a new idempotency key. Retrying the same key and payload replays the original event; it must not create a second record or audit event.

`update-current` finds the current target by configured uniqueness. For `subject-date`, the current record is the record matching both subject and date. It never silently overwrites a differing current record.

## Visible Workflow Current Selection

For generic workflow GET `subjects[].current`, `uniqueness.mode = subject` with a configured
`dateFieldId` selects the record with the greatest non-null value of that configured DATE field.
It follows the existing latest-event criterion: date descending, record id ascending on equal dates;
records missing that date are excluded. If none has a date, current is null. Revision numbers,
createdAt and updatedAt do not select this visible current. updatedAt remains the remote version.

This selection is explicitly requested by the workflow GET. The default lookup used for mutations,
uniqueness/conflict checks and the STATE_UPDATE CURRENT report projection is unchanged. Subject-date
scopes (including Attendance) and workflows without a configured date retain their existing lookup.
The distinction is deliberate in this narrow correction; it does not redefine mutation targets or REPORT.

2026-10-04 validation: three new selection regressions failed before the correction. Five regressions
now cover newer date versus later modification/revision, date ties, missing dates, no-date compatibility
and unchanged update-current conflict target. The focused workflow/Attendance/api-reports run passed
71 tests; typecheck and lint passed. Local Core/PostgreSQL returned R1 dated October 4 as current and
first latest ahead of R99 dated October 3 with later updatedAt. Client Chrome 154, an exclusive profile,
real Expo SQLite OPFS and a prepared shell verified R1 on first offline opening/search and after full
browser close/reopen with both local services stopped. This exercises the active October 4 date, not
all historical offline scopes or mutations. Production Error finalizing statement remains unexplained.
Fixture/profiles/processes cleaned; client STATUS and OFFLINE_FIRST_AUDIT hold full provenance/limits.

Technical closeout 2026-10-04: the unchanged implementation and regression blobs are
`864f4cd0f41bd9171b6c525733a207159a7e6095` and `2ff9572ccc3e219f5ff75c8e77ec5474e7dc5b14`.
Full `npm run test`: 111 files passed, 2 skipped; 1112 tests passed, 16 skipped. The skipped files
are opt-in PostgreSQL integration suites for record PATCH and PANEL; their flags were not enabled
and no new fixtures were created. `npm run build` passed compilation, TypeScript and 20 static pages.
Prior standalone typecheck/lint and browser evidence are reused against identical source/test content.
No additional runtime change or browser run. Build outputs remain ignored and excluded from the lot;
no deploy occurred. Exact publication scopes and unrelated Client pending work are in Client STATUS.

## Conflicts

Without overwrite, an existing current record produces:

- `UNCHANGED` only when every requested state and every requested extra value match after normalization.
- `CONFLICT` when any requested state or requested extra value differs.

For state fields, a missing, `null`, or blank current value is treated as no state yet and the first requested valid value is accepted. For `SELECT`, a non-blank current value that cannot be resolved to an active option remains conservative and produces `CONFLICT` instead of silently replacing potentially corrupt or legacy data.

Conflict differences use this conceptual shape:

```json
{
  "fieldId": "field_id",
  "kind": "state",
  "currentValue": "current_option_id",
  "requestedValue": "requested_option_id"
}
```

For state fields, responses also keep option id/label fields for compatibility. Relation extras compare target record ids, not display names. Select extras compare canonical option values. Date and time extras compare canonical date/time values.

Conflict responses may include `conflictReason`, currently `CURRENT_VALUE_DIFFERS` or `EXPECTED_UPDATED_AT_MISMATCH`, as additive diagnostic metadata.

## Overwrite

Overwrite requires `overwrite: true` and an `expectedUpdatedAt` equal to the current record version. If the current record changed since the client saw the conflict, the engine returns a fresh `CONFLICT` and does not write. Accepted overwrite updates only submitted states and submitted extra fields; omitted extras are preserved.

A conflict response and its resolution are different semantic commands. Retrying the original conflict probe uses the original `clientRequestId`; confirming overwrite must use a new `clientRequestId`. Reusing the original key with `overwrite: true` or any other changed payload returns `IDEMPOTENCY_KEY_REUSED`. A new key for the overwrite is valid and is not blocked by the earlier persisted `CONFLICT`.

## Idempotency

`ApiIdempotencyKey` has a unique key on:

```text
externalAppId + operation + clientRequestId
```

For state-update, `operation` includes contract, AppView, and adapter. The database unique key is still scoped to `ExternalApp + operation + clientRequestId`, so clients should treat `clientRequestId` as unique per ExternalApp operation. The request fingerprint also includes the authenticated user, so the same database key cannot be replayed across users; a different user with the same key receives `IDEMPOTENCY_KEY_REUSED`.

New requests reserve the key before mutation. Successful handling stores a minimal durable response, affected `entityRecordId` when available, and `completedAt`. Replays with the same fingerprint return that stored response and do not run engine writes or audit again. Replays with a different fingerprint return `IDEMPOTENCY_KEY_REUSED`.

`CREATED` and `UPDATED` persist the idempotency response inside the same transaction as `EntityRecord`, values, relations, audit event, and audit changes. `UNCHANGED`, `CONFLICT`, and functional `ERROR` results are also persisted for deterministic replay even though they do not mutate records. The stored response is minimal: AppView identity and the result object. It does not store the original request payload; conflict details store normalized differences needed by the API response.

Rows created by older code may not have a durable response. They are not guessed or re-executed as a replay; callers receive `IDEMPOTENCY_RESULT_UNAVAILABLE`.

If a process stops after reserving a key but before completing a response, retries wait briefly for a concurrent request to finish. If no durable response appears, the retry returns `IDEMPOTENCY_RESULT_UNAVAILABLE` and does not rerun the mutation. This avoids duplicate records and duplicate audit. Manual recovery can inspect the key and related records, but runtime never invents a response or deletes historical keys.

If a stored `responseBody` has an unknown shape, unknown result, missing `recordId`, or invalid `updatedAt`, replay fails with `IDEMPOTENCY_RESULT_UNAVAILABLE` and does not execute a new write.

## UpdatedAt

`CREATED`, `UPDATED`, and `UNCHANGED` include the real persisted remote `updatedAt`.

- `CREATED`: timestamp from the inserted `EntityRecord`.
- `UPDATED`: timestamp from the updated `EntityRecord`.
- `UNCHANGED`: current timestamp already persisted on the existing record, without a write.
- Replay: original stored timestamp.
- `CONFLICT`: current `existing.updatedAt`.

## Official Invariants

1. Same `clientRequestId` plus same semantic payload returns the same result.
2. Same `clientRequestId` plus a different semantic payload is rejected.
3. Append retries do not duplicate records.
4. `extraValues` are part of the intention.
5. Omitted fields are preserved.
6. Explicit `null` clears when valid.
7. No overwrite occurs without explicit confirmation and matching `expectedUpdatedAt`.
8. `updatedAt` comes from PostgreSQL/Prisma.
9. Attendance uses the same state-update engine semantics.
10. Audit occurs once per effective mutation.

## Deployment

The state-update idempotency migration is additive: it adds nullable `responseBody` and `completedAt` columns plus an index. Existing code can run against the new schema. New code requires the migration first because it reads and writes the new columns.

Recommended order:

1. Run a backup following `docs/OPERATIONS.md`.
2. Apply migrations with `prisma migrate deploy`.
3. Deploy the application code.
4. Verify `/api/v1/ready`.
5. Smoke test idempotency: same key/same payload replays, same key/different payload returns `IDEMPOTENCY_KEY_REUSED`, append retry does not duplicate records.


## Composite report identity — stage 1, LOCAL ONLY — 2026-10-18

Implemented `uniqueness.mode="subject-date-fields"` only with `historyMode="update-current"`.
The editor chooses one or more active simple SELECT fields, distinct from subject/date/state/extra
roles. Identity is required independently of generic field.required. No append conversion, schedule
calculation, deletion workflow or adoption of populated target entities is implemented. Existing modes
and Attendance remain unchanged.

`registerCompositeDefinition` locks the target EntityType and registers immutable field roles only
on an empty target without previous workflows. AppViews sharing that target must reuse exactly the
same definition. Definition version1 and stable FieldOption IDs form identity; EntityValue content
still uses FieldOption.value through existing validation. Labels do not identify reports. Inactive
identity options remain readable for existing reports; new combinations cannot use them.

Additive migration `20261018000100_state_update_composite_identity`: two tables,
StateUpdateIdentityDefinition (one governing definition per target), StateUpdateIdentitySlot
(canonical subject/date/context tuple, hash, unique reservation, nullable reference to existing
EntityRecord). No duplicate content, audit, idempotency or event tables. The full tuple is checked
alongside SHA256; a collision is rejected. Row locking plus existing transactional audit/idempotency
protect concurrent creation/replacement across AppViews. Slot/record/content/audit/idempotent outcome
commit together. SQL DATE uses a literal date cast, avoiding session-timezone truncation.

Database guards block generic EntityRecord/Value/Relation writes and deletion only for governed
targets unless the composite workflow transaction has claimed its identity. This includes generic API,
RECORDS, web edits/deletion, imports and bulk paths. Identity-field semantic changes and option value
changes/deletion are blocked; labels may change. Shared EntityType locks fence opt-in activation
against in-flight legacy writes without serializing unrelated legacy writers exclusively. A governed
report cannot currently be moved or deleted; deletion support is deferred, not simulated with an
annulled state. Contract/entity deletion is also constrained while the governing definition exists.

GET requires explicit logical DATE and complete identity to read reports. Without identity it returns
configuration metadata/contextRequired and no guessed current. With identity it returns one
subjects[].reports[] entry per requested subject (current can be explicit null), plus latest/summary
for that context. POST validates the full identity before creating an idempotency key or content;
old callers cannot create incomplete reports. POST echoes identity. New-mode conflicts include full
configured remote stateValues/extraValues and exact updatedAt in addition to differences, enabling
Client's existing Use Opco restoration without inventing missing values. Legacy conflict DTOs remain
unchanged. Reusing a request key with another context/content is rejected.

Local evidence: .env.local DATABASE_URL explicitly validated as 127.0.0.1:5432/opco_development,
role opco_dev and passed to child processes. The one new local migration was applied and its own
guard functions refined during development. After cleaning its fixtures, only that own empty experimental
migration was reapplied from the final SQL:23 applied/zero failed, final checksum verified and digest
of all22 previous migration entries unchanged. No production or old migration content changes.
Nine integration cases use real PostgreSQL and actual editor/configuration/workflow/generic writer
functions: invalid combinations, missing identity, concurrent creation, separate contexts/shared
AppViews, discarded-response replay, exact stale-version conflict, protected generic writes/deletion,
rollback/option immutability, concurrent idempotent replay and controlled generic API rejection.
Existing focused workflow/Attendance/editor/API-write tests also run. No full suite or production test.

Chrome/OPFS evidence is documented in Client docs/STATE_UPDATE.md (same stage): explicit preparation,
creation/edit offline, durable confirmation after full browser reopen, real HTTP ACK on one remote
row, later remote change retained as conflict and exact-context restoration. The published Client
serializer at 1b4bdaab92d120dc42198256a3b65a8aa53e04a3 was exercised against local HTTP Core:
it omits identity and gets 400 COMPOSITE_IDENTITY_REQUIRED without a write. This is a server write
fence, not proof of full old/new Client coexistence or preservation of delivery status by old code.
SQLite v10/epoch2 stays unchanged. V11 paused; historical production incidents remain uncorrelated.


Stage validation:200 focused tests across workflow/Attendance/editor/generic API writers, including
nine real PostgreSQL integration cases, maxWorkers2. Those nine rerun after clean final migration
application and fixture cleanup. Core typecheck, full lint (zero warnings) and diff-check pass.
Client264 focused tests, typecheck/lint/diff-check pass (two lint warnings already in Client HEAD).
Full workflow browser bundle entry-4fa1cfed7a91b8872d4bf9f7dba0fd41.js retains epoch2. Context switching
isolates conflicts, unverified null cannot create offline, explicit preparation enables a verified-null
creation, and syncing another context preserves the original conflict. No full suite, deploy or
production evidence. Own fixtures/profile/processes removed; unrelated local record identity/version
digest preserved. See Client's stage inventory for exact source/documentation hunks and limits.


Final role validation: a real-editor regression first failed because the new mode allowed its DATE
identity field as an editable state. Stage1 now rejects subject/date as state roles in both editor
and runtime, so content cannot override the reserved tuple. Legacy workflows (including date among
Versionado state fields) are unchanged. The same nine PostgreSQL cases, legacy affected tests,
typecheck/lint/diff-check were repeated; valid browser fixture configuration did not change.


Client final scoped-lookup follow-up: date and identity are checked on direct snapshot/pending
lookups as well. A failing-before SQLite regression now passes; focused Client total264. That boundary
was also exercised with real runtime functions and OPFS across browser reopen in bundle
entry-aa67ade897355755cfe604791b321382.js, using a synthetic store fixture, without claiming another
HTTP sync. Valid Core workflow paths previously exercised remain unchanged by that read rejection.


Final Client test limitation: 264 focused cases complete with CLI testTimeout20000 and maxWorkers2,
without editing tests/configuration. The default5000 run had21 timeouts/EPIPE and an isolated repeat
had14 timeouts; no cause is established and no default-budget PASS is claimed. Core200 focused cases,
typecheck/lint remain PASS. Client's final real-Core date-transition check hides prior-date results
immediately and its central indicator settles; selecting an unchanged context/date is noop. These
visual changes do not change Core/report identity or writing rules. Publication/technical close and
the general audit remain open.

### Publication preparation — 2026-10-19 (NOT AUTHORIZED TO DEPLOY)

The consolidated candidate adds only the two complementary real-PostgreSQL evidence tests and
this operational documentation to the previously validated runtime. No runtime/Prisma/migration
change. The previous full suite (1112 PASS/25 gated skips), build and lint remain evidence for the
identical runtime. Nine composite PostgreSQL cases are reused; two extra PG cases passed separately:
persisted concurrent winner, and failure after actual audit insertion with rollback of reservation,
record, values, relations, audit and idempotency. Missing/incomplete requests mutate none of those
counts; exact retry/replay has one effect. The new test additions pass focused lint and typecheck.
There are now 11 composite gated cases (27 total across the three integration files); no claim that
a new full suite was run. Prior 25 skips belong to the earlier full-suite candidate.

Read-only Railway verification: Operational Core project de6601db-ed83-40cd-9901-9d9053604c81,
production environment 99a3a8db-cfcf-4446-9c37-920acf2bf56b, OPCO Web v1 service
80248983-cb83-4270-bb02-e31bfd79f59e serves web.opco.cl from strabagdev/operational-core.
Its DATABASE_URL matches the private reference of Postgres service
c64c2271-f68d-44e6-b6c1-93a64b19404f; public endpoint credentials/database were compared in memory.
Session and transaction READ ONLY queried only connection metadata and _prisma_migrations:
22 applied, zero failed/rolled-back, all checksums match. The sole pending migration is
prisma/migrations/20261018000100_state_update_composite_identity/migration.sql.
No migrate command, backup creation or schema/application mutation was executed.

Backup gate OPEN: Railway PITR is disabled and bucketWired=false; volume backup schedule list is
empty. The only listed manual backup was created 2026-08-22 and has expiresAt=2026-09-21, so it is
not accepted as a current pre-migration recovery point. CLI/API expose volume backup creation and
restoration; neither mutation nor restore success was tested. PostgreSQL pg_dump/pg_restore 18.6 are
installed, matching server major18. Existing scripts/db-backup.sh makes custom dump + checksum +
pg_restore --list; scripts/db-restore.sh allows only isolated staging/development and rejects
production. No fresh backup, approved production restoration execution or restore drill is accredited.
Before authorization to migrate, require a fresh verified backup, its ID/time/retention, and a confirmed
recovery procedure/operator; restoration to production is a separate explicit decision, never automatic.

Future sequence, not executed: (1) satisfy backup gate and re-read refs/migration checksums; publish Core
only. Preserve railway.json's existing preDeployCommand=["npm run db:migrate:deploy"] unchanged; it
must apply only the above additive migration. (2) Verify Railway SUCCESS for the exact Core commit,
23 migrations/zero failed and checksum match, /api/v1/health and /api/v1/ready HTTP200. (3) Publish Client
only, then verify exact deployment SHA, public bundle/service-worker reference, API=https://web.opco.cl,
no local API destinations and unchanged opco-client-v10-epoch2.db. Stop before Client if Core checks fail.

Deployment does NOT opt in any entity: SQL is additive DDL with empty Definition/Slot tables; no
AppView config update or seed. registerCompositeDefinition is called only from explicit editor
create/update validation when subject-date-fields is selected. SQL guards act only on governed
entities. Client reads assigned definitions and cannot activate server configuration. Creating an
empty target/configuring the new mode is outside this publication. Existing AppViews are not converted.

Rollback before activation may retain additive schema while assessing a previous runtime; no down
migration is planned. Once a governed definition/report/intention exists, rollback is limited to Core
AND Client builds supporting this identity and durable authorization/idempotency. Never drop guards,
slots, definitions or reinterpret pending work as a rollback. Incomplete older writes are rejected;
that fence does not certify old Client manipulation of new local intentions. V11/general audit open.

## Extras SELECT: metadata y valores de lectura — 2026-10-24

Corrección local genérica: extraFields SELECT usa serializeApiEntityField para publicar opciones
(id, value, label, active, order), multiple y configuración. Estados mantienen su contrato optionId.
serializeRecordExtraValues entrega el textValue canónico del SELECT, separado de la normalización
usada para comparar estados/extras. current y conflictos incluyen extras cuando hay SELECT extras,
también fuera del modo compuesto; latest conserva todos los configurados. Diferencias SELECT extra
exponen valores canónicos sin cambiar la decisión de conflicto ni autorizar sobrescrituras.
Lecturas nuevas identifican extraValuesFormat="field-value" para evitar ambigüedad con IDs antiguos.

Dos RED archivados fallaron antes (opciones ausentes; opt_alpha en lugar de ALPHA) y pasan después.
75 pruebas afectadas/3 archivos, typecheck, lint y diff-check PASS. Se mantiene la prueba de conflicto
por contenido, actualizando únicamente su expectativa de representación al valor canónico.
Integración con PostgreSQL local validado: Client crea/edita y sincroniza SELECT, conserva estado
optionId, replay único, cambio remoto posterior→conflicto con comando original conservado y «Usar
Opco». HTTP de ensayo invoca funciones reales Core; no acredita autenticación de rutas Next ni
Chrome/OPFS. Sin cambios de esquema, configuración ni datos productivos. Fixtures propios limpiados.
MULTISELECT continúa no admitido como extra; RELATION y horarios fuera de este lote, V11 pausado.

### Cierre y compatibilidad SELECT extras — 2026-10-24

75 pruebas/typecheck/lint reutilizados por identidad funcional; reconstrucción/hashes/diff-check
PASS. Build producción Webpack (`npm run build -- --webpack`) PASS. Turbopack habitual no acreditado:
enlace node_modules externo inválido, luego descarga de fuentes bloqueada; con dependencias físicas
y red habilitada, EPERM en el puerto interno PostCSS. Es el límite local ya documentado; no se
modifica configuración ni se presenta como un build habitual aprobado.

Orden Core → Client, comprobado con dominio/Prisma/PostgreSQL locales y adaptadores Client reales.
Client publicado c67b9ea entiende labels/canónicos nuevos, conserva optionId de estados y sus comandos
fieldId/valor siguen dando UNCHANGED. El formulario publicado con key equivocado falla cerrado con
UNKNOWN_EXTRA_FIELD/400, sin mutar. El inverso es inseguro: Core anterior58a2a2a omite extras de
current; Client nuevo construye null para un SELECT opcional y Core anterior acepta el reemplazo
confirmado, borrando sólo el valor sintético del ensayo. No desplegar Client antes de verificar
Core corregido, ni revertir Core anterior mientras se ejecute Client nuevo. Se puede mantener Core
corregido al revertir Client. No hubo cambios de registros reales, contratos ni migraciones.

Renderer real revisado con respuesta capturada del fixture local y sesión/caché sintéticas: opciones,
current/latest por label y selección correctas, sin guardado. No se repite SQLite/sync; su evidencia
previa corresponde a idéntico código. Respaldo final y límites en
`/home/dannysilver/dev2026/backups/state-update-select-extras-close/2026-10-24/`.

## Extras tipados y precisión — candidato local 2026-10-25

MULTISELECT es ahora un extra configurable en editor/validadores/runtime, nunca un estado o campo
adicional de identidad. Wire por fieldId y valores canónicos FieldOption.value[]; estados SELECT
conservan optionId. El constructor de FormData admite el arreglo y reutiliza validación, auditoría,
idempotencia y conflictos. Metadata de extras usa el serializer genérico completo.

RELATION extra entrega target/cardinalidad y current/latest/conflicto con ID + displayName (arreglo
para MANY). Las relaciones del sujeto se identifican por sourceFieldId, no por posición. Lectura de
catálogo conserva autorización/contrato y paginación de la API existente. Null sólo representa vacío
en una lectura compatible; no se infiere un catálogo ni se rellena un label inexistente.

DECIMAL admite config.validation.decimalPlaces opcional, entero 0–6, validado en el editor y las
puertas genéricas que reutilizan validateEntityValues. Máximo de decimales, sin redondeo ni mutación
retroactiva; valores existentes de mayor precisión permanecen visibles. Presentación completa ceros
sólo si el valor es compatible. Transporte conserva número/string decimal admitidos; Client nuevo
usa string exacto al configurar precisión. No cambia DECIMAL(20,6), no hay migración ni reglas de dominio.

PostgreSQL local validado desde .env.local: metadata, arreglo persistido, relación ID/label en
current/latest, replay único, rechazo de precisión excesiva sin mutación y usuario ajeno rechazado.
Core suite final: 1120 PASS / 28 omitidas opt-in y 12 PASS PostgreSQL locales, typecheck/lint/build habitual Turbopack PASS.
Primer run tuvo seis fallos Attendance porque su fixture omitía sourceFieldId; se completó esa
proyección real sin cambiar aserciones. No regresión de dominio ni bypass de sus confirmaciones.

Horarios no integrados: consumidor publicado Client403be589 sigue perdiendo metadata propuesta;
5 caracterizaciones PASS y 2 RED de conservación. Borrado remoto no implementado: usuario confirmó
sólo administradores, auditoría y recreación explícita nueva. Slots actuales carecen de generación/
tombstone; no es seguro borrar/liberar recordId porque un envío anterior podría reclamar la clave.
Hace falta protocolo de generación y replay, más acción de auditoría de eliminación. No se abre una
puerta DELETE, no se añade anulación, no se cambia el schema ni se activa ningún modo nuevo.
Publicación eventual: Core primero y Client después; activar campos nuevos sólo tras actualizar Client.

Precisión de extra compuesto: regresión RED PostgreSQL devolvía excepción sin mapear; ahora se
mapean sólo errores conocidos después del rollback a HTTP400 INVALID_FIELD_VALUE, sin reserva/fila/
idempotencia parcial. La corrección con el mismo request rechazado puede crear posteriormente.
Errores inesperados no se convierten en éxito. El fixture de concurrencia de la integración completa
se aisló por fecha y verifica todas las filas previas intactas; no se eliminó ninguna aserción.
Dos AppViews compuestas con MULTISELECT/RELATION/DECIMAL: un ganador concurrente, otra combinación
independiente, replay único, invalidación antigua incompleta sin mutación y rollback de precisión.


## Precisión del editor — 2026-10-25, LOCAL SIN PUBLICAR

El parser de entity-config.entityFieldSchema.validation ahora conserva decimalPlaces opcional,
entero de 0 a 6. El formulario ya emitía validationDecimalPlaces, pero Zod lo eliminaba. No se
agregan valores predeterminados, redondeos, cambios de valores ni activaciones automáticas.
Se reutiliza el dominio de validación existente.

Regresión RED en Core79034ef: seis casos del parser y dos integraciones PostgreSQL pierden la regla.
GREEN tras añadir la propiedad: control real SSR, Request/FormData multipart, parser,
create/update con permisos, PostgreSQL y lectura del editor/API. Se valida un decimal y se conserva
el valor anterior 12.34 al editar sólo la configuración, sin redondearlo. Aplicar esa regla a
INTEGER se rechaza antes de mutar. Los fixtures propios de PostgreSQL local se eliminan al terminar.

Validación: 101 pruebas focalizadas y 2 integraciones PostgreSQL locales, un worker; typecheck,
lint afectado y diff-check PASS. Conexión cargada explícitamente desde .env.local, restringida a
127.0.0.1:5432/opco_development como opco_dev. No sesión Next autenticada ni navegador nuevos;
no suite completa, build, configuración productiva, commit, push o deploy.

La transición SELECT→MULTISELECT queda cancelada por instrucción del usuario: Operador continúa
SELECT simple. Este lote no cambia opciones, valores, outbox ni el soporte MULTISELECT publicado.
Horarios, 402 exclusiones y pendientes ajenos permanecen intactos. V11 pausado.


## Schedule compatibility boundary — local, disabled — 2026-10-25

This release does not implement a schedule catalogue, policy, editor or application. The shared
STATE_UPDATE parser rejects own top-level schedule or scheduleApplication properties (including null)
with HTTP400 SCHEDULE_NOT_SUPPORTED before idempotency lookup/reservation, transactions or content/
audit writes. Unsupported metadata is never acknowledged after being silently stripped. Authentication
and workflow access still run first. Valid commands without schedules, Attendance, hashes/replays,
authorization and conflicts retain their existing behavior. No schema/migration/configuration changes.

77 focused tests pass (shared engine plus Attendance), worker1/default timeouts; typecheck/affected
lint/diff-check pass. Six new cases cover the explicit rejection and its replay with no mutation calls;
Prisma is mocked, so this is not PostgreSQL acceptance/integration. Client companion uses real file
SQLite with controlled transport/ACK. No new browser/OPFS or complete catalogue claim.

Order if later authorized: Core guard then Client compatibility, schedules still disabled. Complete
catalogue/application/preparation separately; activation requires excluding pre-bridge runtimes, not
merely updating SW. Preserve reference/snapshot/authorization/idempotency; future rollback only to
compatible builds. V11 remains paused. Durable inventory/patches:
/home/dannysilver/dev2026/backups/schedule-runtime-compatibility-bridge/2026-10-25/.

## Horarios genéricos opt-in — implementación exclusivamente local, 2026-10-25

Primera etapa sobre STATE_UPDATE compuesto/update-current, posterior al puente. Catálogo único
por contrato, zona IANA configurada al crearlo; códigos y revisiones en dos entidades REFERENCE
con EAV/relaciones/auditoría existentes. `EntityType.scheduleConfig` guarda roles y política
compartida del destino; `EntityRecord.scheduleApplication` conserva el snapshot aplicado.
Editor: sección «Horarios y jornadas» al editar una AppView compuesta. Crear catálogo → publicar
revisiones explícitas → vincular opciones SELECT de identidad → confirmar activación con fecha.
No se activa al guardar la AppView ni al desplegar; producción no se consulta ni modifica aquí.

Revisiones publicadas inmutables; secuencia y vigencia serializadas por lock del catálogo.
Primera vigencia y activación explícitas, admitiendo fecha pasada para altas tardías sin completar
reportes anteriores. Revisiones posteriores futuras y posteriores a la última, sin empates. Retiro
no retrospectivo e irreversible en esta etapa; permite publicar revisiones anteriores al corte
futuro, rechazando las que comiencen en o después del retiro. No desactiva SELECT ni borra revisiones. Resolución
por DATE operacional del inicio; duración = offset×1440 + fin − inicio (positiva, offset 0/1),
independiente de DST/UTC. No expresa horas trabajadas. Política/vinculaciones inmutables tras
activar; no incluye herramientas de reorganización del catálogo o cambio retrospectivo de zona.

GET devuelve política/resolución del contexto para nuevas altas y snapshot individual en
current/latest. Referencias usan binding/revision/digest; las opciones e identidad compuesta no
cambian. Core valida y construye la aplicación canónica. Ediciones conservan la aplicación
anterior; registros previos sin snapshot se leen como legacy explícito y no se completan.
Nuevas altas legacy se rechazan. Sin revisión aplicable no se crea un reporte.

Dentro de la transacción compuesta: lock del destino → reserva exacta/replay → lock del catálogo
para resolver altas → contenido+aplicación+auditoría+resultado idempotente. Replay completado
se conserva aunque cambie el catálogo. Una revisión offline aún válida se acepta; si dejó de
corresponder, SCHEDULE_REVISION_CHANGED sin reservas/escrituras/recibos parciales. Cliente antiguo
sin referencia: SCHEDULE_CLIENT_UPDATE_REQUIRED sin mutación (salvo replay ya completado).
Si otro escritor aplicó otro horario, conflicto explícito; no se cambia esa aplicación ni siquiera
con overwrite. Las comprobaciones de contenido/base/conflicto sin horarios permanecen intactas.

Guardas SQL adicionales bloquean escrituras genéricas, importación/borrado y cambios de estructura
en catálogo/revisiones, así como puertas antiguas sobre consumidores activados. Las funciones
administradas usan flags transaccionales propios; las puertas genéricas no los emiten. No cambia
el contrato de entidades no activadas. La API genérica traduce el rechazo de las guardas nuevas
a SCHEDULE_WRITE_REQUIRES_EDITOR. La publicación revalida ADMIN con capabilities del contrato. El parser del formulario exige el
desplazamiento explícito 0/1; una política sin vinculaciones válidas se rechaza antes de persistir.

Migraciones locales, ninguna productiva:
- `20261025000100_state_update_schedules`: dos columnas JSONB nullable, sin backfill, y guardas.
- `20261025000200_schedule_value_guard`: permite reemplazo EAV autorizado sin permitir DELETE
  de reporte, y compara snapshots mediante JSON para soportar los tres tipos de trigger. Corrige
  dos errores detectados en la primera integración real; no se reescriben migraciones aplicadas.
Las 23 anteriores permanecen sin cambios. Destino validado desde `.env.local`, pasado explícito:
127.0.0.1:5432/opco_development, opco_dev. Sin reseteos ni modificación de registros existentes.

Evidencia: 149 pruebas focalizadas Core (dos suites PostgreSQL habilitadas), sin omisiones;
contraste adicional Intl/IANA de noches Santiago de 11/13 h transcurridas frente a 12 h nominales
(sólo en pruebas; no hay cálculo de instantes en runtime);
concurrencia, dos AppViews, rollback tras auditoría, replay, referencia alterada, cliente antiguo,
retiro, revisión futura, conflicto de aplicación y controles Attendance/compuesto sin horario.
Editor Next real y API/Auth reales en Chrome/OPFS con fixture propio; sincronización actualiza una
sola fila y conserva horario. Core no usa ACK simulado para acreditar aceptación. Resoluciones
SQLite/late responses se acreditan separadamente en Client. Sin suite completa ni build de cierre.

Respaldo: `backups/schedule-catalog-local-integration/2026-10-25/` fuera de los repositorios.
Activación/publicación bloqueadas por coexistencia con JS previo al puente: no se ha excluido.
Orden futuro Core compatible+migraciones → Client compatible → exclusión verificada de runtimes
anteriores → activación revisada, nunca automática. Rollback sólo compatible después de activar;
no hay reversión destructiva. Sin horarios productivos, V11 pausado y auditoría general abierta.

## Horarios — compatibilidad de publicación desactivada — evaluación 2026-10-26

La coexistencia con Client anterior bloquea producir metadata nueva, **no publicar el soporte sin
activar políticas consumer**. Orden recomendado Core + las dos migraciones aditivas ya inventariadas
→ SUCCESS/health/readiness → Client, manteniendo horarios desactivados. Sin backfill/default nuevo;
guardas inertes para scheduleConfig NULL. La activación sigue siendo una acción administrativa explícita.

Nueva prueba local complementaria: Core publicado e3a0a995 y Prisma6.19.3 generado desde su esquema
exacto anterior, confirmado SIN scheduleConfig/scheduleApplication en DMMF; ambas columnas existen en
PostgreSQL local, nullable y sin default. 13 PASS/2 archivos: comprobación de las25 migraciones/checksums
más12 integraciones compuestas del HEAD publicado, sin política activa (concurrencia, confirmación,
replay, rollback y puertas genéricas). Sin nuevas migraciones ni fallos; sólo fixture propio, retirado.
Reutilizados149 PASS del candidato y evidencia Client sin horario, sin suite/build/navegador repetidos.

Activar requiere adopción verificada del Client compatible en todos los perfiles usados, ausencia de
instancias antiguas y sincronizar/resolver explícitamente intenciones sin horario del destino antes
del cambio. Un Client anterior omite la referencia al enviar y puede perderla durablemente al editar:
Core rechaza sin crear otro efecto (o IDEMPOTENCY_KEY_REUSED si hay recibo de otro hash), pero no evita
esa pérdida local. No existe exclusión automática demostrada por SW/OPFS. Para el único usuario el
procedimiento de cierre/verificación es la condición mínima; si no puede acreditarse, no activar.

Rollback antes de activar, sin datos nuevos de horarios, puede conservar las dos migraciones. Después
de activar, sólo builds compatibles; no revertir destructivamente datos/migraciones. El preflight y
respaldo productivo quedan para una publicación autorizada; este ensayo no los acredita ni ejecuta.
Parche/candidato original intacto; documentación complementaria y tiempos en
`backups/schedule-publication-evaluation/2026-10-26/`. Sin producción, commit/push/deploy; V11 pausado.

## Horarios — cierre técnico desactivado — 2026-10-26

Candidato final Core16 archivos/46 hunks, combinado con puente e integración, sin cambios funcionales.
Reutiliza149 PASS del candidato y13 comprobaciones Core/Prisma publicados sobre ambas migraciones
locales; contenido y tests idénticos por hash. Build normal Next/Turbopack final PASS (incluido TypeScript),
con URL exclusivamente local validada. Primer intento rechazado por symlink de dependencias fuera de
raíz aislada; otro comenzó antes de confirmar la copia y reportó módulos ausentes. Repetición con copia
completa PASS; no se cambió bundler/configuración/dependencias ni se atribuye fallo al runtime.
Sin nuevas suites/navegador; lint previo por hash y diff-check/reconstrucción finales PASS.

20261025000100_state_update_schedules y20261025000200_schedule_value_guard: aditivas, nullable,
sin default/backfill ni activación. Compatibilidad desactivada con Client publicado acreditada.
Orden posterior Core+migraciones→SUCCESS/health/readiness→Client, sin activar. Activación requiere
adopción verificada de runtimes compatibles y resolver/sincronizar previamente las intenciones sin
horario del destino. No vaciar colas ni cambiar namespace. Rollback tras activar sólo compatible.

Bloqueado para publicar hasta acreditar respaldo productivo actualizado: copia lógica19-10 intacta
por SHA256,22 migraciones y restauración local entonces, no copia actual. Sin acceso productivo ni
nuevo respaldo en este cierre. Detalle, inventario y tiempos en
`backups/schedule-technical-close/2026-10-26/`. Sin código adicional, commit/push/deploy/activación;
pendientes ajenos preservados, V11 pausado, lectura de códigos no iniciada.

## Optional code-reader field search — local implementation, 2026-10-27

Attendance and STATE_UPDATE may configure `codeSearch: { fieldId: "stable-source-field-id" }`.
The editor lists only active, searchable, single TEXT/TEXTAREA fields of the authorized source entity;
FormData/parser/validation/persistence/API projection retain the stable ID. No default is selected,
no identity/state/extra role is changed. Existing workflows without codeSearch remain unchanged.
The feature is not enabled or configured in production by this change; no migration is required.

GET attendance/state-update accepts optional `searchFieldId` with nonempty `search`. It must equal
the AppView's configured field and pass source/type/activity/searchability validation after existing
contract/user/AppView access guards. A simultaneous personRecordId/subjectRecordId is rejected.
Reader queries never fall back to global search. Response echoes the applied `searchFieldId` and
returns `codeSearchField: { id, key, name, type }`; manual GETs may include metadata without an echo.
An optional field that later becomes unavailable does not block the existing manual global search.

The new branch uses a literal case-insensitive substring, trimming the query only. PostgreSQL LIKE
wildcards are escaped to match Client includes semantics; no RUT punctuation removal, numeric casting,
accent normalization or exact-match claim. Source subjects and latest both use the same field,
including composite contexts. The existing latest order, current selection, history, write conditions,
conflicts, request hashes and idempotency are unchanged. Attendance's preset preserves codeSearch in
normalization but never adds it to a write payload or an intention.

Validation:205 focused Core tests reused/executed for validators/FormData/engine reads/manual modes,
API projection and route forwarding; one additional PostgreSQL-local test validates six synthetic
predicates and the pattern actually sent by Prisma. Only SELECT/CTE with fictitious values and a
nonexistent entity query; destination 127.0.0.1:5432/opco_development as opco_dev checked from .env.local,
credentials never recorded. No records copied, fixtures persisted or migrations executed.
Client counterpart has197 focused tests and SQLite reopen coverage. Chromium real renderers/OPFS use
synthetic API transport/camera, not Core browser end-to-end or physical Safari. No full suite/Core build.
Typecheck and affected lint pass on the identical isolated candidate; direct tsc in the restricted
checkout hit EROFS writing tsbuildinfo, not a TypeScript diagnostic. No timeout increases.

Publish order, not authorization: Core then Client, with configurations left absent until both are
compatible. An old Client keeps manual/global searches and all writes; a new Client rejects a field
response lacking the echo/descriptor from an older Core. Rollback loses reader capability and needs
Core that preserves config to retain it; it does not migrate data or change durable intentions.
Original credential/camera/Safari physical validation remains pending. No production configuration,
commit/push/deploy. Inventory/patches/evidence: backups/code-reader-field-search/2026-10-27.


## Comparación de búsqueda por campo v1 — candidato local, 2026-10-28

Config opcional EntityField.config.searchComparison: objeto completo {version:1,ignoreCase:boolean,
ignoreCharacters:string[],ignoreWhitespace:boolean,match:"exact"|"contains"}; sólo TEXT/TEXTAREA simple,
activo y buscable. Lista literal de hasta32 puntos Unicode válidos, canónica, no regex. Sin regla se
conservan ramas existentes. Editor/validador/serializer preservan la regla; cambio exclusivo de comparación
omite recálculo de displayName para no modificar registros/versiones. Sin regla no se altera ese recorrido.
AppView admin entrega searchable; update distingue codeSearchFieldId ausente (conservar) de vacío (quitar).

Sólo Attendance y STATE_UPDATE manual/global/dirigido: SQL parametrizado previo a LIMIT/OFFSET/COUNT,
incluidos latest y contexto compuesto. Global combina campos, no se limita a codeSearch. Si el principal
tiene regla, displayName no elude exactitud. Attendance conserva resumen/lista diarios independientes
 y límite20. Las superficies RECORDS/RELATION/REPORT/PANEL mantienen sus predicados, aunque la metadata
 del campo sea visible. No cambia selección current, identidades, intenciones ni escrituras.

Unicode17.0.0 Simple Case Folding C/S (1512 pares, tabla/licencia locales compartidas con Client),25 blancos;
translate literal y comparación C; contains escapa %, _ y backslash. Ruta rápida ASCII equivalente al
mismo mapa. Sin NFC/NFKC, acentos ni plegado completo: no prometer ß=ss o İ=i. Se conserva trim de consulta.
Vacío normalizado dirigido → EMPTY_NORMALIZED_SEARCH; global omite ese campo, no todos los predicados.
La equivalencia nueva se acredita para las políticas configuradas; ILIKE/collation legacy se mantienen,
sin afirmar paridad universal con la búsqueda local anterior.

Respuesta GET searchComparison v1 confirma entidad, lista canónica de campos/reglas, fingerprint de
metadata completa y applied.mode definition/global/field/record. No hay valores de registros en la clave;
no es contador de frescura. Parámetro opcional searchComparisonVersion, sólo1 admitido. Core anterior
no confirma esta política; Client nuevo rechaza esa búsqueda, sin fallback. Core nuevo + Client anterior,
sin reglas, conserva lecturas/escrituras. Activación posterior requiere actualizar lectores y metadata;
lector offline anterior ignora reglas. Orden Core → Client; rollback anterior tras activar pierde capacidad,
no cambia la representación de outbox. Sin migraciones/dependencias ni activación productiva.

Pruebas:394 Core focalizadas,5 integraciones PostgreSQL locales con conexión validada explícitamente
opco_dev@127.0.0.1:5432/opco_development desde .env.local; editor SSR/multipart/validación/persistencia/
lectura, codeSearch conservado/retirado explícitamente y registros/displayName/versiones idénticos.
240 sujetos/240 eventos:160 coincidencias dirigidas,161 globales; límites/count/page y compuesto;
1512 pares SQL y fixtures Unicode/literales compartidos con SQLite reabierto Client. 213 Client afectadas,
typecheck/lint afectados aprobados. Coste local paginado: cinco muestras10.8–121.1ms; EXPLAIN123.116ms,
sin estimación productiva ni benchmark masivo Unicode. No suite completa/build/navegador/Safari/cámara.
Fixtures sintéticos propios eliminados; sin acceso productivo. V11 sin reabrir.
Inventario/parches/hashes/evidencia: backups/workflow-search-comparison/2026-10-28/.


### Cierre técnico de comparación v1 — 2026-10-28, sin publicar

Reconstrucción exacta de23 archivos/59 hunks desde el respaldo de implementación; hashes y whitespace
verificados. Build habitual npm run build PASS automatizado (código0): Next16.3.0/Turbopack,59.458s,
20/20 páginas estáticas. Dependencias copiadas en scratch, sin enlace externo ni .env; AUTH_SECRET/
API_AUTH_SECRET ficticios, URLs loopback y DATABASE_URL ficticia en127.0.0.1:1. No conexión productiva.
No EPERM en este intento; sin cambiar compilador/configuración ni ejecutar migraciones. Los391 archivos
fuente/configuración reconstruidos quedaron idénticos tras el build. Aviso informativo: sin caché de build.

Se reutilizan394 pruebas Core,213 Client,5 PostgreSQL, typecheck y lint por identidad funcional exacta.
Comprobación complementaria: motores reales publicado/candidato sin reglas producen el mismo resultado
salvo descriptor aditivo (2 casos, Prisma simulado); adaptador real del Client publicado acepta respuestas
nuevas global/dirigida y nuevo adaptador rechaza respuesta sin confirmación (4 casos, fetch simulado).
No suite completa, navegador ni nueva integración PostgreSQL. Sin cambios funcionales en este cierre.

Orden: Core → Client con reglas desactivadas. Activar sólo tras acreditar runtimes compatibles y preparar
metadata/campos del origen en sus scopes; el service worker por sí solo no retira pestañas antiguas.
Sin barrera automática contra lectores antiguos: offline seguirán usando comparación legacy. Antes de
activar, rollback Client pierde únicamente la comparación nueva; Core anterior con Client nuevo produce
error explícito de búsqueda aun sin reglas, por lo que requiere retirar primero los runtimes nuevos.
Después de activar, no prometer rollback sin pérdida de capacidad: coordinar desactivación y refresco de
metadata antes de permitir lectores anteriores. Nunca borrar pendientes ni cambiar su identidad para
lograrlo. RECORDS/RELATION/REPORT/PANEL y los límites Unicode/legacy/cobertura del apartado anterior siguen
fuera. Candidato listo para la siguiente etapa autorizada; publicación/activación no ejecutadas.
Inventario/parches/checks de cierre: backups/workflow-search-comparison-close/2026-10-28/.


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


## subjectPresentation v1 — IMPLEMENTADO LOCALMENTE, SIN ACTIVAR — 2026-10-28

Attendance y STATE_UPDATE admiten AppView.config.subjectPresentation opcional v1, con titleFieldIds
(1–8) y secondaryFieldIds (0–12), orden explícito e IDs estables del origen. El editor compartido añade,
ordena y retira campos compatibles activos; el parser conserva la clave si el formulario no la incluye,
y sólo la elimina ante retirada explícita. El guardado no reescribe registros, displayName ni permisos.
«Mostrar en Cliente» es preferencia visual, no ACL; se permite seleccionar explícitamente un campo
activo sin modificar esa preferencia. Se mantienen autorizaciones reales de AppView/contrato/origen.

subject-presentation-core.ts agrega sólo lectura después del buscador/paginación existentes. Consulta
por lote los sujetos y relaciones, y verifica entidades relacionadas activas del mismo contrato/tipo.
Serializa valores tipados y etiquetas autorizadas, sin consultas por fila. Relaciones simples/múltiples,
SELECT y MULTISELECT conservan valores/IDs; una relación inaccesible no filtra su etiqueta. Fallo visual
no elimina datos ni bloquea la operación legacy: devuelve limitación segura. Descriptor/proyección v1
con fingerprint, sourceUpdatedAt/capturedAt; no contienen autorización ni forman parte del comando.
Ninguna ruta POST ni contrato de identidad/intención/sincronización se modifica. Sin migraciones.

257 pruebas focalizadas + 2 integraciones PostgreSQL reales locales: editor guardar/reabrir, omisión/
retirada, valores tipados y relaciones simples/múltiples, búsquedas manual/dirigida, acceso denegado y
registros/configuración del origen intactos. Fixtures propios eliminados. Componente editor real en
Chromium aislado (selección/orden/serialización), transporte API del Client sintético, no navegador
Core autenticado. Typecheck y lint afectados registrados. Sin suite completa ni build de cierre Core.

Publicación futura Core → Client. Core nuevo mantiene Client publicado; los datos aditivos se ignoran.
Client nuevo admite metadata vieja con fallback visual explícito; no hay nuevo formato de intención.
No guardar AppViews configuradas con editor anterior tras rollback: no conserva la clave nueva.
Configuración no activada, producción/Misceláneos intactos. Evidencia e inventario reconstruible:
backups/subject-presentation/2026-10-28/. V11 pausado.


## subjectPresentation — cierre de convivencia sobre HEAD actuales, SIN PUBLICAR — 2026-10-29

Candidato reconstruido sobre Core293d59117c61d5d7c087c95110276a7581904310 y
Client6fdff907992029cff0f0abff929a00c118d2b0aa. Preserva confirmación/comando completo y borradores
Attendance, agrupación de preparación/lecturas de Inicio y current por lotes. No cambia displayName,
búsquedas, selección de current, identidad, permisos ni contratos de escritura/intención.

Único ajuste funcional de integración: getStateUpdateCurrentBatch reutiliza withSubjectPresentation,
igual que la lectura individual; enriquece sólo los sujetos autorizados del lote. Sin configuración
retorna el mismo objeto sin consultas visuales. Con configuración resuelve sujetos/relaciones por
conjuntos; no introduce peticiones por fila ni modifica evento/null, resultados o fingerprint del lote.
La regresión PostgreSQL local fue RED por descriptor/proyección ausentes y GREEN tras ese enlace.

Validación nueva:86 regresiones Core +2 PostgreSQL locales;135 casos Client únicos de integración y
convivencia (incluyen14 del archivo SQLite final),4 de compatibilidad con adaptador publicado6fdff90.
Dos caminos current, individual y batch: título/orden/SELECT/RELATION después de reapertura SQLite,
current=null confirmado, conflicto/outbox/autorización/requestId intactos e integrity_check=ok.
Es sqlite3 real en disco con transporte sintético, no reapertura Chrome/OPFS o Safari nueva. Los2casos
PostgreSQL usan lectores reales y sólo fixtures propios; URL y destino real validados como locales,
limpieza acreditada. Preparación completa y disponibilidad visual se comprueban separadamente.
Typecheck/lint afectados PASS; builds habituales Core/Turbopack32.494s y Client/Metro9.740s PASS,
solapados. API efectiva del artefacto local https://web.opco.cl; index/sw coinciden con
entry-5f71059bd29ab64b75ec452473a5fbed.js, epoch2 y lector JS/WASM locales precacheados conservados.
Build no es despliegue ni validación de dispositivos. Variables Core ficticias, sin base real en build.

Se reutilizan editor/serializador/proyector y evidencia Chromium1440/1024/390 de las mismas piezas
visuales del respaldo28-10; no se repiten suites, cámara ni navegador. Nuevos controles de convivencia
cubren handlers/borradores actuales; no se afirma una nueva revisión visual integrada con Core.
Los4fallos preexistentes de state-update-prewarm-current-investigation.test.ts siguen identificados
(mocks sin searchComparison, mismo archivo/hashes de HEAD), sin corregirlos/ocultarlos ni declarar
suite completa PASS. Dos intentos iniciales del fixture nuevo usaron scope/definición inconsistentes;
se corrigió sólo el fixture, manteniendo sus aserciones y timeouts. El primer intento PostgreSQL no
pudo iniciar en sandbox; la ejecución local autorizada obtuvo el RED funcional y luego2/2GREEN.

Publicar Core→Client; configuración en etapa posterior expresamente autorizada. Core nuevo/Client
publicado conserva operaciones y presentación legacy. Client nuevo con metadata vieja/incompatible
usa fallback visual explícito; no inventa labels ni completa cobertura por una fila o ACK. Viejos
runtimes pueden degradar la metadata visual al refrescar: no alteran el formato de intenciones, pero
no se promete reemplazarlos mediante SW. Rollback pierde presentación; no guardar AppViews ya
configuradas con un editor antiguo que no conserva subjectPresentation. Capacidades current por
lotes y su política de rollback publicada permanecen; no revertirlas incidentalmente. Sin migración,
configuración, activación, namespace o dependencias nuevas. SQLitev10/epoch2 conservados.

Respaldo final:backups/subject-presentation-close/2026-10-29/ (inventario/parches/hashes/checks/CLOSE).
Mantener separados:interrupción11/13,runId prewarm-1793283039040-2,sin causa confirmada; reentrada a
Inicio sigue preparando todas las experiencias. No se corrigen aquí.402exclusiones y pendientes
ajenos preservados; respaldo original intacto. Sin producción,Railway,commit,push,deploy o activación.
Safari físico,offline frío de navegador/sync de esta proyección y auditoría general siguen pendientes.
V11 pausado.


### Attendance — contexto RELATION ONE adicional — implementación local 03-11-2026

El editor y validateAttendanceAppViewFields/validateAttendanceRuntimeConfig aceptan SELECT simple
como antes y RELATION simple con destino configurado. Se mantiene contextFieldIds ordenado, sin
repetir Persona/Fecha/Estado/Observación; no admite múltiples. Metadata nueva conserva config.relation.
SELECT mantiene optionId y valor canónico; RELATION usa ID remoto y lee {id,displayName} por relación.
Las lecturas incluyen Persona/contextos juntos y distinguen sourceFieldId, sin consultas por fila.

El adaptador pasa los contextos a extraValues existentes. validateRelationValues/syncEntityRelations,
auditoría, autorización e idempotencia siguen en STATE_UPDATE; no hay persistencia paralela. Identidad
persona+fecha/update-current intacta: Lote u otro contexto es contenido, no una nueva identidad.
Sin migraciones. Core→Client; configuraciones SELECT existentes no cambian. Habilitar RELATION exige
Client compatible; un runtime anterior no se vuelve compatible al conservar SQLite. No activación.
Pruebas y límites: backups/attendance-relation-context/2026-11-03/. Pendientes previos preservados.


### Attendance RELATION — validación HTTP/OPFS y concurrencia previa — 03-11-2026

Client candidato + rutas HTTP Core y PostgreSQL local verifican contexto RELATION, persistencia,
registros consecutivos, edición y sincronización de un alta offline tras reapertura OPFS. SELECT
anterior continúa funcionando con ambos Clients; RELATION exige Client compatible. Core anterior
rechaza su GET Attendance con INVALID_WORKFLOW_CONFIG. Sin migraciones ni activación productiva.

Límite demostrado, NO CORREGIDO: lookup de persona+fecha y creación no excluyen otra petición con un
clientRequestId distinto. Dos HTTP simultáneos crearon dos registros; misma reproducción con Core HEAD
y SELECT (state-update-workflow.ts byte idéntico). Replay de la misma key no añade otro efecto. La
repetición secuencial idéntica es UNCHANGED; contenido distinto requiere overwrite/base y actualiza la
misma fila. NO-GO para garantizar un retiro diario. Recomendación única: serializar/claimar la identidad
declarada del destino + persona + fecha durante lookup/creación, con las demás puertas respetando esa
regla; no convertir lote o turno en identidad. Informe: backups/attendance-relation-validation/2026-11-03/.

## Identidad y unicidad — corrección legacy y propuesta genérica — local 03-11-2026

Implementación acotada: `saveStateUpdateEntry` conserva su contrato y ejecuta el lookup, comparación,
contenido, relaciones, auditoría y resultado idempotente dentro de una transacción para los modos
legacy `subject`/`subject-date` + `update-current`. `state-update-write-identity.ts` obtiene un bloqueo
PostgreSQL `pg_advisory_xact_lock` sobre una tupla versionada de contrato, destino y campos/valores de
identidad. Los callers públicos usan READ COMMITTED explícito: tras esperar, la lectura ve el commit
anterior. Callers internos que aporten su transacción deben usar también READ COMMITTED. No hay timeout
nuevo, polling, reintento de escritura ni lock de sesión. Commit/rollback libera el bloqueo.

AppView, usuario, ExternalApp, clientRequestId, estados, observación y contextos extra no integran esa
identidad. Dos AppViews con los mismos roles/destino comparten exclusión; Attendance es consumidor
mediante su adaptador `subject-date`, también en el POST legacy. DATE usa el valor lógico ya validado;
`subject` no incorpora ni exige fecha. SELECT/RELATION de contexto permanecen contenido. No cambia
`none`, `append`, ni el camino compuesto v1 Definition/Slot. No nueva tabla, configuración o migración.

Se mantienen UNCHANGED para un comando igual, CONFLICT para diferencias y overwrite explícito con
la versión base original. Dos correcciones independientes con la misma base se serializan y sólo
una actualiza. Se conserva la reserva idempotente previa y sus reglas de replay/incompletitud; un fallo
transaccional no autoriza a ejecutar silenciosamente otra vez una key sin resultado verificable.

Si el lookup de una mutación `subject-date/update-current` encuentra varias filas, devuelve el resultado
funcional ERROR `DUPLICATE_STATE_UPDATE_IDENTITY`, persistido para replay, sin editar, fusionar, borrar
ni escoger una fila para sobrescribir. GET mantiene su selección anterior; este guard no certifica ni
repara históricos. La evaluación productiva de duplicados queda pendiente de lectura autorizada.

**Alcance de garantía:** los escritores Attendance/STATE_UPDATE que adquieren este lock. No es una
restricción universal por entidad: RECORDS, editor web e importaciones legacy no participan. Un ensayo
PostgreSQL mediante `createEntityRecord` autorizado creó una segunda fila y el workflow la detectó sin
mutarla. No se bloquean esas puertas ni se cambia su contrato en este lote. Tampoco se garantiza
coexistencia con una instancia antigua de Core que siga escribiendo sin el bloqueo durante el relevo.
Una prueba controlada requiere Core nuevo en todos los escritores, target sin duplicados ambiguos y
captura mediante el workflow, sin escrituras genéricas concurrentes. La promesa universal sigue NO-GO.

### Modelo operacional basado en fecha: diagnóstico, sin introducir DAILY

No existen modelo Prisma, AppViewType, workflowKey o renderer DAILY en los repositorios inspeccionados.
El catálogo Core contiene attendance/state-update; Client resuelve los mismos. Una entidad/AppView
configurada podría llevar ese nombre; no se inspeccionaron configuraciones ni registros productivos.

| Pregunta | Comportamiento demostrado / archivo |
| --- | --- |
| Identidad | EntityRecord.id es técnico; EntityType/EntityField definen contenido. Una etiqueta o naturaleza TRANSACTION no define una tupla de negocio. schema.prisma; entity-records.ts. |
| Fecha operacional | Es un DATE configurable, no createdAt/updatedAt ni inferencia de jornada. STATE_UPDATE parseOptionalDate admite fecha explícita y, si se omite, usa el día UTC del servidor; Client suele enviar su calendario local. Ese default puede diferir alrededor de medianoche y no sustituye una política operacional acordada. date-only.ts; state-update-workflow.ts; Client attendance-workflow-logic.ts. |
| Varias filas por fecha | RECORDS permite varias; none y append crean registros independientes por comando. subject-date/update-current busca sujeto+fecha; subject-date-fields exige además SELECT configurados y Definition/Slot. AppView.config manda, no el nombre del reporte. |
| Alta/corrección | RECORDS crea por nueva key y edita por recordId; PATCH idempotente con expectedUpdatedAt bloquea la fila y rechaza versión remota distinta. STATE_UPDATE resuelve identidad y exige overwrite/base ante diferencias. api-record-writes.ts; state-update-workflow.ts. |
| Concurrencia | La búsqueda previa `EntityField.isUnique` no equivale a una restricción compuesta atómica (RELATION tampoco admite ese flag). El lock legacy es cooperativo; Definition/Slot v1 tiene índice único y guardas DB para su entidad opt-in. entity-records.ts; state-update-identity.ts; migration 20261018000100. |
| Offline | RECORDS y STATE_UPDATE usan SQLite/outbox comunes. El ID local de update-current incluye AppView/sujeto y fecha/contexto según modo; append/none genera identidad de evento nueva. Core sigue siendo autoridad online; no hay sincronizador diario independiente. Client state-update-offline.ts, local-db.ts, records-sync.ts, state-update-sync.ts. |
| Actividades/salidas | Las entidades y relaciones pueden almacenar actividades, dotación y equipos; REPORT/PANEL consultan/proyectan/agregan. No hay composición diaria automática ni identidad de reporte deducible de esa arquitectura. state-update-projection.ts, panels.ts, api-reports.ts. |

Diferencias a resolver mediante especificación: qué campos distinguen el registro operacional; si se
corrige el mismo registro o se agregan eventos; qué fecha corresponde; y qué puertas deben participar.
No se impone persona+fecha a otros registros. No se implementan consolidaciones ni un nuevo módulo.

### Propuesta única de identidad configurable v2 — NO IMPLEMENTADA / editor no aprobado

Reutilizar el servicio lógico Definition/Slot, separado del renderer, con una definición inmutable por
entidad destino y referencia compartida desde sus AppViews/escritores. Ejemplo ilustrativo, no contrato
aceptado actualmente:

```json
{
  "recordIdentity": {
    "version": 2,
    "definitionId": "<definicion-registrada>",
    "components": [{"fieldId":"<campo-uno>"},{"fieldId":"<campo-dos>"}],
    "valueEncoding": "typed-v1",
    "nullPolicy": "reject",
    "writeMode": "update-current"
  }
}
```

La definición admite uno o varios campos, sin un rol sujeto ni fecha obligatorio. Primera ampliación
recomendada: RELATION simple, SELECT simple, DATE, TEXT, INTEGER/DECIMAL tras demostrar su codificación
canónica; excluir inicialmente relaciones múltiples, MULTISELECT, DATETIME y valores calculados. Si
un campo integra identidad, debe estar completo aunque sea opcional en la entidad. Rechazar null,
blancos o valores inválidos; nunca inventar un identificador de negocio para una tupla incompleta.

Tupla canónica: versión + definitionId + contrato/destino + componentes ordenados por fieldId y tipo.
RELATION usa ID autorizado (no label); SELECT se resuelve a optionId estable (conservando el valor
canónico almacenado); DATE conserva YYYY-MM-DD sin zona; texto conserva caracteres y ceros iniciales,
sin heredar searchComparison; números usan representación decimal exacta, sin redondeo. No aplicar
casefold, normalización Unicode o eliminación de caracteres sin una política nueva explícita y análisis
de colisiones. Comparar la tupla completa además del hash. Un hash no convierte dos tuplas en iguales.

Reservar/bloquear Slot, comprobar versión, guardar contenido/auditoría/recibo idempotente y enlazar el
recordId en una transacción. Mantener UNIQUE(definitionId,identityHash), comprobación de colisión y
versiones de definición. Para garantizarlo en TODAS las puertas, reutilizar las guardas opt-in que
ya impiden mutación genérica en entidades v1 o hacerlas participar en el mismo servicio. Diseñar esa
política antes de cambiar RECORDS/importador/editor; no basta proteger sólo el endpoint de workflow.

Un recordId técnico existente no cambia al corregir contenido. Los campos de identidad se bloquean al
editar; corregir una combinación equivocada requiere una operación explícita acordada. No trasladar,
fusionar ni sobrescribir otra tupla. Append sigue siendo creación de eventos distintos: identidad del
reporte/cabecera y sus versiones son conceptos separados; no borrar históricos para imponer unicidad.
El borrado/recreación y la generación/tombstone frente a replays antiguos son otra etapa, no este lote.

Compatibilidad: v1 y modos legacy conservan IDs/semántica; no reinterpretar cachés/outbox ni reescribir
payloads, base, autorización o clientRequestId. API debe exponer definición/versión/política efectiva y
rechazar comandos incompletos de runtimes anteriores. Client debe persistir la identidad preparada en
su scope existente y conservar la intención incompatible para revisión, sin fallback a otra identidad.
Una activación nueva exige destino vacío o un proceso de adopción explícito, con lectura de duplicados
y valores incompletos; no se propone una conversión automática de entidades pobladas.

**Necesidad real de esquema para v2:** las tablas v1 exigen subjectFieldId/dateFieldId y Slot exige
subjectRecordId/date NOT NULL. No representan identidades sin sujeto/fecha. Haría falta una migración
versionada que agregue la especificación de componentes y permita esas columnas ausentes sólo en v2,
conservando todas las filas, índices/guardas y consumidores v1. No se crea ni aplica aquí. El fix legacy
usa locks PostgreSQL existentes y no necesita esa migración.

Etapas: (1) publicar la corrección acotada tras cierre/revisión y probar Attendance controladamente;
(2) aprobar el contrato de definición/codificación y las puertas de escritura; (3) migración aditiva y
servicio v2 con pruebas de carrera/rollback/adopción; (4) API/cache/outbox compatibles, después editor y
activación opt-in. No retrasar (1) por implementar (2)-(4). Decisiones de negocio pendientes sólo para
las futuras definiciones: campos, fecha si corresponde, update-current frente a eventos y tratamiento
explícito de errores de identidad/históricos. No asumir esas decisiones por la palabra diario.

Evidencia local y límites: backups/attendance-uniqueness-identity-review/2026-11-03/REVIEW.md. No acceso
productivo, migración, configuración, publicación, push o deploy. V11 sigue pausado.

### Política optativa de escritores por destino — implementación local 04-11-2026

`workflowWritePolicy` se configura en una AppView existente y es la autoridad única para su entidad
objetivo. JSON v1: `{version:1,mode:"workflow-only",acceptNewCommands:false,allowedAppViewIds:["<id>"]}`.
Ausente conserva los caminos legacy. Primero se arma pausada; el editor validado exige ADMIN,
IDs del mismo contrato, idénticos origen/destino/roles/contextos y update-current subject/subject-date.
Esta primera política no admite none/append/composite; no cambia esos modos sin opt-in.

El efecto se aplica al destino aunque la AppView propietaria esté inactiva. El guardado de un formulario
antiguo que omite la clave la conserva. Desarmar exige pausa previa, JSON vacío y confirmación DESARMAR;
no se retira implícitamente al cambiar renderer/destino. Las modificaciones quedan auditadas con el
mecanismo existente VALUE_CHANGED y old/new de la política, sin crear registros operacionales ficticios.

Editor/importador/API genérica y borrados rechazan mutaciones del destino protegido, incluso para
ADMIN y aunque el body declare un workflow/capacidad. Las rutas Attendance y STATE_UPDATE validan su
AppView asignada y después la allowlist/binding. La autoridad sólo existe en el objeto de transacción
servidor. Se cubren relaciones, borrados entrantes/en cascada, purga contractual y recálculos que
realmente cambien displayName. Una lectura/cálculo sin cambios no se rechaza como escritura.
Publicación/retiro de revisiones tampoco puede usarse como escritor alternativo de un destino protegido.

Todos los escritores participantes toman locks KEY SHARE del tipo dentro de su transacción; cambiar
la política usa FOR UPDATE. Así la activación espera escrituras previas y la escritura posterior relee
la política efectiva. El borrado bloquea tipos antes de filas/FK y verifica sus fuentes entrantes.
Se conserva el lock de identidad persona+fecha, conflictos/base, idempotencia y auditoría anteriores.
No hay tabla, columna, trigger ni migración nueva. Esto protege los caminos servidor inventariados;
no es una restricción contra SQL externo privilegiado. Un escritor servidor futuro debe usar la guarda.

GET devuelve `workflowWriteContract` (null confirma ausencia de política; clave ausente es Core previo).
Contrato: versión1, huella de binding/requisitos/allowlist/AppView, capacidades requeridas
`["relation-context-v1"]`, authorized y acceptNewCommands. Labels/descripciones y pausa no cambian la
huella. POST captura `writeCommand={version:1,configurationFingerprint,capabilities:["relation-context-v1"]}`.
Core comprueba la huella actual y presencia explícita de contextos obligatorios incluso al editar;
no hereda un Lote ausente como prueba de capacidad. Luego siguen validación de IDs, valores/permisos,
confirmación y versión base existentes. La capacidad no autentica un binario; no reemplaza autorización.

Un replay completado/hash coincidente devuelve su recibo, aun después de armar/pausar la política,
sin efecto nuevo. Un rechazo por guarda anterior a cualquier mutación libera sólo la reserva propia
no ejecutada: el mismo comando y clave pueden reintentarse tras levantar una pausa. Nunca elimina
recibos completados. Attendance mantiene resultados por entry: un lote de entradas parcialmente
procesado conserva su recibo normal; sólo un batch íntegramente rechazado por guarda libera su reserva.
Las intenciones Client se conservan, no se completan desde metadata actual ni se reescriben por servidor.

Orden: Core → Client con política ausente → verificar runtimes/pendientes → armar pausada, configurar
contexto simple/obligatorio y verificar lectura → autorizar apertura. Nunca activar automáticamente.
Después de activar, rollback sólo a builds con guardas/contextos compatibles; pausa no abre escritores
genéricos. No borrar pendientes ni quitar relaciones para retroceder. Calendario automático fuera.


### Cardinalidad RELATION coherente — implementación local 05-11-2026

`relationKind` (ONE/MANY, plano o histórico `config.relation`) determina la cardinalidad. Para nuevas definiciones y ediciones explícitas, `multiple` es un espejo obligatorio: ONE=false/MANY=true. El editor bloquea el checkbox y envía su valor derivado mediante hidden. No cambia SELECT ni otros tipos. Crear/actualizar por las cuatro funciones de persistencia rechaza contradicciones, incluso si un caller evita el parser de FormData.

No se reparan definiciones existentes al leerlas. Editar una definición histórica contradictoria requiere confirmación expresa en el editor; el JSON desconocido se conserva y la representación anidada existente se mantiene coherente sólo al guardar ese cambio autorizado. Las escrituras históricas de un único vínculo siguen siendo válidas cuando el kind es ONE aunque su espejo antiguo sea true. Attendance contextos reconoce ONE; el espejo genérico no redefine su cardinalidad. Los formatos de lectura legacy permanecen compatibles con Client anterior; un ONE con varios vínculos almacenados devuelve todos, nunca se trunca al primero.

Reducir a ONE toma el bloqueo exclusivo existente del destino, relee el campo y rechaza si hay un origen con más de un vínculo. Los escritores conservan el bloqueo compartido y revalidan los kinds actuales en una consulta por conjunto antes de alterar relaciones; el importador valida igualmente su plan. Se probaron ambos órdenes concurrentes, rollback, autorización e idempotencia. No hay esquema, migración, namespace ni reglas específicas de dominio.

Inventario productivo READ ONLY 05-11 19:43:35Z: 20 campos RELATION, 10 con ONE/multiple=true; máximo de un vínculo por origen en esos diez. Incluye sujetos de Attendance y STATE_UPDATE. Ningún campo fue modificado. Detalle e IDs: backups/relation-cardinality-fix/2026-11-05/production-inventory.json. La reparación/activación productiva requiere autorización separada.

Evidencia: 450 pruebas Core focalizadas, incluidas 14 PostgreSQL locales; typecheck, lint y build Next/Turbopack con secretos ficticios y DB loopback:1. Client: 130 pruebas, SQLite real/reapertura y transporte de sync simulado; sin nuevo navegador/OPFS ni Safari físico. Informe e inventario reconstruible: backups/relation-cardinality-fix/2026-11-05/REVIEW.md. No suite completa ni estabilidad general acreditada; V11 y pendientes independientes conservados.


### Restauración Attendance de RELATION ONE histórico — candidato local 06-11-2026

La corrección Client incorpora metadata del campo al adaptar current/SQLite y al editar: ONE con arreglo unitario conserva ID/etiqueta; MANY no se aplana. Un ONE sobrecargado o ambiguo permanece conservado y requiere revisión. No se cambia ninguna definición ni intención al leer. Core mantiene deliberadamente el formato legacy de extras para clientes publicados; el GET Attendance continúa entregando objeto simple. No se modifica código funcional Core en este incremento: una integración PostgreSQL adicional acredita esa diferencia de formato, metadata, current individual/por lotes y replay UNCHANGED, además de los controles normales de edición/conflicto/permisos.

Orden previsto del lote combinado: Core → Client, sin regularizar campos durante despliegue. Los diez históricos inventariados el 06-11 siguen intactos; no se relee producción. El bloqueo técnico de restauración se corrige localmente, pero el respaldo productivo actualizado que pedía el preflight continúa pendiente de autorización separada. Sin migraciones, activación, commit/push/deploy. Evidencia, parches incrementales/combinados y límites: backups/attendance-relation-context-restoration/2026-11-06/REVIEW.md.


## Offline revision manifest — Core shadow stage, 11-11-2026

Generic diagnostic [manifest and writer coverage](OFFLINE_REVISION_SHADOW.md), not a new workflow
or identity. It tracks existing EntityRecord/Value/Relation and identity definition/slot writes
without changing commands, versions, idempotency, audit or authorization. Attendance remains
a STATE_UPDATE consumer with its existing SELECT/RELATION contexts.

Hashes/revisions describe one read-only database snapshot and requested scopes. `reuseAllowed`
and `clientMaySkipReads` remain false; existing current individual/batch and Attendance GETs are
not revision-bound. No data omission, Client change, OPFS/outbox change or new coverage certificate.
A future activation must preserve explicit event/null and partial/error outcomes, pagination,
related labels, context/date isolation and pending/conflicts; this stage does not authorize it.


## Revision-bound workflow reads — optional shadow protocol, 11-11-2026

Attendance, STATE_UPDATE individual/current batch/latest and REPORT projections can opt into
[one read-only snapshot and revision](REVISION_BOUND_READS.md). Existing business queries, current
selection, commands, versions, explicit conflicts, idempotency and sync remain unchanged. A batch
error is never converted to null or full coverage. Revisions must match across pages/batches;
seals and manifest remain shadow-only and do not authorize Client to skip downloads.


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


## Attendance — política de repetición por experiencia (16-11-2026, local)

Política opcional ONE_PER_DAY (valor predeterminado), MULTIPLE_WITH_WARNING o MULTIPLE.
El preset reutiliza STATE_UPDATE, el lock de identidad y la cola compartida; edición por ID
y base explícitos, altas múltiples durables y negociación compatible antes del envío.
Sin migraciones ni activación de experiencias. Contrato, límites y operación:
[ATTENDANCE_REPETITION.md](ATTENDANCE_REPETITION.md).

## Captura automática opcional de Attendance (candidato local 2026-11-18)

Attendance puede configurar `captureTime: {fieldId, timeZone}`. El editor permite elegir un DATETIME simple, opcional, sin default ni unicidad y una zona IANA (ejemplo America/Santiago). DATE conserva exactamente el día operativo y la identidad existentes. Omitir captureTime mantiene el comportamiento anterior. Un campo con valores anteriores no administrados no puede vincularse como captura; no hay backfill. Una vinculación con historial no puede eliminarse ni cambiar de campo/destino.

La confirmación definitiva del alta genera un solo `eventOccurredAt` UTC ISO con milisegundos. Con advertencia se genera en “Confirmar uno adicional”; cancelar no crea intención. El mismo instante y clientRequestId persisten en el outbox compartido antes de enviar. Ningún reintento recalcula la hora. Core sólo lo copia al DATETIME en CREATED; UPDATED y UNCHANGED devuelven el valor original, incluido null histórico. `createdAt` y `updatedAt` siguen siendo marcas del servidor y no acreditan captura. No se corrigen relojes del dispositivo.

El contrato de lectura y ACK incluye `captureTime:{version:1,fieldId,timeZone,value,source}`, donde source sólo es DEVICE_CONFIRMATION cuando existe valor. El comando envía `captureTime:{version:1,fieldId,timeZone}` y el instante en eventOccurredAt; no se duplica como extraValue. La ruta dedicada `/api/v1/contracts/:contractId/views/:appViewId/workflow/state-update/capture` evita que un Core anterior interprete parcialmente el comando (404/405, sin fallback). Core actualizado rechaza comandos antiguos/incompletos contra una experiencia habilitada con CAPTURE_TIME_REVIEW_REQUIRED o CAPTURE_TIME_REQUIRED. El despliegue debe ser Core → Client → configuración opcional; no activar durante una cola antigua sin revisarla.

Pendientes antiguos sin captura se conservan para revisión explícita, con su clave y datos; no se les asigna la hora de sincronización. Los idempotency receipts completados siguen siendo reejecutables. No hay migraciones de BD, nueva cola, cambios de identidad, política de repetición ni motor de sync.

Las altas por editor/API/import genéricos de un destino con captura automática requieren un workflow compatible. Las actualizaciones de otros campos conservan el DATETIME y siguen sus permisos/versiones habituales; intentar modificar/eliminar el valor automático falla CAPTURE_TIME_IMMUTABLE. La plantilla de importación no lo expone; la exportación lo incluye como columna de consulta y el contrato Excel Round-Trip ignora sus cambios, preservando el valor original y la auditoría. Véase PCORE-010-basic-excel-import.md. Otros workflows no pueden eludir esta protección. Desactivar una AppView no desprotege su historial. El campo vinculado no puede desactivarse ni cambiar a un rol incompatible.

Attendance ordena sus registros por el DATETIME acreditado, descendente, con desempate por identidad, sin usarlo como identidad. PANEL conserva sus ordenamientos configurables; una columna DATETIME puede configurar `captureTime:{timeZone,operationalDateFieldId?}` para presentación compacta y detalle. Requiere la capacidad aditiva PANEL `capture-time-v1`; el guard existente rechaza/proyecta consumidores incompatibles. Los valores y los cálculos no se alteran.


## Calendario operativo opcional — local 2026-11-19

Definición Attendance opcional, DATE automático/manual, franjas SELECT sin sustitución y
PANEL vinculado: [OPERATIONAL_CALENDAR.md](./OPERATIONAL_CALENDAR.md). Transporte único
eventOccurredAt y ruta versionada; pendientes conservados. Sin migración, publicación ni
configuración productiva. Activación captureTime sigue pendiente.


### Excel confirmation hardening — final round-trip audit

Excel confirmation retains existing workflow writer/capture guards and never writes automatic
values. It now uses a single ordered batch of record locks and field-grouped delta deletions in
the serializable transaction (30-second timeout). Missing signed metadata on an identified OPCO
export is an error, not an implicit legacy fallback. Real PostgreSQL races cover competing updates
and competing unique-value creations; real LibreOffice cases cover managed-value preservation.
See EXCEL_ROUND_TRIP_AUDIT.md for evidence and remaining release prerequisites.


## 18-12-2026 — Reconstrucción S01–S03 sobre main normalizado

S01 conserva en la transacción CREATE el recibo original versionado (representación y
updatedAt) y devuelve `createReceiptVersion: 1`. El replay no vuelve a leer el estado
actual del registro. Un recibo legado no verificable falla con
`CREATE_RECEIPT_UNAVAILABLE`; no crea otro registro. Client requiere el marcador para
confirmar CREATE. Mantiene su comando congelado publicado; una operación ya intentada
sin ese comando queda `CREATE_COMMAND_UNAVAILABLE`, conservada para recuperación
explícita, sin reconstruir ni reenviar un payload supuesto. Una edición local posterior
se conserva; si existe C remoto más nuevo, el ACK original A no lo sustituye y la
edición B permanece como conflicto con base A.

S02 hace atómica la reserva de idempotencia, mutación, auditoría y recibo del
STATE_UPDATE genérico. Ante una carrera de unicidad consulta al ganador después del
rollback. No borra reservas antiguas ni altera la transacción compuesta publicada.

S03 sólo permite reconciliación destructiva de RECORDS tras verificar todas las
páginas, alcance, contenido y manifiesto final de revisiones. Aplica el conjunto en
una transacción SQLite con cerca de generación y conserva trabajo pendiente,
conflictos y fallos. Sin protocolo verificable no elimina caché. Un cambio de revisión
permite un único reintento completo; los errores SQL no se reclasifican como offline.
Se mantienen las guardas de identidad/propietario C13 y el catálogo incremental.

La validación y los límites de compatibilidad están en
[SYNC_CRITICAL_REBUILT_20261218.md](SYNC_CRITICAL_REBUILT_20261218.md).


## 19-12-2026 — Capability negotiation and cross-version evidence

The capability extension supersedes the previous unconditional Client CREATE-marker
requirement: original receipts remain mandatory for deriving an automatic base for
a later edit, while successful legacy POST can confirm identity only. Unknown A
with later B becomes the existing explicit UPDATE conflict with null original base.
S02 atomic effects/receipts and S03 verified reconciliation remain intact. No schema,
queue, namespace, auth or frozen-command changes. See [VERSION_COMPATIBILITY.md](VERSION_COMPATIBILITY.md).


## S07 — límite conocido de la confirmación por igualdad

La confirmación de estado equivalente no garantiza propiedad de una intención operacional independiente. ONE_PER_DAY puede confirmar B como UNCHANGED sobre A y adoptar su hora; ciertos snapshots pueden cerrar B sin POST propio. El hallazgo es ALTA, CONFIRMADO/PENDIENTE DE CORRECCIÓN; no se corrige con S01–S03. Ver [registro S07](SYNC_FINDINGS.md). Los criterios de revisión/pendientes y los recibos RECORDS S01 no deben interpretarse como un ledger de intenciones STATE_UPDATE. La publicación exige una decisión explícita sobre este riesgo residual.


## S07.4 — conflictos FACT en transporte legacy

Tras persistir atómicamente intención y recibo, POST state-update devuelve426 INDEPENDENT_OPERATION_CLIENT_UPDATE_REQUIRED para un conflicto FACT sin comando independentOperation validado. No altera el recibo central ni respuestas STATE/modernas/aceptadas. V2.1 conserva failed/outbox y requiere actualizar para resolver, sin ofrecer convergencia STATE. Replays mantienen la guarda. Los conflictos ya expuestos por una versión anterior requieren actualizar el perfil. Publicación y activación FACT separadas.

## Presentación administrativa genérica de las capacidades existentes

El formulario describe cómo se registra, qué campos identifican coincidencias, el ámbito temporal efectivo y las repeticiones. Reutiliza los mismos nombres y valores de formulario: no introduce una política de escritura ni modifica el protocolo. Internamente, `append` crea un registro y `update-current` con identidad permite crear o actualizar; no son selectores adicionales de intención. Sin identidad la creación es fija. No existe un modo configurable de actualización exclusiva.

La relación y la fecha se seleccionan en sus campos existentes. La coincidencia compuesta conserva sus restricciones actuales: relación, fecha y campos SELECT simples de identidad, entidad destino nueva y `update-current`. No se ofrecen combinaciones arbitrarias de relaciones. El período es información derivada: sin restricción temporal, valor del DATE configurado o día operacional del adaptador que ya expone calendario. No se añaden semana, mes, turno como agrupación ni períodos personalizados. Las franjas del calendario no se convierten en una nueva identidad temporal.

El selector de repetición solo aparece donde existe esa capacidad; conserva ONE_PER_DAY, MULTIPLE_WITH_WARNING y MULTIPLE. En el resto se informa el comportamiento derivado, sin simular una capacidad seleccionable. MULTIPLE_WITH_WARNING conserva STATE y append, incluida la confirmación offline; no se activa FACT por inferencia.

La primera pregunta expresa la intención funcional; no se repite en otro selector de operación o semántica. FACT/STATE permanecen internos. El campo oculto conserva la declaración existente, sus permisos y textos al cargar. La resolución y las excepciones se muestran solo en el contexto que realmente las admite. Omitir una declaración sigue sin crear una migración implícita. «¿Qué ocurrirá?» usa los nombres de los campos y el ámbito temporal vigentes; no presupone personas ni un servicio concreto.

Este ajuste no modifica Core escritor, Client, persistencia, recibos, reconciliación, A01.1 ni la configuración productiva. Las experiencias sin esta capacidad de escritura mantienen su presentación y comportamiento existentes.

La primera pregunta «¿Qué quieres hacer?» distingue mantener información actualizada de registrar acciones independientes. Es una proyección de la combinación efectiva, no un parámetro persistido ni una equivalencia FACT/STATE. Al cargar no cambia ninguna declaración. Una elección explícita de intención independiente con append conserva STATE/ausencia de declaración; cuando hay actualización por identidad necesita la protección independiente existente. Las repeticiones siguen siendo una decisión distinta y usan solo los valores ya soportados. No hay otro selector de semántica o tipo de operación. Las excepciones autorizadas conservan su control contextual. Al cambiar destino se limpia también la selección local de identidad.

Terminología visible del editor: «Flujo de trabajo», «Lista de opciones» y «Relación». El antiguo texto «Estado por defecto de checking» significa el valor inicial al registrar, no una espera de verificación: se presenta como «Estado predeterminado al registrar». Los identificadores y valores internos, incluidas las etiquetas configuradas por el administrador, no se traducen.

Cierre dirigido local: 280 pruebas aprobadas y dos fallos de etiquetas REPORT preexistentes (también reproducidos en main); una integración PostgreSQL real dirigida aprobada. Typecheck, lint dirigido y build webpack aprobados. Se reutilizaron dependencias locales conservadas; la primera colección del build sin AUTH_SECRET falló y se repitió con secretos sintéticos de laboratorio, sin leer configuración productiva. Sin pruebas masivas ni modificaciones productivas.
