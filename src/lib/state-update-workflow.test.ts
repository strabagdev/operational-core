// Legacy/unprotected fixtures: opt-in guard behavior is covered in workflow-write-policy.postgres.test.ts.
vi.mock("./workflow-write-policy", async importOriginal => ({
  ...await importOriginal<typeof import("./workflow-write-policy")>(),
  authorizeWorkflowWrite: vi.fn(async () => undefined),
  workflowWriteMetadata: vi.fn(async () => ({})),
  assertGenericEntityWritesAllowed: vi.fn(async () => undefined),
  assertRelationMutationAllowed: vi.fn(async () => undefined),
  validateWritePolicyChange: vi.fn(async () => undefined),
}));
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { userCanAccessAppView } from "@/lib/app-view-access";
import { prisma } from "@/lib/prisma";
import {
  attendanceStateUpdateConfig,
  getStateUpdateWorkflow,
  normalizeStateUpdateCompatibleConfig,
  saveStateUpdateWorkflow,
} from "@/lib/state-update-workflow";

vi.mock("@/lib/app-view-access", () => ({
  userCanAccessAppView: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    apiIdempotencyKey: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    appView: {
      findFirst: vi.fn(),
    },
    entityRecord: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    entityType: {
      findFirst: vi.fn(),
    },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  },
}));

const userCanAccessAppViewMock = vi.mocked(userCanAccessAppView);
const appViewFindFirst = vi.mocked(prisma.appView.findFirst);
const entityRecordCount = vi.mocked(prisma.entityRecord.count);
const entityRecordFindMany = vi.mocked(prisma.entityRecord.findMany);
const entityTypeFindFirst = vi.mocked(prisma.entityType.findFirst);
const queryRaw = vi.mocked(prisma.$queryRaw);
const transaction = vi.mocked(prisma.$transaction);

const tx = {
  appView: {findMany: vi.fn(async()=>[]),findFirst:(...args:Parameters<typeof prisma.appView.findFirst>)=>prisma.appView.findFirst(...args)},
  $queryRaw: vi.fn(async () => []),
  apiIdempotencyKey: { update: vi.fn(), create: (...args: Parameters<typeof prisma.apiIdempotencyKey.create>) => prisma.apiIdempotencyKey.create(...args), findUnique: (...args: Parameters<typeof prisma.apiIdempotencyKey.findUnique>) => prisma.apiIdempotencyKey.findUnique(...args) },
  auditEvent: { create: vi.fn() },
  entityRecord: {
    findMany: (...args: Parameters<typeof prisma.entityRecord.findMany>) => prisma.entityRecord.findMany(...args),
    create: vi.fn(),
    update: vi.fn(),
  },
  entityRelation: {
    createMany: vi.fn(),
    deleteMany: vi.fn(),
    findMany: vi.fn(),
  },
  entityValue: {
    createMany: vi.fn(),
    deleteMany: vi.fn(),
  },
};

describe("attendance state-update adapter", () => {
  it("maps context fields and optional observation to generic extra fields", () => {
    expect(attendanceStateUpdateConfig({
      contextFieldIds: ["shift_field", "sector_field"],
      dateFieldId: "date_field",
      defaultCheckInOptionId: "present_option",
      observationFieldId: "observation_field",
      personFieldId: "person_field",
      sourceEntityTypeId: "people",
      statusFieldId: "status_field",
      targetEntityTypeId: "attendance",
    }).extraFieldIds).toEqual(["shift_field", "sector_field", "observation_field"]);

    expect(attendanceStateUpdateConfig({
      dateFieldId: "date_field",
      defaultCheckInOptionId: "present_option",
      personFieldId: "person_field",
      sourceEntityTypeId: "people",
      statusFieldId: "status_field",
      targetEntityTypeId: "attendance",
    }).extraFieldIds).toEqual([]);
  });
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.apiIdempotencyKey.create).mockReset();
  vi.mocked(prisma.apiIdempotencyKey.findUnique).mockReset();
  userCanAccessAppViewMock.mockResolvedValue(true);
  appViewFindFirst.mockResolvedValue(appView() as never);
  entityTypeFindFirst.mockImplementation((async (args: { where?: { id?: string } }) => {
    if (args.where?.id === "equipment") return sourceEntityType() as never;
    if (args.where?.id === "equipment_state") return targetEntityType() as never;
    return null;
  }) as never);
  entityRecordCount.mockResolvedValue(0 as never);
  entityRecordFindMany.mockImplementation(defaultRecordFindMany());
  queryRaw.mockResolvedValue([] as never);
  tx.entityRecord.create.mockResolvedValue({
    displayName: "Excavadora · 22-08-2026",
    id: "state_new",
    updatedAt: new Date("2026-08-22T12:10:00.000Z"),
  });
  tx.entityRecord.update.mockResolvedValue({
    displayName: "Excavadora · 22-08-2026",
    id: "state_existing",
    updatedAt: new Date("2026-08-22T12:30:00.000Z"),
  });
  tx.entityRelation.findMany.mockResolvedValue([]);
  tx.apiIdempotencyKey.update.mockResolvedValue({ id: "idem_1" });
  transaction.mockImplementation(async (callback) => callback(tx as never));
  vi.mocked(prisma.apiIdempotencyKey.create).mockResolvedValue({ id: "idem_1" } as never);
  vi.mocked(prisma.apiIdempotencyKey.findUnique).mockResolvedValue(null as never);
  vi.mocked(prisma.apiIdempotencyKey.update).mockResolvedValue({ id: "idem_1" } as never);
});

describe("state-update dated subject current selection", () => {
  function version(id: string, date: string | null, revision: string, updatedAt: string) {
    return existingState({ id, updatedAt: new Date(updatedAt), values: [
      { entityFieldId: "date_field", dateValue: date ? new Date(date) : null },
      { entityFieldId: "revision_field", textValue: revision },
    ] });
  }

  function configure(dateFieldId: string | undefined = "date_field") {
    appViewFindFirst.mockResolvedValue(appView({ config: {
      ...stateConfig(), dateFieldId, uniqueness: { mode: "subject" }, historyMode: "append",
      stateFields: [{ fieldId: "revision_field", required: false }],
    } }) as never);
  }

  it("selects R1 dated October 4 over later-modified R99 dated October 3 and agrees with latest", async () => {
    configure();
    const old = version("state_old", "2026-10-03", "R99", "2026-10-04T09:00:00Z");
    const newest = version("state_new", "2026-10-04", "R1", "2026-10-04T08:00:00Z");
    mockExistingState([old, newest]);
    queryRaw.mockResolvedValueOnce([{ total: BigInt(2) }] as never)
      .mockResolvedValueOnce([{ id: "state_new" }, { id: "state_old" }] as never);
    const result = await getStateUpdateWorkflow(query({ search: "tolva" }));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected workflow failure");
    expect(result.data.subjects[0].current?.recordId).toBe("state_new");
    expect(result.data.subjects[0].current?.recordId).toBe(result.data.latest.items[0].recordId);
    expect(result.data.subjects[0].current?.states.revision_field).toBe("R1");
  });

  it("uses latest id-ascending tie break and excludes records without the configured date", async () => {
    configure();
    mockExistingState([
      version("state_missing", null, "R99", "2026-10-04T10:00:00Z"),
      version("state_b", "2026-10-04", "R2", "2026-10-04T09:00:00Z"),
      version("state_a", "2026-10-04", "R1", "2026-10-04T08:00:00Z"),
    ]);
    const result = await getStateUpdateWorkflow(query({ search: "tolva" }));
    expect(result.ok && result.data.subjects[0].current?.recordId).toBe("state_a");
  });

  it("returns no dated current when every record lacks its configured date", async () => {
    configure();
    mockExistingState([version("state_missing", null, "R99", "2026-10-04T10:00:00Z")]);
    const result = await getStateUpdateWorkflow(query({ search: "tolva" }));
    expect(result.ok && result.data.subjects[0].current).toBeNull();
  });

  it("does not change the record used by update-current conflict lookup", async () => {
    appViewFindFirst.mockResolvedValue(appView({ config: {
      ...stateConfig(), uniqueness: { mode: "subject" }, historyMode: "update-current",
      stateFields: [{ fieldId: "revision_field", required: false }],
    } }) as never);
    mockExistingState([
      version("state_old", "2026-10-03", "R99", "2026-10-04T09:00:00Z"),
      version("state_new", "2026-10-04", "R1", "2026-10-04T08:00:00Z"),
    ]);
    const result = await saveStateUpdateWorkflow(saveBody({ states: { revision_field: "R3" } }));
    expect(result).toMatchObject({ ok: true, data: { result: {
      result: "CONFLICT", existing: { recordId: "state_old" },
    } } });
    expect(tx.entityRecord.update).not.toHaveBeenCalled();
  });

  it("preserves the existing selection without a configured date", async () => {
    appViewFindFirst.mockResolvedValue(appView({ config: {
      ...stateConfig(), dateFieldId: undefined, uniqueness: { mode: "subject" }, historyMode: "append",
      stateFields: [{ fieldId: "revision_field", required: false }],
    } }) as never);
    mockExistingState([
      version("state_old", "2026-10-03", "R99", "2026-10-04T09:00:00Z"),
      version("state_new", "2026-10-04", "R1", "2026-10-04T08:00:00Z"),
    ]);
    const result = await getStateUpdateWorkflow(query({ search: "tolva" }));
    expect(result.ok && result.data.subjects[0].current?.recordId).toBe("state_old");
  });
});

