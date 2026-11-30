# Informe descargable de PANEL — implementación local

Client Web, exclusivamente online. Configuración opcional `reporting` en el PANEL; sin configuración, no aparece la acción. No se cambia SQLite, outbox, service worker, protocolo de versión ni las experiencias operativas. Las configuraciones productivas no se modifican.

## Configuración y consulta

El filtro DATE puede tener `temporal: {modes:["DAY","PERIOD"],initialMode:"DAY"}`. Todos sus enlaces usan `DATE_RANGE`. El valor de Día es YYYY-MM-DD y el de Período es `{from,to}`, con extremos incluidos. Se valida la fecha civil (incluidos meses/bisiestos), el orden de límites y el modo permitido. Se compara exclusivamente el DATE almacenado. Hoy reutiliza la zona/calendario de su default existente; no se deriva de creación, recepción ni captura.

`reporting: {enabled:true,formats:["XLSX","PDF"],timeFilterId:"<filtro DATE requerido>",presentationTimeZone:"<IANA opcional>",moduleIds:["<módulos existentes>"]}` selecciona los TABLE/KPI existentes. Sin zona explícita se usa la presentación del contrato. Cada columna captureTime conserva su zona. El editor de Core incorpora estos controles; la configuración nueva exige la capacidad `range-v1` de Client, mediante la negociación existente.

El orden es el de `dataset.sort`, ahora con TODOS sus criterios tipados antes de paginar, tanto RECORDS como después de elegir LATEST_BY_RELATION. Nulos al final en ambas direcciones y desempate ID ASC. Números se comparan numéricamente con Decimal; DATE/DATETIME no son textos formateados. El default del listado de entidad no se hereda. Los grupos conservan su orden y sus recordIds; el informe y su preview aplanan los mismos grupos/miembros sin duplicar IDs. Una relación MANY sigue siendo una celda, no varias filas.

## Endpoint y corte

POST `/api/v1/contracts/:contractId/panels/:appViewId/export`, Bearer y contrato/experiencia autorizados. Body `{filters,searchByDataset?,expectedRevision}`; límite de entrada 64 KiB. Devuelve el envelope JSON habitual con `{report,files}`; files contiene formato, nombre, MIME, base64 y SHA256. Se eligió JSON en vez de multipart para reutilizar íntegramente el pipeline de autenticación, refresh, generación y timeout existente. Su sobrecoste base64 se incluye en la medición y el tope de respuesta. No hay otro fetch, cola, almacén de snapshots o motor de exportación.

Core usa un único READ ONLY / REPEATABLE READ existente para autorización, definición, consultas completas de datasets, métricas, composiciones, agrupaciones y etiquetas. Reutiliza el ejecutor de PANEL; `complete` es una opción interna que nunca se acepta desde parámetros del GET. Se comprueba el total antes de materializar fuentes y se comprueba la salida, no se recorren páginas HTTP. Los archivos se serializan después de liberar la transacción, desde el mismo DTO autorizado. Después se revalida metadata/autorización mediante el manifiesto y el snapshot existentes; un cambio impide entregar el paquete. El guard de relaciones entre contratos del lector revisionado se comparte, no se duplica.

La hora de corte procede de Core y se presenta con su zona y UTC en el archivo. Es un snapshot de datos confirmados y visibles en Core; **no certifica que todos los dispositivos hayan sincronizado**, ni equivale a captura, commit local o ACK recibido. Una recepción posterior aparece en un informe nuevo. No se recalculan DATE, turnos, captura ni históricos.

Las columnas/etiquetas, KPI, grupos y orden vienen de la definición. Sólo se proyectan columnas del TABLE y las etiquetas del grupo; no se exporta una observación o ID técnico por estar presente en el dataset. COUNT conserva registros; personas distintas es una métrica independiente. COUNT_DISTINCT MANY conserva la semántica actual de combinaciones, no se redefine como miembros únicos.

Los datasets sin el filtro temporal se señalan como acumulados al corte. En particular, Control histórico por lote no se recorta al período ni se interpreta como un saldo del período; ocupa su propia tabla/hoja/anexo. Los filtros aplicados a cada KPI conservan sus filterIds. Las etiquetas de filtros de relación se resuelven por identidad en un lote autorizado dentro del snapshot, incluso si el detalle está vacío; una referencia ajena o ausente bloquea la descarga con una explicación.

## UI y archivos

Día/Período alimenta la misma normalización de filtros que la pantalla. Descargar prepara ambos formatos habilitados y muestra una vista previa al corte, sustituyendo visualmente la grilla viva mientras se consulta el informe. La preview usa exactamente celdas/filas/KPI del DTO y pagina sólo su presentación; Excel/PDF contienen todo. Los formatos son descargas explícitas, verificadas por SHA256. No se anuncia que el navegador guardó el archivo.

