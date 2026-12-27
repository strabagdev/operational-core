# Línea Base Operativa 1.0 de OPCO

Establecida el **27-12-2026**, identificador **baseline-1.0**. Resultado: **LÍNEA BASE OPERATIVA 1.0 ESTABLECIDA**. Plataforma operativa para implementar servicios mediante configuración; no exige perfección absoluta ni habilita cambios de reglas de negocio.

## Identidad funcional productiva

| Componente | Commit funcional productivo | Deployment Railway verificado |
| --- | --- | --- |
| Operational Core | `b94ff9ea433cee4fdf50c94904314f1e50fd994e` | `7789ecd1-1d24-451a-98f2-4ab8cfaccae1` — SUCCESS |
| OPCO Client | `9157839fd0a42b7510290373df36c8a43d2165d5` | `a007797a-3cea-47b8-8a38-b099e569660c` — SUCCESS |

Versión visible Client **2026.12.27.1**; API Core `/api/v1`, sin nuevo número visible de release Core. Bundle Client `entry-c8789c00d81d6d18bd6b557064987521.js`, SHA-256 `a713a74103dd37b2236fa83805fd8fa4303f113ddef53f64a5e3d83d00a148d9`. Los dos tags anotados apuntan exactamente a estos commits, no a commits documentales posteriores. Los commits de metodología posteriores en main no cambian el código ni la versión servida.

Producción reconsultada en lectura al establecer este hito: mismos deployments SUCCESS y commits; fetch y main/origin sin divergencia antes de documentar. No se repiten las validaciones funcionales de la publicación recién cerrada. No se modifica ninguna política ni configuración FACT/STATE: disponibilidad del código no equivale a activar FACT universalmente.

## Capacidades que constituyen el mínimo permanente

- Plataforma: autenticación/sesiones, organizaciones y contratos, usuarios/permisos/accesos, entidades, campos, relaciones y catálogos configurables, validaciones/restricciones, registros, importación/exportación y trazabilidad/auditoría en los recorridos implementados. Presentaciones PANEL y REPORT disponibles con sus límites conocidos; no se declara soporte universal para todo renderer.
- Experiencias: configuración funcional genérica sobre el motor compartido STATE_UPDATE y adaptadores existentes; STATE y FACT son comportamientos configurados. Identidad simple y compuesta soportada (incluida Equipo + Fecha + Turno), coincidencias, repeticiones/advertencias, append/update-current y resolución de conflictos según configuración. No se infieren capacidades por el nombre de una experiencia.
- Correcciones del 27-12: obligatoriedad efectiva entidad OR experiencia (el flujo no rebaja a la entidad); predeterminados SELECT editables, persistidos y recuperados, sin marcar checklist conforme automáticamente; corrección explícita y trazable de altas genéricas definitivamente rechazadas dentro del alcance publicado.
- Client: RECORDS y workflows compatibles usan singleton SQLite/OPFS y outbox compartida, persistencia durable, recuperación, reintentos controlados, sincronización automática, idempotencia, permisos/aislamiento y conflictos explícitos. No se promete offline en todo tipo de experiencia: REPORT es consulta y BOARD/DASHBOARD tienen UI de soporte no disponible controlada.
- Continuidad: foco automático y siguiente captura después del commit durable; priorización/equidad SQLite, lecturas por lote y admisión de operaciones nuevas sin backoff ajeno. Los reintentos legítimos y Retry-After se mantienen.
- PWA: actualización conservadora en Inicio seguro, guardas de formulario/RUT parcial/escrituras/sync/pestañas y reevaluación al liberarse SQLite (A01.1). Conservación de sesiones, SQLite, OPFS, outbox, recibos y conflictos. Una pestaña operativa por perfil/origen.

## Garantías preservadas

