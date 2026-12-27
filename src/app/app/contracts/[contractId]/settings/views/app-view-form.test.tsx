import { TransitionNoticeEditor } from "./transition-notice-editor";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import {
  AppViewForm,
  PanelDatasetEditor,
  PanelFilterEditor,
  PanelRelationCountEditor,
  PanelModuleEditor,
  applicablePanelMetricFilters,
  affectedPanelModules,
  buildPanelConfig,
  clonePanelEditorValue,
  cleanPanelDatasetForEntity,
  cleanPanelFiltersForEntity,
  cleanPanelKpiConfigForFormat,
  cleanPanelMetricConditionForField,
  cleanPanelMetricsForDatasets,
  cleanPanelModulesForDatasets,
  defaultPanelModule,
  distributePanelModules,
  incompatiblePanelColumns,
  packPanelModules,
  panelEditorFilters,
  panelModuleLayoutOverlaps,
  removePanelDatasetAt,
  removePanelFilterAt,
  removePanelMetricAt,
  removePanelModuleAt,
  sortPanelModulesByLayout,
  updatePanelModuleLayoutValue,
} from "./app-view-form";
import type { AppViewActionState } from "./actions";
import type { DatasetDefinition, PanelConfig, PanelModule } from "@/lib/app-views";
import { parseAppViewConfig, parseAppViewConfigForEditor } from "@/lib/app-views";
import { panelRelatedFieldId } from "@/lib/panel-related-fields";

import { panelFixtureConfig, panelFixtureDefinitions } from "@/test/panel-local-fixture";

const appViewFormSource = readFileSync(new URL("./app-view-form.tsx", import.meta.url), "utf8");
const panelEditorChromeSource = readFileSync(new URL("./panel-editor-chrome.tsx", import.meta.url), "utf8");

const entityTypes = [
  {
    fields: [
      { id: "field_1", isActive: true, key: "estado", name: "Estado", options: [], type: "SELECT" },
      { id: "field_2", isActive: false, key: "cerrado", name: "Cerrado", options: [], type: "BOOLEAN" },
    ],
    icon: "users",
    id: "people",
    name: "Personas",
  },
  {
    fields: [
      {
        config: { relationKind: "ONE", targetEntityTypeId: "people" },
        id: "person_field",
        isActive: true,
        key: "persona",
        name: "Persona",
        options: [],
        type: "RELATION",
      },
      { id: "date_field", isActive: true, key: "fecha", name: "Fecha", options: [], type: "DATE" },
      {
        id: "status_field",
        isActive: true,
        key: "estado",
        name: "Estado",
        options: [
          { id: "present_option", isActive: true, label: "PRESENTE", value: "presente" },
          { id: "absent_option", isActive: true, label: "AUSENTE", value: "ausente" },
          { id: "late_option", isActive: true, label: "ATRASO", value: "atraso" },
        ],
        type: "SELECT",
      },
      {
        id: "shift_field",
        isActive: true,
        key: "turno",
        multiple: false,
        name: "Turno",
        options: [
          { id: "day_option", isActive: true, label: "Día", value: "dia" },
        ],
        type: "SELECT",
      },
      {
        id: "sector_field",
        isActive: true,
        key: "sector",
        multiple: false,
        name: "Sector",
        options: [
          { id: "north_option", isActive: true, label: "Norte", value: "norte" },
        ],
        type: "SELECT",
      },
      { id: "revision_field", isActive: true, key: "revision", name: "Revisión", options: [], type: "TEXT" },
      { id: "counter_field", isActive: true, key: "contador", name: "Contador", options: [], type: "INTEGER" },
      { id: "reviewed_on_field", isActive: true, key: "revisado_el", name: "Revisado el", options: [], type: "DATE" },
      { id: "approved_field", isActive: true, key: "aprobado", name: "Aprobado", options: [], type: "BOOLEAN" },
      {
        id: "tags_field",
        isActive: true,
        key: "tags",
        multiple: true,
        name: "Etiquetas",
        options: [
          { id: "tag_option", isActive: true, label: "Tag", value: "tag" },
        ],
        type: "MULTISELECT",
      },
      { id: "observation_field", isActive: true, key: "observacion", name: "Observación", options: [], type: "TEXTAREA" },
    ],
    icon: "clipboard-check",
    id: "attendance",
    name: "Asistencias",
  },
];

