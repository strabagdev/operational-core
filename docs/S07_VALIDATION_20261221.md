# S07 — cierre de implementación y validación local — 21-12-2026

**Recomendación: NO-GO. S07 no está técnicamente cerrado para publicación.** La integridad funcional pasó las verificaciones indicadas, pero el requisito de preservar el rendimiento online R1/V3 no se cumple. No se realizó commit, push, merge, despliegue, cambio Railway ni escritura productiva. La etapa 2 publicada permanece intacta.

## Resumen ejecutivo: trece respuestas

1. **Causa de la pérdida:** el motor trataba la igualdad del estado final como evidencia de ejecución de una intención. UNCHANGED y la reconciliación de snapshots podían atribuir a B el registro, recibo y reloj de A, incluso antes del POST de B. Unicidad de registros no equivale a conservación de intenciones. El defecto fue reproducido con los binarios publicados y OPFS real (`browser-baseline-red.json`), además de conservarse la auditoría original de 120 barreras/120 vinculaciones.
2. **Reintento frente a nueva entrega:** un reintento conserva clientRequestId, ID local y comando congelado. Una acción deliberada FACT nueva obtiene identidad propia. Igual persona/fecha/valores no fusiona hechos; no se regeneran claves para eludir conflictos. Persona, registro remoto, intención, operador y solicitud técnica tienen funciones distintas. No se inventa un identificador de dispositivo cuando no está disponible.
3. **Qué ve cada bodeguero:** A obtiene guardado local y después su confirmación propia. B conserva guardado local y recibe conflicto explícito, sin confirmación prestada. Los conflictos están plegados en la superficie existente; no abren un modal inesperado ni bloquean otras capturas. Detalles muestran persona/fecha/contextos y relojes verificables; si sólo hay updatedAt se rotula como última modificación, no como hora original inventada.
4. **Otra entrega física:** en el conflicto propio, «Sí, confirmar entrega adicional» persiste una resolución en la misma outbox. Core revalida permiso, propiedad, política, versión y datos; registra una excepción vinculada a A y a la intención B. A no cambia, ONE_PER_DAY no cambia globalmente y UPDATE nunca se convierte en excepción.
5. **Registro incorrecto:** «No, descartar mi registro» produce DISCARD explícito y durable. No crea entrega, no borra A ni elimina la evidencia de B. Sólo libera el pendiente al aceptar el recibo propio de resolución.
6. **Revisar después:** conserva conflicto y antecedentes, sin reintento infinito; puede reabrirse y resolverse luego. Una lectura central sin cambios no invalida la captura activa. Las decisiones contradictorias no borran silenciosamente la propuesta local perdedora.
7. **Evidencia en Core:** ledger existente ApiIdempotencyKey con comando original parseado, intención/actor/política/recepción/resultado propio; decisiones inmutables en namespace separado; auditoría del negocio y vínculo de excepción; intentos contradictorios REJECTED durables. Lectura paginada de conflictos propios con aislamiento de organización/contrato/AppView/operador. La retención debe preservar esta evidencia. No es posible reconstruir cuerpos históricos borrados o intenciones nunca recibidas.
8. **Contabilización:** adicional aceptada = una persona única, una entrega regular, una excepcional, total dos. Descartar = una persona/una regular/cero excepcionales/total uno, con decisión conservada. Revisar = una entrega y un conflicto, sin aumentar entregas físicas. PostgreSQL verifica PANEL COUNT/COUNT_DISTINCT, filtros de contexto, historial y exportación XLSX completa. No se añadió dashboard ni inventario.
9. **Desconexión durante resolución:** propuesta persistida en SQLite/OPFS; se distingue pendiente de aceptada. Cierre/reapertura, pérdida de ACK, doble envío y barreras concurrentes mantienen la misma clave y máximo una decisión/efecto. Al reconectar se recupera el recibo propio. Si cambió A, se requiere una revisión explícita nueva sin rebasar silenciosamente B.
10. **Reutilización:** configuración genérica operationIntegrity STATE/FACT y presentación configurable; misma SQLite/outbox/coordinador/sync/recovery/componentes de conflicto. Attendance es adaptador; STATE_UPDATE genérico está probado con identidad compuesta. Sin condiciones por nombre de negocio, entidad, contrato o RUT. Ausencia de configuración sigue significando STATE. Activar FACT requiere un acto configurativo posterior, no incluido en este trabajo.
11. **¿Tiempos V3 conservados?** No en online. Liberación tras commit, foco y primer carácter se preservan funcionalmente; offline no empeora en esta muestra. La comparación equivalente final de 180 capturas muestra regresión online y consecutiva. Por eso no se declara GO, aunque la integridad sea satisfactoria.
12. **Migraciones/incompatibilidades:** ninguna migración PostgreSQL/SQLite ni cambio de namespace OPFS. Se reutilizan JSON/ledger y un discriminador adicional de la outbox existente. V3 ignora ese discriminador; cercas persistentes protegen snapshots FACT. Client viejo no implementa resolución FACT; Core nuevo responde 426 a lecturas no capaces. Client nuevo conserva FACT frente a Core viejo, sin fallback al writer antiguo. Un dispositivo fresco con Core viejo no puede inferir una semántica que ese servidor oculta. El retorno seguro es el artefacto protegido, no el binario 4fa sin guardas.
13. **¿Cerrado?** No. La implementación y sus evidencias se conservan para revisión; falta eliminar o resolver explícitamente la regresión online dentro del alcance S07 antes de solicitar publicación. No se amplió a R1/V4, S04–S06 o rediseño Local-first.

