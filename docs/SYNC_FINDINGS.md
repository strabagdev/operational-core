# Registro de hallazgos de sincronización

## Actualización S07 — etapa 3, 21-12-2026

Implementación independiente con validación funcional local completada en las capas indicadas, **NO-GO de publicación por regresión de rendimiento online R1/V3**. No cambia producción ni cierra el riesgo histórico todavía. [Informe final y trece respuestas](S07_VALIDATION_20261221.md), [arquitectura](S07_INDEPENDENT_OPERATIONS.md). El diagnóstico y las decisiones de etapa 1 que siguen se conservan como historia; «pendiente» en esa sección describe esa etapa.

## S07 — Pérdida de trazabilidad de intenciones independientes

- Prioridad: **ALTA**.
- Estado: **CONFIRMADO, PENDIENTE DE CORRECCIÓN**.
- Alcance: STATE_UPDATE/Attendance ONE_PER_DAY; no se implementa durante etapa 1.
- Evidencia persistente verificada: `/home/dannysilver/.codex/backups/opco-stage1-20261219/S07-review/INFORME.md` y `ENTREGA_DIAGNOSTICO.zip`. Archivo privado completo: `S07-private-evidence.tar.gz`, manifiesto SHA256, permisos 0700/0600. Contiene sesiones sintéticas: no publicar ni incorporar a artefactos productivos.

Dos comandos independientes con contenido igual pueden producir CREATED y UNCHANGED sobre el mismo retiro. Client confirma B con el registro y la hora de A. En un contexto SELECT válido, la reconciliación puede cerrar B sin POST propio, aun recibiendo creationCommand de A. Se comprobó en ambas versiones, con PostgreSQL y SQLite/OPFS reales. La unicidad técnica no prueba dos intenciones preservadas; dos intenciones tampoco prueban dos entregas físicas.

### Relación con S01–S03

| Pregunta | Conclusión sustentada y límite |
|---|---|
| ¿Introducen S07? | No: se reprodujo con Core748798f/Client2c6971a publicados y con candidatos. Equality/UNCHANGED y adopción de hora existen antes de estas correcciones. |
| ¿Aumentan frecuencia? | Sin aumento observado en los escenarios equivalentes: 30/30 pares ONE_PER_DAY por versión tuvieron el mismo resultado. No se midió incidencia operacional real ni se afirma un resultado universal para todo intercalado posible. |
| ¿Amplían escenarios? | No cambia la política de igualdad, los completadores STATE_UPDATE ni la protección de captura; las mismas rutas y configuraciones se reprodujeron en ambas versiones. |
| ¿Dificultan recuperación? | No se observó pérdida adicional de información respecto de producción. S01 mejora la base RECORDS y S02 permite recuperar comandos antes bloqueados; un comando recuperado sigue sujeto a la semántica preexistente UNCHANGED. No se presenta la antigua reserva huérfana como protección legítima de trazabilidad ni se promete que más sincronizaciones exitosas creen un historial de intenciones. |
| ¿Eliminan protecciones anteriores? | No se retiraron guardas de ámbito, intención vigente, versión, captura o conflicto. Las funciones de completado/snapshot y capture-time coinciden con la base publicada, sin el lote de rendimiento. |

La evidencia de esta etapa no repite la auditoría de dos bodegueros. Preserva sus observaciones, limitaciones y controles inválidos; no transfiere pruebas de RECORDS CREATE a Attendance.

### Decisión de riesgo

Mantener producción conserva S07 y también los defectos S01/S02/S03 conocidos. Publicar el candidato reduce estos tres riesgos sin corregir S07. Esto favorece técnicamente entregar las correcciones acotadas, pero **no convierte S07 en aceptable**: su aceptación residual temporal requiere decisión explícita del responsable operacional antes de publicar, o diferir la publicación. No se modificaron políticas de entrega ni se añadieron controles UX.

La corrección de S07 debe ser un lote separado, genérico y compatible N/N-1: conservar identidad y metadatos de cada intención, distinguir replay técnico de otra declaración equivalente y permitir revisión. Ningún ledger puede reconstruir información histórica que nunca llegó a Core o que ya fue sustituida. No se implementa aquí.
