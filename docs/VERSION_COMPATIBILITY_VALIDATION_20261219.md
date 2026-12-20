> Estado posterior: este informe es la ejecución anterior. El [cierre definitivo](SYNC_CRITICAL_CLOSURE_20261219.md) incorpora OPFS real, 298/94 opt-in, retorno protegido, estrés y respaldo productivo; prevalece sobre sus pendientes históricos.

# Compatibilidad bidireccional y rollback seguro — 19-12-2026

## Resultado y alcance

Se eliminó el bloqueo general de CREATE contra Core anterior. Una alta nueva o su
replay sin edición local posterior pueden confirmarse por evidencia de identidad.
Una edición offline anterior al primer envío también puede confirmarse, congelando
el cuerpo que realmente se despacha. Una edición posterior a un CREATE incierto sin
versión original se conserva como conflicto explícito, sin adoptar C como base.

Continúa en fix/sync-critical-rebuilt-20261218 en ambos repositorios. S01–S03 se
conservan; no se portaron S04–S06. R1/R2 se retiraron mediante la inversa del parche
independiente verificado y se conservan en los respaldos. Los cuatro archivos de
rendimiento (current-prewarm, v10-storage, app-view-prewarm, state-update-offline)
son idénticos a origin/main. Las regiones S01/S03 de local-db siguen presentes.
No hubo commit, push, merge, despliegue ni acceso a datos productivos.

Versiones anteriores reales: Core 748798fb0691428c8fcfb958ae18b24a88e34bbe y Client
2c6971a8f8712f833fb88cfc4d2e5cf46fe0780e. Se volvieron a comparar 462/483 archivos
src/Prisma/package con origin/main: idénticos. Los candidatos son esas bases más sus
cambios sin commit, identificados por los parches/archivos SHA256 del respaldo final.
No se confunde HEAD (todavía la base) con un commit publicado de estos cambios.

## Causa exacta

1. opco-api rechazaba toda respuesta CREATE sin createReceiptVersion=1 con
   CREATE_RECEIPT_UNAVAILABLE. El Core publicado devuelve 201 para creación o 200
   para replay idempotente, con una lectura posterior del registro y sin marcador.
2. Quitar sólo ese rechazo reintroduciría S01: completePendingOperation interpretaba
   ese updatedAt actual como la versión original A y podía usar C como base de B.
3. El Core S01 rechazaba claves históricas sin responseBody original incluso después
   de una actualización. Su mapping requestHash/recordId puede probar identidad,
   pero no puede inventar el updatedAt original que nunca se guardó.
4. El guard CREATE_COMMAND_UNAVAILABLE no es una dependencia de versión: si una
   operación ya intentada no conserva su cuerpo original congelado, no se sabe qué
   payload recibió el Core. Se mantiene para esos casos genuinamente ambiguos.
5. S02 no cambió el formato de comandos/recibos STATE_UPDATE; protege atomicidad que
   no puede atribuirse retrospectivamente al Core anterior. S03 requiere cobertura
   real antes de borrar caché; negociar capacidades no sustituye esa prueba.

## Solución implementada

GET autenticado /api/v1/contracts/:contractId/sync-capabilities, no-store y scoped,
publica garantías independientes. Client lo consulta una vez por contrato/entidad
por pasada de ambos motores y lo vuelve a consultar en pasadas posteriores. Sólo
404 más una definición de entidad obtenida con autorización permite el perfil
legacy. 401/403, red, 5xx y documentos incompatibles no lo activan. No se usa una
versión de release ni una promesa persistida como sustituto de capacidades.

POST ofrece createEvidenceAcceptance:[original-v1,identity-v1], miembro aditivo que
Core publicado ignora y que no integra el hash idempotente. Valores y clave congelada
no cambian. El Client valida la evidencia de la respuesta real porque Core puede
cambiar después de negociar:

- Marcador original válido: mantiene íntegramente el recibo/base A de S01.
- POST legacy 200/201 válido: confirma aceptación e identidad, sin afirmar una base
  original. Sin intención local posterior se confirma CREATE y se muestra el estado
  remoto actual. Si B llegó después, sólo se vincula serverId; B queda UPDATE/conflict
  con remote_updated_at=NULL, C en conflict_remote_* y CREATE_BASE_UNAVAILABLE.
- Core nuevo devuelve createEvidence identity-only para claves null-receipt sólo si
  el Client lo ofreció, el requestHash coincide y existe el recordId asociado. No
  actualiza esa clave ni fabrica recibo. Clientes antiguos conservan el rechazo
  seguro para esas claves porque no saben interpretar la distinción.
- Payload diferente, reserva huérfana, identidad ausente, recibo moderno dañado o
  evidencia contradictoria siguen retenidos. No se cambia una clave para forzar paso.

PATCH conserva expectedUpdatedAt y su recibo idempotente original. STATE_UPDATE usa
su outbox, resolución y ACK existentes; Core nuevo conserva S02 y Core anterior no
se anuncia falsamente atómico. Reconciliación S03 sigue validando páginas, contenido,
revisiones, alcance y manifiesto terminal de forma independiente. El Core anterior
publicado sí soporta ese protocolo de lectura; su falta de recibo CREATE no impide
usar una cobertura S03 realmente probada.

