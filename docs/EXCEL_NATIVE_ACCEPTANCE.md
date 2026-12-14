# Aceptación ejecutada en Microsoft Excel nativo

Fecha: 2026-12-14. Worktree `/tmp/opco-excel-round-trip-main`, base main `55d8026`.
No hubo cambios de aplicación, commit, push, publicación ni acceso a datos productivos.

## Entorno comprobado

- WSL2 Ubuntu, kernel 6.18.58.1-microsoft-standard-WSL2, interoperabilidad Windows disponible.
- Microsoft Excel de escritorio **16.0, build 20625**, Windows **64 bits NT 10.00**.
- Separador decimal del Excel instalado: **coma**.
- COM desde PowerShell/.NET falla con `0x80029C4A TYPE_E_CANTLOADLIBRARY` al cargar la
  biblioteca de interoperabilidad. No se reparó ni modificó Office. Automatización nativa
  IDispatch mediante `cscript.exe`/VBScript sí funciona: versión, abrir, editar, guardar,
  ordenar, filtrar, pegar y cerrar. No es ExcelJS ni LibreOffice simulando Excel.
- Instancia propia invisible; macros deshabilitadas (`AutomationSecurity=3`), sin actualización
  de vínculos externos (`Workbooks.Open(...,0,...)`), eventos y avisos desactivados. Se cerraron
  los libros y la instancia creada; no se finalizaron procesos ajenos ni se cambió el registro.

## Resultados: 9/9

Los seis originales proceden del exportador/plantilla reales de OPCO, con datos exclusivamente
ficticios y firma de prueba pública. Se abrieron, guardaron como XLSX (formato 51), cerraron y
volvieron a abrir desde **Excel de escritorio**. Después se reimportó cada resultado mediante
`excel-round-trip.acceptance.postgres.test.ts`, reconstruyendo el baseline determinista para
cada ejecución sobre la base aislada `127.0.0.1:55437/opco_excel_round_trip`.

| Guardado por Excel | Verificación OPCO/PostgreSQL | Resultado |
| --- | --- | --- |
| `base.xlsx` | Cuatro retiros, snapshot completo de valores/IDs/versiones/relaciones idéntico; 0 altas, 0 actualizaciones, 0 auditorías | Pasó |
| `editables.xlsx` | Cantidad=7 y observación modificadas mediante COM; un retiro actualizado, dos cambios auditados, cero altas, demás valores/relaciones/filas exactos | Pasó |
| `readonly.xlsx` | Captura automática, calculado y referencia readonly manipulados en el archivo; originales intactos, snapshot idéntico, 0 escrituras/auditorías | Pasó |
| `concurrencia.xlsx` | Cantidad de Carla editada a 9 en Excel; versión persistida avanzada antes de importar; rechazo y snapshot concurrente intacto | Pasó |
| `tipos.xlsx` | 17 tipos y campo vacío, decimal/money exactos, 0/false, Unicode, CRLF, literal `_x0041_`, DATE, TIME, DATETIME y relación conservados; 0 escrituras/auditorías | Pasó |
| `plantilla.xlsx` | Plantilla tradicional de personas; exactamente una alta ficticia, cero actualizaciones | Pasó |
| `sort.xlsx` | Excel ordenó toda la tabla por Persona ASC; Ana pasó a primera fila con su ID. Reimportación con snapshot idéntico, 0 escrituras/auditorías/altas | Pasó |
| `filter.xlsx` | Excel aplicó Cantidad >=3 y ocultó realmente dos filas. Se importaron las cuatro filas; snapshot idéntico, 0 escrituras/auditorías/altas | Pasó |
| `paste.xlsx` | Copiar y PasteSpecial valores sobre la misma celda de cantidad, sin cambio semántico. Snapshot idéntico, 0 escrituras/auditorías/altas | Pasó |

COM verificó antes y después de guardar la existencia de la hoja `__opco_round_trip` en estado
veryHidden, notas de identidad y versiones, y el mismo número de hojas (dos exportadas, una
plantilla). El importador real verificó las firmas y baselines al reimportar; no se regeneró
ni suprimió la firma de los archivos guardados para hacer pasar las pruebas. Las comparaciones
de PostgreSQL abarcan IDs EAV, timestamps, valores originales y relaciones por targetRecordId.

