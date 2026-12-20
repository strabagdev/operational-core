# Procedimiento operativo preparado — etapa 1

**No ejecutado. No autoriza publicación, cambios Railway ni lectura/descarga de datos productivos.** Requiere autorización posterior de las acciones enumeradas. El código y los artefactos de retorno se identifican en candidate-freeze.json, fuera de los repositorios.

## Infraestructura observada en lectura

Proyecto Railway `de6601db-ed83-40cd-9901-9d9053604c81`; environment production `99a3a8db-cfcf-4446-9c37-920acf2bf56b`; Postgres `c64c2271-f68d-44e6-b6c1-93a64b19404f`.

- PostgreSQL 18, serverVersionNum 180007; standalone. Imagen `ghcr.io/railwayapp-templates/postgres-ssl:18`.
- Volumen 5 GB; ocupado aproximadamente 273 MB; datos lógicos aproximadamente 50,6 MB. Las cifras no son el tamaño futuro de un dump.
- Un respaldo listado: `ff8c6fcb-43a9-4d56-bd66-99e5fcc492ac`, Pre-Security-Patch Backup; creado 2026-12-12 18:32:11 UTC; 271 MB, 120 MB exclusivos; expiresAt 2027-01-11 18:32:11 UTC. Al control 2026-12-19 21:55:44 UTC: 7 días, 3 h, 23 min de antigüedad.
- El listado acredita que el respaldo existe; el conector no expone un campo explícito de finalización ni prueba de restauración. No se certifica su recuperabilidad.
- Sin schedules; sin PITR; sin cambios staged. La retención aproximada de 30 días es la observada en ese respaldo, no una política permanente configurada por esta etapa.
- Extensiones instaladas: pgcrypto 1.4 y plpgsql 1.0. La imagen de destino debe soportarlas. No instalar extensiones nuevas en producción.
- Hay un proxy TCP público existente; no se necesita crear otro. No se leyeron valores de variables ni credenciales.
- Host local: pg_dump/pg_restore/psql/pg_amcheck 18.6 disponibles. No hay binario servidor PostgreSQL18. Docker Desktop no está integrado con esta distribución WSL; no se creó contenedor ni se cambió esa configuración. Es necesario proveer un ejecutor PG18 realmente aislado antes del drill.

## Método elegido para aislamiento completo

La restauración nativa Railway «Restore into new service» copia volumen y servicio en el **mismo proyecto y environment**, hereda variables/credenciales y se inicia al desplegar. Sin dominio o proxy público no significa aislamiento completo de la red privada productiva. **No aprobar esa copia predeterminada como entorno completamente aislado.** El original queda intacto, pero las propiedades de aislamiento exigidas necesitan otra configuración.

Método propuesto: crear un respaldo lógico fresco y consistente con herramientas PG18 y restaurarlo en un PostgreSQL18 local/ejecutor dedicado con red deshabilitada antes de arrancar, sin servicios de aplicación, credenciales productivas, puertos públicos ni egreso. Esto valida la recuperación del **respaldo lógico**; no se debe afirmar que valida también la restauración del snapshot nativo Railway.

Si se exige verificar específicamente el snapshot nativo, se necesita una autorización distinta para crear su copia Railway y diseñar su aislamiento antes de encenderla. Esa operación no está aprobada por la prohibición actual y no se sustituye silenciosamente por un dump.

## Permisos y condiciones previas

