# Arquitectura hexagonal de TaskFlow

La API conserva el monolito modular de autenticación, usuarios y tareas. La [fase 3](../fase-3.md) separa los recordatorios por correo en [otra aplicación Spring Boot](../../backend/taskflow-notifications/README.md). Cada proceso tiene una base PostgreSQL 17 y límites hexagonales propios. El [cliente Angular](../../frontend/taskflow-web/ARQUITECTURA.md) habla con la API mediante HTTP.

En el [bloque G](../bloque-g.md), `LiveSocket` es un adaptador de entrada del módulo de tareas. El servicio de aplicación `LiveChanges` mantiene las suscripciones por cuenta y depende del puerto de salida `ChangeFeed`. Su adaptador JDBC recibe señales de PostgreSQL. Las lecturas y escrituras continúan pasando por los casos de uso HTTP existentes.

## Cómo leer el código

El siguiente diagrama representa dependencias del código. Las implementaciones externas conocen los contratos de la aplicación. Los casos de uso pueden ejecutarse sin iniciar Spring.

```mermaid
flowchart LR
  HTTP["Controladores y filtros HTTP"] --> A["Casos de uso"]
  JOB["Planificadores"] --> A
  WS["Canal WebSocket"] --> A
  A --> D["Dominio"]
  A --> P["Puertos de salida"]
  JDBC["Adaptadores JDBC"] -. implementan .-> P
  MAIL["Correo y seguridad"] -. implementan .-> P
  JDBC --> PG[("PostgreSQL 17")]
```

Empieza en [el paquete raíz de Kotlin](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow). Las reglas de dependencia se comprueban en [NotificationsArchitectureTest](../../backend/taskflow-notifications/src/test/kotlin/com/danidev/taskflow/architecture/NotificationsArchitectureTest.kt) y [ArchitectureTest](../../backend/taskflow-api/src/test/kotlin/com/danidev/taskflow/architecture/ArchitectureTest.kt).

| Módulo | De qué se ocupa | Cómo colabora con el resto |
| --- | --- | --- |
| `auth` | Autenticar, emitir, rotar y cerrar sesiones. | Sus adaptadores de seguridad y configuración consultan `user.api`. La aplicación recibe `CredentialVerifier` y `Sessions`. |
| `user` | Registro, perfil, códigos de cuenta, preferencias y credenciales. | Publica `LoginLookup` y `ActiveUserLookup` para autenticación y `NotificationRecipient` para el envío de avisos. Los datos internos de credenciales se mantienen fuera de las respuestas HTTP. |
| `task` | Tareas, planificación, recordatorios, proyectos, colaboración, etiquetas e historial. | Obtiene al actor mediante `CurrentUser`. Comprueba pertenencia, permisos y estado en el adaptador de persistencia. |
| `delivery` | Autorizar un intento y recibir su resultado. | Integra `task.api` y `user.api` detrás de dos rutas privadas para que Tareas y Usuarios sigan siendo independientes. |
| `shared` | Correo normalizado, zonas horarias, reloj, identidad activa, límites de intentos, medición de colas y coordinación de limpieza. | Define contratos que los módulos implementan. Desconoce las clases concretas de las funcionalidades. |
| `infrastructure` del paquete raíz | Configuración de OpenAPI. | Documenta la superficie HTTP. Los adaptadores de negocio permanecen junto a su módulo. |

En el segundo proceso, el paquete [notification](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification) recibe eventos, programa avisos, verifica permisos vía HTTP, coordina SMTP y publica recibos. Gradle compila en ambos JAR los [ajustes AMQP y la declaración de colas](../../backend/transport/kotlin/com/danidev/taskflow/transport/amqp). Solo los adaptadores de mensajería pueden usarlos. Cada servicio conserva sus modelos, su interpretación del JSON y sus reglas. Ambos comparten las [utilidades de prueba](../../backend/test-support) y se despliegan por separado.

El directorio `infrastructure/` **en la raíz del repositorio** contiene las herramientas de ejecución y operación. Cada carpeta `infrastructure` **dentro de Kotlin** contiene adaptadores y configuración de Spring.

## Qué pertenece a cada capa