Filtros, contrato, experiencia, definición, generación de sesión o conectividad distintos invalidan la entrega. Las respuestas/error/finally tardíos no modifican el ámbito nuevo. Cancelar descarta el resultado de esa solicitud, sin tocar filtros ni intenciones; no presume cancelar el trabajo ya iniciado en Core. Una desconexión bloquea contenido y archivos mediante la política Análisis. Core inaccesible no se sustituye por caché. Los errores se comunican en el sector común existente.

Excel tiene resumen, detalle por TABLE y anexos. Identificadores/etiquetas son texto; DATE y DATETIME usan fechas de Excel, con zona en encabezado y UTC original en nota del DATETIME. Excel no representa zonas en el serial. Decimales con más de 15 dígitos significativos se conservan como texto. Se neutralizan =,+,-,@ tras espacios/controles; no se crean fórmulas/vínculos. Se rechazan textos que excedan la capacidad de una celda.

PDF usa fuentes Unicode incluidas con su licencia, ≥9 pt, todos los anchos, encabezados repetidos y Página X de Y. Una fila/encabezado que no quepa de forma legible produce error, no recorte. La primera entrega es Web; no acredita descarga nativa o Safari físico.

## Límites y medición

No se fija el límite propuesto de 31 días: el coste depende del conjunto, y se ensayó un intervalo representativo anual en los serializadores. Los topes elegidos tras medición son 2.000 filas lógicas entre TABLE, 10.000 filas fuente por consulta/dependencia, 250 páginas PDF, 10 columnas por tabla PDF y 20 MiB para el paquete JSON completo. Se mantienen los 15 s del snapshot; sólo esta descarga utiliza 60 s del pipeline HTTP. Client muestra los límites devueltos por Core antes de generar. Cada límite se revalida en servidor; no hay truncamiento ni archivo parcial completo. Si se excede, se conserva la selección y se explica cómo reducir período/filtros o revisar el diseño PDF.

Las mediciones exactas, metodología, tamaños, RSS/heap y resultados fallidos están en la evidencia externa del candidato. Son ensayos locales sintéticos, no una promesa de capacidad universal ni de memoria máxima para textos arbitrarios. Se conserva el fallo de 5.000 filas por el tope PDF provisional, y el error inicial del arnés por cwd de fuentes. No se aumentaron timeouts para hacerlos pasar.

## Compatibilidad y reversión

Orden eventual: Core compatible → Client → configuración desde editor. Sin publicación autorizada aquí. Viejo Client recibe incompatibilidad controlada para DATE_RANGE; Core anterior no comprende la configuración nueva. Antes de revertir Core se debe restaurar la configuración anterior del PANEL o mantener un lector compatible; no eliminar columnas, registros ni pendientes. Revertir Client retira selector/descarga y el soporte del rango; no cambia formato local ni namespace. La reanudación de preparaciones y C-14/recepción diferida son alcances separados.

## Validación

Ver informe externo del candidato para suite final, controles, integraciones reales, límites y archivos generados por la implementación. Los primeros bocetos sintéticos no se presentan como integración. No se accedió a perfiles/pendientes reales ni se modificaron configuraciones productivas.

## Presentación compacta — candidato local

El serializador conserva el DTO, IDs, orden, corte y métricas. Resumen y detalle fluyen sin portada ni salto obligatorio por tabla; indicadores del mismo alcance comparten una fila adaptable y su alcance se imprime una vez. Las filas se miden completas, mantienen letra de 9 pt y repiten encabezados al cambiar de página; si una fila no cabe, se rechaza explícitamente. El pie conserva paginado y alcance recibido al corte. Fechas y capturas usan datos tipados: un día se presenta una vez, un período como Desde/Hasta y la zona común se declara por sección. Las reglas técnicas de orden continúan internas.

Excel conserva Resumen y una hoja por TABLE seleccionado, tipos, filtros, notas UTC e identificadores textuales; agrupa visualmente alcances comunes de indicadores. No cambia protección contra fórmulas ni límites. Las etiquetas explícitas de columnas de agrupación tienen precedencia sobre su etiqueta de esquema.

La selección sigue siendo reporting.moduleIds: excluir un módulo no lo elimina del PANEL ni modifica sus cálculos. La propuesta externa para el primer caso conserva cuatro KPI y el detalle, excluye el módulo histórico sólo del informe, añade el campo relacionado Apellidos y mantiene Lote. Nombres y Apellidos se muestran contiguos: no existe un campo único de nombre completo ni se agrega una concatenación específica. Attendance y sus campos de presentación permanecen intactos. No se aplica configuración productiva ni se cambia el contrato de lectura/autenticación o el snapshot.

Revertir sólo este ajuste visual a la base publicada conserva el exportador y la configuración válida de módulos/columnas; recupera la presentación anterior. No hay migración, cambios de DTO, formato local ni namespace. La definición propuesta se revierte restaurando exclusivamente los tres valores documentados, sin tocar registros.