describe("AppViewForm", () => {
  it("renders common fields and controlled AppView types", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        submitLabel="Crear experiencia"
      />,
    );

    expect(html).toContain("Nombre");
    expect(html).toContain("Slug");
    expect(html).toContain("Icono opcional");
    expect(html).toContain("Seleccionar icono de experiencia");
    expect(html).toContain("Tipo");
    expect(html).toContain("Registros");
    expect(html).toContain("Flujo");
    expect(html).toContain("Reporte");
    expect(html).toContain("Tablero");
    expect(html).toContain("Dashboard");
    expect(html).toContain("Panel");
    expect(html).toContain("Configuración de registros");
    expect(html).not.toContain("<option value=\"warehouse\">Bodega</option>");
    expect(html).not.toContain("Subvista Estados");
    expect(html).toContain("Crear experiencia");
  });

  it("renders PANEL visual sections without exposing technical JSON", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        initialValues={{
          active: true,
          config: {
            type: "PANEL",
            schemaVersion: 1,
            layout: { columns: 12, rowHeight: 8 },
            filters: [
              { id: "status", label: "Estado", valueType: "OPTION" },
            ],
            datasets: [
              {
                id: "attendance-records",
                name: "Asistencias",
                source: { type: "ENTITY", entityTypeId: "attendance" },
                transformation: {
                  type: "RECORDS",
                  fieldIds: ["person_field", "date_field", "status_field"],
                  pagination: { pageSize: 25 },
                },
              },
            ],
            modules: [
              {
                id: "attendance-table",
                title: "Tabla de asistencia",
                datasetId: "attendance-records",
                visualization: {
                  type: "TABLE",
                  config: {
                    columns: [
                      { fieldId: "date_field", format: "DD-MM-YYYY" },
                      { fieldId: "person_field" },
                      { fieldId: "status_field", valueDisplay: "LABEL" },
                    ],
                    searchable: true,
                    paginated: true,
                  },
                },
                layout: { x: 0, y: 0, w: 12, h: 6 },
              },
            ],
            metrics: [],
            calculatedFields: [],
          },
          icon: "clipboard-check",
          name: "Panel asistencia",
          slug: "panel-asistencia",
          sortOrder: 5,
          type: "PANEL",
        }}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Configuración del panel");
    expect(html).toContain("Fuentes de datos");
    expect(html).toContain("Filtros");
    expect(html).toContain("Módulos");
    expect(html).toContain("Diseño");
    expect(html).toContain("Datos generales");
    expect(html).not.toContain("Cambios sin guardar");
    expect(html).toContain("Vista previa");
    expect(html).toContain("data-panel-section=\"datos-generales\"");
    expect(html).not.toContain("data-panel-section=\"fuentes-de-datos\"");
    expect(html).toContain("Tabla de asistencia");
    expect(html).toContain("DD-MM-YYYY");
    expect(html).toContain('name="panelConfig"');
    expect(html.match(/Guardar experiencia/g)).toHaveLength(1);
    expect(html).toContain('name="saveRequestId"');
    expect(html).not.toContain("<textarea");
  });

  it("defaults new PANEL configs to automatic distribution", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialActionState={{
          success: false,
          values: {
            name: "Panel nuevo",
            slug: "panel-nuevo",
            type: "PANEL",
          },
        }}
        submitLabel="Crear experiencia"
      />,
    );

    expect(hiddenInputValue(html, "panelConfig")).toContain("&quot;distribution&quot;:&quot;AUTO&quot;");
  });

  it("hydrates existing PANEL configs without distribution as manual without marking dirty", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues()}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("&quot;distribution&quot;:&quot;MANUAL&quot;");
    expect(html).not.toContain("Cambios sin guardar");
  });

  it("persists existing PANEL distribution when saving and reopening", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues({
          layout: { columns: 12, rowHeight: 8, distribution: "AUTO" },
        })}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(hiddenInputValue(html, "panelConfig")).toContain("&quot;distribution&quot;:&quot;AUTO&quot;");
    expect(html).not.toContain("Cambios sin guardar");
  });

  it("keeps general fields and panelConfig mounted for submit from every PANEL section", () => {
    const cases = [
      ["fuentes-de-datos", { datasets: ["Error en dataset"] }],
      ["filtros", { filters: ["Error en filtro"] }],
      ["metricas", { metrics: ["Error en métrica"] }],
      ["modulos", { modules: ["Error en módulo"] }],
      ["diseno", { layout: ["Error en layout"] }],
    ] satisfies Array<[string, Record<string, string[]>]>;

    for (const [sectionId, fieldErrors] of cases) {
      const html = renderToStaticMarkup(
        <AppViewForm
          action={noopAction}
          entityTypes={panelEntityTypes()}
          initialActionState={{
            success: false,
            fieldErrors,
          }}
          initialValues={{
            ...panelInitialValues(),
            active: false,
            icon: "folder",
          }}
          submitLabel="Guardar experiencia"
        />,
      );

      expect(html).toContain(`data-panel-section="${sectionId}"`);
      expect(hiddenInputValue(html, "name")).toBe("Panel Procedimientos");
      expect(hiddenInputValue(html, "slug")).toBe("panel-procedimientos");
      expect(hiddenInputValue(html, "icon")).toBe("folder");
      expect(hiddenInputValue(html, "type")).toBe("PANEL");
      expect(hiddenInputValue(html, "sortOrder")).toBe("1");
      expect(hiddenInputValue(html, "active")).toBe("false");
      expect(hiddenInputValue(html, "panelConfig")).toContain("&quot;datasets&quot;");
      expect(hiddenInputValue(html, "panelConfig")).toContain("&quot;modules&quot;");
    }
  });

  it("renders PANEL active state in an independent labelled container", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues()}
        submitLabel="Guardar experiencia"
      />,
    );
    const activeControlIndex = html.indexOf('data-panel-active-control="true"');
    const orderIndex = html.indexOf('name="sortOrder"');

    expect(activeControlIndex).toBeGreaterThan(-1);
    expect(html).toContain("Estado de la experiencia");
    expect(html).toContain("Activa");
    expect(orderIndex).toBeGreaterThan(-1);
    expect(orderIndex).toBeLessThan(activeControlIndex);
    expect(html).toContain("xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_minmax(10rem,auto)]");
  });

  it("renders REPORT table configuration", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        initialValues={{
          active: true,
          config: {
            dateFieldId: "date_field",
            entityTypeId: "attendance",
            presentationMode: "TABLE",
            timeFilter: {
              allowChange: true,
              defaultPeriod: "CURRENT_MONTH",
              mode: "RANGE",
            },
            table: {
              defaultSortDirection: "desc",
              defaultSortFieldId: "date_field",
              visibleFieldIds: ["person_field", "date_field", "status_field"],
            },
            type: "REPORT",
            valueDisplay: {
              status_field: "INTERNAL_VALUE",
            },
          },
          icon: "clipboard-check",
          name: "Asistencia mensual",
          slug: "asistencia-mensual",
          sortOrder: 2,
          type: "REPORT",
        }}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Configuración del reporte");
    expect(html).toContain("Filtro temporal");
    expect(html).toContain("Campo de fecha");
    expect(html).toContain("Presentación");
    expect(html).toContain("Rango");
    expect(html).toContain("Mes actual");
    expect(html).toContain("Permitir cambiar período");
    expect(html).toContain("Tabla");
    expect(html).toContain("Columnas visibles");
    expect(html).toContain('name="visibleFieldIds"');
    expect(html).toContain("Presentación de valores SELECT");
    expect(html).toContain("Estado · Mostrar valores como");
    expect(html).toContain("Etiqueta visible");
    expect(html).toContain("Valor interno");
    expect(html).toContain('name="reportValueDisplay:status_field"');
    expect(html).toContain('value="INTERNAL_VALUE" selected=""');
    expect(html).toContain("Dirección");
    expect(html).toContain("Descendente");
  });

  it("renders REPORT matrix configuration", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        initialValues={{
          active: true,
          config: {
            dateFieldId: "date_field",
            entityTypeId: "attendance",
            matrix: {
              columnFieldId: "date_field",
              rowFieldId: "person_field",
              summaryFieldId: "status_field",
              valueFieldId: "status_field",
            },
            presentationMode: "MATRIX",
            timeFilter: {
              allowChange: false,
              defaultPeriod: "CURRENT_MONTH",
              mode: "MONTH",
            },
            type: "REPORT",
            valueDisplay: {
              status_field: "INTERNAL_VALUE",
            },
          },
          icon: "clipboard-check",
          name: "Matriz asistencia",
          slug: "matriz-asistencia",
          sortOrder: 3,
          type: "REPORT",
        }}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Matriz");
    expect(html).toContain('value="MONTH" selected=""');
    expect(html).toContain("Filas");
    expect(html).toContain("Columnas");
    expect(html).toContain("Valor");
    expect(html).toContain("Resumen lateral");
    expect(html).toContain('name="reportRowFieldId"');
    expect(html).toContain('name="reportSummaryFieldId"');
    expect(html).toContain("Presentación de valores SELECT");
    expect(html).toContain('name="reportValueDisplay:status_field"');
  });

  it("renders STATE_UPDATE CURRENT report table configuration", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        appViews={[
          {
            active: true,
            config: {
              sourceEntityTypeId: "people",
              targetEntityTypeId: "attendance",
              subjectFieldId: "person_field",
              stateFields: [
                { fieldId: "status_field", label: "Estatus actual", required: true },
                { fieldId: "counter_field", label: "Revisión actual", required: true },
                { fieldId: "approved_field", required: false },
              ],
              extraFieldIds: [],
              uniqueness: { mode: "subject" },
              historyMode: "append",
              type: "WORKFLOW",
              workflowKey: "state-update",
            },
            id: "versionado_view",
            name: "Versionado Procedimientos",
            type: "WORKFLOW",
          },
        ]}
        entityTypes={entityTypes}
        initialValues={{
          active: true,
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
            table: {
              defaultSortDirection: "asc",
              defaultSortFieldId: "subject.displayName",
              visibleFieldIds: ["subject.displayName", "state:status_field", "state:counter_field"],
            },
            type: "REPORT",
            valueDisplay: {},
          },
          icon: "clipboard-check",
          name: "Estado actual",
          slug: "estado-actual",
          sortOrder: 4,
          type: "REPORT",
        }}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Fuente del reporte");
    expect(html).toContain("Actualización de estado");
    expect(html).toContain("Versionado Procedimientos");
    expect(html).toContain("Estado actual");
    expect(html).toContain("Tabla");
    expect(html).not.toContain("Matriz");
    expect(html).toContain("Columnas disponibles");
    expect(html).toContain("Personas");
    expect(html).toContain("Estatus actual");
    expect(html).toContain("Revisión actual");
    expect(html).toContain("Actualizado");
    expect(html).toContain('name="visibleFieldIds"');
    expect(html).toMatch(/name="visibleFieldIds" checked="" value="state:counter_field"/);
  });

  it("renders REPORT current status configuration", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        initialValues={{
          active: true,
          config: {
            entityTypeId: "attendance",
            presentationMode: "LATEST_BY_RELATION",
            latestByRelation: {
              relatedEntityTypeId: "people",
              relationFieldId: "person_field",
              requiredValueFieldId: "status_field",
              orderFieldId: "reviewed_on_field",
              displayFieldIds: ["person_field", "status_field", "reviewed_on_field"],
            },
            timeFilter: {
              allowChange: false,
              defaultPeriod: "CURRENT_MONTH",
              mode: "RANGE",
            },
            type: "REPORT",
            valueDisplay: {},
          },
          icon: "clipboard-check",
          name: "Dashboard Procedimientos",
          slug: "dashboard-procedimientos",
          sortOrder: 4,
          type: "REPORT",
        }}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Último por relación");
    expect(html).not.toContain("Estado actual (compatibilidad)");
    expect(html).toContain("Registro relacionado");
    expect(html).toContain("Campo que identifica el registro cuyo estado se mostrará");
    expect(html).toContain("Campo requerido");
    expect(html).toContain("Columnas visibles");
    expect(html).toContain("Entidad relacionada");
    expect(html).toContain('name="latestByRelationRelatedEntityTypeId"');
    expect(html).toContain('name="latestByRelationRelationFieldId"');
    expect(html).toContain('name="latestByRelationRequiredValueFieldId"');
    expect(html).toContain('name="latestByRelationOrderFieldId"');
    expect(html).toContain('name="displayFieldIds"');
    expect(html).toContain('aria-label="Subir Estado"');
    expect(html).toContain('aria-label="Bajar Estado"');
    expect(html).not.toContain("Subvista Estados");
  });

  it("renders the selected workflow configuration", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        initialValues={{
          active: true,
          config: {
            sourceEntityTypeId: "people",
            targetEntityTypeId: "attendance",
            personFieldId: "person_field",
            dateFieldId: "date_field",
            statusFieldId: "status_field",
            defaultCheckInOptionId: "present_option",
            contextFieldIds: ["sector_field", "shift_field"],
            observationFieldId: "observation_field",
            type: "WORKFLOW",
            workflowKey: "attendance",
          },
          icon: "clipboard-check",
          name: "Tomar asistencia",
          slug: "tomar-asistencia",
          sortOrder: 1,
          type: "WORKFLOW",
        }}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Configuración del flujo");
    expect(html).toContain("Entidad fuente");
    expect(html).toContain("Entidad destino");
    expect(html).toContain("Asistencia");
    expect(html).toContain("Campo Persona");
    expect(html).toContain("Campo Fecha");
    expect(html).toContain("Campo Estado");
    expect(html).toContain("Estado predeterminado al registrar");
    expect(html).toContain("Campo Observación");
    expect(html).toContain("Campos de contexto");
    expect(html).toContain("Turno");
    expect(html).toContain("Sector");
    expect(html).toContain('name="contextFieldIds"');
  });


  it("locks inherited required fields and reopens the saved state default",()=>{
    const inherited=entityTypes.map(e=>({...e,fields:e.fields.map(f=>({...f,required:f.id==="status_field"}))}));
    const html=renderToStaticMarkup(<AppViewForm action={noopAction} entityTypes={inherited} initialValues={{active:true,config:{type:"WORKFLOW",workflowKey:"state-update",sourceEntityTypeId:"people",targetEntityTypeId:"attendance",subjectFieldId:"person_field",dateFieldId:"date_field",stateFields:[{fieldId:"status_field",required:false,defaultOptionId:"absent_option"}],extraFieldIds:[],uniqueness:{mode:"subject-date"},historyMode:"update-current"},name:"Generic",slug:"generic",sortOrder:0,type:"WORKFLOW"}} submitLabel="Guardar experiencia"/>);
    expect(html).toContain("Obligatorio por la entidad");
    expect(html).toMatch(/aria-label="Estado: obligatorio por la entidad"[^>]*checked=""/);
    expect(html).toContain('value="absent_option" selected=""');
  });
  it("renders compatible STATE_UPDATE state fields without duplicating extras", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        initialValues={{
          active: true,
          config: {
            sourceEntityTypeId: "people",
            targetEntityTypeId: "attendance",
            subjectFieldId: "person_field",
            stateFields: [
              { fieldId: "status_field", required: true, defaultOptionId: "present_option" },
              { fieldId: "revision_field", required: true },
            ],
            extraFieldIds: ["revision_field", "observation_field"],
            dateFieldId: "date_field",
            uniqueness: { mode: "subject-date" },
            historyMode: "update-current",
            type: "WORKFLOW",
            workflowKey: "state-update",
          },
          icon: "clipboard-check",
          name: "Versionado",
          slug: "versionado",
          sortOrder: 1,
          type: "WORKFLOW",
        }}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Campos de estado");
    expect(html).toContain("Estado");
    expect(html).toContain("Revisión");
    expect(html).toContain("Contador");
    expect(html).toContain("Revisado el");
    expect(html).toContain("Aprobado");
    expect(html).not.toMatch(/name="stateFieldIds"[^>]+value="tags_field"/);
    expect(html).toContain("Opción por defecto · Estado");
    expect(html).not.toContain("Opción por defecto · Revisión");
    expect(html).toContain('name="stateFieldIds"');
    expect(html).not.toMatch(/name="extraFieldIds"[^>]+value="revision_field"/);
  });

  it("renders returned validation errors and preserved workflow values", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        initialActionState={{
          success: false,
          message: "Selecciona el estado por defecto de checking.",
          fieldErrors: {
            defaultCheckInOptionId: ["Selecciona el estado por defecto de checking."],
          },
          values: {
            name: "Registro de Asistencia",
            slug: "registro-de-asistencia",
            type: "WORKFLOW",
            sourceEntityTypeId: "people",
            targetEntityTypeId: "attendance",
            personFieldId: "person_field",
            dateFieldId: "date_field",
            statusFieldId: "status_field",
            defaultCheckInOptionId: "present_option",
            observationFieldId: "observation_field",
          },
        }}
        submitLabel="Crear experiencia"
      />,
    );

    expect(html).toContain("Selecciona el estado por defecto de checking.");
    expect(html).toContain('value="Registro de Asistencia"');
    expect(html).toContain('value="registro-de-asistencia"');
    expect(html).toContain('value="status_field" selected=""');
    expect(html).toContain('value="present_option" selected=""');
  });

  it("renders PANEL in a full-width editor with separate configuration and preview areas", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues()}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("grid w-full gap-4");
    expect(html).toContain("Datos generales");
    expect(html).toContain("Fuentes de datos");
    expect(html).toContain("Filtros");
    expect(html).toContain("Módulos");
    expect(html).toContain("Diseño");
    expect(html).toContain("Vista previa");
    expect(html).toContain("Grilla de 12 columnas");
    expect(html).toContain("Ampliar vista previa");
    expect(html).toContain("Última versión por procedimiento");
    expect(html).toContain("latest-procedure-status");
    expect(html).toContain("TABLE");
    expect(html).toContain("data-panel-preview-table");
    expect(html).toContain("Buscar en tabla...");
    expect(html).toContain('title="Procedimiento"');
    expect(html).toContain('title="Estatus"');
    expect(html).toContain('title="Revisión"');
    expect(html).toContain('title="Fecha"');
    expect(html.indexOf('title="Procedimiento"')).toBeLessThan(html.indexOf('title="Estatus"'));
    expect(html.indexOf('title="Estatus"')).toBeLessThan(html.indexOf('title="Revisión"'));
    expect(html.indexOf('title="Revisión"')).toBeLessThan(html.indexOf('title="Fecha"'));
    expect(html).toContain("Procedimiento ejemplo");
  });

  it("renders PANEL editor items as compact horizontal rows with accessible actions", () => {
    const datasetTitle = "Procedimientos versionados";
    const moduleTitle = "Última versión por procedimiento";
    const config = panelConfigFixture({
      filters: [
        { id: "status-filter", label: "Estado vigente del procedimiento", valueType: "OPTION" },
      ],
      metrics: [
        {
          id: "status-count",
          name: "Cantidad de procedimientos versionados",
          datasetId: "latest-procedure-status",
          aggregation: "COUNT",
          fieldId: null,
          filterIds: [],
        },
      ],
      modules: [
        {
          ...panelConfigFixture().modules[0],
          title: moduleTitle,
        },
      ],
      datasets: [
        {
          ...panelConfigFixture().datasets[0],
          name: datasetTitle,
        },
      ],
    });

    const cases = [
      ["datasets", "datasets", datasetTitle, "Editar dataset", "Eliminar dataset"],
      ["filters", "filters", "Estado vigente del procedimiento", "Editar filtro", "Eliminar filtro"],
      ["metrics", "metrics", "Cantidad de procedimientos versionados", "Editar métrica", "Eliminar métrica"],
      ["modules", "modules", moduleTitle, "Editar módulo", "Eliminar módulo"],
    ] satisfies Array<[string, string, string, string, string]>;

    for (const [sectionId, cardKind, title, editLabel, deleteLabel] of cases) {
      const html = renderToStaticMarkup(
        <AppViewForm
          action={noopAction}
          entityTypes={panelEntityTypes()}
          initialActionState={{ success: false, fieldErrors: { [sectionId]: ["Revisar sección"] } }}
          initialValues={{ ...panelInitialValues(), config }}
          submitLabel="Guardar experiencia"
        />,
      );
      const cardStart = html.indexOf(`data-panel-card="${cardKind}"`);
      const cardEnd = html.indexOf("</article>", cardStart);
      const cardHtml = html.slice(cardStart, cardEnd);
      const headerStart = cardHtml.indexOf('data-panel-card-header="true"');
      const titleStart = cardHtml.indexOf(`>${title}</h4>`);
      const actionsStart = cardHtml.indexOf('data-panel-card-actions="true"');
      const bodyStart = cardHtml.indexOf('data-panel-card-body="true"');

      expect(cardStart).toBeGreaterThan(-1);
      expect(headerStart).toBeGreaterThan(-1);
      expect(titleStart).toBeGreaterThan(headerStart);
      expect(actionsStart).toBeGreaterThan(titleStart);
      expect(bodyStart).toBeGreaterThan(actionsStart);
      expect(cardHtml).toContain(`title="${title}"`);
      expect(cardHtml).toContain(`aria-label="${editLabel}"`);
      expect(cardHtml).toContain(`title="${editLabel}"`);
      expect(cardHtml).toContain(`aria-label="${deleteLabel}"`);
      expect(cardHtml).toContain(`title="${deleteLabel}"`);
      expect(cardHtml).not.toContain("absolute");
      expect(cardHtml).not.toMatch(/\b(?:break-all|truncate|line-clamp-)\b/);
      expect(cardHtml).not.toMatch(/\b(?:-right|-left|-top|-bottom|translate-x|translate-y|left-full|right-full)\b/);
    }
  });

  it("keeps PANEL editor item lists full-width instead of multi-column card grids", () => {
    expect(appViewFormSource).toContain('<div className="grid gap-2">');
    expect(appViewFormSource).not.toContain('className="grid gap-3 lg:grid-cols-2"');
  });

  it("renders PANEL KPI metrics and preview without exposing raw JSON", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialActionState={{ success: false, fieldErrors: { metrics: ["Revisar métricas"] } }}
        initialValues={panelInitialValues({
          metrics: [
            {
              id: "total-registros",
              name: "Total de registros",
              datasetId: "latest-procedure-status",
              aggregation: "COUNT",
              fieldId: null,
              filterIds: [],
            },
          ],
          modules: [
            panelConfigFixture().modules[0],
            {
              id: "total-kpi",
              title: "Total",
              datasetId: "latest-procedure-status",
              visualization: {
                type: "KPI",
                config: {
                  metricId: "total-registros",
                  label: "Total de registros",
                  format: "NUMBER",
                },
              },
              layout: { x: 0, y: 1, w: 4, h: 2 },
            },
          ],
        })}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Métricas");
    expect(html).toContain("Valor de ejemplo 1.234");
    expect(html).toContain("Actualizado 12-09-2026 09:30 (ejemplo)");
    expect(html).toContain("Total de registros");
    expect(html).toContain("Contar registros en Versionado.");
    expect(html).not.toContain("Contar registros registros");
    expect(html).not.toContain("<textarea");
  });

  it("orders PANEL modules by layout position independently of array order", () => {
    const modules = [
      {
        id: "kpi-1",
        title: "Indicador",
        datasetId: "latest-procedure-status",
        visualization: {
          type: "KPI" as const,
          config: { metricId: "metric-1", label: "Indicador", format: "NUMBER" as const },
        },
        layout: { x: 0, y: 2, w: 4, h: 2 },
      },
      {
        id: "table-1",
        title: "Tabla",
        datasetId: "latest-procedure-status",
        visualization: panelConfigFixture().modules[0]?.visualization ?? {
          type: "TABLE" as const,
          config: { columns: [{ fieldId: "procedure_field" }], searchable: true, paginated: true },
        },
        layout: { x: 0, y: 0, w: 12, h: 6 },
      },
    ];

    expect(sortPanelModulesByLayout(modules).map((module) => module.id)).toEqual(["table-1", "kpi-1"]);
  });

  it("renders preview in spatial order and serializes PANEL modules in the same order", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues({
          metrics: [
            {
              id: "metric-1",
              name: "Indicador",
              datasetId: "latest-procedure-status",
              aggregation: "COUNT",
              fieldId: null,
              filterIds: [],
            },
          ],
          modules: [
            {
              id: "kpi-1",
              title: "Indicador",
              datasetId: "latest-procedure-status",
              visualization: {
                type: "KPI",
                config: { metricId: "metric-1", label: "Indicador", format: "NUMBER" },
              },
              layout: { x: 0, y: 2, w: 4, h: 2 },
            },
            {
              ...panelConfigFixture().modules[0],
              id: "table-1",
              title: "Tabla",
              layout: { x: 0, y: 0, w: 12, h: 6 },
            },
          ],
        })}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html.indexOf("x0 y0 · 12x6")).toBeLessThan(html.indexOf("x0 y2 · 4x2"));
    expect(html.indexOf("&quot;id&quot;:&quot;table-1&quot;")).toBeLessThan(
      html.indexOf("&quot;id&quot;:&quot;kpi-1&quot;"),
    );
    expect(html).toContain("x0 y0 · 12x6");
    expect(html).toContain("x0 y2 · 4x2");
  });

  it("packs moved PANEL modules deterministically without overlaps", () => {
    const kpi = {
      id: "kpi-1",
      title: "Indicador",
      layout: { x: 0, y: 2, w: 4, h: 2 },
    };
    const table = {
      id: "table-1",
      title: "Tabla",
      layout: { x: 0, y: 0, w: 12, h: 6 },
    };

    expect(packPanelModules([kpi, table], 12).map((module) => module.layout)).toEqual([
      { x: 0, y: 0, w: 4, h: 2 },
      { x: 0, y: 2, w: 12, h: 6 },
    ]);
    expect(panelModuleLayoutOverlaps(packPanelModules([kpi, table], 12))).toEqual([]);
  });

  it("packs three KPI modules in the same row and sends a full-width module to the next row", () => {
    const kpi = (id: string) => ({ id, layout: { x: 0, y: 0, w: 4, h: 2 } });
    const table = { id: "table-1", layout: { x: 0, y: 0, w: 12, h: 6 } };

    expect(packPanelModules([kpi("kpi-1"), kpi("kpi-2"), kpi("kpi-3"), table], 12).map((module) => module.layout)).toEqual([
      { x: 0, y: 0, w: 4, h: 2 },
      { x: 4, y: 0, w: 4, h: 2 },
      { x: 8, y: 0, w: 4, h: 2 },
      { x: 0, y: 2, w: 12, h: 6 },
    ]);
  });

  it("keeps KPI width 2 when organizing five KPI modules before a TABLE", () => {
    const kpi = (id: string) => ({ id, layout: { x: 0, y: 0, w: 2, h: 2 } });
    const table = { id: "table-1", layout: { x: 0, y: 0, w: 12, h: 6 } };

    expect(packPanelModules([
      kpi("kpi-1"),
      kpi("kpi-2"),
      kpi("kpi-3"),
      kpi("kpi-4"),
      kpi("kpi-5"),
      table,
    ], 12).map((module) => module.layout)).toEqual([
      { x: 0, y: 0, w: 2, h: 2 },
      { x: 2, y: 0, w: 2, h: 2 },
      { x: 4, y: 0, w: 2, h: 2 },
      { x: 6, y: 0, w: 2, h: 2 },
      { x: 8, y: 0, w: 2, h: 2 },
      { x: 0, y: 2, w: 12, h: 6 },
    ]);
  });

  it("keeps six KPI modules with width 2 in the first row", () => {
    const modules = Array.from({ length: 6 }, (_, index) => ({
      id: `kpi-${index + 1}`,
      layout: { x: 0, y: 0, w: 2, h: 2 },
    }));

    expect(packPanelModules(modules, 12).map((module) => module.layout)).toEqual([
      { x: 0, y: 0, w: 2, h: 2 },
      { x: 2, y: 0, w: 2, h: 2 },
      { x: 4, y: 0, w: 2, h: 2 },
      { x: 6, y: 0, w: 2, h: 2 },
      { x: 8, y: 0, w: 2, h: 2 },
      { x: 10, y: 0, w: 2, h: 2 },
    ]);
  });

  it("renders and serializes PANEL modules with KPI width 2 unchanged", () => {
    const metrics = Array.from({ length: 5 }, (_, index) => ({
      id: `metric-${index + 1}`,
      name: `Indicador ${index + 1}`,
      datasetId: "latest-procedure-status",
      aggregation: "COUNT" as const,
      fieldId: null,
      filterIds: [],
    }));
    const modules = [
      ...metrics.map((metric, index) => ({
        id: `kpi-${index + 1}`,
        title: metric.name,
        datasetId: "latest-procedure-status",
        visualization: {
          type: "KPI" as const,
          config: { metricId: metric.id, label: metric.name, format: "INTEGER" as const },
        },
        layout: { x: index * 2, y: 0, w: 2, h: 2 },
      })),
      {
        ...panelConfigFixture().modules[0],
        id: "table-1",
        title: "Tabla",
        layout: { x: 0, y: 2, w: 12, h: 6 },
      },
    ];

    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues({ metrics, modules })}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("x0 y0 · 2x2");
    expect(html).toContain("x8 y0 · 2x2");
    expect(html).toContain("x0 y2 · 12x6");
    expect(html).toContain("&quot;w&quot;:2");
    expect(html).not.toContain("&quot;w&quot;:3");
    expect(html.indexOf("x8 y0 · 2x2")).toBeLessThan(html.indexOf("x0 y2 · 12x6"));
  });

  it("changes existing KPI width from 3 to 2 through editor layout updates before organizing and reopening", () => {
    const metrics = Array.from({ length: 5 }, (_, index) => ({
      id: `metric-${index + 1}`,
      name: `Indicador ${index + 1}`,
      datasetId: "latest-procedure-status",
      aggregation: "COUNT" as const,
      fieldId: null,
      filterIds: [],
    }));
    const existingKpis = metrics.map((metric, index) => ({
      id: `kpi-${index + 1}`,
      title: metric.name,
      datasetId: "latest-procedure-status",
      visualization: {
        type: "KPI" as const,
        config: { metricId: metric.id, label: metric.name, format: "INTEGER" as const },
      },
      layout: { x: index * 3, y: 0, w: 3, h: 2 },
    }));
    const table = {
      ...panelConfigFixture().modules[0],
      id: "table-1",
      title: "Tabla",
      layout: { x: 0, y: 2, w: 12, h: 6 },
    };

    const editedByModuleControl = existingKpis.reduce(
      (current, module) => updatePanelModuleLayoutValue(current, module.id, "w", 2),
      [...existingKpis, table],
    );
    expect(editedByModuleControl.slice(0, 5).map((module) => module.layout.w)).toEqual([2, 2, 2, 2, 2]);

    const editedByInspector = updatePanelModuleLayoutValue(editedByModuleControl, "kpi-5", "w", 2);
    const organized = packPanelModules(editedByInspector, 12);
    const config = panelConfigFixture({ metrics, modules: organized });
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues(config)}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(organized.map((module) => module.layout)).toEqual([
      { x: 0, y: 0, w: 2, h: 2 },
      { x: 2, y: 0, w: 2, h: 2 },
      { x: 4, y: 0, w: 2, h: 2 },
      { x: 6, y: 0, w: 2, h: 2 },
      { x: 8, y: 0, w: 2, h: 2 },
      { x: 0, y: 2, w: 12, h: 6 },
    ]);
    expect(html).toContain("x8 y0 · 2x2");
    expect(html).toContain("&quot;w&quot;:2");
    expect(html).not.toContain("&quot;w&quot;:3");
  });

  it("automatic distribution repacks after resizing even when modules did not overlap", () => {
    const modules = [
      { id: "kpi-1", layout: { x: 0, y: 0, w: 3, h: 2 } },
      { id: "kpi-2", layout: { x: 3, y: 0, w: 3, h: 2 } },
      { id: "kpi-3", layout: { x: 6, y: 0, w: 3, h: 2 } },
      { id: "kpi-4", layout: { x: 9, y: 0, w: 3, h: 2 } },
      { id: "kpi-5", layout: { x: 0, y: 2, w: 3, h: 2 } },
      { id: "table-1", layout: { x: 0, y: 4, w: 12, h: 6 } },
    ];
    const resized = modules.reduce(
      (current, module) => module.id.startsWith("kpi-")
        ? updatePanelModuleLayoutValue(current, module.id, "w", 2)
        : current,
      modules,
    );

    expect(panelModuleLayoutOverlaps(resized)).toEqual([]);
    expect(distributePanelModules(resized, 12, "AUTO").map((module) => module.layout)).toEqual([
      { x: 0, y: 0, w: 2, h: 2 },
      { x: 2, y: 0, w: 2, h: 2 },
      { x: 4, y: 0, w: 2, h: 2 },
      { x: 6, y: 0, w: 2, h: 2 },
      { x: 8, y: 0, w: 2, h: 2 },
      { x: 0, y: 2, w: 12, h: 6 },
    ]);
  });

  it("manual distribution preserves positions after resizing", () => {
    const modules = [
      { id: "kpi-1", layout: { x: 0, y: 0, w: 3, h: 2 } },
      { id: "kpi-2", layout: { x: 3, y: 0, w: 3, h: 2 } },
      { id: "table-1", layout: { x: 0, y: 2, w: 12, h: 6 } },
    ];
    const resized = updatePanelModuleLayoutValue(modules, "kpi-1", "w", 2);

    expect(distributePanelModules(resized, 12, "MANUAL").map((module) => module.layout)).toEqual([
      { x: 0, y: 0, w: 2, h: 2 },
      { x: 3, y: 0, w: 3, h: 2 },
      { x: 0, y: 2, w: 12, h: 6 },
    ]);
  });

  it("detects and warns about overlapping PANEL modules in preview", () => {
    const modules = [
      {
        id: "kpi-1",
        title: "Indicador",
        layout: { x: 0, y: 1, w: 4, h: 2 },
      },
      {
        id: "table-1",
        title: "Tabla",
        layout: { x: 0, y: 0, w: 12, h: 6 },
      },
    ];

    expect(panelModuleLayoutOverlaps(modules).map((overlap) => [
      overlap.left.title,
      overlap.right.title,
    ])).toEqual([["Indicador", "Tabla"]]);

    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues({
          metrics: [
            {
              id: "metric-1",
              name: "Indicador",
              datasetId: "latest-procedure-status",
              aggregation: "COUNT",
              fieldId: null,
              filterIds: [],
            },
          ],
          modules: [
            {
              id: "kpi-1",
              title: "Indicador",
              datasetId: "latest-procedure-status",
              visualization: {
                type: "KPI",
                config: { metricId: "metric-1", label: "Indicador", format: "NUMBER" },
              },
              layout: { x: 0, y: 1, w: 4, h: 2 },
            },
            {
              ...panelConfigFixture().modules[0],
              id: "table-1",
              title: "Tabla",
              layout: { x: 0, y: 0, w: 12, h: 6 },
            },
          ],
        })}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Se solapa con Tabla.");
    expect(html).toContain("Se solapa con Indicador.");
    expect(html).toContain("x0 y0 · 12x6");
    expect(html).toContain("x0 y1 · 4x2");
  });

  it("renders explicit MONEY and PERCENT KPI presentation controls", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues({
          metrics: [
            {
              id: "monto-total",
              name: "Monto total",
              datasetId: "latest-procedure-status",
              aggregation: "SUM",
              fieldId: "revision_field",
              filterIds: [],
            },
            {
              id: "avance",
              name: "Avance",
              datasetId: "latest-procedure-status",
              aggregation: "AVG",
              fieldId: "revision_field",
              filterIds: [],
            },
          ],
          modules: [
            {
              id: "monto-kpi",
              title: "Monto",
              datasetId: "latest-procedure-status",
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
            {
              id: "avance-kpi",
              title: "Avance",
              datasetId: "latest-procedure-status",
              visualization: {
                type: "KPI",
                config: {
                  metricId: "avance",
                  label: "Avance",
                  format: "PERCENT",
                  percentScale: "RATIO",
                },
              },
              layout: { x: 4, y: 0, w: 4, h: 2 },
            },
          ],
        })}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("CLP");
    expect(html).toContain("$");
    expect(html).toContain("25 %");
  });

  it("renders PANEL metric conditions with labels and serialized typed values", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues({
          metrics: [
            {
              id: "procedimientos-e1",
              name: "Procedimientos E1",
              datasetId: "latest-procedure-status",
              aggregation: "COUNT",
              fieldId: null,
              filterIds: [],
              conditions: [
                {
                  fieldId: "status_field",
                  operator: "EQUALS",
                  value: { type: "OPTION", optionId: "e1" },
                },
              ],
            },
          ],
        })}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Procedimientos E1");
    expect(html).toContain("&quot;conditions&quot;:[{&quot;fieldId&quot;:&quot;status_field&quot;,&quot;operator&quot;:&quot;EQUALS&quot;,&quot;value&quot;:{&quot;type&quot;:&quot;OPTION&quot;,&quot;optionId&quot;:&quot;e1&quot;}}]");
    expect(html).not.toContain("status_field</option>");
  });

  it("cleans metric conditions when a PANEL dataset changes", () => {
    const entities = panelEntityTypes();
    const versionado = entities.find((entityType) => entityType.id === "versions");
    const dataset = {
      id: "dataset-1",
      name: "Versionado",
      source: { type: "ENTITY" as const, entityTypeId: "versions" },
      transformation: {
        type: "RECORDS" as const,
        fieldIds: ["status_field"],
        pagination: { pageSize: 25 },
      },
    };
    const cleanedDataset = cleanPanelDatasetForEntity({
      ...dataset,
      transformation: {
        type: "RECORDS",
        fieldIds: ["date_field"],
        pagination: { pageSize: 25 },
      },
    }, versionado, entities);

    expect(cleanPanelMetricsForDatasets([
      {
        id: "metric-1",
        name: "Métrica",
        datasetId: "dataset-1",
        aggregation: "COUNT",
        fieldId: null,
        filterIds: [],
        conditions: [
          { fieldId: "status_field", operator: "EQUALS", value: { type: "OPTION", optionId: "e1" } },
          { fieldId: "date_field", operator: "IS_NOT_EMPTY" },
        ],
      },
    ], [cleanedDataset])).toEqual([
      {
        id: "metric-1",
        name: "Métrica",
        datasetId: "dataset-1",
        aggregation: "COUNT",
        fieldId: null,
        filterIds: [],
        conditions: [
          { fieldId: "date_field", operator: "IS_NOT_EMPTY" },
        ],
      },
    ]);
  });

  it("cleans metric condition values when field or operator changes", () => {
    const statusField = panelEntityTypes()
      .flatMap((entityType) => entityType.fields)
      .find((field) => field.id === "status_field");
    const dateField = panelEntityTypes()
      .flatMap((entityType) => entityType.fields)
      .find((field) => field.id === "date_field");

    expect(statusField).toBeTruthy();
    expect(dateField).toBeTruthy();
    if (!statusField || !dateField) return;

    expect(cleanPanelMetricConditionForField({
      fieldId: "status_field",
      operator: "EQUALS",
      value: { type: "TEXT", value: "E1" },
    }, statusField)).toEqual({
      fieldId: "status_field",
      operator: "EQUALS",
      value: { type: "OPTION", optionId: "e1" },
    });

    expect(cleanPanelMetricConditionForField({
      fieldId: "date_field",
      operator: "IS_EMPTY",
      value: { type: "DATE", value: "2026-09-01" },
    }, dateField)).toEqual({
      fieldId: "date_field",
      operator: "IS_EMPTY",
    });
  });

  it("cleans incompatible KPI presentation properties when format changes", () => {
    expect(cleanPanelKpiConfigForFormat({
      metricId: "monto-total",
      label: "Monto total",
      format: "MONEY",
      currencyCode: "CLP",
    }, "NUMBER")).toEqual({
      metricId: "monto-total",
      label: "Monto total",
      format: "NUMBER",
    });

    expect(cleanPanelKpiConfigForFormat({
      metricId: "avance",
      label: "Avance",
      format: "PERCENT",
      percentScale: "WHOLE",
    }, "MONEY")).toEqual({
      metricId: "avance",
      label: "Avance",
      format: "MONEY",
      currencyCode: "CLP",
    });

    expect(cleanPanelKpiConfigForFormat({
      metricId: "avance",
      label: "Avance",
      format: "NUMBER",
    }, "PERCENT")).toEqual({
      metricId: "avance",
      label: "Avance",
      format: "PERCENT",
      percentScale: "RATIO",
    });
  });

  it("keeps non-PANEL AppViews on the existing narrow form layout", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={entityTypes}
        submitLabel="Crear experiencia"
      />,
    );

    expect(html).not.toContain("grid w-full gap-4");
    expect(html).not.toContain("Vista previa");
  });

  it("deep-clones PANEL sheet drafts so nested arrays and layout are isolated", () => {
    const source: {
      metrics: Array<{
        aggregation: "COUNT";
        conditions: PanelConfig["metrics"][number]["conditions"];
        datasetId: string;
        fieldId: null;
        filterIds: string[];
        id: string;
        name: string;
      }>;
      modules: PanelConfig["modules"];
    } = {
      metrics: [
        {
          id: "metric-1",
          name: "E1",
          datasetId: "latest-procedure-status",
          aggregation: "COUNT" as const,
          fieldId: null,
          filterIds: [],
          conditions: [
            {
              fieldId: "status_field",
              operator: "EQUALS" as const,
              value: { type: "OPTION" as const, optionId: "e1" },
            },
          ],
        },
      ],
      modules: [
        {
          id: "table-1",
          title: "Tabla",
          datasetId: "latest-procedure-status",
          visualization: {
            type: "TABLE" as const,
            config: {
              columns: [{ fieldId: "status_field" }],
              searchable: true,
              paginated: true,
            },
          },
          layout: { x: 0, y: 0, w: 12, h: 6 },
        },
      ],
    };
    const draft = clonePanelEditorValue(source);

    draft.metrics[0].conditions?.push({
      fieldId: "revision_field",
      operator: "IS_NOT_EMPTY",
    });
    if (draft.modules[0].visualization.type === "TABLE") {
      draft.modules[0].visualization.config.columns.push({ fieldId: "date_field" });
    }
    draft.modules[0].layout.x = 4;

    expect(source.metrics[0].conditions).toHaveLength(1);
    expect(source.modules[0].visualization.type === "TABLE" ? source.modules[0].visualization.config.columns : []).toHaveLength(1);
    expect(source.modules[0].layout.x).toBe(0);
  });

  it("cleans dependent PANEL references when deleting datasets, filters, metrics and modules", () => {
    const config = panelConfigFixture({
      filters: [{ id: "status-filter", label: "Estado", valueType: "OPTION" }],
      datasets: [
        {
          ...panelConfigFixture().datasets[0],
          filters: [{ type: "PANEL_FILTER" as const, filterId: "status-filter", fieldId: "status_field", operator: "EQ" as const }],
        },
      ],
      metrics: [
        {
          id: "metric-1",
          name: "Total",
          datasetId: "latest-procedure-status",
          aggregation: "COUNT" as const,
          fieldId: null,
          filterIds: ["status-filter"],
          conditions: [],
        },
      ],
      modules: [
        ...panelConfigFixture().modules,
        {
          id: "kpi-1",
          title: "Total",
          datasetId: "latest-procedure-status",
          visualization: {
            type: "KPI" as const,
            config: { metricId: "metric-1", label: "Total", format: "INTEGER" as const },
          },
          layout: { x: 0, y: 6, w: 4, h: 2 },
        },
      ],
    });

    const withoutFilter = removePanelFilterAt({
      filters: [{ ...config.filters[0], fieldId: "status_field", operator: "EQ" }],
      metrics: config.metrics,
    }, 0);
    expect(withoutFilter.filters).toEqual([]);
    expect(withoutFilter.metrics[0].filterIds).toEqual([]);

    const withoutMetric = removePanelMetricAt({ metrics: config.metrics, modules: config.modules }, 0);
    expect(withoutMetric.metrics).toEqual([]);
    expect(withoutMetric.modules.some((module) => module.visualization.type === "KPI")).toBe(false);

    expect(removePanelModuleAt(config.modules, 0).map((module) => module.id)).toEqual(["kpi-1"]);

    const withoutDataset = removePanelDatasetAt({
      datasets: config.datasets,
      filters: [{ ...config.filters[0], fieldId: "status_field", operator: "EQ" }],
      metrics: config.metrics,
      modules: config.modules,
    }, 0);
    expect(withoutDataset.datasets).toEqual([]);
    expect(withoutDataset.filters).toEqual([]);
    expect(withoutDataset.metrics).toEqual([]);
    expect(withoutDataset.modules).toEqual([]);
  });

  it("shows an action to repair incompatible columns in an existing invalid PANEL config", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues({
          datasets: [
            {
              id: "dataset-1",
              name: "Versionado",
              source: { type: "ENTITY", entityTypeId: "versions" },
              transformation: {
                type: "RECORDS",
                fieldIds: ["procedure_field", "status_field"],
                pagination: { pageSize: 25 },
              },
            },
          ],
          modules: [
            {
              id: "table-1",
              title: "Tabla",
              datasetId: "dataset-1",
              visualization: {
                type: "TABLE",
                config: {
                  columns: [
                    { fieldId: "number_field" },
                    { fieldId: "status_field" },
                  ],
                  searchable: true,
                  paginated: true,
                },
              },
              layout: { x: 0, y: 0, w: 12, h: 6 },
            },
          ],
        })}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("La columna Número no pertenece al dataset Versionado.");
    expect(html).not.toContain("number_field no pertenece");
  });

  it("creates a TABLE-only module with explicit dataset columns when no metrics exist", () => {
    const datasets = [{
      id: "version-records",
      source: { type: "ENTITY" as const, entityTypeId: "versions" },
      transformation: { type: "RECORDS" as const, fieldIds: ["status_field", "date_field"] },
    }];

    const tableModule = defaultPanelModule(datasets, [], [], 12);

    expect(tableModule.visualization.type).toBe("TABLE");
    if (tableModule.visualization.type !== "TABLE") return;
    expect(tableModule.datasetId).toBe("version-records");
    expect(tableModule.visualization.config.columns).toEqual([
      { fieldId: "status_field" },
      { fieldId: "date_field" },
    ]);
  });

  it("selects columns in a repairable TABLE, saves it strictly, and reopens the preserved PANEL", () => {
    const initial = panelConfigFixture({
      layout: { columns: 12, distribution: "MANUAL", rowHeight: 8 },
      filters: [{ id: "status", label: "Estado", valueType: "OPTION" }],
      datasets: panelConfigFixture().datasets.map((dataset) => ({ ...dataset, filters: [] })),
      modules: [{
        ...panelConfigFixture().modules[0],
        visualization: { type: "TABLE", config: { columns: [], searchable: true, paginated: true } },
      }],
    });
    const stored = Object.fromEntries(Object.entries(initial).filter(([key]) => key !== "type"));
    const editor = parseAppViewConfigForEditor({ type: "PANEL", config: stored } as never);
    expect(editor.config.type).toBe("PANEL");
    if (editor.config.type !== "PANEL") return;

    let modules = editor.config.modules;
    const moduleEditor = PanelModuleEditor({
      datasets: editor.config.datasets,
      entityTypes: panelEntityTypes(),
      filters: panelEditorFilters(editor.config),
      index: 0,
      layoutColumns: editor.config.layout.columns,
      layoutDistribution: "MANUAL",
      metrics: editor.config.metrics,
      module: modules[0],
      modules,
      setModules: (value) => { modules = value; },
      spatialIndex: 0,
      spatialModules: modules,
    });
    const statusLabel = findEditorElement(moduleEditor, (element) =>
      element.type === "label" && editorText(element).includes("Estatus"));
    const statusCheckbox = findEditorElement(statusLabel, (element) =>
      element.type === "input" && element.props.type === "checkbox");
    expect(statusCheckbox?.props.checked).toBe(false);
    (statusCheckbox?.props.onChange as (event: { target: { checked: boolean } }) => void)({
      target: { checked: true },
    });

    const saved = buildPanelConfig({
      baseConfig: editor.config,
      columns: editor.config.layout.columns,
      distribution: editor.config.layout.distribution ?? "MANUAL",
      rowHeight: editor.config.layout.rowHeight ?? 8,
      datasets: editor.config.datasets,
      filters: panelEditorFilters(editor.config),
      metrics: editor.config.metrics,
      modules,
    });
    const persisted = Object.fromEntries(Object.entries(saved).filter(([key]) => key !== "type"));
    const reopened = parseAppViewConfig({ type: "PANEL", config: persisted } as never);

    expect(reopened.type).toBe("PANEL");
    if (reopened.type !== "PANEL") return;
    expect(reopened.filters).toEqual(initial.filters);
    expect(reopened.datasets).toEqual(initial.datasets);
    expect(reopened.metrics).toEqual(initial.metrics);
    expect(reopened.layout).toEqual(initial.layout);
    expect(reopened.modules[0]).toMatchObject({
      id: initial.modules[0].id,
      datasetId: initial.modules[0].datasetId,
      layout: initial.modules[0].layout,
      visualization: { type: "TABLE", config: { columns: [{ fieldId: "status_field" }] } },
    });
  });

  it("cleans Procedimientos fields and table columns when the dataset entity changes to Versionado", () => {
    const entities = panelEntityTypes();
    const versionado = entities.find((entityType) => entityType.id === "versions");
    const dataset = {
      id: "dataset-1",
      name: "Dataset",
      source: { type: "ENTITY" as const, entityTypeId: "versions" },
      transformation: {
        type: "RECORDS" as const,
        fieldIds: ["number_field", "status_field"],
        pagination: { pageSize: 25 },
      },
    };
    const cleanedDataset = cleanPanelDatasetForEntity(dataset, versionado, entities);
    const cleanedModules = cleanPanelModulesForDatasets([
      {
        id: "table-1",
        title: "Tabla",
        datasetId: "dataset-1",
        visualization: {
          type: "TABLE",
          config: {
            columns: [{ fieldId: "number_field" }, { fieldId: "status_field" }],
          },
        },
        layout: { x: 0, y: 0, w: 12, h: 6 },
      },
    ], [cleanedDataset]);

    expect(cleanedDataset.transformation.fieldIds).toEqual(["status_field"]);
    expect(cleanedModules[0]?.visualization.type).toBe("TABLE");
    if (cleanedModules[0]?.visualization.type !== "TABLE") return;
    expect(cleanedModules[0].visualization.config.columns).toEqual([{ fieldId: "status_field" }]);
  });

  it("keeps fields that are still valid when the PANEL dataset entity changes", () => {
    const entities = panelEntityTypes();
    const versionado = entities.find((entityType) => entityType.id === "versions");
    const cleaned = cleanPanelDatasetForEntity({
      id: "dataset-1",
      source: { type: "ENTITY", entityTypeId: "versions" },
      transformation: {
        type: "RECORDS",
        fieldIds: ["status_field", "missing_field", "date_field"],
      },
    }, versionado, entities);

    expect(cleaned.transformation.fieldIds).toEqual(["status_field", "date_field"]);
  });

  it("cleans incompatible transformation properties when switching PANEL transformation modes", () => {
    const latestConfig = panelInitialValues().config;
    const dataset = latestConfig.type === "PANEL" ? latestConfig.datasets[0] : undefined;
    expect(dataset?.transformation.type).toBe("LATEST_BY_RELATION");

    const recordsDataset = {
      ...dataset!,
      transformation: {
        type: "RECORDS" as const,
        fieldIds: dataset!.transformation.fieldIds,
        pagination: dataset!.transformation.pagination,
      },
    };

    expect(recordsDataset.transformation).not.toHaveProperty("relationFieldId");
    expect(recordsDataset.transformation).not.toHaveProperty("orderFieldId");

    const latestDataset = {
      ...recordsDataset,
      transformation: {
        type: "LATEST_BY_RELATION" as const,
        relatedEntityTypeId: "procedures",
        relationFieldId: "",
        orderFieldId: "",
        requiredValueFieldId: undefined,
        fieldIds: recordsDataset.transformation.fieldIds,
        pagination: recordsDataset.transformation.pagination,
      },
    };

    expect(latestDataset.transformation).not.toHaveProperty("sort");
    expect(latestDataset.transformation).not.toHaveProperty("filters");
  });

  it("cleans invalid table columns when a TABLE module changes datasets", () => {
    const datasets = [
      {
        id: "procedures-records",
        source: { type: "ENTITY" as const, entityTypeId: "procedures" },
        transformation: { type: "RECORDS" as const, fieldIds: ["number_field"] },
      },
      {
        id: "version-records",
        source: { type: "ENTITY" as const, entityTypeId: "versions" },
        transformation: { type: "RECORDS" as const, fieldIds: ["status_field", "date_field"] },
      },
    ];
    const panelModule = {
      id: "table-1",
      datasetId: "version-records",
      visualization: {
        type: "TABLE" as const,
        config: {
          columns: [{ fieldId: "number_field" }, { fieldId: "date_field" }],
        },
      },
      layout: { x: 0, y: 0, w: 12, h: 6 },
    };

    const cleanedModule = cleanPanelModulesForDatasets([panelModule], datasets)[0];

    expect(cleanedModule?.visualization.type).toBe("TABLE");
    if (cleanedModule?.visualization.type !== "TABLE") return;
    expect(cleanedModule.visualization.config.columns).toEqual([
      { fieldId: "date_field" },
    ]);
  });

  it("cleans metric field and filter dependencies when a PANEL dataset changes", () => {
    const datasets = [
      {
        id: "version-records",
        source: { type: "ENTITY" as const, entityTypeId: "versions" },
        filters: [{ type: "PANEL_FILTER" as const, filterId: "status", fieldId: "status_field", operator: "EQ" as const }],
        transformation: { type: "RECORDS" as const, fieldIds: ["status_field", "date_field"] },
      },
      {
        id: "procedure-records",
        source: { type: "ENTITY" as const, entityTypeId: "procedures" },
        transformation: { type: "RECORDS" as const, fieldIds: ["number_field"] },
      },
    ];

    expect(cleanPanelMetricsForDatasets([
      {
        id: "metric-1",
        name: "Métrica",
        datasetId: "procedure-records",
        aggregation: "COUNT_VALUES",
        fieldId: "status_field",
        filterIds: ["status"],
      },
    ], datasets)).toEqual([
      {
        id: "metric-1",
        name: "Métrica",
        datasetId: "procedure-records",
        aggregation: "COUNT_VALUES",
        fieldId: null,
        filterIds: [],
      },
    ]);
  });

  it("reports incompatible columns for a module so the UI can repair legacy configs", () => {
    const datasets = [{
      id: "version-records",
      source: { type: "ENTITY" as const, entityTypeId: "versions" },
      transformation: { type: "RECORDS" as const, fieldIds: ["status_field"] },
    }];
    const panelModule = {
      id: "table-1",
      datasetId: "version-records",
      visualization: {
        type: "TABLE" as const,
        config: {
          columns: [{ fieldId: "number_field" }, { fieldId: "status_field" }],
        },
      },
      layout: { x: 0, y: 0, w: 12, h: 6 },
    };

    expect(incompatiblePanelColumns(panelModule, datasets)).toEqual([{ fieldId: "number_field" }]);
  });

  it("offers a related field to an existing TABLE immediately and preserves its columns after reopening", () => {
    const entityTypes = [
      { id: "catalog", name: "Catalog", icon: "folder", fields: [
        { id: "category", isActive: true, key: "category", name: "Category", type: "SELECT", options: [] },
      ] },
      { id: "entries", name: "Entries", icon: "folder", fields: [
        { id: "identifier", isActive: true, key: "identifier", name: "Identifier", type: "TEXT", options: [] },
        { id: "created", isActive: true, key: "created", name: "Created", type: "DATE", options: [] },
        { id: "catalog_link", isActive: true, key: "catalog", name: "Catalog link", type: "RELATION", options: [],
          config: { relationKind: "ONE", targetEntityTypeId: "catalog" } },
      ] },
    ];
    const relatedId = panelRelatedFieldId("catalog_link", "category");
    let datasets: DatasetDefinition[] = [{ id: "entries_dataset", name: "Entries", source: { type: "ENTITY" as const, entityTypeId: "entries" },
      transformation: { type: "RECORDS" as const, fieldIds: ["identifier", "created"] } }];
    const originalColumns = [{ fieldId: "created", format: "DD-MM-YYYY" }, { fieldId: "identifier" }];
    let modules: PanelModule[] = [{ id: "existing_table", datasetId: "entries_dataset", title: "Entries", layout: { x: 0, y: 0, w: 12, h: 6 },
      visualization: { type: "TABLE" as const, config: { columns: originalColumns, paginated: true } } }];
    const datasetEditor = PanelDatasetEditor({ dataset: datasets[0], datasets, entityTypes, filters: [], index: 0,
      metrics: [], modules, setDatasets: (value) => { datasets = value; }, setFilters: () => {}, setMetrics: () => {},
      setModules: (value) => { modules = value; }, setNotice: () => {} });
    const checklist = findEditorElement(datasetEditor, (element) => element.props.name ===
      "panelDatasetRelatedFields:entries_dataset:catalog_link");
    expect(checklist).toBeDefined();
    (checklist?.props.setSelected as (ids: string[]) => void)(["category"]);
    expect(datasets[0].relatedFields).toEqual([{ relationFieldId: "catalog_link", fieldId: "category" }]);
    expect(modules[0].visualization).toMatchObject({ config: { columns: originalColumns } });

    const moduleProps = { datasets, entityTypes, filters: [], index: 0, layoutColumns: 12,
      layoutDistribution: "MANUAL" as const, metrics: [], module: modules[0], modules,
      setModules: (value: PanelModule[]) => { modules = value; }, spatialIndex: 0, spatialModules: modules };
    const moduleEditor = PanelModuleEditor(moduleProps);
    const relatedLabel = findEditorElement(moduleEditor, (element) => element.type === "label" &&
      editorText(element).includes("Catalog link · Category"));
    expect(relatedLabel).toBeDefined();
    const checkbox = findEditorElement(relatedLabel, (element) => element.type === "input" && element.props.type === "checkbox");
    (checkbox?.props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: true } });
    expect(modules[0].visualization).toMatchObject({ config: { columns: [...originalColumns, { fieldId: relatedId }] } });

    const saved = buildPanelConfig({ columns: 12, distribution: "MANUAL", rowHeight: 8, datasets, filters: [], metrics: [], modules });
    const persistedConfig = Object.fromEntries(Object.entries(saved).filter(([key]) => key !== "type"));
    const reopened = parseAppViewConfig({ type: "PANEL", config: { panelConfig: JSON.stringify(persistedConfig) } });
    expect(reopened.type).toBe("PANEL");
    if (reopened.type !== "PANEL") return;
    expect(reopened.datasets[0].relatedFields).toEqual([{ relationFieldId: "catalog_link", fieldId: "category" }]);
    expect(reopened.modules[0].visualization.type).toBe("TABLE");
    if (reopened.modules[0].visualization.type !== "TABLE") return;
    expect(reopened.modules[0].visualization.config.columns).toEqual([...originalColumns, { fieldId: relatedId }]);
    expect(renderToStaticMarkup(<PanelModuleEditor {...moduleProps} datasets={reopened.datasets} module={reopened.modules[0]}
      modules={reopened.modules} spatialModules={reopened.modules} />)).toContain("Catalog link · Category");
  });

  it("cleans filter bindings when the target field is not available in the new PANEL entity", () => {
    const versionado = panelEntityTypes().find((entityType) => entityType.id === "versions");

    expect(cleanPanelFiltersForEntity([
      { id: "filter-1", label: "Filtro", valueType: "NUMBER", fieldId: "number_field", operator: "EQ" },
      { id: "filter-2", label: "Estado", valueType: "OPTION", fieldId: "status_field", operator: "EQ" },
    ], versionado)).toEqual([
      { id: "filter-1", label: "Filtro", valueType: "TEXT", fieldId: undefined, operator: undefined },
      { id: "filter-2", label: "Estado", valueType: "OPTION", fieldId: "status_field", operator: "EQ" },
    ]);
  });

  it("round-trips distinct PANEL filter bindings without copying them to unrelated datasets", () => {
    const first = panelConfigFixture().datasets[0];
    const second = { ...first, id: "other", name: "Otro", filters: [{ type: "PANEL_FILTER" as const,
      filterId: "status", fieldId: "status_field", operator: "EQ" as const }] };
    const config = panelConfigFixture({
      filters: [{ id: "status", label: "Estado", valueType: "OPTION", required: true }],
      datasets: [{ ...first, filters: [{ type: "PANEL_FILTER", filterId: "status", fieldId: "status_field", operator: "EQ" }] }, second],
    });
    const filters = panelEditorFilters(config);
    expect(filters[0].bindings?.map((binding) => binding.datasetId)).toEqual([first.id, second.id]);
    const saved = buildPanelConfig({ baseConfig: config, columns: 12, distribution: "MANUAL", rowHeight: 8,
      datasets: config.datasets, filters: [{ ...filters[0], bindings: filters[0].bindings?.filter((binding) => binding.datasetId === second.id) }],
      metrics: config.metrics, modules: config.modules });
    expect(saved.filters[0]).toEqual(config.filters[0]);
    expect(saved.datasets[0].filters).toEqual([]);
    expect(saved.datasets[1].filters).toEqual(second.filters);
  });

  it("offers a newly bound optional filter to its dataset metric before saving the panel", () => {
    const first = panelConfigFixture().datasets[0];
    const second = { ...first, id: "other", name: "Otro" };
    const datasets = [first, second];
    const filters = [{ id: "area", label: "Area", valueType: "OPTION" as const, required: false,
      bindings: [{ datasetId: first.id, fieldId: "status_field", operator: "EQ" as const }] }];
    const metric = { id: "total", name: "Total", datasetId: first.id, aggregation: "COUNT" as const,
      fieldId: null, filterIds: [] as string[], conditions: [] };

    expect(first.filters).toBeUndefined();
    expect(applicablePanelMetricFilters(metric.datasetId, filters).map((filter) => filter.id)).toEqual(["area"]);
    expect(applicablePanelMetricFilters(second.id, filters)).toEqual([]);
    expect(metric.filterIds).toEqual([]);

    const selectedMetric = { ...metric, filterIds: [filters[0].id] };
    const saved = buildPanelConfig({ columns: 12, distribution: "MANUAL", rowHeight: 8,
      datasets, filters, metrics: [selectedMetric], modules: [] });
    expect(saved.metrics[0].filterIds).toEqual(["area"]);
    expect(saved.datasets[0].filters).toEqual([{ type: "PANEL_FILTER", filterId: "area",
      fieldId: "status_field", operator: "EQ" }]);
    expect(saved.datasets[1].filters).toEqual([]);
  });

  it("lists only tables and metrics actually affected by an optional filter", () => {
    const config = panelConfigFixture();
    const binding = { datasetId: config.datasets[0].id, fieldId: "status_field", operator: "EQ" as const };
    const metrics = [
      { id: "selected", name: "Seleccionada", datasetId: binding.datasetId, aggregation: "COUNT" as const, filterIds: ["status"] },
      { id: "independent", name: "Independiente", datasetId: binding.datasetId, aggregation: "COUNT" as const, filterIds: [] },
    ];
    const modules = [config.modules[0], ...metrics.map((metric, index) => ({ id: metric.id, datasetId: binding.datasetId,
      visualization: { type: "KPI" as const, config: { metricId: metric.id, label: metric.name, format: "NUMBER" as const } },
      layout: { x: index * 2, y: 6, w: 2, h: 2 } }))];
    expect(affectedPanelModules({ id: "status", valueType: "OPTION" }, [binding], metrics, modules).map((module) => module.id))
      .toEqual([config.modules[0].id, "selected"]);
    expect(affectedPanelModules({ id: "status", valueType: "OPTION", required: true }, [binding], metrics, modules).map((module) => module.id))
      .toEqual([config.modules[0].id, "selected", "independent"]);
  });

  it("places PANEL validation errors in the affected navigation section and element", () => {
    const html = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialActionState={{
          success: false,
          message: "Revisa la configuración del panel. Hay campos obligatorios o selecciones incompatibles.",
          fieldErrors: {
            form: ["Revisa la configuración del panel. Hay campos obligatorios o selecciones incompatibles."],
            panelDatasetFields: ["Selecciona al menos un campo para el dataset."],
            panelModuleColumns: ["Selecciona al menos una columna para la tabla."],
          },
          values: {
            name: "Panel Test",
            slug: "panel-test",
            type: "PANEL",
            panelConfig: JSON.stringify(panelConfigFixture({
              datasets: [
                {
                  id: "dataset-1",
                  source: { type: "ENTITY", entityTypeId: "versions" },
                  transformation: { type: "RECORDS", fieldIds: [] },
                },
              ],
              modules: [
                {
                  id: "table-1",
                  datasetId: "dataset-1",
                  visualization: { type: "TABLE", config: { columns: [] } },
                  layout: { x: 0, y: 0, w: 12, h: 6 },
                },
              ],
            })),
          },
        }}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(html).toContain("Fuentes de datos");
    expect(html).toContain("Módulos");
    expect(html).toContain("Selecciona al menos un campo para el dataset.");
    expect(html).toContain("Selecciona al menos una columna para la tabla.");
    expect(html).not.toMatch(/Too small|expected array|too_small|ZodError|stack/i);
  });

  it("keeps validation errors independent between PANEL AppViews", () => {
    const panelTestHtml = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialActionState={{
          success: false,
          message: "Revisa la configuración del panel. Hay campos obligatorios o selecciones incompatibles.",
          fieldErrors: {
            panelModuleColumns: ["Selecciona al menos una columna para la tabla."],
          },
          values: {
            name: "Panel Test",
            slug: "panel-test",
            type: "PANEL",
            panelConfig: JSON.stringify(panelConfigFixture({ modules: [] })),
          },
        }}
        submitLabel="Guardar experiencia"
      />,
    );
    const pilotHtml = renderToStaticMarkup(
      <AppViewForm
        action={noopAction}
        entityTypes={panelEntityTypes()}
        initialValues={panelInitialValues()}
        submitLabel="Guardar experiencia"
      />,
    );

    expect(panelTestHtml).toContain("Selecciona al menos una columna para la tabla.");
    expect(pilotHtml).not.toContain("Selecciona al menos una columna para la tabla.");
    expect(pilotHtml).not.toMatch(/Too small|expected array|too_small|ZodError|stack/i);
  });

  it("keeps PANEL metric condition fields and actions in separate responsive containers", () => {
    expect(appViewFormSource).toContain('data-panel-metric-condition-row="true"');
    expect(appViewFormSource).toContain('data-panel-metric-condition-actions="true"');
    expect(appViewFormSource).toContain("flex min-w-0 flex-wrap justify-end gap-2");
    expect(appViewFormSource).toContain("xl:grid-cols-[minmax(0,1fr)_minmax(160px,220px)_minmax(0,1fr)]");
    expect(appViewFormSource).not.toContain("minmax(0,1fr)_minmax(160px,220px)_minmax(0,1fr)_auto");
  });

  it("prevents PANEL sheets from causing horizontal overflow", () => {
    expect(panelEditorChromeSource).toContain("w-[min(100vw,920px)] max-w-full");
    expect(panelEditorChromeSource).toContain("overflow-x-hidden overflow-y-auto");
    expect(panelEditorChromeSource).toContain("flex flex-wrap justify-end gap-2");
    expect(appViewFormSource).toContain("grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-4");
    expect(appViewFormSource).toContain("grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3");
  });

  it("labels KPI number formats clearly without changing persisted identifiers", () => {
    expect(appViewFormSource).toContain('{ label: "Número con decimales", value: "NUMBER" }');
    expect(appViewFormSource).toContain('{ label: "Entero sin decimales", value: "INTEGER" }');
    expect(appViewFormSource).toContain("Este formato solo cambia la presentación del resultado.");
    expect(appViewFormSource).toContain('if (config.format === "INTEGER")');
    expect(appViewFormSource).toContain('if (config.format === "DECIMAL")');
  });

  it("keeps composite operands while changing presentation format", () => {
    const composition = { metricAId: "a", metricBId: "b", operation: "DIVIDE" as const };
    expect(cleanPanelKpiConfigForFormat({ composition, label: "Razón", format: "NUMBER" }, "PERCENT"))
      .toEqual({ composition, label: "Razón", format: "PERCENT", percentScale: "RATIO" });
    expect(appViewFormSource).toContain("Combinar métricas");
    expect(appViewFormSource).toContain("A ÷ B");
  });
});