describe("state-update workflow runtime", () => {
  it("inherits entity required fields without changing the stored experience and permits stronger optional rules", async()=>{
    const config=stateConfig();config.stateFields=[{fieldId:"operational_field",required:false},{fieldId:"availability_field",required:true}];
    appViewFindFirst.mockResolvedValue(appView({config}) as never);
    const result=await getStateUpdateWorkflow(query());
    expect(result.ok).toBe(true);if(!result.ok)throw Error("Expected configured workflow");
    expect(result.data.stateFields).toEqual(expect.arrayContaining([
      expect.objectContaining({field:expect.objectContaining({id:"operational_field",required:true}),required:true}),
      expect.objectContaining({field:expect.objectContaining({id:"availability_field",required:false}),required:true}),
    ]));
    expect(config.stateFields[0].required).toBe(false);
  });
  it("does not allow a false workflow restriction to clear an entity-required state",async()=>{
    appViewFindFirst.mockResolvedValue(appView({config:{...stateConfig(),stateFields:[{fieldId:"operational_field",required:false}]}}) as never);
    const result=await saveStateUpdateWorkflow(saveBody({states:{},extraValues:{}}));
    expect(result.ok).toBe(false);if(result.ok)throw Error("Incomplete capture accepted");
    expect((await result.response.json()).error.code).toBe("INVALID_FIELD_VALUE");
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
  });

  it("does not return all subjects by default and exposes state metadata", async () => {
    const result = await getStateUpdateWorkflow(query());

    expect(result).toMatchObject({
      ok: true,
      data: {
        subjects: [],
        stateFields: [
          {
            field: { id: "operational_field", name: "Estado operacional" },
            options: [
              { optionId: "operational_ok", label: "Operativo" },
              { optionId: "operational_down", label: "Detenido" },
            ],
          },
          {
            field: { id: "availability_field", name: "Disponibilidad" },
          },
        ],
      },
    });
  });

  it("returns the first 20 latest updates with server pagination metadata", async () => {
    const ids = Array.from({ length: 20 }, (_, index) => `state_${String(index + 1).padStart(2, "0")}`);
    queryRaw
      .mockResolvedValueOnce([{ total: BigInt(25) }] as never)
      .mockResolvedValueOnce(ids.map((id) => ({ id })) as never);
    mockExistingState(ids.map((id, index) => latestStateRecord({
      id,
      subjectDisplayName: `Equipo ${index + 1}`,
      subjectRecordId: `equipment_${index + 1}`,
    })));

    const result = await getStateUpdateWorkflow(query());

    expect(result).toMatchObject({
      ok: true,
      data: {
        latest: {
          items: expect.arrayContaining([
            expect.objectContaining({ recordId: "state_01" }),
            expect.objectContaining({ recordId: "state_20" }),
          ]),
          pagination: {
            hasMore: true,
            page: 1,
            pageSize: 20,
            total: 25,
          },
        },
      },
    });
    expect(result.ok ? result.data.latest.items : []).toHaveLength(20);
  });

  it("paginates latest updates and keeps SQL ordering by configured date with id as tiebreaker", async () => {
    queryRaw
      .mockResolvedValueOnce([{ total: BigInt(45) }] as never)
      .mockResolvedValueOnce([{ id: "state_21" }, { id: "state_22" }] as never);
    mockExistingState([
      latestStateRecord({ id: "state_22", subjectDisplayName: "Equipo 22", subjectRecordId: "equipment_22" }),
      latestStateRecord({ id: "state_21", subjectDisplayName: "Equipo 21", subjectRecordId: "equipment_21" }),
    ]);

    const result = await getStateUpdateWorkflow(query({ page: "2", pageSize: "20" }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        latest: {
          items: [
            expect.objectContaining({ recordId: "state_21" }),
            expect.objectContaining({ recordId: "state_22" }),
          ],
          pagination: {
            hasMore: true,
            page: 2,
            pageSize: 20,
            total: 45,
          },
        },
      },
    });
    const latestIdsQuery = queryRaw.mock.calls[1]?.[0] as { strings?: string[] };
    expect(latestIdsQuery.strings?.join(" ")).toContain('ORDER BY order_value."dateValue" DESC, record."id" ASC');
    expect(latestIdsQuery.strings?.join(" ")).toContain("OFFSET");
    expect(latestIdsQuery.strings?.join(" ")).toContain("LIMIT");
  });

  it("applies latest search by related record before pagination", async () => {
    queryRaw
      .mockResolvedValueOnce([{ total: BigInt(1) }] as never)
      .mockResolvedValueOnce([{ id: "state_excavadora" }] as never);
    mockExistingState([
      latestStateRecord({
        id: "state_excavadora",
        subjectDisplayName: "Excavadora",
        subjectRecordId: "equipment_1",
      }),
    ]);

    const result = await getStateUpdateWorkflow(query({ page: "1", pageSize: "20", search: "excavadora" }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        latest: {
          items: [expect.objectContaining({ subject: { displayName: "Excavadora", id: "equipment_1" } })],
          pagination: { total: 1 },
        },
      },
    });
    const queryValues = queryRaw.mock.calls.flatMap(([sql]) => (sql as { values?: unknown[] }).values ?? []);
    expect(queryValues).toContain("%excavadora%");
  });

  it("returns an empty latest page without results", async () => {
    queryRaw
      .mockResolvedValueOnce([{ total: BigInt(0) }] as never)
      .mockResolvedValueOnce([] as never);

    const result = await getStateUpdateWorkflow(query());

    expect(result).toMatchObject({
      ok: true,
      data: {
        latest: {
          items: [],
          pagination: {
            hasMore: false,
            page: 1,
            pageSize: 20,
            total: 0,
          },
        },
      },
    });
  });

  it("searches subjects through RELATION searchable target display names", async () => {
    entityTypeFindFirst.mockImplementation((async (args: { where?: { id?: string } }) => {
      if (args.where?.id === "equipment") {
        return {
          ...sourceEntityType(),
          fields: [
            field("procedure_field", "procedimiento", "Procedimiento", "RELATION", {
              config: {
                relationKind: "ONE",
                targetEntityTypeId: "procedures",
              },
              entityTypeId: "equipment",
              searchable: true,
            }),
          ],
        } as never;
      }
      if (args.where?.id === "equipment_state") return targetEntityType() as never;
      return null;
    }) as never);

    await getStateUpdateWorkflow(query({ search: "emergencias" }));

    const subjectSearchCall = entityRecordFindMany.mock.calls.find(([args]) =>
      (args as { where?: { entityTypeId?: string } }).where?.entityTypeId === "equipment",
    );
    expect(subjectSearchCall?.[0]).toMatchObject({
      where: {
        OR: expect.arrayContaining([
          {
            outgoingRelations: {
              some: {
                sourceFieldId: { in: ["procedure_field"] },
                targetRecord: {
                  displayName: {
                    contains: "emergencias",
                    mode: "insensitive",
                  },
                },
              },
            },
          },
        ]),
      },
    });
    expect(JSON.stringify(subjectSearchCall?.[0])).not.toContain("targetRecordId");
  });

  it("creates append history without looking for an existing record", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        historyMode: "append",
        uniqueness: { mode: "none" },
      },
    }) as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          recordId: "state_new",
          result: "CREATED",
          updatedAt: "2026-08-22T12:10:00.000Z",
        },
      },
    });
    expect(tx.entityRecord.create).toHaveBeenCalled();
  });

  it("creates state updates with scalar state fields", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        dateFieldId: undefined,
        extraFieldIds: [],
        historyMode: "append",
        stateFields: [
          { fieldId: "operational_field", required: true, defaultOptionId: "operational_ok" },
          { fieldId: "revision_field", required: true },
          { fieldId: "counter_field", required: true },
          { fieldId: "reviewed_on_field", required: true },
          { fieldId: "approved_field", required: true },
          { fieldId: "score_field", required: true },
        ],
        uniqueness: { mode: "none" },
      },
    }) as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: {
        approved_field: true,
        counter_field: 12,
        operational_field: "operational_ok",
        reviewed_on_field: "2026-08-23",
        revision_field: "R2",
        score_field: "98.5",
      },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: { result: { recordId: "state_new", result: "CREATED" } },
    });
    expect(tx.entityValue.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.arrayContaining([
        expect.objectContaining({ entityFieldId: "operational_field", textValue: "operativo" }),
        expect.objectContaining({ entityFieldId: "revision_field", textValue: "R2" }),
        expect.objectContaining({ entityFieldId: "counter_field", integerValue: 12 }),
        expect.objectContaining({ entityFieldId: "reviewed_on_field", dateValue: new Date("2026-08-23T00:00:00.000Z") }),
        expect.objectContaining({ entityFieldId: "approved_field", booleanValue: true }),
        expect.objectContaining({ entityFieldId: "score_field", decimalValue: new Prisma.Decimal("98.5") }),
      ]),
    }));
  });

  it("serializes scalar state fields from existing records", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        stateFields: [
          { fieldId: "revision_field", required: true },
          { fieldId: "counter_field", required: false },
          { fieldId: "reviewed_on_field", required: false },
          { fieldId: "approved_field", required: false },
        ],
      },
    }) as never);
    mockExistingState([existingState({
      values: [
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "revision_field", integerValue: null, jsonValue: null, textValue: "R2" },
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "counter_field", integerValue: 12, jsonValue: null, textValue: null },
        { booleanValue: null, dateValue: new Date("2026-08-23T00:00:00.000Z"), decimalValue: null, entityFieldId: "reviewed_on_field", integerValue: null, jsonValue: null, textValue: null },
        { booleanValue: true, dateValue: null, decimalValue: null, entityFieldId: "approved_field", integerValue: null, jsonValue: null, textValue: null },
      ],
    })]);

    const result = await getStateUpdateWorkflow(query({ search: "exc" }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        subjects: [{
          current: {
            states: {
              approved_field: true,
              counter_field: 12,
              reviewed_on_field: "2026-08-23T00:00:00.000Z",
              revision_field: "R2",
            },
          },
        }],
      },
    });
  });

  it("rejects blank required scalar state fields", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        stateFields: [{ fieldId: "revision_field", required: true }],
      },
    }) as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: { revision_field: "" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          code: "INVALID_STATE_VALUE",
          result: "ERROR",
        },
      },
    });
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
  });

  it.each([
    ["location_field"],
    ["tags_field"],
  ])("rejects unsupported runtime state field %s", async (fieldId) => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        stateFields: [{ fieldId, required: true }],
      },
    }) as never);

    const result = await getStateUpdateWorkflow(query());

    expect(result).toMatchObject({
      ok: false,
      response: expect.objectContaining({ status: 400 }),
    });
    await expect(result.ok ? null : result.response.json()).resolves.toMatchObject({
      error: { code: "INVALID_WORKFLOW_CONFIG" },
      ok: false,
    });
  });

  it("rejects defaultOptionId on runtime scalar state fields", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        stateFields: [{ fieldId: "revision_field", required: true, defaultOptionId: "operational_ok" }],
      },
    }) as never);

    const result = await getStateUpdateWorkflow(query());

    expect(result).toMatchObject({
      ok: false,
      response: expect.objectContaining({ status: 400 }),
    });
    await expect(result.ok ? null : result.response.json()).resolves.toMatchObject({
      error: { code: "INVALID_WORKFLOW_CONFIG" },
      ok: false,
    });
  });

  it("records sanitized runtime timing phases without changing the save result", async () => {
    const timing = { mark: vi.fn() };

    const result = await saveStateUpdateWorkflow({
      ...saveBody({
        clientRequestId: "request_timing",
        states: { operational_field: "operational_ok" },
      }),
      timing,
    });

    expect(result).toMatchObject({
      ok: true,
      data: { result: { recordId: "state_new", result: "CREATED" } },
    });
    expect(timing.mark.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining([
      "workflow_config_load",
      "body_validation",
      "idempotency_reserve_start",
      "idempotency_reserve",
      "idempotency_lookup",
      "subject_lookup",
      "existing_target_lookup",
      "create_mutation_build_start",
      "create_transaction_begin",
      "create_audit_event",
      "create_idempotency_finalize",
      "create_transaction_end",
      "transaction_write",
    ]));
  });

  it("returns differences for multiple state field conflicts", async () => {
    mockExistingState([existingState()]);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: {
        operational_field: "operational_down",
        availability_field: "availability_no",
      },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          result: "CONFLICT",
          differences: [
            {
              fieldId: "operational_field",
              kind: "state",
              existingOptionId: "operational_ok",
              requestedOptionId: "operational_down",
            },
            {
              fieldId: "availability_field",
              kind: "state",
              existingOptionId: "availability_yes",
              requestedOptionId: "availability_no",
            },
          ],
        },
      },
    });
    expect(tx.entityRecord.update).not.toHaveBeenCalled();
  });

  it("updates an existing record when the requested state field is missing remotely", async () => {
    mockExistingState([existingState({
      values: [
        { booleanValue: null, dateValue: new Date("2026-08-22T00:00:00.000Z"), decimalValue: null, entityFieldId: "date_field", integerValue: null, jsonValue: null, textValue: null },
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "availability_field", integerValue: null, jsonValue: null, textValue: "disponible" },
      ],
    })]);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          recordId: "state_existing",
          result: "UPDATED",
        },
      },
    });
    expect(tx.entityRecord.update).toHaveBeenCalled();
  });

  it("updates an existing record when the requested state field is null remotely", async () => {
    mockExistingState([existingState({
      values: [
        { booleanValue: null, dateValue: new Date("2026-08-22T00:00:00.000Z"), decimalValue: null, entityFieldId: "date_field", integerValue: null, jsonValue: null, textValue: null },
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "operational_field", integerValue: null, jsonValue: null, textValue: null },
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "availability_field", integerValue: null, jsonValue: null, textValue: "disponible" },
      ],
    })]);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          recordId: "state_existing",
          result: "UPDATED",
        },
      },
    });
    expect(tx.entityRecord.update).toHaveBeenCalled();
  });

  it("updates an existing record when the requested state field is an empty string remotely", async () => {
    mockExistingState([existingState({
      values: [
        { booleanValue: null, dateValue: new Date("2026-08-22T00:00:00.000Z"), decimalValue: null, entityFieldId: "date_field", integerValue: null, jsonValue: null, textValue: null },
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "operational_field", integerValue: null, jsonValue: null, textValue: "   " },
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "availability_field", integerValue: null, jsonValue: null, textValue: "disponible" },
      ],
    })]);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          recordId: "state_existing",
          result: "UPDATED",
        },
      },
    });
    expect(tx.entityRecord.update).toHaveBeenCalled();
  });

  it("keeps an unresolvable remote state value as a conflict", async () => {
    mockExistingState([existingState({
      values: [
        { booleanValue: null, dateValue: new Date("2026-08-22T00:00:00.000Z"), decimalValue: null, entityFieldId: "date_field", integerValue: null, jsonValue: null, textValue: null },
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "operational_field", integerValue: null, jsonValue: null, textValue: "legacy_operational_value" },
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "availability_field", integerValue: null, jsonValue: null, textValue: "disponible" },
      ],
    })]);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          result: "CONFLICT",
          differences: [
            {
              currentValue: "legacy_operational_value",
              existingOptionId: null,
              fieldId: "operational_field",
              kind: "state",
              requestedOptionId: "operational_ok",
            },
          ],
        },
      },
    });
    expect(tx.entityRecord.update).not.toHaveBeenCalled();
  });

  it("updates current state with overwrite and expectedUpdatedAt", async () => {
    mockExistingState([existingState()]);

    const result = await saveStateUpdateWorkflow(saveBody({
      expectedUpdatedAt: "2026-08-22T12:00:00.000Z",
      overwrite: true,
      states: { operational_field: "operational_down" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          recordId: "state_existing",
          result: "UPDATED",
          updatedAt: "2026-08-22T12:30:00.000Z",
        },
      },
    });
    expect(tx.entityValue.deleteMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        entityFieldId: expect.objectContaining({
          in: ["operational_field"],
        }),
      }),
    }));
    expect(tx.entityRecord.update).toHaveBeenCalled();
  });

  it("replays the stored state-update response for the same clientRequestId and payload", async () => {
    const replayData = {
      appView: { id: "view_state", name: "Estado equipos", slug: "estado-equipos" },
      result: {
        recordId: "state_new",
        result: "CREATED",
        subjectRecordId: "equipment_1",
        updatedAt: "2026-08-22T12:10:00.000Z",
      },
    };

    vi.mocked(prisma.apiIdempotencyKey.create).mockRejectedValueOnce(idempotencyUniqueError());
    vi.mocked(prisma.apiIdempotencyKey.findUnique).mockResolvedValueOnce({
      requestHash: "d57f9fef9f4edc4236bf07ecbe4a820a3ec0da57fce9a19afb558f14994686e3",
      responseBody: replayData,
    } as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "request_1",
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toEqual({ ok: true, data: replayData });
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it("rejects reuse of a state-update idempotency key with another payload", async () => {
    vi.mocked(prisma.apiIdempotencyKey.create).mockRejectedValueOnce(idempotencyUniqueError());
    vi.mocked(prisma.apiIdempotencyKey.findUnique).mockResolvedValueOnce({
      requestHash: "different",
      responseBody: null,
    } as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "request_1",
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({ ok: false, response: expect.objectContaining({ status: 409 }) });
    await expect(result.ok ? null : result.response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REUSED" },
      ok: false,
    });
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
  });

  it("allows conflict resolution with a new clientRequestId while rejecting changed payload for the original key", async () => {
    mockExistingState([existingState()]);

    const conflictResult = await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "conflict_key",
      states: { operational_field: "operational_down" },
    }));
    const originalHash = vi.mocked(prisma.apiIdempotencyKey.create).mock.calls[0]?.[0]?.data?.requestHash;

    expect(conflictResult).toMatchObject({
      ok: true,
      data: { result: { result: "CONFLICT" } },
    });
    expect(tx.entityRecord.update).not.toHaveBeenCalled();
    expect(tx.apiIdempotencyKey.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        responseBody: expect.objectContaining({ result: expect.objectContaining({ result: "CONFLICT" }) }),
      }),
    }));

    const overwriteResult = await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "overwrite_key",
      expectedUpdatedAt: "2026-08-22T12:00:00.000Z",
      overwrite: true,
      states: { operational_field: "operational_down" },
    }));

    expect(overwriteResult).toMatchObject({
      ok: true,
      data: { result: { result: "UPDATED", recordId: "state_existing" } },
    });
    expect(tx.entityRecord.update).toHaveBeenCalledTimes(1);

    vi.mocked(prisma.apiIdempotencyKey.create).mockRejectedValueOnce(idempotencyUniqueError());
    vi.mocked(prisma.apiIdempotencyKey.findUnique).mockResolvedValueOnce({
      requestHash: originalHash,
      responseBody: null,
    } as never);

    const reusedKeyResult = await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "conflict_key",
      expectedUpdatedAt: "2026-08-22T12:00:00.000Z",
      overwrite: true,
      states: { operational_field: "operational_down" },
    }));

    expect(reusedKeyResult).toMatchObject({ ok: false, response: expect.objectContaining({ status: 409 }) });
    await expect(reusedKeyResult.ok ? null : reusedKeyResult.response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REUSED" },
      ok: false,
    });
  });

  it("stores a durable state-update response after a new idempotent mutation", async () => {
    const result = await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "request_1",
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({ ok: true });
    expect(tx.apiIdempotencyKey.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        entityRecordId: "state_new",
        responseBody: expect.objectContaining({
          result: expect.objectContaining({
            recordId: "state_new",
            updatedAt: "2026-08-22T12:10:00.000Z",
          }),
        }),
      }),
    }));
  });

  it("persists replayable UNCHANGED, CONFLICT, and functional ERROR results", async () => {
    mockExistingState([existingState()]);

    await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "unchanged_key",
      states: { operational_field: "operational_ok" },
    }));
    await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "conflict_key",
      states: { operational_field: "operational_down" },
    }));
    await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "error_key",
      states: { operational_field: "missing_option" },
    }));

    expect(tx.apiIdempotencyKey.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        entityRecordId: "state_existing",
        responseBody: expect.objectContaining({ result: expect.objectContaining({ result: "UNCHANGED" }) }),
      }),
    }));
    expect(tx.apiIdempotencyKey.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        entityRecordId: "state_existing",
        responseBody: expect.objectContaining({ result: expect.objectContaining({ result: "CONFLICT" }) }),
      }),
    }));
    expect(tx.apiIdempotencyKey.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        entityRecordId: null,
        responseBody: expect.objectContaining({ result: expect.objectContaining({ result: "ERROR" }) }),
      }),
    }));
  });

  it("does not replay or rewrite an incomplete legacy idempotency row", async () => {
    vi.mocked(prisma.apiIdempotencyKey.create).mockRejectedValueOnce(idempotencyUniqueError());
    vi.mocked(prisma.apiIdempotencyKey.findUnique).mockResolvedValue({
      requestHash: "d57f9fef9f4edc4236bf07ecbe4a820a3ec0da57fce9a19afb558f14994686e3",
      responseBody: null,
    } as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "request_1",
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({ ok: false, response: expect.objectContaining({ status: 409 }) });
    await expect(result.ok ? null : result.response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_RESULT_UNAVAILABLE" },
      ok: false,
    });
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it("rejects an invalid stored responseBody without rerunning writes", async () => {
    vi.mocked(prisma.apiIdempotencyKey.create).mockRejectedValueOnce(idempotencyUniqueError());
    vi.mocked(prisma.apiIdempotencyKey.findUnique).mockResolvedValueOnce({
      requestHash: "d57f9fef9f4edc4236bf07ecbe4a820a3ec0da57fce9a19afb558f14994686e3",
      responseBody: { result: { result: "CREATED" } },
    } as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      clientRequestId: "request_1",
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({ ok: false, response: expect.objectContaining({ status: 409 }) });
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
  });

  it("keeps one append record for concurrent identical idempotent requests", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        historyMode: "append",
        uniqueness: { mode: "none" },
      },
    }) as never);

    let storedHash = "";
    let storedResponse: unknown = null;
    vi.mocked(prisma.apiIdempotencyKey.create).mockImplementation((async (args: { data?: { requestHash?: string } }) => {
      if (!storedHash) {
        storedHash = args.data?.requestHash ?? "";
        return { id: "idem_1" } as never;
      }
      throw idempotencyUniqueError();
    }) as never);
    vi.mocked(prisma.apiIdempotencyKey.findUnique).mockImplementation((async () => ({
      requestHash: storedHash,
      responseBody: storedResponse,
    })) as never);
    tx.apiIdempotencyKey.update.mockImplementation(async (args: { data?: { responseBody?: unknown } }) => {
      storedResponse = args.data?.responseBody;
      return { id: "idem_1" } as never;
    });

    const [first, second] = await Promise.all([
      saveStateUpdateWorkflow(saveBody({
        clientRequestId: "append_key",
        states: { operational_field: "operational_ok" },
      })),
      saveStateUpdateWorkflow(saveBody({
        clientRequestId: "append_key",
        states: { operational_field: "operational_ok" },
      })),
    ]);

    expect(first).toMatchObject({ ok: true, data: { result: { recordId: "state_new", result: "CREATED" } } });
    expect(second).toEqual(first);
    expect(tx.entityRecord.create).toHaveBeenCalledTimes(1);
    expect(tx.auditEvent.create).toHaveBeenCalledTimes(1);
  });

  it("rejects concurrent idempotency-key reuse with a different payload without a second mutation", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        historyMode: "append",
        uniqueness: { mode: "none" },
      },
    }) as never);

    let storedHash = "";
    vi.mocked(prisma.apiIdempotencyKey.create).mockImplementation((async (args: { data?: { requestHash?: string } }) => {
      if (!storedHash) {
        storedHash = args.data?.requestHash ?? "";
        return { id: "idem_1" } as never;
      }
      throw idempotencyUniqueError();
    }) as never);
    vi.mocked(prisma.apiIdempotencyKey.findUnique).mockImplementation((async () => ({
      requestHash: storedHash,
      responseBody: null,
    })) as never);

    const [first, second] = await Promise.all([
      saveStateUpdateWorkflow(saveBody({
        clientRequestId: "append_key",
        states: { operational_field: "operational_ok" },
      })),
      saveStateUpdateWorkflow(saveBody({
        clientRequestId: "append_key",
        states: { operational_field: "operational_down" },
      })),
    ]);

    expect(first).toMatchObject({ ok: true, data: { result: { result: "CREATED" } } });
    expect(second).toMatchObject({ ok: false, response: expect.objectContaining({ status: 409 }) });
    await expect(second.ok ? null : second.response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REUSED" },
      ok: false,
    });
    expect(tx.entityRecord.create).toHaveBeenCalledTimes(1);
    expect(tx.auditEvent.create).toHaveBeenCalledTimes(1);
  });

  it("returns UNCHANGED only when requested extra values also match", async () => {
    mockExistingState([existingState({
      values: [
        ...existingState().values,
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "observation_field", integerValue: null, jsonValue: null, textValue: "Sin novedad" },
      ],
    })]);

    const same = await saveStateUpdateWorkflow(saveBody({
      extraValues: { observation_field: "Sin novedad" },
      states: { operational_field: "operational_ok" },
    }));
    const different = await saveStateUpdateWorkflow(saveBody({
      extraValues: { observation_field: "Revisar en terreno" },
      states: { operational_field: "operational_ok" },
    }));

    expect(same).toMatchObject({
      ok: true,
      data: { result: { result: "UNCHANGED", updatedAt: "2026-08-22T12:00:00.000Z" } },
    });
    expect(different).toMatchObject({
      ok: true,
      data: {
        result: {
          result: "CONFLICT",
          differences: [
            {
              fieldId: "observation_field",
              kind: "extra",
              currentValue: "Sin novedad",
              requestedValue: "Revisar en terreno",
            },
          ],
        },
      },
    });
  });

  it("clears explicit null extras with overwrite and preserves omitted extras", async () => {
    mockExistingState([existingState({
      values: [
        ...existingState().values,
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "observation_field", integerValue: null, jsonValue: null, textValue: "Sin novedad" },
      ],
    })]);

    const omitted = await saveStateUpdateWorkflow(saveBody({
      expectedUpdatedAt: "2026-08-22T12:00:00.000Z",
      overwrite: true,
      states: { operational_field: "operational_down" },
    }));
    const cleared = await saveStateUpdateWorkflow(saveBody({
      expectedUpdatedAt: "2026-08-22T12:00:00.000Z",
      extraValues: { observation_field: null },
      overwrite: true,
      states: { operational_field: "operational_down" },
    }));

    expect(omitted).toMatchObject({ ok: true, data: { result: { result: "UPDATED" } } });
    expect(tx.entityValue.deleteMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ entityFieldId: { in: ["operational_field"] } }),
    }));
    expect(cleared).toMatchObject({ ok: true, data: { result: { result: "UPDATED" } } });
    expect(tx.entityValue.deleteMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ entityFieldId: { in: ["operational_field", "observation_field"] } }),
    }));
  });

  it("compares SELECT extras by canonical option id", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        extraFieldIds: ["condition_field"],
      },
    }) as never);
    mockExistingState([existingState({
      values: [
        ...existingState().values,
        { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "condition_field", integerValue: null, jsonValue: null, textValue: "condition_ok" },
      ],
    })]);

    const result = await saveStateUpdateWorkflow(saveBody({
      extraValues: { condition_field: "condition_bad" },
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          result: "CONFLICT",
          differences: [
            {
              fieldId: "condition_field",
              kind: "extra",
              currentValue: "condition_ok",
              requestedValue: "condition_bad",
            },
          ],
        },
      },
    });
  });

  it("compares RELATION extras by target record id", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        extraFieldIds: ["location_field"],
      },
    }) as never);
    entityRecordCount.mockResolvedValue(1 as never);
    mockExistingState([existingState({
      outgoingRelations: [
        { sourceFieldId: "subject_field", targetRecordId: "equipment_1" },
        { sourceFieldId: "location_field", targetRecordId: "location_a" },
      ],
    })]);

    const result = await saveStateUpdateWorkflow(saveBody({
      extraValues: { location_field: "location_b" },
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          result: "CONFLICT",
          differences: [
            {
              fieldId: "location_field",
              kind: "extra",
              currentValue: ["location_a"],
              requestedValue: ["location_b"],
            },
          ],
        },
      },
    });
  });

  it("returns structured diagnostics for invalid SELECT extra values", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        ...stateConfig(),
        extraFieldIds: ["condition_field"],
      },
    }) as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      extraValues: { condition_field: "condition_option_id" },
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: false,
      response: expect.objectContaining({ status: 400 }),
    });
    await expect(result.ok ? null : result.response.json()).resolves.toMatchObject({
      ok: false,
      error: {
        code: "INVALID_FIELD_VALUE",
        details: {
          entityTypeId: "equipment_state",
          fields: [
            {
              expectedType: "FIELD_OPTION_VALUE",
              expectedValues: ["condition_ok", "condition_bad"],
              fieldId: "condition_field",
              fieldLabel: "Condición",
              fieldType: "SELECT",
              messages: ["La opción seleccionada no es válida."],
              rejectedValue: "condition_option_id",
              source: "extra",
            },
          ],
        },
      },
    });
  });

  it("normalizes attendance AppViews to the state-update config shape", () => {
    expect(normalizeStateUpdateCompatibleConfig(attendanceConfig())).toEqual({
      type: "WORKFLOW",
      workflowKey: "state-update",
      attendanceRepetitionPolicy: "ONE_PER_DAY",
      sourceEntityTypeId: "people",
      targetEntityTypeId: "attendance",
      subjectFieldId: "person_field",
      stateFields: [{ fieldId: "status_field", required: true, defaultOptionId: "present_option" }],
      extraFieldIds: ["observation_field"],
      dateFieldId: "date_field",
      uniqueness: { mode: "subject-date" },
      historyMode: "update-current",
    });
  });

  it("accepts an attendance AppView through the generic state-update GET", async () => {
    useAttendanceRuntime();

    const result = await getStateUpdateWorkflow(query({
      appViewId: "view_attendance",
      subjectRecordId: "person_1",
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        appView: { id: "view_attendance" },
        stateFields: [
          {
            field: { id: "status_field", name: "Estado" },
            options: [
              { optionId: "present_option", label: "Presente" },
              { optionId: "late_option", label: "Atraso" },
              { optionId: "absent_option", label: "Ausente" },
            ],
          },
        ],
        extraFields: [{ id: "observation_field", name: "Observación" }],
        subjectEntityType: { id: "people" },
        targetEntityType: { id: "attendance" },
      },
    });
  });

  it("creates attendance via the generic state-update POST", async () => {
    useAttendanceRuntime();

    const result = await saveStateUpdateWorkflow(attendanceSaveBody({
      states: { status_field: "present_option" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: { result: { recordId: "state_new", result: "CREATED", subjectRecordId: "person_1" } },
    });
    expect(tx.entityRecord.create).toHaveBeenCalled();
    expect(tx.entityRelation.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: [
        {
          sourceFieldId: "person_field",
          sourceRecordId: "state_new",
          targetRecordId: "person_1",
        },
      ],
      skipDuplicates: true,
    }));
  });

  it("does not create attendance when the subject person is not a remote source record", async () => {
    useAttendanceRuntime();
    entityRecordFindMany.mockImplementation((async (args: { where?: { entityTypeId?: string } }) => {
      if (args.where?.entityTypeId === "people") return [] as never;
      return [] as never;
    }) as never);

    const result = await saveStateUpdateWorkflow(attendanceSaveBody({
      states: { status_field: "present_option" },
      subjectRecordId: "local_only_person",
    }));

    expect(result).toMatchObject({
      ok: true,
      data: { result: { code: "INVALID_SUBJECT", result: "ERROR", subjectRecordId: "local_only_person" } },
    });
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
    expect(tx.entityRelation.createMany).not.toHaveBeenCalled();
  });

  it("returns UNCHANGED for the same attendance state through the generic POST", async () => {
    useAttendanceRuntime([existingAttendanceState()]);

    const result = await saveStateUpdateWorkflow(attendanceSaveBody({
      states: { status_field: "present_option" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: { result: { recordId: "attendance_existing", result: "UNCHANGED", subjectRecordId: "person_1" } },
    });
    expect(tx.entityRecord.update).not.toHaveBeenCalled();
    expect(tx.entityRelation.deleteMany).not.toHaveBeenCalled();
    expect(tx.entityRelation.createMany).not.toHaveBeenCalled();
  });

  it("returns CONFLICT for a different attendance state through the generic POST", async () => {
    useAttendanceRuntime([existingAttendanceState()]);

    const result = await saveStateUpdateWorkflow(attendanceSaveBody({
      states: { status_field: "absent_option" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: {
        result: {
          result: "CONFLICT",
          differences: [
            {
              fieldId: "status_field",
              kind: "state",
              existingOptionId: "present_option",
              requestedOptionId: "absent_option",
            },
          ],
        },
      },
    });
    expect(tx.entityRecord.update).not.toHaveBeenCalled();
  });

  it("updates attendance with overwrite through the generic state-update POST", async () => {
    useAttendanceRuntime([existingAttendanceState()]);

    const result = await saveStateUpdateWorkflow(attendanceSaveBody({
      expectedUpdatedAt: "2026-08-22T12:00:00.000Z",
      overwrite: true,
      states: { status_field: "absent_option" },
    }));

    expect(result).toMatchObject({
      ok: true,
      data: { result: { recordId: "state_existing", result: "UPDATED", subjectRecordId: "person_1" } },
    });
    expect(tx.entityRecord.update).toHaveBeenCalled();
    expect(tx.entityRelation.deleteMany).not.toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ sourceFieldId: "person_field" }),
    }));
    expect(tx.entityRelation.createMany).not.toHaveBeenCalled();
  });

  it("replays idempotent attendance creation without duplicating the person relation", async () => {
    useAttendanceRuntime();
    const replayData = {
      appView: { id: "view_attendance", name: "Tomar asistencia", slug: "asistencia" },
      result: {
        recordId: "state_new",
        result: "CREATED",
        subjectRecordId: "person_1",
        updatedAt: "2026-08-22T12:10:00.000Z",
      },
    };

    let requestHash = "";
    vi.mocked(prisma.apiIdempotencyKey.create).mockImplementationOnce((async (args: { data?: { requestHash?: string } }) => {
      requestHash = args.data?.requestHash ?? "";
      throw idempotencyUniqueError();
    }) as never);
    vi.mocked(prisma.apiIdempotencyKey.findUnique).mockImplementationOnce((async () => ({
      requestHash,
      responseBody: replayData,
    })) as never);

    const result = await saveStateUpdateWorkflow(attendanceSaveBody({
      clientRequestId: "attendance_replay",
      states: { status_field: "present_option" },
    }));

    expect(result).toEqual({ ok: true, data: replayData });
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
    expect(tx.entityRelation.createMany).not.toHaveBeenCalled();
  });

  it("keeps INVALID_WORKFLOW for workflows not compatible with state-update", async () => {
    appViewFindFirst.mockResolvedValue(appView({
      config: {
        workflowKey: "inspection",
        sourceEntityTypeId: "equipment",
        targetEntityTypeId: "equipment_state",
      },
    }) as never);

    const result = await saveStateUpdateWorkflow(saveBody({
      states: { operational_field: "operational_ok" },
    }));

    expect(result).toMatchObject({
      ok: false,
      response: expect.objectContaining({ status: 400 }),
    });
    await expect(result.ok ? null : result.response.json()).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_WORKFLOW" },
    });
  });
});