1. Autorizar acceso de lectura a la PostgreSQL productiva para un dump y manifiestos de consistencia; CONNECT, USAGE de esquemas y SELECT de tablas/secuencias. Comprobar privilegios sin cambiar roles productivos.
2. Autorizar un respaldo manual Railway adicional si se desea conservar también snapshot del volumen. Permiso de backups/servicio; no borrar ni restaurar sobre el original. Actualmente hay espacio en el límite de diez respaldos manuales y el tamaño observado está por debajo del límite de 50% del volumen; revalidar antes de crear.
3. Autorizar/proveer PostgreSQL18 en un ejecutor aislado: habilitar Docker WSL o proporcionar otro servidor/VM/contenedor aprobado. No usar el servidor local16 para afirmar una restauración18 verificada.
4. Aprobar almacenamiento cifrado y privado para los datos reales, retención del dump, responsable, ventana, RPO/RTO y presupuesto. Permisos 0700/0600 solos no acreditan cifrado de disco. No usar el repositorio, artefactos publicables o la copia S07 como destino de datos productivos.
5. Bloquear despliegues/migraciones durante el snapshot; no es necesario detener escrituras ordinarias si se usa MVCC correctamente. Acordar la duración máxima de la transacción exportadora para no mantener una transacción ociosa prolongada.
6. Comprobar imagen PG18 fijada por digest y disponibilidad de pgcrypto/plpgsql antes de introducir datos. No reutilizar los secretos de autenticación Core en el entorno de restauración.

## Respaldo fresco, finalización y referencia consistente

Ejecutar sólo tras autorización, desde la fuente Core congelada y sobre el destino privado aprobado:

1. Crear archivos libpq privados fuera del repo: pg_service.conf y pgpass, ambos 0600, con el endpoint existente, rol, DB y TLS verificados. Usar `PGSERVICEFILE`/`PGPASSFILE`; no imprimir URL con password ni ponerla en argv. `SOURCE_CONN='service=opco_stage1_source'` es un identificador sin secreto.
2. Abrir psql18 con `SOURCE_CONN`, ejecutar `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();` y mantener esa conexión abierta. Capturar su ID en el expediente privado; no hacer COMMIT hasta terminar dump y manifiestos.
3. En esa misma transacción, guardar un manifiesto de todos los esquemas/tablas/secuencias, migraciones, constraints e índices, y conteos de **todas** las tablas public. Incluir especialmente ApiIdempotencyKey, AuditEvent/AuditChange, EntityRecord/Value/Relation y tablas de auth/workflows. No exportar filas al informe. Usar identificadores SQL correctamente citados, no interpolar nombres sin quote_ident/format(%I).
4. Ejecutar pg_dump18 `--format=custom --snapshot=<ID>` con la conexión de servicio. Puede usarse `scripts/db-backup.sh --output-dir <destino>` mediante su `PG_DUMP_BIN` apuntando a un wrapper operativo privado que añade `--snapshot="$OPCO_SNAPSHOT_ID"` al pg_dump18 real. El wrapper no cambia el repo; `--version` debe conservar su respuesta18. La alternativa directa debe conservar las mismas verificaciones del script.
5. El script ya comprueba versión18 de pg_dump/pg_restore, salida0, archivo no vacío, `pg_restore --list`, renombrado final después de éxito y checksum SHA256. Registrar hora UTC inicio/fin, snapshot, versión, tamaño, hash y ruta privada. Un .tmp o un archivo sólo listado no prueba finalización.
6. Cuando dump y manifiestos hayan finalizado correctamente, cerrar la transacción exportadora con COMMIT. Si falla cualquier paso, cerrar/rollback y no promover el archivo parcial.
7. Si se autorizó también backup Railway: disparar un único backup manual del servicio indicado; registrar su ID y comprobar finalización en Backups/API, tamaño/fecha/expiry y ausencia de fallos. No llamarlo restaurado por aparecer en el listado. No cambiar schedules permanentes.

El checksum y la lectura de TOC detectan problemas de archivo/transporte; no reemplazan restaurar. Los conteos deben proceder de la misma instantánea exportada, no de una producción que ya siguió cambiando.

## Restauración completamente aislada

Preparar un contenedor/VM PG18 dedicado **vacío**, con almacenamiento aprobado. En Docker, el patrón es imagen fijada por digest, `--network=none`, sin `-p`, volumen exclusivo de esta restauración y directorio de socket/tmp separado. Configurar explícitamente PGDATA y DB local `opco_stage1_restore`. No heredar las variables Railway. El modo trust sólo puede limitarse a la instancia sin red; no usarlo en un servicio accesible.

Montar el dump y los scripts Core de forma read-only. Ejecutar exclusivamente contra el socket/DB local:

