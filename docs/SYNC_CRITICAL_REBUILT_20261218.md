> Informe histórico anterior a la compatibilidad bidireccional. La obligación de Core nuevo para todo CREATE y la inclusión de R1/R2 están superadas por [la fase actual](VERSION_COMPATIBILITY_VALIDATION_20261219.md); sus resultados históricos no se transfieren al árbol actual.

# Normalización de main y reconstrucción S01–S03 — cierre 19-12-2026

## Bases verificadas y preservación

Core main/origin-main: `748798fb0691428c8fcfb958ae18b24a88e34bbe`.
Client main/origin-main: `2c6971a8f8712f833fb88cfc4d2e5cf46fe0780e`.
Ambos siguen origin/main, `pull.ff=only` local y divergencia `0 0`. Core avanzó exclusivamente por fast-forward; Client se alineó tras preservar su main divergente.

Respaldo privado verificado: `/home/dannysilver/.codex/backups/opco-normalization-20261218-3d2ca6a7`.
Contiene bundles verificables de las 47 ramas originales, referencias backup de todos los worktrees (incluidos ausentes), índices, parches binarios staged/unstaged, archivos existentes y manifest/hash SHA256. Se verificaron todos los miembros de los archivos; no contiene node_modules, builds, .env ni bases SQLite del trabajo. Los archivos ignorados/secretos permanecen intactos en sus ubicaciones, sin copiarlos ni borrarlos.

No se eliminaron ramas, respaldos ni registros de worktrees. No hubo reset --hard, git clean, rebase ni cambios de checkout de los worktrees existentes. Los 2350 archivos Client y 2425 Core archivados se compararon después: sólo AGENTS.md cambió en los dos directorios principales, por la norma solicitada. Ningún otro worktree o contenido previo se alteró.

La norma permanente se añadió a AGENTS.md de ambos repos y ambos worktrees nuevos: inspección y respaldo antes de sincronizar, fetch y verificación de ancestry/SHA, fast-forward normal, divergencias preservadas y analizadas antes de alineación autorizada, main siguiendo origin/main con pull.ff only y `0 0` antes de crear una rama de tarea.

## Commit Client exclusivo 7c1b7a4

Preservado en `preserve/c09-local-7c1b7a4-20261218`, en `backup/normalization-20261218-3d2ca6a7/main` y en el bundle/patch privado. No se cherry-pickeó ni se descartó.

El commit contiene C09: normalización de metadatos sin procedencia transitoria, conservación del formulario en renovación compatible, releer cobertura después de seal y separar lecturas de persona de ediciones de borrador. Esas mejoras ya están en `fe93336` y origin/main. Tres archivos funcionales eran idénticos entre 7c y fe; los restantes generalizan la conservación a otros renderers, conservan búsquedas compatibles y protegen observaciones editadas incluso si vuelven al valor inicial. No se identificó trabajo funcional útil ausente que deba incorporarse automáticamente. Se conserva todo para una revisión posterior sin restaurar comportamientos anteriores sobre las mejoras publicadas.

## Reconstrucción aislada

Rama nueva en ambos repos: `fix/sync-critical-rebuilt-20261218`, basada en los main verificados. Los candidatos anteriores `fix/sync-critical-20261218` y sus cambios permanecen intactos y respaldados. No se sustituyeron archivos productivos por versiones completas del candidato antiguo: se portaron módulos nuevos y hunks revisados sobre la implementación publicada.

S01 Core: recibo original versionado de CREATE, representación/updatedAt dentro de la misma transacción y replay sin lectura posterior de C; marcador aditivo createReceiptVersion1. Claves antiguas sin recibo verificable fallan sin ejecutar otra creación. Client reutiliza el módulo publicado record-create-command y su congelación persistida; no añade otro runtime/cola. El ACK conserva copias C más nuevas y B como conflicto con base A; los errores terminales del comando compartido conservan la intención actual y las guardas de propietario/identidad. Un CREATE ya intentado sin comando original queda CREATE_COMMAND_UNAVAILABLE, sin adivinar ni reenviar.

