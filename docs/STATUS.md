## Estado vigente — Línea Base Operativa 1.0 — 27-12-2026

**Establecida.** Core `b94ff9ea433cee4fdf50c94904314f1e50fd994e`, Client `9157839fd0a42b7510290373df36c8a43d2165d5`, versión `2026.12.27.1`; ambos deployments SUCCESS. Tres correcciones publicadas y verificadas, operación B original recuperada sin duplicar ni sobrescribir A. Dos fallos preexistentes REPORT aceptados como pendientes independientes. [Identidad, garantías, recuperación y aceptación](LINEA_BASE_OPERATIVA.md); [backlog único](BACKLOG.md).

Las secciones siguientes son **historia de desarrollo**, incluidos estados NO-GO, candidatos locales o activaciones que no describen la configuración productiva actual. No autorizan reejecutar pruebas ni iniciar pendientes automáticamente.

## Publicación controlada A01.1 + S07 — 25-12-2026

FACT permanece desactivado. [Alcance, actualización, compatibilidad y rollback](PUBLICATION_A011_S07_20261225.md). Identidad y resultados efectivos se registran en el informe de cierre externo.

## Etapa 4 S07.1 — integración sobre V2.1, sin publicación

Integración completa para S07.2; bases Client e7804aa / Core4fa0fa5 publicadas intactas.406 pruebas Client y32 Core dirigidas, tipos y diff-check aprobados; Chromium/OPFS dos perfiles. No GO de publicación ni comparación de latencia. [Informe y límites](S071_INTEGRATION_20261222.md). Los apartados siguientes son históricos.

## Etapa 3 S07 — validación local final / NO-GO

Bases publicadas preservadas: Client `a5f2c97dc27786de67955e603967cc694bbd9669`, Core `4fa0fa578e2844e2988a4ea471d9891991e5279e`. Implementación genérica STATE/FACT, recibos propios, conflictos durables y resolución explícita en infraestructura compartida. Core 1637 y Client 3301 aprobadas; 178 integraciones PostgreSQL pertinentes y 74 opt-in Client aparte; Chromium/OPFS y barreras reales verificadas. **No cerrado para publicación: regresión online equivalente frente a V3.** Sin commit/push/merge/despliegue ni cambios productivos. [Informe, trece respuestas y bloqueo](S07_VALIDATION_20261221.md), [arquitectura](S07_INDEPENDENT_OPERATIONS.md). Las secciones siguientes conservan historia.

## Etapa 1 S01–S03 — cierre definitivo — 19-12-2026

**GO técnico acotado / NO-GO operacional.** S01/S02/S03 cerrados y validados; candidato sin R1/R2, suites idénticas reutilizadas, comparación focalizada frente a producción y build normal comprobados. S07 ALTA pendiente exige decisión explícita; faltan respaldo fresco/restore PG18 aislado autorizado y preflight público. Fuentes y evidencia preservadas fuera del producto, sin commit ni despliegue. [Informe definitivo](STAGE1_RELEASE_20261219.md), [procedimiento](STAGE1_OPERATIONS_20261219.md), [S07](SYNC_FINDINGS.md). Los apartados siguientes conservan historia de variantes anteriores; no describen el candidato definitivo.

## Revalidación del cierre — 19-12-2026 — candidatos idénticos; NO-GO vigente

Fetch y hashes confirmados sin cambios de fuente; Core de retorno protegido recuperado y build webpack nuevamente aprobado. Lectura Railway confirma el mismo backup del 12/12, sin schedules. Se retiene la evidencia anterior sin fingir nuevas ejecuciones de suites. Persisten carga y backup fresco/restauración aislada. [Revalidación actual](SYNC_CRITICAL_RECHECK_20261219.md); [cierre completo](SYNC_CRITICAL_CLOSURE_20261219.md).

## Cierre S01–S03 — 19-12-2026 — funcional/OPFS aprobado; NO-GO inmediato

Suites completas Core 1636 / Client 3240; opt-in PostgreSQL 298 / Client 94 aprobadas. Chromium/Playwright con OPFS real, compatibilidad bidireccional y retorno Core protegido probados. Permanecen estrés concurrente al timeout original y respaldo productivo fresco/restauración aislada. Sólo cambios de pruebas/build/documentación en este cierre; sin publicación ni optimizaciones separadas. [Informe definitivo y procedimiento](SYNC_CRITICAL_CLOSURE_20261219.md); [evidencia por caso](validation/S01_S03_CLOSURE_20261219.json).

## Cross-version compatibility — 19-12-2026 — validated locally; rollback limits remain

Continues on the rebuilt S01–S03 branches. Capability negotiation and identity-only
legacy CREATE ACK preserve later edits as explicit conflicts. No S04–S06 or separate
performance optimizations. [Architecture and rollback](VERSION_COMPATIBILITY.md); [actual validation and matrix](VERSION_COMPATIBILITY_VALIDATION_20261219.md).
No commit, push, merge or deployment.

## Reconstrucción S01–S03 sobre main verificado — 19-12-2026 — validación local cerrada / NO-GO publicación inmediata

main local normalizado con origen, respaldos completos verificados y regla permanente en AGENTS.md. Candidato aislado sobre Core748798f / Client2c6971a; conserva PANEL export, catálogo Attendance y creationCommand. [Reconstrucción, preservación y resultados](SYNC_CRITICAL_REBUILT_20261218.md). Sin commit/push/merge remoto/despliegue. Los resultados de la base antigua no se transfieren como validación de este árbol.

## Revisión de catálogo — correcciones locales en validación — 2026-12-13

Época al retirar/reincorporar fuentes y propiedad por ejecución de known; migración de metadatos sin poda. Resultados nuevos en runs/catalog-review-fixes-20261213, pendientes de controles del build nuevo. No KPI ni publicación. El estado anterior se conserva como histórico.

## Catálogo incremental Attendance — trabajo local nuevo, sin publicar — 2026-12-13

Contrato y límites en [ATTENDANCE_CATALOG_DELTA.md](ATTENDANCE_CATALOG_DELTA.md). Validación en curso; KPI bloqueado hasta controles de identidad/Chromium/OPFS. No representa recuperación de los artefactos perdidos.

# Current Status

## Activación de cantidad — revisión protegida — local 2026-12-05

