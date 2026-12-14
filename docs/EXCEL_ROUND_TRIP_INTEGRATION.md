> Cierre posterior: el [inventario definitivo y Railway](EXCEL_ROUND_TRIP_CLOSURE.md) documentan 30 archivos, variables presentes y selección explícita de webpack para la próxima publicación. El inventario de 25 de este informe corresponde a la fase original de integración.

> Actualización posterior: [aceptación Microsoft Excel nativo](EXCEL_NATIVE_ACCEPTANCE.md) aprobada, Excel 16.0 build 20625 / Windows 64 bits, 9/9 escenarios. La condición nativa pendiente indicada en este informe histórico queda satisfecha para esa versión. Otros riesgos y resultados conservan su alcance.

# Excel Round-Trip — integración controlada sobre main

Fecha: 2026-12-14. Base actualizada mediante `git fetch --no-tags origin
main:refs/remotes/origin/main`: **55d80260dd955d297dd99fc39825234978fcadcb**,
`Merge attendance catalog delta Core`.

Worktree independiente: `/tmp/opco-excel-round-trip-main`.
Rama: `integrate/excel-round-trip-main-20261214`.
La entrega queda sin commit, push ni publicación. No se conectó a datos productivos.

## Diagnóstico y resolución de divergencias

El problema se reproduce por el contrato asimétrico: main exporta la captura DATETIME
automática, pero la lista editable la excluye y la validación exacta de encabezados rechaza
esa columna. Sus tests de captura incluso exigían dicho rechazo. El contrato central ahora
reconoce columnas exportadas protegidas y sólo persiste diferencias editables. El diagnóstico
anterior basado en GitHub no se usó para decidir la integración: se compararon directamente
las implementaciones locales y el main recién descargado.

La integración es selectiva, no una copia completa del checkout anterior. Se conservan los
modelos, migraciones y servicios actuales de main, incluidas la ordenación configurable,
PDF/PANEL, catálogo incremental de asistencia, API externa y puente INTEGER. No hay reglas
por nombre de entidad. El módulo central declara explícitamente los 17 tipos Prisma.

Divergencias resueltas:

- El exportador recibe `recordListConfig` de main y llama al mismo sorter compartido;
  preserva orden global, overrides, búsqueda y permisos. La suite PostgreSQL de main pasa
  sin modificar sus seis tests, incluidos 105 registros paginados y exportación ordenada.
- Se mantiene intacto el servicio INTEGER de main y su error `FIELD_DEFINITION_CHANGED`
  cuando la definición cambia entre lectura y confirmación. Sus diez regresiones PostgreSQL
  pasan sin cambios, incluyendo carreras de activación, rollback y comandos API antiguos.
- Los diez tests de captura existentes se adaptan al contrato nuevo: posición de versión,
  hoja firmada, referencias IMAGE de solo lectura y aceptación de columnas automáticas.
  Conservan las comprobaciones de zona del contrato, UTC original, permisos, orden y búsqueda;
  ahora exigen además persistencia acotada y ausencia de escrituras de relaciones intactas.
- `npm run build` encontró una restricción de red al descargar Geist/Geist Mono. La alternativa
  soportada `npm run build:webpack`, con acceso a las fuentes públicas, detectó además un
  fallo de empaquetado de fontkit usado por PDFKit: Node recibe un URL wrapper incompatible
  al cargar su recurso binario durante evaluación de la ruta PANEL/export.
  `serverExternalPackages: ["pdfkit"]` conserva carga nativa de Node y el renderer de main
  intacto. Es el único ajuste de configuración adicional necesario para el build integrado.

Durante la preparación del kit, ExcelJS volvió a escribir `_x0041_` sin escaparlo y produjo
una falsa edición en una observación no tocada. Se corrigió **el serializador del generador**
para aplicar `encodeExcelText`, igual que el exportador. Los archivos de aceptación pasan
ahora tanto directamente como tras guardar con LibreOffice. No se interpreta un cambio de
texto legítimo como inmutable ni se debilita el importador para ocultar ese fallo del generador.

## Contrato implementado

- Exportación, plantilla, preview y confirmación comparten definición de compatibilidad.
- Firma HMAC de ámbito, definición, originales y fingerprints EAV/relaciones; envoltorio ASCII
  base64 fragmentado, hoja oculta y notas de identidad. IDs y versiones se conservan.
- Automáticos, calculados, readonly y referencias FILE/IMAGE no se escriben desde Excel.
- Reimportación idéntica: 0 DML de negocio, 0 actualización de versión y 0 auditoría.
- Edición: sólo valores/relaciones que cambian; no se recrean los demás valores ni registros.
- Confirmación serializable bajo fence de entidad y locks ordenados por registro, validación
  de versión/fingerprint, unicidad, identidad, relaciones, políticas y permisos existentes.
- Columnas desconocidas/duplicadas/ambiguas y cambios estructurales incompatibles se rechazan
  con diagnóstico; plantillas tradicionales de altas siguen admitidas.
- Exportación e importación comparten 5 MiB / 5.000 filas; no se trunca un export para encajarlo.
  Texto portable: 32.767 unidades UTF-16 por celda, 16.300 por párrafo y sin controles C0/DEL
  no portables. DECIMAL/MONEY editados deben caber exactamente en DECIMAL(20,6).

