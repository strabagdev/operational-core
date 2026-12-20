# Revalidación del cierre S01–S03 — 19-12-2026

**NO-GO inmediato: permanecen los dos bloqueos documentados.** Esta comprobación continúa los candidatos existentes y verifica la vigencia de la evidencia del [informe definitivo](SYNC_CRITICAL_CLOSURE_20261219.md). No repite las suites completas ni atribuye sus resultados anteriores a ejecuciones nuevas.

## Comprobaciones nuevas

- Fetch de origin en ambos repositorios: Core `748798fb0691428c8fcfb958ae18b24a88e34bbe`; Client `2c6971a8f8712f833fb88cfc4d2e5cf46fe0780e`. HEAD/base, main y origin/main idénticos en cada repositorio; diferencia main/origin-main **0/0**. No se movieron ramas ni checkouts.
- Los **615 archivos Client y 538 Core** del respaldo final coinciden byte por byte con los candidatos anteriores a esta actualización documental. No hay archivos fuente adicionales. La evidencia funcional previa se mantiene aplicable al mismo código y lockfiles.
- Inspeccionadas las referencias de todos los worktrees: cuatro directorios existentes por repositorio, con dos worktrees con cambios pendientes en cada uno, preservados. Hay referencias temporales cuyos directorios ya no existen; no se ejecutó prune ni se borraron referencias. Los candidatos persistentes no están afectados.
- El bundle web Client existente coincide con SHA-256 `11fe62f21fbdc1260a6388de14fb78cf54470e0e5acb378f42d8799430c60b73`. Conserva el build `expo export --platform web --clear`; no hay nueva modificación del build ni lógica de aplicación en esta revalidación.
- La fuente del retorno Core permanece en el respaldo privado `closure-validation-20261219/core-protected-return/source.tar.gz`, SHA-256 `3e319320724f080364129dfeda2a4a3d852db5512f4c2a1717159528eaeb9a86`. Se recuperó únicamente ese artefacto en `/tmp/opco-recheck-safe-return-20261219`, sin crear/reconstruir ramas. **Build webpack nuevo: PASS**, Build ID `n5a1cYpe7OFx_Y2Slu7Kl`. Las 129 integraciones PostgreSQL y 46 observaciones de compatibilidad son las anteriores, sobre esa misma fuente verificada; no se volvieron a ejecutar.

## Evidencia retenida, no ejecuciones nuevas

- Suites completas: Core **1.636 PASS**, Client **3.240 PASS**.
- Opt-in relevantes: **298 PostgreSQL Core + 94 Client PASS**; 7 LibreOffice y 6 del Core histórico previo a MULTIPLE permanecen clasificadas, sin presentarlas como aprobadas.
- Chromium/Playwright con SQLite sobre OPFS, service worker, cierre/reapertura, pendientes, Retiro y capturas consecutivas, STATE_UPDATE, pérdida HTTP tras commit, actualización/rollback PWA, clientes mixtos y retorno protegido: **19 observaciones aprobadas**. Se contrastaron identidades, versiones, outbox, recibos y PostgreSQL; los tres conflictos conservaron B y el remoto C.
- Typecheck, lint, builds y diff-check previos aprobados; lint Client mantiene 25 advertencias existentes. No se aumentaron timeouts ni se añadieron optimizaciones.
- 208 vs 131 PostgreSQL: **129 compartidas + 79 antes no repetidas + 2 nuevas = 210 únicas**; todas quedaron cubiertas dentro de las 298 aprobadas.

### Distribuciones de la serie ya ejecutada

30 repeticiones por escenario y condición; 120 resultados. A es `bounds requests…`; B es `repeated partial preparation…`, en `state-update-prewarm-current-investigation.test.ts`.

