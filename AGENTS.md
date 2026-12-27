<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Método de trabajo permanente

Lee [Método de trabajo en OPCO](docs/METODO_DE_TRABAJO.md) al iniciar una tarea. Prioriza que OPCO sea fácil de mantener y modificar en cada tarea, incluidas las pendientes. Reutiliza lo existente y reduce duplicaciones y complejidad dentro del alcance, sin perder funcionalidades productivas ni iniciar refactorizaciones ajenas. Reutiliza evidencia vigente, evita diagnósticos repetidos y resuelve el objetivo en la misma intervención cuando sea posible. Respeta el plazo y los controles obligatorios. No abras frentes adicionales.

# Project

- Nombre: Opco / operational-core.
- Stack: Next.js, TypeScript, Prisma, PostgreSQL.
- Organizations y Contracts viven centralmente en Opco.
- `/api/v1` es la API externa.
- Auth web y auth API externa son mecanismos separados.
- `ExternalApp` identifica una app cliente, no una experiencia ni `AppView`.

# AppViews

- Tipos: `RECORDS`, `WORKFLOW`, `BOARD`, `DASHBOARD`.
- `WORKFLOW` selecciona comportamiento concreto con `config.workflowKey`.
- No crear `AppViewType` específicos como `ATTENDANCE`, `INSPECTION`, etc.
- Los workflows concretos deben resolverse mediante catálogo/registry.

# Entities

- `EntityNature`: `MASTER`, `TRANSACTION`, `REFERENCE`.
- `nature` es metadata semántica; no debe cambiar persistencia genérica ni comportamiento de `RELATION`.
- `RELATION` persiste `targetRecordId` mediante `EntityRelation`.
- UX de relaciones usa `targetRecord.displayName`; no mostrar IDs técnicos como valor normal.
- `displayName` sigue el primary configurado.
- `DATE` es sin timezone.
- `TIME` canónico: `HH:mm`.

# Attendance

- `workflowKey = attendance`.
- Source/target `EntityType` son configurables.
- Roles de fields configurados por IDs.
- `defaultCheckInOptionId` identifica la opción principal de checking.
- Estados de asistencia son las `FieldOption` activas de `statusFieldId`.
- API usa `statusOptionId` + labels; `FieldOption.value` puede ser distinto y es lo persistido.
- Opciones extra permitidas sin cambios de código.
- Una asistencia por Persona+Fecha a nivel de dominio.
- Cambio de status existente devuelve `CONFLICT`; `overwrite` explícito requerido.
- Mantener auditoría.

# Development

- Leer `docs/ARCHITECTURE.md` antes de cambios arquitectónicos.
- Leer `docs/EXTERNAL_API.md` antes de tocar `/api/v1`.
- Leer `docs/HARDENING.md` antes de cambiar offline, sync, resiliencia Prisma, recuperacion de storage, hardening de auth u operational readiness.
- Read `docs/STATE_UPDATE.md` before changing the state-update engine, workflow adapters, idempotency, conflicts, or offline reconciliation.
- Leer `docs/OPERATIONS.md` antes de trabajo productivo de DB, deploy o recovery.
- Mantener docs sincronizados cuando cambie contrato.
- Todo cambio de comportamiento, contrato, arquitectura o flujo operacional debe actualizar su documentacion en el mismo commit. La entrega debe identificar los documentos actualizados. Si no aplica documentacion, debe justificarlo explicitamente. No se considera terminado un cambio con documentacion pendiente.
- No usar Playwright salvo solicitud explícita.
- Preferir verificación productiva read-only.
- Datos temporales de prueba deben identificarse y limpiarse.
- No modificar datos productivos arbitrariamente.
- Nunca hacer restore sobre production desde flujos automaticos o de desarrollo.
- Migraciones productivas usan `prisma migrate deploy`.
- No asumir exito de backup sin verificacion de restore.
- No commit/push salvo solicitud explícita.
- No force push / rebase / squash salvo instrucción explícita.

# Security

Nunca incluir:

- `.env`
- secretos
- tokens
- dumps DB
- logs temporales
- exports productivos
- `node_modules`
- `.next`
- artefactos generados innecesarios

# Required Checks

Antes de terminar cambios relevantes ejecutar:

```bash
npm run lint
npx tsc --noEmit
npm run test
npm run build
git diff --check
```

No inventar comandos alternativos si estos existen en el repo.

# Excel Round-Trip — regla permanente

