# Attendance: procedencia de creación para presentación local

Extensión aditiva de GET Attendance (items/current, dailyRecords y latest): `creationCommand` opcional v1 contiene clientRequestId, recordId, subjectRecordId, contractId, appViewId, targetEntityTypeId y fecha de la lectura autorizada.

Se consulta por lote la idempotencia completada de creación STATE_UPDATE de la misma aplicación autenticada, contrato, AppView, entidad y registros ya leídos con sus permisos existentes. Se comprueban IDs de AppView/registro/persona del resultado persistido. Actualizaciones, resultados malformados y creaciones ambiguas no acreditan procedencia. No se agrega autorización, endpoint de escritura, migración ni tratamiento de conflictos. No se exponen cuerpos de comandos.

Esta procedencia permite a Client conservar una única fila local pendiente mientras su HTTP permanece retenido aunque Core ya tenga el registro. Nunca equivale a recibo durable local ni confirma la outbox. Core compatible debe preceder al Client; si la procedencia falta no se adivina el vínculo por persona/fecha. No se ha validado en producción.