| Caso / condición | p50 ms | p95 ms | p99 ms | Máximo ms | Fallos |
|---|---:|---:|---:|---:|---:|
| A aislado | 3659 | 3852 | 5379 | 5379 | 1/30 (3,33%) |
| B aislado | 3534 | 3725 | 3837 | 3837 | 0/30 |
| A concurrente | 5116 | 5160 | 5161 | 5161 | 30/30 (100%) |
| B concurrente | 5089 | 5115 | 5194 | 5194 | 30/30 (100%) |

Timeout original 5000 ms; percentiles por rango más próximo. Los fallos están censurados por el deadline y no representan latencias de operaciones terminadas. La instrumentación mostró aproximadamente 4000 consultas SQLite por caso: existe contención del transporte Node/Python y trabajo real de aplicación. No se puede atribuir todo al entorno ni certificar carga masiva equivalente en OPFS con las pruebas funcionales de tres sujetos.

## Railway: lectura actualizada

Se consultó nuevamente el servicio Core y los backups de Postgres, sin valores de variables, datos de negocio ni escrituras:

- Core sigue live, GitHub/main, Railpack V3, sin staged changes; deployment exitoso `03b23a49-efc8-4291-9055-cae496f7cc87` del 16-12-2026.
- Permanece **un backup PostgreSQL**, `ff8c6fcb-43a9-4d56-bd66-99e5fcc492ac`, creado el **12-12-2026 18:32:11 UTC**, 271 MB, expira el **11-01-2027 18:32:11 UTC**. Antigüedad al control de 19-12-2026 16:50 UTC: aproximadamente **6 días y 22 horas**. Sin schedules automáticos configurados. Retención observada aproximada: 30 días.
- Railway permite restaurar a un servicio nuevo del mismo proyecto/entorno, conservando el original; esa operación crea infraestructura y exige deploy de la copia. No se ejecutó bajo la prohibición actual de modificaciones/despliegue. [Restauración oficial](https://docs.railway.com/volumes/backups).
- `railway.json` sigue seleccionando `npm run prisma:generate && npm run build:webpack`. El endpoint de settings no expone el comando resuelto del siguiente job; comprobar Deployment Details antes de promover. La documentación de Railway mantiene el corte de configuración como código del **01-01-2027**: para publicar desde esa fecha será necesario migrar/configurar explícitamente esa estrategia. No se cambió la configuración productiva. [Precedencia y vigencia oficial](https://docs.railway.com/config-as-code).

Los archivos de fuente/bundles Git son respaldo de **código**; no contienen PostgreSQL productivo ni pendientes existentes sólo en OPFS de dispositivos desconectados.

## Bloqueos y procedimiento conservados

1. **Carga:** sigue pendiente cerrar los timeouts reproducibles o acreditar una carga OPFS masiva equivalente sin debilitar pruebas, aumentar deadlines ni introducir las optimizaciones excluidas.
2. **Recuperación productiva:** falta backup inmediatamente previo y simulacro de restauración aislada completado. La capacidad documentada no sustituye esa prueba; no se crearon ni restauraron backups productivos.

El procedimiento definitivo permanece en el informe: fijar artefactos, backup fresco/restauración aislada, Core primero, Client después; si se retorna Core, usar el artefacto protegido S01/S02 sobre la **misma PostgreSQL**, conservar idempotencia/auditoría/recibos y mantener SQLite/OPFS/outbox. Nunca sustituir la base por un snapshot antiguo como rollback ordinario de código ni regenerar claves para eludir conflictos. El binario publicado anterior vulnerable no es el destino de retorno aprobado. La reversión de Client debe conservar S03; la compatibilidad con un PWA anterior no le añade protecciones que no implementa.

**Resultado: NO-GO de publicación inmediata, sin bloqueos nuevos de código detectados en esta revalidación.** No hubo commit, push, merge, limpieza de worktrees, cambios productivos ni despliegue. Únicos archivos de repositorio modificados en esta comprobación: este documento y el enlace de estado en `docs/STATUS.md`, en ambos repositorios. Por ser documentación sobre fuente idéntica ya comprobada, no se repitieron tests de aplicación.
