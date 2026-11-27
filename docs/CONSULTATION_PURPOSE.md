# Función de PANEL — configuración opcional local

El editor de experiencias PANEL incluye «Función de la experiencia»: sin clasificar,
Operativo o Análisis. Persiste opcionalmente `purpose: OPERATIONAL | ANALYSIS` en el JSON
existente; no necesita migración ni clasifica datos/configuraciones automáticamente.
Los editores antiguos que omiten el control conservan el propósito previamente guardado.
La elección explícita sin clasificar retira sólo esta propiedad. Valores desconocidos
son inválidos. Nombre, contenido, KPI, rol y contrato no determinan la clasificación.

El Client aplica además la decisión de que REPORT TABLE/MATRIX son análisis. No se agrega
propiedad a REPORT ni se altera su cálculo. CURRENT_STATUS/LATEST_BY_RELATION conservan
su comportamiento. La API serializa purpose junto a PANEL y su revisión de configuración;
los permisos habituales siguen autorizando lectura y edición. No es un control por rol.

Publicación futura: Core compatible, después Client, después revisión explícita de PANEL.
Este trabajo no publica ni marca experiencias reales. Un Client anterior puede seguir
permitiendo análisis offline hasta actualizarse. No se promete ejecución servidor de esa
política ni actualización de una pestaña que ya esté abierta/offline.

Rollback Core anterior requiere retirar/restaurar la metadata purpose de PANEL antes,
pues su parser estricto no la conocía; conservar Core compatible si ya hay configuraciones
clasificadas. No se modifican registros, relaciones, cantidades, DATE/DATETIME ni pendientes.
La caché local y reutilización online validada son capacidades distintas de disponibilidad
analítica offline; el Client conserva la primera sin presentar snapshots no verificados.