S02: reserva, efecto, auditoría y recibo STATE_UPDATE genérico en la transacción exterior; ganador consultado sólo después de rollback por unicidad. Se conserva la transacción compuesta existente. Sin borrar claves huérfanas ni inventar recibos.

S03: descarga completa vinculada a revisiones/manifiesto, reintento acotado, prueba ligada al contenido y aplicación SQLite atómica con generación/cerca compartida. Sin prueba no hay limpieza destructiva. Los wrappers existentes conservan el catálogo incremental y los bindings de composición; no se reemplazan APIs ni coordinadores.

Preservación explícita: se mantuvieron las guardas C13 `WHERE owner_key/contract_id/entity_type_id` y assertScopedRecordWrite al reorganizar el upsert SQL. Se conservaron protecciones de cantidad, módulo CREATE publicado, catálogo Attendance, export PANEL, procedencia creationCommand y liberación de capturas tras commit durable. Se compararon seis archivos Core y cuatro Client de estas funcionalidades: idénticos byte por byte a origin/main, además de sus pruebas en las suites.

Railway: el archivo de main YA selecciona `npm run prisma:generate && npm run build:webpack` desde 4cf3a37. Se conserva idéntico, sin sustituirlo por el parche incompleto del candidato antiguo. Esto corrige la conclusión anterior basada en el archivo de la base antigua; no hubo modificación remota ni despliegue.

## Railway: comprobación adicional sólo de lectura

Railway production confirma Core `748798fb0691428c8fcfb958ae18b24a88e34bbe`, deployment
`03b23a49-efc8-4291-9055-cae496f7cc87` SUCCESS, y Client
`2c6971a8f8712f833fb88cfc4d2e5cf46fe0780e`, deployment
`5a1d51bb-7998-4033-b2fd-177d6c7b51ca` SUCCESS. El servicio Core sigue
`strabagdev/operational-core:main`, sin cambios staged ni buildCommand alternativo en
la configuración del servicio. No se leyeron valores de variables ni datos de negocio.

El railway.json de ese SHA y del candidato selecciona
`npm run prisma:generate && npm run build:webpack`. Según la documentación actual,
configuración en archivo tiene precedencia sobre el dashboard. La ausencia del
buildCommand en get-service-config no demuestra ausencia del comando en archivo.
La consulta de build_logs histórico no devolvió filas: no se afirma haber recuperado
la línea del build histórico. El build local webpack sí se ejecutó y aprobó.

La documentación vigente anuncia fin del soporte de railway.json/railway.toml para
servicios existentes el **01-01-2027**. La selección anterior corresponde al servicio
existente en la fecha de esta auditoría; una publicación posterior a ese corte exige
verificar o migrar su configuración efectiva a IaC o settings equivalentes. No se
realizó esa migración ni ningún cambio remoto dentro de S01–S03.
Fuente: https://docs.railway.com/config-as-code y
https://docs.railway.com/infrastructure-as-code#migrating-from-config-as-code.

## Validación

RED sobre el main productivo: dos casos nuevos Core fallaron por ausencia del recibo original; los casos SQLite reprodujeron S03 y el ACK no monotónico. Una expectativa del nuevo arnés se adaptó al código de conflicto de identidad ya publicado. GREEN focal: 87 pruebas Core y 82 SQLite/CREATE/lifecycle Client, incluyendo las suites productivas antes ausentes.

| Verificación del candidato reconstruido | Core | Client |
| --- | --- | --- |
| Suite completa ordinaria | 1629 aprobadas, 0 fallos, 303 opt-in omitidas por defecto | 3210 aprobadas, 0 fallos, 100 opt-in omitidas por defecto |
| Integración adicional | 208 casos PostgreSQL reales aprobados | 68 opt-in HTTP/Core/PostgreSQL/SQLite aprobados |
| Typecheck | aprobado | aprobado |
| Lint | aprobado | aprobado |
| Build producción | webpack aprobado, comando Railway conservado | Expo Web aprobado |
| git diff --check | aprobado | aprobado |

