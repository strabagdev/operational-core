# Attendance: catálogo incremental — trabajo local nuevo

Endpoint GET workflow/attendance/catalog, protocolo v1: full, unchanged o delta con tombstones. Cada página acredita contrato, AppView, entidad, revisión base, revisión final, número, tamaño y total. Una continuación contra una revisión retirada devuelve error y no autoriza publicación parcial. Los permisos de Attendance y el manifiesto se comprueban en cada petición.

El historial SQL es aditivo y transaccional por registro del catálogo. No modifica las rutas de retiros, ACK, recibos, outbox ni clientRequestId. La revisión incorpora autorización y definiciones; cambios de dependencias ajenas al catálogo fuerzan full en lugar de inventar deltas de etiquetas. Sin poda del historial en este prototipo local.

Client conserva páginas en memoria y aplica el conjunto completo en una sola transacción del singleton SQLite, junto a su revisión y hash del contenido. Una interrupción no altera la copia anterior. La reutilización dentro de la sesión exige hash y revisión persistidos válidos; una sesión/generación nueva consulta de nuevo el endpoint y puede recibir unchanged sin personas. El trabajo compartido pertenece a la sesión API, no al observador inicial. El coordinador de preparación puede solicitar revalidación explícita.

Offline conserva la copia anterior y la fecha de validación, sin acreditar frescura remota. Pendientes o recibos físicos presentes en la entidad fuente provocan rechazo conservador y preservación íntegra; no se marcan como actualización completa. Catálogo completo no acredita por sí solo días ni preparación global completa.

Validación y límites del candidato: ver evidence del laboratorio persistente opco-catalog-delta-new-20261213. No publicación ni garantía de integración hasta pasar los controles Chromium/OPFS. Las once mediciones históricas perdidas no son muestras de este candidato.

## Resultado del control local

BLOQUEADO. Las suites y builds pasan, pero el primer ensayo de identidad exige un recibo físico y la configuración sintética utilizada toma el POST online directo existente (sin calendario/captura/repetición). Se conservan el ACK Core y un snapshot virtual con valores coincidentes; no se acreditó la cadena completa con recibo físico ni los otros cinco controles de navegador. No hubo KPI.

Brecha de integración pendiente: el recibo nuevo de catálogo no publica lastFullRefreshCompletedAt, requerido por hasSuccessfulHydration y la disponibilidad offline actual. La definición preparada también estaba ausente en este control. No se acredita disponibilidad offline de pantalla. Debe integrarse la cobertura completa con ese contrato y preparar un workflow real que produzca recibo, sin cambiar la semántica de guardado ni rebajar las aserciones. Ver evidencia forense persistente.


## Continuación sobre fuentes publicadas recuperadas — 13/12/2026

El estado anterior se conserva como histórico. Este mismo laboratorio fue portado a Client b9e092f9dd94ad65f5117986ebe6614b6bdd1d8c (árbol 221b0738dcea889c0a1cdf0777c0e817956a74d7) y Core 7d457546665567432c77b3c9f4a0c095a50bb146 (árbol 2311af95fac97ba8e357c51747e9104e32227f48), con objetos/bases/prerrequisitos completos verificados; no acredita el despliegue actual.

Readiness: una aplicación full/delta/unchanged completa persiste personas, revisión/hash, definición fuente, definición preparada y cobertura de hidratación en una sola transacción. La cobertura del catálogo no certifica el mes: las fechas deben hidratarse por el flujo existente. El wrapper del coordinador conserva el nuevo API y la identidad de generación. La evidencia propia del catálogo evita repetir su descarga sólo para construir el recibo diagnóstico legado; no se fabrica ese recibo ni se omiten otras dependencias. Interrupciones o retiro de sesión impiden commit y conservan la copia anterior.