El servicio compara la definición revisada de ambos campos dentro del fence
exclusivo existente, antes de escribir. Cambio o revisión ausente aborta toda la
operación y explica las propiedades afectadas; no se sustituye la expectativa para
reintentar. Client f3d8aeff permanece intacto. Sin publicación/activación productiva.
Contrato y límites: [INTEGER_REPLACEMENT_ACTIVATION_REVIEW.md](INTEGER_REPLACEMENT_ACTIVATION_REVIEW.md).

## Metadata de resolución de cantidad — local 2026-12-04

Incremento separado sobre72199: la definición API incluye el descriptor de origen
sustituido que el serializador omitía. Sólo lectura; fuente inactiva no vuelve al
formulario. Se requiere el candidato Client de resolución explícita antes de activar.
Escrituras, traducción, idempotencia y las nueve operaciones de configuración no cambian.
Sin publicación ni configuración productiva. Ver INTEGER_FIELD_REPLACEMENT.md.

## Entity-list Excel: automatic capture — local, unpublished — 2026-11-29

Base 2114f6ad. Export reads supported authorized fields independently of the import
selection; automatic captures now appear in configured position, with Core's
presentation zone and an exact UTC cell note. Existing columns, query and ordering
remain unchanged. Import/templates/editor keep capture immutable; extra read-only
columns reject the file before writes with a clear message. Contract and reimport
behavior: [PCORE-010-basic-excel-import.md](PCORE-010-basic-excel-import.md).
No PANEL, Client, schema, configuration or production data change; no commit/push/deploy.

## PANEL — informe compacto — local, sin publicar — 2026-11-29

Base publicada 5dcd5750. Resumen y detalle sin portada independiente, paginación por
espacio, lenguaje legible y zona común por sección. DTO, permisos, corte, límites e
identidades intactos. Configuración propuesta conserva cuatro KPI/detalle y excluye
el histórico sólo del exportable; incorpora Apellidos mediante relatedFields.
Contrato en [PANEL_EXPORT.md](PANEL_EXPORT.md). Dos timeouts, C-14 y recepción
diferida siguen separados; no hay cambios productivos ni nueva versión publicada.

## PANEL — exportación online genérica — local, sin publicar — 2026-11-29

Día/Período por DATE configurado, orden multi-criterio compartido y preview/Excel/PDF
del mismo snapshot autorizado. Sin cambios productivos. Contrato, límites medidos
y rollback en [PANEL_EXPORT.md](PANEL_EXPORT.md). C-14 y recepción diferida separados.

# Función de PANEL — local, sin publicar — 2026-11-26

Selector opcional Operativo/Análisis/sin clasificar; JSON purpose preservado por editor
anterior que omite el control. API/revisión lo conservan; sin migración ni actualización
productiva. REPORT TABLE/MATRIX son análisis por decisión del Client, sin nueva propiedad.
Contrato y rollback: [CONSULTATION_PURPOSE.md](CONSULTATION_PURPOSE.md).

# Current Status

## Entity web list defaults — local, not published — 2026-11-28

Published base d83c5310. The entity editor configures ordered field-ID criteria in
optional `EntityType.recordListConfig`. The existing SQL sorter applies them before
pagination with NULLS LAST and stable ID; URL overrides stay temporary and can be
reset. Missing defaults preserve creation DESC/ID DESC. Invalidated fields explain
the fallback without partial interpretation. Export shares the selection; other
renderers/API queries and business writes are unchanged. One additive nullable
JSONB migration is prepared locally, with no production configuration/data change.
Contract, checks and rollback: [ENTITY_RECORD_LIST_ORDER.md](ENTITY_RECORD_LIST_ORDER.md).

## Excel Validation Loading Closure 2026-09-30

- Demonstrated defect: the importer accepts `.xlsx` files up to 5 MB, while Next Server Actions used
  the framework default 1 MB request limit. A generated 900-row workbook was 1,592,768 bytes, parsed
  successfully under the importer contract, but exceeded the transport limit before the server action
  could validate it. The client awaited that action without a rejection path, so `pending` stayed true
  and the sheet remained on `Validando archivo...`.
- Correction: the Server Action body limit is 6 MiB, leaving documented multipart overhead above the
  unchanged 5 MB file limit. The browser rejects files above 5 MB before submission. Both resolved and
  rejected action requests now finish the pending state; transport failures show a comprehensible error
  and leave the validation button available for retry. Parsing, relation lookup, uniqueness validation,
  persistence, and the all-or-nothing import transaction are unchanged.
- The reported workbook was not available locally, so its exact size and exact production failure are
  not confirmed. The existing export format remains compatible: `__record_id` is accepted as the first
  column and visible field-name headers are parsed normally. No production access or final import was
  performed.
- Local browser evidence used Windows Chrome through CDP and Core at `localhost:3000`, with the explicit
  verified `.env.local` destination `opco_dev@127.0.0.1:5432/opco_development`. A synthetic 1,601,225-byte
  workbook reached a terminal 900-row validation-error summary, removed `Validando archivo...`, and made
  `Validar archivo` available again. `Importar` was not available, so no records were inserted or updated.
  The fixture contained no personal data. No screenshot was retained.
- Technical closure covers the unchanged 5 MiB rejection in both the browser and server parser, the
  separate 6 MiB multipart transport ceiling, rejected-action pending cleanup followed by a successful
  retry, the five-item success summary, and exported `__record_id` compatibility. Final checks passed:
  91/91 affected tests, full Vitest 1107 passed with 16 opt-in skips, `npx tsc --noEmit`, lint, production
  build, and `git diff --check`. The final inventory remains nine files; no dependency, schema, migration,
  Client, production data, commit, push, or deployment change is included.

## PANEL/TABLE Validation Closure 2026-09-29

- Accumulated Core scope was reviewed on `main`. The functional diff contains only: explicit dataset
  columns when creating a TABLE, editor-only repair hydration for stored TABLE modules with `columns: []`,
  and regressions for TABLE-only versus TABLE+KPI execution and repair. The remaining changes are tests and
  PANEL documentation. There are no API, schema, migration, dependency, production, or deployment changes.
