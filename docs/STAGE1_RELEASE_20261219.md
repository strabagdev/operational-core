# Etapa 1 S01–S03 — cierre definitivo, 19-12-2026

**GO TÉCNICO del candidato acotado. NO-GO OPERACIONAL para publicar.** El código está terminado y validado dentro de esta etapa; faltan acciones operacionales autorizables y decisiones explícitas de riesgo. No se declara producción lista ni se autoriza desplegar.

| Requisito | Estado | Evidencia | ¿Bloquea publicación? | Acción pendiente |
|---|---|---|---|---|
| S01 | **CERRADO Y VALIDADO** | Recibo original CREATE, replay tras edición remota, conflictos y recuperación antigua; cierre funcional y matriz real | No | Smoke autorizado al promover |
| S02 | **CERRADO Y VALIDADO** | Reserva y escritura atómicas; rollback y concurrencia PostgreSQL, sin reserva nueva huérfana en casos probados | No | Monitorizar reservas después de publicar |
| S03 | **CERRADO Y VALIDADO** | Revisión estable entre páginas, descarga incompleta, pendientes y ACK concurrentes cubiertos | No | Conservar Client corregido durante retorno |
| Compatibilidad N/N-1 | Validada con límites documentados | Matriz real de 54 observaciones; 46 Core protegido; 19 verificaciones OPFS/PWA/transiciones previas | No | Verificar versiones efectivas y smoke |
| Funcionalidades productivas | Preservadas | PANEL export, Attendance catalog y creationCommand; funciones críticas iguales a producción; identidad de archivos | No | Ninguna modificación funcional adicional |
| Rendimiento relativo sin R1 | Sin regresión crítica introducida observada; no prueba estadística universal | 40 diagnósticos completados y 30+30 capturas OPFS reales; detalles abajo | Decisión residual | Aceptar explícitamente lentitud histórica o diferir |
| Build/identidad/congelación | Preparados, sin commit de release | Client build normal nuevo; Core webpack de fuente idéntica reutilizado; candidate-freeze.json externo | No, condicionado a promover árbol exacto | Asignar release auténtica sólo con autorización |
| Rollback protegido | Verificado | Core con S01/S02, esquema idéntico; reentrega Client corregido conserva S03 | No | Preparar artefactos en plataforma al promover |
| S07 ALTA | **CONFIRMADO, PENDIENTE DE CORRECCIÓN** | Registro SYNC_FINDINGS.md y evidencia privada persistente verificada | **Sí: aceptación explícita o diferir** | Responsable operacional decide riesgo temporal |
| Respaldo productivo fresco y restore aislado | **PENDIENTE** | Único backup listado 12/12; no certificación de restore | **Sí** | Autorizar datos/recursos; ejecutar y verificar drill PG18 |
| Acceso público/preflight | Origen Railway health/ready 200; sonda host API 403 Cloudflare1010 | production-probes.json | **Sí, hasta verificar acceso normal** | Navegador/origen autorizado; no cambiar Cloudflare implícitamente |

## Identidades y alcance

Fetch realizado en ambos repositorios en esta etapa. Producción, origin/main, main local y HEAD/base coinciden por repositorio: Core **748798fb0691428c8fcfb958ae18b24a88e34bbe**; Client **2c6971a8f8712f833fb88cfc4d2e5cf46fe0780e**. Cero commits de diferencia en ambos sentidos. Deployments observados: Core03b23a49-efc8-4291-9055-cae496f7cc87 y Client5a1d51bb-7998-4033-b2fd-177d6c7b51ca. Los cambios candidatos son SIN COMMIT: estos SHA identifican sus bases, no una release nueva.

R1 se retiró del candidato después de respaldarlo; sus dos archivos runtime volvieron exactamente al cierre funcional anterior. Se conservan fuera del producto el parche, las herramientas y las 12 pruebas exclusivas de R1. La diferencia 3252→3240 corresponde a excluir ese lote completo; ninguna prueba S01–S03 fue deshabilitada. No R2, S04–S07, Novedades, refactorización ni UX nueva. La documentación histórica de R1 permanece identificada como evidencia de otra variante y no certifica este candidato.

Inventario definitivo de archivos nuevos/modificados, parches binarios, hashes por archivo, árbol fuente reproducible y verificaciones se encuentran en **/home/dannysilver/.codex/backups/opco-stage1-20261219/final/candidate-freeze.json**. Los archivos reproducibles excluyen secretos, bases de datos, logs, node_modules y builds. El bundle normal de recuperación se guarda por separado, no dentro del código ni en Git. No se alteraron otros worktrees ni ramas.

## Evidencia reutilizada y comprobaciones nuevas