Los 208 PostgreSQL son 129 escrituras/recibos/rollback/contextos/current/revisiones,
31 revisiones adicionales, 15 negociación, 12 capturas, 11 export PANEL y 10 catálogo.
Los 68 opt-in Client son 19 RECORDS, 14 catálogo, 18 preparación y 17 días Attendance.
No se suman dos veces sus casos ordinarios. Hay SQLite real, cierre/reapertura y
recovery de procesos dentro de la suite; no equivale a una validación física de OPFS.
El smoke real comprobó los cinco registros esperados, sin duplicados, desaparición
entre páginas, CREATE perdido, conservación de B y conflicto explícito con C.

Turbopack: el intento anterior terminó al procesar globals.css/PostCSS, al crear un
proceso que necesitaba bind local y recibió EPERM. Un probe posterior listen(0,
127.0.0.1) falla bajo sandbox y pasa con permisos de proceso/red local. Es evidencia
de restricción ambiental, no un error TypeScript/CSS demostrado. Webpack produjo el
build; no se declara Turbopack validado ni equivalencia interna de ambos bundlers.
Los dos no-undef históricos correspondían a Buffer en el diagnóstico OPFS del árbol
anterior; la corrección conserva import explícito node:buffer. No se silenciaron
reglas; las dos bases productivas y estos candidatos pasan lint.

El diagnóstico individual histórico de los 31 casos permanece preservado en el
worktree anterior y en su respaldo (RELEASE_READINESS_20261218.md). No se transfieren
sus 2742 aprobaciones ni sus conclusiones sobre una base antigua al candidato nuevo.
Los fallos nuevos de reconstrucción y los fixtures corregidos se detallan abajo.

Las pruebas se ejecutan sin subir timeouts ni deshabilitar casos. Los fixtures que simulan un Core vigente deben declarar el protocolo de revisiones y el marcador CREATE; no se usan como sustituto de la integración real. Las correcciones de arneses preexistentes se inventariaron aparte del runtime S01–S03.

## Alcance

Sin commit, push, merge remoto, despliegue, acceso a datos productivos ni borrado de almacenamiento local. La reconstrucción no autoriza publicación. Respaldo productivo reciente, canario físico/OPFS y gates de rollout siguen siendo comprobaciones posteriores independientes.

## Publicación controlada: procedimiento preparado, no ejecutado

1. Revisar y fijar versiones inmutables del candidato; todavía no existe commit de
   S01–S03 reconstruido. Conservar bundles, ramas y parches de esta normalización.
   Verificar respaldo PostgreSQL inmediato y restauración de prueba antes de publicar;
   el respaldo de Git no sustituye al de la base de negocio.
2. Registrar los contadores locales pending/failed/conflict por propietario en los
   dispositivos canario. Mantener origen, almacenamiento y nombre publicado
   `opco-client-v10-epoch2.db`; no borrar OPFS, SQLite, outbox ni service worker como
   mecanismo de recuperación. Cerrar escrituras nuevas durante un rollback acordado.
3. Publicar **Core primero**, con el comando webpack efectivo verificado para la fecha
   de publicación. Comprobar ready, auth/CORS y compatibilidad con Client publicado;
   verificar CREATE y replay originales tras una actualización posterior, ausencia de
   duplicados y auditoría única, y rollback de STATE_UPDATE ante fallos.
4. Publicar Client en canario tras confirmar Core. Verificar Retiro de Colaciones,
   dos capturas consecutivas, offline/reconexión, cierre y reapertura con pendientes,
   conflictos explícitos, marcador CREATE, caché y catálogo incremental; PANEL debe
   producir XLSX/PDF con el mismo corte. No ampliar si aumenta la cola de fallos,
   aparecen duplicados, pérdida de pendientes o un catálogo/caché incompleto acreditado.
