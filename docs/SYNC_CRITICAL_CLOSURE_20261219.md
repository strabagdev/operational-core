# Cierre de validación S01–S03 — 19-12-2026

**Recomendación: NO-GO de publicación inmediata.** La validación funcional y de compatibilidad quedó aprobada, incluido Chromium/OPFS. Quedan dos bloqueos: el estrés concurrente conserva fallos al plazo original y falta un respaldo productivo fresco con restauración aislada comprobada. No hubo commit, push, merge, despliegue ni escrituras productivas.

## Identidad y alcance

Ambas ramas siguen siendo `fix/sync-critical-rebuilt-20261218`. Después del fetch final, `HEAD`, `main` y `origin/main` conservan estas bases y `main...origin/main` da **0/0**:

| Repositorio | Base exacta |
|---|---|
| Core | `748798fb0691428c8fcfb958ae18b24a88e34bbe` |
| Client | `2c6971a8f8712f833fb88cfc4d2e5cf46fe0780e` |

Los cambios candidatos están sin commit; el SHA base no identifica por sí solo el árbol modificado. El inventario de fuente y sus hashes se conservan en el respaldo privado de cierre, bajo `/home/dannysilver/.codex/backups/opco-normalization-20261218-3d2ca6a7/closure-validation-20261219`.

Se preservaron S01–S03 y la negociación bidireccional. Comparación contra `after-bidirectional-20261219`: ninguna modificación funcional de aplicación/Core. Este cierre sólo añade mantenimiento de dos fixtures/pruebas del Client, la invalidación de caché del build web y esta documentación/evidencia. No se añadieron S04–S06 ni las optimizaciones R1/R2 separadas. Los cuatro módulos de rendimiento excluidos siguen idénticos a `origin/main`; la referencia de rendimiento anterior permanece respaldada, sin aplicarse.

Documentos actualizados en ambos repositorios: `docs/STATUS.md`, `docs/VERSION_COMPATIBILITY.md`, `docs/VERSION_COMPATIBILITY_VALIDATION_20261219.md`, este informe y `docs/validation/S01_S03_CLOSURE_20261219.json`.

## Resultado comprobable

| Validación | Core | Client |
|---|---:|---:|
| Suite completa ordinaria | 1.636 aprobadas, 305 opt-in omitidas por defecto | 3.240 aprobadas, 100 opt-in omitidas por defecto |
| Opt-in ejecutadas y aprobadas por separado | **298 PostgreSQL** | **94 HTTP/PostgreSQL/SQLite** |
| Cobertura única combinada | **1.934 aprobadas / 7 omitidas** | **3.334 aprobadas / 6 omitidas** |
| Typecheck | PASS | PASS |
| Lint | PASS | PASS; 25 advertencias existentes, 0 errores |
| Build de producción | PASS, webpack | PASS, exportación web con caché invalidada |
| `git diff --check` | PASS | PASS |

Las cifras combinadas deduplican por archivo, nombre y ocurrencia del caso; no suman varias ejecuciones del mismo test. Las 129 integraciones del Core de retorno, 46 observaciones de su matriz y 19 observaciones funcionales de navegador son evidencias adicionales y no se suman como pruebas unitarias nuevas. El [JSON de evidencia](validation/S01_S03_CLOSURE_20261219.json) contiene las 405 pruebas opt-in, sus resultados, los 120 resultados de estrés y sus condiciones.

### Diferencia entre 208 y 131 PostgreSQL

No se eliminaron 77 pruebas. Las dos ejecuciones compartían **129** casos. La ejecución de 208 incluía **79** casos no repetidos en la de 131; la de 131 añadía **2** casos nuevos. Por tanto, `208 = 129 + 79`, `131 = 129 + 2`, unión **210**.

Los 79 son: manifest/revisiones 31, negociación 15, capture 12, PANEL export 11 y catálogo Attendance 10. En este cierre se aprobaron los **210**, más otras **88** integraciones: jornada operacional 9, zona horaria 5, orden 6, Excel 16, PANEL 20, INTEGER 17 y los 15 casos de precisión/relaciones/presentación/búsqueda literal. Total **298**.

