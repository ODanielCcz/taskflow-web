# TaskFlow API

API de tareas, proyectos compartidos, preferencias, actividad y sesiones. Se ejecuta con Kotlin sobre Java 21, Spring Boot, Spring JDBC con `JdbcTemplate` y PostgreSQL 17.

El [inicio del monorepo](../../README.md) levanta el entorno completo. Consulta [arquitectura hexagonal](../../docs/architecture/monolito-hexagonal.md), [contratos del bloque E](../../docs/bloque-e.md) y [organización y permisos](../../docs/bloque-e-organizacion.md).

## Trabajar con el backend

Si tienes datos previos, sigue [la actualización de fase 3](../../docs/fase-3.md#actualizar-desde-v12) antes de iniciar la API. En una instalación nueva, con Node 24, JDK 21 y Docker activos, el siguiente comando en la raíz del monorepo levanta las dos bases PostgreSQL, RabbitMQ, Mailpit, la API y [Notificaciones](../taskflow-notifications/README.md) y crea las claves locales.

```bash
npm run start:api
```

El perfil local conecta con PostgreSQL en `127.0.0.1:55432` y escucha en `127.0.0.1:8080`. Comprueba `curl -fsS http://127.0.0.1:8080/actuator/health`. La documentación está en `/swagger-ui/index.html` y `/v3/api-docs`. Mailpit escucha en `127.0.0.1:1025` y muestra los mensajes de prueba en http://127.0.0.1:8025. Desde la raíz ejecuta `npm stop` para detener los servicios locales y conservar los volúmenes.

## Estructura

Los módulos viven en `src/main/kotlin/com/danidev/taskflow`. El dominio expresa las reglas del negocio y la aplicación ofrece casos de uso. Spring enlaza los adaptadores HTTP, JDBC, correo y seguridad con los puertos que implementan.

- Sigue la edición de una tarea desde `PlanningController.edit` por `EditTaskService` hasta `JdbcTaskRepository.update`. La comparación de versiones y la escritura se ejecutan bajo un bloqueo de fila.
- Para estudiar la recurrencia, sigue `CompleteTaskService` hasta `Task.nextOccurrence` y `JdbcTaskRepository.complete`. La tarea, la sucesora y el evento `TaskCompleted` se escriben en la misma transacción.
- `ActivityController` llama a `ActivityHistory`. El lector `JdbcActivity` filtra los eventos visibles antes de paginar.
- `task` publica cambios con `TaskEventWorker`, `PublishTaskEvents` y `RabbitTaskPublisher`. [RabbitMQ](../../docs/architecture/eventos-rabbitmq.md) entrega los eventos persistentes al otro servicio.
- `delivery` ofrece [dos rutas privadas](../../docs/architecture/api-interna-recordatorios.md) para verificar permisos y guardar el resultado. No se exponen en OpenAPI. El servicio de notificaciones gestiona SMTP para recordatorios. La API sigue enviando códigos de cuenta.
- El registro pasa de `UserController` a `UserService` y `JdbcUserRepository.insert`. La restricción de correo único de PostgreSQL resuelve los registros simultáneos.
- Para cambiar el esquema agrega una migración en `src/main/resources/db/migration`. La [guía de persistencia](../../docs/architecture/modulos-7-8.md) explica la asignación de propietario en instalaciones antiguas.

## Páginas del tablero

`GET /api/tasks/page?size=30` devuelve `items`, `hasMore` y, si quedan tareas, `nextCursor`. Para continuar, conserva los filtros y el tamaño y envía `cursor` en lugar del número de página. Los clientes existentes pueden seguir usando `page`. La posición es opaca y queda ligada a la cuenta. Si se rechaza con HTTP 400, vuelve a consultar la primera página.

`Dashboard` solicita una fila adicional a `DashboardReader` y delega la firma en `TaskCursors`. El adaptador `JdbcDashboard` comprueba permisos y orden en una sola sentencia con parámetros. El [bloque F](../../docs/bloque-f.md) explica la migración V17, la búsqueda literal y las mediciones por operación.

## Colaboración en tiempo real

[LiveChanges](src/main/kotlin/com/danidev/taskflow/task/application/LiveChanges.kt) comparte una lectura del puerto `ChangeFeed` entre los usuarios conectados. [JdbcChangeFeed](src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/JdbcChangeFeed.kt) utiliza PostgreSQL `LISTEN` con una conexión del pool mientras haya suscripciones. [V18](src/main/resources/db/migration/V18__live_changes.sql) emite avisos al confirmar los cambios.

El canal `/api/live` acepta una sola credencial de acceso como primer mensaje. Envía únicamente señales. Todo dato y toda escritura pasan por la autorización HTTP habitual. El campo adicional `task` de `GET /api/tasks/{id}/plan` permite refrescar el detalle con la versión y el permiso de edición de la misma consulta. El [bloque G](../../docs/bloque-g.md) documenta el protocolo, los límites, la actualización del proxy y las pruebas.

## Observabilidad

[HttpTelemetryFilter](src/main/kotlin/com/danidev/taskflow/infrastructure/HttpTelemetryFilter.kt) inicia las operaciones HTTP antes de limitar intentos y comprobar credenciales. Las solicitudes públicas ignoran cualquier padre externo. Las dos rutas privadas solo admiten un `traceparent` tras validar la clave de servicio. La respuesta anuncia `X-Trace-Id` si la operación fue seleccionada para exportar.

[V16](src/main/resources/db/migration/V16__trace_outbox_publications.sql) conserva el contexto de la transacción cuando un disparador agrega un evento a la bandeja. El publicador recupera esa información incluso si cambia de hilo o de proceso. La [guía de observabilidad](../../docs/fase-4-1.md) explica cómo verificarlo.

## Verificación

Desde `backend/taskflow-api` con Docker activo

```bash
bash gradlew check jacocoTestReport bootJar
bash gradlew test --tests '*ArchitectureTest'
```

Las pruebas de integración usan PostgreSQL y RabbitMQ reales mediante Testcontainers. El prefijo de pruebas `jdbc:tc:taskflowpg:` selecciona un proveedor que permite hasta tres intentos de inicio del contenedor. Con ello Docker puede resolver colisiones de puertos. Las pruebas se ejecutan una sola vez. Los informes quedan en `build/reports` y el ejecutable en `build/libs/taskflow.jar`. Para validar el cliente contra este backend, ejecuta `npm run test:e2e` en la raíz.
