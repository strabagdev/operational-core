## S07 — desarrollo en validación

La semántica configurable de hechos, procedencia propia, decisiones durables y límites de rollback se documentan en [S07](S07_INDEPENDENT_OPERATIONS.md). No constituye GO mientras la matriz siga pendiente.

# Version compatibility and safe rollback

## Mandatory scope

The target is continuity between the current and previous published Core/Client,
not merely matching release numbers. Test all four combinations and dynamic
transitions before publication. Extra older versions remain supported only through
verified capability profiles; retain their offline commands indefinitely without
promising that every older binary implements later guarantees. Deprecation requires
at least two releases and 90 days notice plus a recovery path. Auth revocation and
permission checks always remain effective.

## Capability negotiation

Authenticated GET `/api/v1/contracts/:contractId/sync-capabilities` returns an additive
version-1 capability document, scoped to contract/application/organization/user and
`Cache-Control: no-store`. It advertises record CREATE original receipts, explicit
identity fallback for historical keys, original PATCH receipts, revision-bound
reconciliation, and atomic STATE_UPDATE effect/receipt transactions. This is a
capability document version, not a Core release dependency.

Client probes once per contract/entity within a synchronization run, for RECORDS and
STATE_UPDATE, and repeats in later runs. A 404 permits a legacy profile only after a
successful authorized entity-definition read in the same contract. Network failures,
401/403, 5xx and corrupt/unknown capability documents remain errors, preserve pending
work and never prove a legacy protocol. No capability promise is persisted or trusted
across session changes, restart, Core rollback or the actual POST response.

The legacy `/api/v1` profile depends on the documented idempotent POST semantics:
`clientRequestId` maps the same payload to the same record within its application,
contract and entity. Do not infer this for arbitrary endpoints or unknown servers.
PATCH keeps its existing expectedUpdatedAt CAS and durable original receipt.
Reconciliation independently verifies the read protocol; capability negotiation
never authorizes deletion without a complete S03 proof.

## CREATE evidence levels

Client adds `createEvidenceAcceptance: ["original-v1", "identity-v1"]` to POST. The
published Core ignores this additive member; its request hash is still displayName
and values. No frozen values or clientRequestId are changed.

1. `createReceiptVersion: 1`: the S01 original representation/version is stored with
   the effect and receipt atomically. Replay never reads current C as original A.
   Later local B can use A as its original base, subject to unchanged CAS/conflicts.
2. Successful legacy HTTP 201 or 200 with a valid record confirms CREATE acceptance
   and identity only. 200 replay uses the same idempotency key/body; the returned
   representation can already be C. With no later local intention, CREATE is
   confirmed and current C is consultation state. With later B, retain B, bind only
   server identity, and convert to existing UPDATE conflict storage with
   `remote_updated_at=NULL`, code `CREATE_BASE_UNAVAILABLE` and C as conflict data.
   C is never adopted as B's base. Only explicit resolution can select a fresh base.
3. New Core can return explicit `{version:1,kind:"identity-only",clientRequestId,
   recordId}` as createEvidence for an old key with matching request hash and a
   known existing record. This requires the offered identity capability. It does
   not invent or modify the old receipt. Older Clients receive the existing safe
   refusal because they cannot distinguish identity from an original base.
4. Missing record identity, changed key content, orphan reservations, corrupt modern
   receipts, unknown evidence versions and unverified commands remain preserved
   for recovery. A previously attempted CREATE without a frozen original body is
   genuinely ambiguous. No replacement key is generated and no new row is guessed.

New unsent local edits are frozen at their actual dispatch, so an offline CREATE
edited before its first attempt can confirm normally against legacy Core. One
ambiguous record does not block other records. A failed CREATE_RECEIPT_UNAVAILABLE
from the earlier candidate can use the existing explicit retry action with the
same frozen command/key; do not automatically reset every failed/conflict row.

## Storage and rollout

There is no Prisma/SQLite schema migration, new namespace, new offline queue or
replacement sync engine. Existing `pending_operations`, frozen sentCreateCommand,
UPDATE conflict representation, local/server IDs and receipts remain readable by
published Client. Accepted original receipts and bases are not rewritten on a
capability change. The SQLite filename/epoch, singleton, migrations, OPFS access,
auth/cookies/SecureStore, service worker and compatible caches remain unchanged.
Capability state is ephemeral and per authenticated API/run.

Future schema work must use expand/contract: add optional fields/tables first,
verify both readers, preserve old representations until all supported readers and
outboxes are accounted for, then separately authorize contraction. Never lower a
schema version, clear OPFS, restore an old DB snapshot for a code rollback, or reset
SQLite to make an old binary open it.

