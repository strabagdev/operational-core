# S07.1 — integración sobre Local-first V2.1 — 22-12-2026

**Conclusión A: integración completa, lista para S07.2. No es GO de publicación.**

Bases verificadas mediante fetch: Client e7804aa01fa1bcdb558aa24f8b59287c3ccabd26 (versión2026.12.22.1), Core4fa0fa578e2844e2988a4ea471d9891991e5279e. main/origin/main0/0 en ambos. Worktrees aislados s071-client-v21-20261222 y s071-core-v21-20261222, rama fix/s071-local-first-v21-20261222 en cada repositorio. Sin commit, push, merge remoto, despliegue ni escritura productiva.

## Recuperación e integración

Se verificó SHA256SUMS completo del respaldo opco-s07-20261221-final y los1745 hashes del archivo reproducible. Se comprobaron además1199 archivos presentes en los worktrees originales Client/Core: cero diferencias. Los originales permanecen congelados.

Se aplicaron diferencias S07 con tres vías sobre origin/main; no se sustituyeron archivos actuales por copias antiguas. Cuatro conflictos Client: tres documentales y los imports de local-db.ts; se conservaron ambas adiciones. Las fuentes nuevas se recuperaron del tar. Tres adiciones Core no estaban en core.diff y se identificaron por inventario contra Git: rutas independent/independent/resolution y editor operation-integrity. Core integrado es idéntico a todas las fuentes Core del congelado S07 antes de añadir esta documentación. Client incorpora S07 y conserva los cambios publicados entre a5f2c97 y e7804aa; la versión visible no se incrementó.

Componentes: operation-integrity genérico STATE/FACT, validación/editor de configuración Core, endpoints propios y capacidades; ledger/recibos/decisiones con auditoría; persistencia y fences SQLite, nuevo discriminador en la misma outbox, recuperación central, sincronización compartida, componente de conflicto existente y adaptadores Attendance/STATE_UPDATE. Ninguna compactación experimental ni Local-first V3 rechazado.

## Validación dirigida

Client406 pruebas aprobadas, cero fallos/omitidas, en15 archivos:264 motor/API/storage/coordinador,29 conservación de lotes/lifecycle/foco,113 admisión V2.1/Retry-After/S01–S03. Incluye SQLite real mediante executor Python. Core32 aprobadas, cero fallos/omitidas:26 integraciones PostgreSQL S07,2 procedencia y4 ruta. Ambos typechecks y diff-check aprobados. Build webpack Core aprobado; copia diagnóstica Client exportada para Chromium. No suites completas ni benchmarks de rendimiento. La copia diagnóstica añade sólo delivery-audit; no altera el candidato.

Banco OPFS/HTTP:500 personas,150 retiros históricos en30 días (5 totales por día), PostgreSQL16 UTF8 local desechable, SQLite real en Chromium, dos perfiles persistentes y una pestaña por perfil. Las pruebas del motor se disparan con el instrumental delivery-audit existente; no se presentan como una campaña completa de clicks de resolución UI ni mediciones de rendimiento.

| Caso | Resultado y evidencia nueva |
|---|---|
| A | PASS OPFS/HTTP/PG: respuesta CREATED descartada después del commit, reenvío misma clave devuelve CREATED propio; un registro y un ledger original. |
| B | PASS dos perfiles offline: A CREATED/B CONFLICT; dos comandos/recibos, una entrega regular, conflicto local persistido. |
| C | PASS orden inverso: se invierte quién obtiene CREATED; la otra intención sigue en conflicto. |
| D | PASS snapshot remoto real aplicado antes del POST de B: no retira ni confirma su outbox; después su recibo propio es CONFLICT. |
| E | PASS cierre completo del contexto Chromium y reapertura offline: fila outbox idéntica, misma clave/payload y estado conflict. |
| F | PASS resolución adicional explícita persistida offline y ACK perdido/reenvío: dos efectos totales, A idéntico y una decisión; DISCARD de otros dos conflictos conserva una entrega y evidencia. |
| G | PASS PostgreSQL: convergencia STATE legítima y FACT genérico/identidad compuesta probados en las26 integraciones; no nueva campaña visual genérica. |
| H | PASS por capas: con conflicto pendiente se sincroniza otra captura elegible y el conflicto permanece;113 pruebas de admisión/recuperación y Retry-After preservadas. La pasada OPFS fue invocada por el instrumental compartido, no es una medición nueva del temporizador automático FACT bajo carga. |