5. Para revertir, volver **Client primero** a
   `2c6971a8f8712f833fb88cfc4d2e5cf46fe0780e`, conservando almacenamiento y comandos.
   Mantener Core nuevo hasta comprobar recuperación de sus pendientes/recibos. Si
   también hay que volver Core a `748798fb0691428c8fcfb958ae18b24a88e34bbe`, comprobar
   que no quedan Clients nuevos enviando CREATE; esa combinación conserva pendientes
   pero no puede confirmarlos automáticamente. No cambiar claves de idempotencia ni
   borrar filas para forzar reintentos.
6. El rollback de código no restaura un snapshot antiguo de PostgreSQL: eso perdería
   escrituras posteriores y recibos, y podría volver a crear registros. Retener filas,
   claves y recibos; una restauración de base sería recuperación de desastre separada,
   con escrituras detenidas y reconciliación explícita de todos los dispositivos.

Gates operacionales pendientes: respaldo productivo inmediato con restauración
probada, canario en dispositivos/OPFS reales y aprobación de publicación. Las pruebas
Python SQLite y HTTP local no acreditan navegador multi-tab ni un despliegue Railway.

## Corrección de rendimiento preexistente, separada de S01–S03

La preparación current de 217 sujetos hacía 224 transacciones SQLite en la prueba
completa de preparación, pese a recibir sólo tres lotes HTTP. El mismo caso sobre
main intacto tardó 4,920 s, con límite Vitest de 5 s. En el candidato antes de esta
corrección pasó aislado (4,777 s) pero falló en dos suites completas alrededor de
5,06 s; dos casos legacy de 130 sujetos también fallaron en una ronda y pasaron en
las otras. Esos resultados anteriores se conservan; una repetición verde no los borra.

Client ofrece ahora una capacidad opcional de aplicar el lote usando exactamente
`upsertStateUpdateSnapshot`, su transacción y verificaciones existentes. Se mantiene
cada checkpoint durable por sujeto, la notificación en el mismo límite de lote y el
camino individual para Core legacy. Sólo se reutiliza un lote si todo su contenido
está verificado y coincide el número de eventos no nulos. Una excepción SQL o prueba
incompleta vuelve al camino individual; un sujeto fallido permanece fallido y no se
interpreta como null. No hay otra cola, motor, representación SQLite ni migración.

La nueva aserción de rendimiento falló antes con 224 transacciones (sin reducir los
217 sujetos ni retirar aserciones). Después exige menos de 40; la preparación bajó
aproximadamente de 3–4 s a 1,2 s y el caso de dos preparaciones de 4,8–5,1 s a 1,1 s.
Una prueba adicional inyecta un RAISE(ABORT) real de SQLite durante el lote, conserva
verificación individual/null y comprueba reapertura e integridad. Los wrappers de
prewarm propagan la capacidad explícitamente, sin saltar los bindings de revisiones.

Archivos de esta corrección: state-update-current-prewarm.ts, app-view-prewarm.ts,
la capacidad opcional en state-update-offline.ts, el alias al método compartido en
local-db.ts y pruebas state-update-current-batch.sqlite.test.ts. Las otras regiones
de local-db.ts corresponden a S01/S03 y se revisan aparte. No se aumentó ningún timeout.

## Hallazgos adicionales de la integración HTTP real

Se construyó un fixture sintético completo RECORDS (0, 2, 137 y 201 registros, SELECT,
relación ONE/MANY, opciones, cambios de permisos y controles de mutación) sobre
PostgreSQL UTF8 aislado. La primera ejecución opt-in tuvo 26 aprobados y dos fallos
reales de integración del candidato; no se cambiaron esas pruebas para hacerlas pasar.
Se corrigió S03 y la segunda ejecución tuvo **28/28** (19 opt-in y nueve ordinarias).

