# Activación con definición revisada

La acción administrativa enlaza al formulario la revisión de los campos TEXT e
INTEGER que mostró el servidor. El ID, ámbito y representación común incluyen sus
propiedades escalares, configuración, opciones y fechas de revisión. No incluye
valores de registros, cantidades, credenciales ni una autorización nueva.

Al confirmar, el servicio comprueba administrador y toma el fence exclusivo ya
existente de EntityType. Dentro de esa misma transacción relee ambos campos y
compara su definición completa con la revisión recibida, antes del conteo de
precondiciones y de la primera escritura. Objetos JSON con distinto orden de claves
son equivalentes; valores, actividad, nombre, tipo, opciones y revisión diferentes
no lo son. Una fuente ajena no entra en la revisión seleccionada.

Una revisión ausente, otro ámbito o cualquier cambio de los campos aborta sin
escrituras parciales. El error identifica el campo anterior/numérico y propiedades
que cambiaron; no imprime sus valores ni reemplaza la expectativa. No hay retry
automático. El administrador debe revisar la definición nueva y confirmar otra vez.
Recargar explícitamente el editor prepara otra revisión; no fuerza la activación.
Las pestañas del editor anteriores al cambio no tienen una revisión válida y no
pueden activar por omitirla.

No se crean motor, cola o bloqueo paralelos. Los editores/escritores soportados
comparten el fence; una edición no puede intercalarse entre comparación y commit.
Las operaciones administrativas directas que ignoren ese protocolo no quedan
acreditadas por esta prueba. No cambia el escritor de registros ni su idempotencia.

Con una definición idéntica se aplican las mismas nueve operaciones ya revisadas,
en una transacción, sin copiar ni recalcular cantidades. Los registros, relaciones,
PANEL, auditoría histórica y comandos pendientes permanecen intactos.

La publicación sigue Core → Client → adopción verificada por pestaña/dispositivo
conocido → releer/respaldar precondiciones → comparación protegida y activación.
El código del Client no garantiza adopción de pestañas antiguas por publicar.
Tras activar no debe restaurarse TEXT obligatorio: conservar puente e INTEGER
obligatorio es contingencia compatible, no rollback completo al código anterior.
Véase INTEGER_FIELD_REPLACEMENT.md y la revisión conjunta conservada en backups.