## Matriz antes y después

| Core / Client | Antes de esta fase | Después y garantías reales |
| --- | --- | --- |
| Anterior / anterior | Altas/ediciones ordinarias; defecto S01 en replay concurrente | Binarios inmutables sin corregir: el escenario adversarial sobrescribe C con B; NO se acredita integridad S01 |
| Nuevo / anterior | Recibos originales nuevos compatibles; claves antiguas sin recibo retenidas | Se mantiene; nuevos comandos con A original, CAS y S02; claves históricas necesitan Client que negocie identidad o recuperación explícita |
| Nuevo / nuevo | Garantías S01–S03; bloqueo de claves antiguas sin recibo | Garantías completas para comandos modernos y recuperación de identidad legacy cuando verificable |
| Anterior / nuevo | Todo CREATE se detenía por falta de marcador | CREATE nuevo, edición previa al primer envío y replay sin B confirman; PATCH versionado y STATE_UPDATE operan; B posterior incierto queda conflicto sin perderse |

No son equivalentes confirmación de CREATE e inferencia automática de la base de una
edición posterior. En Core anterior, aunque los valores devueltos sean A, no puede
excluirse un historial A→C→A sin el recibo original. Ese caso exige elección explícita;
no es una razón para detener otras altas independientes.

## Transiciones ejecutadas con PostgreSQL y SQLite reales

La matriz final produjo 54 observaciones asertadas, incluyendo estados posteriores
a resolución y a rollback, no 54 escenarios independientes. Se ejecutaron los dos
Next de producción y módulos reales de ambos Clients, con el mismo SQLite al cambiar
versión. El adaptador de prueba sustituye sólo Expo SQLite por SQLite-file/Python y
transpila los módulos TS; no equivale a ejecutar una PWA física ni su UI completa.

| Caso solicitado | Evidencia ejecutada |
| --- | --- |
| A Core anterior→nuevo | CREATE confirmado pese a respuesta perdida; clave legacy recuperada por identidad |
| B Client anterior→nuevo | Mismo archivo/outbox, replay exacto y confirmación |
| C Core nuevo→anterior | Respuesta perdida moderna recuperada por identidad sin nueva fila |
| D Client nuevo→anterior | Pendiente previo al envío abre y sincroniza con Core nuevo |
| E Rollback con pendientes | B queda conflicto; Client anterior lo conserva y no lo reenvía automáticamente |
| F Rollback tras respuesta perdida | Una fila y misma clave; replay sin edición confirma |
| G Desconexión prolongada | Antigüedad sintética de siete días en storage/clave y reapertura fría; no siete días de reloj real ni expiración física de cookie |
| H Restauración nueva | Pendientes/conflictos preservados; resolución explícita y UPDATE posterior sin duplicación |
| I Dos dispositivos/versiones | Dos SQLite independientes, Clients y Core distintos; C remoto permanece y B obtiene conflicto |
| J Concurrencia durante transición | C no se adopta como base de B; rama moderna comprueba updatedAt original exacto; legacy conserva base null |
| Caché entre versiones | S03 elimina sólo synced ausente con cobertura verificada; pendiente queda idéntico byte a byte tras cambiar Core y Client |

Además: las cuatro combinaciones ejecutaron POST nuevo, replay perdido sin B,
replay perdido con B, concurrencia C y edición offline previa al primer envío.
Attendance/MULTIPLE y STATE_UPDATE se probaron en las cuatro combinaciones: diez
escenarios con pérdida de respuesta/reopen, incluidos downgrade y upgrade cruzados.
Attendance conservó dos capturas intencionales distintas y exactamente dos filas;
STATE_UPDATE una fila por comando lógico, sin outbox restante. La fixture sintética
Retiro de Colaciones usa el adaptador Attendance/MULTIPLE y relación de servicio;
no se accedió a la configuración ni a datos reales de un contrato productivo.
Las lecturas de control incluyen PRAGMA integrity_check; comandos/filas pendientes
se compararon byte a byte antes/después de reabrir con otra versión.

## Persistencia, sesiones y migraciones

No se cambia Prisma, esquema SQLite, nombre opco-client-v10-epoch2.db, epoch,
singleton, migraciones, OPFS, cookie HttpOnly, SecureStore ni service worker. No se
abre ni se resetea una base local de usuario. Conflictos nuevos usan columnas y
formato UPDATE existentes; Client publicado los lee y los conserva. Se mantuvieron
identidades local/remota, claves, sentCreateCommand y payloads; las claves legacy
se inspeccionan sin modificar su recibo. Package/lock y schema.prisma son idénticos
a main. Tokens emitidos antes del cambio sirven después contra el otro Core en la
matriz. Las suites de generación/refresh/aislamiento de sesión siguen aprobadas;
no se afirma una prueba física de SecureStore o cookie expirada siete días después.

