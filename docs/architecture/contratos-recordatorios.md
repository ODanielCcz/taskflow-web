# Contratos de los recordatorios

Las dependencias entre módulos se expresan con tipos Kotlin públicos. Los identificadores, horas y resultados viajan entre módulos dentro de la API. El navegador sigue utilizando las rutas de programación, consulta y descarte del [bloque E](../bloque-e.md).

## Eventos de tareas

[TaskMessage](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/api/event/TaskEventConsumer.kt) contiene `id` (UUID estable), `occurredAt` (instante), `schemaVersion` (1) y un [evento de tarea](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/api/event/TaskEvent.kt). La columna `id` numérica de `task_event_outbox` ordena las filas localmente. La columna `event_id` identifica el mensaje entre módulos y permanece igual al repetirlo.

| Evento y tipo almacenado | Datos de negocio | Efecto en Notificaciones |
| --- | --- | --- |
| `TaskCompleted` · `TASK_COMPLETED` | `taskId` | Cancela los avisos de la tarea que aún admiten cancelación. La sucesora de una tarea recurrente tiene otra identidad. |
| `ReminderScheduled` · `REMINDER_SCHEDULED` | `taskId`, `reminderId` y `dueAt` | Programa el aviso vigente. La hora representa un instante, también durante cambios de horario. |
| `ReminderCancelled` · `REMINDER_CANCELLED` | `taskId` y `reminderId` | Cancela esa identidad, sin modificar un aviso que la haya sustituido. |

El mensaje excluye el título, la dirección, las preferencias, las claves y los datos de sesión. El consumidor valida la versión antes de tocar su bandeja. El productor considera entregado el mensaje cuando el consumidor confirma su propia transacción. Si se interrumpe el proceso entre ambos pasos, la clave única de `notification_inbox` absorbe la repetición.

## Programación y consulta de permisos

Al proyectar un alta, [ReminderLookup.isPending](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/api/ReminderLookup.kt) comprueba la tarea, la identidad, la hora exacta y la ausencia de un intento previo. Esta consulta admite fechas futuras. Un alta antigua que vuelve a procesarse después de su cancelación se reconoce como recibida y no genera trabajo pendiente.

Antes de cada intento de envío, `notification` reserva la entrega y adquiere los bloqueos del envío y del comprobante de `task`. A continuación se hacen dos consultas con la información vigente.

1. `ReminderLookup.eligible` recibe el identificador del recordatorio. El módulo `task` comprueba que la tarea esté pendiente, que siga fuera de la papelera y que el aviso haya vencido en los últimos 15 minutos según el reloj de PostgreSQL. Solo devuelve el título actual y el identificador de quien programó el aviso si esa persona es propietaria de la tarea o sigue en el proyecto.
2. [NotificationRecipient.emailFor](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/user/api/NotificationRecipient.kt) recibe ese identificador de usuario. El módulo `user` devuelve el correo actual solo si la cuenta está activa, la dirección está verificada y la persona ha activado los avisos por correo. Si faltan las preferencias, el envío queda desautorizado.

Si falta contenido autorizado antes del primer intento, el trabajador puede volver a comprobarlo hasta el fin de la ventana de entrega. Si se pierde la autorización durante un reintento, lo omite. La transacción termina antes de contactar con SMTP. Un cambio posterior a la última comprobación puede coincidir con un mensaje que ya se está enviando.

## Propiedad de los datos

| Propietario | Datos relevantes | Acceso desde Notificaciones |
| --- | --- | --- |
| `task` | `tasks`, `project_members`, `task_reminders`, `task_event_outbox` | Contratos `ReminderLookup` y [ReminderReceipts](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/api/ReminderReceipts.kt) y recepción de eventos. |
| `user` | `users`, `user_preferences` | `NotificationRecipient` para leer una dirección autorizada. |
| `notification` | `notification_inbox` y `notification_delivery` | Adaptadores JDBC privados. El correo se envía exclusivamente desde el adaptador SMTP. |
| `shared` | Coordinación de limpieza y métricas | Cada módulo implementa `ExpiredRecords` y `QueueDepthSource` para sus propias tablas cuando los necesita. |

El estado visible en la API pertenece a `task`. El contrato de recibos permite marcar el inicio y resolver solo el identificador que se está entregando. Una respuesta tardía jamás modifica el aviso sustituto. La separación de módulos se verifica con [ArchUnit](../../backend/taskflow-api/src/test/kotlin/com/danidev/taskflow/architecture/ArchitectureTest.kt) y los efectos transaccionales con [pruebas concurrentes en PostgreSQL](../../backend/taskflow-api/src/test/kotlin/com/danidev/taskflow/integration/DeliveryStoreTest.kt).

## Estado visible en Angular

| `emailStatus` | Qué significa |
| --- | --- |
| `null` | Sin intento activo. El recordatorio se mantiene en la bandeja. |
| `CLAIMED` | Procesando el envío, esperando un reintento o pendiente de revisión de una reserva histórica de V10. |
| `SENT` | El servidor SMTP aceptó el mensaje. |
| `FAILED` | El envío falló o se desconoce el resultado. En la cola interna `UNKNOWN` permite distinguir la incertidumbre y detener nuevos intentos. |

El [manual de operación](../operations/notificaciones-smtp.md) explica la recuperación y el [manual de planificación](../../frontend/taskflow-web/PLANIFICACION.md) describe la interfaz.
