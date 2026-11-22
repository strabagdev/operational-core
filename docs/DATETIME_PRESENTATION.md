# Presentación de DATETIME en Core

La consulta genérica de registros usa la zona de presentación del contrato, elegida por un
ADMIN en el editor de contratos. UTC es el valor predeterminado y el fallback legado.
La fecha, hora, minutos y segundos se acompañan de zona explícita; en zonas distintas de
UTC se indican además nombre IANA y offset del instante. No depende de la zona del servidor.

Ejemplo UTC: `22-11-2026, 03:09:28 UTC`.
El mismo instante con America/Santiago: `22-11-2026, 00:09:28 America/Santiago (UTC-03:00)`.

Los listados y detalle usan deserializeEntityValue → formatPresentationDateTime; Creado,
Actualizado e historial usan el mismo formateador, conservando su significado de metadata.
DATE sigue como fecha sola, sin conversión de zona. TIME conserva HH:mm. Un DATETIME vacío
sigue vacío y nunca se completa desde auditoría, creación en servidor o medianoche.

Los milisegundos y el instante UTC permanecen íntegros en almacenamiento. La presentación
omite milisegundos sin redondear; ordenamiento, filtros y exportación ISO de Excel no cambian.
El editor conserva sus valores UTC y ahora lo etiqueta; no se añaden conversiones de entradas.
Las zonas específicas de Attendance/PANEL no se sustituyen ni se heredan del contrato.

Configuración, migración, compatibilidad y alcance: [CONTRACT_PRESENTATION_TIME_ZONE.md](./CONTRACT_PRESENTATION_TIME_ZONE.md).
