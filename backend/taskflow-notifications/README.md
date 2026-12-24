# TaskFlow Notifications

Servicio Spring Boot en Kotlin para los recordatorios por correo. Pertenece al mismo monorepo que [la API](../taskflow-api/README.md). Tiene proceso, imagen y base de datos independientes. No sirve páginas ni rutas de negocio para Angular.

## Recorrer el código

Parte de [notification](src/main/kotlin/com/danidev/taskflow/notification). Los puertos son interfaces Kotlin. La configuración de Spring conecta casos de uso con adaptadores. Las [reglas de arquitectura](src/test/kotlin/com/danidev/taskflow/architecture/NotificationsArchitectureTest.kt) verifican los límites.

| Paso | Caso de uso | Adaptadores |
| --- | --- | --- |
| Recibir un evento | `ScheduleNotifications` | `RabbitTaskListener`, `JdbcNotificationSchedule` |
| Autorizar y enviar | `DispatchReminders` | `ReminderWorker`, `JdbcDeliveryQueue`, `ReminderHttpClient`, `SmtpReminderMailer` |
| Comunicar el resultado | `PublishReceipts` | `ReceiptWorker`, `JdbcReceiptOutbox`, `ReminderHttpClient` |
| Medir y aplicar retención | `MaintainQueues` | `QueueMetrics`, `JdbcQueueMaintenance` |

[Flyway](src/main/resources/db/migration) administra la recepción de eventos, las entregas y los recibos pendientes. Las direcciones y títulos del correo solo existen en memoria durante el intento. La API conserva la información de la cuenta, los permisos y el estado que ve Angular.

## Observabilidad

[V4](src/main/resources/db/migration/V4__delivery_timing.sql) guarda la aceptación observada al terminar SMTP. [La lectura de puntualidad](src/main/kotlin/com/danidev/taskflow/notification/infrastructure/adapter/output/persistence/ReminderWindowQuery.kt) clasifica cada entrega una vez por ventana. [El panel de servicio](../../docs/operations/objetivos-servicio.md) usa una sola muestra reciente aunque existan varias réplicas.

[V3](src/main/resources/db/migration/V3__trace_delivery_attempts.sql) conserva el contexto de la programación hasta que el trabajador reserva el aviso. `DeliveryClaim` lleva esos datos fuera del dominio. El adaptador de métricas abre un tramo para cada intento y los adaptadores de HTTP y SMTP registran el resultado. El recibo recupera el contexto por la clave externa de la entrega. Los [límites entre adaptadores](../../docs/architecture/trazas-adaptadores.md) y las [alertas](../../docs/operations/metricas-alertas.md) permiten diferenciar una espera de autorización, un rechazo SMTP y un recibo pendiente.

## Ejecutar y verificar

En la raíz del monorepo usa `npm run setup` y `npm start` para arrancar el conjunto con claves locales. Si vienes de una versión anterior revisa primero [la guía de migración](../../docs/fase-3.md). La salud local está en [el puerto 8081](http://127.0.0.1:8081/actuator/health) y las métricas en `/actuator/prometheus`. En el perfil de contenedores los puertos de aplicación y gestión son 8080 y 9091.

Desde `backend/` puedes verificar únicamente este servicio con JDK 21 y Docker.

```bash
bash gradlew :taskflow-notifications:check :taskflow-notifications:jacocoTestReport :taskflow-notifications:bootJar
```

El resultado es `taskflow-notifications/build/libs/taskflow-notifications.jar`. La aplicación necesita la conexión a su PostgreSQL, las credenciales de RabbitMQ, la clave de servicio, la dirección privada de la API y SMTP. Los ajustes se documentan en la [guía de la fase 3](../../docs/fase-3.md).

- [Eventos v1 y RabbitMQ](../../docs/architecture/eventos-rabbitmq.md)
- [Autorización y recibos](../../docs/architecture/api-interna-recordatorios.md)
- [Operación y recuperación de SMTP](../../docs/operations/notificaciones-smtp.md)
- [Licencia del proyecto](../../LICENSE)
