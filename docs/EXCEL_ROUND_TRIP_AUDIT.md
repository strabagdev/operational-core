> Historical audit of the preserved original workspace, before controlled integration. Its main-integration limitations are superseded by [the integrated result](EXCEL_ROUND_TRIP_INTEGRATION.md). Native Microsoft Excel acceptance subsequently passed; see [native evidence](EXCEL_NATIVE_ACCEPTANCE.md).

# Excel Round-Trip final audit — 2026-12-14

## Verdict and scope

**Not yet certified for general production release.** The corrected server path and the portable
workbook profile have actual PostgreSQL and native LibreOffice coverage. Microsoft Excel native
acceptance and validation on the final combined main/release branch remain prerequisites. This is
not a claim that every arbitrary XLSX/client/legacy writer combination is safe or supported.

The audit used fresh adverse regressions against the prior local implementation, read-only
inspection of current GitHub main, real OOXML files and a disposable PostgreSQL database. Local
changes were preserved; no reset, merge, commit, push, publication or production data operation
was performed. LibreOffice was unpacked under `/tmp`, without installing system packages.

## Reproduced findings and corrections

| ID | Severity | Before correction: evidence | Correction / outcome |
| --- | --- | --- | --- |
| A1 | High | Actual DECIMAL and MONEY imports accepted `1.1234567`; PostgreSQL DECIMAL(20,6) rounded it. Both new rejection tests initially failed. | Validate 14 integer/6 fractional digits before writes. Overscale/overflow is rejected atomically; no rounding is accepted. |
| A2 | High | Long Unicode metadata changed U+D83C into U+FFFD in the ExcelJS/OOXML pipeline before LibreOffice. Instrumentation found the same altered metadata/signature before and after Calc: blaming Calc for a changed signature was incorrect. | New manifests use ASCII base64 with the same JSON HMAC. Supplementary XML characters are normalized to numeric references before ExcelJS loading. ST_Xstring escaping preserves Unicode and literal `_xHHHH_` visible text. Original raw version-1 envelopes remain readable. |
| A3 | High | Removing the signed sheet from a new export allowed legacy fallback; an EAV-only concurrent change with unchanged parent timestamp was then overwritten. A new actual PostgreSQL regression initially resolved successfully instead of rejecting. | An OPCO identity note with missing signed metadata fails closed. Retained version/identity note with a cleared id is also an error. The regression now preserves concurrent values and writes no audit. |
| A4 | Medium | The advertised 5,000-row edit failed with P2028/closed transaction. Original per-record locks/deletes and the implicit 5-second transaction budget were insufficient. | One ordered record-lock query, field-grouped deletions and a 30-second transaction deadline. Actual 5,000-row unchanged/edited imports complete, retaining row count and expected audit count. Failures still roll back; no automatic write retry. |
| A5 | Medium | In real Calc, adding a new blank-id row and sorting it to row 2 failed with `falta __record_id`: creation was tied to physical position. | Determine creation by blank id/version and absence of an original identity note, rather than row number. Real ascending-sort assertions and persisted row counts now pass. |
| A6 | Medium | Actual Calc open/save inserted line breaks in a single long paragraph, creating an unintended text write/audit with no deliberate edit. Nonportable controls can likewise change transport semantics. | Portable export/import text bounds: 32,767 code units per cell, 16,300 per paragraph, no nonportable C0/DEL controls. Reject affected values explicitly, without modifying them. CRLF/LF display normalization preserves original stored bytes on no-op. This restricts exportability of some pre-existing values; it does not clean them automatically. |
| A7 | Medium, environment | Default Turbopack failed binding its CSS worker port (`Operation not permitted`). | Supported Webpack alternative completes a full production build. Added `npm run build:webpack`; the existing `npm run build -- --webpack` also works. No application assets/checks were removed. |

A single failed test was also traced to constructing a legacy fixture with ExcelJS row splicing,
which left the base64 marker behind. The fixture now builds the original raw envelope on a fresh
sheet; this was a test-fixture defect, not a production legacy-reader defect.