```text
ALLOW_DB_RESTORE=true
OPCO_ENV=staging
CONFIRM_RESTORE_TARGET=staging
DATABASE_URL=<conexión local al socket y DB opco_stage1_restore, nunca URL productiva>
PATH=<herramientas PG18>:$PATH
scripts/db-restore.sh <dump aprobado>
```

El script exige ambiente staging/development y confirmación exacta; utiliza `--exit-on-error --single-transaction`. Su `--clean --if-exists` sólo es admisible sobre esta DB nueva y verificada. Usa `--no-owner --no-privileges`: los owners/ACL se validan contra el manifiesto original, pero no se afirma una réplica de autenticación/roles de producción. El archivo original conserva esos metadatos.

Antes de ejecutar, comprobar en el runtime (no sólo en una etiqueta de ambiente): host/socket, nombre DB, rol, namespace/contenedor, ausencia de puertos y de ruta de egreso, y que el directorio/volumen destino pertenece a este drill. Rechazar un destino existente o cualquier referencia a production, postgres.railway.internal, web.opco.cl, el proxy productivo o su volumen.

## Validación de la copia

- Restore finalizado con salida0, sin errores omitidos. Guardar tamaños/checksums y RTO medido; no prometerlo antes de medir.
- Ejecutar `scripts/db-verify-restore.sh` sólo contra la copia. Sus seis tablas y SELECT1 son un mínimo, no la validación completa.
- Comparar esquemas, tablas, extensiones, tipos y migraciones con el manifiesto, descontando explícitamente ownership/ACL que no se aplican al destino aislado.
- Comparar conteos de todas las tablas con la misma instantánea del dump. Cero faltantes, errores FK/CHECK/UNIQUE o índices inválidos. Constraints previamente NOT VALID deben identificarse y no ocultarse como éxito.
- Ejecutar pg_amcheck18 sobre la copia; cualquier extensión necesaria se instala sólo en ella. Verificar secuencias respecto de los máximos restaurados: no exigir que coincidan con una fuente cuyas secuencias siguieron avanzando fuera de MVCC.
- Contrastar referencias críticas: toda relación apunta a registros existentes, idempotencia completada conserva sus recibos y referencias, y las reservas históricas ambiguas se clasifican sin borrarlas ni «repararlas» automáticamente. No convertir un defecto preexistente del dataset en fallo nuevo de restauración; conservar el diagnóstico.
- Si se arranca Core de validación, utilizar un runtime dentro del mismo namespace sin egreso, conexión sólo a la copia y secretos nuevos. No arrancar workers, cron, webhooks ni Client contra producción. Health/ready pueden probarse allí; no usar credenciales reales de usuarios para pruebas.
- Comprobar con inspección de red y configuración que no hay dominios/proxies, ruta a producción ni aplicación productiva conectada al destino. En contenedor network=none, la ausencia de red debe estar comprobada antes de arrancar DB/Core, no añadida después.

## Retiro controlado

Registrar IDs de contenedor/VM/volumen y ruta aprobada antes de crearlos. Al cerrar el drill: detener únicamente esos recursos, verificar que sus IDs no corresponden a producción, retirar la copia de datos según la política aprobada y mantener dump cifrado, hash y acta de verificación. No usar un prune global, no borrar el backup original, no modificar el volumen Railway ni eliminar respaldos anteriores. La eliminación de una eventual copia Railway necesitaría confirmación por ID específico.

## Costos y límites

La copia Railway nativa y su volumen se facturan adicionalmente; por eso se propone una restauración local/ejecutor dedicado en esta etapa. El dump por proxy puede generar egreso, más almacenamiento y cómputo del ejecutor. Tarifas documentadas consultadas: volúmenes/backups exclusivos USD0,15/GB-mes; RAM USD10/GB-mes; CPU USD20/vCPU-mes; egreso USD0,05/GB. No es una cotización ni incluye mínimos/plan/impuestos. Medir tamaño exclusivo, duración y uso antes de estimar; pedir presupuesto aprobado antes de provisionar recursos. No se incurrió en esos costos durante esta preparación.

