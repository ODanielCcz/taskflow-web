# Contratos de los recordatorios

El [cliente Angular](../../frontend/taskflow-web/PLANIFICACION.md) programa, consulta y descarta avisos en la API del [bloque E](../bloque-e.md). En la [fase 3](../fase-3.md) el envío por correo vive en otro proceso. La campana sigue disponible mientras se interrumpe la entrega del correo.

## Quién es responsable de cada dato

| Componente | Datos | Cómo se consultan o cambian |
| --- | --- | --- |
| API · `task` | Tareas, miembros, `task_reminders` y `task_event_outbox` | Las transacciones guardan los cambios y sus eventos. [ReminderLookup](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/api/ReminderLookup.kt) y [ReminderReceipts](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/api/ReminderReceipts.kt) gestionan el acceso y los resultados. |
| API · `user` | Cuentas, dirección verificada y preferencias | [NotificationRecipient](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/user/api/NotificationRecipient.kt) entrega la dirección solo cuando la cuenta está activa, verificada y con consentimiento. |
| API · `delivery` | Coordina los datos anteriores sin tablas propias | El servicio solicita la [autorización de cada intento y el registro del recibo](api-interna-recordatorios.md) mediante HTTP autenticado. |
| `taskflow-notifications` | `notification_inbox`, `notification_delivery` y `notification_receipt_outbox` | Adaptadores JDBC privados, cliente de la API, consumidor de eventos y adaptador SMTP. El servicio no tiene credenciales de la base de la API. |

Cada aplicación compila su propio modelo. Las dos implementan el [contrato de eventos v1](eventos-rabbitmq.md) y el [contrato HTTP privado](api-interna-recordatorios.md). El despliegue conjunto asigna a cada servicio su propia base y red de datos.

## De la tarea al aviso

1. [TaskMessage](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/api/event/TaskMessage.kt) contiene un UUID de evento estable, una secuencia numérica de la bandeja de salida, el instante, la versión y un [evento](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/api/event/TaskEvent.kt). El caso de uso invoca el puerto [TaskEventPublisher](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/port/output/TaskEventPublisher.kt) y marca la fila como publicada al confirmar RabbitMQ que el mensaje se enrutó.
2. [ScheduleNotifications](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/ScheduleNotifications.kt) acepta `REMINDER_SCHEDULED`, `REMINDER_CANCELLED` y `TASK_COMPLETED`. La inserción del UUID y el efecto en la cola se confirman juntos. Solo entonces se acusa recibo a RabbitMQ.
3. [JdbcNotificationSchedule](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/infrastructure/adapter/output/persistence/JdbcNotificationSchedule.kt) serializa los cambios por tarea con un bloqueo de transacción de PostgreSQL. Una programación anterior no desplaza una más reciente del mismo aviso. Una cancelación o finalización que llegó primero bloquea el alta tardía durante la retención de la bandeja de entrada. Cada sustitución crea otro UUID.
4. Al vencer el aviso, [DispatchReminders](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/DispatchReminders.kt) consulta el permiso actual. Tareas comprueba bajo bloqueo la identidad, la hora y la entrega. Tras obtenerlo comprueba el acceso, el estado de la tarea y la ventana de 15 minutos. Usuarios revisa la cuenta. Si la API responde `READY`, el trabajador verifica que aún conserva su reserva antes de iniciar SMTP. Los dos procesos liberan sus transacciones antes de la llamada de red siguiente.
5. La entrega termina con una decisión y, si procede, una fila de recibo en la misma transacción. [PublishReceipts](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/PublishReceipts.kt) comunica el resultado a la API. Una respuesta perdida provoca la repetición del recibo. Una entrega ya iniciada cuyo resultado se desconoce pasa a revisión.

## Identidades

| Identificador | Para qué sirve |
| --- | --- |
| `event_id` | Eliminar repeticiones de un evento, incluida una confirmación perdida. |
| `reminder_id` | Vincular una versión del aviso a su entrega. Se usa también en el encabezado SMTP `Message-ID`. |
| `delivery_id` | Autorizar y cerrar la misma entrega en la API a lo largo de varios intentos. Se genera una vez al crear la fila. Para los avisos importados de V12 se conserva el UUID del aviso. |
| `token` | Distinguir al propietario temporal de una reserva. Cambia tras recuperar una reserva vencida. |

## Estado visible en Angular

| `emailStatus` | Qué significa |
| --- | --- |
| `null` | Sin estado de correo. La campana conserva el recordatorio mientras siga vigente. |
| `CLAIMED` | Procesando el envío, esperando un reintento o un recibo, o pendiente de revisión de una reserva histórica. |
| `SENT` | El servidor SMTP aceptó el mensaje y la API recibió el resultado. |
| `FAILED` | El envío falló o se desconoce el resultado. El estado interno `UNKNOWN` impide reintentos automáticos. |

La API actualiza el identificador original. Un recibo tardío no cambia una programación que lo sustituye. Tras la última consulta de permisos puede coincidir un cambio con un envío que ya está en curso. El [manual de operación](../operations/notificaciones-smtp.md) explica la recuperación. Las [pruebas de persistencia](../../backend/taskflow-notifications/src/test/kotlin/com/danidev/taskflow/integration/DeliveryStoreTest.kt) reproducen reservas caducadas e intentos concurrentes.