function query(overrides: Partial<Parameters<typeof getStateUpdateWorkflow>[0]> = {}) {
  return {
    appViewId: "view_state",
    contractId: "contract_1",
    date: "2026-08-22",
    userId: "user_1",
    ...overrides,
  };
}

function saveBody(body: Record<string, unknown>) {
  return {
    appId: "app_1",
    appViewId: "view_state",
    body: {
      date: "2026-08-22",
      subjectRecordId: "equipment_1",
      ...body,
    },
    contractId: "contract_1",
    userId: "user_1",
  };
}

function appView(overrides: Record<string, unknown> = {}) {
  return {
    config: stateConfig(),
    id: "view_state",
    name: "Estado equipos",
    slug: "estado-equipos",
    type: "WORKFLOW",
    ...overrides,
  };
}

function attendanceAppView(overrides: Record<string, unknown> = {}) {
  return {
    config: attendanceConfig(),
    id: "view_attendance",
    name: "Tomar asistencia",
    slug: "asistencia",
    type: "WORKFLOW",
    ...overrides,
  };
}

function stateConfig() {
  return {
    workflowKey: "state-update",
    sourceEntityTypeId: "equipment",
    targetEntityTypeId: "equipment_state",
    subjectFieldId: "subject_field",
    stateFields: [
      { fieldId: "operational_field", required: true, defaultOptionId: "operational_ok" },
      { fieldId: "availability_field", required: false },
    ],
    extraFieldIds: ["observation_field"],
    dateFieldId: "date_field",
    uniqueness: { mode: "subject-date" },
    historyMode: "update-current",
  };
}