Los quince guards de `127.0.0.1:5432/opco_development` se ejecutaron sin modificarlos en un namespace de red independiente, UID no root, clúster y socket propios; se verificó la identidad real PostgreSQL. El 5432 preexistente del host quedó intacto.

### Omisiones restantes y relevancia

- **Core, 7:** transporte nativo de LibreOffice: guardar, editar, ordenar, filtrar, pegar, ordenar nuevas filas y los 17 tipos. No está disponible LibreOffice. No se modificó el transporte Office; pasaron las 15 integraciones PostgreSQL de round-trip y la aceptación ficticia Excel. Estos siete casos no bloquean S01–S03.
- **Client, 6:** `attendance-repetition-http.test.ts`, diseñadas para un Core histórico anterior a MULTIPLE y fixtures específicos en 25534/25535. El Core publicado inmediatamente anterior ya tiene MULTIPLE. No se sustituyó ese Core histórico por otro que cambie el significado de las pruebas. Su relevancia es compatibilidad extendida, no esta frontera vigente/anterior; no se acredita ese tercer binario. La frontera vigente/anterior y el retorno protegido sí se probaron con binarios reales, HTTP, PostgreSQL, SQLite y navegador.

Las 94 opt-in del Client son: catálogo 14, preparación 18, jornada Attendance 17, RECORDS 19, recibos 6 y consultas 20. Todas pasaron sin cambiar límites de cinco segundos ni hooks de diez segundos.

## Chromium, Playwright, SQLite y OPFS reales

Chromium **161.0.8219.4**, Playwright **1.66.1**, SQLite **3.50.3** dentro del SQLite Web de Expo SDK 57. Dos perfiles persistentes independientes, no dos pestañas sobre la misma OPFS. Origen localhost seguro para navegador; COOP/COEP y `crossOriginIsolated=true`; service worker real `sw.js?opco-shell=hardening-1a`, shell offline y archivos OPFS comprobados. No se sustituyó SQLite por memoria, Python ni mocks en estos recorridos. Las consultas de contraste leyeron el singleton de la aplicación, sin abrir otro Access Handle.

Se aprobaron:

| Recorrido real | Evidencia de integridad |
|---|---|
| RECORDS online | Identidad, valor y versión SQLite coinciden con PostgreSQL y recibo original |
| CREATE offline; cierre completo y reapertura de Chromium offline | Mismo identificador local, intención y clave idempotente; sigue sin registro remoto hasta enviar |
| Reconexión | Una creación remota; misma clave; ACK y outbox contrastados |
| Retiro de Colaciones, capturas consecutivas | Dos intenciones, claves, registros remotos y recibos distintos; también offline, cierre/reapertura y retorno protegido |
| PWA anterior → nueva y nueva → anterior con pendiente | Comando congelado conservado; sólo cambia el shell/bundle; sincronización posterior única |
| Pérdida HTTP después del commit real | Proxy corta la respuesta después de recibir el éxito de Core; se conserva el pendiente; reintento y reapertura no duplican |
| Client anterior y nuevo, dos perfiles | Concurrencia real sobre un registro; remoto C preservado y local B conservado como conflicto |
| Core protegido, pérdida CREATE + B local + C de otro perfil | Conflicto, conservando A como base original; jamás se adopta C silenciosamente |
| Core publicado anterior + Client nuevo | CREATE confirmado por identidad cuando existe evidencia; no se bloquean todas las altas |
| Core publicado anterior, respuesta perdida + B/C concurrentes | `CREATE_BASE_UNAVAILABLE`, versión base nula, B pendiente y C remoto; una sola creación |
| Restauración de Core nuevo | Las ambigüedades siguen como conflicto; nuevas altas usan recibos modernos |
| STATE_UPDATE genérico | Guardado offline, cierre/reapertura, retorno protegido, mismo recibo/versión PostgreSQL y conflictos RECORDS conservados |

