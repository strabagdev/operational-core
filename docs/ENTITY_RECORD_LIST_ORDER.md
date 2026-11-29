# Orden predeterminado del listado web

El listado `/app/contracts/:contractId/records/:entityTypeId` pertenece a la entidad,
no a un AppView. Su configuración opcional vive en `EntityType.recordListConfig`:

```json
{"version":1,"sort":[{"fieldId":"date-field-id","direction":"desc"},{"fieldId":"instant-field-id","direction":"desc"}]}
```

En Configuración del contrato → Entidades → entidad → **Orden predeterminado del
listado**, un administrador añade, reordena, cambia o quita criterios y guarda. No
se necesita editar JSON. El guardado sólo actualiza esa propiedad de la entidad;
no modifica registros, campos, fechas, capturas, turnos, comandos o políticas.

## Resolución y compatibilidad

- La ordenación temporal existente sigue en `sort`/`dir` de la URL. Un criterio
  temporal válido reemplaza el predeterminado en esa consulta, sin persistirlo.
  **Volver al predeterminado** elimina la elección temporal, conserva búsqueda y
  tamaño de página y vuelve a la primera página. Se muestra el orden activo.
- Sin configuración, con `null` o con lista vacía se conserva exactamente el
  predeterminado anterior: creación Core DESC e ID DESC. No hay inferencia por
  nombres, tipos DATE/DATETIME, naturaleza o calendario de una entidad.
- Un predeterminado compartido utiliza sus criterios en orden y finalmente ID
  ASC. Cada criterio coloca valores NULL al final en ambas direcciones. Un texto
  vacío no se transforma en NULL. No se añade un criterio oculto por nombre.
- La selección temporal de un solo campo conserva su desempate anterior por
  displayName ASC e ID ASC; las alternativas de metadata conservan su orden.
- Sólo se permiten campos activos, simples y disponibles en las mismas columnas
  visibles/primary que utiliza el ordenador existente. Se admiten TEXT, TEXTAREA,
  EMAIL, PHONE, URL, INTEGER, DECIMAL, MONEY, DATE, DATETIME, TIME, BOOLEAN y SELECT.
  RELATION, MULTISELECT, múltiples, FILE/IMAGE y otros tipos no se admiten. Los
  textos y SELECT conservan la comparación existente de PostgreSQL/etiquetas;
  TIME canónico HH:mm conserva su comparación cronológica.
- El servidor valida IDs dentro de la entidad autorizada, direcciones, versión y
  ausencia de duplicados. Si más adelante se elimina, oculta, desactiva o cambia
  un campo a un tipo incompatible, no interpreta parcialmente el predeterminado:
  muestra el motivo y usa creación DESC/ID DESC hasta revisar la configuración.
  El editor conserva las referencias no disponibles para revisión explícita.
- Se amplía el ordenador SQL existente: canales tipados de EntityValue, joins
  parametrizados por ID, ORDER BY completo antes de OFFSET/LIMIT. DATE/DATETIME se
  comparan por dateValue, no por texto de presentación ni por hora de recepción.
  No se convierte zona ni se recalculan datos. Una página no decide el orden del
  conjunto completo.
- La exportación web reutiliza el mismo predeterminado o elección temporal y la
  búsqueda. API de registros, selectores RELATION, Attendance, PANEL y REPORT no
  adoptan estos predeterminados: sus consultas/contratos conservan su alcance.

## Migración y reversión

`20261128000300_entity_record_list_config` sólo añade una columna JSONB nullable.
Requiere aplicar la migración antes de desplegar este Core; no contiene backfill,
UPDATE de registros, transformación o cambio de namespace. No se aplicó en
producción. Los contratos/entidades existentes quedan sin personalización.

Para revertir el código se conserva la columna y su metadata. El Core anterior
ignora la propiedad y vuelve a creación DESC/ID DESC; no borra valores ni toca
pendientes. No ejecutar un DROP COLUMN como parte del rollback. Al volver al
candidato se valida nuevamente la configuración contra los campos vigentes.

La propuesta específica de colaciones está separada en
`examples/record-list-colaciones.proposed.json`; no está aplicada. No es una regla
del motor. La recepción diferida y C-14 permanecen investigaciones separadas.

## Validación

Pruebas de parser/resolvedor, presentación de orden y retorno mediante URL,
permisos reales y seis integraciones PostgreSQL locales con entidades sintéticas:
105 filas y cinco páginas, recepción tardía, empates, valores nulos, exportación,
otra entidad con números/texto y revisión de un campo desactivado. La comparación
adicional de la evidencia histórica de 105 filas usa CTE de sólo lectura: no
inserta ni reescribe los retiros. Los resultados finales e inventario se entregan
en el informe de este lote; las limitaciones históricas no se declaran resueltas.