function attendanceConfig() {
  return {
    type: "WORKFLOW" as const,
    workflowKey: "attendance" as const,
    sourceEntityTypeId: "people",
    targetEntityTypeId: "attendance",
    personFieldId: "person_field",
    dateFieldId: "date_field",
    statusFieldId: "status_field",
    defaultCheckInOptionId: "present_option",
    observationFieldId: "observation_field",
  };
}

describe("configurable extra metadata and values", () => {
  it("accepts MULTISELECT extras with canonical values and exposes all options", async () => {
    appViewFindFirst.mockResolvedValue(appView({ config: { ...stateConfig(), extraFieldIds: ["tags_field"] } }) as never);
    const read = await getStateUpdateWorkflow(query());
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.data.extraFields).toEqual([expect.objectContaining({ id: "tags_field", type: "MULTISELECT", options: [expect.objectContaining({ id: "tag_one", value: "etiqueta", label: "Etiqueta" })] })]);
  });
  it("writes canonical multiple values through the real mutation builder", async () => {
    appViewFindFirst.mockResolvedValue(appView({ config: { ...stateConfig(), extraFieldIds: ["tags_field"] } }) as never);
    const saved = await saveStateUpdateWorkflow(saveBody({ states: { operational_field: "operational_ok" }, extraValues: { tags_field: ["etiqueta"] } }));
    expect(saved.ok).toBe(true);
    if (saved.ok) expect(saved.data.result.result).toBe("CREATED");
    expect(tx.entityValue.createMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.arrayContaining([expect.objectContaining({ entityFieldId: "tags_field", jsonValue: ["etiqueta"] })]) }));
  });
  it("serializes relation metadata and labels without altering remote IDs", async () => {
    appViewFindFirst.mockResolvedValue(appView({ config: { ...stateConfig(), extraFieldIds: ["location_field"] } }) as never);
    const read = await getStateUpdateWorkflow(query());
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.data.extraFields).toEqual([expect.objectContaining({ id: "location_field", config: expect.objectContaining({ relation: { targetEntityTypeId: "equipment", relationKind: "ONE" } }) })]);
  });
});