- Todo Excel exportado exitosamente debe poder reimportarse tras editar campos editables si estructura, versiones y permisos siguen siendo compatibles.
- Leer `docs/PCORE-010-basic-excel-import.md` antes de modificar campos, codecs o flujos Excel.
- Exportación, plantilla, preview y confirmación comparten `src/lib/excel-round-trip.ts`; no crear listas ni excepciones por entidad.
- Todo tipo de campo nuevo y proveedor automático/calculado/solo lectura debe declarar su política explícita y pruebas de round-trip.
- Preservar identidades, versiones, relaciones y valores no editados; ignorar las celdas gestionadas sin reescribirlas.
- Una reimportación idéntica no escribe ni cambia versiones ni genera auditoría. Una edición persiste solo diferencias reales y rechaza concurrencia obsoleta.
- Mantener plantillas existentes, validaciones, permisos y atomicidad; rechazar columnas desconocidas/ambiguas con diagnóstico.
- Mantener pruebas permanentes de estructura, tipos, no-op, deltas y concurrencia; PostgreSQL de prueba debe ser local, desechable y limpiarse.

## Local main synchronization — permanent development rule

- Before starting each development task, inspect all worktrees, local branches, staged/unstaged changes and untracked files. Back up valuable work before moving references or changing a checkout.
- Run `git fetch origin`; compare production (when relevant), `origin/main`, local `main` and the intended task base using exact SHAs and ancestry. A branch named main is not evidence that it is current.
- Synchronize local `main` only when safe: it must not be checked out in another worktree and no pending work may be overwritten. Normal updates must be fast-forward only. If main diverges, stop automatic synchronization, preserve the divergent branch and analyze its work before any explicitly authorized alignment. Never use `reset --hard` or `git clean` to synchronize.
- Keep main tracking `origin/main` and repository-local `pull.ff=only`. Before creating a task branch/worktree, verify identical main/origin-main SHAs and `git rev-list --left-right --count main...origin/main` = `0 0`.
- Start the task in an isolated branch/worktree based on the verified main. Preserve existing worktrees, branches, local pending changes and offline databases. Fetching alone does not update local main or a working tree.


## Cross-version compatibility — permanent architecture requirement

- Design and validate the four combinations of the current and immediately previous published Core and Client. Independent rollout, either rollback, stale PWAs and persisted offline work are mandatory design cases.
- Prefer additive API changes and explicit capability negotiation. A release number, network failure, 401/403 or server error is never evidence of an older protocol. Revalidate capabilities per synchronization run; validate actual response evidence because Core can change during a request.
- Keep migrations readable by the previous version: expand before contract, preserve existing SQLite/OPFS namespaces, outbox formats, identities, frozen commands, receipts and sessions. Never reset storage, discard pending work or regenerate idempotency keys to cross a version boundary.
- Capability fallback must retain integrity. An identity-only CREATE acknowledgement cannot become the original base of a later local edit. Unknown original bases and genuinely ambiguous commands require explicit conflict/recovery; independent verifiable writes must remain usable.
- Before publication execute a real N/N-1 matrix and Core/Client upgrade, rollback, lost-response, pending/offline, restore, mixed-device and concurrency transitions with PostgreSQL and SQLite; use browser OPFS when available and disclose its absence. Preserve raw failures and name all untested limits.
- Document every technically unavoidable incompatibility and a controlled rollback plan. Never silently reduce concurrency protection, receipt evidence or reconciliation coverage. Older binaries cannot be assumed to implement guarantees introduced later.
- Extended compatibility is capability-based. Retain older pending formats and idempotency identity/hash evidence without an automatic age-based purge; do not expire or erase offline intentions. A supported older client/API profile needs evidence from its real binary. Announce removal at least two releases and 90 days in advance, preserve export/recovery paths, and never extend revoked authentication or authorization.
- See docs/VERSION_COMPATIBILITY.md for the supported profiles, evidence levels, rollout/rollback gates and unavoidable limitations. Do not include S04–S06 or independent performance work in this compatibility scope.

## Independent operational intentions — permanent integrity rule

- Equal content never proves the identity of independent intentions. Operational facts retain their original command, author, capture time and own receipt.
- Distinguish configurable STATE convergence from FACT recording; old configurations default to STATE. Never hardcode business labels or entity IDs in the engine.
- Conflict decisions must be explicit, durable, idempotent and auditable. An exception is linked to an owned, centrally received conflict and never overwrites the original business record.
- Reuse shared SQLite, outbox, sync, recovery and conflict surfaces. Do not introduce parallel queues or incident inboxes.
- New guarantees must preserve local interaction after durable commit; no extra remote checks on the normal capture critical path without demonstrated necessity.
- Capability loss retains intentions and decisions. Never retry FACT through a legacy endpoint, regenerate an idempotency key or confirm from another intention's equal snapshot.

## Limpieza y consolidación permanente del entorno