Se volvió a abrir ambos perfiles completamente offline al terminar todas las transiciones. Los cuatro recibos de Retiro coincidieron con PostgreSQL y los tres conflictos RECORDS conservaron B. `PRAGMA integrity_check=ok`.

En STATE_UPDATE, el vínculo remoto durable puede estar en `values.__opcoStateUpdateRemote.recordId` con `server_id` físico nulo: se verificó el vínculo lógico real del runtime y su versión. Los recibos de intención están en las filas SQLite confirmadas; los metadatos de revisión son otra cosa. No se confundió `app_metadata` vacío para ese prefijo con ausencia de recibo.

Límites: navegador Linux headless, sin certificación de dispositivo físico/Safari ni multi-tab. La desconexión de varios días se cubre con antigüedad sintética y reapertura en la matriz persistida; no se afirma haber esperado siete días de reloj. Los recorridos funcionales de tres sujetos no equivalen al estrés de preparación masiva de 130 sujetos.

## Estrés: 30 repeticiones por caso y condición

Se ejecutaron 30 rondas aisladas y 30 con un typecheck y un lint reales continuos, dos casos por ronda: **120 resultados**. Sin builds ni navegador durante esa serie. Timeout Vitest original **5.000 ms**. No se aplicaron R1/R2 ni aumentos de plazo.

| Caso / condición | p50 ms | p95 ms | p99 ms | Máximo ms | Fallos |
|---|---:|---:|---:|---:|---:|
| A, aislado | 3.659 | 3.852 | 5.379 | 5.379 | 1/30, 3,33% |
| B, aislado | 3.534 | 3.725 | 3.837 | 3.837 | 0/30, 0% |
| A, concurrente | 5.116 | 5.160 | 5.161 | 5.161 | 30/30, 100% |
| B, concurrente | 5.089 | 5.115 | 5.194 | 5.194 | 30/30, 100% |

A: `bounds requests, preserves all events without duplicates and keeps partial latest separate`.
B: `repeated partial preparation preserves append intentions, conflicts and outbox byte for byte`.
Archivo: `state-update-prewarm-current-investigation.test.ts`.

Percentiles por rango más próximo, N=30; p99 coincide con el máximo. **Son duraciones observadas por Vitest. Los fallos están censurados por el deadline: no son latencias de operaciones terminadas.** El primer control aislado A falló; no se descartó como calentamiento. Las cifras previas cercanas a 4.980 ms correspondían a otra referencia con optimizaciones separadas; no se trasladan al candidato sin ellas.

Diagnóstico adicional en una copia temporal del test, sin modificar aplicación ni timeout: 4.001/4.004 consultas SQLite por caso; tiempo SQL acumulado 753/739 ms y transporte/planificación acumulados 2.355/2.275 ms en aislamiento. Bajo carga, un caso llegó al deadline con 2.783 consultas, 1.180 ms SQL y 3.684 ms en transporte/planificación. Estos acumulados incluyen esperas y no son fases disjuntas sumables a la latencia total. Los dos casos aislados instrumentados pasaron; bajo carga fallaron. Se preservaron los 120 resultados originales, que no fueron reemplazados por esta instrumentación.

Hay contención reproducible del harness Node/Python, sin throttling de cgroup observado. También existe trabajo real de aplicación: miles de consultas en preparación. No hay evidencia de pérdida o duplicación en los recorridos funcionales aprobados; una prueba interrumpida no permite certificar su resultado final. **No se exonera a la aplicación ni se certifica la latencia OPFS bajo una carga masiva equivalente.** Falta cerrar ese criterio mediante medición representativa o una corrección separada autorizada, conservando las pruebas y límites actuales.

## Incidencias iniciales preservadas y correcciones acotadas