async function noopAction(state: AppViewActionState) {
  return state;
}

function findEditorElement(
  node: ReactNode,
  predicate: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    if (predicate(child)) return child;
    const nested = findEditorElement(child.props.children as ReactNode, predicate);
    if (nested) return nested;
  }
}

function editorText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  return Children.toArray(node).map((child) => isValidElement<{ children?: ReactNode }>(child)
    ? editorText(child.props.children) : typeof child === "string" ? child : "").join("");
}

function panelInitialValues(overrides: Partial<PanelConfig> = {}) {
  return {
    active: true,
    config: panelConfigFixture(overrides),
    icon: "folder",
    name: "Panel Procedimientos",
    slug: "panel-procedimientos",
    sortOrder: 1,
    type: "PANEL" as const,
  };
}

function panelConfigFixture(overrides: Partial<PanelConfig> = {}): PanelConfig {
  return {
    type: "PANEL" as const,
    schemaVersion: 1 as const,
    layout: { columns: 12, rowHeight: 8 },
    filters: [],
    datasets: [
      {
        id: "latest-procedure-status",
        name: "Versionado",
        source: { type: "ENTITY" as const, entityTypeId: "versions" },
        transformation: {
          type: "LATEST_BY_RELATION" as const,
          relatedEntityTypeId: "procedures",
          relationFieldId: "procedure_field",
          orderFieldId: "date_field",
          requiredValueFieldId: "status_field",
          fieldIds: ["procedure_field", "status_field", "revision_field", "date_field"],
          pagination: { pageSize: 25 },
        },
      },
    ],
    modules: [
      {
        id: "latest-procedure-status-table",
        title: "Última versión por procedimiento",
        datasetId: "latest-procedure-status",
        visualization: {
          type: "TABLE" as const,
          config: {
            columns: [
              { fieldId: "procedure_field" },
              { fieldId: "status_field", valueDisplay: "LABEL" as const },
              { fieldId: "revision_field" },
              { fieldId: "date_field", format: "DD-MM-YYYY" },
            ],
            searchable: true,
            paginated: true,
          },
        },
        layout: { x: 0, y: 0, w: 12, h: 6 },
      },
    ],
    metrics: [],
    calculatedFields: [],
    ...overrides,
  };
}

