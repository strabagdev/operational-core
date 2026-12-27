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

import {
  appViewFieldErrors,
  appViewConfigDiagnostic,
  createAppView,
  friendlyAppViewError,
  getAppViewAdminData,
  getAppViewInput,
  isExpectedAppViewConfigParseError,
  parseAppViewConfig,
  parseAppViewConfigForEditor,
  setAppViewActive,
  updateAppView,
  type PanelConfig,
} from "./app-views";
import { prisma } from "./prisma";

vi.mock("./contracts", () => ({
  getAuthorizedContractAdmin: vi.fn(async (contractId: string) => {
    if (contractId === "blocked_contract") {
      return null;
    }

    return {
      code: contractId,
      description: null,
      id: contractId,
      name: "Contrato",
      organizationId: "org_1",
      slug: contractId,
      status: "ACTIVE",
    };
  }),
}));

vi.mock("./prisma", () => ({
  prisma: {
    $transaction: vi.fn(async (work: (client: unknown) => unknown) => work(prisma)),
    appView: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    entityType: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

const appViewCreate = vi.mocked(prisma.appView.create);
const appViewFindFirst = vi.mocked(prisma.appView.findFirst);
const appViewFindMany = vi.mocked(prisma.appView.findMany);
const appViewUpdate = vi.mocked(prisma.appView.update);
const entityTypeFindFirst = vi.mocked(prisma.entityType.findFirst);
const entityTypeFindMany = vi.mocked(prisma.entityType.findMany);

function entityType(overrides: Record<string, unknown> = {}) {
  return {
    fields: [
      { id: "field_estado", isActive: true, key: "estado", multiple: false, name: "Estado", type: "SELECT" },
      { id: "field_cerrado", isActive: false, key: "cerrado", multiple: false, name: "Cerrado", type: "BOOLEAN" },
    ],
    id: "entity_1",
    name: "Personas",
    ...overrides,
  };
}

function formData(overrides: Record<string, string | string[] | boolean | number | null> = {}) {
  const form = new FormData();
  const values = {
    active: true,
    entityTypeId: "entity_1",
    icon: "",
    name: "Directorio Personas",
    slug: "directorio-personas",
    sortOrder: 0,
    type: "RECORDS",
    ...overrides,
  };

  for (const [key, value] of Object.entries(values)) {
    if (value === null) {
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        form.append(key, item);
      }
      continue;
    }

    if (typeof value === "boolean") {
      if (value) {
        form.set(key, "on");
      }
      continue;
    }

    form.set(key, String(value));
  }

  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  appViewCreate.mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    id: "view_1",
    ...args.data,
  })) as never);
  appViewFindFirst.mockResolvedValue({
    active: true,
    config: { entityTypeId: "entity_1" },
    contractId: "contract_1",
    id: "view_1",
    icon: null,
    name: "Vista",
    slug: "vista",
    sortOrder: 0,
    type: "RECORDS",
  } as never);
  appViewFindMany.mockResolvedValue([] as never);
  appViewUpdate.mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    id: "view_1",
    ...args.data,
  })) as never);
  entityTypeFindFirst.mockResolvedValue(entityType() as never);
  entityTypeFindMany.mockResolvedValue([entityType()] as never);
});

function captureError(callback: () => unknown) {
  try {
    callback();
  } catch (error) {
    return error;
  }

  throw new Error("Expected callback to throw.");
}