## Arquitectura, contratos y archivos

[Contrato completo](S07_INDEPENDENT_OPERATIONS.md), [matriz de 32 casos](validation/S07_20261221_MATRIZ.csv), [métricas detalladas](validation/S07_20261221_RENDIMIENTO.json). Cada caso identifica sus capas reales: no se presenta una integración PostgreSQL como una prueba visual de navegador.

Core: `operation-integrity.ts`, `state-update-workflow.ts` (admisión, procedencia, UPDATE, lectura propia, resolución), `attendance-workflow.ts` (lectura/contabilización), `attendance-creation-command.ts` (procedencia), rutas workflow/capacidades, formulario/editor de integridad y pruebas permanentes. Client: `operation-integrity.ts`, `local-db.ts`, almacenamiento/runtime STATE_UPDATE, `state-update-sync.ts`, `opco-api.ts`, recuperación de intenciones, componente de conflicto compartido y adaptadores Attendance/STATE_UPDATE. La lista exacta de archivos/hash queda en los manifiestos del congelado; los archivos nuevos se incluyen aunque git diff normal no los liste.

`operationIntegrity:{version:1,semantics:STATE|FACT,allowAdditionalResolution?,presentation?}`. Comando `independentOperation:{version:1,kind:CREATE|UPDATE,policyKey}`; `clientRequestId` identifica la intención. API protegida `/api/v1/contracts/:contract/views/:view/workflow/state-update/independent`: POST comando, GET ledger propio paginado. POST `/resolution`: versión, misma clave original, acción CONFIRM_ADDITIONAL/DISCARD, registro/versión revisados y política. Capacidades opcionales `stateUpdate.independentOperations` v1. Accept workflow compacto anuncia `independent=1` y conserva operational-day/capture-time; no añade parámetros que violen la huella de revisión S03. No se interpreta red/401/403/5xx como protocolo antiguo.

Persistencia: misma `pending_operations`, discriminador `STATE_UPDATE_INDEPENDENT`, snapshots/cercas de configuración y archivos de decisiones en app_metadata; nunca se borra trabajo por ausencia remota. Core reutiliza ApiIdempotencyKey en namespaces original, resolución y rechazo; auditoría/transacción junto con el efecto. Ninguna tabla/cola/motor/rol adicional. Una edición FACT exige base original: si el registro desaparece, OPERATION_UPDATE_TARGET_UNAVAILABLE y cero sustituciones, conservando la intención local.