La política permanente exige expand/contract y lectores N/N-1, sin contracción ni
borrado de formatos pendientes. Se añadió en ambos AGENTS.md y VERSION_COMPATIBILITY,
con política extendida basada en capacidades, sin TTL de intenciones offline,
aviso de retirada mínimo de dos releases/90 días y sin extender permisos revocados.

## Resultados de validación

| Control | Core | Client |
| --- | --- | --- |
| Suite completa actual | 1636 aprobadas, 0 fallos, 305 opt-in omitidas por defecto | 3240 aprobadas, 0 fallos, 100 opt-in omitidas por defecto |
| PostgreSQL adicional actual | 131 aprobadas en diez suites, incluidas claves legacy reales/orfandad y S01/S02 | Matriz HTTP/PG/SQLite: 54 observaciones asertadas |
| Typecheck | Aprobado | Aprobado |
| Lint | Aprobado | Aprobado; 0 errores, advertencias previas documentadas |
| Build producción | webpack aprobado | Expo Web aprobado |
| git diff --check | Aprobado | Aprobado |

No se suman las 54 observaciones a las pruebas Vitest como si fueran casos iguales.
Las omisiones default no son aprobaciones: esta fase ejecutó 131 de 305 opt-in Core
(174 no ejecutadas aquí) y no repitió los 100 opt-in Client históricos; la matriz
nueva ejecutable cubre las combinaciones y transiciones descritas. La fase anterior
había ejecutado 208 Core/68 Client; no se transfieren esos números como validación de
este árbol cambiado. Los módulos no modificados conservan su cobertura ordinaria.

Primera suite Client de esta fase: 3230 aprobadas/9 fallos. Siete transportes ficticios
no reconocían el GET nuevo; dos ACK omitían displayName requerido. Se añadieron rutas
sintéticas de capacidades y DTO válidos, manteniendo comparaciones de payload,
autorización, sesión, claves, rollback y recibos. El cambio aditivo del cuerpo POST
se exige explícitamente en wire; su comando congelado conserva los mismos valores.
Primera lint tuvo dos no-undef de los arneses (__dirname); se corrigieron sin reglas
silenciadas. Se retiraron también dos advertencias nuevas del script, sin alterar
checks. El lint anterior al trabajo ya contenía 25 advertencias.

La primera matriz aprobó sus observaciones funcionales, pero su cleanup falló por
FK de relaciones; se conservó esa ejecución roja. Se corrigió sólo el orden de
limpieza del fixture propio. La matriz final acredita también limpieza exitosa y
esquema sintético sin registros de negocio restantes. No se subieron timeouts,
redujeron sujetos, deshabilitaron casos ni restauraron optimizaciones excluidas.

## Límites y recomendación

**NO-GO para declarar rollback bidireccional incondicional o publicar de inmediato.**
La dependencia general Client nuevo→Core nuevo está resuelta para las operaciones
verificables. Quedan límites explícitos: base A no recuperable de ciertos comandos
legacy, orfandad S02 anterior, binarios antiguos vulnerables y OPFS físico sin probar.
No hay navegador instalado ni herramienta de navegador en esta sesión; no se usó
Playwright. Reapertura SQLite real no se presenta como prueba OPFS/PWA.

Un rollback de Core a 748798f mientras una PWA antigua pueda reenviar un CREATE
incierto con B vuelve a exponer el defecto original, demostrado por la matriz. Para
rollbacks con esas PWAs, el artefacto mínimo seguro de Core debe conservar S01/S02;
la versión histórica vulnerable no puede considerarse un rollback autorizado por
esta validación. La negociación del Client nuevo no puede parchear un ejecutable
antiguo que no está corriendo. No se requiere intervención para todas las altas:
sólo para comandos sin evidencia/base suficiente o formatos no reconocidos.

Antes de publicar: respaldo PostgreSQL inmediato con restauración probada, canario
real de PWA/OPFS/sesión y Retiro de Colaciones, y decisión explícita sobre omisiones.
Procedimiento definitivo y gates: VERSION_COMPATIBILITY.md, sección Controlled
rollback. Conservar Core seguro para PWAs antiguas, almacenamiento/outbox intactos,
restaurar código sin restaurar snapshots antiguos de negocio y resolver B sólo por
el flujo explícito. No hay garantía general para retroceder ambos binarios a los
vulnerables; esa incompatibilidad técnicamente inevitable queda registrada.

## Documentos actualizados y respaldos

En ambos candidatos: AGENTS.md, docs/STATUS.md, docs/STATE_UPDATE.md,
docs/VERSION_COMPATIBILITY.md, este informe y el aviso histórico en
docs/SYNC_CRITICAL_REBUILT_20261218.md. Core añade además el contrato en
docs/EXTERNAL_API.md y la norma en docs/ARCHITECTURE.md.

Respaldo previo a esta fase: /home/dannysilver/.codex/backups/opco-normalization-20261218-3d2ca6a7/before-bidirectional-20261219.
El cierre se conserva por separado en after-bidirectional-20261219, con tar/patches
y hashes verificables, sin .env, secretos, bases, logs ni builds. Ningún respaldo,
rama o worktree anterior se elimina.