Controles Chromium/OPFS: inicial y ruta directa online pasaron con ACK/clave y proyección virtual (sin exigir recibo físico inexistente); navegación cálida 0 solicitudes/bytes; nueva sesión dos respuestas unchanged, 0 páginas de personas. El siguiente control A/M/D falló: dos AppViews con la misma entidad fuente comparten entity_records pero tienen marcadores de revisión separados. El primer delta cambia el contenido compartido y el segundo falla CATALOG_BASE_CHANGED; su preparación queda failed. El rollback conserva los datos, recibos y pendientes. No se declara integración lista; restantes controles bloqueados y KPI no iniciado. El workflow MULTIPLE está configurado, pero no se acredita aún el control con recibo físico. Evidencia nueva: runs/recovered-20261213/REPORT.md.


## Corrección incremental: catálogo compartido entre AppViews — 13/12/2026

Se resolvió el caso CATALOG_BASE_CHANGED de dos vistas sobre las mismas personas. El contrato Core entrega una colección fuente completa por entidad, sin filtros de fila por AppView. Su revisión canónica conserva aplicación/organización/usuario/contrato y fingerprint de autorización, definición fuente y dependencias de relaciones; excluye la identidad/configuración de la vista destino. Cada petición sigue autorizando el AppView y ligándolo a cada página. Las revisiones del prototipo anterior fuerzan una primera respuesta full al cambiar el scope opaco, sin borrar datos.

SQLite separa una única base attendance-catalog-data-v2 por propietario/contrato/entidad de las acreditaciones de preparación por AppView. La segunda aplicación de la misma revisión comprueba hash y valores/tombstones y no repite escrituras de personas; persiste la definición y acreditación de su vista en la transacción existente. Una acreditación de otra vista no basta para adoptar preparación. El coordinador puede enviar la base canónica y recibir unchanged desde el endpoint autorizado de esa vista.

Una revisión antigua, incluso full, no puede reemplazar una base más nueva. Un checkpoint local capturado antes de HTTP permite reparar una copia incompleta con full sin tratarla como base válida para delta. Se mantienen las guardas de sesión/generación dentro de SQLite, rollback, pendientes y recibos de la fuente. No cambia el protocolo de retiros, ACK, cuerpo, clave ni outbox.

28 pruebas SQLite persistentes y 8 Core/PG dirigidas pasan; dos AppViews reales en Chromium/OPFS completan el delta con revisión común y conservan los valores completos. Se generó un recibo físico por MULTIPLE real y se verificó su identidad antes/después del delta y de reabrir el documento. Un control adicional de emulación offline no notificó al proveedor dentro del límite y se conserva como bloqueado, no como integración aprobada. No KPI ni afirmación de disponibilidad integral. Evidencia incremental: runs/shared-catalog-20261213/REPORT.md, sin sobrescribir los informes anteriores.


## Correcciones de revisión — 13/12/2026, validación en curso

Una migración adicional de metadatos invalida la época al retirarse la última referencia Attendance a una fuente (incluido DELETE de AppView). No borra historial ni reinicia secuencias. La reincorporación fuerza full para los cursores anteriores; otra vista que sigue referenciando la fuente conserva el seguimiento. Se serializan las transiciones sobre filas canónicas en orden estable. La instalación invalida también los cursores potencialmente afectados por huecos anteriores. No hay poda ni política de retención implementada.

Cada acreditación de sesión Client pertenece a una ejecución concreta. Un fallo tardío sólo limpia su propia acreditación, no la de una preparación posterior con otro preparationHash de la misma generación. Las guardas de sesión y transacción se conservan; no cambia retiro, ACK, outbox, cuerpo ni clave.

Se conservan los fallos rojos deterministas de Client y Core, además de un fallo de arranque de socket del arnés. La validación nueva, controles Chromium/OPFS y evaluación de coste sintético se registrarán en runs/catalog-review-fixes-20261213; no se afirma aún su aprobación ni se ejecuta KPI. Los seis PASS anteriores corresponden exclusivamente al build8ea6bcf9 previo.


