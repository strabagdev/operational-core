# S07 — Independent operational intentions

Status: local functional validation complete in the layers recorded in [the final report](S07_VALIDATION_20261221.md); **NO-GO** because equivalent online capture performance regresses against V3. No production changes are authorized by this development task.

## Semantics and identity

`operationIntegrity: {version:1, semantics:"STATE"|"FACT", allowAdditionalResolution?:boolean, presentation?:{title,description,question,confirmLabel,discardLabel}}` is an additive workflow configuration shared by generic STATE_UPDATE and its Attendance adapter. Absence means STATE and preserves previous behavior. FACT must be enabled deliberately after compatible binaries are available; existing production definitions are not changed by this patch. The admin editor exposes these choices.

The existing `clientRequestId` identifies the original intention and its technical retries; the local record ID is an independent durable slot, and the remote record ID identifies the accepted business record. A new deliberate FACT CREATE receives a new intention/slot; retries retain both. `independentOperation: {version:1, kind:"CREATE"|"UPDATE", policyKey}` seals the command's configured semantics/bindings. `policyKey` is a canonical configuration comparison, not a release number. An UPDATE requires its original base and cannot become an exceptional CREATE. If the original no longer exists, it fails with OPERATION_UPDATE_TARGET_UNAVAILABLE and creates no replacement business record; a stale equal-valued edit still conflicts.

FACT equal values never imply acceptance. The first regular record remains intact; a second independent command against its business identity receives CONFLICT/INDEPENDENT_OPERATION with its own operationReceipt. Append policies still accept separate facts, with existing warning/business validation. A successful receipt must match the exact intention and policy; snapshots cannot retire FACT pending work. Capture timestamps belong to the original command and are not replaced by the first record's clock.

## Central evidence and resolution

Reuse `ApiIdempotencyKey` and business `AuditEvent`; no new schema/table/migration. The original normal command namespace `workflow:state-update:<contract>:<view>` stores an immutable private `independentIntent` envelope (owned actor, original parsed command, received time, policy) and result. Received conflicts are central evidence even without a second business row. Retention/cleanup must preserve these ledgers and their decisions. Original commands are never overwritten by a resolution.

Authenticated routes under `/api/v1/contracts/:contract/views/:view/workflow/state-update/independent`:

- POST: the existing writer with mandatory independent marker, own identity and all current validations.
- GET: owned ledger, pages of 100, optional cursor, no-store, scoped app/organization/contract/view/target/operator. It does not expose other users' commands.
- POST `/resolution`: `{version:1, clientRequestId, action:"CONFIRM_ADDITIONAL"|"DISCARD", expectedRecordId, expectedUpdatedAt, policyKey}`. The original intention key is reused in the separate `workflow:state-update-resolution:<contract>:<view>` namespace. Advisory lock plus uniqueness serializes double clicks, lost responses and contradictory decisions.

CONFIRM_ADDITIONAL requires ownership, ordinary permissions, a received independent CREATE conflict, explicit configured permission, unchanged policy and an explicitly reviewed current original-record version. It revalidates subject, field values, context, capture/calendar and writer authorization. A new linked exceptional record and its creation audit/decision receipt commit atomically. The regular record and identity slot remain untouched; ONE_PER_DAY is not changed to MULTIPLE. Failed validation creates no decision/effect. DISCARD keeps immutable original evidence plus actor/time/decision and creates no delivery. It does not delete the regular record. Review later leaves the conflict intact and never retries it automatically.

UI extends existing inline conflict lists with configurable operational labels; no unsolicited modal, new role, supervisor or inbox. Offline decisions persist on the same pending operation before any sync attempt. Pending resolution is not server confirmation. Local completion archives original command plus accepted decision before freeing its outbox slot. A legacy borrowed UNCHANGED replay in an activated FACT view returns OPERATION_PROVENANCE_REVIEW_REQUIRED (409), including for older callers; its original receipt/hash/record stay immutable. Historical commands without admitted own provenance remain local/manual-review work, not fabricated central acceptance. Own centrally accepted decisions/receipts can be recovered after a lost response. A background view/reconnect read restores owned conflicts into that same outbox, without minting or sending a new CREATE. Session generation fences imported pages. Recovery checks local pending keys once per page and does not invalidate the active view for an empty/unchanged ledger read. Accepted central history without a matching local command does not trigger per-intention SQLite lookups or unrelated refreshes; actual imported decisions/conflicts still notify after their transaction commits.

For Retiro, configure title `Posible entrega duplicada`, description explaining an existing same-day withdrawal, question `¿Entregaste físicamente otra colación?`, confirm label `Sí, confirmar entrega adicional`, discard label `No, descartar mi registro`. Business vocabulary is configuration, never an engine condition.

## Counts and history