describe("AppView config validation", () => {
  it("creates a valid RECORDS view", async () => {
    await createAppView("contract_1", "user_1", getAppViewInput(formData()));

    expect(entityTypeFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ contractId: "contract_1", id: "entity_1" }),
    }));
    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: { entityTypeId: "entity_1" },
        type: "RECORDS",
      }),
    }));
  });

  it("rejects RECORDS with an entity from another contract", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(null);

    await expect(
      createAppView("contract_1", "user_1", getAppViewInput(formData())),
    ).rejects.toThrow("La vista referencia una entidad que no pertenece a este contrato.");
  });

  it("creates a valid WORKFLOW view", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType() as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        sourceEntityTypeId: "people",
        targetEntityTypeId: "attendance",
        personFieldId: "person_field",
        dateFieldId: "date_field",
        statusFieldId: "status_field",
        defaultCheckInOptionId: "present_option",
        contextFieldIds: ["shift_field", "sector_field", "shift_field"],
        observationFieldId: "observation_field",
        type: "WORKFLOW",
        workflowKey: "attendance",
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: {
          workflowKey: "attendance",
          sourceEntityTypeId: "people",
          targetEntityTypeId: "attendance",
          personFieldId: "person_field",
          dateFieldId: "date_field",
          statusFieldId: "status_field",
          defaultCheckInOptionId: "present_option",
          contextFieldIds: ["shift_field", "sector_field"],
          observationFieldId: "observation_field",
        },
        type: "WORKFLOW",
      }),
    }));
  });

  it("rejects WORKFLOW source or target from another contract", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(null);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          sourceEntityTypeId: "people",
          targetEntityTypeId: "foreign",
          personFieldId: "person_field",
          dateFieldId: "date_field",
          statusFieldId: "status_field",
          defaultCheckInOptionId: "present_option",
          type: "WORKFLOW",
          workflowKey: "attendance",
        })),
      ),
    ).rejects.toThrow("La vista referencia una entidad que no pertenece a este contrato.");
  });

  it("rejects attendance context fields that repeat semantic fields", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          sourceEntityTypeId: "people",
          targetEntityTypeId: "attendance",
          personFieldId: "person_field",
          dateFieldId: "date_field",
          statusFieldId: "status_field",
          defaultCheckInOptionId: "present_option",
          contextFieldIds: ["status_field"],
          type: "WORKFLOW",
          workflowKey: "attendance",
        })),
      ),
    ).rejects.toThrow("Los campos de contexto no deben repetir Persona, Fecha, Estado ni Observación.");
  });

  it("rejects an unsupported workflowKey", async () => {
    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          personFieldId: "person_field",
          defaultCheckInOptionId: "present_option",
          sourceEntityTypeId: "people",
          statusFieldId: "status_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "inspection",
        })),
      ),
    ).rejects.toThrow();
  });

  it("rejects attendance when configured field types are incorrect", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType({
        fields: [
          {
            config: { targetEntityTypeId: "people", relationKind: "ONE" },
            id: "person_field",
            isActive: true,
            key: "persona",
            name: "Persona",
            options: [],
            type: "TEXT",
          },
          {
            config: null,
            id: "date_field",
            isActive: true,
            key: "fecha",
            name: "Fecha",
            options: [],
            type: "DATE",
          },
          {
            config: null,
            id: "status_field",
            isActive: true,
            key: "estado",
            name: "Estado",
            options: [
              { isActive: true, value: "PRESENTE" },
              { isActive: true, value: "AUSENTE" },
            ],
            type: "SELECT",
          },
        ],
      }) as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          personFieldId: "person_field",
          defaultCheckInOptionId: "present_option",
          sourceEntityTypeId: "people",
          statusFieldId: "status_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "attendance",
        })),
      ),
    ).rejects.toThrow("El campo Persona debe ser de tipo relación.");
  });

  it("rejects attendance when the relation points to a different source", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType({
        fields: [
          {
            config: { targetEntityTypeId: "equipment", relationKind: "ONE" },
            id: "person_field",
            isActive: true,
            key: "persona",
            name: "Persona",
            options: [],
            type: "RELATION",
          },
          {
            config: null,
            id: "date_field",
            isActive: true,
            key: "fecha",
            name: "Fecha",
            options: [],
            type: "DATE",
          },
          {
            config: null,
            id: "status_field",
            isActive: true,
            key: "estado",
            name: "Estado",
            options: [
              { id: "present_option", isActive: true, value: "PRESENTE" },
              { id: "absent_option", isActive: true, value: "AUSENTE" },
            ],
            type: "SELECT",
          },
        ],
      }) as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          personFieldId: "person_field",
          defaultCheckInOptionId: "present_option",
          sourceEntityTypeId: "people",
          statusFieldId: "status_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "attendance",
        })),
      ),
    ).rejects.toThrow("Este campo debe relacionar Asistencias con Personas.");
  });

  it("accepts attendance relation config saved under a nested relation key", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType({
        fields: [
          attendanceField("person_field", "RELATION", {
            config: { relation: { targetEntityTypeId: "people", relationKind: "ONE" } },
          }),
          attendanceField("date_field", "DATE"),
          attendanceField("status_field", "SELECT", { options: attendanceStatusOptions() }),
        ],
      }) as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        dateFieldId: "date_field",
        personFieldId: "person_field",
        defaultCheckInOptionId: "present_option",
        sourceEntityTypeId: "people",
        statusFieldId: "status_field",
        targetEntityTypeId: "attendance",
        type: "WORKFLOW",
        workflowKey: "attendance",
      })),
    );

    expect(appViewCreate).toHaveBeenCalled();
  });

  it("accepts attendance status with additional options", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType({
        fields: [
          attendanceField("person_field", "RELATION"),
          attendanceField("date_field", "DATE"),
          attendanceField("status_field", "SELECT", {
            options: [
              ...attendanceStatusOptions(),
              { id: "late_option", isActive: true, value: "atraso" },
              { id: "leave_option", isActive: true, value: "permiso" },
              { id: "vacation_option", isActive: true, value: "vacaciones" },
            ],
          }),
        ],
      }) as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        dateFieldId: "date_field",
        personFieldId: "person_field",
        defaultCheckInOptionId: "present_option",
        sourceEntityTypeId: "people",
        statusFieldId: "status_field",
        targetEntityTypeId: "attendance",
        type: "WORKFLOW",
        workflowKey: "attendance",
      })),
    );

    expect(appViewCreate).toHaveBeenCalled();
  });

  it("accepts attendance status options with lowercase values", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType({
        fields: [
          attendanceField("person_field", "RELATION"),
          attendanceField("date_field", "DATE"),
          attendanceField("status_field", "SELECT", {
            options: [
              { id: "present_option", isActive: true, value: "presente" },
              { id: "absent_option", isActive: true, value: "ausente" },
            ],
          }),
        ],
      }) as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        dateFieldId: "date_field",
        personFieldId: "person_field",
        defaultCheckInOptionId: "present_option",
        sourceEntityTypeId: "people",
        statusFieldId: "status_field",
        targetEntityTypeId: "attendance",
        type: "WORKFLOW",
        workflowKey: "attendance",
      })),
    );

    expect(appViewCreate).toHaveBeenCalled();
  });

  it("accepts attendance status options with arbitrary values", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType({
        fields: [
          attendanceField("person_field", "RELATION"),
          attendanceField("date_field", "DATE"),
          attendanceField("status_field", "SELECT", {
            options: [
              { id: "present_option", isActive: true, value: "P" },
              { id: "absent_option", isActive: true, value: "A" },
            ],
          }),
        ],
      }) as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        dateFieldId: "date_field",
        personFieldId: "person_field",
        defaultCheckInOptionId: "present_option",
        sourceEntityTypeId: "people",
        statusFieldId: "status_field",
        targetEntityTypeId: "attendance",
        type: "WORKFLOW",
        workflowKey: "attendance",
      })),
    );

    expect(appViewCreate).toHaveBeenCalled();
  });

  it("rejects attendance when an option id belongs to another field", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          personFieldId: "person_field",
          defaultCheckInOptionId: "foreign_option",
          sourceEntityTypeId: "people",
          statusFieldId: "status_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "attendance",
        })),
      ),
    ).rejects.toThrow("El estado por defecto de checking debe pertenecer al campo Estado y estar activo.");
  });

  it("rejects attendance when an option id is inactive", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType({
        fields: [
          attendanceField("person_field", "RELATION"),
          attendanceField("date_field", "DATE"),
          attendanceField("status_field", "SELECT", {
            options: [
              { id: "present_option", isActive: false, value: "presente" },
              { id: "absent_option", isActive: true, value: "ausente" },
            ],
          }),
        ],
      }) as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          personFieldId: "person_field",
          defaultCheckInOptionId: "present_option",
          sourceEntityTypeId: "people",
          statusFieldId: "status_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "attendance",
        })),
      ),
    ).rejects.toThrow("El estado por defecto de checking debe pertenecer al campo Estado y estar activo.");
  });

  it("accepts attendance with one configured default check-in option", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          personFieldId: "person_field",
          defaultCheckInOptionId: "present_option",
          sourceEntityTypeId: "people",
          statusFieldId: "status_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "attendance",
        })),
      ),
    ).resolves.toBeTruthy();
  });

  it("rejects attendance status when the select allows multiple values", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "people" }) as never)
      .mockResolvedValueOnce(attendanceEntityType({
        fields: [
          attendanceField("person_field", "RELATION"),
          attendanceField("date_field", "DATE"),
          attendanceField("status_field", "SELECT", {
            multiple: true,
            options: attendanceStatusOptions(),
          }),
        ],
      }) as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          personFieldId: "person_field",
          defaultCheckInOptionId: "present_option",
          sourceEntityTypeId: "people",
          statusFieldId: "status_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "attendance",
        })),
      ),
    ).rejects.toThrow("El campo Estado debe ser de selección simple.");
  });


  it.each(["present_option","absent_option",""])("persists changed or removed SELECT default through the existing form contract: %s",async defaultOption=>{
    entityTypeFindFirst.mockResolvedValueOnce(entityType({id:"equipment",name:"Equipos"}) as never).mockResolvedValueOnce(stateUpdateEntityType() as never);
    await createAppView("contract_1","user_1",getAppViewInput(formData({type:"WORKFLOW",workflowKey:"state-update",sourceEntityTypeId:"equipment",targetEntityTypeId:"attendance",subjectFieldId:"person_field",dateFieldId:"date_field",historyMode:"update-current",uniquenessMode:"subject-date",stateFieldIds:["status_field"],requiredStateFieldIds:[],"stateFieldDefaultOptionId:status_field":defaultOption})));
    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({config:expect.objectContaining({stateFields:[{fieldId:"status_field",required:false,defaultOptionId:defaultOption||undefined}]})})}));
  });
  it("rejects a new workflow that cannot satisfy a hidden required entity field",async()=>{
    const target=stateUpdateEntityType();target.fields.push(attendanceField("hidden_required","TEXT",{name:"Required context",required:true}));
    entityTypeFindFirst.mockResolvedValueOnce(entityType({id:"equipment",name:"Equipos"}) as never).mockResolvedValueOnce(target as never);
    await expect(createAppView("contract_1","user_1",getAppViewInput(formData({type:"WORKFLOW",workflowKey:"state-update",sourceEntityTypeId:"equipment",targetEntityTypeId:"attendance",subjectFieldId:"person_field",dateFieldId:"date_field",historyMode:"update-current",uniquenessMode:"subject-date",stateFieldIds:["status_field"]})))).rejects.toThrow("Incluye los campos obligatorios");
    expect(appViewCreate).not.toHaveBeenCalled();
  });
  it("creates a valid state-update workflow with multiple state fields", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "equipment", name: "Equipos" }) as never)
      .mockResolvedValueOnce(stateUpdateEntityType() as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        dateFieldId: "date_field",
        extraFieldIds: ["observation_field", "cost_field"],
        historyMode: "update-current",
        requiredStateFieldIds: ["status_field"],
        sourceEntityTypeId: "equipment",
        "stateFieldDefaultOptionId:status_field": "present_option",
        stateFieldIds: ["status_field", "availability_field"],
        subjectFieldId: "person_field",
        targetEntityTypeId: "attendance",
        type: "WORKFLOW",
        uniquenessMode: "subject-date",
        workflowKey: "state-update",
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: {
          workflowKey: "state-update",
          sourceEntityTypeId: "equipment",
          targetEntityTypeId: "attendance",
          subjectFieldId: "person_field",
          stateFields: [
            { fieldId: "status_field", required: true, defaultOptionId: "present_option" },
            { fieldId: "availability_field", required: false, defaultOptionId: undefined },
          ],
          extraFieldIds: ["observation_field", "cost_field"],
          dateFieldId: "date_field",
          uniqueness: { mode: "subject-date" },
          historyMode: "update-current",
        },
        type: "WORKFLOW",
      }),
    }));
  });

  it.each([
    ["TEXT", "text_state"],
    ["INTEGER", "integer_state"],
    ["DECIMAL", "decimal_state"],
    ["MONEY", "money_state"],
    ["DATE", "date_state"],
    ["BOOLEAN", "boolean_state"],
  ])("creates a valid state-update workflow with %s as a state field", async (type, fieldId) => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "equipment", name: "Equipos" }) as never)
      .mockResolvedValueOnce(stateUpdateEntityType({
        fields: [
          attendanceField("person_field", "RELATION", {
            config: { targetEntityTypeId: "equipment", relationKind: "ONE" },
          }),
          attendanceField("status_field", "SELECT", { options: attendanceStatusOptions() }),
          attendanceField(fieldId, type),
        ],
      }) as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        sourceEntityTypeId: "equipment",
        stateFieldIds: ["status_field", fieldId],
        subjectFieldId: "person_field",
        targetEntityTypeId: "attendance",
        type: "WORKFLOW",
        workflowKey: "state-update",
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: expect.objectContaining({
          stateFields: [
            { fieldId: "status_field", required: false, defaultOptionId: undefined },
            { fieldId, required: false, defaultOptionId: undefined },
          ],
        }),
      }),
    }));
  });

  it.each([
    ["RELATION"],
    ["MULTISELECT"],
  ])("rejects state-update when a state field is %s", async (type) => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "equipment", name: "Equipos" }) as never)
      .mockResolvedValueOnce(stateUpdateEntityType({
        fields: [
          attendanceField("person_field", "RELATION", {
            config: { targetEntityTypeId: "equipment", relationKind: "ONE" },
          }),
          attendanceField("date_field", "DATE"),
          attendanceField("status_field", type, type === "MULTISELECT"
            ? { options: attendanceStatusOptions() }
            : {}),
        ],
      }) as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          sourceEntityTypeId: "equipment",
          stateFieldIds: ["status_field"],
          subjectFieldId: "person_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "state-update",
        })),
      ),
    ).rejects.toThrow("Ese tipo de campo de estado no está soportado.");
  });

  it("rejects state-update defaultOptionId for non SELECT state fields", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "equipment", name: "Equipos" }) as never)
      .mockResolvedValueOnce(stateUpdateEntityType({
        fields: [
          attendanceField("person_field", "RELATION", {
            config: { targetEntityTypeId: "equipment", relationKind: "ONE" },
          }),
          attendanceField("revision_field", "TEXT"),
        ],
      }) as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          sourceEntityTypeId: "equipment",
          "stateFieldDefaultOptionId:revision_field": "present_option",
          stateFieldIds: ["revision_field"],
          subjectFieldId: "person_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "state-update",
        })),
      ),
    ).rejects.toThrow("La opción por defecto solo aplica a campos de estado SELECT.");
  });

  it("rejects state-update when an extra field repeats a state field", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "equipment", name: "Equipos" }) as never)
      .mockResolvedValueOnce(stateUpdateEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          extraFieldIds: ["status_field"],
          sourceEntityTypeId: "equipment",
          stateFieldIds: ["status_field"],
          subjectFieldId: "person_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "state-update",
        })),
      ),
    ).rejects.toThrow("Los campos extra no deben repetir sujeto, fecha ni estados.");
  });

  it("rejects state-update when the subject relation points elsewhere", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "equipment", name: "Equipos" }) as never)
      .mockResolvedValueOnce(stateUpdateEntityType({
        fields: [
          attendanceField("person_field", "RELATION", {
            config: { targetEntityTypeId: "people", relationKind: "ONE" },
          }),
          attendanceField("status_field", "SELECT", { options: attendanceStatusOptions() }),
        ],
      }) as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          sourceEntityTypeId: "equipment",
          stateFieldIds: ["status_field"],
          subjectFieldId: "person_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "state-update",
        })),
      ),
    ).rejects.toThrow("El campo sujeto debe relacionar con Equipos.");
  });

  it("rejects state-update when an extra field is outside the target", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "equipment", name: "Equipos" }) as never)
      .mockResolvedValueOnce(stateUpdateEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          extraFieldIds: ["foreign_field"],
          sourceEntityTypeId: "equipment",
          stateFieldIds: ["status_field"],
          subjectFieldId: "person_field",
          targetEntityTypeId: "attendance",
          type: "WORKFLOW",
          workflowKey: "state-update",
        })),
      ),
    ).rejects.toThrow("Selecciona un campo activo válido para Campo extra.");
  });

  it("creates a valid REPORT TABLE view", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        dateFieldId: "date_field",
        defaultSortDirection: "desc",
        defaultSortFieldId: "date_field",
        entityTypeId: "attendance",
        presentationMode: "TABLE",
        reportTimeAllowChange: true,
        "reportValueDisplay:status_field": "INTERNAL_VALUE",
        type: "REPORT",
        visibleFieldIds: ["person_field", "date_field", "status_field", "person_field"],
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: {
          entityTypeId: "attendance",
          dateFieldId: "date_field",
          timeFilter: {
            allowChange: true,
            defaultPeriod: "CURRENT_MONTH",
            mode: "RANGE",
          },
          valueDisplay: {
            status_field: "INTERNAL_VALUE",
          },
          presentationMode: "TABLE",
          table: {
            visibleFieldIds: ["person_field", "date_field", "status_field"],
            defaultSortFieldId: "date_field",
            defaultSortDirection: "desc",
          },
        },
        type: "REPORT",
      }),
    }));
  });

  it("creates a valid STATE_UPDATE CURRENT REPORT table view", async () => {
    appViewFindFirst.mockResolvedValueOnce(stateUpdateWorkflowAppView({
      uniqueness: { mode: "subject" },
    }) as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        defaultSortDirection: "asc",
        defaultSortFieldId: "subject.displayName",
        presentationMode: "TABLE",
        reportProjection: "CURRENT",
        reportTimeAllowChange: true,
        reportSourceMode: "STATE_UPDATE",
        stateUpdateAppViewId: "versionado_view",
        type: "REPORT",
        visibleFieldIds: ["subject.displayName", "state:status_field", "state:cost_field", "state:status_field"],
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: {
          sourceMode: "STATE_UPDATE",
          stateUpdateAppViewId: "versionado_view",
          projection: "CURRENT",
          presentationMode: "TABLE",
          timeFilter: {
            allowChange: true,
            defaultPeriod: "CURRENT_MONTH",
            mode: "RANGE",
          },
          valueDisplay: {},
          table: {
            visibleFieldIds: ["subject.displayName", "state:status_field", "state:cost_field"],
            defaultSortFieldId: "subject.displayName",
            defaultSortDirection: "asc",
          },
        },
        type: "REPORT",
      }),
    }));
  });

  it("creates a valid REPORT latest-by-relation view over version records", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        latestByRelationOrderFieldId: "date_field",
        latestByRelationRelatedEntityTypeId: "people",
        latestByRelationRelationFieldId: "person_field",
        latestByRelationRequiredValueFieldId: "status_field",
        displayFieldIds: ["date_field", "status_field", "person_field"],
        entityTypeId: "attendance",
        presentationMode: "LATEST_BY_RELATION",
        reportTimeAllowChange: false,
        type: "REPORT",
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: {
          entityTypeId: "attendance",
          timeFilter: {
            allowChange: false,
            defaultPeriod: "CURRENT_MONTH",
            mode: "RANGE",
          },
          valueDisplay: {},
          presentationMode: "LATEST_BY_RELATION",
          latestByRelation: {
            relatedEntityTypeId: "people",
            relationFieldId: "person_field",
            requiredValueFieldId: "status_field",
            orderFieldId: "date_field",
            displayFieldIds: ["date_field", "status_field", "person_field"],
          },
        },
        type: "REPORT",
      }),
    }));
  });

  it("creates a valid REPORT latest-by-relation view without a required value field", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        latestByRelationOrderFieldId: "date_field",
        latestByRelationRelatedEntityTypeId: "people",
        latestByRelationRelationFieldId: "person_field",
        displayFieldIds: ["person_field", "date_field"],
        entityTypeId: "attendance",
        presentationMode: "LATEST_BY_RELATION",
        type: "REPORT",
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: expect.objectContaining({
          presentationMode: "LATEST_BY_RELATION",
          latestByRelation: expect.objectContaining({
            relatedEntityTypeId: "people",
            relationFieldId: "person_field",
            orderFieldId: "date_field",
            displayFieldIds: ["person_field", "date_field"],
          }),
        }),
      }),
    }));
  });

  it("rejects REPORT latest-by-relation without an order field", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          latestByRelationRelatedEntityTypeId: "people",
          latestByRelationRelationFieldId: "person_field",
          displayFieldIds: ["person_field"],
          entityTypeId: "attendance",
          presentationMode: "LATEST_BY_RELATION",
          type: "REPORT",
        })),
      ),
    ).rejects.toThrow("Selecciona el campo de orden.");
  });

  it("rejects REPORT latest-by-relation when related record field is not a relation", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          latestByRelationOrderFieldId: "date_field",
          latestByRelationRelatedEntityTypeId: "people",
          latestByRelationRelationFieldId: "shift_field",
          latestByRelationRequiredValueFieldId: "status_field",
          displayFieldIds: ["shift_field", "status_field"],
          entityTypeId: "attendance",
          presentationMode: "LATEST_BY_RELATION",
          type: "REPORT",
        })),
      ),
    ).rejects.toThrow("El campo de registro relacionado debe ser de tipo relación.");
  });

  it("rejects REPORT latest-by-relation when relation points to another entity", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          latestByRelationOrderFieldId: "date_field",
          latestByRelationRelatedEntityTypeId: "equipment",
          latestByRelationRelationFieldId: "person_field",
          displayFieldIds: ["person_field"],
          entityTypeId: "attendance",
          presentationMode: "LATEST_BY_RELATION",
          type: "REPORT",
        })),
      ),
    ).rejects.toThrow("El campo de relación debe apuntar a la entidad relacionada seleccionada.");
  });

  it("rejects REPORT latest-by-relation when order field is not sortable", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          latestByRelationOrderFieldId: "person_field",
          latestByRelationRelatedEntityTypeId: "people",
          latestByRelationRelationFieldId: "person_field",
          displayFieldIds: ["person_field"],
          entityTypeId: "attendance",
          presentationMode: "LATEST_BY_RELATION",
          type: "REPORT",
        })),
      ),
    ).rejects.toThrow("El campo de orden no es compatible.");
  });

  it("rejects REPORT latest-by-relation with empty display fields", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          latestByRelationOrderFieldId: "date_field",
          latestByRelationRelatedEntityTypeId: "people",
          latestByRelationRelationFieldId: "person_field",
          entityTypeId: "attendance",
          presentationMode: "LATEST_BY_RELATION",
          type: "REPORT",
        })),
      ),
    ).rejects.toThrow("Selecciona al menos una columna visible.");
  });

  it("rejects REPORT latest-by-relation saved under currentStatus", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        ({
          ...getAppViewInput(formData({
            displayFieldIds: ["person_field"],
            entityTypeId: "attendance",
            presentationMode: "LATEST_BY_RELATION",
            type: "REPORT",
          })),
          currentStatus: {
            relationFieldId: "person_field",
            orderFieldId: "date_field",
            displayFieldIds: ["person_field"],
          },
        } as never),
      ),
    ).rejects.toThrow("Selecciona la entidad relacionada.");
  });

  it("rejects STATE_UPDATE REPORT matrix presentation", async () => {
    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          presentationMode: "MATRIX",
          reportProjection: "CURRENT",
          reportSourceMode: "STATE_UPDATE",
          stateUpdateAppViewId: "versionado_view",
          type: "REPORT",
          visibleFieldIds: ["subject.displayName"],
        })),
      ),
    ).rejects.toThrow("Los reportes STATE_UPDATE solo soportan tabla en esta versión.");
  });

  it("rejects STATE_UPDATE CURRENT REPORT when workflow uniqueness is not subject", async () => {
    appViewFindFirst.mockResolvedValueOnce(stateUpdateWorkflowAppView({
      uniqueness: { mode: "subject-date" },
    }) as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          defaultSortFieldId: "subject.displayName",
          presentationMode: "TABLE",
          reportProjection: "CURRENT",
          reportSourceMode: "STATE_UPDATE",
          stateUpdateAppViewId: "versionado_view",
          type: "REPORT",
          visibleFieldIds: ["subject.displayName", "state:status_field"],
        })),
      ),
    ).rejects.toThrow("Los reportes de estado actual STATE_UPDATE solo soportan unicidad por sujeto en esta versión.");
  });

  it("creates a valid REPORT MATRIX view with optional summary", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        dateFieldId: "date_field",
        entityTypeId: "attendance",
        presentationMode: "MATRIX",
        reportTimeAllowChange: false,
        reportTimeMode: "MONTH",
        reportTimeDefaultPeriod: "CURRENT_MONTH",
        reportColumnFieldId: "date_field",
        reportRowFieldId: "person_field",
        reportSummaryFieldId: "status_field",
        reportValueFieldId: "status_field",
        "reportValueDisplay:status_field": "LABEL",
        type: "REPORT",
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: {
          entityTypeId: "attendance",
          dateFieldId: "date_field",
          timeFilter: {
            allowChange: false,
            defaultPeriod: "CURRENT_MONTH",
            mode: "MONTH",
          },
          valueDisplay: {
            status_field: "LABEL",
          },
          presentationMode: "MATRIX",
          matrix: {
            rowFieldId: "person_field",
            columnFieldId: "date_field",
            valueFieldId: "status_field",
            summaryFieldId: "status_field",
          },
        },
        type: "REPORT",
      }),
    }));
  });

  it("rejects REPORT when date field is not date compatible", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "status_field",
          entityTypeId: "attendance",
          presentationMode: "TABLE",
          type: "REPORT",
          visibleFieldIds: ["person_field"],
        })),
      ),
    ).rejects.toThrow("El campo de fecha debe ser de tipo fecha.");
  });

  it("rejects REPORT MATRIX when a configured field is outside the entity", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          entityTypeId: "attendance",
          presentationMode: "MATRIX",
          reportColumnFieldId: "date_field",
          reportRowFieldId: "foreign_field",
          reportValueFieldId: "status_field",
          type: "REPORT",
        })),
      ),
    ).rejects.toThrow("Selecciona un campo activo válido para Filas.");
  });

  it("rejects REPORT value display for non-select fields", async () => {
    entityTypeFindFirst.mockResolvedValueOnce(attendanceEntityType() as never);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({
          dateFieldId: "date_field",
          entityTypeId: "attendance",
          presentationMode: "TABLE",
          "reportValueDisplay:date_field": "INTERNAL_VALUE",
          type: "REPORT",
          visibleFieldIds: ["person_field", "date_field"],
        })),
      ),
    ).rejects.toThrow("La presentación de valores solo aplica a campos de selección.");
  });

  it("creates a valid BOARD view", async () => {
    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({
        groupByFieldKey: "estado",
        type: "BOARD",
      })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: { entityTypeId: "entity_1", groupByFieldKey: "estado" },
        type: "BOARD",
      }),
    }));
  });

  it("rejects BOARD with a missing field", async () => {
    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({ groupByFieldKey: "missing", type: "BOARD" })),
      ),
    ).rejects.toThrow("Selecciona un campo activo válido para agrupar.");
  });

  it("rejects BOARD with an inactive field", async () => {
    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({ groupByFieldKey: "cerrado", type: "BOARD" })),
      ),
    ).rejects.toThrow("Selecciona un campo activo válido para agrupar.");
  });

  it("creates a valid DASHBOARD view", async () => {
    await createAppView(
      "contract_1",
      "user_1",
      getAppViewInput(formData({ entityTypeIds: ["entity_1", "entity_2"], type: "DASHBOARD" })),
    );

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: { entityTypeIds: ["entity_1", "entity_2"] },
        type: "DASHBOARD",
      }),
    }));
  });

  it("rejects DASHBOARD with an entity from another contract", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(entityType({ id: "entity_1" }) as never)
      .mockResolvedValueOnce(null);

    await expect(
      createAppView(
        "contract_1",
        "user_1",
        getAppViewInput(formData({ entityTypeIds: ["entity_1", "foreign"], type: "DASHBOARD" })),
      ),
    ).rejects.toThrow("La vista referencia una entidad que no pertenece a este contrato.");
  });
});