Fuentes: [restauración y límites](https://docs.railway.com/volumes/backups), [tarifas](https://docs.railway.com/pricing/plans). La retención automática permanente se trata en otra tarea.

## Publicación — sólo con autorización posterior independiente

1. Aceptación operacional explícita y temporal de S07 y de la lentitud preexistente de preparación grande, o diferir. No hay aceptación implícita en el GO técnico.
2. Autorización del respaldo/drill anteriores, ejecución y acta satisfactoria. Verificar frescura/RPO inmediatamente antes de promover; si dejó de ser suficiente, obtener un nuevo respaldo consistente y no atribuirle un restore que no se ejecutó.
3. Autorizar promoción Git y despliegue del árbol congelado. Sólo entonces asignar commit/release reales; comprobar equivalencia del código con el manifiesto. Esta etapa no ejecuta commit/push/merge/deploy.
4. Core primero. Antes del job, confirmar en Deployment Details el origen efectivo de `npm run prisma:generate && npm run build:webpack`. railway.json y el script seleccionan webpack; dashboard no refleja el override de archivo. Desde 2027-01-01 esa configuración de archivo deja de ser válida: configurar/migrar explícitamente y autorizar ese cambio antes de desplegar. No modificarlo en silencio.
5. Verificar health/ready, compatibilidad con Client anterior, un CREATE/replay controlado, conflictos y ausencia de nuevas reservas huérfanas; no usar datos de personas reales ni limpiar claves para hacer pasar un smoke.
6. Publicar Client; conservar origen, namespaces SQLite/OPFS y outbox. Verificar versión real del bundle y actualización del service worker con pendientes, sin reset de caché de datos. No publicar los builds de diagnóstico.
7. Verificaciones funcionales controladas de RECORDS/STATE_UPDATE/Retiro, recepción de ACK, pendientes, reconexión y conflictos. Todo dato sintético productivo debe ser autorizado y trazable; no se ejecutó aquí.
8. Monitorear errores, pendientes, reservas, latencia y volumen de conflictos contra la línea base. Si hay pérdida, sobrescritura o nueva reserva huérfana, contener rollout y activar el retorno protegido; no resolver divergencias destruyendo datos locales.

## Rollback protegido

Core: archivo fuente protegido `3e319320724f080364129dfeda2a4a3d852db5512f4c2a1717159528eaeb9a86`, base748798f, Build ID verificado `n5a1cYpe7OFx_Y2Slu7Kl`; conserva S01/S02 y esquema idéntico. Sus 129 PG y 46 observaciones de matriz se reutilizan porque 472 archivos ejecutables/config coinciden. No es el binario productivo vulnerable.

Client: conservar el artefacto verificado de esta etapa sin R1 y S03 intacto; el manifiesto externo identifica fuente y bundle exactos. Es destino de recuperación/reentrega del shell/build bueno, no una promesa de que revertir S03 sea seguro. **No existe un Client publicado anterior que conserve S03**; volver a ese binario no es el rollback protegido aprobado. Si una regresión funcional del Client requiere otra implementación, contener despliegue y reparar sobre el núcleo protegido; no afirmar que un rollback a la versión vulnerable conserva garantías que no implementa.

En cualquier retorno: misma PostgreSQL, mismos secretos/sesiones salvo revocaciones legítimas, mismas claves y recibos, mismo origen PWA/OPFS/SQLite/outbox. No ejecutar restore de snapshot antiguo como rollback de código, ni borrar pendientes, migrar hacia atrás o regenerar clientRequestId. Clientes antiguos y nuevos pueden coexistir con Core protegido según la matriz validada; los antiguos conservan sus limitaciones S03/S07. Registrar versiones efectivas y repetir health/ready y smoke después del retorno.

Las sondas de esta auditoría dieron 200 health/ready por el dominio Railway. web.opco.cl devolvió 403 Cloudflare1010 al cliente de sondeo; no se atribuye al Core ni se oculta. El preflight debe verificar el host API público desde un navegador/origen autorizado, sin modificar reglas Cloudflare como parte implícita de esta etapa.