function panelEntityTypes() {
  return [
    {
      fields: [
        { id: "number_field", isActive: true, key: "numero", name: "Número", options: [], type: "INTEGER" },
      ],
      icon: "folder",
      id: "procedures",
      name: "Procedimientos",
    },
    {
      fields: [
        {
          config: { relationKind: "ONE", targetEntityTypeId: "procedures" },
          id: "procedure_field",
          isActive: true,
          key: "procedimiento",
          name: "Procedimiento",
          options: [],
          type: "RELATION",
        },
        { id: "status_field", isActive: true, key: "estatus", name: "Estatus", options: [{ id: "e1", isActive: true, label: "E1", value: "e1" }], type: "SELECT" },
        { id: "revision_field", isActive: true, key: "revision", name: "Revisión", options: [], type: "TEXT" },
        { id: "date_field", isActive: true, key: "fecha", name: "Fecha", options: [], type: "DATE" },
      ],
      icon: "clipboard-check",
      id: "versions",
      name: "Versionado",
    },
  ];
}

function hiddenInputValue(html: string, name: string) {
  const pattern = new RegExp(`<input[^>]*name="${name}"[^>]*type="hidden"[^>]*value="([^"]*)"`);
  const alternatePattern = new RegExp(`<input[^>]*type="hidden"[^>]*name="${name}"[^>]*value="([^"]*)"`);

  return html.match(pattern)?.[1] ?? html.match(alternatePattern)?.[1] ?? "";
}

