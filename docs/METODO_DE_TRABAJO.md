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