Al terminar la ejecución completa: ambos perfiles outbox0, integrity_check=ok, cero errores JS,150 históricos conservados. Fuente detallada privada: browser-directed-completed.json; la matriz CSV distingue capas.

Incidencias transparentes: primer arranque del harness agotó30s esperando navegación antes de autenticar; se corrigió la espera/selector, sin aumentar timeout ni cambiar aplicación. Por recepción tardía del estado se inició innecesariamente otro recorrido sobre el banco ya utilizado: A llegó a reintentarse y B encontró las dos entregas existentes tras la resolución anterior (esperaba1), por lo que se detuvo. Se conservan tanto ejecución completa aprobada como esta incidencia; no se interpreta como regresión ni se suma como aprobación. Los conflictos adicionales de esa repetición quedan preservados en el laboratorio detenido; el outbox0 informado corresponde al cierre documentado de la ejecución válida. No hubo datos productivos.

## Garantías y decisiones operacionales

Identidad FACT no se deduce por igualdad de persona/fecha/valores. La segunda entrega física deliberada conserva clientRequestId, comando, actor y captura propios. Con ONE_PER_DAY la segunda intención no queda confirmada por el registro ajeno: permanece en conflicto. «Sí, confirmar entrega adicional» crea excepción vinculada, autorizada y auditada, sin cambiar A ni la política global. «No, descartar mi registro» registra una decisión durable sin otra entrega. «Revisar después» conserva el conflicto. No nuevos roles, bandejas ni reglas por nombre de colación.

Se preservan commit durable antes de liberar captura, foco, singleton, atomicidad outbox/registro, snapshots indivisibles, prioridad/equidad y batches SQLite. use-pending-work-lifecycle, sqlite-work-queue y records-sync de V2.1 no recibieron modificaciones S07. Los cambios S07 en local-db/opco-api/state-update-sync se fusionaron sobre las versiones actuales; pruebas dirigidas verifican las garantías compartidas. No se certifica ausencia de regresión de latencia: S07 original mostró regresión online sobre V3 y S07.2 debe medir ahora frente a V2.1.

## Esquema, protocolo y rollback

Sin migraciones SQL/Prisma/SQLite ni cambio OPFS. Se reutilizan ApiIdempotencyKey, JSON/app_metadata y pending_operations con discriminador STATE_UPDATE_INDEPENDENT. operationIntegrity v1 (ausencia=STATE), independentOperation CREATE/UPDATE, recibo propio, resolución CONFIRM_ADDITIONAL/DISCARD, endpoints /workflow/state-update/independent y /resolution, capabilities independentOperations y cabecera compacta independent=1. Semántica FACT no se activó en producción.

FACT requiere Core capaz; ni red/401/403/5xx ni ausencia de recibo autorizan fallback legacy. Configuración/fences conocidos retienen intención. Retorno Core seguro: artefacto protegido S07 del congelado original sobre4fa (pausa FACT, mantiene STATE y S01–S03), no el binario4fa sin guardas. Conservar SQLite/outbox/recibos/ledger y PostgreSQL; nunca reset ni restauración de DB para rollback. La matriz histórica original sigue siendo evidencia de sus binarios, no una matriz nueva V2.1/S07.1.

## Pendientes S07.2 y límites

Medir comparación de rendimiento sobre V2.1 con banco idéntico, foco/primer carácter, online/offline/consecutivas/sync/reconexión. Validar temporización automática FACT conjunta bajo contención y Retry-After real; realizar gates completos y matriz de compatibilidad/PWA/retorno de los artefactos integrados exactos antes de publicar. Confirmar política operativa de activación FACT y retención del ledger. No iniciar automáticamente S07.2; no se autorizó publicación.

Se conserva respaldo reproducible completo de Client/Core, parches incluidos nuevos archivos, manifiesto de hashes, evidencia dirigida seleccionada e instrucciones de restauración. Dependencias, env, DB, perfiles y credenciales no forman parte del respaldo de fuentes.