it("keeps the configured reader field in the submitted select when metadata is unavailable",()=>{
 const html=renderToStaticMarkup(<AppViewForm action={async()=>({success:true})} submitLabel="Guardar experiencia" entityTypes={entityTypes} initialValues={{active:true,icon:null,name:"Asistencia sintética",slug:"attendance-reader",sortOrder:0,type:"WORKFLOW",config:{type:"WORKFLOW",workflowKey:"attendance",sourceEntityTypeId:"people",targetEntityTypeId:"attendance",personFieldId:"person_field",dateFieldId:"date_field",statusFieldId:"status_field",defaultCheckInOptionId:"present_option",contextFieldIds:[],codeSearch:{fieldId:"old-search-id"}}}} />);
 const select=html.match(/<select[^>]*name="codeSearchFieldId"[^>]*>[\s\S]*?<\/select>/)![0];
 const option=select.match(/<option[^>]*value="old-search-id"[^>]*>/)![0];expect(option).toContain('selected=""');expect(option).not.toContain("disabled");
});
it("preserves an explicit presentation clear when restoring editor validation errors",()=>{
 const html=renderToStaticMarkup(<AppViewForm action={async()=>({success:true})} submitLabel="Guardar" entityTypes={entityTypes} initialActionState={{success:false,message:"Corrige otro campo",values:{subjectPresentation:""}}} initialValues={{active:true,name:"Sintética",slug:"synthetic",sortOrder:0,type:"WORKFLOW",config:{type:"WORKFLOW",workflowKey:"attendance",sourceEntityTypeId:"people",targetEntityTypeId:"attendance",personFieldId:"person_field",dateFieldId:"date_field",statusFieldId:"status_field",defaultCheckInOptionId:"present_option",contextFieldIds:[],subjectPresentation:{version:1,titleFieldIds:["previous"],secondaryFieldIds:[]}}}}/>);
 expect(hiddenInputValue(html,"subjectPresentation")).toBe("");expect(html).not.toContain('value="{&quot;version&quot;:1,&quot;titleFieldIds&quot;:[&quot;previous&quot;]');
});