- PANEL export: siete casos fallaron al compartir esquema entre suites que mutan los mismos IDs/configuraciones. En esquemas separados, 9+2 PASS.
- Catálogo: un esquema contenía IDs del fixture anterior y otro no era el esquema del fixture compartido. La primera suite abortó antes de ejecutar sus seis casos. Esquema nuevo para delta y esquema correcto para shared: 6+2 PASS; lifecycle 2 PASS.
- Catálogo/preparación Client: una ejecución mezcló la siembra de jornadas con esos fixtures y coincidió con carga de build. Dio 1 timeout de catálogo y 18 fallos de preparación. Al aislar los fixtures y ejecutar sin esa carga: 14+18 PASS, conservando los 201 sujetos y todos los deadlines.
- Consultas: seis expectativas offline estaban obsoletas frente a la política de Análisis online de `main`, introducida en `67e6079b249c7a52f3868627a6bf6c6a58abda55`. Ahora exigen rechazo offline y verifican por separado persistencia, igualdad y aislamiento de snapshots. Otro fallo era del fixture CURRENT: unicidad por sujeto y columnas virtuales requeridas. Resultado final: 20 PASS. No se reintrodujo acceso offline a Análisis.
- Recibos: la siembra de una SQLite vacía invocaba reconciliación destructiva sin prueba S03. Se exige explícitamente que esté vacía y se siembra mediante upsert no destructivo. Las seis integraciones pasan; la protección S03 sigue intacta.
- Harness navegador: se corrigieron polling asíncrono, selectores de pantallas ocultas de Expo, comparación de metadatos legítimos de reintento, ubicación real de recibos STATE_UPDATE y la exigencia incorrecta de `completedAt` al protocolo anterior. Ninguna corrección cambió lógica productiva ni ocultó un fallo de integridad. Los intentos fallidos permanecen en evidencia privada temporal.

## Builds, caché y webpack

Core: build de producción webpack PASS en candidato y retorno protegido; build final del candidato PASS. `railway.json`, idéntico a `origin/main`, exige `npm run prisma:generate && npm run build:webpack`; ese script ejecuta `next build --webpack`. Railway sigue GitHub/main, Railpack V3, sin cambios staged; el deployment activo `03b23a49-efc8-4291-9055-cae496f7cc87` corresponde a Core `748798f…`. La configuración en archivo prevalece sobre dashboard y no se refleja en la lectura de sus settings. La API conectada no expone logs/config efectiva del próximo build: el preflight de publicación debe comprobar el origen del comando en Deployment Details. No se certificó un build remoto nuevo porque no se desplegó.

