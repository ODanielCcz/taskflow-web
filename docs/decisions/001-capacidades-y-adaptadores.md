# ADR 001 · Autorizar en la API y publicar capacidades por recurso

Estado aceptado para el bloque I.

## Contexto

La misma tarea puede aparecer en una página, en un resultado de búsqueda y en el panel abierto. Un cambio de rol puede llegar mientras la web aún espera una de esas respuestas. Antes, distintas consultas SQL decidían si se podía editar y Angular reinterpretaba el rol y el archivo del proyecto.

## Decisión

La política pura `TaskPermissions` vive en la aplicación de tareas. Calcula las acciones del actor sobre el proyecto, el miembro y la tarea. Los permisos describen el acceso del actor en el momento de la lectura. Las invariantes de la tarea, como impedir una segunda finalización, siguen en el dominio.

1. El adaptador JDBC selecciona solo filas visibles y lee el rol en la misma consulta. Los filtros de propietario y pertenencia siguen cerca de los datos. Una fila invisible nunca se convierte en una tarea de solo lectura.
2. En una escritura, el adaptador bloquea las filas, invoca la política y guarda dentro de la misma transacción. El orden de las comprobaciones conserva los errores de acceso y evita revelar si un proyecto ajeno está archivado.
3. El puerto `TaskReader` devuelve un resultado inmutable para el actor. MapStruct genera las proyecciones en los adaptadores. El núcleo desconoce el procesador de anotaciones. Los comandos mantienen las entidades de dominio y las operaciones con bloqueo.
4. El cliente presenta las capacidades. Hace menos permisiva una respuesta antigua cuando el catálogo confirma una baja. Un permiso nuevo requiere datos actualizados. Los DTO de escritura solo contienen campos editables, identificadores y controles de concurrencia.
5. La coordinación de pantalla tiene la vida de la página. `DeskFacade` recibe la consulta y una función que lee el destino vigente. El componente conserva foco, teclado, rutas y referencias DOM.

## Alternativas consideradas

- Replicar una tabla de roles en TypeScript obligaría a coordinar cada cambio con todos los clientes y sus versiones almacenadas.
- Consultar permisos con otra petición por tarea dejaría un intervalo en que los datos y el permiso podrían proceder de estados diferentes. También aumentaría las consultas al paginar.
- Llevar las comprobaciones fuera de la transacción permitiría que una revocación se intercalase entre la comprobación y la escritura.
- Un único almacén global para el escritorio prolongaría la vida de búsquedas y ediciones al cambiar de pantalla. Los almacenes actuales permiten probar cancelación, paginación y selección por separado.

## Consecuencias y evolución

Las respuestas son algo mayores y la compilación de la API incluye kapt. Una acción nueva requiere actualizar la política, el contrato y sus pruebas. No se añaden tablas, dependencias de ejecución entre servicios ni peticiones de permisos por fila.

Despliega primero la API. La web anterior sigue recibiendo `role` y `editable`. Si una versión antigua de la API no devuelve capacidades de proyecto o miembro, la web nueva oculta esas acciones. Para revertir, restaura primero el cliente compatible. Los borradores personales siguen disponibles. Al recuperar la conexión, el servidor comprueba de nuevo la petición.

Las verificaciones están en [el recorrido del bloque I](../bloque-i.md). Para modificar la semántica de archivo, conviene partir de la matriz de permisos y de los casos de PostgreSQL antes de cambiar una vista.