it("Attendance editor offers SELECT/simple RELATION context, preserving existing choices and rejecting MANY", () => {
 const fields = [
  { id: "subject", key: "subject", name: "Subject", type: "RELATION", config: { targetEntityTypeId: "source", relationKind: "ONE" }, isActive: true, options: [] },
  { id: "day", key: "day", name: "Day", type: "DATE", isActive: true, options: [] },
  { id: "status", key: "status", name: "Status", type: "SELECT", isActive: true, options: [{ id: "a", label: "A", value: "a", isActive: true }] },
  { id: "choice", key: "choice", name: "Choice", type: "SELECT", isActive: true, options: [] },
  { id: "related", key: "related", name: "Related context", type: "RELATION", isActive: true, options: [], config: { targetEntityTypeId: "catalog", relationKind: "ONE" } },
  { id: "many", key: "many", name: "Multiple relation", type: "RELATION", isActive: true, options: [], config: { targetEntityTypeId: "catalog", relationKind: "MANY" } },
 ];
 const html = renderToStaticMarkup(<AppViewForm action={async () => ({ success: true })} submitLabel="Save" entityTypes={[{ id: "source", name: "Source", fields: [] }, { id: "target", name: "Target", fields }, { id: "catalog", name: "Catalog", fields: [] }]} initialValues={{ name: "Synthetic", slug: "synthetic", active: true, sortOrder: 0, type: "WORKFLOW", config: { type: "WORKFLOW", workflowKey: "attendance", sourceEntityTypeId: "source", targetEntityTypeId: "target", personFieldId: "subject", dateFieldId: "day", statusFieldId: "status", defaultCheckInOptionId: "a", contextFieldIds: ["choice", "related"] } }} />);
 const context = html.slice(html.indexOf("Campos de contexto"));
 expect(context).toMatch(/name="contextFieldIds"[^>]*value="related"/); expect(context).toMatch(/name="contextFieldIds"[^>]*value="choice"/);
 expect(context).not.toMatch(/name="contextFieldIds"[^>]*value="many"/); expect(context).not.toMatch(/name="contextFieldIds"[^>]*value="subject"/);
});