function attendanceEntityType(overrides: Record<string, unknown> = {}) {
  return entityType({
    fields: [
      attendanceField("person_field", "RELATION"),
      attendanceField("date_field", "DATE"),
      attendanceField("status_field", "SELECT", { options: attendanceStatusOptions() }),
      attendanceField("shift_field", "SELECT", { options: [{ id: "day_option", isActive: true, value: "day" }] }),
      attendanceField("sector_field", "SELECT", { options: [{ id: "north_option", isActive: true, value: "north" }] }),
      attendanceField("observation_field", "TEXTAREA"),
    ],
    id: "attendance",
    name: "Asistencias",
    ...overrides,
  });
}

function stateUpdateEntityType(overrides: Record<string, unknown> = {}) {
  return entityType({
    fields: [
      attendanceField("person_field", "RELATION", {
        config: { targetEntityTypeId: "equipment", relationKind: "ONE" },
      }),
      attendanceField("date_field", "DATE"),
      attendanceField("status_field", "SELECT", { options: attendanceStatusOptions() }),
      attendanceField("availability_field", "SELECT", {
        options: [
          { id: "available_option", isActive: true, value: "available" },
          { id: "unavailable_option", isActive: true, value: "unavailable" },
        ],
      }),
      attendanceField("observation_field", "TEXTAREA"),
      attendanceField("cost_field", "MONEY"),
    ],
    id: "attendance",
    name: "Estados",
    ...overrides,
  });
}

function stateUpdateWorkflowAppView(configOverrides: Record<string, unknown> = {}) {
  return {
    active: true,
    config: {
      workflowKey: "state-update",
      sourceEntityTypeId: "equipment",
      targetEntityTypeId: "attendance",
      subjectFieldId: "person_field",
      stateFields: [
        { fieldId: "status_field", required: true },
        { fieldId: "cost_field", required: false },
      ],
      extraFieldIds: [],
      uniqueness: { mode: "subject" },
      historyMode: "append",
      ...configOverrides,
    },
    contractId: "contract_1",
    id: "versionado_view",
    name: "Versionado",
    slug: "versionado",
    type: "WORKFLOW",
  };
}

function attendanceField(
  id: string,
  type: string,
  overrides: Record<string, unknown> = {},
) {
  const names: Record<string, string> = {
    date_field: "Fecha",
    observation_field: "Observación",
    person_field: "Persona",
    status_field: "Estado",
  };
  const keys: Record<string, string> = {
    date_field: "fecha",
    observation_field: "observacion",
    person_field: "persona",
    status_field: "estado",
  };

  return {
    config: type === "RELATION" ? { targetEntityTypeId: "people", relationKind: "ONE" } : null,
    id,
    isActive: true,
    key: keys[id] ?? id,
    multiple: false,
    name: names[id] ?? id,
    options: [],
    type,
    ...overrides,
  };
}

function attendanceStatusOptions() {
  return [
    { id: "present_option", isActive: true, value: "PRESENTE" },
    { id: "absent_option", isActive: true, value: "AUSENTE" },
  ];
}