- Mantener únicamente los repositorios oficiales `~/dev2026/opco-client` y `~/dev2026/operational-core`; no crear clones completos por defecto ni carpetas auxiliares permanentes de desarrollo fuera de ellos.
- Antes de desarrollar, aplicar la regla de sincronización segura de main: revisar pendientes y worktrees, actualizar origin/main y partir de su SHA verificado sin sobrescribir trabajo.
- Usar worktrees solo cuando aporten aislamiento necesario y ubicarlos dentro del repositorio correspondiente. Al cerrar la tarea, verificar HEAD, índice, archivos tracked, untracked e ignorados antes de retirarlos mediante Git.
- Preservar desarrollos inconclusos en ramas locales descriptivas `pending/*` o `preserve/*`, manteniendo su base y, cuando sea relevante, las capas staged y unstaged. Verificar recuperación por contenido antes de retirar originales; no publicarlos automáticamente.
- Mantener los directorios principales en main y sin trabajo funcional inconcluso mezclado. Los cambios documentales autorizados pendientes de commit deben declararse expresamente; nunca ocultar pendientes con ignore, skip-worktree o cambios de permisos.
- Reutilizar respaldos existentes. Guardar fuera de los repositorios únicamente material necesario de recuperación en `~/.local/share/opco/backups/` y evidencia útil en `~/.local/share/opco/evidence/`; no crear ZIP, informes o copias completas por rutina.
- Antes de mover o eliminar dependencias, revisar procesos, enlaces directos e indirectos y consumidores externos. Conservar las dependencias necesarias para desarrollar; una compilación regenerable no equivale a un artefacto de rollback protegido.
- Conservar secretos y configuraciones fuera de Git. No borrar ni trasladar automáticamente sesiones, perfiles, SQLite/OPFS, outbox, bases PostgreSQL, respaldos cifrados, claves, trabajos exclusivos ni artefactos de retorno.
- Al cerrar cada intervención, retirar recursos temporales prescindibles, comprobar referencias y enlaces, e informar cualquier excepción conservada y el motivo. La limpieza no autoriza push, despliegues ni cambios productivos.
- Las instalaciones heredadas de dependencias compartidas que impidan retirar un worktree pueden conservarse en `~/.local/share/opco/dependencies/`, con identidad, consumidores y enlaces verificados; retirarlas cuando dejen de tener consumidores. No convertirlas en clones ni crear instalaciones nuevas por rutina.

## Línea Base Operativa 1.0 — evolución sin regresiones

- **Más capacidades, nunca menos.** Preservar la Línea Base Operativa 1.0 y toda capacidad aprobada posteriormente: constituyen un mínimo permanente, no un máximo. Toda reducción, eliminación o incompatibilidad de una capacidad productiva exige autorización expresa y específica del propietario; una simplificación no la autoriza.
- Definir antes de actuar objetivo, alcance cerrado, aceptación, plazo total y condiciones de término. No ampliar el alcance ni reiniciar el contador por hallazgos o instrucciones de ajuste; reservar tiempo de verificación y cierre.
- Reutilizar evidencia vigente aplicable al código, configuración y condiciones exactos; distinguir ejecución nueva, evidencia reutilizada e inspección. Priorizar controles dirigidos y ampliar suites/matrices según riesgo o dependencia técnica. No repetir builds, benchmarks o auditorías por rutina ni debilitar pruebas o aumentar timeouts para obtener aprobación. Los cambios exclusivamente documentales no requieren repetir checks funcionales acreditados.
- Cerrar cuando se cumpla el objetivo, se preserven las capacidades, pasen las validaciones proporcionales, no queden P0/P1 aplicables, se documenten limitaciones aceptadas, se complete la limpieza segura y se verifique la publicación autorizada. No exigir perfección ni iniciar otra iteración automáticamente.
- Clasificar hallazgos independientes en el backlog único de Core: P0 crítica (integridad, seguridad, indisponibilidad general), P1 alta (operación esencial, regresión significativa o sync sin recuperación), P2 media (alternativa segura; diferible sólo con aceptación explícita), P3 mejora; EVOLUCIÓN para capacidades futuras. P0/P1 bloquean la publicación afectada. No rebajar prioridades ni asumir aceptable algo por ser preexistente; proteger datos e informar ante un crítico.
- Antes de programar: comprobar configuración existente → componente reutilizable → simplificación compatible → capacidad genérica. Menos complejidad, duplicación, dependencias y decisiones técnicas para el administrador; ninguna infraestructura adicional sin necesidad operacional concreta.
- Priorizar valor de negocio mediante Entidades + Campos + Relaciones + Reglas + Experiencias + Presentación; preservar offline-first y conectividad limitada. No iniciar espontáneamente perfeccionamientos del motor, diagnósticos preventivos extensos ni refactorizaciones generales.
- Mantener todas las reglas previas de sincronización segura de main, compatibilidad y limpieza. No borrar sesiones, bases, outbox, recibos o conflictos para cerrar una tarea. Las referencias Git no sustituyen respaldos de datos ni habilitan un rollback incompatible.