Se compararon TODOS los archivos de fuente, pruebas, dependencias, configuración y assets no documentales contra los archivos del cierre anterior: cero diferencias; véase validation-reuse.json. No se instalaron dependencias de aplicación. Por instrucción expresa no se repitieron suites completas idénticas. Evidencia reutilizada: Core1636 ordinarias +298 PostgreSQL real =1934 aprobadas, 7 opt-in LibreOffice no ejecutables por ausencia del programa; Client3240 ordinarias +94 opt-in reales =3334 aprobadas, 6 escenarios históricos previos a MULTIPLE fuera de N/N-1. Los 305/100 saltos ordinarios no equivalen a pendientes adicionales: 298/94 se ejecutaron por separado. Typecheck y lint previos aprobados (25 warnings Client preexistentes), SQLite real y suites completas en el cierre enlazado. Las 208 y 131 integraciones eran conjuntos distintos: 129 compartidas +79 +2 =210 únicas, incluidas en la cobertura PostgreSQL ampliada; no hubo eliminación para obtener 131.

Nuevas verificaciones: exclusión exacta R1, identidad de funciones S07/productivas, comparación focalizada contra producción, build público Client normal sin hooks diagnósticos y diff--check final. Core build webpack normal reutilizado porque su fuente/configuración/dependencias son idénticas. El respaldo fuente es reproducible byte a byte; no se promete igualdad binaria de builds Next que incorporan Build ID/entorno. La promoción deberá mantener los mismos inputs relevantes y comprobar provenance.

Véanse [cierre funcional](SYNC_CRITICAL_CLOSURE_20261219.md), [matriz](VERSION_COMPATIBILITY_VALIDATION_20261219.md), [revalidación](SYNC_CRITICAL_RECHECK_20261219.md), [registro S07](SYNC_FINDINGS.md) y [procedimiento operativo](STAGE1_OPERATIONS_20261219.md). Los escenarios ambiguos antiguos conservan intención y requieren resolución; no se promete confirmación sin evidencia ni continuidad ilimitada de versiones fuera de la política extendida documentada.

## Comparación focalizada: producción real frente a etapa 1 sin R1

Mismo conjunto sintético de 130 sujetos/217 eventos, perfiles independientes y una pestaña por perfil. A/B son preparación offline conforme a sus cuerpos originales, no capturas individuales; benchmark independiente sin censura, sin tocar el timeout original de5000ms. Cinco muestras por condición/versión, orden contrabalanceado, aislamiento y carga CPU typecheck+lint equivalentes.

| Condición/escenario | Producción p50/máximo ms | Etapa1 p50/máximo ms |
|---|---:|---:|
| A aislado | 7258 /9458 | 6443 /7707 |
| B aislado | 7273 /7885 | 7383 /7960 |
| A con carga | 16744 /19309 | 13217 /16231 |
| B con carga | 16616 /20033 | 14686 /19550 |

40/40 operaciones finalizan y verifican integridad SQLite. Con n5 no se estiman colas poblacionales precisas. B aislado sube aproximadamente1,5% de mediana; no se presenta como mejora uniforme. La preparación grande ya es lenta en producción incluso aislada: no es exclusivamente sobrecarga del harness. No se observó bloqueo permanente; todos los diagnósticos terminaron. Los originales sin R1 mantienen sus fallos: A aislado1/30, B aislado0/30, A/B con carga30/30 cada uno. **No están aprobados por este benchmark.** El timeout del runner no prueba pérdida/rollback de un commit ni es un timeout global de preparación en producción; no se puede garantizar progreso con CPU arbitrariamente bloqueada.

Captura de Retiro durante preparación REAL, Chromium/SQLite/OPFS y Core/PostgreSQL locales con versiones correspondientes:

| Versión | n | p50 ms | p95 ms | p99 ms | Máximo ms | Fallos |
|---|---:|---:|---:|---:|---:|---:|
| production | 30 | 151.01 | 187.61 | 232.32 | 232.32 | 0 |
| candidate | 30 | 149.16 | 192.26 | 358.04 | 358.04 | 0 |

30/30 pendientes por perfil conservados byte a byte después del cierre completo y reapertura offline; integrity_check=ok, misma proyección/hash y conteos remotos. Las escrituras de sincronización se retuvieron expresamente para aislar captura: estos60 pendientes no son60 efectos PostgreSQL ni validación nueva end-to-end. La cobertura end-to-end se reutiliza de la matriz anterior. Mediana ligeramente menor, p95 ligeramente mayor y un máximo candidato358ms frente232ms; no ocultamos la cola ni afirmamos una mejora estadística. Con hot path de captura inalterado y todas las operaciones persistidas, no aparece regresión crítica atribuible a S01–S03 en esta comparación limitada. Los valores155→147/p95233→257 y320creaciones/120retiros corresponden a R1 y NO se usan para aprobar esta variante.

La primera fixture incluyó subjectPresentation opcional que ya fallaba en producción al preparar. Se preservó el fallo y se corrigió únicamente el dato sintético de ambas versiones al mismo preset básico; no se modificó producto ni relajaron guardas de preparación. Esto limita el alcance de la medición, sin convertir aquel fallo histórico en aprobación.

En interior mina, la preparación grande puede demorar varios segundos y más bajo contención CPU; las capturas concurrentes medidas siguen persistiendo en cientos de milisegundos. No se observó pérdida o duplicación técnica por el timeout. S07 sí puede fusionar intenciones distintas y adoptar hora/identidad ajena; ese riesgo es independiente y ALTO.

