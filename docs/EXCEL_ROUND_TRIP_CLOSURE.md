# Excel Round-Trip — cierre técnico para publicación

Fecha: 2026-12-14. Rama local `integrate/excel-round-trip-main-20261214`, worktree
`/tmp/opco-excel-round-trip-main`. Este documento describe el contenido del commit local;
no se hizo push ni despliegue. Se conservó íntegro el checkout original.

## Base, alcance y exclusiones

Se volvió a ejecutar `git fetch --no-tags origin main:refs/remotes/origin/main` al cerrar:
origin/main sigue en **55d80260dd955d297dd99fc39825234978fcadcb**, exactamente la base integrada.
No hubo divergencias nuevas que revalidar. El padre del commit es esa revisión.

El diff sólo incluye el contrato Excel bidireccional, implementación, feedback de importación,
locks por lote, regresiones, protocolos, evidencias documentales y soporte mínimo de build.
Se mantuvieron sin modificaciones schema/migraciones, sorter configurable, servicio INTEGER,
API externa, catálogo de asistencia y renderer PDF/PANEL de main. El exporter sigue pasando
recordListConfig al sorter de main; sus seis tests PostgreSQL pasaron sin adaptar la suite.

No se incluyen XLSX, ZIP, logs, dumps, archivos .env, node_modules, .next, clusters PostgreSQL,
instalaciones temporales de LibreOffice ni fixtures generados. Los artefactos solicitados
continúan fuera de Git en `artifacts/excel-acceptance/`, ignorado explícitamente. El código
fuente del generador/verificador y sus datos ficticios deterministas sí se conserva como
prueba permanente protegida por host/puerto/base y clave de prueba; no es un export productivo.

## Railway: verificado read-only

Proyecto Operational Core, servicio OPCO Web v1, ambiente production: fuente
`strabagdev/operational-core:main`, RAILPACK / entorno de build V3, sin override de build ni
cambios remotos pendientes. Predeploy existente: `npm run db:migrate:deploy`.
La última implementación observada estaba en SUCCESS; no se desplegó esta mejora.

`railway.json` ahora fija para la próxima publicación el comando probado:

```text
npm run prisma:generate && npm run build:webpack
```

Se conserva predeploy con `prisma migrate deploy`. Se conserva también el script estándar
`npm run build` de main, sin cambiar CI; la configuración versionada de Railway elige webpack.
El ajuste de `serverExternalPackages: ["pdfkit"]` conserva la carga nativa de sus recursos y
la funcionalidad PDF/PANEL. La traza NFT contiene PDFKit, fontkit y ambas fuentes de informe.

La lectura de variables confirma definidas `AUTH_SECRET`, `API_AUTH_SECRET`, `AUTH_URL` y
`DATABASE_URL`. OAuth oculta los valores: no se comprobó su contenido ni entropía/estabilidad.
La firma Excel exige **AUTH_SECRET** estable, compartida entre réplicas y entre exportación e
importación; no necesita nueva variable. No usar claves públicas de test. Rotar AUTH_SECRET
invalida las firmas anteriores y requiere reexportar. API_AUTH_SECRET es independiente.
No se leyeron valores secretos ni se modificó configuración del servicio activo.

## Verificaciones

Reejecutadas en el cierre, con claves ficticias y DATABASE_URL localhost explícitos:

| Comando | Resultado |
| --- | --- |
| `npm run lint` | Pasó sin warnings |
| `npx tsc --noEmit` | Pasó |
| `npm run test` | 1.600 pasaron; 287 omitidos por flags opt-in; 142 suites pasaron, 33 omitidas |
| `npm run build` | Ejecutado: Turbopack bloqueado al crear el worker CSS y enlazar puerto, `Operation not permitted` |
| Comando exacto de Railway, Prisma generate + build:webpack | Pasó: Prisma 6.19.3, compilación, TypeScript, page data, estáticas y trazas |
| `git diff --check` y diff staged | Pasaron |