describe("AppView administration", () => {
  it("allows the same slug in another contract by relying on the scoped database unique key", async () => {
    await createAppView("contract_2", "user_1", getAppViewInput(formData()));

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        contractId: "contract_2",
        slug: "directorio-personas",
      }),
    }));
  });

  it("returns a clear message for duplicate slug inside one contract", () => {
    const error = new Prisma.PrismaClientKnownRequestError("Unique failed", {
      clientVersion: "test",
      code: "P2002",
    });

    expect(friendlyAppViewError(error)).toBe("Ya existe una vista con ese slug en este contrato.");
  });

  it("persists active toggle and sortOrder", async () => {
    await updateAppView(
      "contract_1",
      "view_1",
      "user_1",
      getAppViewInput(formData({ active: null, sortOrder: 4 })),
    );
    await setAppViewActive("contract_1", "view_1", "user_1", false);

    expect(appViewUpdate).toHaveBeenNthCalledWith(1, expect.objectContaining({
      data: expect.objectContaining({ active: false, sortOrder: 4 }),
    }));
    expect(appViewUpdate).toHaveBeenNthCalledWith(2, expect.objectContaining({
      data: { active: false },
    }));
  });

  it("accepts valid icons and rejects invalid icons", async () => {
    await createAppView("contract_1", "user_1", getAppViewInput(formData({ icon: "clipboard-check" })));

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ icon: "clipboard-check" }),
    }));
    expect(() => getAppViewInput(formData({ icon: "script-tag" }))).toThrow();
  });

  it("blocks users without contract access", async () => {
    await expect(getAppViewAdminData("blocked_contract", "user_1")).resolves.toBeNull();
    await expect(
      createAppView("blocked_contract", "user_1", getAppViewInput(formData())),
    ).resolves.toBeNull();
  });

  it("blocks cross-tenant updates through the authorized AppView lookup", async () => {
    appViewFindFirst.mockResolvedValueOnce(null);

    await expect(
      updateAppView("contract_1", "foreign_view", "user_1", getAppViewInput(formData())),
    ).resolves.toBeNull();
  });

  it("parses stored JSON configs as typed DTOs", () => {
    expect(parseAppViewConfig({
      config: { entityTypeId: "entity_1" },
      type: "RECORDS",
    } as never)).toEqual({ entityTypeId: "entity_1", type: "RECORDS" });

    expect(parseAppViewConfig({
      config: {
        entityTypeId: "attendance",
        dateFieldId: "date_field",
        timeFilter: {
          allowChange: true,
          defaultPeriod: "CURRENT_MONTH",
          mode: "MONTH",
        },
        presentationMode: "MATRIX",
        matrix: {
          columnFieldId: "date_field",
          rowFieldId: "person_field",
          valueFieldId: "status_field",
        },
      },
      type: "REPORT",
    } as never)).toEqual({
      entityTypeId: "attendance",
      dateFieldId: "date_field",
      timeFilter: {
        allowChange: true,
        defaultPeriod: "CURRENT_MONTH",
        mode: "MONTH",
      },
      valueDisplay: {},
      presentationMode: "MATRIX",
      matrix: {
        columnFieldId: "date_field",
        rowFieldId: "person_field",
        valueFieldId: "status_field",
      },
      type: "REPORT",
    });

    expect(parseAppViewConfig({
      config: {
        sourceMode: "STATE_UPDATE",
        stateUpdateAppViewId: "versionado_view",
        projection: "CURRENT",
        presentationMode: "TABLE",
        table: {
          visibleFieldIds: ["subject.displayName", "state:status_field"],
          defaultSortDirection: "asc",
        },
      },
      type: "REPORT",
    } as never)).toMatchObject({
      sourceMode: "STATE_UPDATE",
      stateUpdateAppViewId: "versionado_view",
      projection: "CURRENT",
      presentationMode: "TABLE",
      table: {
        visibleFieldIds: ["subject.displayName", "state:status_field"],
        defaultSortDirection: "asc",
      },
      type: "REPORT",
    });

    expect(parseAppViewConfig({
      config: {
        entityTypeId: "attendance",
        presentationMode: "CURRENT_STATUS",
        currentStatus: {
          subjectFieldId: "person_field",
          stateFieldId: "status_field",
        },
      },
      type: "REPORT",
    } as never)).toMatchObject({
      entityTypeId: "attendance",
      presentationMode: "CURRENT_STATUS",
      currentStatus: {
        subjectFieldId: "person_field",
        stateFieldId: "status_field",
      },
      valueDisplay: {},
      type: "REPORT",
    });

    expect(parseAppViewConfig({
      config: {
        entityTypeId: "attendance",
        dateFieldId: "date_field",
        presentationMode: "TABLE",
        table: {
          visibleFieldIds: ["person_field"],
          defaultSortDirection: "asc",
        },
      },
      type: "REPORT",
    } as never)).toMatchObject({
      timeFilter: {
        allowChange: true,
        defaultPeriod: "CURRENT_MONTH",
        mode: "RANGE",
      },
      valueDisplay: {},
      type: "REPORT",
    });
  });

  it("classifies only expected AppView config parse failures for isolation", () => {
    const error = captureError(() => parseAppViewConfig({
      config: { entityTypeId: "" },
      type: "RECORDS",
    } as never));

    expect(isExpectedAppViewConfigParseError(error)).toBe(true);
    expect(appViewConfigDiagnostic({
      error,
      view: { id: "view_invalid", type: "RECORDS" },
    } as never)).toMatchObject({
      code: "too_small",
      path: "entityTypeId",
      reference: "appView=view_invalid;type=RECORDS;code=too_small;path=entityTypeId",
    });

    expect(isExpectedAppViewConfigParseError(new Error("Database connection closed"))).toBe(false);
    expect(appViewConfigDiagnostic({
      error: new Error("Database connection closed"),
      view: { id: "view_1", type: "PANEL" },
    } as never)).toBeNull();
  });
});

