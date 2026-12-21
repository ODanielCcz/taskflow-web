# Propiedad de tareas y revisión de arquitectura

## Cómo se determina el propietario

El cliente envía el título y la descripción. El adaptador de Spring Security registrado en
`TaskConfiguration` lee la identidad del JWT autenticado en cada operación. Implementa el
puerto `CurrentUser`. La aplicación pasa ese UUID a los puertos de persistencia y la entidad
`Task` lo conserva en una propiedad inmutable. El identificador de tarea sigue definiendo
la igualdad de la entidad. La autorización se comprueba por separado.

| Operación | Regla comprobada |
| --- | --- |
| Crear | El servidor asigna la identidad autenticada. |
| Consultar | La consulta combina el UUID de la tarea y el propietario. |
| Listar | El filtro por propietario precede al de estado, al orden y a la paginación. |
| Renombrar, describir y completar | La transacción bloquea únicamente la fila del propietario. |
| Eliminar | El borrado exige ambos identificadores y comprueba cuántas filas afectó. |

Una petición anónima recibe 401. Para una cuenta autenticada, una tarea ajena y una
inexistente producen el mismo 404. Así se evita confirmar la existencia de recursos
privados. La API de perfiles conserva su contrato de 403 para perfiles ajenos.

## Persistencia y migración

V4 añade `tasks.owner_id` obligatorio con referencia a `users.id` y dos índices para
los listados por propietario con y sin estado. La clave foránea impide borrar un
usuario mientras conserve tareas. La desactivación mantiene los datos.

Si existen filas anteriores a V4, PostgreSQL rechazará el cambio por la restricción
NOT NULL. Antes de desplegar en una base con datos históricos se necesita una
asignación verificada por tarea y una migración por etapas. No hay propietario
predeterminado. Las pruebas de integración usan PostgreSQL desechable.

## Revisión del módulo 8

- El dominio conserva identidad, estado y reglas de título. Se puede probar sin Spring.
- Los siete casos de uso dependen de puertos. El adaptador de identidad lee el contexto
  de la petición en cada llamada, evitando compartir una cuenta entre peticiones.
- El repositorio de Spring Data expone únicamente consultas acotadas al propietario.
  El adaptador en memoria conserva la propiedad al reconstruir las entidades.
- La validación JWT consulta el estado mediante `ActiveUserLookup`. El contrato está
  en la aplicación de usuarios y su implementación en persistencia.
- ArchUnit verifica las dependencias del dominio, la independencia del núcleo frente a
  Spring y persistencia, el aislamiento de tareas y el límite entre autenticación e
  infraestructura de usuarios. Estas reglas inspeccionan bytecode. El aislamiento
  de las consultas SQL se comprueba con pruebas de comportamiento independientes.

### Límites que conviene revisar al extender el sistema

La propiedad de perfiles se comprueba en el controlador HTTP. Si se añade otro
adaptador de entrada, conviene centralizar esa regla en los casos de uso. La
rotación de sesiones sigue unida al SQL transaccional de `JdbcSessions`. Si se añade
otro almacenamiento, habrá que compartir la política de rotación y verificar
sus garantías de concurrencia. El cierre de sesión conserva la vigencia restante
del JWT emitido, según el contrato del módulo 6.

## Verificación desde la raíz con Docker activo

```powershell
.\gradlew.bat test --tests "*ArchitectureTest" --tests "*TaskApiTest" --tests "*PostgresTaskTest"
.\gradlew.bat test --rerun-tasks
```
