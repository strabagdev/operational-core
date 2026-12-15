# OPCO Excel contract — permanent round-trip rule

## Architectural invariant

Every successful OPCO Excel export must be accepted for reimport after editing its editable
cells, provided its entity structure, record versions and authorization remain compatible.
This applies to every entity and `EntityNature`; there are no entity-name or workflow-instance
exceptions. Authentication, domain writer policy, active options, validation, uniqueness,
relation targets and cardinality remain authoritative. All writes are atomic.

`src/lib/excel-round-trip.ts` owns the shared field policy, compatibility definition, reserved
headers, signed metadata and original-record fingerprint. Export, template, preview and confirm
use that definition through `getEntityImportContext`; there are no independent export/import
allowlists. `EXCEL_FIELD_BEHAVIOR` assigns each field explicit access and a paired export/import codec.
It is an exhaustive `Record<EntityFieldType, ...>`: adding a Prisma
field type without a policy fails TypeScript. A new field type must also define its serialization,
parsing, preservation and automated round-trip tests before release. New codecs must implement
both exhaustive serializer/parser switches; missing cases fail TypeScript.

## Fields and access

Editable codecs cover TEXT, TEXTAREA, EMAIL, PHONE, URL, INTEGER, DECIMAL, MONEY, BOOLEAN, DATE,
DATETIME, TIME, SELECT, MULTISELECT and RELATION. FILE and IMAGE are exported as read-only JSON
references; Excel does not upload or replace binary contents.

The shared classifier treats these as read-only, regardless of an EDITABLE hint:

- capture-time fields identified by the server-side workflow registry, including inactive views;
- retired TEXT sources referenced by the existing `integerReplacement` configuration;
- `config.readOnly = true` or `config.calculated = true`;
- `config.excel.access = READ_ONLY` or `CALCULATED`;
- field types classified as READ_ONLY in the exhaustive registry.

`config.excel.access = EDITABLE` is allowed only when none of those protections applies.
Unknown access modes fail explicitly. CALCULATED declares how Excel treats an existing value;
it does not introduce a calculation engine or make Excel formulas executable. New computed or
managed-value providers must register their semantics here, never in an entity-specific exporter.
These access flags govern Excel; this change does not add editors or change other writer APIs.

Exports include all active fields. Templates retain only editable fields. Optional read-only
columns are recognized on import but their cells are not parsed, validated as user input or
written. Editing, emptying or inserting a formula in such a cell preserves the stored value,
its EAV row id and its audit history. Generic creation into capture-time destinations continues
to require the compatible workflow; Excel cannot manufacture capture timestamps.

## Workbook, identifiers and versions

Exports contain a visible sheet with `__record_id`, `__record_updated_at`, then fields in canonical
`sortOrder`, `createdAt`, `id` order. Automatic DATETIME values retain main's contract-zone
presentation and a note containing the original UTC instant; editable DATETIME cells use UTC ISO.
The record-id cell carries its original identity note. Do not change technical columns or notes.
The reserved metadata sheet name cannot collide with an entity's visible worksheet name.

A very-hidden `__opco_round_trip` worksheet contains a version-1 manifest: contract/entity scope,
field ids/names/types/semantics/access, original record ids/versions, displayed cell baselines and
a SHA-256 fingerprint of original EAV values and relation ids. HMAC-SHA256 with the existing
`AUTH_SECRET` signs the complete JSON manifest, with a dedicated domain prefix. New files store
that JSON as ASCII base64 in 30,000-character chunks (`opco-json-base64-v1`); the reader also
accepts the original raw-JSON version-1 envelope. Base64 avoids Unicode/OOXML reinterpretation
inside the signed payload. XML preprocessing uses numeric references for supplementary characters
before ExcelJS parsing; visible text uses ST_Xstring escaping for literal `_xHHHH_` sequences. No key is exported. Metadata is not encrypted: handle the
workbook as an ordinary authorized export of business data.

Signatures, scope, identity notes and versions are checked before persistence. Modified metadata,
foreign records, missing ids on original rows, duplicate ids and unknown ids fail explicitly.
Rotating AUTH_SECRET invalidates old signatures; obtain a fresh export. Renaming/sorting records
as complete rows preserves their identities. New rows with blank id/version and no original
identity note may be added and sorted anywhere among exported rows. Creation is identified by
that state, never by physical row position. Clearing an existing exported id leaves its version
or identity note and is rejected. If an OPCO identity note remains but its signed sheet is missing,
the import fails rather than silently downgrading the file to the legacy protocol.

A version is required for actual updates. Versioned main workbooks without a manifest remain
accepted, including optional automatic/retired-source columns. Legacy unversioned workbooks can
still create records and make true no-op updates, but changed existing rows must be re-exported
with a version; an unknown stale baseline is never silently overwritten. Traditional templates
without technical columns retain their creation flow and normal required/default validation.

## Diff and persistence

For a signed export, compare current editable cells with their signed displayed baselines.
Unedited cells are preserved by stored identity rather than reparsed from labels. This retains
historic/inactive option values, whitespace, null versus false/zero, decimal precision and exact
relation ids even when target display names repeat or contain delimiters.