describe("PANEL AppView config", () => {
  it("maps empty PANEL datasets to a localized field error", () => {
    const error = captureError(() => parseAppViewConfig({
      config: panelConfig({ datasets: [] }),
      type: "PANEL",
    } as never));

    expect(friendlyAppViewError(error)).toBe("Revisa la configuración del panel. Hay campos obligatorios o selecciones incompatibles.");
    expect(appViewFieldErrors(error)).toMatchObject({
      datasets: ["Agrega al menos una fuente de datos."],
    });
    expect(JSON.stringify(appViewFieldErrors(error))).not.toMatch(/Too small|expected array|too_small|ZodError|path|stack/i);
  });

  it("maps empty PANEL dataset fields to a localized field error", () => {
    const error = captureError(() => parseAppViewConfig({
      config: panelConfig({
        datasets: [
          {
            ...panelConfig().datasets[0],
            transformation: {
              ...panelConfig().datasets[0].transformation,
              fieldIds: [],
            },
          },
        ],
      }),
      type: "PANEL",
    } as never));

    expect(appViewFieldErrors(error)).toMatchObject({
      panelDatasetFields: ["Selecciona al menos un campo para el dataset."],
    });
    expect(friendlyAppViewError(error)).not.toMatch(/Too small|expected array|too_small|ZodError|path|stack/i);
  });

  it("maps empty PANEL modules to a localized field error", () => {
    const error = captureError(() => parseAppViewConfig({
      config: panelConfig({ modules: [] }),
      type: "PANEL",
    } as never));

    expect(appViewFieldErrors(error)).toMatchObject({
      modules: ["Agrega al menos un módulo."],
    });
  });

  it("maps empty PANEL table columns to a localized field error", () => {
    const error = captureError(() => parseAppViewConfig({
      config: panelConfig({
        modules: [
          {
            ...panelConfig().modules[0],
            visualization: { type: "TABLE", config: { columns: [] } },
          },
        ],
      }),
      type: "PANEL",
    } as never));

    expect(appViewFieldErrors(error)).toMatchObject({
      panelModuleColumns: ["Selecciona al menos una columna para la tabla."],
    });
  });

  it("loads only empty TABLE columns as a repairable editor draft and preserves the PANEL config", () => {
    const stored = panelConfig({
      modules: [
        {
          ...panelConfig().modules[0],
          title: "Tabla histórica",
          visualization: {
            type: "TABLE",
            config: { columns: [], searchable: true, paginated: true },
          },
        },
      ],
    });

    expect(() => parseAppViewConfig({ config: stored, type: "PANEL" } as never)).toThrow();

    const editor = parseAppViewConfigForEditor({ config: stored, type: "PANEL" } as never);

    expect(editor.repairablePanelTables).toEqual([
      { id: "procedure-table", title: "Tabla histórica" },
    ]);
    expect(editor.config).toEqual({ type: "PANEL", ...stored });
  });

  it("does not broaden editor recovery to other invalid PANEL configs", () => {
    const stored = panelConfig({
      datasets: [],
      modules: [
        {
          ...panelConfig().modules[0],
          visualization: { type: "TABLE", config: { columns: [] } },
        },
      ],
    });

    expect(() => parseAppViewConfigForEditor({ config: stored, type: "PANEL" } as never)).toThrow();
  });

  it("maps incomplete LATEST_BY_RELATION config to relation and order field errors", () => {
    const error = captureError(() => parseAppViewConfig({
      config: panelConfig({
        datasets: [
          {
            ...panelConfig().datasets[0],
            transformation: {
              type: "LATEST_BY_RELATION",
              relatedEntityTypeId: "procedures",
              relationFieldId: "",
              orderFieldId: "",
              fieldIds: ["procedure_field"],
            },
          },
        ],
      }),
      type: "PANEL",
    } as never));

    expect(appViewFieldErrors(error)).toMatchObject({
      panelDatasetRelation: ["Selecciona el campo relacionado."],
      panelDatasetOrder: ["Selecciona el campo que determina el último registro."],
    });
  });

  it("maps invalid PANEL layout to a localized design error", () => {
    const error = captureError(() => parseAppViewConfig({
      config: panelConfig({
        modules: [
          {
            ...panelConfig().modules[0],
            layout: { x: 10, y: 0, w: 6, h: 8 },
          },
        ],
      }),
      type: "PANEL",
    } as never));

    expect(appViewFieldErrors(error)).toMatchObject({
      layout: ["Configura un layout válido para el módulo afectado."],
    });
  });

  it("parses legacy PANEL module layouts with overlaps for read compatibility", () => {
    const config = parseAppViewConfig({
      config: panelConfig({
        modules: [
          {
            ...panelConfig().modules[0],
            id: "module-table",
            title: "Tabla",
            layout: { x: 0, y: 0, w: 12, h: 6 },
          },
          {
            ...panelConfig().modules[0],
            id: "module-kpi",
            title: "Indicador",
            layout: { x: 0, y: 1, w: 4, h: 2 },
          },
        ],
      }),
      type: "PANEL",
    } as never);

    expect(config.type).toBe("PANEL");
    if (config.type !== "PANEL") return;
    expect(config.modules.map((module) => module.layout)).toEqual([
      { x: 0, y: 0, w: 12, h: 6 },
      { x: 0, y: 1, w: 4, h: 2 },
    ]);
  });

  it("parses legacy PANEL layout without distribution for compatibility", () => {
    const config = parseAppViewConfig({
      config: panelConfig(),
      type: "PANEL",
    } as never);

    expect(config.type).toBe("PANEL");
    if (config.type !== "PANEL") return;
    expect(config.layout.distribution).toBeUndefined();
  });

  it("parses PANEL layout distribution when explicitly persisted", () => {
    for (const distribution of ["AUTO", "MANUAL"] as const) {
      const config = parseAppViewConfig({
        config: panelConfig({
          layout: { columns: 12, rowHeight: 8, distribution },
        }),
        type: "PANEL",
      } as never);

      expect(config.type).toBe("PANEL");
      if (config.type !== "PANEL") return;
      expect(config.layout.distribution).toBe(distribution);
    }
  });

  it("rejects overlapping PANEL module layouts when saving", async () => {
    const config = panelConfig({
      modules: [
        {
          ...panelConfig().modules[0],
          id: "module-table",
          title: "Tabla",
          layout: { x: 0, y: 0, w: 12, h: 6 },
        },
        {
          ...panelConfig().modules[0],
          id: "module-kpi",
          title: "Indicador",
          layout: { x: 0, y: 1, w: 4, h: 2 },
        },
      ],
    });
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    let error: unknown;
    try {
      await createAppView("contract_1", "user_1", panelInput(config));
    } catch (caughtError) {
      error = caughtError;
    }

    expect(appViewFieldErrors(error)).toMatchObject({
      layout: ["Los módulos Tabla y Indicador se solapan en el layout."],
    });
  });

  it("accepts the visual editor payload and persists the normalized PANEL contract", async () => {
    const config = recordsPanelConfig();

    entityTypeFindFirst.mockResolvedValueOnce(panelEntityType() as never);

    await createAppView("contract_1", "user_1", getAppViewInput(formData({
      name: "Panel operativo",
      panelConfig: JSON.stringify(config),
      slug: "panel-operativo",
      type: "PANEL",
    })));

    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config,
        type: "PANEL",
      }),
    }));
    expect(appViewCreate.mock.calls[0]?.[0].data.config).not.toHaveProperty("source");
  });

  it("supports multiple PANEL datasets and keeps module columns in configured order", async () => {
    const config = recordsPanelConfig({
      datasets: [
        recordsPanelConfig().datasets[0],
        {
          id: "status-records",
          name: "Estados",
          source: { type: "ENTITY", entityTypeId: "versions" },
          transformation: {
            type: "RECORDS",
            fieldIds: ["status_field", "date_field"],
            pagination: { pageSize: 25 },
          },
        },
      ],
      modules: [
        {
          id: "status-table",
          title: "Estados",
          datasetId: "status-records",
          visualization: {
            type: "TABLE",
            config: {
              columns: [
                { fieldId: "date_field", format: "DD-MM-YYYY" },
                { fieldId: "status_field", valueDisplay: "LABEL" },
              ],
            },
          },
          layout: { x: 0, y: 0, w: 8, h: 6 },
        },
        {
          ...recordsPanelConfig().modules[0],
          layout: { x: 0, y: 6, w: 12, h: 6 },
        },
      ],
    });

    entityTypeFindFirst
      .mockResolvedValueOnce(panelEntityType() as never)
      .mockResolvedValueOnce(panelEntityType() as never);

    await createAppView("contract_1", "user_1", panelInput(config));

    expect(appViewCreate.mock.calls[0]?.[0].data.config).toMatchObject({
      datasets: [
        expect.objectContaining({ id: "version-records" }),
        expect.objectContaining({ id: "status-records" }),
      ],
      modules: [
        expect.objectContaining({
          id: "status-table",
          datasetId: "status-records",
          visualization: {
            type: "TABLE",
            config: {
              columns: [
                { fieldId: "date_field", format: "DD-MM-YYYY" },
                { fieldId: "status_field", valueDisplay: "LABEL" },
              ],
            },
          },
        }),
        expect.objectContaining({ id: "version-table" }),
      ],
    });
  });

  it("updates PANEL through the parser without changing stable ids or order", async () => {
    const config = recordsPanelConfig({
      filters: [
        { id: "status", label: "Estado", valueType: "OPTION" },
        { id: "period", label: "Periodo", valueType: "DATE" },
      ],
      modules: [
        recordsPanelConfig().modules[0],
        {
          id: "second-table",
          title: "Segunda tabla",
          datasetId: "version-records",
          visualization: {
            type: "TABLE",
            config: {
              columns: [
                { fieldId: "date_field", format: "DD-MM-YYYY" },
                { fieldId: "revision_field" },
              ],
            },
          },
          layout: { x: 0, y: 6, w: 6, h: 4 },
        },
      ],
    });

    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await updateAppView("contract_1", "view_1", "user_1", getAppViewInput(formData({
      name: "Panel operativo",
      panelConfig: JSON.stringify(config),
      slug: "panel-operativo",
      type: "PANEL",
    })));

    expect(appViewUpdate.mock.calls[0]?.[0].data.config).toMatchObject({
      filters: [
        { id: "status" },
        { id: "period" },
      ],
      datasets: [expect.objectContaining({ id: "version-records" })],
      modules: [
        expect.objectContaining({ id: "version-table" }),
        expect.objectContaining({ id: "second-table" }),
      ],
    });
  });

  it("saving the same PANEL config twice does not degrade the persisted contract", async () => {
    const config = recordsPanelConfig();

    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await updateAppView("contract_1", "view_1", "user_1", panelInput(config));
    await updateAppView("contract_1", "view_1", "user_1", panelInput(config));

    expect(appViewUpdate.mock.calls[0]?.[0].data.config).toEqual(config);
    expect(appViewUpdate.mock.calls[1]?.[0].data.config).toEqual(config);
  });

  it("allows changing a TABLE module to an existing dataset only", async () => {
    const config = recordsPanelConfig({
      datasets: [
        recordsPanelConfig().datasets[0],
        {
          id: "summary-records",
          source: { type: "ENTITY", entityTypeId: "versions" },
          transformation: {
            type: "RECORDS",
            fieldIds: ["date_field", "status_field"],
          },
        },
      ],
      modules: [
        {
          ...recordsPanelConfig().modules[0],
          datasetId: "summary-records",
          visualization: {
            type: "TABLE",
            config: {
              columns: [
                { fieldId: "status_field" },
                { fieldId: "date_field" },
              ],
            },
          },
        },
      ],
    });

    entityTypeFindFirst
      .mockResolvedValueOnce(panelEntityType() as never)
      .mockResolvedValueOnce(panelEntityType() as never);

    await createAppView("contract_1", "user_1", panelInput(config));

    expect(appViewCreate.mock.calls[0]?.[0].data.config).toMatchObject({
      modules: [expect.objectContaining({ datasetId: "summary-records" })],
    });
  });

  it("rejects unknown PANEL properties instead of preserving future surfaces blindly", async () => {
    const config = recordsPanelConfig({
      editorMetadata: { collapsed: false },
    });

    entityTypeFindFirst.mockResolvedValueOnce(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(config)),
    ).rejects.toThrow("La configuración del panel contiene propiedades no soportadas.");
  });

  it("parses TABLE panel configs and preserves dataset and column order by field id", () => {
    const config = parseAppViewConfig({
      config: panelConfig(),
      type: "PANEL",
    } as never);

    expect(config).toMatchObject({ schemaVersion: 1, type: "PANEL" });
    if (config.type !== "PANEL") return;
    expect(config.datasets[0]?.transformation.type).toBe("LATEST_BY_RELATION");
    expect(config.datasets[0]?.transformation.fieldIds).toEqual([
      "procedure_field",
      "status_field",
      "revision_field",
      "date_field",
    ]);
    expect(config.modules[0]?.visualization.type).toBe("TABLE");
    if (config.modules[0]?.visualization.type !== "TABLE") return;
    expect(config.modules[0].visualization.config.columns.map((column) => column.fieldId)).toEqual([
      "procedure_field",
      "status_field",
      "revision_field",
      "date_field",
    ]);
  });

  it("parses PANEL configs with KPI modules and declarative metrics", () => {
    const config = parseAppViewConfig({
      config: recordsPanelConfig({
        metrics: [
          {
            id: "total-registros",
            name: "Total de registros",
            datasetId: "version-records",
            aggregation: "COUNT",
            fieldId: null,
            filterIds: [],
          },
        ],
        modules: [
          recordsPanelConfig().modules[0],
          {
            id: "total-kpi",
            title: "Total",
            datasetId: "version-records",
            visualization: {
              type: "KPI",
              config: {
                metricId: "total-registros",
                label: "Total de registros",
                format: "NUMBER",
              },
            },
            layout: { x: 0, y: 6, w: 4, h: 2 },
          },
        ],
      }),
      type: "PANEL",
    } as never);

    expect(config).toMatchObject({ schemaVersion: 1, type: "PANEL" });
    if (config.type !== "PANEL") return;
    expect(config.metrics).toEqual([
      expect.objectContaining({
        id: "total-registros",
        aggregation: "COUNT",
        fieldId: undefined,
      }),
    ]);
    expect(config.modules[1]?.visualization.type).toBe("KPI");
  });

  it("parses MONEY KPI configs with an explicit ISO currency code", () => {
    const config = parseAppViewConfig({
      config: recordsPanelConfig({
        metrics: [
          {
            id: "monto-total",
            name: "Monto total",
            datasetId: "version-records",
            aggregation: "SUM",
            fieldId: "revision_field",
            filterIds: [],
          },
        ],
        modules: [
          {
            id: "monto-kpi",
            title: "Monto total",
            datasetId: "version-records",
            visualization: {
              type: "KPI",
              config: {
                metricId: "monto-total",
                label: "Monto total",
                format: "MONEY",
                currencyCode: "CLP",
              },
            },
            layout: { x: 0, y: 0, w: 4, h: 2 },
          },
        ],
      }),
      type: "PANEL",
    } as never);

    expect(config.type).toBe("PANEL");
    if (config.type !== "PANEL") return;
    expect(config.modules[0]?.visualization).toMatchObject({
      type: "KPI",
      config: { format: "MONEY", currencyCode: "CLP" },
    });
  });

  it("rejects MONEY KPI configs without a valid ISO currency code", () => {
    const config = recordsPanelConfig({
      modules: [
        {
          id: "monto-kpi",
          datasetId: "version-records",
          visualization: {
            type: "KPI",
            config: {
              metricId: "monto-total",
              label: "Monto total",
              format: "MONEY",
            },
          },
          layout: { x: 0, y: 0, w: 4, h: 2 },
        },
      ],
    });

    expect(() => parseAppViewConfig({ config, type: "PANEL" } as never)).toThrow();

    let invalidCurrencyError: unknown;
    try {
      parseAppViewConfig({
      config: recordsPanelConfig({
        modules: [
          {
            id: "monto-kpi",
            datasetId: "version-records",
            visualization: {
              type: "KPI",
              config: {
                metricId: "monto-total",
                label: "Monto total",
                format: "MONEY",
                currencyCode: "clp",
              },
            },
            layout: { x: 0, y: 0, w: 4, h: 2 },
          },
        ],
      }),
      type: "PANEL",
      } as never);
    } catch (error) {
      invalidCurrencyError = error;
    }

    expect(appViewFieldErrors(invalidCurrencyError)?.panelKpiMetric).toContain(
      "Ingresa un código de moneda ISO 4217 de tres letras.",
    );
  });

  it("parses PERCENT KPI configs with explicit ratio and whole scales", () => {
    for (const percentScale of ["RATIO", "WHOLE"] as const) {
      const config = parseAppViewConfig({
        config: recordsPanelConfig({
          metrics: [
            {
              id: `avance-${percentScale.toLowerCase()}`,
              name: "Avance",
              datasetId: "version-records",
              aggregation: "AVG",
              fieldId: "revision_field",
              filterIds: [],
            },
          ],
          modules: [
            {
              id: `avance-${percentScale.toLowerCase()}-kpi`,
              title: "Avance",
              datasetId: "version-records",
              visualization: {
                type: "KPI",
                config: {
                  metricId: `avance-${percentScale.toLowerCase()}`,
                  label: "Avance",
                  format: "PERCENT",
                  percentScale,
                },
              },
              layout: { x: 0, y: 0, w: 4, h: 2 },
            },
          ],
        }),
        type: "PANEL",
      } as never);

      expect(config.type).toBe("PANEL");
      if (config.type !== "PANEL") return;
      expect(config.modules[0]?.visualization).toMatchObject({
        type: "KPI",
        config: { format: "PERCENT", percentScale },
      });
    }
  });

  it("rejects PERCENT KPI configs without percentScale", () => {
    const config = recordsPanelConfig({
      modules: [
        {
          id: "avance-kpi",
          datasetId: "version-records",
          visualization: {
            type: "KPI",
            config: {
              metricId: "avance",
              label: "Avance",
              format: "PERCENT",
            },
          },
          layout: { x: 0, y: 0, w: 4, h: 2 },
        },
      ],
    });

    let error: unknown;
    try {
      parseAppViewConfig({ config, type: "PANEL" } as never);
    } catch (caughtError) {
      error = caughtError;
    }

    expect(appViewFieldErrors(error)?.panelKpiMetric).toContain("Selecciona cómo interpretar el porcentaje.");
  });

  it("rejects MONEY and PERCENT properties on incompatible KPI formats", () => {
    expect(() => parseAppViewConfig({
      config: recordsPanelConfig({
        modules: [
          {
            id: "total-kpi",
            datasetId: "version-records",
            visualization: {
              type: "KPI",
              config: {
                metricId: "total-registros",
                label: "Total",
                format: "NUMBER",
                currencyCode: "CLP",
              },
            },
            layout: { x: 0, y: 0, w: 4, h: 2 },
          },
        ],
      }),
      type: "PANEL",
    } as never)).toThrow("La configuración del panel contiene propiedades no soportadas.");

    expect(() => parseAppViewConfig({
      config: recordsPanelConfig({
        modules: [
          {
            id: "total-kpi",
            datasetId: "version-records",
            visualization: {
              type: "KPI",
              config: {
                metricId: "total-registros",
                label: "Total",
                format: "DECIMAL",
                percentScale: "RATIO",
              },
            },
            layout: { x: 0, y: 0, w: 4, h: 2 },
          },
        ],
      }),
      type: "PANEL",
    } as never)).toThrow("La configuración del panel contiene propiedades no soportadas.");
  });

  it("rejects unsupported PANEL visualization and reserved formula surfaces in v1", () => {
    expect(() => parseAppViewConfig({
      config: {
        ...panelConfig(),
        modules: [
          {
            ...panelConfig().modules[0],
            visualization: { type: "TEXT", config: {} },
          },
        ],
      },
      type: "PANEL",
    } as never)).toThrow();

    expect(() => parseAppViewConfig({
      config: {
        ...panelConfig(),
        calculatedFields: [{ id: "formula_1", expression: "1 + 1" }],
      },
      type: "PANEL",
    } as never)).toThrow();
  });

  it("rejects SQL, JavaScript, or expression logic in PANEL metric config", () => {
    for (const metricLogic of [
      { sql: "count(*)" },
      { javascript: "return rows.length" },
      { expression: "COUNT(status_field)" },
    ]) {
      expect(() => parseAppViewConfig({
        config: recordsPanelConfig({
          metrics: [
            {
              id: "unsafe-metric",
              name: "Unsafe",
              datasetId: "version-records",
              aggregation: "COUNT",
              fieldId: null,
              filterIds: [],
              ...metricLogic,
            },
          ],
        }),
        type: "PANEL",
      } as never)).toThrow("La configuración del panel contiene propiedades no soportadas.");
    }
  });

  it("rejects PANEL metrics with invalid dataset, field, filter, or aggregation type", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        metrics: [
          { id: "missing-dataset", name: "Métrica", datasetId: "missing", aggregation: "COUNT", fieldId: null, filterIds: [] },
        ],
      }))),
    ).rejects.toThrow("La métrica referencia un dataset inexistente.");

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        metrics: [
          { id: "missing-field", name: "Métrica", datasetId: "version-records", aggregation: "SUM", fieldId: "missing", filterIds: [] },
        ],
      }))),
    ).rejects.toThrow("El campo de la métrica Métrica no pertenece al dataset.");

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        metrics: [
          { id: "bad-type", name: "Métrica", datasetId: "version-records", aggregation: "SUM", fieldId: "status_field", filterIds: [] },
        ],
      }))),
    ).rejects.toThrow("La agregación SUM no es compatible con el campo Estatus.");

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        metrics: [
          { id: "bad-filter", name: "Métrica", datasetId: "version-records", aggregation: "COUNT", fieldId: null, filterIds: ["missing"] },
        ],
      }))),
    ).rejects.toThrow("La métrica referencia un filtro de panel inexistente.");
  });

  it("rejects KPI modules without an existing metric id", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        modules: [
          {
            id: "missing-kpi",
            title: "KPI",
            datasetId: "version-records",
            visualization: {
              type: "KPI",
              config: { metricId: "missing", label: "KPI", format: "NUMBER" },
            },
            layout: { x: 0, y: 0, w: 4, h: 2 },
          },
        ],
      }))),
    ).rejects.toThrow("El KPI referencia una métrica inexistente.");
  });

  it("rejects KPI formats that do not match the metric result type", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        metrics: [
          { id: "latest-date", name: "Fecha", datasetId: "version-records", aggregation: "MAX", fieldId: "date_field", filterIds: [] },
        ],
        modules: [
          {
            id: "date-kpi",
            title: "Fecha",
            datasetId: "version-records",
            visualization: {
              type: "KPI",
              config: { metricId: "latest-date", label: "Fecha", format: "NUMBER" },
            },
            layout: { x: 0, y: 0, w: 4, h: 2 },
          },
        ],
      }))),
    ).rejects.toThrow("El formato del KPI no es compatible con la métrica seleccionada.");
  });

  it("rejects KPI modules that reference metrics from another dataset", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        datasets: [
          recordsPanelConfig().datasets[0],
          {
            id: "other-records",
            source: { type: "ENTITY", entityTypeId: "versionado" },
            transformation: {
              type: "RECORDS",
              fieldIds: ["status_field"],
            },
          },
        ],
        metrics: [
          { id: "other-count", name: "Otro", datasetId: "other-records", aggregation: "COUNT", fieldId: null, filterIds: [] },
        ],
        modules: [
          {
            id: "wrong-kpi",
            title: "KPI",
            datasetId: "version-records",
            visualization: {
              type: "KPI",
              config: { metricId: "other-count", label: "KPI", format: "NUMBER" },
            },
            layout: { x: 0, y: 0, w: 4, h: 2 },
          },
        ],
      }))),
    ).rejects.toThrow("El KPI debe usar una métrica del mismo dataset.");
  });

  it("validates both composite KPI references and numeric result types", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);
    const metrics = [
      { id: "a", name: "A", datasetId: "version-records", aggregation: "COUNT", filterIds: [] },
      { id: "date", name: "Fecha", datasetId: "version-records", aggregation: "MAX", fieldId: "date_field", filterIds: [] },
    ];
    const combined = (metricBId: string) => recordsPanelConfig({ metrics, modules: [{
      id: "combined", datasetId: "version-records", visualization: { type: "KPI", config: {
        composition: { metricAId: "a", metricBId, operation: "DIVIDE" }, label: "Resultado", format: "NUMBER",
      } }, layout: { x: 0, y: 0, w: 4, h: 2 },
    }] });

    await expect(createAppView("contract_1", "user_1", panelInput(combined("missing"))))
      .rejects.toThrow("El KPI combinado referencia una métrica inexistente.");
    await expect(createAppView("contract_1", "user_1", panelInput(combined("date"))))
      .rejects.toThrow("Combina solo métricas con resultado numérico.");
    expect(() => parseAppViewConfig({ config: recordsPanelConfig({ modules: [{
      id: "invalid", datasetId: "version-records", visualization: { type: "KPI", config: {
        metricId: "a", composition: { metricAId: "a", metricBId: "date", operation: "ADD" },
        label: "Doble", format: "NUMBER",
      } }, layout: { x: 0, y: 0, w: 4, h: 2 },
    }] }), type: "PANEL" } as never)).toThrow();
  });

  it("rejects duplicate dataset fields and module columns", () => {
    expect(() => parseAppViewConfig({
      config: {
        ...panelConfig(),
        datasets: [
          {
            ...panelConfig().datasets[0],
            transformation: {
              ...panelConfig().datasets[0].transformation,
              fieldIds: ["status_field", "status_field"],
            },
          },
        ],
      },
      type: "PANEL",
    } as never)).toThrow();

    expect(() => parseAppViewConfig({
      config: {
        ...panelConfig(),
        modules: [
          {
            ...panelConfig().modules[0],
            visualization: {
              type: "TABLE",
              config: {
                columns: [
                  { fieldId: "status_field" },
                  { fieldId: "status_field" },
                ],
              },
            },
          },
        ],
      },
      type: "PANEL",
    } as never)).toThrow();
  });

  it("rejects PANEL modules without a valid dataset, columns, or supported type", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        modules: [
          {
            ...recordsPanelConfig().modules[0],
            datasetId: "missing",
          },
        ],
      }))),
    ).rejects.toThrow("El módulo referencia un dataset inexistente.");

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        modules: [
          {
            ...recordsPanelConfig().modules[0],
            visualization: { type: "TABLE", config: { columns: [] } },
          },
        ],
      }))),
    ).rejects.toThrow();

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        modules: [
          {
            ...recordsPanelConfig().modules[0],
            visualization: { type: "TEXT", config: {} },
          },
        ],
      }))),
    ).rejects.toThrow();
  });

  it("names the invalid TABLE column, dataset, and module in PANEL validation errors", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);
    entityTypeFindMany.mockResolvedValue([
      panelEntityType() as never,
      entityType({
        fields: [
          { id: "number_field", isActive: true, key: "numero", multiple: false, name: "Número", options: [], type: "INTEGER" },
        ],
        id: "procedures",
        name: "Procedimientos",
      }) as never,
    ]);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        datasets: [
          {
            id: "version-records",
            name: "Versionado",
            source: { type: "ENTITY", entityTypeId: "versions" },
            transformation: {
              type: "RECORDS",
              fieldIds: ["status_field"],
            },
          },
        ],
        modules: [
          {
            id: "version-table",
            title: "Tabla",
            datasetId: "version-records",
            visualization: {
              type: "TABLE",
              config: {
                columns: [{ fieldId: "number_field" }],
              },
            },
            layout: { x: 0, y: 0, w: 12, h: 6 },
          },
        ],
      }))),
    ).rejects.toThrow("La columna Número no pertenece al dataset Versionado en el módulo Tabla.");
  });

  it("rejects manually submitted PANEL fields that do not belong to the configured entity", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        datasets: [
          {
            ...recordsPanelConfig().datasets[0],
            transformation: {
              type: "RECORDS",
              fieldIds: ["foreign_field"],
            },
          },
        ],
        modules: [
          {
            ...recordsPanelConfig().modules[0],
            visualization: { type: "TABLE", config: { columns: [{ fieldId: "foreign_field" }] } },
          },
        ],
      }))),
    ).rejects.toThrow("Selecciona un campo activo válido para campos del dataset.");
  });

  it("rejects cross-dataset option bindings with different internal values", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType({ fields: [...panelFields(), {
      config: null, id: "other_status", isActive: true, key: "otro", multiple: false, name: "Otro",
      options: [{ id: "other_ok", isActive: true, label: "Vigente", value: "distinto" }], type: "SELECT",
    }] }) as never);
    const base = recordsPanelConfig();
    await expect(createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
      datasets: [base.datasets[0], { ...base.datasets[0], id: "other", filters: [
        { type: "PANEL_FILTER", filterId: "status", fieldId: "other_status", operator: "EQ" },
      ] }],
    })))).rejects.toThrow("no comparten opciones o entidad relacionada");
  });

  it("accepts PANEL metrics without conditions for compatibility", () => {
    const config = parseAppViewConfig({
      config: recordsPanelConfig({
        metrics: [
          {
            id: "total",
            name: "Total",
            datasetId: "version-records",
            aggregation: "COUNT",
            fieldId: null,
            filterIds: [],
          },
        ],
      }),
      type: "PANEL",
    } as never);

    expect(config.type).toBe("PANEL");
    if (config.type !== "PANEL") return;
    expect(config.metrics[0]).not.toHaveProperty("conditions");
  });

  it("rejects PANEL metric condition operators with invalid value combinations", () => {
    const baseMetric = {
      id: "bad-condition",
      name: "Condición inválida",
      datasetId: "version-records",
      aggregation: "COUNT",
      fieldId: null,
      filterIds: [],
    };

    expect(() => parseAppViewConfig({
      config: recordsPanelConfig({
        metrics: [
          {
            ...baseMetric,
            conditions: [
              {
                fieldId: "status_field",
                operator: "EQUALS",
                value: { type: "OPTION", optionId: "status_ok" },
                values: [{ type: "OPTION", optionId: "status_ok" }],
              },
            ],
          },
        ],
      }),
      type: "PANEL",
    } as never)).toThrow();

    expect(() => parseAppViewConfig({
      config: recordsPanelConfig({
        metrics: [
          {
            ...baseMetric,
            conditions: [
              {
                fieldId: "status_field",
                operator: "IN",
                value: { type: "OPTION", optionId: "status_ok" },
                values: [{ type: "OPTION", optionId: "status_ok" }],
              },
            ],
          },
        ],
      }),
      type: "PANEL",
    } as never)).toThrow();

    expect(() => parseAppViewConfig({
      config: recordsPanelConfig({
        metrics: [
          {
            ...baseMetric,
            conditions: [
              {
                fieldId: "status_field",
                operator: "IS_EMPTY",
                values: [{ type: "OPTION", optionId: "status_ok" }],
              },
            ],
          },
        ],
      }),
      type: "PANEL",
    } as never)).toThrow();
  });

  it("rejects PANEL metric conditions with unknown option ids", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        metrics: [
          {
            id: "bad-status",
            name: "Estado inválido",
            datasetId: "version-records",
            aggregation: "COUNT",
            fieldId: null,
            filterIds: [],
            conditions: [
              { fieldId: "status_field", operator: "EQUALS", value: { type: "OPTION", optionId: "missing_option" } },
            ],
          },
        ],
      }))),
    ).rejects.toThrow("El valor de la condición de la métrica Estado inválido no es compatible con Estatus.");
  });

  it("rejects PANEL metric conditions outside the dataset schema", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        datasets: [
          {
            ...recordsPanelConfig().datasets[0],
            transformation: {
              type: "RECORDS",
              fieldIds: ["procedure_field", "status_field"],
            },
          },
        ],
        metrics: [
          {
            id: "bad-field",
            name: "Campo inválido",
            datasetId: "version-records",
            aggregation: "COUNT",
            fieldId: null,
            filterIds: [],
            conditions: [
              { fieldId: "decimal_field", operator: "EQUALS", value: { type: "NUMBER", value: 10 } },
            ],
          },
        ],
      }))),
    ).rejects.toThrow("La condición de la métrica Campo inválido referencia un campo fuera del dataset.");
  });

  it("rejects unsupported PANEL metric condition operators for relation fields", async () => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        datasets: [
          {
            ...recordsPanelConfig().datasets[0],
            transformation: {
              type: "RECORDS",
              fieldIds: ["procedure_field", "status_field"],
            },
          },
        ],
        metrics: [
          {
            id: "bad-relation",
            name: "Relación",
            datasetId: "version-records",
            aggregation: "COUNT",
            fieldId: null,
            filterIds: [],
            conditions: [
              { fieldId: "procedure_field", operator: "IS_NOT_EMPTY" },
            ],
          },
        ],
      }))),
    ).rejects.toThrow("El operador de la condición de la métrica Relación no es compatible con Procedimiento.");
  });

  it("rejects duplicate PANEL datasets, filters, and modules from manual payloads", async () => {
    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        datasets: [
          recordsPanelConfig().datasets[0],
          recordsPanelConfig().datasets[0],
        ],
      }))),
    ).rejects.toThrow();

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        filters: [
          { id: "status", label: "Estado", valueType: "OPTION" },
          { id: "status", label: "Estado duplicado", valueType: "OPTION" },
        ],
      }))),
    ).rejects.toThrow();

    await expect(
      createAppView("contract_1", "user_1", panelInput(recordsPanelConfig({
        modules: [
          recordsPanelConfig().modules[0],
          recordsPanelConfig().modules[0],
        ],
      }))),
    ).rejects.toThrow();
  });

  it("validates PANEL field ids, relation targets, and same-contract entities before persisting", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(panelEntityType() as never)
      .mockResolvedValueOnce(entityType({ fields: [], id: "procedures", name: "Procedimientos" }) as never);

    await createAppView("contract_1", "user_1", panelInput());

    expect(entityTypeFindFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ contractId: "contract_1", id: "versions" }),
    }));
    expect(entityTypeFindFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ contractId: "contract_1", id: "procedures" }),
    }));
    expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        config: expect.objectContaining({
          schemaVersion: 1,
          datasets: expect.arrayContaining([
            expect.objectContaining({
              transformation: expect.objectContaining({ type: "LATEST_BY_RELATION" }),
            }),
          ]),
        }),
        type: "PANEL",
      }),
    }));
  });

  it("serializes the Versionado latest-by-relation PANEL configuration as a valid PanelConfig", async () => {
    const config = panelConfig();

    entityTypeFindFirst
      .mockResolvedValueOnce(panelEntityType() as never)
      .mockResolvedValueOnce(entityType({ fields: [], id: "procedures", name: "Procedimientos" }) as never);

    await createAppView("contract_1", "user_1", panelInput(config));

    expect(appViewCreate.mock.calls[0]?.[0].data.config).toEqual(config);
    expect(appViewCreate.mock.calls[0]?.[0].data.config).toMatchObject({
      datasets: [
        {
          source: { type: "ENTITY", entityTypeId: "versions" },
          transformation: {
            type: "LATEST_BY_RELATION",
            relatedEntityTypeId: "procedures",
            relationFieldId: "procedure_field",
            orderFieldId: "date_field",
            requiredValueFieldId: "status_field",
            fieldIds: ["procedure_field", "status_field", "revision_field", "date_field"],
          },
        },
      ],
      modules: [
        {
          visualization: {
            type: "TABLE",
            config: {
              columns: [
                { fieldId: "procedure_field" },
                { fieldId: "status_field" },
                { fieldId: "revision_field" },
                { fieldId: "date_field", format: "DD-MM-YYYY" },
              ],
            },
          },
        },
      ],
    });
  });

  it("validates and persists fields from two independent direct relations", async () => {
    const source = panelEntityType({ fields: [...panelFields(),
      { id: "area_link", name: "Area", type: "RELATION", isActive: true, config: { targetEntityTypeId: "areas", relationKind: "ONE" } },
      { id: "owner_link", name: "Responsables", type: "RELATION", isActive: true, config: { targetEntityTypeId: "owners", relationKind: "MANY" } },
    ] });
    const config = recordsPanelConfig({
      filters: [{ id: "area_filter", label: "Area", valueType: "TEXT" }],
      datasets: [{ id: "version-records", source: { type: "ENTITY", entityTypeId: "versions" },
        transformation: { type: "RECORDS", fieldIds: ["status_field"] },
        relatedFields: [{ relationFieldId: "area_link", fieldId: "area_name" },
          { relationFieldId: "owner_link", fieldId: "owner_name" }],
        filters: [{ type: "PANEL_FILTER", filterId: "area_filter", fieldId: "related:area_link:area_name", operator: "EQ" }] }],
      metrics: [{ id: "owners", name: "Owners", datasetId: "version-records", aggregation: "COUNT", filterIds: [],
        conditions: [{ fieldId: "related:owner_link:owner_name", operator: "EQUALS", value: { type: "TEXT", value: "A" } }] }],
      modules: [{ id: "table", datasetId: "version-records", visualization: { type: "TABLE", config: {
        columns: [{ fieldId: "related:area_link:area_name" }, { fieldId: "related:owner_link:owner_name" }] } },
        layout: { x: 0, y: 0, w: 12, h: 6 } }],
    });
    entityTypeFindFirst.mockResolvedValueOnce(source as never)
      .mockResolvedValueOnce(entityType({ id: "areas", fields: [{ id: "area_name", name: "Nombre", type: "TEXT", isActive: true }] }) as never)
      .mockResolvedValueOnce(entityType({ id: "owners", fields: [{ id: "owner_name", name: "Nombre", type: "TEXT", isActive: true }] }) as never);
    await createAppView("contract_1", "user_1", panelInput(config));
    expect(appViewCreate.mock.calls[0]?.[0].data.config).toEqual(config);
    expect(entityTypeFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      contractId: "contract_1", id: "owners",
    }) }));
  });

  it("rejects PANEL relation fields that do not point to relatedEntityTypeId", async () => {
    entityTypeFindFirst
      .mockResolvedValueOnce(panelEntityType({
        fields: panelFields({
          procedureConfig: { targetEntityTypeId: "foreign", relationKind: "ONE" },
        }),
      }) as never)
      .mockResolvedValueOnce(entityType({ fields: [], id: "procedures", name: "Procedimientos" }) as never);

    await expect(
      createAppView("contract_1", "user_1", panelInput()),
    ).rejects.toThrow("relationFieldId debe apuntar a relatedEntityTypeId.");
  });
});