## Effective coverage of the requested concerns

| Concern | Evidence / practical limit |
| --- | --- |
| All entities/types | Exhaustive Prisma registry for all 17 types, entity-independent code, varied ExcelJS combinations, native Calc mixed-type save with decimals, false/empty, calendar/instant/time, Unicode, historical options, ambiguous relation labels and FILE/IMAGE references. Entity names/nature do not choose behavior. Portable text constraints apply. |
| Signed metadata after office save | Native LibreOffice 24.2.7.2, `420(Build:2)`, saves and reimports intact base64 chunks/HMAC. Original raw-envelope regression passes. Microsoft Excel native was not available: there were no connected document sessions; it was not simulated or certified. |
| Sort/filter/paste | Actual Calc operations via UNO, not merely reordered JavaScript arrays. Tests assert ascending business-column order, hidden filtered rows, copied editable values, a newly created row sorted among originals, and the resulting IDs/versions/audits. Hidden filtered rows are still imported. Native OS clipboard/Excel GUI combinations remain untested. |
| Concurrent overwrite | PostgreSQL tests reject timestamp conflicts and EAV-only fingerprint changes, allow only one of two imports of the same signed version, and allow only one of two competing traditional-template creates of one unique value. Preview/confirmation race is also covered. This is not a guarantee about privileged SQL outside the writer/versioning contract. |
| Automatic/managed/relations/identity | No-op and editable-field changes preserve managed EAV ids/values, relationship sets and original record identities. Signed original notes reject ordinary id tampering. Relations with repeated labels stay bound by stored ids when untouched; ambiguous edits fail. Clearing an id never becomes an accidental update-to-create fallback. |
| No-op writes/audit | Actual DB comparisons include EAV ids, parent versions and audit counts. There is no business DML for a no-op; transactional SELECT locks still occur. Equivalent decimals/ISO offsets and CRLF/LF display normalization do not cause updates. |
| Main compatibility | Main has the same 17 field types and 5 MiB/5,000-row input limits. Its versioned integer-replacement workbooks, retired sources and automatic timezone display are retained. Versions are now general rather than conditional. This is not a whole-branch feature-parity merge. |
| Old files | Creation templates continue unchanged. Versioned legacy updates retain main's timestamp protocol. Unversioned actual updates require a fresh export; identical valid legacy rows can remain no-ops. An original file with stripped metadata/proofs is not interchangeable with a fully signed file. Rotating AUTH_SECRET invalidates previous signatures. |
| Limits | Export and import use identical 5,242,880-byte and 5,000-data-row constants; server multipart limit remains 6 MiB. Actual 5,000-row files were under the byte limit and imported unchanged and edited. There is an additional portable text envelope. The 5,000-row load case has three business columns; it does not certify every possible field-count/size combination within the 30-second transaction budget. |
| Production build | Webpack compiles, checks types, collects page data, generates static routes and production traces. Turbopack's local-port requirement remains incompatible with this environment. |

## Main comparison and rollout constraints

Read-only GitHub inspection of `strabagdev/operational-core:main` returned these blobs:

- importer: `51a51df370f6a3b457eaa324809a09a1cfee5df6`;
- Prisma schema: `2ef216e9fb68978c14d0d5f2e1cbb34fb2c3277d`;
- record sorting: `81ff4eb044c17068bc2a4e51bd5f3c7464ae6e2a`;
- Excel limits: `d0bfb833796401e0f3ba6f51b2907f264809c0f4`.

There is no local `origin/main` ref. The comparison therefore used the connected GitHub reader,
not an assumed tracking ref. Main's `EntityType.recordListConfig` and multi-criterion default
sorting are absent from the local schema/sorter. Preserve that capability when combining the
branches; this audit did not deploy or port unrelated UI/schema features.

