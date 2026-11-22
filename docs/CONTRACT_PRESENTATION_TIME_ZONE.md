# Zona de presentación por contrato en Core

Configuración opcional al administrar el contrato: `Contract.presentationTimeZone`.
Es una zona IANA elegida explícitamente por un ADMIN. Valor inicial y compatibilidad: UTC.
No había una preferencia general equivalente: la zona de catálogos de programación,
captureTime o calendario operativo pertenece a otra semántica y no se reutiliza para esto.

## Editor

Configuración → Contratos → Editar contrato → Fechas y horas de Core → Zona de presentación.
También: Contrato → Configuración → Fechas y horas → Configurar zona (abre el mismo editor).
El input ofrece catálogo IANA, admite elección explícita, valida en navegador y servidor y
muestra una vista previa, junto al MISMO instante ISO UTC. No se edita JSON ni código.
La selección inválida no se guarda. Permisos y auditoría reutilizan contract-admin.
Un formulario anterior que omite presentationTimeZone no restablece una selección existente.

Ejemplo que se podrá elegir, no aplicado: America/Santiago. Para 2026-11-22T03:09:28.241Z,
la consulta muestra `22-11-2026, 00:09:28 America/Santiago (UTC-03:00)`.
Los segundos se presentan sin am/pm; los milisegundos permanecen en almacenamiento.
El offset se calcula para cada instante, incluyendo cambios de horario y zonas fraccionarias.

## Alcance

- Core, dentro de un contrato: metadata Creado/Actualizado de contrato y registros, actividad
  e historial de auditoría, Actualizado de entidades y del contrato en administración global.
- Valores DATETIME en consulta genérica: listados, detalle y captura automática de sólo lectura.
- Comparte formatPresentationDateTime; no depende del TZ del servidor/navegador.
- DATE sigue siendo fecha sola; TIME conserva HH:mm. No se convierte el día operativo.
- Attendance, STATE_UPDATE, PANEL/REPORT y sus zonas/configuración particulares no heredan esta
  preferencia. Los consumidores Client no reciben una política temporal nueva.
- Entradas DATETIME conservan los valores UTC que tenía el editor; se etiquetan como tales.
  No se añade edición en hora local ni se cambia su parser. Hidden/ISO de captura automática
  permanece intacto. Filtros, consultas, orden por instante, importaciones y Excel ISO no cambian.
- Metadata global de organización/aplicaciones sin contrato queda fuera de esta preferencia.

No altera timestamps, DATE, valores, identidad, captura, relaciones, idempotencia, sync,
pendientes ni históricos. Guardar la preferencia posteriormente sólo actualiza el contrato y
su auditoría administrativa habitual; no reescribe EntityRecord/EntityValue. No rellena capturas.
No copia zonas de experiencias ni modifica AppViews. Cambiar una zona cambia la lectura visual,
no la ocurrencia del evento. La invalidación existente de metadata/autorización sigue su curso.

## Migración y transición

Migración aditiva propuesta 20261122000100_contract_presentation_time_zone:
ADD COLUMN presentationTimeZone TEXT NOT NULL DEFAULT 'UTC' en Contract. No UPDATE de registros.
Prisma debe generarse con el nuevo esquema. Aplicar la migración en entorno autorizado antes
de arrancar el código nuevo: Prisma selecciona la columna. preDeploy de Railway ejecuta migrate
deploy; NO publicar sin aprobar esa migración. El ensayo local no autoriza producción.

Core anterior puede seguir funcionando conservando la columna aditiva; no eliminarla para
revertir una presentación. Para volver a UTC, un ADMIN puede elegir UTC en el mismo editor.
No se restauran DB ni se transforman históricos. UTC sigue siendo el fallback de lecturas
legadas sin preferencia. Una configuración persistida inválida se presenta en UTC; el editor
muestra el error y exige una selección válida, sin corrección automática productiva.

Misceláneos sigue sin modificar ni activar. Antes de una publicación futura se revalidará
el contrato y se elegirá America/Santiago por el editor autorizado, con respaldo vigente.
Esto es independiente de captureTime/calendario, su ventana operativa y revisión de dispositivos.