Validate edited fields with the existing field and relation validators, merge them with unchanged
stored values for final-batch uniqueness checks, and compare canonical values. Equivalent decimal
representations or equivalent ISO instants produce no write. Relation comparison uses sets of ids,
not the ordering or text of display labels. Preserve the existing displayName when its primary
value has not changed. An excluded primary is never recalculated from an arbitrary editable field.

A no-op does not delete/recreate EAV values or relations, bump updatedAt, change displayName, create
records or write audit events. An edit replaces only actually changed EAV fields and changed relation
sets, advances the record version and audits the actual scalar/relation changes. Untouched fields,
including inactive historical fields, keep their original database ids and values. Creation remains
batched; confirmation is all-or-nothing, and unknown ids never fall back to creation.

## Preview counters and confirmation

The Web preview displays five record counters, using the same `compareImportRow` canonical
scalar/relation delta as `buildImportPersistencePlan`, never counting every ID as an update:

- **Registros leídos**: data rows parsed (excluding header and blank rows).
- **Nuevos**: valid rows without an existing identity.
- **Actualizaciones reales**: valid existing rows with at least one persisted scalar/relation difference.
- **Sin cambios**: valid existing rows with no persisted difference, including equivalent decimal,
  datetime or relation ordering and ignored automatic/calculated/read-only edits.
- **Errores**: distinct invalid rows, regardless of how many field errors each row contains.

For row-level validation, `rowsRead = createRows + updateRows + unchangedRows + errorRows`.
The first three categories exclude invalid rows. For a mixed file with errors these describe the
valid proposal only: the entire confirmation remains blocked and persists nothing until the file
is corrected. Structural/file errors continue to show a diagnostic, not invented row counts.
`changeCount` remains an internal field-difference diagnostic; it is not the count of updated records.

A valid file with zero creates/updates displays **No hay cambios que importar.** and disables
confirmation. Choosing a different file invalidates the summary and requires validation again;
file selection is disabled while a request is pending. The existing five-card layout is retained.
The confirmation backend remains safely idempotent for older/direct clients sending a no-op.
Preview is advisory: confirmation recomputes against current data, versions, permissions and
policies inside the existing transaction; it never trusts preview counters to authorize writes.

## Concurrency and validation

Confirmation uses one serializable transaction. It takes the shared entity metadata fence
exclusively, rechecks entity definitions/options after the fence, locks existing records in stable
id order in one batched SELECT FOR UPDATE and reads current EAV/relation state. Deletions
are grouped by edited field so there is no record/field cross-product or per-row delete loop.
The transaction has a bounded 30-second timeout and 5-second acquisition budget. Version and signed original fingerprint must match;
the fingerprint also detects value-only writers that fail to advance updatedAt. Only then are
uniqueness, relations, writer policy, automatic capture and integer-replacement guards confirmed
and the delta persisted. Constraint/serialization failures roll back the batch, with a message to
revalidate; writes are not automatically retried. Preview never reserves a record version.

Only changed unique fields participate as edits, but their final ownership is checked against the
entire batch/current entity. Relation edits resolve active, contract-scoped target records by exact
displayName; missing/ambiguous targets fail. Unchanged signed relations retain their exact stored
ids, so a repeated label never selects a different target. No related records are auto-created.

## Structure compatibility and diagnostics

Signed field ids are the schema identity. Renaming fields, changing display order, changing option
labels and adding optional fields are compatible: old cells map to current field ids and absent
new optional values are preserved. A newly managed/read-only field becomes non-writable. A field
that was read-only in the original workbook cannot become writable through that workbook.

Deleted/deactivated fields, changed field types or relation target/cardinality/multiplicity, and
new required editable fields are incompatible and identify the affected/missing column. Re-export
before editing under the new structure. Edits are always validated against current rules/options.

Legacy worksheets still use exact visible names and canonical editable-column order. Automatic
columns can appear between editable columns without shifting typed parsing. Blank, unknown,
duplicate or reserved/ambiguous field names are rejected; errors name missing/extra/duplicate
headers or explain expected order. Header diagnostics are shared by preview and confirmation.

## Cell formats

- CRLF/CR are displayed canonically as LF; signed baseline comparisons treat those line endings as equivalent,
  retaining the original stored bytes when no content was edited.
- Empty edited cells clear optional values; required edits remain invalid. Defaults apply only to creation.
- INTEGER uses signed int4 values; DECIMAL/MONEY use decimal text, never floating-point conversion on export.
  Edited/created decimals must fit PostgreSQL DECIMAL(20,6): at most 14 integer and 6 fractional digits.
  Values requiring rounding or overflow are rejected before writing.
- BOOLEAN accepts Verdadero/Falso, true/false, Sí/No and 1/0; null and false remain distinct.
- DATE uses YYYY-MM-DD calendar dates, without timezone conversion.
- DATETIME uses ISO instants, retaining milliseconds; equivalent explicit offsets do not change the value.
- TIME uses HH:mm; edited Excel date/time cells or day fractions normalize to that form.
- SELECT uses active exact labels for edits and rejects ambiguous option labels.
- MULTISELECT uses semicolon-separated labels; RELATION uses target display names separated by ` | `.
  When labels contain their delimiter, export uses a reversible JSON string array; import accepts both forms.
