# Aceptación en Microsoft Excel nativo — datos ficticios

Este kit procede del exportador real integrado sobre origin/main `55d8026`. No contiene datos
productivos, cuentas utilizables ni secretos. La firma usa deliberadamente la clave pública de
prueba `opco-public-excel-acceptance-only-v1`. **No importar estos archivos en producción**:
pertenecen exclusivamente al contrato ficticio `excel_acceptance_v1_contract` de la base local
protegida. No configurar una aplicación desplegada con esa clave.

La ejecución automatizada verifica estos archivos con ExcelJS y PostgreSQL. Las pruebas
LibreOffice del contrato se ejecutan por separado. La aceptación en **Microsoft Excel nativo 16.0 build 20625** ya se ejecutó: seis archivos más ordenar, filtrar y pegar, **9/9 aprobados**. Véase [evidencia nativa](EXCEL_NATIVE_ACCEPTANCE.md). Para otras versiones, el protocolo siguiente permite repetir la aceptación registrando versión, sistema, configuración regional, archivo resultante y resultado del verificador.

## Casos

| Archivo | Acciones en Excel | Resultado esperado al verificar |
| --- | --- | --- |
| 01-retiro-colaciones-base.xlsx | Abrir y guardar como .xlsx sin cambios; repetir ordenando **toda la tabla**, aplicando filtros y copiando/pegando los mismos valores | 4 retiros existentes, 0 altas, 0 actualizaciones, 0 auditorías; identidad, relaciones y originales intactos |
| 02-retiro-colaciones-editables.xlsx | Ya incluye Cantidad=7 y Observación=`Editado en aceptación` para Carla. Abrir, revisar y guardar | 1 retiro actualizado en esos dos campos; 0 altas; los otros tres intactos |
| 03-retiro-colaciones-solo-lectura.xlsx | Ya contiene modificaciones falsas de captura, total calculado y referencia. Abrir y guardar | 0 escrituras; los tres valores originales conservados |
| 04-retiro-colaciones-concurrencia.xlsx | Cambiar Cantidad de Carla a 9 y guardar; el verificador cambia la versión persistida antes de importar | Rechazo por concurrencia, sin sobrescritura ni altas |
| 05-todos-los-tipos.xlsx | Abrir, revisar y guardar sin cambios | 17 tipos y un vacío conservados, incluidos 0/false, fracciones, Unicode, CRLF, DATE sin zona, TIME y un instante cerca del cambio horario chileno |
| 06-plantilla-personas.xlsx | Plantilla tradicional con Elena Plantilla Ficticia; abrir y guardar | 1 persona nueva, 0 retiros nuevos |

Retiro de Colaciones tiene cuatro personas ficticias, relación por identidad, fecha de retiro,
cantidad INTEGER con fuente histórica inactiva, estado, observación, hora, booleano, captura
DATETIME automática, total calculado y referencia de solo lectura. Usa America/Santiago.
Orden compartido: Fecha DESC, Captura DESC; orden exportado Carla, Bruno, Ana, Diego, aunque
Diego fue creado después. Ninguna excepción de negocio por nombre de entidad se añadió.

Conservar `__record_id`, `__record_updated_at`, las notas de identidad y la hoja oculta
`__opco_round_trip`. No eliminar hojas ocultas ni convertir a CSV. Ordenar un subconjunto de
columnas separa valores de sus identidades: puede representar ediciones legítimas; la firma no
puede distinguir intención del usuario. Seleccionar siempre la tabla completa. Pegar sobre IDs
o versiones debe rechazarse si rompe identidad, versión o unicidad. Los filtros no excluyen
filas de la importación. Guardar **cada caso por separado**, conservando el original del kit.

## Generar o verificar de nuevo

Requiere dependencias instaladas, Prisma generado y PostgreSQL temporal **vacío** escuchando
sólo en localhost:55437, base `opco_excel_round_trip`, migraciones de este worktree aplicadas.
Utilizar el usuario PostgreSQL local correspondiente (ejemplo `dannysilver`). Nunca sustituir la
base por una aplicación real. El test rechaza otro host, puerto, nombre o clave de firma.
Los datos ficticios se crean y eliminan dentro de la ejecución; los identificadores y versiones
base son deterministas para verificar después un archivo guardado. No se requiere conservar
la instancia temporal de esta integración.

```bash
DATABASE_URL=postgresql://dannysilver@127.0.0.1:55437/opco_excel_round_trip \
AUTH_SECRET=opco-public-excel-acceptance-only-v1 \
EXCEL_ACCEPTANCE_GENERATE=1 \
npx vitest run src/lib/excel-round-trip.acceptance.postgres.test.ts
```

Salida: `artifacts/excel-acceptance/`, seis .xlsx, resultados esperados, SHA256SUMS y ZIP.
Estos artefactos solicitados se excluyen de Git; el generador y este protocolo sí forman parte
del cambio revisable. La firma no depende de los IDs internos de filas EAV recién creadas.

Para un archivo guardado desde Microsoft Excel, recrear la misma base temporal y ejecutar:

```bash
DATABASE_URL=postgresql://dannysilver@127.0.0.1:55437/opco_excel_round_trip \
AUTH_SECRET=opco-public-excel-acceptance-only-v1 \
EXCEL_ACCEPTANCE_CASE=base \
EXCEL_ACCEPTANCE_REVIEW_FILE=/ruta/absoluta/guardado-en-excel.xlsx \
npx vitest run src/lib/excel-round-trip.acceptance.postgres.test.ts
```

Casos permitidos: `base`, `editables`, `readonly`, `concurrencia`, `tipos`, `plantilla`.
El verificador exige los resultados de la tabla; `editables` corresponde a los valores exactos
preparados. Para otros cambios, generar un caso automatizado con expectativas explícitas antes
de declarar aceptación. Un rechazo debe investigarse; no eliminar la firma para evitarlo.