Evidencia real previa sobre el mismo código de aplicación, conservada sin presentarla como
reejecutada en el cierre: 20 tests PostgreSQL/LibreOffice (7 casos Calc nativo), 6 PostgreSQL
de ordenación de main y 10 PostgreSQL INTEGER de main. Kit: seis libros aprobados en Calc;
Microsoft Excel de escritorio 16.0 build 20625 / Windows 64 bits, separador decimal coma:
**9/9 escenarios nativos** aprobados, incluidos guardar, editar, ordenar toda la tabla,
filtrar, pegar valores y rechazo de concurrencia. Reimportación real a PostgreSQL por escenario,
con originales, firmas, relaciones, IDs y versiones verificados. Bases limpias y apagadas.

Los informes de integración y auditoría anteriores mantienen sus resultados históricos;
este cierre y la aceptación nativa posterior prevalecen sobre los antiguos pendientes.

## Inventario definitivo — 30 archivos

### Implementación (5)

- `src/lib/excel-round-trip.ts` — compatibilidad exhaustiva, codecs, firma, baselines y transporte.
- `src/lib/entity-import.ts` — export/import compartidos y persistencia de diferencias.
- `src/lib/entity-import-limits.ts` — envolvente portable común.
- `src/lib/entity-record-write-lock.ts` — locks por lote, conservando helper existente.
- `src/app/app/contracts/[contractId]/records/actions.ts` — preview readonly y mensaje sin cambios.

### Build y exclusiones (5)

- `.gitignore` — excluir artefactos de aceptación.
- `next.config.ts` — carga nativa PDFKit.
- `package.json` — build:webpack y JSZip directo.
- `package-lock.json` — declarar JSZip ya instalado transitivamente, sin cambio de versiones.
- `railway.json` — comando explícito del build validado; predeploy conservado.

### Pruebas y drivers permanentes (8)

- `src/lib/entity-import.test.ts`.
- `src/lib/entity-import-persistence.test.ts`.
- `src/lib/entity-export-capture.test.ts`.
- `src/lib/excel-round-trip.test.ts`.
- `src/lib/excel-round-trip.postgres.test.ts`.
- `src/lib/excel-round-trip.acceptance.postgres.test.ts`.
- `scripts/test-excel-libreoffice.py`.
- `scripts/test-excel-native.vbs`.

### Documentación y directrices (12)

- `AGENTS.md`.
- `docs/ARCHITECTURE.md`.
- `docs/DEVELOPMENT.md`.
- `docs/INTEGER_FIELD_REPLACEMENT.md`.
- `docs/OPERATIONS.md`.
- `docs/PCORE-010-basic-excel-import.md`.
- `docs/STATE_UPDATE.md`.
- `docs/EXCEL_ACCEPTANCE.md`.
- `docs/EXCEL_NATIVE_ACCEPTANCE.md`.
- `docs/EXCEL_ROUND_TRIP_AUDIT.md`.
- `docs/EXCEL_ROUND_TRIP_INTEGRATION.md`.
- `docs/EXCEL_ROUND_TRIP_CLOSURE.md`.

## Preparación y límites restantes

Preparado técnicamente para publicación del commit y el proceso normal de despliegue.
No hay migraciones nuevas ni excepciones de entidad. No se ejecutó un despliegue Railpack de
este commit. La presencia de variables está verificada, sus valores son confidenciales y no
observables por el conector. La próxima publicación aplicará la selección explícita de webpack;
Google Fonts necesita red o caché. El Turbopack predeterminado sigue limitado por este entorno.

Excel nativo está aceptado para la versión probada; Mac y otros canales de Office no están
certificados. Mantener metadatos/notas, ordenar toda la tabla y reexportar archivos antiguos que
carezcan de versión o firma suficiente. Límites compartidos: 5 MiB/5.000 filas, texto portable
y DECIMAL(20,6), timeout transaccional 30s; no se acredita latencia bajo carga productiva.

El commit sólo se crea en el worktree independiente. El checkout original conserva sus 479
archivos, modos, índice y estado Git; no se trasladan sus cambios ajenos a esta mejora.