## Resultados y límites de las pruebas

| Verificación | Resultado final |
|---|---|
| Core suite completa | 1.637 aprobadas, 0 fallos, 331 opt-in omitidas |
| Core PostgreSQL UTF8, 11 archivos pertinentes | 157 aprobadas, 0 fallos, 0 omitidas (incluye 26 S07) |
| Core captura/fecha operacional en base aislada | 21 aprobadas, 0 fallos, 0 omitidas |
| Client suite completa | 3.301 aprobadas, 0 fallos, 100 opt-in omitidas |
| Client opt-in pertinentes | 74 adicionales aprobadas en cinco familias |
| SQLite real runtime compartido | 40 aprobadas; verificación final dirigida tras corregir tipado de callbacks |
| Concurrencia real OPFS/HTTP | 30 CREATE simultáneos +30 resoluciones iguales +30 contradictorias, sin fallo de integridad |
| Rendimiento final equivalente | 180/180 capturas íntegramente contrastadas; regresión online, NO-GO |
| Core typecheck / lint / build | Aprobados; `npm run build:webpack` build9, exit0 (ruta productiva Railway) |
| Client typecheck / lint / build | Aprobados; lint0 errores/25 avisos preexistentes; build producción y SW generado |
| Retorno Core protegido | Cuatro integraciones propias +build webpack +HTTP health/ready200, FACT503, STATE200 |
| Git diff --check | Ambos aprobados; se verifican también los archivos nuevos al congelar |

El build Core validado usa `npm run build:webpack`, como `railway.json` (`prisma:generate` + `build:webpack`); el comando genérico `npm run build` sigue seleccionando Turbopack y no se presenta como una ejecución aprobada en este cierre. No se regeneró Prisma sobre dependencias compartidas. Client sí ejecutó `npm run build`.

La suite Client terminó con informe success:true; el recolector exterior fue interrumpido con143 después de escribir todos los resultados. Se conserva esa incidencia y se ejecutaron los checks restantes por separado, sin repetir la suite aprobada. El typecheck encontró dos callbacks de las pruebas nuevas con firma incorrecta; se corrigió sólo su tipado/retorno, sin cambiar aserciones ni aplicación, y typecheck quedó aprobado.

Las pruebas opt-in omitidas en la suite predeterminada no se cuentan como aprobadas allí. Core: 331 omitidas por flags; 178 pertinentes ejecutadas aparte (157 motor/replay/revisión/permisos/contexto/identidad/búsqueda/horarios/repetición/S07 +21 captura/fecha operacional), cero fallos. Las otras 153 cubren catálogo/manifest/revisiones de infraestructura, configuración, sustituciones de campos, Excel import/round-trip, reportes/PANEL generales y presentación/búsqueda no modificados. S07 tiene cobertura dirigida de sus conteos/exportación y la revalidación de snapshot/versión; no se afirma haber ejecutado todas las integraciones históricas de esos subsistemas.

Client: 100 omitidas por flags en suite completa. Se ejecutaron aparte 74 opt-in pertinentes de catálogo, preparación, cobertura Attendance, recibos y RECORDS (archivos incluyen también pruebas siempre activas; no sumarlas dos veces). Quedan 20 de consulta REPORT sin cambios y seis HTTP históricas que comparan un Core anterior al protocolo de repetición, no el Core previo real 4fa. La compatibilidad requerida usa el binario previo real y las transiciones OPFS; la política de repetición actual tiene 28 integraciones PostgreSQL. No se deshabilitaron pruebas ni se aumentaron timeouts.

Chromium/Playwright usa SQLite 3.50.3 sobre OPFS, service worker real y perfiles persistentes independientes, una pestaña por perfil, URLs externas bloqueadas y datos exclusivamente sintéticos. Aislamiento, PRAGMA integrity_check, local IDs/server IDs, comandos/outbox, recibos y efectos PostgreSQL se contrastan. Los 30 pares de CREATE simultáneo y las 30 resoluciones iguales +30 contradictorias usan barreras HTTP reales; no son Promise.all de mocks. Se preservan recibos de ambas intenciones, originales A, decisiones y auditorías, no sólo el número de filas. Las 60 resoluciones adicionales contrastan propuestas locales perdedoras y rechazos durables. La auditoría histórica 120/120 se conserva como antecedente; no se suma como ejecución nueva de S07.

