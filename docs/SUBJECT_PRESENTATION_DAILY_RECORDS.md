# Subject presentation in daily records

withSubjectPresentation includes dailyRecords in its existing subject-ID batch and
projection decoration, together with items/subjects/latest. Repeated events for one
subject reuse the same resolved projection. IDs, attendance version, order, counts,
fields and original displayName remain unchanged. No extra per-event query is added.
The existing contract/active-entity/relation-readability checks remain authoritative.
An inaccessible relation is still marked inaccessible; failed enrichment retains the
existing optional projection diagnostics and usable operational response.

This is an additive representation fix. Clients already supporting subject presentation
can consume dailyRecords[].person.presentation; older consumers can ignore the optional
member. No migration, configuration change, write semantics or business-data backfill.
Publish Core before the Client read-hydration fix where practical. Rolling Core back
reintroduces missing daily-record projections; the new Client can still use compatible
prepared data, otherwise showing its identifier and controlled warning.