La entidad representativa Retiro de Colaciones combina Persona RELATION, fechas de retiro,
INTEGER con fuente histórica inactiva, estado, observación, TIME, booleano, captura DATETIME
automática, MONEY calculado, readonly y orden configurable Fecha DESC/Captura DESC. Zona del
contrato: America/Santiago. La entidad de tipos incluye un instante cercano al cambio horario
chileno y fracciones de seis decimales, con separador decimal Windows coma.

## Reproducibilidad y archivos

Driver permanente: `scripts/test-excel-native.vbs`. Recibe directorio original y directorio de
salida Windows/UNC, que debe existir. Crea exclusivamente su instancia y sobrescribe sólo los
nueve nombres de salida dentro del directorio indicado. Ejemplo desde PowerShell:

```powershell
cscript.exe //nologo \\wsl.localhost\Ubuntu\tmp\opco-excel-round-trip-main\scripts\test-excel-native.vbs \\wsl.localhost\Ubuntu\tmp\opco-excel-round-trip-main\artifacts\excel-acceptance \\wsl.localhost\Ubuntu\tmp\opco-excel-round-trip-main\artifacts\excel-acceptance\native-excel
```

Desde WSL se ejecutó el mismo comando con rutas entre comillas. Las reimportaciones usan el
comando de [EXCEL_ACCEPTANCE.md](EXCEL_ACCEPTANCE.md), un archivo por ejecución. Para `sort`,
`filter` y `paste` se usa `EXCEL_ACCEPTANCE_CASE=base`; los otros seis tienen caso propio.

Kit completo accesible desde Explorador de Windows:

`\\wsl.localhost\Ubuntu\tmp\opco-excel-round-trip-main\artifacts\excel-acceptance`

Incluye los seis originales y ZIP base; `native-excel/` conserva los nueve XLSX guardados por
Excel y la evidencia COM/importación. `excel-native-acceptance.zip` empaqueta originales,
resultados, protocolo, driver y checksums. Es almacenamiento temporal WSL: copiarlo a una
ubicación permanente si se necesita retenerlo. No se escribió en Desktop/Documents ni se
modificaron archivos de Office o del usuario.

## Alcance, limpieza y veredicto

**Aprobada la aceptación nativa para esta versión y estos nueve escenarios.** La condición
pendiente de Microsoft Excel nativo de la integración anterior queda satisfecha para este
entorno. No se certifican todas las versiones Windows/Mac, idiomas o canales de Office; Excel
Mac y otras versiones no se ejecutaron. Tampoco se probó el tiempo de 5.000 filas con Excel
nativo ni ordenar sólo algunas columnas (eso puede reasignar valores a identidades). Las
pruebas anteriores de 5.000 filas y concurrencia PostgreSQL siguen siendo evidencia separada.

Los límites de texto/tamaño, necesidad de reexportar ciertos archivos antiguos y conservación
de hojas/notas siguen aplicando. La falla .NET no bloquea la aceptación por COM/IDispatch, pero
permanece como limitación de ese mecanismo particular de automatización del equipo.

El código de aplicación no cambió en esta aceptación, por lo que se mantienen los resultados
previos de lint/TypeScript/build y la suite general; no se presentan como reejecutados aquí.
Se verificaron nuevamente diff y preservación del checkout original: 479 archivos, índice y
estado Git idénticos. La base ficticia se limpió después de cada caso; la consulta final confirmó
0 organizaciones, 0 usuarios, 0 registros y 0 auditorías. El cluster temporal quedó apagado. No se usa el PostgreSQL del puerto
5432 ni datos reales.

Documentación y artefactos de esta aceptación añaden al inventario previo el presente informe
y el driver VBScript; se actualizan el protocolo y el estado de aceptación del informe de
integración. No cambia el contrato Excel ni ninguna funcionalidad de main.