| Paquete del módulo | Ejemplos | Responsabilidad |
| --- | --- | --- |
| `api` | `TaskMessage`, `ReminderLookup`, `NotificationRecipient` | Publicar contratos estables para otro módulo sin exponer adaptadores ni tablas. |
| `domain` | `Task`, `Plan`, `ProjectRole`, `User` | Estados, valores, transiciones e invariantes. |
| `application` | `CompleteTaskService`, `LoginService`, `ActivityHistory` | Coordinar una operación mediante contratos y modelos propios. |
| `application/port/input` | `LoginUseCase`, `EditTaskUseCase` | Exponer operaciones de entrada. Casos pequeños como `ActivityHistory` también pueden exponer métodos públicos directamente. |
| `application/port/output` | `TaskReader`, `TaskWriter`, `TaskTransitions`, `Sessions` | Pedir los datos o efectos que usa cada operación. |
| `infrastructure/adapter/input` | `TaskController`, `OperationalSecurity`, `ReminderWorker` | Traducir una petición o una señal del reloj a una operación. |
| `infrastructure/adapter/output` | `JdbcTaskRepository`, `JdbcSessions`, `SmtpReminderMailer` | Implementar SQL, transacciones, seguridad y envío de correo. |
| `infrastructure/configuration` | `TaskConfiguration`, `SecurityConfiguration` | Unir las implementaciones y los casos de uso mediante inyección de dependencias. |

Los paquetes aparecen cuando tienen una responsabilidad. Por ejemplo, la sesión usa un servicio y puertos específicos. En organización, cada subpaquete agrupa sus propios contratos de datos junto al caso que los utiliza.

## Cuatro recorridos

### Completar una tarea recurrente

1. `TaskController` traduce la petición a un comando y llama a `CompleteTaskUseCase`.
2. [CompleteTaskService](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/service/CompleteTaskService.kt) obtiene la identidad actual y pide a `TaskTransitions` cambiar el estado.
3. [JdbcTaskRepository](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/JdbcTaskRepository.kt) bloquea la fila, comprueba el acceso vigente y aplica la operación de dominio. `Task.complete()` y `Task.nextOccurrence()` determinan el resultado.
4. El evento de finalización, la actividad, la cancelación de los avisos y la posible sucesora se confirman con la tarea. Si falla la escritura del evento se revierte toda la operación.

### Entregar un recordatorio

1. `JdbcReminders` escribe el aviso. El disparador de V11 registra el alta o la cancelación en `task_event_outbox`. Así se capturan también los cambios de identidad por una nueva fecha, la salida de un miembro y la eliminación de una tarea.
2. [PublishTaskEvents](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/PublishTaskEvents.kt) reserva los eventos en orden por tarea. El adaptador `RabbitTaskPublisher` espera que [RabbitMQ](eventos-rabbitmq.md) confirme el mensaje. `RabbitTaskListener` entrega cada evento a [ScheduleNotifications](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/ScheduleNotifications.kt).
3. [DispatchReminders](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/DispatchReminders.kt) reserva el envío y solicita [la autorización privada](api-interna-recordatorios.md). Solo tras confirmarla y validar la reserva contacta con SMTP. El adaptador clasifica el resultado. El dominio limita los intentos.
4. Una transacción registra el resultado y el recibo pendiente. `PublishReceipts` informa del resultado a `delivery` y Tareas actualiza el estado visible en [Angular](contratos-recordatorios.md). Las [reglas de reintento y revisión](../operations/notificaciones-smtp.md) distinguen el fallo confirmado de la respuesta incierta.

### Leer el historial de un proyecto

`ActivityController` delega en [ActivityHistory](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/organization/activity/ActivityHistory.kt). Solo recibe `CurrentUser` y `ActivityReader`. `JdbcActivity` filtra por visibilidad antes de paginar. Una fila adicional determina si existe otra página.

| Área de organización | Entrada | Operación | Adaptador JDBC |
| --- | --- | --- | --- |
| Proyectos | `ProjectController` | `Projects` | `JdbcProjects` |
| Etiquetas | `TagController` | `Tags` | `JdbcTagCatalog` |
| Colaboración | `CollaborationController` | `Collaboration` | `JdbcCollaboration` |
| Historial | `ActivityController` | `ActivityHistory` | `JdbcActivity` |