Transiciones verificadas: ACK CREATE perdido tras commit, decisión offline con cierre completo y ACK perdido, Core antiguo→protegido→nuevo con pendientes, downgrade/retorno PWA V3/S07 con CREATE/conflicto/resolución/recibos y actualización efectiva del service worker. Recuperación central en otro perfil sólo trae conflictos propios. El build final vuelve a verificar captura con conflictos anteriores, foco, primer carácter y un único efecto remoto. Generic FACT/identidad compuesta se verifica en PostgreSQL y almacenamiento compartido; no se declara una segunda campaña visual completa del renderer genérico ni una prueba física de dispositivos nativos.

Capturas visuales privadas: `s07-conflict-latest-context.png` (detalle operacional), `s07-review-later-final.png` (continuidad), `s07-review-later.png`. Se entregan en el respaldo privado de evidencia, no en el bundle productivo. Sólo datos sintéticos.

## Rendimiento equivalente: el bloqueo real

Milisegundos desde el evento confiable de Registrar hasta campo limpio/habilitado/enfocado, inmediatamente validado con primer carácter confiable sin pérdida ni borrado posterior. Muestreo del DOM evita autoesperas de Playwright como reloj. No incluye digitación/búsqueda/selección humana. Cada muestra acredita commit durable anterior a la disponibilidad. El JSON enlazado incluye commit, primer carácter, cola/transacción SQLite y ACK; el ACK offline se marca no aplicable y su valor posterior se separa como sincronización tras reconexión.

| Versión | Escenario | Mediana | p95 | p99 / máximo | n |
|---|---|---:|---:|---:|---:|
| v3 | normal | 681.8 | 1126.9 | 1607.1 | 30 |
| v3 | offline | 94.0 | 132.7 | 180.6 | 30 |
| v3 | consecutive | 1054.6 | 1671.0 | 2216.5 | 30 |
| s07 | normal | 1134.7 | 1805.1 | 2710.2 | 30 |
| s07 | offline | 80.8 | 127.7 | 136.3 | 30 |
| s07 | consecutive | 1408.5 | 1991.0 | 2021.2 | 30 |

Fixture equivalente por variante: 450 personas y 217 hechos históricos iniciales (150 del día y 67 anteriores), esquemas separados, una sola variante activa, 30 normal +30 offline +30 consecutivas; 180/180 con integridad y foco. Historial preparado completo contrastado con PostgreSQL, no una caché vacía presentada como mejora. No se comparan estos absolutos con 83/239/311 ms de otro laboratorio como si fueran condiciones iguales. Online normal empeora 452,9 ms en mediana (+66,4%) y 678,2 ms en p95; consecutivas, 353,9 ms en mediana (+33,6%) y 320,0 ms en p95. El máximo consecutivo baja, lo que no elimina la regresión central y de p95.

La instrumentación diagnóstica separada de cinco muestras por variante observó más texto en snapshots de metadatos: 79,95→104,12 millones de caracteres transferidos a JS en consultas comparadas, y ~1.581→2.360 caracteres por fila; los sellos FACT se repiten en claves/configuración/valores. También observó espera antes de persistir y del coordinador durante snapshots; la transacción interactiva no explica por sí sola la cola. Esto evidencia costes adicionales de representación/procesamiento, pero no permite atribuir un porcentaje causal completo ni asegurar que compactar resolverá todo.

Se corrigió un problema propio S07 comprobado RED/GREEN: recuperación central sin mutaciones invalidaba la vista y provocaba refrescos innecesarios. Ahora sólo notifica tras cambios reales confirmados y omite búsquedas por intención para historia aceptada sin pendiente local. Sus 40 pruebas SQLite pasan; la comparación final ya incluye esta corrección y aun así conserva regresión. No se modificó el coordinador global ni se retiraron validaciones.