| Referencia | Garantía y alcance que se conserva |
| --- | --- |
| S01 | Evidencia de CREATE y base original; no convertir una versión remota posterior en base silenciosa de una edición pendiente. |
| S02 | Efecto y recibo atómicos; recuperación segura de idempotencia sin duplicar ni eludir conflictos. |
| S03 | Reconciliación destructiva sólo con cobertura completa y revisión verificadas; nunca borrar pendientes por ausencia en búsquedas, páginas o snapshots incompletos. |
| R1/V3 | Captura continua, foco seguro y guardado durable; conservar límites de latencia medidos, sin prometer una mejora uniforme ni metas no acreditadas. |
| Local-first V2.1 | Priorización, equidad, operaciones SQLite por lote y admisión de nuevas intenciones sin heredar backoff ajeno; preserva reintentos legítimos. |
| S07 / S07.4 | En FACT, identidad/recibo propios, intenciones independientes y conflictos persistentes, resolución explícita durable/idempotente, compatibilidad legacy protegida. No atribuir garantías FACT a una configuración STATE. |
| A01.1 | Reevaluación automática al quedar SQLite disponible sin retirar guardas ni barrera de cierre. |
| Correcciones transversales | Validación heredada, defaults persistidos y recuperación acotada sin nuevas migraciones o protocolos. |

Ningún identificador exige volver a desarrollar ni ejecutar íntegramente sus suites en cada tarea. Todo lo aprobado posteriormente se añade a este mínimo; retirar una capacidad necesita autorización expresa y específica del propietario.

## Evidencia aplicable y límites

Evidencia reutilizada del cierre de las correcciones: 174 pruebas Client y 280 Core aprobadas en su alcance dirigido, PostgreSQL local, SQLite real con reapertura, typecheck, lint, builds y diff-check acreditados. Los **dos fallos de REPORT son adicionales e independientes**, no se ocultan dentro de esos resultados ni se declara suite general sin fallos.

Cierre funcional recién ejecutado antes de este hito: editor en Chromium con obligatoriedad heredada bloqueada y defaults guardados/reabiertos/eliminados; recuperación de alta rechazada en SQLite/OPFS real, corrección offline, cierre/reapertura, reconexión automática y una fila remota. Client anterior/Core nuevo y Client nuevo/Core anterior completaron capturas sintéticas: tres filas por tres capturas del laboratorio y cero pendientes. No equivale a certificar cualquier combinación histórica o a repetir la matriz completa.

Smoke productivo del contrato Pruebas: recuperación de la operación original TEST-CM-001 del 27-12, turno B, con el mismo perfil. Se completaron explícitamente los componentes faltantes, se guardó offline y sincronizó al reconectar: **una fila nueva, un recibo completado y cero pendientes finales**. El total sintético pasó 3→4 y el hash del turno A permaneció `4032b998e39ab51d9d8df3feed480006`. No se creó sustitución del fallo original ni se modificaron otras experiencias.

Core utilizó `next build --webpack`; health y ready HTTP200. Client publicó la versión/bundle indicados, hash de bytes verificado y controlador PWA activo. Estos son resultados del cierre de publicación, no nuevas ejecuciones de esta tarea documental.

## Compatibilidad, recuperación y retorno

Aplicar [compatibilidad](VERSION_COMPATIBILITY.md) y [contrato STATE_UPDATE](STATE_UPDATE.md). Preferir cambios aditivos y negociación de capacidades; red/auth/5xx no prueban protocolo antiguo. La lectura de formatos no acredita todas las garantías de un binario anterior.

Referencias inmediatamente anteriores conservadas: Core `820f2b1d08d4fecbba380b796e8a20dd14512fbc` (deployment `9111f557-9dce-41ef-90f2-e293e79816ba`); Client funcional `57f0ca62428cc576080b6f064154dbe1ce9702c6` (la referencia documental `91e236b` no es otro binario). Un retorno a esas versiones retira las tres correcciones nuevas: no es una recuperación funcional equivalente. Para una regresión, detener el componente afectado y usar sólo un retorno certificado con protecciones S01–S03/S07 aplicables; Client anterior puede requerir reapertura manual. Preservar PostgreSQL, SQLite/OPFS, namespaces, outbox, comandos congelados, claves, recibos y conflictos; no restaurar/sobrescribir la base ni rotar claves para desbloquear.