function sourceEntityType() {
  return {
    fields: [field("name_field", "nombre", "Nombre", "TEXT", { searchable: true })],
    id: "equipment",
    name: "Equipos",
  };
}

function targetEntityType() {
  return {
    fields: [
      field("subject_field", "equipo", "Equipo", "RELATION", {
        config: { targetEntityTypeId: "equipment", relationKind: "ONE" },
      }),
      field("date_field", "fecha", "Fecha", "DATE"),
      field("operational_field", "operacional", "Estado operacional", "SELECT", {
        options: [
          option("operational_ok", "Operativo", "operativo"),
          option("operational_down", "Detenido", "detenido"),
        ],
      }),
      field("availability_field", "disponibilidad", "Disponibilidad", "SELECT", {
        required: false,
        options: [
          option("availability_yes", "Disponible", "disponible"),
          option("availability_no", "No disponible", "no_disponible"),
        ],
      }),
      field("revision_field", "revision", "Revisión", "TEXT"),
      field("counter_field", "contador", "Contador", "INTEGER"),
      field("reviewed_on_field", "revisado_el", "Revisado el", "DATE"),
      field("approved_field", "aprobado", "Aprobado", "BOOLEAN"),
      field("score_field", "puntaje", "Puntaje", "DECIMAL"),
      field("observation_field", "observacion", "Observación", "TEXTAREA", { required: false }),
      field("condition_field", "condicion", "Condición", "SELECT", {
        required: false,
        options: [
          option("condition_ok_option", "OK", "condition_ok"),
          option("condition_bad_option", "Mala", "condition_bad"),
        ],
      }),
      field("location_field", "ubicacion", "Ubicación", "RELATION", {
        config: { targetEntityTypeId: "equipment", relationKind: "ONE" },
        required: false,
      }),
      field("tags_field", "etiquetas", "Etiquetas", "MULTISELECT", {
        options: [option("tag_one", "Etiqueta", "etiqueta")],
        required: false,
      }),
    ],
    id: "equipment_state",
    name: "Estados equipo",
  };
}