- Un reintento bajo un wrapper con binding inicial podía terminar en error local de
  revisión y perder el estado HTTP409 original. Ahora conserva ese 409 real si el
  segundo fallo sólo expresa el mismo cambio de revisión; errores nuevos de auth,
  SQL o contenido siguen propagándose por sí mismos.
- Core con manifiesto404 explícito permite hidratar mediante sus lecturas ordinarias,
  sin prueba, sin borrar registros ausentes y sin anunciar total remoto acreditado.
  La preparación de workflow no puede marcar completa esa fuente. No se degrada un
  401/403, una descarga con prueba inválida ni un fallo posterior de un protocolo ya
  reconocido. La falta de métodos del transporte sigue siendo un error controlado.
  Una prueba SQLite adicional conserva C y verifica reapertura después de paginación
  legacy cambiante. CREATE contra Core publicado anterior sigue necesitando el nuevo
  marcador, por lo que se conserva B pendiente en vez de dar un ACK supuesto.

## Opt-in: inventario y límites explícitos

La suite completa omite por defecto 303 casos Core y 100 Client. Se ejecutaron aparte
208 PostgreSQL Core y 68 opt-in Client. Quedan 95 Core y 32 Client sin ejecutar en
esta reconstrucción. No están deshabilitados ni se cuentan como aprobados.
Se construyeron fixtures sintéticos aislados para los grupos directamente afectados;
los restantes requieren escenarios especializados que no venían completos en el
checkout. Esta limitación sigue abierta, sin atribuirla a un bloqueo de permisos.

| Grupo Client | Casos | Resultado / relevancia |
| --- | ---: | --- |
| RECORDS_COVERAGE_HTTP | 19 | Aprobados: recibos, revisiones y caché S01/S03 |
| REVISION_PREPARATION_HTTP | 18 | Aprobados: wrappers compartidos y preparación S03/rendimiento |
| CATALOG_HTTP | 14 | Aprobados: catálogo completo/incremental, invalidación y permisos |
| ATTENDANCE_DAY_HTTP | 17 | Aprobados: 0/1/10/11/30/137 filas, observación opcional, reopen, conflicto y outbox |
| CONSULTATION_HTTP | 20 | Pendientes; media: consultas/PANEL/REPORT; backend export real y suite ordinaria cubiertos |
| REVISION_RECEIPT_HTTP | 6 | Pendientes; media: contratos multirrecurso; preparación y RECORDS reales cubiertos |
| ATTENDANCE_REPETITION_HTTP | 6 | Pendientes; media: versiones históricas específicas; capturas/repetición PostgreSQL y suite ordinaria cubiertas |

Los 95 Core restantes corresponden a Excel round-trip e integer replacement (40),
y paneles diarios, relaciones, orden, fecha/zona, presentación y code-search (55).
Sus módulos no se modificaron; suites ordinarias pasan, y export/capturas/catálogo
productivos sí tienen integración PostgreSQL específica. La omisión permanece como
límite de cobertura para una autorización global de publicación; no se presenta como
un bloqueo de red, permiso ni defecto del producto.

## Mantenimiento de pruebas separado del runtime

Los mocks de Core vigente recibieron protocolo de revisiones y marcador CREATE;
no se rebajaron sus comparaciones ni se borraron casos. La primera ronda completa
sobre la base correcta mostró además un guard de CREATE demasiado amplio durante
la reconstrucción: afectaba lecturas de revisión de enteros. Se restringió al envío,
conservando la revisión explícita; no se calificó ese fallo introducido como previo.
El conjunto focal de 526 casos volvió a pasar antes de las suites completas finales.