it("edits TODAY and serializes its relative descriptor rather than a fixed date", () => {
  const config = panelConfigFixture();
  const filter = { id: "day", label: "Fecha", valueType: "DATE" as const, bindings: [{ datasetId: config.datasets[0].id, fieldId: "date_field", operator: "EQ" as const }], defaultValue: { type: "TODAY" as const, timeZone: "America/Santiago" } };
  let saved: Parameters<typeof PanelFilterEditor>[0]["filters"] = [filter];
  const props = { datasets: config.datasets, entityTypes: panelEntityTypes(), filter, filters: [filter], index: 0, setFilters: (next: typeof saved) => { saved = next; } };
  const editor = PanelFilterEditor(props);
  const html = renderToStaticMarkup(editor);
  expect(html).toContain("Valor inicial"); expect(html).toContain("Hoy"); expect(html).toContain("Zona horaria IANA"); expect(html).toContain("America/Santiago");
  const zone = findEditorElement(editor, element => element.props.label === "Zona horaria IANA");
  (zone?.props.onChange as (value: string) => void)("Asia/Tokyo");
  expect(saved[0].defaultValue).toMatchObject({type:"TODAY",timeZone:"Asia/Tokyo"});
  const rebuilt = buildPanelConfig({ columns: 12, rowHeight: 8, distribution: "AUTO", datasets: config.datasets, filters: saved, modules: config.modules, metrics: [] });
  const wireConfig = JSON.parse(JSON.stringify(rebuilt));
  delete wireConfig.type; // The normal panelConfig FormData omits the renderer discriminator.
  const parsed = parseAppViewConfig({ type: "PANEL", config: wireConfig });
  if (parsed.type !== "PANEL") throw Error("Unexpected renderer");
  expect(parsed.filters[0].defaultValue).toEqual({ type: "TODAY", timeZone: "Asia/Tokyo" });
  const initial = findEditorElement(editor, element => element.props.label === "Valor inicial");
  (initial?.props.onChange as (value: string) => void)("");
  expect(saved[0]).not.toHaveProperty("defaultValue");
});