- Historical TABLE repair procedure: open the PANEL, open `Módulos`, choose `Editar módulo` for the affected
  TABLE, select at least one item under `Columnas y diseño`, press the module's `Guardar`, and then press
  `Guardar experiencia`. Reopen the PANEL to confirm the columns remain selected and the repair notice is gone.
- Final Core checks are reused because no Core implementation changed after their successful run: focused
  regressions 165/165, full Vitest suite 1102 passed with 16 skipped, `npx tsc --noEmit`, lint, production
  build, and `git diff --check` passed. The completed Windows Chrome/CDP verification is also reused: opening
  did not write, selecting and saving a column persisted it, and reopening showed the repaired TABLE.
- Cross-repository audit confirms the Client counterpart is limited to TABLE-specific minimum height and a
  bounded accessible vertical viewport around the existing horizontal table scroll, plus tests and docs.
  No secret, `.env`, local configuration, database, log, generated bundle, or other artifact is included in
  the tracked diff. Nothing was committed, pushed, deployed, migrated, or published.

## PANEL Empty TABLE Repair 2026-09-29

- Cause: the detail page parsed the stored PANEL with the same strict parser used by valid configurations.
  `TABLE.visualization.config.columns` requires at least one item, so a historical `columns: []` failed
  before `AppViewForm` mounted and displayed `Configuración incompatible o inválida`; the existing module
  editor could repair the value, but was unreachable.
- Change: edit-page hydration now retries only a PANEL containing one or more TABLE modules with an empty
  columns array. It substitutes a temporary column solely while applying the complete canonical structural
  validation, restores `columns: []` in the in-memory draft, and names each affected table above the form.
  Opening does not write. The canonical parser, update action, PANEL semantic validation, and runtime remain
  unchanged and continue rejecting empty columns and every unrelated invalid shape.
- Repair procedure for an earlier TABLE: open the PANEL in Core, confirm the `Tabla pendiente de reparar`
  notice names the affected table, open `Módulos`, choose `Editar módulo`, select at least one item under
  `Columnas y diseño`, press the module sheet's `Guardar`, then press `Guardar experiencia`. Reopen the PANEL
  and confirm the selected columns remain checked and the repair notice is gone.
- Regression coverage verifies strict rejection before repair, repairable opening with all datasets, filters,
  metrics, modules, and layout preserved, rejection when another invalid condition is present, visible column
  selection, strict save, and valid reopen. Focused Vitest run passed 165 tests across `app-views`, the detail
  page, and `app-view-form`; `npx tsc --noEmit`, lint, and `git diff --check` also passed.
- Browser evidence used Windows Chrome 153 through CDP port 9334 with the exclusive
  `C:\\Temp\\opco-cdp-panel-repair-20260929` profile. Core used the explicit `.env.local` destination
  `opco_dev@127.0.0.1:5432/opco_development`. The single synthetic PANEL opened with its named TABLE,
  `columns: []`, and the four selectable Personas fields while PostgreSQL still contained zero columns.
  Selecting `Nombre`, saving the module and experience, and reloading showed `Nombre` checked, one persisted
  column, one unchanged dataset/module, zero filters/metrics, and the unchanged 12-column manual layout;
  neither the repair notice nor the incompatible-config state remained.
- Cleanup: the synthetic PANEL and its cascading access row were deleted after verification; Core and the
  exclusive Chrome profile were stopped and temporary CDP artifacts were removed. No existing AppView,
  production destination, API, schema, migration, dependency, Client file, commit, push, or deploy was touched.

## PANEL TABLE-only Default Columns 2026-09-29

- Visual follow-up used Windows Chrome 153 from WSL through CDP on port 9333 with the exclusive
  `C:\\Temp\\opco-cdp-panel-table-20260929` profile. Core ran only against the explicit `.env.local`
  `opco_dev@127.0.0.1:5432/opco_development` destination, Client ran at `localhost:3003`, and Core's
  CORS list was extended only in the process environment for that local origin.
- The editor created `CDP TABLE sin KPI 20260929` with the Personas dataset, zero metrics, and one TABLE.
  Before the first save, the module sheet visibly listed `Nombre`, `RUT`, `Cargo`, and `Estado`; after
  saving and reopening, the hidden serialized config still contained those four columns, one dataset,
  one TABLE, and `metrics: []`.
- The intended visual acceptance is not complete. Client received and mounted the six local rows; search
  reduced the DOM to `María González`, and a temporary `pageSize: 2` on this disposable PANEL moved from
  page 1 to page 2 and back with different records. However, Chrome screenshots showed only the TABLE
  headers and pagination: the rows were vertically clipped inside the default 180 px module. The saved
  defaults are `layout.rowHeight: 8` and TABLE `h: 6`; Client's global row-height resolution raises module
  height when a KPI is present because KPI has a larger minimum height. Thus the browser run reproduced
  the reported KPI-dependent visibility through layout even after columns were populated. No additional
  functional correction was made in this visual-only stage.
- Existing `columns: []` recovery is also not available through the current editor. No pre-existing local
  PANEL had that shape, so only the disposable PANEL was changed to `columns: []` for the check. Reopening
  then showed `Configuración incompatible o inválida` and did not mount the module editor. Consequently,
  there is no exact editor procedure today: the expected path (open experience, Módulos, edit TABLE,
  select columns, save module, save experience) is blocked before the first step. Existing PANEL rows were
  not modified and the correction was not broadened to tolerant legacy hydration or automatic repair.