Dos fixtures PostgreSQL XLSX omitían la versión que main ya exige para actualizar;
se añadió RECORD_VERSION_HEADER y el updatedAt real. Se hicieron explícitos secretos
sintéticos de autenticación en el arnés local; no se copiaron .env. Los dos escenarios
PANEL usaron esquemas diferentes para evitar la dependencia del orden de sus seeds.
El arnés HTTP current tuvo beforeAll de 10 s agotado en una ronda: se midieron sus
consultas y se agruparon sólo usuarios/membresías/campos del seed con createMany,
conservando todos los datos y pruebas. No se cambió ningún timeout de producto ni
Vitest. El perfil PostgreSQL alternativo valida URL, conexión real, rol, base y puerto;
cleanup sólo se ejecuta después de acreditar el destino.

## Integración multivista y mantenimiento contractual de opt-in

Las primeras ejecuciones multivista tuvieron 18/21 catálogo y 14/24 preparación.
Dos fallos de catálogo y la expectativa genérica de preparación también se
reprodujeron sobre el Client publicado intacto. Git blame atribuye la exclusión de
consultas a 78a55430 y la prueba separada Attendance a 480616c5, previos a S01–S03.
Las expectativas se adaptaron a esos contratos publicados: Attendance usa prueba
propia de personas y marcadores de cada día, mientras PANEL/REPORT/MATRIX no se
acreditan como preparación offline de negocio. Se comprobaron datos, hashes, tráfico,
reapertura, observaciones y todas las fechas; no se volvió a una API antigua para
satisfacer las expectativas obsoletas.

Un fallo sí era nuevo de S03: después de un 409, el reintento de una colección podía
aplicar una revisión nueva dentro de una composición que seguía vinculada a la
anterior. Los wrappers fijan recordsSnapshotRetryLimit=0; el llamador debe reintentar
la preparación completa. El transporte independiente conserva como máximo un retry.
El flag interno no cambia HTTP ni permite elevar el límite. Una composición que ya
reconoció el protocolo tampoco degrada un manifiesto404 a lectura sin binding.
Hay pruebas SQLite nuevas de ambos casos, además del escenario HTTP original sin
modificar; se conserva el contenido anterior ante el 409.

Dos casos con dos preparaciones completas excedieron 5 s (5,99 y 5,78 s) en la
segunda ronda HTTP. La preparación inicial se movió a beforeEach como estado durable
del fixture; la prueba sigue midiendo el segundo refresh y mantiene las mismas
comprobaciones. No se oculta que dos preparaciones HTTP consecutivas costaron más
de 5 s; no se modificó el timeout. El primer intento de una prueba nueva esperaba
el código interno en lugar del error público de cobertura degradada; se corrigió
para exigir tanto RECORDS_COVERAGE_DEGRADED como su reason original, conservando
las aserciones de ninguna lectura sin binding y caché intacta.
Resultados finales: catálogo 21/21, preparación 24/24, días 17/17; los dos primeros
incluyen respectivamente siete y seis casos ordinarios ya contados en la suite.

## Rendimiento R2 y riesgo residual de timeout

La ruta individual legacy releía todas las proyecciones por cada sujeto; el fixture
217 procesaba 47.505 filas de snapshots. Se acotó la lectura de app_metadata por sus
claves canónicas exactas y la variante compatible anterior a la definición, hasta
200 IDs/400 parámetros. Configuraciones desconocidas y conjuntos mayores conservan
el scan anterior. Orden por rowid y validaciones posteriores de ámbito/configuración
siguen vigentes; reconciliación e historial mantienen sus lecturas completas.
La prueba conservó los 217 sujetos, checkpoints, null verificado y reapertura, y
exige menos de 8.680 filas leídas: falló antes de R2 y aprobó después. Los casos
legacy que rondaban 5 s bajaron aproximadamente a 1,2 s en la suite completa.
R2 está en state-update-v10-storage.ts y dos llamadas de local-db.ts.

R1 y R2 están separados de S01–S03 en client-performance-separate.patch dentro del
respaldo privado, comprobado con git apply --reverse --check. No hay commit ni mezcla
irrecuperable de regiones; el parche distingue las regiones compartidas de local-db.