## Cierre local de las correcciones — 13/12/2026
Regresiones nuevas: Client 34 PASS; Core 12 + 2 lifecycle + 8 shared PASS. Suites: Client 3144 PASS/100 omitidas; Core 1533 PASS/266 omitidas; typecheck, lint y build pasan. Los fallos previos se conservan. Build nuevo bc4981be87d7f6cb8ec108522894b6d2d28fe42427020c2abbc94bfa1e98b1a2.
Controles Chromium/OPFS: 1–4 PASS; 5 búsqueda offline previa al cierre PASS, reapertura FAILED por Observation 20000ms; 6 final pendiente. El recibo físico preliminar sí pasó, pero no sustituye el control final. No hay validación integral ni KPI. PostgreSQL, Core, proxy y Chromium propios quedaron apagados. La captura al vencer el plazo muestra sesión/conectividad offline correctas: no demuestra que las comprobaciones restantes hayan pasado ni identifica la causa. Evidencia: runs/catalog-review-fixes-20261213/REPORT.md.
Coste sintético sin poda: 10000 personas modificadas, 40000 filas históricas, 100 páginas de 100. La selección actual vuelve a obtener los 10000 IDs por página (1000000 IDs acumulados, 40000100 bytes de arrays JSON, no bytes de red PostgreSQL). p50/p95 de selección+materialización SQL: 16,52/19,89 ms por página. Es una única ejecución ordenada; excluye autorización, HTTP, SQLite y pintura y no acredita capacidad ilimitada. No se implementa retención ni poda sin política aprobada.


## Nota final vigente — catálogo Attendance — 13/12/2026

Esta nota supera, para el estado actual de validación del catálogo, los handoffs y cierres anteriores que dicen «en validación», «control 5 FAILED» o «control 6 pendiente». Se conservan íntegros como evidencia histórica; no se convierten retroactivamente en PASS.

Los seis controles funcionales tienen PASS para el mismo build de manifiesto SHA-256 **bc4981be87d7f6cb8ec108522894b6d2d28fe42427020c2abbc94bfa1e98b1a2**, en ejecuciones distintas, con código/build sin cambios:

| Control | Evidencia PASS |
|---|---|
| 1. Full inicial e identidad directa | [Resultado](../../runs/catalog-review-fixes-20261213/evidence/control-01-result.json) |
| 2. Sesión nueva unchanged y reutilización cálida | [Resultado](../../runs/catalog-review-fixes-20261213/evidence/scenario-02-result.json) |
| 3. Alta/modificación/baja y AppViews compartidas | [Resultado](../../runs/catalog-review-fixes-20261213/evidence/control-03-result.json) |
| 4. Interrupción, copia anterior y recuperación | [Resultado](../../runs/catalog-review-fixes-20261213/evidence/control-04-result.json) |
| 5. Offline, cierre/reapertura OPFS y reconexión | [Resultado](../../runs/catalog-reopen-ready-20261213/evidence/control-05-result.json) |
| 6. UI → SQLite → recibo/ACK → Core | [Resultado](../../runs/catalog-control06-provenance-20261213/evidence/control-06-result.json) |

El control 6 usa la captura HTTP histórica verificada por SHA-256 y clientRequestId exacto; no repite el POST ni debilita identidad. Su FAILED anterior se conserva. La reapertura cubre datos persistidos con outbox vacío, no replay de una nueva intención pendiente; la interrupción Chromium es full y no acredita delta multipágina interrumpido en navegador.

El KPI anterior fue no confirmatorio, usó otro build (8ea6bcf9…) y **no demuestra reducción del tiempo entre retiros ni rendimiento de este build**. No se ejecutó un nuevo KPI. Historial sin poda: cada página del delta vuelve a seleccionar todos los IDs cambiados; no se afirma capacidad ilimitada.

Las bases b9e092f9… /7d457546… son últimas publicaciones archivadas verificadas, no una afirmación de despliegue vigente. El cierre documental no integra ni publica: las ramas destino y el orden compatible Core/migraciones antes del Client se detallan en el [paquete actualizado](../../integration-review-handoff-20261213/REVIEW.md).