- Initial nonvisual cause: the Core PANEL editor defaulted a new TABLE module created without existing metrics to an explicit but empty `visualization.config.columns: []`. Core/API execution did not require KPI metrics, and the assigned AppView serializer preserved PANEL config and `configRevision`. The browser follow-up above establishes that this was one defect, but not the only KPI-dependent behavior: Client layout still clips TABLE rows at the new PANEL defaults.
- Correction: the default TABLE module now serializes explicit columns from the selected dataset field list, including related-field virtual IDs when present. No hidden KPI, artificial metric, migration, dependency, offline snapshot contract, or Client runtime fallback was added. Existing saved TABLE columns remain explicit and unchanged.
- Regression/evidence: the new editor regression fails on the old empty-column default and now verifies TABLE-only modules are created with dataset columns. The PostgreSQL PANEL integration now compares the same dataset through TABLE-only and TABLE+KPI configs; TABLE-only returns rows with `metrics: []`, and TABLE+KPI keeps its metric/module behavior. Focused runs passed: `app-view-form.test.tsx` (56 tests), `panels.postgres.test.ts` (9 tests), and earlier unchanged Client PANEL logic (42 tests).
- Local verification used `.env.local` with explicit `DATABASE_URL` confirmed as `opco_dev@127.0.0.1:5432/opco_development`. A temporary local AppView `codex_panel_table_only_20260929` cloned the existing local Personas dataset with one TABLE, four columns, and zero metrics; HTTP validation through Core local returned 6 rows/total 6. The existing TABLE+KPI panel returned the same total with KPI value 6, and page/pageSize pagination returned 2 rows on pages 1 and 2. Empty search returned total 0/hasMore false, which Client renders as the existing empty state. The temporary AppView and access rows were deleted afterward and verified remaining 0.
- Cleanup: the visual run deleted exactly the disposable AppView and its cascading temporary access row,
  verified both counts at zero, stopped Core and Client, closed the exclusive Chrome process, and removed
  its profile and temporary screenshots/harness. No existing PANEL, entity record, production destination,
  migration, dependency, commit, push, or deploy was touched.

## Idempotent PATCH Technical Closure 2026-09-28

- The reviewed base is `5e463cb64f9be4e89ff499f4c2a1bcad2ffde79e` on `main`; all PATCH work remains
  uncommitted in this worktree. The final inventory is nine modified files plus the new
  `api-record-writes.postgres.test.ts` and `entity-record-write-lock.ts`.
- The diff is limited to the optional idempotent PATCH contract, shared record-row locking for legacy
  API/Core Web writers, focused tests, and `EXTERNAL_API`/`STATUS` documentation. CREATE and
  STATE_UPDATE behavior remain unchanged. There are no schema, migration, dependency, configuration,
  credential, local-environment, or generated-artifact changes in the publishable diff.
- Final checks passed with `DATABASE_URL` loaded only from `.env.local`, validated as
  `opco_dev@127.0.0.1:5432/opco_development`, and passed explicitly to every Core command:
  `npx tsc --noEmit`, ESLint, 109 test files/1097 tests (2 files/15 tests skipped by opt-in guards),
  production build, and `git diff --check`.
- The previously approved PostgreSQL integration remains applicable because no functional content
  changed afterward: 7/7 tests used independent real local PostgreSQL connections and controlled lock
  barriers. It was not repeated during this closure. Its synthetic data cleanup remained verified.
- Legacy PATCH remains accepted when both optional fields are omitted and remains non-idempotent
  last-writer-wins after row serialization. Core must be published before the pending Client work.
  The local `.next` output is ignored and is not a production or commit artifact.

## Idempotent RECORDS PATCH 2026-09-28

- Operational Core now accepts `clientRequestId` and `expectedUpdatedAt` together on entity-record
  PATCH. The existing `ApiIdempotencyKey` schema stores the immutable success, conflict, or
  functional validation response; retries resolve that response before checking the current record
  version. The reservation is now the first write in the same transaction as record locking, version
  comparison, values, relations, audit, and response finalization. Unexpected failures roll everything
  back, including the reservation.
- Idempotent PATCH consistently acquires the key before the entity-record row. A uniqueness violation
  leaves its transaction and replay is resolved with a fresh query; no query continues in an aborted
  transaction. Legacy API PATCH and the Core web editor retain their shared row lock/re-read path and
  last-writer-wins behavior. CREATE and STATE_UPDATE were not changed.
- Mock-based focused coverage remains for contract branching, malformed replay data, authorization, and
  validation errors. It is distinct from the PostgreSQL integration evidence below.
- Focused mocked tests passed 58/58; `npx tsc --noEmit`, full ESLint, and `git diff --check` also
  passed. This stage intentionally did not run the full suite or build.
- `api-record-writes.postgres.test.ts` passed 7/7 against explicitly supplied local
  `127.0.0.1:5432/opco_development` as `opco_dev`. Row-lock barriers and recursive
  `pg_blocking_pids` observation confirmed independent transactions were blocked before release; timing
  alone was not used to establish ordering.
- Same key/content: both callers received the identical stored response, with one record mutation, one
  `RECORD_UPDATED` audit and one idempotency row. Commit of the first executor made the waiter replay its
  result. Cancelling the first executor while both requests were blocked rolled its reservation back; the
  equal waiter then inserted the key, completed once, and produced one mutation/audit. Reusing the same
  key concurrently with different content returned `IDEMPOTENCY_KEY_REUSED` and did not apply the second
  payload.
- Distinct keys on the same initial version produced one HTTP 200 and one
  `REMOTE_VERSION_CHANGED` 409, with one mutation/audit and two durable results. The accepted response
  carried a changed `updatedAt`, and that version allowed the next update while the earlier version was
  rejected.
- Discarding the first response and retrying returned the original result with one audit. A later command
  changed the value and version; replaying the first command still returned its historical response,
  preserved the later value, and left the audit count at two. The old version then produced 409 without
  another mutation.
- Concurrent legacy PATCH and Core web update both waited on the shared row lock, completed serially,
  produced two audits and no idempotency rows; the final value matched the writer that completed last,
  confirming the documented legacy last-writer-wins behavior.
- Cancelling the real backend while its audit INSERT was blocked, after the transaction had performed its record writes but
  before commit, left zero reservations, mutations, audits, or version changes. An exact later retry completed successfully with one key, one mutation, and one audit. Thus
  new unexpected failures no longer create abandoned PATCH reservations or persist a partial success.
- Preexisting incomplete PATCH rows are intentionally untouched. Their bounded replay remains 11 waits
  of 50 ms before `409 IDEMPOTENCY_RESULT_UNAVAILABLE`; they still require explicit operational review
  because timestamps alone cannot prove that an executor is gone. Clients without the optional pair gain
  no idempotency retroactively.
- Synthetic ids used the exclusive `records_patch_pg_20260928_*` prefix. Teardown was verified with zero
  remaining organizations, records, audits, and idempotency keys. No existing records, production,
  migrations, seeds, reset, browser, full suite, build, deployment, commit, or push were used. The test
  invokes the real domain functions and Prisma/PostgreSQL transactions, not the HTTP transport; response
  loss is modeled by discarding the returned response. No schema, migration, dependency, Client
  implementation, or configuration changed.