Las reglas de ArchUnit mantienen independientes los cuatro casos de uso e impiden que sus controladores usen directamente los contratos de persistencia. Cada módulo conserva en privado sus adaptadores y su configuración de Spring. `OrganizationSession` y `JdbcOrganizationTransaction` coordinan las escrituras y registran al autor. La [matriz de permisos](../bloque-e-organizacion.md) recoge el comportamiento visible.

### Iniciar sesión

Los controladores de navegador y JSON comparten [LoginService](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/auth/application/service/LoginService.kt). El caso valida la entrada y normaliza únicamente el correo. `CredentialVerifier` comprueba las credenciales. `JdbcSessions` vuelve a comprobar la versión de credenciales bajo bloqueo antes de abrir la sesión. En Angular, `X-TaskFlow-Web` selecciona el flujo de cookie HttpOnly y Secure. La API conserva el flujo JSON de los demás clientes.

`OperationalSecurity` gestiona las condiciones HTTP y las métricas. `AccessAttempts` decide si se admite otro intento y registra el evento mediante `AttemptStore`. La limpieza programada llama a `PurgeExpiredRecords` y cada módulo retira sus propios registros caducados.

### Observabilidad en los adaptadores

El [bloque 4.1](../fase-4-1.md) concentra el SDK de OpenTelemetry y sus exportadores en `backend/transport`. Los adaptadores HTTP, AMQP, JDBC y SMTP enlazan el contexto en cada frontera. `DeliveryClaim` agrupa la reserva de dominio y los datos de correlación del puerto. `DeliveryMetrics.observe` ejecuta el intento en el contexto del registro reclamado. El núcleo se ocupa del permiso, el presupuesto de intentos y el resultado.

Las dos suites de ArchUnit prohíben dependencias del SDK y de `transport.telemetry` desde dominio, aplicación y contratos publicados. Los [nombres y resultados de los tramos](trazas-adaptadores.md) son técnicos y no alteran el JSON v1 ni la decisión de envío.

## Cómo añadir un caso de uso

1. Elige el módulo propietario y escribe un ejemplo del comportamiento esperado. Si cambia una regla de negocio, pruébala en el dominio.
2. Implementa la operación en `application` con las dependencias mínimas. Para una nueva consulta de tareas, empieza por `TaskReader`. Conserva un límite transaccional explícito cuando debas bloquear y escribir juntos.
3. Implementa el adaptador, con parámetros SQL y filtros de autorización antes de paginar. Un cambio de esquema lleva una migración nueva. Conserva intactas las migraciones publicadas en cada servicio.
4. Conecta los componentes en la configuración del módulo. Comprueba el contrato HTTP, el acceso de otra cuenta y la integración con PostgreSQL real.
5. Actualiza el contrato y el cliente si corresponde. Desde la raíz ejecuta `npm test`.

## Límites operativos

Los dos servicios se prueban y empaquetan por separado. La API confirma la creación de una tarea con su base local. Una interrupción de RabbitMQ acumula filas pendientes en esa base. Si se detiene Notificaciones, el broker conserva el trabajo publicado. Si se detiene la API, el servicio puede recibir eventos y conservar recibos, pero necesita una nueva autorización para cada intento de correo.

La [hoja de ruta](../fase-3.md) deja para la fase 4 los objetivos de servicio, la alta disponibilidad y la operación con un proveedor de producción.

## Referencias

- [Organización del código en Spring Boot](https://github.com/spring-projects/spring-boot/blob/main/documentation/spring-boot-docs/src/docs/antora/modules/reference/pages/using/structuring-your-code.adoc)
- [Verificación de dependencias de Spring Modulith](https://github.com/spring-projects/spring-modulith/blob/main/src/docs/antora/modules/ROOT/pages/verification.adoc). TaskFlow usa ArchUnit para estas comprobaciones.
- [Acceso con JdbcTemplate](https://github.com/spring-projects/spring-framework/blob/main/framework-docs/modules/ROOT/pages/data-access/jdbc/core.adoc) y [transacciones de Spring](https://github.com/spring-projects/spring-framework/blob/main/framework-docs/modules/ROOT/pages/data-access/transaction/declarative/annotations.adoc)