La configuración actual selecciona webpack para ese servicio existente **hasta el corte de compatibilidad de configuración como código del 01-01-2027** que documenta Railway. Para una publicación a partir de esa fecha se debe migrar/configurar explícitamente el comando y verificarlo antes de publicar. No se modificó Railway. [Fuente oficial de precedencia y fecha de corte](https://docs.railway.com/config-as-code).

El fallo previo de Turbopack al crear/bindear un proceso/puerto pertenece a la sandbox local; webpack completa compilación, tipos, prerender y assets. Esto valida la ruta elegida de producción, no el comportamiento específico del compilador Turbopack.

Client: se reprodujo un build cálido con URL antigua `localhost:3000`; la CSP impidió conectar y el pendiente se conservó. `build:web` ahora usa `expo export --platform web --clear`. El mismo comando de build regeneró el bundle con `https://web.opco.cl`, sin los endpoints locales antiguos. SHA-256 final: `11fe62f21fbdc1260a6388de14fb78cf54470e0e5acb378f42d8799430c60b73`. Diez pruebas de release/instalación/service worker/headers PASS.

Las identidades PWA `.1/.2/.3` del navegador eran publicaciones **sintéticas locales** con hashes de bundles reales. No se cambió la asignación fuente de versión. El build local final no recibe un commit de publicación y genera el shell local no versionado por diseño; la publicación real exige su asignación de versión y `RAILWAY_GIT_COMMIT_SHA` auténtico. No se hizo pasar el SHA base del árbol sin commit por una publicación nueva.

El oráculo posterior al build inicialmente exigió `version.json` en modo local sin commit y falló; los dos comandos de build habían terminado con código 0. Se corrigió el oráculo para verificar el bundle real, su endpoint y hash, respetando la ausencia de una identidad de publicación local. Después del ajuste de `build:web` se ejecutaron el build real y las diez pruebas de publicación; el código funcional no cambió después de la suite completa.

## Retorno de Core que conserva S01/S02

Se construyó `/tmp/opco-safe-core-return-20261219` desde el archivo de fuente anterior a la negociación bidireccional, ya reconstruido sobre el main productivo actual. No se reconstruyó ninguna rama ni se cambió HEAD. Tiene el recibo CREATE original y la transacción atómica de intención/efecto/auditoría/recibo, sin depender del endpoint nuevo de capacidades. Esquema Prisma compatible e idéntico; ninguna migración nueva de este cierre.

Pruebas del retorno: **129 PostgreSQL PASS**, build webpack PASS y **46 observaciones de estado aprobadas**, cuatro combinaciones de clientes/Core, transiciones A–J, pérdida de respuesta, conflictos, persistencia, caché y diez recorridos workflow. En navegador, Client anterior/nuevo coexistieron con ese Core, incluidos Retiro y STATE_UPDATE.

| Core / Client | Garantía efectiva |
|---|---|
| Candidato / nuevo | Recibo original, atomicidad S02, protección local S03 y negociación moderna |
| Candidato / anterior | API compatible y recibo original; el Client anterior conserva sus propias limitaciones previas de caché |
| Retorno protegido / nuevo | Sin endpoint de capacidades, reconoce recibo original y conserva S01/S02/S03 |
| Retorno protegido / anterior | CREATE/PATCH y workflows compatibles; S01/S02 permanecen en Core |
| Publicado anterior / nuevo | ACK por identidad verificable; intención ambigua como conflicto; no puede fabricar recibos originales ni atomicidad ausente en el servidor |
| Publicado anterior / anterior | Línea base con vulnerabilidades conocidas; no es destino aprobado de retorno |

No se promete S03 al binario Client anterior que no la implementa. La convivencia compatible no convierte ese binario en un retorno seguro para toda la caché. Mantener Client corregido mientras se retorna Core; cualquier retorno de Client requiere un artefacto revisado que conserve S03 y sus datos offline. Nunca borrar OPFS/outbox para hacer funcionar una versión anterior.

El archivo de fuente del retorno, su SHA-256 y el Build ID están en el JSON de evidencia y en el respaldo privado. Son respaldo de **código**, no respaldo de la base productiva.

## Railway: respaldo productivo observado, sólo lectura

Servicio Postgres `c64c2271-f68d-44e6-b6c1-93a64b19404f`, entorno production, proyecto `de6601db-ed83-40cd-9901-9d9053604c81`:

- Un backup: `ff8c6fcb-43a9-4d56-bd66-99e5fcc492ac`, “Pre-Security-Patch Backup”.
- Creado **12-12-2026 18:32:11 UTC**; al control del 19-12-2026 06:55 UTC tenía **6 días, 12 horas y 23 minutos**. No es un respaldo inmediatamente anterior a publicar.
- Tamaño 271 MB; expira **11-01-2027 18:32:11 UTC**: retención observada de aproximadamente 30 días.
- Sin schedules automáticos configurados; PITR deshabilitado. No se atribuyen al servicio las retenciones de schedules potenciales que no tiene configuradas.
- Railway documenta restauración a **un servicio nuevo**, conservando el original, dentro del mismo proyecto y entorno. No permite mover ese backup directamente a otro entorno/proyecto. El conector expone el swap in-place, no un destino aislado: no se ejecutó.

[Backups y restauración oficial](https://docs.railway.com/volumes/backups). [PITR oficial](https://docs.railway.com/volumes/point-in-time-recovery). La capacidad documentada no equivale a un simulacro de restauración completado: **no se restauró ni creó ningún backup productivo** por la restricción expresa de sólo lectura/sin despliegue.

Los bundles Git y archivos privados de fuente permiten recuperar código. No contienen la base Railway. Un backup de PostgreSQL tampoco contiene operaciones que sólo existen en OPFS de dispositivos offline.

## Procedimiento de publicación y retorno controlados

1. Antes de autorizar publicación, cerrar la validación concurrente pendiente; fijar los artefactos candidatos y de retorno por inventario/hash. Al autorizar commit/publicación, asignar versión de Client una sola vez y verificar identidad/bundle/endpoint. Mantener la configuración webpack efectiva y observar la fecha de corte indicada.
2. Inmediatamente antes de publicar, crear respaldo manual PostgreSQL, esperar estado completado y registrar ID/fecha/expiración. Restaurarlo a un servicio aislado del mismo proyecto/entorno, sin conexiones de aplicaciones ni exposición pública; comprobar arranque, esquema, consistencia y recibos/auditoría. Estas acciones requieren autorización posterior porque modifican infraestructura. No se sustituyen por un bundle Git.
3. Publicar **Core primero**; comprobar readiness, autenticación, capacidades y convivencia con Client anterior. Después Client en promoción controlada. Verificar con un contrato sintético autorizado identidad, versiones, dos capturas independientes, pendiente offline, reapertura y replay sin duplicación. No se crearon esos datos en producción durante este cierre.
4. Vigilar pendientes/envejecimiento, conflictos inesperados, errores/reintentos, idempotencia y recibos. Ante divergencias de identidad o conservación, detener promoción. Red/auth/5xx no significan protocolo antiguo.
5. Si debe retornar Core, utilizar **el artefacto protegido S01/S02**, conservando **la misma PostgreSQL y todas sus tablas de idempotencia, recibos y auditoría**. No volver exclusivamente al binario publicado vulnerable. No degradar el esquema ni restaurar un snapshot viejo para un retorno de código. Preservar in-flight inciertos y repetir sus mismas claves cuando vuelva la conexión.
6. Mantener Client corregido y sus sesiones/SQLite/OPFS; no resetear almacenamiento, limpiar pendientes, reinstalar a la fuerza ni regenerar claves por conflictos. Comprobar convergencia o conflicto explícito conservando intención. Una ambigüedad del Core legado exige resolución, no adoptar C como base.
7. Para restaurar versión nueva, Core candidato primero y luego actualización PWA con el mecanismo existente tras finalizar escrituras locales. Verificar recibos y pendientes después; un conflicto guardado no se confirma ni desaparece por actualizar.
8. Una recuperación de desastre de base de datos es otro procedimiento: restauración aislada, control de escrituras y conciliación de todos los cambios posteriores al snapshot y pendientes de dispositivos. Un swap inmediato a un backup antiguo podría perder escrituras confirmadas; no forma parte del rollback de código aprobado.

## Bloqueos definitivos

1. **Validación concurrente sin cerrar:** 60/60 fallos bajo carga y 1/60 controles en el plazo original. Falta acreditar latencia e integridad con carga OPFS masiva equivalente o corregir la causa sin debilitar pruebas, aumentar timeouts ni incorporar las optimizaciones excluidas por esta entrega.
2. **Preparación de recuperación productiva:** backup disponible antiguo, sin backup inmediatamente previo ni prueba de restauración aislada ejecutada. Resolverlo requiere las acciones posteriores expresamente fuera del alcance autorizado de esta sesión.

Las trece omisiones clasificadas, el límite de dispositivo físico/días de reloj y la verificación efectiva del próximo job remoto permanecen documentados; no se presentan como resultados aprobados ni se multiplican como supuestas regresiones de S01–S03. Webpack requiere nueva configuración si se supera el corte del 01-01-2027.

**Decisión final: NO-GO inmediato.** El candidato conserva las garantías funcionales comprobadas y existe un retorno Core protegido probado. La evidencia no permite cerrar los dos bloqueos anteriores. No se solicitó ni ejecutó publicación.