## PANEL Existing TABLE Related Columns 2026-09-22

- A related field enabled in an existing dataset was absent from the TABLE editor's available-column list because that list read only source `transformation.fieldIds`. The dataset draft and saved PANEL contract already retained `relatedFields`; runtime support was unchanged.
- The TABLE editor now uses the dataset's shared field list, so related fields appear when the dataset draft is applied, without selecting them or changing existing column order/format. A synthetic existing-TABLE regression covers selection, serialization, and reopening; focused tests pass. Manual browser verification remains pending. No production AppViews or data changed.

## PANEL Related Fields Release 2026-09-22

- Core moved by fast-forward from `8882cd4d9eabcc7d47c9aeb02c2c53583d2f8c1b` to functional SHA `90dd4b909a7a0d83553cf518ec7488d121d00a1b` before Client. Railway reported `success` for that exact SHA on `web.opco.cl`; subsequent `/api/v1/health` and `/api/v1/ready` returned healthy/ready. No new migration or production AppView, entity, or record change was included. The existing `railway.json` pre-deploy command was unchanged and no migration was run manually.
- Direct one-hop fields from multiple source relations work in RECORDS and LATEST_BY_RELATION for TABLE columns, interactive filters, and metric conditions. A related column does not require the RELATION column to be visible. MANY remains one source row. Existing PANEL configs omit `relatedFields` and retain their behavior. Core lint, typecheck, full Vitest (1086 passed, 8 existing skips), and habitual Turbopack build passed for the functional tree; focused tests also passed after the client-safe helper import adjustment.
- Compatible rollback: revert Client to `8805de170aff78ae191e71e6f94a970c67fc3f89` first, then Core to the SHA above using forward commits/redeploys, never force push or database restore. If related fields have since been configured in production AppViews, remove those selections while new Core is active before rolling Core back; old Core does not understand the new config property.
- Manual production verification of related columns, interactive filters, and offline selection remains pending. A local screenshot confirms only selection of a related Categoria field, not those end-to-end behaviors.

## PANEL Release 2026-09-22

- Core moved by fast-forward from `aae812b97907f5b8e8b9754dcfa16b892404d0ab` to
  `a8e08724d62792e29397ca2d0356070167290abe`, then Client was published. Railway reported
  `success` for the Core service on that exact commit; public `/api/v1/health` returned 200 and
  `/api/v1/ready` returned `ready` after activation. The candidate adds no Prisma migration;
  the existing `railway.json` pre-deploy command was not changed or run manually.
- The same Core tree passed lint, typecheck, full Vitest (1081 passed, 8 skipped), and an escalated
  `npm run build -- --webpack`. The user additionally reported a successful final route summary
  from the habitual `npm run build` in WSL; no exit code was supplied or inferred. Local sandbox
  Turbopack builds remained blocked by an internal port bind. Railway's dashboard build-command
  override, if any, has not been inspected.
- Rollback order for this compatible pair: revert Client code to
  `d6142589656d5282be0c6f62f36019d0da5aafe0` first, then Core to the SHA above. Use normal
  forward commits/redeploys, not force push or database restore. Existing KPI/TABLE modules remain
  compatible; older Client displays composed KPI as unavailable. No production AppViews were edited.
- Manual verification of the new save notice from the bottom of the editor, filter controls,
  offline selection, and KPI presentation remains pending; no manual validation is claimed.

## AppView Editor Save Feedback 2026-09-21

- Editing an experience now returns a server-confirmed action result instead of redirecting with
  a `notice` URL parameter. The editor has one sticky bottom save action, pending/duplicate-submit
  protection, and a viewport-visible success/error notice. PANEL validation still opens the affected
  section; edits made while saving remain unsaved. No AppView data was changed.
- Focused form/action/page tests, typecheck and lint pass. Manual verification from the bottom of
  an open editor remains pending. The local sandbox's Turbopack port restriction did not affect
  the user-reported WSL build or the successful Railway deployment status.

## PANEL Metric Composition 2026-09-21

- KPI modules can select one metric or compose numeric metrics A and B using four fixed operations.
  Core returns a per-module result from one request, including a reason for unavailable results;
  cross-dataset B failures do not prevent the primary dataset response.
- Existing filter editor limitations below are unchanged and are not closed by this work. Publish
  Core before Client, then expose composed configurations only after Client is available. An older
  Client ignores `moduleResults` and shows a composed KPI as unavailable (`-`), while existing KPI
  and TABLE modules retain their previous rendering.
- The earlier build restrictions were resolved for validation in an allowed environment using a
  process-only synthetic `AUTH_SECRET`; the habitual build now passes. No production secret or
  configuration was used.
- Manual checks remain for editor selection/scope copy, rapid filter changes, offline compatible
  snapshots, and old KPI/TABLE rendering. No production configuration was changed.

## PANEL Filters And Grouping Review 2026-09-21

- Metric editor optional filters now read the current draft filter bindings, so a newly linked
  filter is selectable before the PANEL is saved. Existing metric `filterIds` are not auto-filled.
  A focused editor/serialization regression and the full suite pass; manual validation in the
  open browser draft remains pending. The local sandbox's Turbopack port restriction is recorded
  above separately from the user-reported WSL build.
- PANEL filters execute when bound to a dataset; table rows use provided optional filters, while
  metrics use required filters plus their selected optional `filterIds`. Filters run before
  `LATEST_BY_RELATION`; metric conditions run after it. Metrics use the full transformed set.
- The editor now selects datasets and a compatible active field for each binding, exposes the
  required switch, and lists affected TABLE/KPI modules. The schema validates internal option
  values and relation targets across bindings; metric conditions remain fixed filters.
- A pending required selection is rejected before querying the dependent dataset. A secondary
  operand with a pending required selection makes only its composed KPI unavailable.
- Validation: typecheck, lint, full suite (1079 passed, 8 skipped) and habitual Next build passed
  in an allowed environment with a process-only synthetic `AUTH_SECRET`. Manual editor and Client
  checks remain pending. No grouping was added.
- No dynamic metric breakdown by field exists in the strict PANEL contract. Any future breakdown
  needs a post-transformation grouped result and a Client presentation, separate from filters.