function panelInput(config: unknown = panelConfig()) {
  return {
    common: {
      active: true,
      name: "Dashboard Procedimientos",
      slug: "dashboard-procedimientos",
      sortOrder: 0,
      type: "PANEL",
    },
    rawConfig: config,
  } as never;
}

type StoredPanelConfig = Omit<PanelConfig, "type"> & Record<string, unknown>;

function panelConfig(overrides: Record<string, unknown> = {}): StoredPanelConfig {
  return {
    schemaVersion: 1,
    layout: { columns: 12, rowHeight: 8 },
    filters: [
      { id: "period", label: "Periodo", valueType: "DATE" },
    ],
    datasets: [
      {
        id: "latest-procedure-status",
        source: { type: "ENTITY", entityTypeId: "versions" },
        filters: [
          { type: "PANEL_FILTER", filterId: "period", fieldId: "date_field", operator: "EQ" },
        ],
        transformation: {
          type: "LATEST_BY_RELATION",
          relatedEntityTypeId: "procedures",
          relationFieldId: "procedure_field",
          orderFieldId: "date_field",
          requiredValueFieldId: "status_field",
          fieldIds: ["procedure_field", "status_field", "revision_field", "date_field"],
          pagination: { pageSize: 25 },
        },
      },
    ],
    metrics: [],
    calculatedFields: [],
    modules: [
      {
        id: "procedure-table",
        datasetId: "latest-procedure-status",
        visualization: {
          type: "TABLE",
          config: {
            columns: [
              { fieldId: "procedure_field" },
              { fieldId: "status_field" },
              { fieldId: "revision_field" },
              { fieldId: "date_field", format: "DD-MM-YYYY" },
            ],
            searchable: true,
            paginated: true,
          },
        },
        layout: { x: 0, y: 0, w: 12, h: 8 },
      },
    ],
    ...overrides,
  } as StoredPanelConfig;
}