function attendanceSourceEntityType() {
  return {
    fields: [field("person_name_field", "nombre", "Nombre", "TEXT", {
      entityTypeId: "people",
      searchable: true,
    })],
    id: "people",
    name: "Personas",
  };
}

function attendanceTargetEntityType() {
  return {
    fields: [
      field("person_field", "persona", "Persona", "RELATION", {
        config: { targetEntityTypeId: "people", relationKind: "ONE" },
        entityTypeId: "attendance",
      }),
      field("date_field", "fecha", "Fecha", "DATE", { entityTypeId: "attendance" }),
      field("status_field", "estado", "Estado", "SELECT", {
        entityTypeId: "attendance",
        options: [
          option("present_option", "Presente", "PRESENTE"),
          option("late_option", "Atraso", "ATRASO"),
          option("absent_option", "Ausente", "AUSENTE"),
        ],
      }),
      field("observation_field", "observacion", "Observación", "TEXTAREA", {
        entityTypeId: "attendance",
        required: false,
      }),
    ],
    id: "attendance",
    name: "Asistencias",
  };
}

function field(
  id: string,
  key: string,
  name: string,
  type: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    config: null,
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    description: null,
    entityTypeId: id === "name_field" ? "equipment" : "equipment_state",
    id,
    isActive: true,
    isUnique: false,
    key,
    multiple: false,
    name,
    options: [],
    required: true,
    searchable: false,
    sortOrder: 0,
    type,
    updatedAt: new Date("2026-08-01T00:00:00.000Z"),
    ...overrides,
  };
}