Experimento separado de compactación de etiqueta de caché: conserva wire/outbox/recibos, pero los controles existentes muestran beneficio parcial e inestable y un outlier de 7.079,9 ms en una cohorte. El control con API de sesión real mejoró ~9% de mediana (1.746,9→1.589,8 ms), insuficiente para afirmar preservación V3. **No incorporado al candidato.** No se promueve una optimización especulativa ni se ocultan sus resultados.

Las primeras cohortes usaban un puente diagnóstico que iniciaba otra sesión API. Se conservaron y no se presentan como prueba definitiva de rendimiento. La cohorte final usa API/token/store de la sesión real, sin segundo login. Las variantes se miden con las mismas condiciones; no hay timeouts censurando las duraciones completas de esta campaña.

## Compatibilidad y activación

| Core / Client | STATE | FACT / limitación |
|---|---|---|
| 4fa / a5f V3 | Perfil anterior | Defecto S07 reproducido; no activarlo como si estuviera protegido |
| S07 / V3 | Continúa protocolo anterior | GET FACT 426; no posee UX ni garantía de resolución nueva; actualizar dispositivo |
| S07 / S07 | Convergencia anterior legítima | Procedencia propia, conflictos durables, resoluciones explícitas |
| 4fa / S07 | Perfil compatible anterior | FACT preparado conserva pendientes; /independent no existe, sin fallback; Core viejo no es retorno seguro para dispositivo fresco |
| Retorno protegido / ambos | STATE disponible | FACT GET/POST 503, pausa segura; metadatos/ledger impiden reactivar coalescencia vieja |

Ausencia de configuración no activa FACT retroactivamente. Un formulario viejo omitiendo el campo no elimina FACT; STATE debe ser una declaración explícita. En retorno protegido, se bloquea editar configuración FACT antes de normalización y el ledger central es una cerca adicional incluso si se perdiera el campo. Ningún diseño puede dotar al cliente viejo del comportamiento que nunca implementó: protección mediante gate, conservación y actualización, no falsa compatibilidad funcional plena. Configuraciones nuevas FACT se habilitan sólo tras inventario de dispositivos, recuperación de pendientes previos y autorización de alcance.

## Procedimiento de publicación futura y retorno protegido

1. Mantener NO-GO hasta resolver el bloqueo de rendimiento y repetir sólo los gates afectados; verificar bases/fuentes congeladas. No hay autorización de publicación en esta tarea.
2. Antes de una publicación futura, inventariar dispositivos/versiones, pendientes y política; preservar los respaldos de código y obtener/verificar el respaldo productivo que corresponda en su etapa autorizada. Un tar de código no es un respaldo PostgreSQL. Este trabajo no genera ni restaura respaldo productivo.
3. Publicar Core compatible primero, verificar SHA/capacidades/webpack/health/ready y STATE con cliente previo. Aún no activar FACT. Publicar Client y verificar actualización real PWA/shell, sesiones, OPFS y pendientes. No limpiar almacenamiento para actualizar.
4. Preparar dispositivos y resolver/revisar operaciones heredadas ambiguas; activar FACT sólo en AppViews autorizadas. Preservar copia de configuraciones y ledgers. No purgar recibos/intenciones por antigüedad.
5. Si hay regresión, detener aceptación FACT con el **Core protegido fuente 4fa + guardas S07** congelado por separado. Mantiene S01–S03, autoriza antes de leer y devuelve503 para FACT/semántica desconocida o evidencia central FACT; STATE sigue disponible. Build webpack y cuatro integraciones propias más HTTP final health/ready200, FACT GET/POST503, STATE200. No sustituirlo por 4fa puro. Durante la pausa, sólo dispositivos previamente preparados pueden seguir capturas offline según sus reglas vigentes; no se promete preparación nueva ni validación online FACT disponible.
6. Si también debe retornar Client a V3, conservar SQLite/OPFS, su discriminador desconocido y cercas. V3 no puede resolver FACT; pausar ese flujo y actualizar de nuevo. Nunca borrar outbox, cookies, recibos, ID local/remoto, cuerpo congelado ni generar otra clave.
7. No restaurar/reescribir PostgreSQL ni retroceder esquemas. Conflictos, excepciones y decisiones centrales permanecen. Restaurar el Core S07 verificado y Client compatible, recuperar ledger propio, reenviar exactamente claves originales y contrastar efectos/recibos. Las propuestas contradictorias y bases cambiadas requieren decisión explícita; no se fuerzan.