## Evidencias y cobertura efectiva

Todas las ejecuciones usan dependencias y Prisma generados en este worktree. No se copiaron
archivos .env ni secretos. AUTH_SECRET/API_AUTH_SECRET son claves ficticias distintas.
PostgreSQL 16 temporal sólo escucha en localhost, puertos 55437 y 56841, con tres bases
exclusivamente sintéticas. Las migraciones actuales de main se aplicaron mediante
`prisma migrate deploy` a esas bases. LibreOffice 24.2.7 y UNO se extrajeron bajo `/tmp`,
sin instalar ni alterar el sistema.

| Verificación | Resultado |
| --- | --- |
| Tests focalizados Excel, persistencia, políticas, configuración de orden y puente INTEGER | 203 pasaron |
| `npm run test` final | 1.600 pasaron; 287 omitidos por flags de integración; 142 suites pasaron, 33 omitidas |
| PostgreSQL + LibreOffice Round-Trip | 20 pasaron, incluidos 7 casos nativos de Calc |
| PostgreSQL ordenación de main, sin modificar la suite | 6 pasaron |
| PostgreSQL reemplazo INTEGER de main, sin modificar la suite | 10 pasaron |
| Generación y comprobación integral del kit | 1 caso compuesto pasó, seis archivos |
| Verificador reconstruido después de guardar cada archivo en LibreOffice | 6/6 pasaron |
| `npm run lint` | Pasó, 0 errores / 0 warnings |
| `npx tsc --noEmit` | Pasó |
| `npm run build` | Ejecutado; bloqueo de red para Google Fonts |
| `npm run build:webpack` | Pasó: compilación, TypeScript, page data, páginas estáticas y trazas |
| `git diff --check` | Pasó |

Los 20 casos reales cubren no-op exacto de EAV IDs/valores/versiones/auditoría, edición acotada,
reexportación no-op, fingerprints aun sin incrementar updatedAt, importaciones competidoras,
creaciones únicas concurrentes, fuente INTEGER archivada, rechazo de redondeo DECIMAL/MONEY,
5.000 filas sin cambios y 5.000 editadas, metadatos perdidos, IDs repetidos, texto no portable y
Calc guardar/editar/ordenar/filtrar/pegar/agregar+ordenar. El séptimo caso Calc combina los 17
tipos, Unicode suplementario largo, CRLF, literales ST_Xstring, opciones históricas inactivas,
relaciones con nombres ambiguos y firmas fragmentadas. Los filtros se aplican realmente y
se verifica el número de filas ocultas. No se usó Playwright.

La suite general incluye tests de PDF/PANEL y catálogo existentes de main; no equivale a
haber ejecutado todas sus suites PostgreSQL opt-in ni a una prueba de despliegue productivo.
Los tests unitarios adicionales cubren cambios estructurales compatibles/incompatibles,
preview/confirmación, límites, identidad, campos vacíos y equivalencias de valores.

Se cargó además la ruta compilada PANEL/export con Node sin errores; la traza NFT incluye
PDFKit, fontkit y `public/report-fonts/{regular,bold}.ttf` (39 entradas relacionadas).

Logs de esta ejecución: `/tmp/opco-integration-*-tests.log`, `tests-final.log`,
`acceptance-office.log`, `lint-final.log`, `types-final.log`, `webpack-final.log`, `build.log`.
Son evidencia local temporal, excluida del inventario de código.

## Kit de aceptación

[Protocolo y comandos reproducibles](EXCEL_ACCEPTANCE.md).
Salida: `artifacts/excel-acceptance/` (excluida de Git), seis Excel, README, resultados esperados,
SHA256SUMS y `excel-acceptance.zip`. Los libros proceden del exportador/plantilla reales,
con cuatro retiros ficticios, America/Santiago, relación Persona, orden configurable,
captura automática, campo calculado y readonly; además una entidad de los 17 tipos.
El verificador recrea IDs/versiones/originales deterministas y limpia sólo su ámbito sintético.
La firma usa una clave deliberadamente pública de prueba, sin relación con ninguna instalación.
No importar el kit en producción. Microsoft Excel nativo aún no está acreditado.

## Inventario exacto

Archivos modificados respecto a main:

