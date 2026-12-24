# Arquitectura hexagonal de TaskFlow

El backend es un monolito modular. Un proceso Spring Boot ejecuta los módulos de autenticación, usuarios, tareas y notificaciones sobre una base PostgreSQL. Cada uno reúne las reglas y los casos de uso de su funcionalidad. El [cliente Angular](../../frontend/taskflow-web/ARQUITECTURA.md) se comunica con ellos mediante HTTP.

## Cómo leer el código

El siguiente diagrama representa dependencias del código. Las implementaciones externas conocen los contratos de la aplicación. Los casos de uso pueden ejecutarse sin iniciar Spring.

```mermaid
flowchart LR
  HTTP["Controladores y filtros HTTP"] --> A["Casos de uso"]
  JOB["Planificadores"] --> A
  A --> D["Dominio"]
  A --> P["Puertos de salida"]
  JDBC["Adaptadores JDBC"] -. implementan .-> P
  MAIL["Correo y seguridad"] -. implementan .-> P
  JDBC --> PG[("PostgreSQL 17")]
```

Empieza en [el paquete raíz de Kotlin](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow). Las reglas de dependencia se comprueban en [ArchitectureTest](../../backend/taskflow-api/src/test/kotlin/com/danidev/taskflow/architecture/ArchitectureTest.kt).

| Módulo | De qué se ocupa | Cómo colabora con el resto |
| --- | --- | --- |
| `auth` | Autenticar, emitir, rotar y cerrar sesiones. | Sus adaptadores de seguridad y configuración consultan `user.api`. La aplicación recibe `CredentialVerifier` y `Sessions`. |
| `user` | Registro, perfil, códigos de cuenta, preferencias y credenciales. | Publica `LoginLookup` y `ActiveUserLookup` para autenticación y `NotificationRecipient` para el envío de avisos. Los datos internos de credenciales se mantienen fuera de las respuestas HTTP. |
| `task` | Tareas, planificación, recordatorios, proyectos, colaboración, etiquetas e historial. | Obtiene al actor mediante `CurrentUser`. Comprueba pertenencia, permisos y estado en el adaptador de persistencia. |
| `notification` | Recibir eventos, programar avisos personales y procesar entregas SMTP. | Consume `task.api.event`, solicita información a `task.api` y `user.api` y comunica el resultado a `task.api.ReminderReceipts`. |
| `shared` | Correo normalizado, zonas horarias, reloj, identidad activa, límites de intentos, medición de colas y coordinación de limpieza. | Define contratos que los módulos implementan. Desconoce las clases concretas de las funcionalidades. |
| `infrastructure` del paquete raíz | Configuración de OpenAPI. | Documenta la superficie HTTP. Los adaptadores de negocio permanecen junto a su módulo. |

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
2. [PublishTaskEvents](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/PublishTaskEvents.kt) reserva eventos por tarea. [ScheduleNotifications](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/notification/application/ScheduleNotifications.kt) reconoce las repeticiones, comprueba la vigencia del alta y actualiza `notification_delivery`. El publicador confirma después la recepción.
3. [DispatchReminders](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/notification/application/DispatchReminders.kt) reserva un envío, solicita [el contenido autorizado](contratos-recordatorios.md) y llama al puerto de correo fuera de una transacción. El adaptador SMTP clasifica el resultado. La decisión de reintentar corresponde a la aplicación y al dominio.
4. Al confirmar la operación se actualiza el estado de la entrega y se comunica el resultado a `task` mediante su interfaz. Angular vuelve a leer `emailStatus`. Las [reglas de reintento y revisión](../operations/notificaciones-smtp.md) distinguen el fallo confirmado de la respuesta incierta.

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

## Cómo añadir un caso de uso

1. Elige el módulo propietario y escribe un ejemplo del comportamiento esperado. Si cambia una regla de negocio, pruébala en el dominio.
2. Implementa la operación en `application` con las dependencias mínimas. Para una nueva consulta de tareas, empieza por `TaskReader`. Conserva un límite transaccional explícito cuando debas bloquear y escribir juntos.
3. Implementa el adaptador, con parámetros SQL y filtros de autorización antes de paginar. Un cambio de esquema lleva una migración nueva. Conserva intactas V1 a V12.
4. Conecta los componentes en la configuración del módulo. Comprueba el contrato HTTP, el acceso de otra cuenta y la integración con PostgreSQL real.
5. Actualiza el contrato y el cliente si corresponde. Desde la raíz ejecuta `npm test`.

## Qué se puede separar más adelante

Las reglas de ArchUnit verifican el código compilado. Las pruebas de PostgreSQL comprueban el efecto de las transacciones y el orden de entrega. El módulo `notification` es candidato a una futura extracción porque controla su bandeja de entrada y sus entregas y solo conoce los contratos públicos de tareas y usuarios.

La fase 2 aún usa un proceso y una base. El inicio y la resolución del intento actualizan el recibo de `task` mediante un contrato local dentro de la transacción de `notification`. Separar procesos requeriría reemplazar esa coordinación, resolver cómo consultar el consentimiento actual y definir el acuse de entrega de eventos. La [hoja de ruta](../fase-2.md#hoja-de-ruta) explica cuándo se justificaría.

## Referencias

- [Organización del código en Spring Boot](https://github.com/spring-projects/spring-boot/blob/main/documentation/spring-boot-docs/src/docs/antora/modules/reference/pages/using/structuring-your-code.adoc)
- [Verificación de dependencias de Spring Modulith](https://github.com/spring-projects/spring-modulith/blob/main/src/docs/antora/modules/ROOT/pages/verification.adoc). TaskFlow usa ArchUnit para estas comprobaciones.
- [Acceso con JdbcTemplate](https://github.com/spring-projects/spring-framework/blob/main/framework-docs/modules/ROOT/pages/data-access/jdbc/core.adoc) y [transacciones de Spring](https://github.com/spring-projects/spring-framework/blob/main/framework-docs/modules/ROOT/pages/data-access/transaction/declarative/annotations.adoc)