function recordsPanelConfig(overrides: Record<string, unknown> = {}): StoredPanelConfig {
  return {
    schemaVersion: 1,
    layout: { columns: 12, rowHeight: 8 },
    filters: [
      { id: "status", label: "Estado", valueType: "OPTION" },
    ],
    datasets: [
      {
        id: "version-records",
        name: "Versiones",
        source: { type: "ENTITY", entityTypeId: "versions" },
        filters: [
          { type: "PANEL_FILTER", filterId: "status", fieldId: "status_field", operator: "EQ" },
        ],
        transformation: {
          type: "RECORDS",
          fieldIds: ["revision_field", "status_field", "date_field"],
          pagination: { pageSize: 25 },
        },
      },
    ],
    metrics: [],
    calculatedFields: [],
    modules: [
      {
        id: "version-table",
        title: "Versiones",
        datasetId: "version-records",
        visualization: {
          type: "TABLE",
          config: {
            columns: [
              { fieldId: "revision_field" },
              { fieldId: "status_field", valueDisplay: "LABEL" },
              { fieldId: "date_field", format: "DD-MM-YYYY" },
            ],
            searchable: true,
            paginated: true,
          },
        },
        layout: { x: 0, y: 0, w: 12, h: 6 },
      },
    ],
    ...overrides,
  } as StoredPanelConfig;
}

function panelEntityType(overrides: Record<string, unknown> = {}) {
  return entityType({
    fields: panelFields(),
    id: "versions",
    name: "Versionado",
    ...overrides,
  });
}

