# Entrega de recordatorios por SMTP

[Notificaciones](../../backend/taskflow-notifications/README.md) envía un solo recordatorio a un destinatario por intento. La [API](../../backend/taskflow-api/README.md) envía los códigos para verificar la cuenta y recuperar la contraseña. Son procesos con bases de datos y colas independientes. Consulta [el traslado desde V12](../fase-3.md#actualizar-desde-v12) antes de actualizar una instalación anterior.

## Configuración

En desarrollo, ambos servicios usan el servidor SMTP de Mailpit en el puerto 1025 de la máquina local. Los dos archivos de Compose configuran `MP_SMTP_DISABLE_RDNS=true` para que el saludo del buzón de laboratorio no dependa de DNS inverso en la red de Docker. El remitente predeterminado es `no-reply@taskflow.local`.

En la [pila HTTPS de laboratorio](../fase-4-5.md) las dos aplicaciones usan STARTTLS y autenticación obligatorios con Mailpit. La configuración común rechaza credenciales sin cifrado y solo permite SMTP en claro en los destinos locales de desarrollo y carga.

En producción, configura `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` y `SMTP_PASSWORD` mediante el mecanismo de secretos del despliegue. Usa un remitente autorizado por el proveedor en `TASKFLOW_MAIL_FROM`. Activa `SMTP_AUTH=true` y `SMTP_TLS=true` en un puerto con STARTTLS. Ambos servicios exigen STARTTLS al activar esta última opción. Sigue el [procedimiento de validación del proveedor](proveedor-smtp.md) para comprobar la sesión antes de habilitar envíos. Los tiempos de espera de conexión, lectura y escritura son de cinco segundos cada uno.

## Cómo interpretar el resultado

| Resultado | Evidencia | Acción |
| --- | --- | --- |
| `ACCEPTED` | El servidor SMTP aceptó el mensaje. Puede producirse un rebote posterior. | Dar por terminado el intento y evitar otro envío. |
| `RETRYABLE` | Falló el establecimiento de la conexión (incluidos DNS, ruta o espera inicial) o se recibió un rechazo temporal 4xx. | Solo la cola puede programar un nuevo intento dentro de sus límites. |
| `REJECTED` | Respuesta 5xx estructurada, dirección inválida, proveedor ausente o error identificado de autenticación, preparación o negociación TLS (`SSLHandshakeException`). | Revisar destinatario, remitente y configuración antes de un nuevo envío. |
| `UNKNOWN` | Falta una confirmación fiable. Incluye desconexiones tras transmitir el cuerpo y excepciones sin evidencia suficiente, incluso si mencionan STARTTLS o un código de error solo como texto. | Evitar reenvíos automáticos. Revisar el registro de entregas del proveedor. |

El proveedor de correo Angus expone códigos numéricos para los rechazos SMTP durante el envío. Se usa el código estructurado de la excepción. Un número que aparezca solo en el texto libre del error resulta insuficiente para decidir un reintento.

## Investigación de incidencias

El encabezado `Message-ID` usa el formato `<UUID-del-recordatorio@taskflow.local>`. El UUID es el valor de `notification_delivery.reminder_id`. Todos los intentos de una entrega conservan ese valor. Permite correlacionar un intento con los registros de un proveedor que conserve el encabezado. SMTP carece de una garantía de deduplicación por `Message-ID`.

Si el resultado queda incierto, consulta al proveedor mediante ese identificador antes de considerar un nuevo aviso. La ausencia de un registro tampoco demuestra que el destinatario no lo haya recibido. Evita incluir direcciones, títulos, cuerpos o respuestas SMTP en registros de la aplicación e informes de incidencias. Mantén desactivada la traza de protocolo de Jakarta Mail en producción.

## Comprobación local

Desde `backend` ejecuta el siguiente comando.

```sh
bash gradlew :taskflow-notifications:test --tests '*SmtpReminderMailerTest'
```

La prueba usa un servidor SMTP temporal en la interfaz local. Comprueba las respuestas en distintas fases del envío, una desconexión después de recibir el cuerpo, el identificador estable y el contenido en UTF-8. La autenticación y la entrega reales requieren una prueba separada con el proveedor de despliegue.

## Tiempos y reintentos

| Propiedad de Spring y valor inicial | Qué controla |
| --- | --- |
| `taskflow.events.enabled=true` y `taskflow.events.delay=1000` | La API publica hasta 100 eventos por pasada y espera un segundo después. En Notificaciones, `enabled` controla el consumidor AMQP. Su reconexión se comprueba cada tres segundos. |
| `taskflow.receipts.enabled=true` y `taskflow.receipts.delay=1000` | Notificaciones intenta hasta 100 recibos por pasada. Se detiene tras el primer fallo temporal. |
| `taskflow.reminders.enabled=true` y `taskflow.reminders.delay=30000` | Revisa hasta 500 reservas y realiza hasta 50 intentos SMTP por pasada. Espera 30 segundos después de terminar. |
| `taskflow.metrics.queue-delay=30000` | Lee los contadores de trabajo persistente cada 30 segundos, incluso con los trabajadores detenidos. |
| `taskflow.cleanup.ms=3600000` | Ejecuta la limpieza una vez por hora. |
| `spring.task.scheduling.pool.size` | La API usa tres hilos. Notificaciones usa cuatro para que la espera de SMTP permita atender recibos, reconexiones y mantenimiento. |

Las demoras se expresan en milisegundos. Los límites son por instancia. Las propiedades se pueden pasar al JAR mediante `--taskflow.reminders.enabled=false`, por ejemplo. Desactivar el envío permite seguir recibiendo eventos y medir el trabajo pendiente. Las ventanas de vencimiento siguen avanzando.

- **Eventos.** La reserva en la API caduca al minuto. Una publicación sin confirmación de ruta se reintenta con esperas máximas sucesivas de 5, 30, 120 y 600 segundos. Cada reserva distribuye la espera entre el 90 % y el 100 % del máximo. Después del quinto fallo la fila conserva `failed_at`. Los eventos posteriores de esa tarea pueden avanzar. Para mensajes ya aceptados, consulta las [reglas de reentrega y la cola de errores](../architecture/eventos-rabbitmq.md#interrupciones-y-recuperación).
- **Autorización.** La [API privada](../architecture/api-interna-recordatorios.md) vuelve a comprobar cada intento. Si no responde de forma válida, el servicio libera la reserva y aplaza cinco segundos la próxima consulta, sin consumir un intento SMTP. Tres consultas fallidas consecutivas detienen la pasada. Un rechazo definitivo impide el envío.
- **Recibos.** Un cambio a estado terminal guarda el resultado en `notification_receipt_outbox` en la misma transacción local cuando corresponde comunicarlo. HTTP 204 confirma el recibo y libera su fila. Ante fallos de transporte, 5xx, 401, 403, 404, 408 o 429 los límites de espera son 5, 30, 120 y después 600 segundos por reintento, sin límite de intentos. Se aplica la misma variación que a los eventos. Revisa credenciales y rutas si el error persiste. Otros 4xx quedan marcados con `failed_at`. La reserva del recibo caduca al minuto y la identidad de entrega se conserva.
- **Reservas de correo.** La cola recupera una reserva `RESERVED` vencida tras un minuto. Cada nuevo trabajador usa un token distinto. Si el trabajador se interrumpe durante `SENDING` y transcurren dos minutos sin confirmación, la entrega pasa a `UNKNOWN`.
- **Envío.** Después de un fallo temporal se esperan 30 segundos y, si se repite, dos minutos. Se admiten tres intentos en total. El trabajador comprueba que el siguiente intento pueda empezar dentro de los 15 minutos desde la hora del recordatorio. Los intervalos son mínimos. Al vencer la ventana se omiten los avisos sin intento y se dan por fallidos los reintentos pendientes.
- **Consentimiento.** Si aún no se autorizó el primer envío, se puede volver a comprobar en un minuto dentro de la ventana original. Si se revoca el permiso antes de reintentar, el aviso se omite. Cambiar la fecha o el acceso mientras SMTP ya procesa un mensaje no permite retirarlo.

## Paneles y señales

Prometheus consulta `/actuator/prometheus` en el puerto interno 9091 de cada JVM y el puerto 15692 de RabbitMQ. El [dashboard de Grafana](../../infrastructure/ops/dashboards/taskflow.json) incluye trece paneles. Las métricas de notificaciones omiten las direcciones, los títulos y los identificadores de tareas y cuentas. El acceso permanece en la red de operaciones.

| Serie | Lectura |
| --- | --- |
| `taskflow_queue_items{queue="outbox",state="ready"}` | Eventos aún sin publicar cuya hora de disponibilidad ya llegó. Una operación anterior de la misma tarea puede mantenerlos en espera. |
| `taskflow_queue_items{queue="email",state="ready"}` | Entregas `PENDING` o `RETRY` cuya siguiente hora de intento ya llegó. |
| `taskflow_queue_items{state="failed"}` | Eventos agotados, correos fallidos y recibos rechazados, separados por `queue`. |
| `taskflow_queue_items{queue="receipts",state="ready"}` | Recibos disponibles para comunicarse con la API. |
| `taskflow_notification_receipts_total` | Resultados `accepted`, `retry` y `rejected` de los recibos. |
| `taskflow_rabbit_publish_total`, `taskflow_rabbit_connected` y `taskflow_rabbit_consume_total` | Publicaciones, estado de la suscripción y acuses o rechazos del consumidor. Consulta el [detalle](../architecture/eventos-rabbitmq.md#métricas-y-pruebas). |
| `taskflow_queue_items{queue="email",state="unknown"}` | Correos con confirmación incierta. Requieren revisión. |
| `taskflow_outbox_events_total` | Intentos de publicación por etiqueta `result`. `stale` señala una reserva que ya tiene otro propietario. |
| `taskflow_notification_delivery_total` | Decisiones del trabajador por etiqueta `result`. Un aviso puede generar más de una comprobación o un reintento. |
| `taskflow_notification_smtp_seconds_count` y `taskflow_notification_smtp_seconds_sum` | Número de llamadas y duración acumulada por etiqueta `outcome`. El panel calcula la media por resultado durante los últimos cinco minutos. |

Los contadores de proceso se reinician con la JVM. Las profundidades de cola se reconstruyen con consultas periódicas a PostgreSQL. Grafana usa `max` entre instancias que comparten la base para evitar multiplicar los pendientes y suma los incrementos de los contadores de cada proceso. Un panel de duración vacío es normal cuando falta actividad reciente. Si la cola disponible crece durante varias pasadas, comprueba el estado de la API, los trabajadores y el proveedor antes de aumentar los límites.

## Inspeccionar y recuperar eventos

### PostgreSQL de la API

En una sesión de `psql` sobre la base `taskflow`, localiza eventos que agotaron sus intentos y reservas históricas sin evidencia de un intento de V12. Estas últimas se conservan para revisión.

```sql
SELECT event_id, kind, attempts, failed_at
FROM task_event_outbox
WHERE failed_at IS NOT NULL
ORDER BY failed_at LIMIT 50;

SELECT id, remind_at FROM task_reminders
WHERE email_status='CLAIMED' AND email_delivery_id IS NULL
ORDER BY remind_at LIMIT 50;
```

Tras corregir el problema de publicación, reactiva solo el evento revisado. Comprueba que `RETURNING` devuelva una fila. Si devuelve cero, consulta el estado antes de intervenir. El identificador original permite reconocer una copia repetida.

```sql
\prompt 'UUID del evento revisado ' evento
UPDATE task_event_outbox
SET attempts=0, token=NULL, available_at=clock_timestamp(), failed_at=NULL
WHERE event_id=:'evento'::uuid AND failed_at IS NOT NULL AND published_at IS NULL
RETURNING event_id, kind, available_at;
```

Si el evento ya se publicó, comprueba la cola `taskflow.notifications`, la suscripción del consumidor y la [cola de errores](../architecture/eventos-rabbitmq.md#interrupciones-y-recuperación). Un aviso cancelado puede quedar sin fila de entrega, en `CANCELLED` o en `SKIPPED` si la API lo detuvo antes de que llegara la cancelación. Comprueba la identidad y los intentos de esa entrega.

### PostgreSQL de Notificaciones

Abre otra sesión de `psql` sobre `notifications`. Para comparar con la API usa el UUID del recordatorio y la identidad de entrega. Las tablas históricas en `taskflow_v12` no reflejan el estado actual.

```sql
SELECT reminder_id, delivery_id, state, attempts, updated_at
FROM notification_delivery
WHERE state IN ('UNKNOWN','FAILED')
ORDER BY updated_at DESC LIMIT 50;

SELECT reminder_id, delivery_id, result, attempts, available_at, failed_at
FROM notification_receipt_outbox
ORDER BY failed_at NULLS LAST, available_at LIMIT 50;
```

Si el problema es un recibo rechazado, corrige el contrato y reactiva **solo el recibo**. Verifica que devuelve exactamente la fila revisada. El servicio repetirá la petición a la API sin llamar de nuevo a SMTP.

```sql
\prompt 'UUID de la entrega revisada ' entrega
UPDATE notification_receipt_outbox
SET attempts=0, token=NULL, available_at=clock_timestamp(), failed_at=NULL
WHERE delivery_id=:'entrega'::uuid AND failed_at IS NOT NULL
RETURNING reminder_id, delivery_id, result;
```

Para `UNKNOWN`, revisa el `Message-ID` con el proveedor. Evita cambiarlo a `PENDING` o eliminar entradas de la bandeja de entrada. Los eventos publicados se conservan siete días. La entrada y las entregas `SENT`, `FAILED`, `SKIPPED` y `CANCELLED` sin recibo pendiente se limpian tras 30 días. Se retienen los eventos sin publicar, los fallos de publicación, los recibos pendientes o rechazados y los envíos `UNKNOWN`. Define antes de producción una política de revisión y retención para estas incidencias, la cola de errores y el archivo de V12.

## Prueba de reinicio desde el monorepo

Ejecuta `npm run test:recovery` desde la raíz con JDK 21, Node 24 y Docker Compose. La [prueba](../../infrastructure/dev/recovery.mjs) crea dos bases, RabbitMQ y un buzón desechables. Primero [migra V12](../../infrastructure/dev/migration.mjs). Después interrumpe Mailpit, comprueba dos entregas en `RETRY`, detiene Notificaciones, cambia un título y retira el permiso de la otra cuenta. Adelanta la hora del reintento solo en la base de prueba. Una única copia llega con el título actualizado. Los recibos se recuperan al volver la API sin repetir el correo.

El mismo ensayo prueba la creación de cuenta, el inicio de sesión y la programación sin RabbitMQ, la persistencia de mensajes entre reinicios, una entrega con la API detenida y la deduplicación de una nueva publicación con el mismo UUID. Al terminar se retira el proyecto temporal.