## Visibility Investigation 2026-09-21

- Case remains open: the user confirmed `showInClient` stays checked after saving, but the field
  is also absent from a person's full Client detail. The earlier `showInClient=false` explanation
  does not account for this observation. Web list behavior has not been confirmed.
- `/api/v1/contracts/:contractId/entities/:entityTypeId` includes all active fields, independent
  of display flags and field type; `/records/:recordId` returns a value keyed by each active field's
  `key`, using `null` (or `[]` for empty MULTISELECT) when no value is stored. Both routes require
  contract access; there is no field-level permission filter or field-count limit in this path.
- The case-specific gap is whether the field appears in `data.entity.fields` and whether its key
  appears with a nonempty value in `data.record.values` from the corresponding record endpoint.
- In a clean worktree based on `origin/main`, field visibility was traced without touching production
  data. The Web record list uses `EntityField.config.display.showInList` only; `showInClient` is
  serialized for external clients and does not affect Web columns.
- The field editor parses checked and unchecked presentation switches as explicit booleans, and
  persistence keeps `showInClient` separate from `showInList`, including explicit `false` values.
- A `RECORDS` AppView selects the entity through `config.entityTypeId`; it does not select explicit
  visible columns. Explicit field selection applies to REPORT/PANEL-style table configs.
- No name-based special case was found for Personas, Estatus, Estado, or internal record status.
  Dynamic status-like fields are treated as ordinary fields according to their configured type.

## Stabilization Closed

Selective stabilization was published to production at
`62e349089ff5faadc39fef74282b4b60387800a6`. It includes the AppView editor client/server boundary
and narrow invalid-session recovery. Production health and database readiness returned `200`, and
the deployed session-recovery behavior was identified through its public invalid-cookie response.

The user completed the remaining production read/navigation checks:

- An existing Core AppView editor opens correctly.
- A Client RECORDS experience loads and supports search.
- Client Attendance shows the list and counter for the selected date.

This closes the stabilization incident. The local environment remains separated on its preserved
local branches and private configuration. ENV-024, local destinations, PostgreSQL development
scripts, seeds, credentials, and development-only guards were not published.

The lack of an automated browser OPFS/WASM concurrency test remains a Client coverage limitation;
it is not evidence of an open production incident. Existing unit/integration checks and the user's
production confirmation remain distinct forms of evidence.

## Unrelated Pending Work

- Add day-based contract activity navigation only when that product scope is approved.
- Finish migrating remaining Web screens that predate the shared visual language.
- Confirm historical retained RECORDS errors on the affected user's device.
- Complete authenticated visual validation for protected Web listings/details beyond the editor
  confirmed during this stabilization.

Operational staging, backup, restore, and deployment hardening remain tracked in
[`OPERATIONS.md`](OPERATIONS.md) and are not started by this closure.

## Horarios genéricos: integración local posterior al puente — 2026-10-25

Catálogo/editor, revisiones inmutables, política compartida, aplicación transaccional y transporte
para preparación offline implementados localmente; producción sigue sin horarios. Detalle y dos
migraciones locales nuevas en STATE_UPDATE; 23 anteriores intactas, ningún backfill. 149 pruebas
focalizadas PASS, incluidas integraciones PostgreSQL reales y controles Attendance/sin horario.
Editor Next y API/Auth reales comprobados con Chrome/OPFS; un reporte, ACK de edición en la misma
fila, outbox vacío y lectura offline tras cierre. Sin suite completa ni build de cierre.

Inventario/parches/hashes y límites en el respaldo externo
`/home/dannysilver/dev2026/backups/schedule-catalog-local-integration/2026-10-25/`.
Pendientes ajenos y puente preservados; no commit/push/deploy ni cambios productivos.
Publicación/activación bloqueadas hasta excluir runtimes antiguos capaces de alterar intenciones
nuevas; no se declara solucionada esa coexistencia. V11 pausado; auditoría general abierta.

## Horarios — cierre técnico local — 2026-10-26

Core16 archivos/46 hunks; Client18/92, puente y evaluación consolidados sin cambiar código. Builds
finales habituales PASS; reutilizados149/393 PASS y13 pruebas de compatibilidad por igualdad de hashes.
No nuevas suites/navegador; typecheck/lint/diff/reconstrucción acreditados. Horarios siguen desactivados.
Bloqueo de publicación: falta respaldo productivo actualizado; la copia lógica19-10 verificada no cubre
cambios posteriores. No acceder/respaldar producción en este cierre. Orden Core+migraciones→verificar
→Client; activación posterior exige adopción comprobada de runtime compatible y resolver pendientes
sin horario del destino. Rollback sólo compatible después de activar. Detalle en STATE_UPDATE y
`backups/schedule-technical-close/2026-10-26/`. Sin nuevos cambios funcionales/producción/commit/push/
deploy; pendientes y respaldos previos intactos, V11 pausado, lectura de códigos no iniciada.

## Local configurable code-reader search — 2026-10-27

Optional codeSearch.fieldId now survives the editor/FormData/parser, validation, persistence and API
projection for Attendance/STATE_UPDATE. Active searchable single TEXT/TEXTAREA source field; no new
schema or default. GET searchFieldId must match it and is echoed with descriptor; manual global and
all writes remain unchanged. Current/latest filter the same field. No RUT/tenant-specific rules.
205 affected tests reused/executed;1 read-only PostgreSQL-local predicate/Prisma-pattern test passed.
Typecheck/affected lint/diff-check on isolated content; no full suite/build or production. Client197
focused tests, real Chromium/OPFS with synthetic API/camera; no combined real Core/browser or physical
Safari/credential proof. Core→Client before optional configuration; no activation authorized here.
Details: STATE_UPDATE/EXTERNAL_API; durable inventory/patches/checks in
backups/code-reader-field-search/2026-10-27. All prior pending work preserved; V11 remains paused.


## Comparación de búsqueda v1 — implementación local, 2026-10-28