## Unavoidable limits

An unmodified old Core does not expose the original CREATE updatedAt. Even matching
values cannot exclude an A→C→A history. Therefore a later local edit after an
uncertain CREATE has no automatically provable original base: identity can recover,
but that edit needs explicit conflict resolution. Fresh CREATE, replay without a
later edit and normal versioned PATCH remain usable.

Old Core's non-atomic generic STATE_UPDATE bookkeeping cannot be repaired by Client
negotiation. A legacy orphan without a completed receipt must stay held; do not
repeat an effect or delete a reservation to force progress. New Core retains S02.

Both immutable old binaries together retain the original S01 race. Negotiation
cannot change code in an obsolete PWA. New Core protects new writes for old Client;
new Client protects CREATE against old Core. A full rollback to both vulnerable
binaries while uncertain CREATE plus later edits exist is not an integrity-safe
operation. Use the rollback gate below, rather than claiming impossible guarantees.

## Controlled rollback

1. Preserve immutable code artifacts and a fresh verified/restorable PostgreSQL
   backup. Record per-owner pending/failed/conflict counts and take a supported
   local backup when available, without clearing storage or exporting real data
   into the source tree. A Git bundle does not back up business records.
2. Inspect in-flight/uncertain writes and freeze new submissions during the switch;
   allow the shared engines to settle or preserve their outbox. Keep same origin,
   database namespace, identities, frozen values and keys. Never restore old business
   data merely to roll back code: it would lose later effects and idempotency keys.
3. Prefer Core upgrade first; new Client may operate against the published old Core
   via identity confirmation. Original receipts are used whenever present. Unknown
   capability failures remain recoverable errors, not a silent legacy mode.
4. Core rollback with new Client permits independent verifiable operations. Expect
   explicit CREATE_BASE_UNAVAILABLE only where a later edit lacks original A; verify
   the pending B/conflict before allowing an explicit overwrite/rebase.
5. Client rollback keeps the existing database. Modern pending commands/receipts and
   identity-derived UPDATE conflicts remain readable by previous Client. Keep Core
   new while any uncertain original CREATE can have a later local edit; inventory
   all devices, including offline/stale PWAs, before a simultaneous Core rollback.
6. If both previous vulnerable binaries are required, stop synchronization of
   ambiguous CREATE on affected devices and restore a safe binary before replay.
   Already classified conflicts remain held. It is impossible to make an unmodified
   old PWA enforce a new local guard remotely. Document this exception explicitly.
7. Restore the new Core/Client without replacing database contents. Re-negotiate,
   use existing exact-key retry for held recoverable errors and explicit conflict
   resolution for ambiguous edits; confirm one row/audit per command and unchanged
   outbox identities. Never bulk-reset failures, remove reservations or change keys.
8. Verify Retiro de Colaciones consecutive captures, RECORDS edits, STATE_UPDATE,
   response loss, reconnect, pending reopen, conflicts, verified cache reconciliation
   and both device versions. Check auth refresh/cookies and physical OPFS canaries.
   Stop rollout if rows duplicate, pending work disappears or an uncertain base is
   silently adopted. See the dated validation report for actual results and limits.


Idempotency identities/request hashes and receipts that can back unacknowledged offline commands must not expire by age alone. A tombstone may retain acceptance/identity, but its absence never proves that replay is a fresh creation. No such retention/migration change is introduced here.

Validation: [2026-12-19 matrix, evidence and limits](VERSION_COMPATIBILITY_VALIDATION_20261219.md).


## Retorno protegido y validación final — 19-12-2026

El [cierre definitivo](SYNC_CRITICAL_CLOSURE_20261219.md) identifica el artefacto Core de retorno que mantiene recibos originales S01 y atomicidad S02, sus 129 integraciones PostgreSQL, 46 observaciones de matriz y recorridos Chromium/OPFS con Client anterior/nuevo. Retornar código conserva la misma base de datos e idempotencia; nunca sustituye PostgreSQL por un snapshot antiguo ni borra pendientes de dispositivos. El binario Client anterior mantiene sus limitaciones anteriores de caché: una reversión aprobada de Client debe conservar S03.

El build web del Client invalida caché Metro mediante `expo export --platform web --clear`, para no reutilizar un endpoint API embebido de otra exportación. Verificar endpoint público, hash del bundle y asignación de release antes de publicar. El cierre no cambia la asignación de versión ni publica artefactos.