it("exposes generic relation grouping and inverse counts with a numeric difference through the editor", () => {
  const parsed = parseAppViewConfig({ type: "PANEL", config: panelFixtureConfig() });
  if (parsed.type !== "PANEL") throw Error("Wrong renderer");
  const entities = panelFixtureDefinitions() as unknown as Parameters<typeof PanelDatasetEditor>[0]["entityTypes"];
  let datasets = parsed.datasets;
  const common = { datasets, entityTypes: entities, filters: [], metrics: parsed.metrics, modules: parsed.modules, setDatasets: (next: typeof datasets) => { datasets = next; }, setFilters() {}, setMetrics() {}, setModules() {}, setNotice() {} };
  const daily = PanelDatasetEditor({ ...common, dataset: datasets[0], index: 0 });
  const dailyHtml = renderToStaticMarkup(daily);
  expect(dailyHtml).toContain("Agrupar por relación"); expect(dailyHtml).toContain("Identificador principal del grupo"); expect(dailyHtml).toContain("Nombre secundario del grupo");
  const master = datasets[1];
  const count = master.relationCounts![0];
  let saved = count;
  const editor = PanelRelationCountEditor({ count, dataset: master, entityTypes: entities, onChange: next => { saved = next; }, onRemove() {} });
  const html = renderToStaticMarkup(editor);
  expect(html).toContain("Entidad con los movimientos"); expect(html).toContain("Relación ONE"); expect(html).toContain("Sin cantidad definida"); expect(html).toContain("Condiciones fijas");
  const initial = findEditorElement(editor, element => element.props.label === "Valor inicial para restar el conteo, opcional");
  (initial?.props.onChange as (value: string) => void)(""); expect(saved.difference).toBeUndefined();
  const rebuilt = buildPanelConfig({ columns: 12, rowHeight: 8, distribution: "AUTO", datasets, filters: panelEditorFilters(parsed), modules: parsed.modules, metrics: parsed.metrics });
  const wire = JSON.parse(JSON.stringify(rebuilt)); delete wire.type;
  expect(parseAppViewConfig({ type: "PANEL", config: wire })).toMatchObject({ datasets: [{ groupBy: datasets[0].groupBy }, { relationCounts: datasets[1].relationCounts }] });
  const table = PanelModuleEditor({ module: parsed.modules.at(-1)!, modules: parsed.modules, datasets, metrics: parsed.metrics, entityTypes: entities, index: parsed.modules.length - 1, setModules() {}, layoutColumns: 12, filters: panelEditorFilters(parsed), layoutDistribution: "AUTO", spatialIndex: parsed.modules.length - 1, spatialModules: parsed.modules });
  expect(renderToStaticMarkup(table)).toContain("Entregas históricas");
});

it("restores the configured automatic DATETIME and IANA zone in the actual editor",()=>{const entities=entityTypes.map(e=>e.id!=="attendance"?e:{...e,fields:[...e.fields,{id:"capture",name:"Captura",key:"capture",type:"DATETIME",isActive:true,multiple:false,options:[]}]});const html=renderToStaticMarkup(<AppViewForm action={noopAction} submitLabel="Guardar" entityTypes={entities} initialValues={{active:true,name:"Captura",slug:"capture",sortOrder:0,type:"WORKFLOW",config:{type:"WORKFLOW",workflowKey:"attendance",sourceEntityTypeId:"people",targetEntityTypeId:"attendance",personFieldId:"person_field",dateFieldId:"date_field",statusFieldId:"status_field",defaultCheckInOptionId:"present_option",contextFieldIds:[],captureTime:{fieldId:"capture",timeZone:"America/Santiago"}}}}/>);expect(html).toContain('value="capture" selected=""');expect(html).toMatch(/name="captureTimeZone"[^>]*value="America\/Santiago"/);expect(html).toContain('name="captureTimeFieldId"');});

it("renders notice controls through the normal form with UTC and a single hidden value",()=>{
 const value=JSON.stringify({version:1,text:"Texto configurable",startsAt:"2027-01-03T05:00:00.000Z",endsAt:"2027-01-05T05:00:00.000Z"});
 const html=renderToStaticMarkup(<TransitionNoticeEditor value={value}/>);
 expect(html.match(/name="transitionNotice"/g)).toHaveLength(1);expect(html).toContain("Texto configurable");expect(html).toContain("Vigente desde (UTC)");expect(html).toContain("Vigente hasta (UTC)");
 expect(renderToStaticMarkup(<TransitionNoticeEditor value=""/>)).not.toContain("datetime-local");
});

it("offers an explicit consultation function without classifying operational panels by their contents",()=>{
 const html=renderToStaticMarkup(<AppViewForm action={noopAction} entityTypes={entityTypes} submitLabel="Guardar" initialValues={{name:"Synthetic",slug:"synthetic",active:true,icon:null,sortOrder:0,type:"PANEL",config:{type:"PANEL",...panelFixtureConfig(),purpose:"ANALYSIS"}as PanelConfig}}/>);
 expect(html).toContain('name="purpose"');expect(html).toContain('value="ANALYSIS" selected=""');expect(html).toContain("Operativo: conservar consulta offline preparada");expect(html).toContain("Sin clasificar: conservar comportamiento actual");
});
