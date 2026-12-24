# Propiedad de tareas y revisión de arquitectura

## Cómo se determina el propietario

El cliente envía el título, la descripción y, opcionalmente, la planificación. El adaptador de Spring Security registrado en
`CurrentUserConfiguration` lee la identidad del JWT autenticado en cada operación. Implementa el
puerto `CurrentUser`. La aplicación pasa ese UUID como actor a los puertos de persistencia.
Una tarea personal pertenece a quien la crea. Desde V8, la tarea de un proyecto pertenece al
propietario de ese proyecto, aunque la cree un editor invitado. La entidad `Task` conserva
el propietario inmutable y su identidad sigue definida por el identificador de tarea.

| Operación | Regla comprobada |
| --- | --- |
| Crear | El servidor resuelve el propietario, el permiso de escritura y el estado del proyecto. |
| Consultar | La tarea debe pertenecer al actor o a un proyecto al que tenga acceso. |
| Listar | Se comprueba el acceso antes del orden, los agregados y la paginación. |
| Editar, planificar, cambiar prioridad y completar | Se bloquea la tarea y se comprueba la membresía vigente del colaborador dentro de la transacción. |
| Enviar a la papelera o restaurar | El propietario o un editor pueden hacerlo. El servidor valida el estado previo. |
| Cambiar la asignación de una tarea existente | Solo el propietario puede moverla a otro proyecto propio o dejarla sin proyecto. |

Una petición anónima recibe 401. Para una cuenta autenticada, una tarea fuera de su alcance y una
inexistente producen el mismo 404. Un lector que intenta modificar una tarea compartida recibe 403. Así se evita confirmar la existencia de recursos
privados. La API de perfiles conserva su contrato de 403 para perfiles ajenos.

## Persistencia y migración

V4 añade `tasks.owner_id` obligatorio con referencia a `users.id` y dos índices para
los listados por propietario con y sin estado. La clave foránea impide borrar un
usuario mientras conserve tareas. La desactivación mantiene los datos.

Si existen filas anteriores a V4, PostgreSQL rechazará el cambio por la restricción
NOT NULL. Antes de desplegar en una base con datos históricos se necesita una
asignación verificada por tarea y una migración por etapas. No hay propietario
predeterminado. Las pruebas de integración usan PostgreSQL desechable.

### Persistencia con Spring JDBC

Flyway mantiene el esquema. El cambio de tecnología de acceso no requiere alterar las tablas ni
reescribir migraciones aplicadas. Al arrancar se validan las migraciones. La compatibilidad entre
columnas, tipos SQL y mapeos se comprueba en PostgreSQL 17 mediante Testcontainers.

Las consultas de tareas activas incluyen la condición `VISIBLE` de `TaskAccess.kt` y `deleted_at IS NULL`. `update` obtiene la fila con
`FOR UPDATE` antes de ejecutar la operación de dominio y guardar el resultado en la misma transacción.
El guardado conserva la fecha de alta y restringe el reemplazo al propietario original de una fila
activa. Las etiquetas viajan como `text[]`, el vencimiento como `date` y las marcas de tiempo como
`timestamptz`. Las consultas de detalle leen el plan y las subtareas en una instantánea consistente.

`JdbcUserRepository` registra por correo único y cambia el nombre solo si siguen vigentes las
credenciales y la cuenta permanece activa. `LoginLookup` devuelve los datos de autenticación en
una sola consulta. Spring Security verifica la contraseña y `JdbcSessions` comprueba la versión
de las credenciales bajo bloqueo antes de abrir una sesión.

V8 añade una clave foránea compuesta para que `(project_id, owner_id)` siempre coincida con el proyecto. V9 guarda las preferencias personales. V10 incorpora la versión de tarea, el enlace entre ocurrencias, las reservas de creación y los avisos. Consulta la [matriz de permisos](../bloque-e-organizacion.md) y el [contrato de planificación](../bloque-e.md).

Las migraciones V11 y V12 añadieron las bandejas de eventos y el registro de entregas. En la fase 3, V13 a V15 gestionan la identidad de la entrega, el archivo de V12 y la hora de los avisos reprogramados. El [bloque 4.1](../fase-4-1.md) añade V16 para conservar el contexto de los eventos. Notificaciones tiene su propio historial con V1 y V2 para la separación y V3 para el contexto de la entrega. En el [bloque 4.2](../fase-4-2.md), V4 añade la hora observada de aceptación SMTP y distingue aplazamientos por permiso. Consulta los [contratos de recordatorios](contratos-recordatorios.md) y el [procedimiento de actualización](../fase-3.md#actualizar-desde-v12).

## Revisión del módulo 8

- El dominio conserva identidad, estado y reglas de título. Se puede probar sin Spring.
- Los casos de uso de tareas dependen de puertos. El adaptador de identidad lee el contexto
  de la petición en cada llamada, evitando compartir una cuenta entre peticiones.
- `JdbcTaskRepository` implementa las consultas y mutaciones de tareas con Spring JDBC.
  `JdbcPlanning` gestiona subtareas y restauración. `JdbcDashboard` consulta listados y agregados.
  Los tres reciben el UUID del actor. El adaptador en memoria solo se compila para pruebas.
- La validación JWT consulta el estado mediante `ActiveUserLookup`. El contrato está
  en `user.api` y su implementación en el adaptador de persistencia de usuarios.
- ArchUnit verifica las dependencias del dominio, la independencia del núcleo frente a
  Spring y persistencia, el aislamiento de tareas y el límite entre autenticación e
  infraestructura de usuarios. Estas reglas inspeccionan bytecode. El aislamiento
  de las consultas SQL se comprueba con pruebas de comportamiento independientes.

### Límites que conviene revisar al extender el sistema

La autorización para leer y editar perfiles se comprueba en `UserService` mediante el mismo puerto
`CurrentUser` que usan las tareas. Al incorporar otro adaptador, la identidad debe proceder de una
autenticación verificada por el servidor. La rotación de sesiones sigue unida al SQL transaccional de `JdbcSessions`. Si se añade
otro almacenamiento, habrá que compartir la política de rotación y verificar
sus garantías de concurrencia. El cierre de sesión conserva la vigencia restante
del JWT emitido, según el contrato del módulo 6.

## Verificación desde `backend/taskflow-api` con Docker activo

```powershell
.\gradlew.bat test --tests "*ArchitectureTest" --tests "*TaskApiTest" --tests "*PostgresTaskTest"
.\gradlew.bat test --rerun-tasks
```