- Formulas are never executed. Editable formula cells require a cached supported result; read-only cells are ignored.
- Completely empty rows are ignored. Partial rows are validated. No uploaded workbook is stored permanently.

## Limits and operation

The same safety envelope applies in both directions: `.xlsx`, at most 5 MB and 5,000 data rows.
The portable text envelope allows 32,767 UTF-16 code units per cell, at most 16,300 per
paragraph, and no nonportable C0/DEL controls (TAB/LF/CR are allowed). LibreOffice 24.2.7
was observed inserting line breaks in a longer paragraph during open/save. These values now
fail explicitly before export or editable import, rather than being truncated or silently rewritten.
This is an additional compatibility restriction versus main and the initial local implementation;
existing records outside it remain untouched but require shorter paragraphs/portable data to export.
Exports beyond the file/row envelope fail with a request to filter/export in compatible batches instead of emitting a
successful but non-reimportable artifact. This deliberately aligns the formerly unlimited export
with the existing import envelope. Server Actions keep the existing 6 MiB request body limit.
Database unavailability/timeouts still cause a recoverable failure with no partial import.

Large workbooks remain synchronous and can hit the bounded transaction time budget, particularly
with more fields than the 5,000-row benchmark. They roll back rather than partially importing. Signed manifests add
workbook size and rely on applications preserving hidden sheets/notes. Avoid stripping them with
third-party converters. Without a valid original manifest, historical ambiguous labels cannot be
resolved by guessing; obtain a fresh export.

## Integration with main

Controlled integration uses an independent worktree based on updated origin/main
`55d80260dd955d297dd99fc39825234978fcadcb`. Only Excel contract, import/export, narrow write-lock,
UI feedback, tests and documentation changes are included. Main's schema, migrations, integer
replacement service, configurable record ordering, PDF/PANEL exports, external API and attendance
catalog delta remain intact. The exporter passes `recordListConfig` to main's shared sorter.
Main's PostgreSQL ordering and integer replacement regression suites run unchanged against the
integrated result. See [integration evidence](EXCEL_ROUND_TRIP_INTEGRATION.md) and the
[native Excel acceptance protocol](EXCEL_ACCEPTANCE.md).

## Permanent automated coverage

- `excel-round-trip.test.ts`: exhaustive Prisma policies, managed/calculated/read-only modes,
  retired sources, reserved/ambiguous names and signed Unicode-safe metadata.
- `entity-import.test.ts`: templates, worksheet selection, diagnostics, limits, dates/time and
  ordinary type/option/relation/identity/uniqueness validation, plus persistence planning.
- `entity-import-persistence.test.ts`: actual ExcelJS export/reopen/edit/import, mixed field types,
  no-op writes/audit/version assertions, individual-field deltas, equivalent decimals/instants,
  read-only formulas, timezone display/UTC preservation, appended creates, shared preview/confirm,
  stale versions/fingerprints, identity tampering, schema changes and no accidental creation.
- `integer-field-replacement.test.ts`: main's archived-text/canonical-integer compatibility and guards.
- `excel-round-trip.postgres.test.ts`: actual EAV ids/versions/audit preservation, narrow updates,
  re-export no-op, value-only conflicts, competing imports, atomic duplicate rejection and inactive
  archived integer sources. Opt-in `EXCEL_ROUND_TRIP_PG=1`; it refuses any database except
  `127.0.0.1:55437/opco_excel_round_trip`, uses prefixed synthetic fixtures and verifies cleanup.

These tests do not use production data or Playwright. Spreadsheet application UI fidelity and
unrelated skipped integration suites are not implied by ExcelJS/PostgreSQL coverage.

## Verification and acceptance

The pre-integration diagnosis and independent audit are retained as historical evidence in
[EXCEL_ROUND_TRIP_AUDIT.md](EXCEL_ROUND_TRIP_AUDIT.md). Current main integration, exact changed-file
inventory, full check results, PostgreSQL/LibreOffice coverage and residual risks are recorded in
[EXCEL_ROUND_TRIP_INTEGRATION.md](EXCEL_ROUND_TRIP_INTEGRATION.md). Those results supersede historical
counts and earlier missing-main/build limitations.

The opt-in office suite uses `EXCEL_ROUND_TRIP_PG=1 EXCEL_ROUND_TRIP_LO=1`, a guarded disposable
PostgreSQL database, Python UNO and LibreOffice. `scripts/test-excel-libreoffice.py` opens only
synthetic workbooks, disables document macros and external-link updates and closes its own process
and profile. The [native Excel acceptance kit](EXCEL_ACCEPTANCE.md) supplies six fictitious files,
a deterministic baseline verifier and explicit expected outcomes. LibreOffice is exercised
natively; Microsoft Excel native acceptance subsequently passed (16.0 build 20625); see [native evidence](EXCEL_NATIVE_ACCEPTANCE.md).