Only accepted business rows count as physical deliveries. One regular plus one accepted linked exception means one unique person and two physical deliveries. A conflict or discarded intention adds zero deliveries. Creation audits classify REGULAR/EXCEPTION and link original/intent/resolver. Attendance retains its regular current record while history includes accepted exceptions; a full day read adds independentFacts regular/exception/unique/total counts. Existing PANEL COUNT/COUNT_DISTINCT, context filters and exports operate on the actual separate business rows; specific classification visualization is not a new dashboard.

## Compatibility, activation and rollback

Capabilities add `stateUpdate.independentOperations` v1 (ownReceipts, durableConflicts, resolutions). Workflow reads announce the additive `independent=1` parameter in a compact, safelisted Accept value (operational-day/capture capabilities retained; under 128 bytes). PANEL/views keep their existing Accept. No new revision-query parameter is introduced; previous Core keeps its strict S03 binding. A FACT view rejects unaware old-client workflow snapshots with 426, avoiding foreign equality confirmation. STATE legacy contracts remain supported. New FACT commands use the protected /independent path; an older Core has no such writer, so a mid-flight rollback cannot execute its equality coalescer. Network/auth/5xx failures never imply an old protocol. Capability unavailability remains pending/retryable through the existing recovery scheduler.

The existing pending_operations table gains a recognized operation discriminator STATE_UPDATE_INDEPENDENT, not another queue. Old V3 readers ignore that discriminator, and the snapshot configuration is fenced by policy. A separate scoped additive app_metadata policy fence survives old-client definition rewrites; omission of FACT is not an explicit STATE change. Downgrade semantics through an explicit STATE declaration. An older admin form that omits operationIntegrity preserves the current declaration; only an explicit STATE declaration changes it. A completely new device that has never received the FACT definition cannot infer semantics hidden by an unaware Core; protected Core rollback is mandatory once FACT is active. No SQLite version bump/reset/OPFS replacement/session wipe is introduced. Verify actual old/new binaries before release; persistence alone is not proof of old-client support.

| Core / Client | STATE | FACT guarantees |
|---|---|---|
| previous / previous | Previous S01–S03/V3 | S07 defect remains; cannot claim fixed |
| new / previous | Compatible previous protocol | Safe read gate; upgrade required for exceptional resolution |
| new / new | Previous behavior preserved | Own receipt, retained conflicts and explicit central resolution |
| previous / new | Previous compatible profile | Local capture retained; FACT sync waits for supported Core, no legacy fallback |

Publish Core first, then Client; enable FACT only after device readiness and an explicit scope/config review. Capture unacknowledged offline work before changing semantics; legacy unsealed work requires review and must not be fabricated into accepted provenance. Keep original published refs, source archives and a protected Core return artifact that retains S01–S03 **and S07** writer/read/ledger guarantees. The protected return also consults the existing central received-FACT ledger as a sticky pause fence if an old editor drops the raw configuration. Do not edit workflow configurations during the return window. Reverting solely to 4fa is not an S07-safe operational rollback. Never restore/overwrite PostgreSQL or clear SQLite/OPFS/outbox/receipts to roll back. If a protected return artifact is unavailable, pause server acceptance while preserving durable local captures and return to the verified compatible binary. Restore new binaries and retry the same original keys. Older clients cannot provide new resolution UX; document the limitation, retain work and provide an upgrade path under VERSION_COMPATIBILITY policy.


## Explicit review and competing decisions

The policy seal excludes presentation labels and the exception-authorization switch; those are not the business identity. Current authorization is rechecked separately. Semantically equivalent older v1 seals are accepted while receipts echo the original seal, preserving frozen commands.

If the original remote row changes before resolution, Core returns its fresh authorized conflict details. Client retains the original intention and previous proposal, stops automatic retries and requests a new explicit decision against that reviewed version. It never silently rebases a pending edit or creates an exception from UPDATE.

Exactly one resolution is accepted per original intention. A contradictory later proposal has no business effect and is durably journaled as REJECTED, with actor/time/action/base/policy and the accepted action, in the existing API ledger. Its qualified namespace reuses the existing request hash; the original intention key does not change. Client preserves a losing local proposal as a visible conflict, including after central recovery. An explicit matching decision can recover the accepted receipt; changing the proposal archives the previous local decision. Accepted decisions are immutable.

A deliberate edit of a never-dispatched local FACT may retain its local ID, original intention key and capture clock only when delivery evidence proves it has not been sent. Possibly dispatched/uncertain commands are frozen and cannot use that edit path. Snapshot protection also inspects row/pending metadata if a cached definition is missing. A known FACT definition passed by the renderer is durably fenced even before its normal definition cache is ready.

FACT conflict details are folded by default in the existing list so previous conflicts do not displace a new capture. Review later preserves both local and central evidence. Pending resolution is distinct from Core acceptance. The full-day count metadata appears consistently on every page of a complete read to preserve S03 revision binding.

## Validation evidence

Working evidence: `/tmp/opco-s07-20261221/`. Actual results, the 32-case matrix, evidence boundaries and remaining performance blocker are recorded in the final validation report; this architecture document is not publication approval. Frozen V3 and all pre-existing worktrees remain preserved.