Config/editor EntityField y metadata de AppViews, Attendance/STATE_UPDATE global + dirigida y latest/
compuesto antes de count/paginación; descriptor efectivo versionado y caché Client. Sin mutar registros
ni displayName al cambiar sólo la regla; sin cambio de escrituras. Detalle en STATE_UPDATE/EXTERNAL_API.
394 pruebas Core +5 PostgreSQL locales,213 Client focalizadas, typecheck/lint afectados aprobados.
Unicode17 C/S compartido, SQLite reabierto y conteos/páginas contrastados; coste medido sólo localmente.
Sin suites completas/build/navegador repetidos. Orden futuro Core → Client; mantener reglas desactivadas
hasta actualizar/preparar lectores. Core anterior no confirma la comparación y Client rechaza; rollback
anterior tras activar pierde capacidad offline. RECORDS/RELATION/REPORT/PANEL quedan para otra etapa.
Respaldo reconstruible: backups/workflow-search-comparison/2026-10-28/. Sin producción ni migraciones,
commit/push/deploy. Pendientes preservados; V11 pausado.


### Cierre comparación genérica v1 — 2026-10-28

LISTO para siguiente etapa autorizada, sin publicar/activar. Reconstrucción exacta: Core23 archivos/59
hunks y Client17/53. Builds habituales PASS automatizados: Core Turbopack59.458s y Client Metro47.168s,
código0, variables ficticias para Core y sin .env/productivo. Artefacto local API https://web.opco.cl,
index/sw con entry-058409be1645b5952e8f472a5a840863.js, epoch2 y lector JS/WASM local precacheado íntegros.
394 Core/213 Client/5 PostgreSQL/typecheck/lint reutilizados por hashes;6 comprobaciones complementarias
con motores/adaptadores reales y Prisma/fetch sintéticos. Sin suites completas ni navegador/cámara.
Core → Client con reglas desactivadas; activación pendiente de runtimes/metadata compatibles. Rollback
Core anterior con Client nuevo impide búsquedas aunque no haya reglas; coordinar retirada de runtime.
Lectores antiguos offline no conocen reglas: no basta actualizar service worker. Sin pérdida ni cambios
de outbox. Attendance/STATE_UPDATE solamente; RECORDS/RELATION/REPORT/PANEL continúan pendientes.
Inventario/parches/checks/tiempos: backups/workflow-search-comparison-close/2026-10-28/.402 exclusiones,
prefijos documentales y demás pendientes preservados. Sin migración/commit/push/deploy; V11 pausado.


## subjectPresentation — candidato local — 2026-10-28

Core/editor + Client permiten título y secundarios por IDs ordenados del origen en Attendance y
STATE_UPDATE; enriquecimiento autorizado por lote, caché visual scoped en Client y fallback explícito.
No modifica displayName, campos globales, búsqueda, registros ni payloads/intenciones existentes.
257 pruebas focalizadas y 2 PostgreSQL locales aprobadas; typecheck/lint afectados registrados.
Componente editor Chromium aislado y renderers Client con API sintética, sin acreditación Safari físico
ni Core+navegador integrados. Documentación: STATE_UPDATE y EXTERNAL_API. Respaldo verificable:
backups/subject-presentation/2026-10-28/. Publicación futura Core → Client, sin activar ahora; no usar
editor anterior para guardar la nueva clave tras rollback. Sin esquema/dependencias/migración/producción,
commit, push o deploy. Pendientes previos preservados; V11 pausado.


## subjectPresentation — cierre local sobre current por lotes, SIN PUBLICAR — 2026-10-29

Reconstruido sobre Core293d591 y Client6fdff90, conservando confirmación/borradores Attendance,
optimización de Inicio y current por lotes. Ajuste acotado:el lector Core por lotes agrega la misma
proyección visual que el individual. PostgreSQL RED→GREEN;86regresiones Core+2PostgreSQL locales,
135casos Client únicos+4compatibilidad, SQLite con reapertura individual/batch y conflictos intactos.
Typecheck/lint afectados y builds habituales PASS; artefacto local API pública,epoch2,index/sw y
lector precacheado verificados. Editor/componentes visuales sin cambios reutilizan evidencia28-10;
sin suites completas,navegador,cámara,OPFS/Safari nuevos ni acceso productivo. Los4fallos preexistentes
de comparación siguen documentados. Detalle y límites en STATE_UPDATE,cierre de convivencia29-10.
Core→Client; configurar después con autorización. Rollback pierde enriquecimiento; no editar una
AppView configurada con editor antiguo. Sin migraciones,namespace o payloads nuevos.
Inventario/parches/checks verificables:backups/subject-presentation-close/2026-10-29/.
402exclusiones y pendientes ajenos preservados. Continúan separados la interrupción11/13 sin causa
y la preparación de todas las experiencias al volver a Inicio. Sin publicación/activación. V11 pausado.


## Cardinalidad RELATION — candidato local 05-11-2026

Editor y Core exigen ONE=false/MANY=true en nuevas definiciones; revisiones históricas son explícitas. Reducción a ONE protegida contra múltiples vínculos y escritores concurrentes, con permisos e idempotencia intactos. Client usa kind, conserva arrays históricos y pendientes, y muestra límites de configuración sin elegir relaciones automáticamente. Sin reparaciones ni configuración productiva. Core→Client; revisión productiva y cualquier reducción quedan separadas. Evidencia, compatibilidad y límites: STATE_UPDATE y backups/relation-cardinality-fix/2026-11-05/REVIEW.md. V11 pausado; 402 exclusiones y pendientes conservados.


### Restauración Attendance / ONE histórico — candidato local 06-11-2026

Corrección incremental sobre relation-cardinality-fix: interpretación de arreglos unitarios por metadata, ID/etiqueta conservados y revisión explícita para valores incompatibles. No se regularizaron los diez campos ni se reescribió outbox; MANY, SELECT, guardas y comandos existentes conservados. Evidencia/parches combinados y límites: backups/attendance-relation-context-restoration/2026-11-06/REVIEW.md. Ver STATE_UPDATE, Restauración. Publicación/activación no autorizadas en esta ejecución; respaldo operativo actualizado pendiente. 402 exclusiones, pendientes ajenos y V11 preservados.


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


## 13-11-2026 — Negociación Core de manifiesto en sombra, local

