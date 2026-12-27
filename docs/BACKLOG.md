# Backlog único de OPCO

Fuente compartida de pendientes, establecida 27-12-2026 con baseline-1.0. Este registro reemplaza listas paralelas como fuente de estado actual; los informes históricos permanecen como evidencia. Client enlaza aquí, sin copiar elementos. No se implementa ningún pendiente en esta intervención.

## Clasificación

**P0 crítica:** pérdida/corrupción, duplicación técnica con impacto, sobrescritura silenciosa incorrecta, acceso indebido/exposición, indisponibilidad general o riesgo grave de integridad. Atención inmediata y bloqueo de la publicación afectada.

**P1 alta:** operación esencial imposible, regresión significativa/pérdida de capacidad, sync sin recuperación segura o incompatibilidad grave. Bloquea la publicación afectada.

**P2 media:** limitación localizada/rendimiento tolerable con alternativa segura; diferir exige aceptación explícita del riesgo. **P3 mejora:** presentación, comodidad, optimización o refactor no indispensable, no bloqueante por sí sola. **EVOLUCIÓN:** nueva capacidad planificada aparte. No rebajar prioridad para aprobar ni considerar aceptable automáticamente un defecto preexistente.

## Incidencias y limitaciones acreditadas

| ID | Descripción / evidencia | Prioridad | Impacto y alternativa | Estado |
| --- | --- | --- | --- | --- |
| REPORT-01 | `renders REPORT table configuration`, app-view-form.test.tsx, espera texto antiguo «Presentación de valores SELECT»; UI dice «Presentación de valores de lista de opciones». Reproducido en base previa a las tres correcciones. | P2 | Expectativa de texto falla; no demuestra fallo de consulta/exportación. Conservar pruebas y usar capacidades existentes. | Pendiente independiente; riesgo aceptado expresamente 27-12-2026. |
| REPORT-02 | `renders REPORT matrix configuration`, mismo archivo y discrepancia textual, independiente de validación/defaults/recuperación. | P2 | Fallo de prueba localizado; no se certifica suite general verde. Sin cambio funcional ni relajación de prueba aquí. | Pendiente independiente; aceptación expresa 27-12-2026. |
| RECOVERY-01 | Corrección de STATE_UPDATE acotada a alta definitivamente rechazada INVALID_FIELD_VALUE/400 sin evidencia de aceptación; resultados inciertos y UPDATE permanecen protegidos. STATE_UPDATE.md. | P2 (límite de alcance, no nuevo defecto) | Casos ambiguos requieren recuperación/conflicto explícito y revisión; no rotar claves ni borrar pendientes. No se promete autocorrección universal. | Límite documentado de la línea base; ampliar sólo por encargo. |
| PERF-01 | Cola de latencias online/consecutivas y diferencias ACK/interacción registradas en R1/V3 y Local-first V2.1. | P2 | Demoras localizadas; captura durable y progreso de sync conservados. Sin garantía aspiracional universal de150/200ms. | Limitación histórica aceptada; nuevas optimizaciones sólo con objetivo y medición equivalente. |
| BACKUP-01 | Falta prueba de restauración real aislada PG18/estrategia integral. Dump lógico cifrado y lectura completa del27-12 verificados. | P2 (verificación operacional pendiente) | No acredita restaurabilidad SQL/RTO/roles. Alternativa preventiva actual: dump existente verificado y referencias protegidas; no equivale a restore. | Diferido expresamente; no bloqueante aceptado para esta línea base. |
| COMPAT-01 | Binarios arbitrariamente antiguos, Safari/native y múltiples pestañas no están universalmente certificados. VERSION_COMPATIBILITY.md. | P2 (límite de soporte) | Usar perfiles/capacidades verificadas, una pestaña por perfil; preservar trabajo y actualizar con ruta segura. | Límite explícito; sin nueva matriz en tarea documental. |

No se acredita un P0/P1 aplicable abierto que bloquee este hito. Esto no certifica ausencia de defectos desconocidos ni reduce la gravedad histórica de S07: su corrección S07/S07.4 ya publicada y su alcance configurado forman parte del mínimo protegido.

## Evolución y mejoras solicitadas, no implementadas

| ID | Capacidad propuesta | Clase | Impacto / alternativa existente | Estado |
| --- | --- | --- | --- | --- |
| EVO-01 | Validaciones condicionales entre campos. | EVOLUCIÓN | No confundir obligatoriedad heredada con reglas cruzadas. Alternativa: validaciones soportadas y revisión operacional. | Propuesta; alcance y soporte pendiente de especificación, no se afirma implementación. |
| EVO-02 | Asignación automática del usuario autenticado a un campo configurable. | EVOLUCIÓN | Autoría auditada no equivale a campo de negocio autoasignado. Captura/configuración vigente cuando disponible. | Futuro; no implementado por este hito. |
| EVO-03 | Determinación/configuración automática de turno. | EVOLUCIÓN | Identidad Equipo+Fecha+Turno funciona con selección explícita; no inferir turnos nuevos. | Futuro; conservar turno configurado manualmente. |
| EVO-04 | Ampliaciones de historial configurable. | EVOLUCIÓN | append y update-current existentes siguen operativos; no falta soporte histórico en general. | Propuesta adicional, no bloqueante. |
| UX-01 | Personalización adicional de etiquetas. | P3 | Reutilizar presentación configurable existente; no prometer controles aún no disponibles. | Mejora propuesta. |
| D01 | Administración/inventario de dispositivos. | EVOLUCIÓN | Compatibilidad por capacidades y gates legacy; no exige inventario ni actualización simultánea. | Suspendido expresamente; trabajo preservado aparte, no integrar. |

Otros pendientes antiguos no se declaran resueltos ni se convierten automáticamente en trabajo nuevo: conservar sus referencias y trasladar al backlog sólo con evidencia vigente y alcance explícito, sin reabrir auditorías generales. Las tres correcciones transversales están publicadas/cerradas; S01–S03, R1/V3, V2.1, S07/S07.4 y A01.1 son capacidades a preservar, no un nuevo backlog de implementación.
