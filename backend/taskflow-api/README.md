# TaskFlow API

API de tareas, proyectos compartidos, preferencias, actividad y sesiones. Se ejecuta con Kotlin sobre Java 21, Spring Boot, Spring JDBC con `JdbcTemplate` y PostgreSQL 17.

El [inicio del monorepo](../../README.md) levanta el entorno completo. Consulta [arquitectura hexagonal](../../docs/architecture/monolito-hexagonal.md), [contratos del bloque E](../../docs/bloque-e.md) y [organización y permisos](../../docs/bloque-e-organizacion.md).

## Trabajar solo con la API

Si tienes datos previos, sigue [la actualización desde V10](../../docs/fase-2.md#actualizar-desde-v10) antes de iniciar la API. En una instalación nueva, con Node 24, JDK 21 y Docker activos, el siguiente comando en la raíz del monorepo levanta PostgreSQL, Mailpit y la API y crea las claves locales.

```bash
npm run start:api
```

El perfil local conecta con PostgreSQL en `127.0.0.1:55432` y escucha en `127.0.0.1:8080`. Comprueba `curl -fsS http://127.0.0.1:8080/actuator/health`. La documentación está en `/swagger-ui/index.html` y `/v3/api-docs`. Mailpit escucha en `127.0.0.1:1025` y muestra los mensajes de prueba en http://127.0.0.1:8025. Desde la raíz ejecuta `npm stop` para detener los servicios locales y conservar el volumen.

## Estructura

Los módulos viven en `src/main/kotlin/com/danidev/taskflow`. El dominio expresa las reglas del negocio y la aplicación ofrece casos de uso. Spring enlaza los adaptadores HTTP, JDBC, correo y seguridad con los puertos que implementan.

- Sigue la edición de una tarea desde `PlanningController.edit` por `EditTaskService` hasta `JdbcTaskRepository.update`. La comparación de versiones y la escritura se ejecutan bajo un bloqueo de fila.
- Para estudiar la recurrencia, sigue `CompleteTaskService` hasta `Task.nextOccurrence` y `JdbcTaskRepository.complete`. La tarea, la sucesora y el evento `TaskCompleted` se escriben en la misma transacción.
- `ActivityController` llama a `ActivityHistory`. El lector `JdbcActivity` filtra los eventos visibles antes de paginar.
- `task` publica eventos mediante `TaskEventWorker` y `PublishTaskEvents`. `notification` recibe cada evento en `ScheduleNotifications` y guarda el identificador del evento y la operación en una sola transacción.
- `ReminderWorker` activa `DispatchReminders`. El puerto `DeliveryQueue` coordina la reserva y la comprobación de [los permisos vigentes](../../docs/architecture/contratos-recordatorios.md). `SmtpReminderMailer` contacta con SMTP cuando ya se liberaron los bloqueos. Consulta [las migraciones V11 y V12](../../docs/fase-2.md) y [cómo observar y recuperar las colas](../../docs/operations/notificaciones-smtp.md).
- El registro pasa de `UserController` a `UserService` y `JdbcUserRepository.insert`. La restricción de correo único de PostgreSQL resuelve los registros simultáneos.
- Para cambiar el esquema agrega una migración en `src/main/resources/db/migration`. La [guía de persistencia](../../docs/architecture/modulos-7-8.md) explica la asignación de propietario en instalaciones antiguas.

## Verificación

Desde `backend/taskflow-api` con Docker activo

```bash
bash gradlew check jacocoTestReport bootJar
bash gradlew test --tests '*ArchitectureTest'
```

Las pruebas de integración usan PostgreSQL real mediante Testcontainers. El prefijo de pruebas `jdbc:tc:taskflowpg:` selecciona un proveedor que permite hasta tres intentos de inicio del contenedor. Con ello Docker puede resolver colisiones de puertos. Las pruebas se ejecutan una sola vez. Los informes quedan en `build/reports` y el ejecutable en `build/libs/taskflow.jar`. Para validar el cliente contra este backend, ejecuta `npm run test:e2e` en la raíz.