function option(id: string, label: string, value: string) {
  return { id, isActive: true, label, sortOrder: 0, value };
}

function defaultRecordFindMany(records: Array<ReturnType<typeof existingState>> = []) {
  return (async (args: { where?: { entityTypeId?: string; id?: { in?: string[] } | string } }) => {
    if (args.where?.entityTypeId === "equipment") {
      return [{ displayName: "Excavadora", id: "equipment_1" }] as never;
    }

    if (
      args.where?.id &&
      typeof args.where.id === "object" &&
      args.where.id.in?.includes("location_b")
    ) {
      return [{
        displayName: "Ubicación B",
        entityType: {
          contractId: "contract_1",
          id: "equipment",
          name: "Equipos",
        },
        entityTypeId: "equipment",
        id: "location_b",
      }] as never;
    }

    return records as never;
  }) as never;
}

function attendanceRecordFindMany(records: Array<ReturnType<typeof existingAttendanceState>> = []) {
  return (async (args: { where?: { entityTypeId?: string; id?: string } }) => {
    if (args.where?.entityTypeId === "people") {
      return [{ displayName: "Persona 1", id: "person_1" }] as never;
    }

    return records as never;
  }) as never;
}

function mockExistingState(records: Array<ReturnType<typeof existingState>>) {
  entityRecordFindMany.mockImplementation(defaultRecordFindMany(records));
}

function useAttendanceRuntime(records: Array<ReturnType<typeof existingAttendanceState>> = []) {
  appViewFindFirst.mockResolvedValue(attendanceAppView() as never);
  entityTypeFindFirst.mockImplementation((async (args: { where?: { id?: string } }) => {
    if (args.where?.id === "people") return attendanceSourceEntityType() as never;
    if (args.where?.id === "attendance") return attendanceTargetEntityType() as never;
    return null;
  }) as never);
  entityRecordFindMany.mockImplementation(attendanceRecordFindMany(records));
}

function attendanceSaveBody(body: Record<string, unknown>) {
  return {
    appId: "app_1",
    appViewId: "view_attendance",
    body: {
      date: "2026-08-22",
      subjectRecordId: "person_1",
      ...body,
    },
    contractId: "contract_1",
    userId: "user_1",
  };
}

function existingState(overrides: Record<string, unknown> = {}) {
  return {
    displayName: "Excavadora · 22-08-2026",
    id: "state_existing",
    outgoingRelations: [{ sourceFieldId: "subject_field", targetRecordId: "equipment_1" }],
    updatedAt: new Date("2026-08-22T12:00:00.000Z"),
    values: [
      { booleanValue: null, dateValue: new Date("2026-08-22T00:00:00.000Z"), decimalValue: null, entityFieldId: "date_field", integerValue: null, jsonValue: null, textValue: null },
      { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "operational_field", integerValue: null, jsonValue: null, textValue: "operativo" },
      { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "availability_field", integerValue: null, jsonValue: null, textValue: "disponible" },
    ],
    ...overrides,
  };
}

function latestStateRecord({
  id,
  subjectDisplayName,
  subjectRecordId,
}: {
  id: string;
  subjectDisplayName: string;
  subjectRecordId: string;
}) {
  return existingState({
    id,
    outgoingRelations: [{
      sourceFieldId: "subject_field",
      targetRecord: { displayName: subjectDisplayName, id: subjectRecordId },
      targetRecordId: subjectRecordId,
    }],
  });
}