| Archivo | Cambio exclusivo de integración |
| --- | --- |
| `.gitignore` | Excluir artefactos ficticios generados de aceptación |
| `AGENTS.md` | Regla permanente de desarrollo Excel Round-Trip |
| `docs/ARCHITECTURE.md` | Invariante central, preservación y límites |
| `docs/DEVELOPMENT.md` | Verificación, codecs, build alternativo y carga nativa PDFKit |
| `docs/INTEGER_FIELD_REPLACEMENT.md` | Actualizar contrato Excel universal, conservando puente |
| `docs/PCORE-010-basic-excel-import.md` | Contrato completo Excel y compatibilidad |
| `docs/STATE_UPDATE.md` | Captura exportable readonly y confirmación serializable |
| `next.config.ts` | Carga nativa PDFKit para conservar PDF/PANEL en build alternativo |
| `package.json` | Script build:webpack y dependencia directa JSZip |
| `package-lock.json` | Declarar JSZip ya presente transitivamente, sin cambiar versiones |
| `src/app/app/contracts/[contractId]/records/actions.ts` | Preview de columnas readonly y mensaje no-op |
| `src/lib/entity-export-capture.test.ts` | Adaptación de diez regresiones de main al nuevo contrato |
| `src/lib/entity-import-limits.ts` | Límites portables de celda/párrafo |
| `src/lib/entity-import-persistence.test.ts` | Regresiones de diferencias, firmas, originales y esquema |
| `src/lib/entity-import.test.ts` | Validación de columnas, límites, tipos y persistencia |
| `src/lib/entity-import.ts` | Exportación/importación compartida, firma y escritura de diferencias |
| `src/lib/entity-record-write-lock.ts` | Locks por lote; mantener helper individual existente |

Archivos nuevos:

| Archivo | Propósito |
| --- | --- |
| `docs/EXCEL_ACCEPTANCE.md` | Protocolo nativo y reconstrucción de fixtures |
| `docs/EXCEL_ROUND_TRIP_AUDIT.md` | Auditoría original preservada, marcada histórica |
| `docs/EXCEL_ROUND_TRIP_INTEGRATION.md` | Este inventario, resultados y riesgos |
| `scripts/test-excel-libreoffice.py` | Driver UNO aislado de pruebas |
| `src/lib/excel-round-trip.ts` | Autoridad central de compatibilidad y firma |
| `src/lib/excel-round-trip.test.ts` | Políticas exhaustivas y contrato firmado |
| `src/lib/excel-round-trip.postgres.test.ts` | 20 regresiones PostgreSQL/Calc opt-in |
| `src/lib/excel-round-trip.acceptance.postgres.test.ts` | Generador/verificador ficticio protegido |

Total: 25 archivos (17 modificados, 8 nuevos). Sin cambios de schema/migraciones, sorter,
servicio INTEGER, catálogo, API externa o renderer PDF/PANEL. Se verificó el diff de estos
módulos contra main y las únicas rutas de aplicación cambiadas son las actions de importación.

## Preservación y limpieza

El checkout original permanece en `fix/excel-export-import-compatibility`, sin staging ni
modificaciones de archivos realizadas por esta integración. Comparación SHA256 y permisos de
**479 archivos**, índice Git y estado porcelain: idénticos al snapshot inicial. Sólo se
actualizó la referencia remota y se creó la nueva rama/worktree solicitada. La instalación de
dependencias es independiente. Ningún commit, push o publicación.

Las suites limpian sus organizaciones, relaciones, registros, usuarios y auditorías ficticios.
La consulta read-only final encontró 0 organizaciones, 0 usuarios, 0 registros y 0 auditorías
en las tres bases. Los dos clusters PostgreSQL se apagaron al concluir. El worktree y el kit
se conservan para revisión; `/tmp` es almacenamiento temporal y debe copiarse si se necesita
conservarlo a largo plazo.

## Riesgos residuales y veredicto

- **Alta — aceptación pendiente:** falta ejecutar el protocolo en Microsoft Excel nativo
  (versiones reales de Windows/Mac y regionales relevantes). Calc real no sustituye esta prueba.
  La integración está preparada para revisión técnica y aceptación; liberación productiva
  condicionada a esa evidencia y al proceso normal de despliegue.
- **Media — archivos antiguos:** plantillas de altas siguen funcionando. Actualizaciones sin
  versión suficiente o que pierden firma/notas requieren nueva exportación; no se rebaja la
  protección para aceptar un archivo dudoso. Los legacy versionados conservan su contrato,
  pero carecen de la garantía fingerprint completa del nuevo formato firmado. Rotar AUTH_SECRET
  invalida firmas anteriores; se debe comunicar que habrá que reexportar.
- **Media — cambios manuales de estructura/selección:** conservar hoja oculta, IDs, versiones y
  notas. Ordenar sólo algunas columnas puede reasociar valores editables a otras identidades:
  ninguna firma puede adivinar la intención del usuario. El protocolo exige tabla completa.
  Exportar filas filtradas no significa que los filtros de Excel excluyan filas al importar.
- **Media — límites operacionales:** 5 MiB incluye metadatos, por lo que 5.000 filas anchas
  pueden exceder tamaño. Texto fuera de la envolvente portable se rechaza sin truncar. El timeout
  transaccional de 30s se validó localmente con 5.000 ediciones, no bajo carga de producción.
- **Baja — entorno de build:** webpack es alternativa soportada; requiere fuentes accesibles
  o cacheadas. PDFKit debe estar instalado y sus recursos trazados presentes en runtime. No se
  cambió el build predeterminado ni se publicó un despliegue para comprobarlo.

No se confirma un defecto crítico/alto pendiente dentro de la cobertura automatizada ejecutada.
La preservación de main está sustentada por diff selectivo, suite general y regresiones reales
específicas; no se afirma cobertura exhaustiva de todas las configuraciones futuras ni de
clientes Microsoft Excel que no están disponibles en este entorno.