El experimento histórico sobre el candidato anterior tuvo 0/6 fallos aislados y
5/6 bajo typecheck/lint concurrentes (A 3/3; B 2/3), frente a 5 s. Instrumentó miles
de intercambios Python/SQLite: aumento de IPC/SQL bajo contención, sin deadlock ni
cuota CPU inexistente. Es evidencia histórica sobre otra base, no tasa productiva.
Contraprueba sobre el candidato reconstruido y optimizado, conservando 5 s, con
typecheck y lint reales concurrentes (tres rondas, dos casos):

Ronda 1: passed 4623 ms, passed 4219 ms; typecheck/lint exit {'typecheck': 0, 'lint': 0}.
Ronda 2: passed 4980 ms, passed 4183 ms; typecheck/lint exit {'typecheck': 0, 'lint': 0}.
Ronda 3: passed 4896 ms, passed 4032 ms; typecheck/lint exit {'typecheck': 0, 'lint': 0}.
Frecuencia observada actual: 0/6 fallos; los resultados anteriores permanecen conservados. El margen bajo carga puede ser estrecho y no garantiza latencia productiva.
Mayor tiempo observado: 4980 ms frente a 5000 ms. No se declara eliminado el riesgo de timeout por saturación; ejecutar los gates completos sin builds/lint/typecheck simultáneos y medir el canario físico.

Muestra acotada de laboratorio; no se infiere un porcentaje de fallos productivos.

Riesgo operacional: latencia/espera y acumulación temporal de pendientes. Los 5 s de
Vitest no cancelan la aplicación; no demuestran pérdida de datos. Prisma tiene un
límite independiente real: un P2028 previo bajo saturación revirtió la transacción
y aprobó aislado. Reserva/efecto/auditoría/recibo ahora se confirman o revierten juntos;
si la respuesta se pierde tras commit, el mismo comando recupera el recibo. Se
probaron fallos SQL y reopen/outbox; no se demostró pérdida ni duplicación. Conflictos
y recibos no verificables exigen resolución explícita y pueden detener esos registros.
No se garantiza latencia de dispositivos reales ni ausencia absoluta de saturación.

## Compatibilidad comprobada y recomendación

Se compararon todos los 462/483 archivos de código/Prisma/package de las copias
Core/Client publicados con origin/main antes de usarlas como versiones anteriores.
Las siete combinaciones HTTP/PG/SQLite probaron edición B, respuesta perdida y C:

| Combinación | Resultado |
| --- | --- |
| Core nuevo + Client publicado 2c6971a | Flujo normal y replay conservan B; cambio C produce conflicto; un registro por comando |
| Core nuevo + Client nuevo | Mismos resultados; caché y outbox conservados |
| Core publicado 748798f + Client nuevo | Lecturas posibles; CREATE queda failed/pending con CREATE_RECEIPT_UNAVAILABLE, B conservado, una fila A en Core |

La última combinación es segura respecto a la intención local en el escenario
probado, pero **no es continuidad funcional compatible para CREATE**. Obliga al orden
Core primero y Client primero al revertir; no autoriza reintentos con otra clave.

**NO-GO para publicación inmediata.** La normalización y reconstrucción están listas
para revisión, con controles locales aprobados y funcionalidades publicadas preservadas.
Antes de autorizar despliegue faltan respaldo productivo inmediato con restauración
probada, canario de Retiro de Colaciones/capturas/offline/recovery en dispositivos y
OPFS reales, y decisión explícita sobre los 32/95 opt-in restantes. El comando efectivo
Railway debe verificarse otra vez para la fecha de publicación, especialmente tras el
corte 01-01-2027. No son fallos escondidos ni gates declarados realizados. No hubo
commit, push, merge remoto ni despliegue.

Los seis clusters PostgreSQL sintéticos y los cuatro servidores HTTP locales se
detuvieron al terminar; se verificaron sus puertos cerrados. Se retiraron sólo los
JSON temporales con credenciales sintéticas. Los respaldos, ramas, worktrees y bases
locales originales permanecen conservados.
