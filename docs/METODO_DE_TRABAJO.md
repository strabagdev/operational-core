# Método de trabajo en OPCO

Simplifica cada cambio sin perder funciones productivas. Aplica esta pauta dentro de la tarea habitual, sin crear etapas, informes ni aprobaciones adicionales.

1. **Define el resultado.** Identifica el problema, cómo comprobar que quedó resuelto y qué comportamiento existente debe conservarse. Respeta el alcance y el tiempo acordados.
2. **Aprovecha la evidencia.** Revisa el avance, las pruebas y los diagnósticos disponibles. Si la causa ya está demostrada y la corrección está autorizada, implementa y verifica en la misma intervención. Repite un diagnóstico solo si cambió una condición relevante, hay evidencia contradictoria o falta responder una pregunta concreta que cambia la decisión.
3. **Elige el cambio más simple que cumpla el objetivo.** Reutiliza el motor, la configuración y los controles existentes. Elimina redundancias solo tras comprobar qué depende de ellas. Evita añadir módulos, capas, opciones o dependencias sin una necesidad demostrada. Mantén fuera los hallazgos independientes, salvo que bloqueen el objetivo o comprometan datos.
4. **Valida según el impacto.** Empieza por la prueba que reproduce el problema y comprueba el flujo afectado. Amplía la cobertura cuando cambien componentes compartidos, permisos, persistencia o compatibilidad. Conserva los controles obligatorios del repositorio y de publicación. Reutiliza resultados solo si coinciden código relevante, configuración y condiciones. Distingue lo ejecutado de lo reutilizado.
5. **Protege producción.** Comprueba las funciones afectadas contra la base vigente. Preserva datos, permisos, trabajo offline, pendientes, conflictos y compatibilidad con versiones anteriores. Si simplificar implica retirar una función en uso o cambiar una regla de negocio fuera del encargo, deja esa parte intacta y explica la decisión necesaria.
6. **Cierra cuando se cumpla el objetivo.** Resume qué cambió, qué se verificó y cualquier riesgo o bloqueo real. Evita otra ronda por mejoras opcionales. Si vence el plazo, conserva el avance e indica el punto exacto de reanudación. Publica solo con autorización.

**Ejemplo.** Si una prueba ya demuestra que la actualización queda aplazada al liberarse SQLite, usa esa prueba para verificar la corrección y revisa las guardas afectadas. Repite el banco de rendimiento solo si el cambio puede afectar la captura o lo exige la validación acordada.

## Cierre del entorno de desarrollo

Aplicar la política de limpieza de AGENTS.md: comenzar desde origin/main verificado, usar worktrees internos solo cuando sean necesarios y preservar pendientes en ramas locales recuperables. Antes de retirar cualquier recurso, identificar sus consumidores y comprobar contenido, referencias, archivos ignorados y datos protegidos. Reutilizar respaldos; conservar solo evidencia útil fuera del código y retirar temporales al cerrar la tarea. No crear clones o carpetas auxiliares permanentes en `~/dev2026/`. Mantener los directorios principales sin desarrollos inconclusos mezclados y declarar expresamente cualquier pendiente que impida su limpieza.

## Evolución desde baseline-1.0

La Línea Base Operativa 1.0 es el mínimo funcional productivo del 27-12-2026 y se amplía con cada capacidad aprobada posteriormente. «Todo lo que actualmente funciona en producción debe seguir funcionando; más capacidades, nunca menos». Sólo el propietario puede autorizar expresamente una reducción o incompatibilidad.

Antes de intervenir, fijar objetivo concreto, alcance, aceptación, tiempo total y término. No reiniciar el presupuesto con ajustes ni abrir frentes por oportunidades encontradas. Antes de programar, resolver por configuración si es posible; después reutilizar, simplificar sin perder capacidades y sólo entonces desarrollar una capacidad genérica. OPCO es una plataforma de Entidades + Campos + Relaciones + Reglas + Experiencias + Presentación; priorizar valor operacional y conectividad limitada.

Reutilizar pruebas y evidencias sólo si código relevante, configuración y condiciones siguen siendo aplicables. Registrar qué se ejecuta, qué se reutiliza y qué sólo se inspecciona. Empezar por comprobaciones dirigidas; ampliar suites y compatibilidad cuando el riesgo lo exija. Los checks habituales siguen siendo controles disponibles/obligatorios cuando resulten aplicables al cambio; una tarea sólo documental no repite pruebas, builds o benchmarks acreditados. No debilitar expectativas ni aumentar timeouts para aprobar; comparar rendimiento únicamente bajo condiciones equivalentes cuando corresponda.

Cerrar al cumplir el objetivo, preservar las capacidades, completar validación proporcional, resolver todo P0/P1 aplicable, documentar limitaciones aceptadas, limpiar de forma segura y comprobar la publicación cuando esté autorizada. No exigir perfección ni lanzar otra iteración. Hallazgos independientes van al backlog, sin implementarlos automáticamente; ante un crítico proteger integridad, informar y determinar su relación con la publicación afectada.

Clasificación común: **P0** integridad/seguridad/indisponibilidad general; **P1** operación esencial, regresión significativa o incompatibilidad/sync sin recuperación segura; ambos bloquean la publicación afectada. **P2** limitación localizada con alternativa segura, diferible sólo con aceptación explícita; **P3** mejora no bloqueante por sí sola; **EVOLUCIÓN** capacidad futura planificada aparte. No rebajar prioridades para aprobar ni aceptar automáticamente un defecto preexistente.

La política de limpieza anterior sigue íntegra. Preservar originales, ramas pendientes y datos offline; no generar clones, informes, respaldos o worktrees permanentes por rutina. Los tags de código no sustituyen respaldos de datos ni comprobaciones de rollback. No crear futuros hitos de línea base automáticamente.

Referencia de [Línea Base Operativa 1.0](https://github.com/strabagdev/operational-core/blob/docs/baseline-1.0-20261227/docs/LINEA_BASE_OPERATIVA.md) y [backlog único Core](https://github.com/strabagdev/operational-core/blob/docs/baseline-1.0-20261227/docs/BACKLOG.md). Se conservan en la rama documental indicada para no desplegar cambios ajenos a las dos rutas excluidas por Railway; los tags identifican los commits funcionales productivos.