## Riesgos y decisión

La evidencia existente y la identidad de funciones no muestran introducción, aumento observado, escenarios nuevos, recuperación más difícil o guardas retiradas de S07. No se midió frecuencia operacional universal. S02 permite sincronizar comandos antes bloqueados por reservas huérfanas: siguen sujetos a la semántica UNCHANGED antigua; un bloqueo defectuoso no era protección legítima. Mantener producción conserva S07 MÁS los defectos S01/S02/S03; publicar reduce estos tres riesgos, pero no vuelve aceptable S07 automáticamente. El GO técnico queda acotado al código de etapa1; el NO-GO operacional impide publicar sin la decisión explícita de riesgo y respaldo probado.

Evidencia S07 completa preservada con verificación de cada archivo en archivo privado1,3GB, SHA256 aa0a164ea2f3a5685cada22485f23fa93b68e5a2d6d06c0d6df660f5d1f90fae. Directorios0700/archivos0600; contiene sesiones sintéticas y perfiles: no distribuir ni desplegar. Copia revisable saneada S07-review separada. Esto es respaldo de evidencia/código, **no respaldo de la PostgreSQL productiva**.

## Pasos restantes cerrados hasta publicación

1. Responsable operacional acepta explícitamente S07 ALTA temporal y lentitud histórica de preparación, con seguimiento/fecha, o difiere publicación. Corrección S07 y R1 siguen fuera de etapa1.
2. Autorizar acceso/dump PostgreSQL productivo de sólo lectura, almacenamiento cifrado/retención, ejecutor PostgreSQL18 sin red y presupuesto; opcional backup manual Railway adicional. No incluye restore sobre producción ni despliegue. Ejecutar respaldo fresco y restauración aislada según procedimiento; comprobar consistencia/RPO/RTO y retiro controlado. Actualmente no existe servidorPG18 local disponible ni restore verificado.
3. Verificar acceso al host API público desde origen/navegador autorizado y readiness; revisar ventana, responsable y artefactos congelados/protegidos. No modificar reglas Cloudflare implícitamente.
4. Con acta satisfactoria, autorizar por separado promoción Git y publicación del árbol exacto; asignar commit/release auténticos y verificar comando webpack efectivo antes del job. No usar el SHA base como release candidata.
5. Ejecutar respaldo/verificación vigente→Core→smoke Client anterior→health/ready→Client→actualización PWA con pendientes→smoke funcional→monitoreo. Activar retorno protegido ante señales de corrupción, sin restaurar DB antigua ni borrar outbox.

Etapas posteriores: S04–S07, rendimiento R1/R2 y respaldos automáticos permanentes. Riesgos que requieren aceptación explícita: S07 y preparación grande lenta preexistente; no se consideran corregidos. No quedan impedimentos de código directamente abiertos en S01/S02/S03 dentro de la evidencia y límites descritos.

## Artefactos exactos de retorno y webpack

Core protegido: archivo fuente SHA256 **3e319320724f080364129dfeda2a4a3d852db5512f4c2a1717159528eaeb9a86**, base748798f; Build ID verificado **n5a1cYpe7OFx_Y2Slu7Kl**, 472 archivos runtime/config iguales al archivo protegido, mismo schema sin migración destructiva. Conserva S01/S02; matriz validada con Client antiguo/nuevo. Client de recuperación: bundle normal nuevo **entry-c503c763e4491163e49c893f33557a66.js**, SHA256 **a0df6da12d7fedf0bc5af709078fe65270cd375a5aae782cf8130b624824f5be**, fuente etapa1 sin R1/S03 intacto, sin hooks diagnósticos; hash del contenedor externo en candidate-freeze.json. Es recuperación/reentrega del artefacto bueno, no una implementación alternativa para revertir S03. El Client publicado anterior NO constituye retorno seguro S03. Ante regresión funcional, contener rollout y reparar sobre Core protegido conservando Client seguro y todos los datos.

Misma PostgreSQL, SQLite/OPFS/outbox/origen, claves, recibos y sesiones; no reset, purge, regeneración de clientRequestId ni downgrade de esquema. No se exige volver a ambos binarios vulnerables. La convivencia no convierte clientes antiguos en corregidos.

railway.json vigente selecciona `npm run prisma:generate && npm run build:webpack`; script `next build --webpack`, sin override dashboard. Esto acredita la configuración, no la ejecución de un futuro job. Comprobar Deployment Details. Railway anuncia retiro de este archivo desde2027-01-01: si la publicación cruza esa fecha, autorizar y migrar configuración explícitamente antes. [Fuente Railway](https://docs.railway.com/config-as-code).

Documentos actualizados en ambos candidatos: STATUS.md, STATE_UPDATE.md, SYNC_FINDINGS.md, STAGE1_RELEASE_20261219.md, STAGE1_OPERATIONS_20261219.md y validation/STAGE1_RELEASE_20261219.json. Sin commit, push, merge, despliegue ni modificaciones productivas/Railway.