function panelFields({ procedureConfig = { targetEntityTypeId: "procedures", relationKind: "ONE" } } = {}) {
  return [
    {
      config: procedureConfig,
      id: "procedure_field",
      isActive: true,
      key: "procedimiento",
      multiple: false,
      name: "Procedimiento",
      options: [],
      type: "RELATION",
    },
    {
      config: null,
      id: "status_field",
      isActive: true,
      key: "estatus",
      multiple: false,
      name: "Estatus",
      options: [{ id: "status_ok", isActive: true, value: "vigente" }],
      type: "SELECT",
    },
    {
      config: null,
      id: "revision_field",
      isActive: true,
      key: "revision",
      multiple: false,
      name: "Revisión",
      options: [],
      type: "INTEGER",
    },
    {
      config: null,
      id: "date_field",
      isActive: true,
      key: "fecha",
      multiple: false,
      name: "Fecha",
      options: [],
      type: "DATE",
    },
  ];
}

describe("optional code reader configuration", () => {
  it.each(["attendance", "state-update"])("roundtrips %s editor FormData, validation, persistence and API config parsing", async workflowKey => {
    entityTypeFindFirst.mockResolvedValueOnce(entityType({ id: "people", fields: [{ id: "search-id", key: "identifier", name: "Identificador", type: "TEXT", isActive: true, searchable: true, multiple: false }] }) as never)
      .mockResolvedValueOnce(attendanceEntityType() as never);
    const input = getAppViewInput(formData({ type: "WORKFLOW", workflowKey, sourceEntityTypeId: "people", targetEntityTypeId: "attendance", personFieldId: "person_field", subjectFieldId: "person_field", dateFieldId: "date_field", statusFieldId: "status_field", defaultCheckInOptionId: "present_option", stateFieldIds: ["status_field"], requiredStateFieldIds: ["status_field"], historyMode: "update-current", uniquenessMode: "subject-date", codeSearchFieldId: "search-id" }));
    expect(input.rawConfig.codeSearch).toEqual({ fieldId: "search-id" });
    await createAppView("contract_1", "user_1", input);
    const saved = appViewCreate.mock.calls.at(-1)![0].data.config;
    expect(saved).toMatchObject({ codeSearch: { fieldId: "search-id" } });
    expect(parseAppViewConfig({ type: "WORKFLOW", config: saved as Prisma.JsonValue })).toMatchObject({ codeSearch: { fieldId: "search-id" } });
  });
  it.each([{ searchable: false }, { isActive: false }, { type: "RELATION" }, { multiple: true }, { id: "foreign" }])("rejects an incompatible or foreign field before persisting", async change => {
    entityTypeFindFirst.mockResolvedValueOnce(entityType({ id: "people", fields: [{ id: "search-id", key: "identifier", name: "Id", type: "TEXT", isActive: true, searchable: true, multiple: false, ...change }] }) as never)
      .mockResolvedValueOnce(attendanceEntityType() as never);
    await expect(createAppView("contract_1", "user_1", getAppViewInput(formData({ type: "WORKFLOW", workflowKey: "attendance", sourceEntityTypeId: "people", targetEntityTypeId: "attendance", personFieldId: "person_field", dateFieldId: "date_field", statusFieldId: "status_field", defaultCheckInOptionId: "present_option", codeSearchFieldId: "search-id" })))).rejects.toThrow("texto activo y buscable");
    expect(appViewCreate).not.toHaveBeenCalled();
  });
});

describe("Attendance RELATION context configuration", () => {
  it.each([false, true])("uses ONE cardinality despite a historical multiple mirror (%s)", async (multiple) => {
    const target = attendanceEntityType();
    target.fields.push({ id: "related_context", key: "related_context", name: "Related context", type: "RELATION", isActive: true, multiple, config: { targetEntityTypeId: "catalog", relationKind: "ONE" }, options: [] } as never);
    entityTypeFindFirst.mockResolvedValueOnce(entityType({ id: "people" }) as never).mockResolvedValueOnce(target as never);
    const request = () => createAppView("contract_1", "user_1", getAppViewInput(formData({ type: "WORKFLOW", workflowKey: "attendance", sourceEntityTypeId: "people", targetEntityTypeId: "attendance", personFieldId: "person_field", dateFieldId: "date_field", statusFieldId: "status_field", defaultCheckInOptionId: "present_option", contextFieldIds: ["related_context"] })));
    { await request(); expect(appViewCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ config: expect.objectContaining({ contextFieldIds: ["related_context"] }) }) })); }
  });
});


const parseDefaultPanel = (config: unknown) => parseAppViewConfig({ type: "PANEL", config: JSON.parse(JSON.stringify(config)) });

describe("PANEL dynamic DATE defaults", () => {
  it("preserves a dynamic TODAY descriptor through the normal saved-config parser", () => {
    const config = recordsPanelConfig({ filters: [{ id: "date", valueType: "DATE", defaultValue: { type: "TODAY", timeZone: "America/Santiago" } }] });
    const parsed = parseDefaultPanel(config);
    expect(parsed.type).toBe("PANEL");
    if (parsed.type === "PANEL") expect(parsed.filters[0]).toMatchObject({ defaultValue: { type: "TODAY", timeZone: "America/Santiago" } });
    expect(JSON.stringify(parsed)).not.toContain("2026-11-17");
  });
  it.each(["", "Mars/Olympus", "+03:00", "America/Santiago/Bad"])("rejects unsupported TODAY time zone %s", timeZone => {
    expect(() => parseDefaultPanel(recordsPanelConfig({ filters: [{ id: "date", valueType: "DATE", defaultValue: { type: "TODAY", timeZone } }] }))).toThrow();
  });
  it.each(["TEXT", "NUMBER", "BOOLEAN", "OPTION", "RECORD"])("rejects TODAY on non-DATE filter %s", valueType => {
    expect(() => parseDefaultPanel(recordsPanelConfig({ filters: [{ id: "date", valueType, defaultValue: { type: "TODAY", timeZone: "UTC" } }] }))).toThrow();
  });
  it("does not add defaults to existing definitions", () => {
    const parsed = parseDefaultPanel(recordsPanelConfig());
    if (parsed.type !== "PANEL") throw Error("Unexpected renderer");
    expect(parsed.filters[0]).not.toHaveProperty("defaultValue");
  });
  it.each(["create", "update"])("preserves TODAY through normal FormData %s", async operation => {
    entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);
    const config = recordsPanelConfig({ filters: [{ id: "period", valueType: "DATE", defaultValue: { type: "TODAY", timeZone: "America/Santiago" } }], datasets: [{ ...recordsPanelConfig().datasets[0], filters: [{ type: "PANEL_FILTER", filterId: "period", fieldId: "date_field", operator: "EQ" }] }] });
    const input = panelInput(config);
    if (operation === "create") await createAppView("contract_1", "user_1", input);
    else await updateAppView("contract_1", "view_1", "user_1", input);
    const args = operation === "create" ? appViewCreate.mock.calls[0]?.[0] : appViewUpdate.mock.calls[0]?.[0];
    expect(args?.data.config).toMatchObject({ filters: [{ defaultValue: { type: "TODAY", timeZone: "America/Santiago" } }] });
    expect(JSON.stringify(args?.data.config)).not.toContain("2026-11-17");
  });
  it("does not bind a DATE-only TODAY default to DATETIME", async () => {
    const entity = panelEntityType();
    entity.fields = entity.fields.map(field => field.id === "date_field" ? { ...field, type: "DATETIME" } : field) as typeof entity.fields;
    entityTypeFindFirst.mockResolvedValue(entity as never);
    const config = recordsPanelConfig({ filters: [{ id: "period", valueType: "DATE", defaultValue: { type: "TODAY", timeZone: "UTC" } }], datasets: [{ ...recordsPanelConfig().datasets[0], filters: [{ type: "PANEL_FILTER", filterId: "period", fieldId: "date_field", operator: "EQ" }] }] });
    await expect(updateAppView("contract_1", "view_1", "user_1", panelInput(config))).rejects.toThrow("requiere un campo DATE");
    expect(appViewUpdate).not.toHaveBeenCalled();
  });
});


describe("configurable transition notice through the normal editor",()=>{
 const notice={version:1,text:"Aviso configurable",startsAt:"2027-01-03T05:00:00.000Z",endsAt:"2027-01-05T05:00:00.000Z"};
 const form=(n:unknown)=>getAppViewInput(formData({type:"WORKFLOW",workflowKey:"attendance",sourceEntityTypeId:"people",targetEntityTypeId:"attendance",personFieldId:"person_field",dateFieldId:"date_field",statusFieldId:"status_field",defaultCheckInOptionId:"present_option",transitionNotice:JSON.stringify(n)}));
 it("parses Attendance metadata and rejects invalid periods",()=>{const c=parseAppViewConfig({type:"WORKFLOW",config:JSON.parse(JSON.stringify(form(notice).rawConfig))});expect(c).toMatchObject({transitionNotice:notice});expect(()=>parseAppViewConfig({type:"WORKFLOW",config:JSON.parse(JSON.stringify(form({...notice,endsAt:notice.startsAt}).rawConfig))})).toThrow();});
 it.each(["create","update"])("persists PANEL notice in %s via independent FormData",async operation=>{
  entityTypeFindFirst.mockResolvedValue(panelEntityType()as never);
  const input=getAppViewInput(formData({type:"PANEL",panelConfig:JSON.stringify(recordsPanelConfig()),transitionNotice:JSON.stringify(notice)}));
  if(operation==="create")await createAppView("contract_1","user_1",input);else await updateAppView("contract_1","view_1","user_1",input);
  expect((operation==="create"?appViewCreate:appViewUpdate).mock.calls[0]?.[0].data.config).toMatchObject({transitionNotice:notice});
 });
 it("preserves an existing PANEL notice omitted by an old editor and removes it only explicitly",async()=>{
  entityTypeFindFirst.mockResolvedValue(panelEntityType()as never);
  appViewFindFirst.mockResolvedValue({id:"view_1",type:"PANEL",contractId:"contract_1",config:{...recordsPanelConfig(),transitionNotice:notice}}as never);
  const f=formData({type:"PANEL",panelConfig:JSON.stringify(recordsPanelConfig())});
  await updateAppView("contract_1","view_1","user_1",getAppViewInput(f));expect(appViewUpdate.mock.calls.at(-1)?.[0].data.config).toMatchObject({transitionNotice:notice});
  f.set("transitionNotice","");await updateAppView("contract_1","view_1","user_1",getAppViewInput(f));expect(appViewUpdate.mock.calls.at(-1)?.[0].data.config).not.toHaveProperty("transitionNotice");
 });
 it("rejects malformed form JSON before saving",()=>expect(()=>getAppViewInput(formData({transitionNotice:"{"}))).toThrow("aviso de transición"));
});

describe("explicit consultation function",()=>{
 it.each([undefined,"OPERATIONAL","ANALYSIS"])("preserves optional function %s in PANEL parsing",purpose=>{
  const panel=parseAppViewConfig({type:"PANEL",config:{...recordsPanelConfig(),...(purpose?{purpose}:{})}}as never);expect((panel as PanelConfig).purpose).toBe(purpose);

 });
 it("rejects an invalid function without silently defaulting to operational",()=>{expect(()=>parseAppViewConfig({type:"PANEL",config:{...recordsPanelConfig(),purpose:"UNKNOWN"}}as never)).toThrow();});
 it("creates an explicitly classified PANEL and preserves it when a legacy editor omits the control",async()=>{
  entityTypeFindFirst.mockResolvedValue(panelEntityType()as never);
  const form=formData({type:"PANEL",panelConfig:JSON.stringify(recordsPanelConfig()),purpose:"ANALYSIS"});const classified=getAppViewInput(form);await createAppView("contract_1","user_1",classified);expect(appViewCreate.mock.calls.at(-1)?.[0].data.config).toMatchObject({purpose:"ANALYSIS"});
  appViewFindFirst.mockResolvedValue({id:"view_1",contractId:"contract_1",type:"PANEL",config:{...recordsPanelConfig(),purpose:"ANALYSIS"},active:true}as never);
  await updateAppView("contract_1","view_1","user_1",panelInput(recordsPanelConfig()));expect(appViewUpdate.mock.calls.at(-1)?.[0].data.config).toMatchObject({purpose:"ANALYSIS"});
 });
});