Respaldo preventivo existente: `~/.local/share/opco/backups/postgres-validation-recovery-20261227/manifest.json`, creado 27-12-2026 20:40:56 UTC; dump custom cifrado de 3.464.910 bytes, SHA-256 `55bf974b2fa14508165499a2b189316332ac7ad38ba0b64734e5a499d3877187`. PG18.7/pg_dump18.6; TLS verify-full, dump, descifrado, catálogo y lectura completa verificados. **No se realizó restauración real**: no prueba replay SQL, roles/propiedad ni RTO. Clave y datos privados permanecen fuera de Git. Los tags sólo respaldan identidad de código, no datos.

## Limitaciones aceptadas y pendientes

- Dos expectativas de texto REPORT preexistentes, aceptadas expresamente como pendientes independientes P2, sin retirar su expectativa ni corregirlas aquí; ver backlog único.
- Restauración real aislada PG18 y estrategia integral de respaldos diferidas por decisión expresa anterior; dump verificado no sustituye esa prueba. No constituyen bloqueo aceptado para este hito.
- Latencias máximas históricas y diferencias online/offline no desaparecen; no se repiten benchmarks ni se prometen umbrales nuevos.
- La recuperación publicada de STATE_UPDATE requiere CREATE local fallido, INVALID_FIELD_VALUE/HTTP400 acreditado, sin efecto/recibo/base remota/conflicto que lo vuelva ambiguo. Archiva la intención rechazada y crea sucesora sólo tras corrección explícita; no generalizar a red, auth, 5xx, UPDATE o resultado incierto. No altera el contrato independiente RECORDS.
- No hay inventario D01 ni requisito de actualizar simultáneamente todos los dispositivos. Mantener los gates legacy S07.4 y una ruta de actualización/resolución; la documentación histórica previa a S07.4 no autoriza degradarlos.
- Sin certificado universal de Safari/native, múltiples pestañas, versiones arbitrariamente antiguas ni todos los intercalados de concurrencia. No se amplían validaciones históricas a recorridos no ejecutados.

## Aceptación y cierre de futuras publicaciones

Objetivo y alcance cerrados, incremento concreto de valor, preservación de capacidades/seguridad/offline, evidencia proporcional vigente y aplicable, ausencia de P0/P1 aplicables sin resolver, limitaciones aceptadas documentadas, retorno compatible y respaldo proporcional cuando corresponda, publicación expresamente autorizada y verificada, limpieza segura. Registrar hallazgos ajenos; no convertir mejoras en bloqueos ni rebajar prioridades. No comenzar otra iteración automáticamente.

## Fuentes y estado documental

Contrato técnico: STATE_UPDATE.md, VERSION_COMPATIBILITY.md, S07_INDEPENDENT_OPERATIONS.md y PUBLICATION_A011_S07_20261225.md. En Client: A011_SQLITE_IDLE_20261225.md, CONTINUOUS_CAPTURE_R1_V3_20261220.md, LOCAL_FIRST_V21_20261222.md y RECORDS_CREATE_RECOVERY.md. Sus notas «local», NO-GO o «sin publicación» describen etapas históricas: la tabla de identidad y el cierre posterior aquí registrados identifican esta línea base; no se reescribe aquella evidencia.

Railway sólo excluye AGENTS.md y docs/METODO_DE_TRABAJO.md de main. Esas políticas se integran en main. Esta ficha, STATUS y el backlog se consolidan en la rama documental `docs/baseline-1.0-20261227`, sin integrarla en main ni abrir PR: la fuente Railway está fijada a main y CI sólo admite pull_request a main o ejecución manual. No se usa [skip ci] como garantía para rutas no excluidas ni se cambia infraestructura. Los tags no cambian main. Consultar el backlog canónico Core; Client sólo mantiene un enlace.

Backlog canónico: https://github.com/strabagdev/operational-core/blob/docs/baseline-1.0-20261227/docs/BACKLOG.md
