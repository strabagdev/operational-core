# Transición acotada de TEXT a INTEGER existente

Opt-in por IDs, sin cambios de esquema ni migración automática de valores. La configuración del INTEGER es `integerReplacement: {version: 1, sourceFieldId: "…"}`. ID, key y tipo de ambos campos permanecen estables. No aplica a entidades sin esta configuración.

## Activación

El editor administrativo de entidad ofrece la operación explícita. Requiere administrador del contrato, un TEXT simple que no sea principal y un INTEGER activo simple del mismo ámbito. Todos los registros existentes deben tener un INTEGER informado y verificado antes de activar; si alguno carece de él se rechaza la operación completa. La decisión sobre discrepancias históricas corresponde al administrador, nunca al conversor.

Una transacción toma el fence exclusivo existente de EntityType, compara ambos campos con la definición que revisó el administrador antes de cualquier escritura y, sólo si coincide, hace opcional/inactivo el TEXT, conserva su config desconocida/valores/auditoría y hace obligatorio el INTEGER con el nombre elegido. Los escritores toman el mismo fence compartido y releen la definición dentro de su transacción. Los editores de campos comparten ese fence y rechazan definiciones obsoletas, cambios de key/tipo o estados incompatibles del puente, incluso si la entidad está inactiva. No hay nuevo coordinador ni copia en segundo plano.

## Valores y operaciones

- Alta, sólo antiguo: conversión estricta al INTEGER, persistiendo sólo el canónico. Sólo canónico: validación habitual. Ambos equivalentes (p.ej. `060`/`60`): un valor; ambos distintos: conflicto 409 sin escritura.
- Un acompañante vacío/null no es una segunda cantidad: si el otro contiene un entero válido se usa éste. Si ambos están vacíos, o el único enviado está vacío, se conserva la ausencia y falla obligatoriedad. Cero es 0. Decimales, exponentes, comas, booleanos y texto inválido se rechazan. Rango INTEGER: -2147483648…2147483647, además de los mínimos/máximos configurados. No se inventa una restricción numérica por negocio.
- Edición que cambia cantidad: exige `expectedUpdatedAt` vigente. Conservar una cantidad idéntica no requiere prueba adicional. Un envío que sólo repite el TEXT archivado, distinto del INTEGER vigente, es ambiguo y se rechaza aun con versión actual: debe revisarse explícitamente el canónico. No se elige entre valores contradictorios.
- PATCH versionado usa el conflicto existente `REMOTE_VERSION_CHANGED`, con registro actual y `details.reason=FIELD_REPLACEMENT_CONFLICT`. El Client conserva la operación en su recorrido de conflicto. Los otros rechazos conservan el pendiente fallido y no habilitan reintentos automáticos definitivos.
- El hash idempotente se calcula sobre el cuerpo recibido antes de traducir. No se reescriben payloads, clientRequestId o propietarios pendientes. Se verificó además que el reintento explícito de Client conserva las claves de valores ausentes de la nueva definición; la normalización de relaciones no las elimina. La conservación por sí sola no permite resolver un alias contradictorio retirado: se requiere la revisión explícita Client descrita en el lote posterior. Un replay aceptado conserva su respuesta; no duplica registro ni auditoría.
- La auditoría de una escritura compatible registra IDs, dato recibido y entero aplicado (`integerFieldReplacement`). También se registra un alias aceptado sin cambios, sin avanzar la versión del registro.

## Formularios, importación y exportación

La definición activa ofrece un único INTEGER. Core incluye la versión del registro en el formulario de edición; Client reutiliza su contrato de edición y conflictos. No cambian STATE_UPDATE, sincronizador, namespace ni almacenamiento.

Todo XLSX exportado incluye `__record_id`, `__record_updated_at` y metadatos firmados Round-Trip. La plantilla de altas no requiere identificador ni versión. La cantidad canónica INTEGER sigue siendo la única editable; fuentes históricas exportadas y reconocidas son de solo lectura y sus cambios se ignoran. No se traducen columnas desconocidas por semejanza de nombre. Las hojas antiguas que no prueban una versión suficiente para actualizar requieren nueva exportación. El importador relee definición y versiones bajo el fence y locks existentes, conserva el TEXT inactivo y modifica únicamente campos editados; una reimportación idéntica no avanza updatedAt ni genera auditoría. No habilita edición de campos automáticos. Ver `PCORE-010-basic-excel-import.md`.

PANEL sigue leyendo el ID numérico configurado; métricas, relaciones, calendario y módulos exportables no se modifican. No hay copia TEXT→INTEGER para filas históricas.

## Publicación, configuración y rollback

Publicar código primero, con configuración antigua intacta. Releer metadata, cantidades y excepciones antes de activar mediante la acción administrativa, comparándolas con el plan revisado. Activar ambos campos en una transacción; no ejecutar cambios independientes con una ventana intermedia.

Rollback compatible: reabrir TEXT **opcional**, conservar INTEGER obligatorio, puente y valores. Admite registros nuevos que nunca tuvieron TEXT. Mientras el puente existe, el importador mantiene el alias fuera de sus campos editables aunque se reabra como opcional; las altas canónicas siguen funcionando. No restaurar la obligatoriedad antigua del TEXT ni reconstruirlo desde el INTEGER; tampoco sobrescribir discrepancias históricas. Esta reversión puede volver a mostrar dos campos y requiere revisión explícita de la interfaz.

El código anterior desconoce el puente: con TEXT opcional e INTEGER obligatorio admite altas/ediciones canónicas, pero no traduce comandos antiguos sólo-TEXT pendientes. Un rollback completo de código mientras existan tales escritores/comandos no satisface la compatibilidad; conservar el puente hasta retirarlos o pausar la activación. Nunca marcar rechazados como sincronizados ni descartar pendientes para permitir rollback. No hay migración SQL que revertir.

## Evidencia

Pruebas unitarias y PostgreSQL opt-in (`RUN_INTEGER_REPLACEMENT_POSTGRES_TESTS=1`, exclusivamente `127.0.0.1/lot_quantity_isolated`), contraste base/candidato y evidencia ampliada en backups de la transición. Los fallos originales de arnés/compilación y los incidentes históricos no se declaran resueltos por estos pases. No se acredita impacto productivo ni Safari/native.

## Metadata para resolución explícita Client

La definición API autorizada relee también campos inactivos para resolver por ID el origen configurado. El serializador continúa publicando sólo inputs activos y añade al config del INTEGER integerReplacement version1/sourceFieldId/source (id,key,name,type). El descriptor de lectura no cambia config persistida, obligatoriedad, permisos ni el conjunto de campos editables. No se expone un campo de otra entidad o sin vínculo configurado. Es una corrección de la omisión de metadata del candidato72199, que se conserva por separado. Publicar esta capacidad y Client antes de activar; no hay décima operación de configuración ni cambio de escritura Core.

## Revisión protegida de activación

El editor y el servicio comparten la representación esperada por ámbito/IDs. Una revisión ausente o diferente aborta con explicación, sin refrescarla automáticamente ni aplicar cambios parciales. La comparación sucede dentro del fence exclusivo y transacción existentes. Contrato y límites: [INTEGER_REPLACEMENT_ACTIVATION_REVIEW.md](INTEGER_REPLACEMENT_ACTIVATION_REVIEW.md).