function existingAttendanceState() {
  return {
    displayName: "Persona 1 · 22-08-2026",
    id: "attendance_existing",
    outgoingRelations: [{ sourceFieldId: "person_field", targetRecordId: "person_1" }],
    updatedAt: new Date("2026-08-22T12:00:00.000Z"),
    values: [
      { booleanValue: null, dateValue: new Date("2026-08-22T00:00:00.000Z"), decimalValue: null, entityFieldId: "date_field", integerValue: null, jsonValue: null, textValue: null },
      { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "status_field", integerValue: null, jsonValue: null, textValue: "PRESENTE" },
      { booleanValue: null, dateValue: null, decimalValue: null, entityFieldId: "observation_field", integerValue: null, jsonValue: null, textValue: null },
    ],
  };
}

function idempotencyUniqueError() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    clientVersion: "test",
    code: "P2002",
    meta: { target: ["externalAppId", "operation", "clientRequestId"] },
  });
}

describe("configurable SELECT extra contract", () => {
  function mockSelectExtra() {
    const extra = field("choice_extra", "choice_key", "Campo configurable sintético", "SELECT", {
      required: false,
      multiple: false,
      config: { display: { showInClient: true, showInList: true } },
      options: [
        option("opt_alpha", "Opción sintética Alfa", "ALPHA"),
        option("opt_beta", "Opción sintética Beta", "BETA"),
        option("opt_gamma", "Opción sintética Gamma", "GAMMA"),
      ],
    });
    const target = targetEntityType();
    target.fields.push(extra);
    entityTypeFindFirst.mockImplementation((async (args: { where?: { id?: string } }) =>
      args.where?.id === "equipment" ? sourceEntityType() : target) as never);
    appViewFindFirst.mockResolvedValue(appView({ config: {
      ...stateConfig(), extraFieldIds: [extra.id], stateFields: [{ fieldId: "revision_field", required: false }],
    } }) as never);
    const row = latestStateRecord({ id: "synthetic_event", subjectDisplayName: "Sujeto sintético", subjectRecordId: "equipment_1" });
    row.values.push({ entityFieldId: extra.id, textValue: "ALPHA", jsonValue: null } as never);
    entityRecordFindMany.mockImplementation(defaultRecordFindMany([row]));
    queryRaw.mockResolvedValueOnce([{ total: BigInt(1) }] as never).mockResolvedValueOnce([{ id: row.id }] as never);
    return extra;
  }

  it("exposes configured options and cardinality to the shared form (archived RED)", async () => {
    mockSelectExtra();
    const result = await getStateUpdateWorkflow(query({ search: "sintético" }));
    expect(result.ok).toBe(true);
    if (!result.ok) throw Error("Fixture failed");
    expect(result.data.extraFields[0]).toMatchObject({ multiple: false, options: [
      { id: "opt_alpha", value: "ALPHA", label: "Opción sintética Alfa" },
      { id: "opt_beta", value: "BETA", label: "Opción sintética Beta" },
      { id: "opt_gamma", value: "GAMMA", label: "Opción sintética Gamma" },
    ] });
  });

  it("returns the canonical SELECT extra value instead of the option ID (archived RED)", async () => {
    mockSelectExtra();
    const result = await getStateUpdateWorkflow(query({ search: "sintético" }));
    expect(result.ok).toBe(true);
    if (!result.ok) throw Error("Fixture failed");
    expect(result.data.latest.items[0].extraValues.choice_extra).toBe("ALPHA");
    expect(result.data.latest.items[0].extraValuesFormat).toBe("field-value");
  });

  it("retains inactive option metadata for historical reads without enabling it", async () => {
    const extra = mockSelectExtra();
    (extra.options as Array<{ isActive: boolean }>)[0].isActive = false;
    const result = await getStateUpdateWorkflow(query({ search: "sintético" }));
    expect(result.ok).toBe(true);
    if (!result.ok) throw Error("Fixture failed");
    expect(result.data.extraFields[0]).toMatchObject({ options: [
      { id: "opt_alpha", value: "ALPHA", label: "Opción sintética Alfa", active: false },
      { id: "opt_beta", active: true }, { id: "opt_gamma", active: true },
    ] });
    expect(result.data.latest.items[0].extraValues.choice_extra).toBe("ALPHA");
  });
});


describe("disabled schedule compatibility boundary", () => {
  it.each([
    { schedule: { schemaVersion: 1, bindingId: "binding", revisionId: "r1", revisionDigest: "digest" } },
    { scheduleApplication: { kind: "legacy" } },
    { schedule: null },
    { scheduleApplication: null },
    { schedule: { schemaVersion: 999 } },
  ])("rejects schedule metadata before reserving idempotency or mutating content: %j", async (metadata) => {
    const result = await saveStateUpdateWorkflow(saveBody({ states: { operational_field: "operational_ok" }, ...metadata, clientRequestId: "rejected-schedule-command" }));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Schedule must remain disabled");
    expect(result.response.status).toBe(400);
    expect(await result.response.json()).toMatchObject({ error: { code: "SCHEDULE_NOT_SUPPORTED" } });
    expect(prisma.apiIdempotencyKey.findUnique).not.toHaveBeenCalled();
    expect(prisma.apiIdempotencyKey.create).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(tx.entityRecord.create).not.toHaveBeenCalled();
    expect(tx.entityRecord.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});


it("replaying a disabled schedule command repeats the same explicit rejection without a reservation", async () => {
  const request = saveBody({states:{operational_field:"operational_ok"},clientRequestId:"disabled-schedule-replay",schedule:{kind:"legacy"}});
  const results = [await saveStateUpdateWorkflow(request), await saveStateUpdateWorkflow(request)];
  for (const result of results) {
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Schedules remain disabled");
    expect(await result.response.json()).toMatchObject({error:{code:"SCHEDULE_NOT_SUPPORTED"}});
  }
  expect(prisma.apiIdempotencyKey.findUnique).not.toHaveBeenCalled();
  expect(prisma.apiIdempotencyKey.create).not.toHaveBeenCalled();
  expect(transaction).not.toHaveBeenCalled();
});

describe("field-scoped code search reads", () => {
  beforeEach(() => {
    appViewFindFirst.mockResolvedValue(appView({ config: { ...stateConfig(), codeSearch: { fieldId: "name_field" } } }) as never);
  });
  it("limits subjects and latest to the configured field and echoes the executed branch", async () => {
    const result = await getStateUpdateWorkflow(query({ search: "EQ_0001", searchFieldId: "name_field" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({ searchFieldId: "name_field", codeSearchField: { id: "name_field", key: "nombre", type: "TEXT" } });
    expect(entityRecordFindMany.mock.calls[0][0]?.where).toEqual({ entityTypeId: "equipment", values: { some: { entityFieldId: "name_field", textValue: { contains: "EQ\\_0001", mode: "insensitive" } } } });
    expect(queryRaw.mock.calls.some(([sql]) => JSON.stringify(sql).includes("search_value"))).toBe(true);
    expect(tx.entityRecord.create).not.toHaveBeenCalled(); expect(tx.entityRecord.update).not.toHaveBeenCalled();
  });
  it("rejects another field or a conflicting record selector before executing record reads", async () => {
    const invalid = await getStateUpdateWorkflow(query({ search: "test", searchFieldId: "foreign-field" }));
    expect(invalid.ok).toBe(false); expect(entityRecordFindMany).not.toHaveBeenCalled();
    const conflicting = await getStateUpdateWorkflow(query({ search: "test", searchFieldId: "name_field", subjectRecordId: "selected" }));
    expect(conflicting.ok).toBe(false); expect(entityRecordFindMany).not.toHaveBeenCalled();
  });
  it("retains the global search branch when no field is requested", async () => {
    await getStateUpdateWorkflow(query({ search: "test" }));
    expect(entityRecordFindMany.mock.calls[0][0]?.where).toHaveProperty("OR");
  });
});