The current unmodified main importer does **not** understand the new universal signed workbook
contract. Roll out exporter and importer together. Old main exports are a backward-input case;
new exports are not promised to import into an unmodified old consumer. A rollback to old main
can reject new files. Validate this migration on the final release branch before production.

Legacy version-only workbooks cannot provide a historical EAV fingerprint that they never
contained. They rely on official writers advancing `updatedAt`. If all provenance is deliberately
stripped, a file cannot be distinguished from that legacy protocol. Do not interpret compatibility
with legacy timestamps as the same assurance as a complete signed baseline.

## Reproduction

Ordinary checks:

```bash
npm run lint
npx tsc --noEmit
npm run test
git diff --check
npm run build:webpack
```

Real persistence/office suite (only an empty disposable local test cluster, never the repository's
configured shared DB): set `DATABASE_URL` to `127.0.0.1:55437/opco_excel_round_trip`, a synthetic
AUTH_SECRET, `EXCEL_ROUND_TRIP_PG=1` and `EXCEL_ROUND_TRIP_LO=1`, then run:

```bash
npx vitest run src/lib/excel-round-trip.postgres.test.ts
```

Requires LibreOffice and python3-uno. `EXCEL_OFFICE_PYTHON` and `LIBREOFFICE_BIN` can select an
isolated installation. The Python driver uses a temporary user profile and unique UNO pipe,
disables macros/external update, closes its native process and removes generated workbooks.
No Playwright is used. Actual sorted-order and filter-state assertions are essential: the first
untyped UNO sort descriptor was a no-op and was corrected before sort coverage was claimed.
The typed descriptor follows the [official SheetSortDescriptor2 API](https://api.libreoffice.org/docs/idl/ref/servicecom_1_1sun_1_1star_1_1sheet_1_1SheetSortDescriptor2.html).

## Release prerequisites

1. Run Microsoft Excel native open/edit/save, row sort/filter/value-paste acceptance on the supported
   Excel versions, including Unicode, metadata notes/chunks and portable text boundaries.
2. Combine and validate the release branch with main, preserving recordListConfig/default sorting;
   deliver the matching importer/exporter together and review rollback handling of newer files.
3. Communicate re-export requirements and the new portable-text bounds. Existing records outside
   those bounds are retained; do not shorten or clean production data automatically.
4. Keep load/latency monitoring for wider entities. A bounded transaction failure must remain
   recoverable/atomic rather than being retried or partially committed.

## Final execution results

- `npm run lint`: exit 0, no warnings.
- `npx tsc --noEmit`: exit 0.
- `npm run test`: **1,522 passed; 242 skipped**, 136 passed suites and 24 skipped suites.
- Separate guarded native suite: **20/20 passed**, including seven LibreOffice cases and the
  actual 5,000-row unchanged/edited case. These 20 cases are among the default skips; the other
  222 skipped integration cases were not enabled.
- The seven native LibreOffice cases were rerun successfully with runtime-resolved UNO
  `MacroExecMode.NEVER_EXECUTE = 0` and `UpdateDocMode.NO_UPDATE = 0`.
- `npm run build -- --webpack` and the final `npm run build:webpack`: exit 0, including production
  compilation, TypeScript, static route generation and traces. The default Turbopack environment
  limitation is not hidden or represented as a successful default build.
- `git diff --check`: passed.
- Direct JSZip dependency, root lockfile and installed version all match **3.10.1**, already used
  transitively by ExcelJS; no transitive version upgrade was introduced.
- Cleanup SQL counted **zero organizations, records, EAV values, users and audit events** in the
  disposable database. The PostgreSQL cluster was stopped/removed; unpacked LibreOffice, packages,
  profiles/workbooks and temporary dependency cache were removed.

Updated documentation: this audit, the Excel contract, architecture, development/build guidance
and state-update writer documentation. No production data or environment file was changed; no
commit, push, publication or deployment occurred. Work remains on
`fix/excel-export-import-compatibility` for review.