## Incidencias preservadas y alcance de la conclusión

El laboratorio inicial SQL_ASCII produjo dos errores Unicode y algunos hooks carecieron de secreto de autenticación sintético. No eran evidencia válida de aprobación ni regresiones de producto. Se creó un clúster UTF8 independiente sin borrar el anterior y se ejecutaron las 157 integraciones completas con auth sintética, cero omitidas/fallos. La creación del rol de captura falló una vez porque psql no acepta el parámetro Prisma `schema`; se corrigió únicamente la invocación y se ejecutaron las21. El comprobador HTTP consultó /api/health y /api/ready (404); se conservaron esos resultados y se comprobaron las rutas reales /api/v1/{health,ready} con200. Un experimento de clonación de schema falló por seguimiento de revisión y otro por search_path del trigger; se preservaron, no se usaron como cohorte aprobada ni se modificó producción.

RED/GREEN permanente: snapshots ajenos, decisiones offline/reapertura, recuperación central, cercas V3, propuestas contradictorias y no-op de recuperación en SQLite; comandos iguales/recepción/decisiones/atomicidad/UPDATE en PostgreSQL. Se corrigieron las expectativas exactas de Accept para el nuevo contrato y una fixture AST para incluir las funciones reales. No se relajaron aserciones de integridad ni límites temporales.

Los recursos CDP (heap, ScriptDuration, TaskDuration, layout) permanecen por serie en evidencia privada. Son del proceso/página de laboratorio; no prueban consumo de mina ni permiten atribuir toda la diferencia a CPU o PostgreSQL. No hubo prueba de dispositivos físicos/energía ni validación productiva con escrituras. La política de una pestaña por perfil permanece; no se afirma soporte multi-tab.

## Bases, preservación y congelado

Fetch final: Client main/origin `a5f2c97dc27786de67955e603967cc694bbd9669`; Core main/origin `4fa0fa578e2844e2988a4ea471d9891991e5279e`, divergencia0/0. HEAD S07 sigue esas bases sin commits nuevos, en ramas aisladas. Producción fue verificada al inicio sólo en lectura con esos mismos SHAs SUCCESS; no se afirma un nuevo despliegue. Los estados Git de todos los worktrees existentes inventariados siguen iguales; no se movieron, limpiaron ni reconstruyeron los anteriores. El congelado V3 se preserva y verifica por hash.

El respaldo reproducible final contiene fuentes por candidato, bases exactas, diferencias, archivos nuevos y manifiestos SHA-256, más artefacto de retorno protegido y evidencia seleccionada sin credenciales/DB/perfiles. Ruta privada: `/home/dannysilver/.codex/backups/opco-s07-20261221-final/`. Dependencias y builds generados, secretos, entornos, registros privados y bases no se incorporan a los repositorios ni a los archivos fuente. La evidencia bruta y los laboratorios sintéticos permanecen bajo `/tmp/opco-s07-20261221/` con acceso restringido; los servidores se detienen al cerrar.

Documentos actualizados en ambos repositorios: AGENTS.md, STATE_UPDATE.md, STATUS.md, VERSION_COMPATIBILITY.md, S07_INDEPENDENT_OPERATIONS.md, este informe, matriz y métricas; SYNC_FINDINGS.md añade una actualización separada conservando el diagnóstico histórico. No hay S04–S06, R1/V4, supervisores, dashboards ni migraciones nuevas.