[Contrato y límites](OFFLINE_MANIFEST_NEGOTIATION.md): negociación optativa v2 autenticada, nonce y
versiones explícitas, comparación de scope/revisión/epoch/definiciones en el snapshot existente.
V1 conserva JSON y hashes; rechazos de autenticación llevan no-store. Sin Client, escritores ni
migraciones nuevas. Compatibilidad no acredita cobertura local ni almacenamiento físico y todas
las banderas de omisión siguen false. El gate Client por runtime y la activación siguen pendientes.
Sin producción, commit, push ni deploy; índices habituales, exclusiones y pendientes preservados.


## Calendario operativo opcional — local 2026-11-19

Definición Attendance opcional, DATE automático/manual, franjas SELECT sin sustitución y
PANEL vinculado: [OPERATIONAL_CALENDAR.md](./OPERATIONAL_CALENDAR.md). Transporte único
eventOccurredAt y ruta versionada; pendientes conservados. Sin migración, publicación ni
configuración productiva. Activación captureTime sigue pendiente.

## Transición local de campo TEXT a INTEGER (sin activar)

Implementación opt-in por IDs, validación de metadata bajo el fence existente, trazabilidad de traducción y conflictos explícitos. Conserva valores/auditoría y comandos originales. Importación protegida por definición y versión; rollback mantiene TEXT opcional y puente. Contrato y límites: `docs/INTEGER_FIELD_REPLACEMENT.md`. No publicado ni configurado en producción; no se modifican PANEL, Client ni sus módulos exportables.


Catálogo Attendance, continuación local 13/12/2026: fuentes publicadas históricas recuperadas y readiness atómico integrado; Chromium inicial/unchanged pasan, delta compartido entre AppViews bloqueado por CATALOG_BASE_CHANGED. No KPI ni publicación. Ver [ATTENDANCE_CATALOG_DELTA.md](ATTENDANCE_CATALOG_DELTA.md).

Catálogo compartido entre AppViews: corrección local 13/12/2026 con revisión canónica de la colección y acreditación por vista, aplicación única transaccional y protección de full obsoleto. Regresiones secuenciales/concurrentes y control Chromium del delta aprobados; control adicional offline del arnés bloqueado, sin KPI. Ver ATTENDANCE_CATALOG_DELTA.md y runs/shared-catalog-20261213/REPORT.md del laboratorio.


## Cierre local de las correcciones — 13/12/2026
Regresiones nuevas: Client 34 PASS; Core 12 + 2 lifecycle + 8 shared PASS. Suites: Client 3144 PASS/100 omitidas; Core 1533 PASS/266 omitidas; typecheck, lint y build pasan. Los fallos previos se conservan. Build nuevo bc4981be87d7f6cb8ec108522894b6d2d28fe42427020c2abbc94bfa1e98b1a2.
Controles Chromium/OPFS: 1–4 PASS; 5 búsqueda offline previa al cierre PASS, reapertura FAILED por Observation 20000ms; 6 final pendiente. El recibo físico preliminar sí pasó, pero no sustituye el control final. No hay validación integral ni KPI. PostgreSQL, Core, proxy y Chromium propios quedaron apagados. La captura al vencer el plazo muestra sesión/conectividad offline correctas: no demuestra que las comprobaciones restantes hayan pasado ni identifica la causa. Evidencia: runs/catalog-review-fixes-20261213/REPORT.md.
Coste sintético sin poda: 10000 personas modificadas, 40000 filas históricas, 100 páginas de 100. La selección actual vuelve a obtener los 10000 IDs por página (1000000 IDs acumulados, 40000100 bytes de arrays JSON, no bytes de red PostgreSQL). p50/p95 de selección+materialización SQL: 16,52/19,89 ms por página. Es una única ejecución ordenada; excluye autorización, HTTP, SQLite y pintura y no acredita capacidad ilimitada. No se implementa retención ni poda sin política aprobada.


## Nota final vigente — catálogo Attendance — 13/12/2026

Esta nota supera, para el estado actual de validación del catálogo, los handoffs y cierres anteriores que dicen «en validación», «control 5 FAILED» o «control 6 pendiente». Se conservan íntegros como evidencia histórica; no se convierten retroactivamente en PASS.

Los seis controles funcionales tienen PASS para el mismo build de manifiesto SHA-256 **bc4981be87d7f6cb8ec108522894b6d2d28fe42427020c2abbc94bfa1e98b1a2**, en ejecuciones distintas, con código/build sin cambios:

| Control | Evidencia PASS |
|---|---|
| 1. Full inicial e identidad directa | [Resultado](../../runs/catalog-review-fixes-20261213/evidence/control-01-result.json) |
| 2. Sesión nueva unchanged y reutilización cálida | [Resultado](../../runs/catalog-review-fixes-20261213/evidence/scenario-02-result.json) |
| 3. Alta/modificación/baja y AppViews compartidas | [Resultado](../../runs/catalog-review-fixes-20261213/evidence/control-03-result.json) |
| 4. Interrupción, copia anterior y recuperación | [Resultado](../../runs/catalog-review-fixes-20261213/evidence/control-04-result.json) |
| 5. Offline, cierre/reapertura OPFS y reconexión | [Resultado](../../runs/catalog-reopen-ready-20261213/evidence/control-05-result.json) |
| 6. UI → SQLite → recibo/ACK → Core | [Resultado](../../runs/catalog-control06-provenance-20261213/evidence/control-06-result.json) |

El control 6 usa la captura HTTP histórica verificada por SHA-256 y clientRequestId exacto; no repite el POST ni debilita identidad. Su FAILED anterior se conserva. La reapertura cubre datos persistidos con outbox vacío, no replay de una nueva intención pendiente; la interrupción Chromium es full y no acredita delta multipágina interrumpido en navegador.

El KPI anterior fue no confirmatorio, usó otro build (8ea6bcf9…) y **no demuestra reducción del tiempo entre retiros ni rendimiento de este build**. No se ejecutó un nuevo KPI. Historial sin poda: cada página del delta vuelve a seleccionar todos los IDs cambiados; no se afirma capacidad ilimitada.

Las bases b9e092f9… /7d457546… son últimas publicaciones archivadas verificadas, no una afirmación de despliegue vigente. El cierre documental no integra ni publica: las ramas destino y el orden compatible Core/migraciones antes del Client se detallan en el [paquete actualizado](../../integration-review-handoff-20261213/REVIEW.md).
