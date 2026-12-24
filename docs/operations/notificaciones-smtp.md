# Entrega de recordatorios por SMTP

El módulo de notificaciones envía un solo mensaje por intento y un único destinatario por mensaje. El adaptador `SmtpReminderMailer` devuelve el resultado al caso de uso que gestiona la cola. Esta política se aplica a los recordatorios. Los códigos para verificar la cuenta y restablecer la contraseña siguen su propio circuito.

## Configuración

En desarrollo, la API usa el servidor SMTP de Mailpit en el puerto 1025 de la máquina local. Los dos archivos de Compose configuran `MP_SMTP_DISABLE_RDNS=true` para que el saludo del buzón de laboratorio no dependa de DNS inverso en la red de Docker. El remitente predeterminado es `no-reply@taskflow.local`.

En producción, configura `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` y `SMTP_PASSWORD` mediante el mecanismo de secretos del despliegue. Usa un remitente autorizado por el proveedor en `TASKFLOW_MAIL_FROM`. Activa `SMTP_AUTH=true` y `SMTP_TLS=true` en un puerto con STARTTLS. La API exige STARTTLS al activar esta última opción. Los tiempos de espera de conexión, lectura y escritura son de cinco segundos cada uno.

## Cómo interpretar el resultado

| Resultado | Evidencia | Acción |
| --- | --- | --- |
| `ACCEPTED` | El servidor SMTP aceptó el mensaje. Puede producirse un rebote posterior. | Dar por terminado el intento y evitar otro envío. |
| `RETRYABLE` | El servidor rechazó la conexión, venció el plazo para conectarse o se recibió un rechazo temporal 4xx. | Solo la cola puede programar un nuevo intento dentro de sus límites. |
| `REJECTED` | Respuesta 5xx estructurada, dirección inválida, proveedor ausente o error identificado de autenticación, preparación o negociación TLS (`SSLHandshakeException`). | Revisar destinatario, remitente y configuración antes de un nuevo envío. |
| `UNKNOWN` | Falta una confirmación fiable. Incluye desconexiones tras transmitir el cuerpo y excepciones sin evidencia suficiente, incluso si mencionan STARTTLS o un código de error solo como texto. | Evitar reenvíos automáticos. Revisar el registro de entregas del proveedor. |

El proveedor de correo Angus expone códigos numéricos para los rechazos SMTP durante el envío. Se usa el código estructurado de la excepción. Un número que aparezca solo en el texto libre del error resulta insuficiente para decidir un reintento.

## Investigación de incidencias

El encabezado `Message-ID` usa el formato `<UUID-de-entrega@taskflow.local>`. El UUID es el valor de `notification_delivery.reminder_id`. Todos los intentos de una entrega conservan ese valor. Permite correlacionar un intento con los registros de un proveedor que conserve el encabezado. SMTP carece de una garantía de deduplicación por `Message-ID`.

Si el resultado queda incierto, consulta al proveedor mediante ese identificador antes de considerar un nuevo aviso. La ausencia de un registro tampoco demuestra que el destinatario no lo haya recibido. Evita incluir direcciones, títulos, cuerpos o respuestas SMTP en registros de la aplicación e informes de incidencias. Mantén desactivada la traza de protocolo de Jakarta Mail en producción.

## Comprobación local

Desde `backend/taskflow-api` ejecuta el siguiente comando.

```sh
bash gradlew test --tests '*SmtpReminderMailerTest'
```

La prueba usa un servidor SMTP temporal en la interfaz local. Comprueba las respuestas en distintas fases del envío, una desconexión después de recibir el cuerpo, el identificador estable y el contenido en UTF-8. La autenticación y la entrega reales requieren una prueba separada con el proveedor de despliegue.

## Tiempos y reintentos

| Propiedad de Spring y valor inicial | Qué controla |
| --- | --- |
| `taskflow.events.enabled=true` y `taskflow.events.delay=1000` | Publica hasta 100 eventos por pasada. Espera un segundo después de cada pasada. |
| `taskflow.reminders.enabled=true` y `taskflow.reminders.delay=30000` | Revisa hasta 500 reservas y realiza hasta 50 intentos SMTP por pasada. Espera 30 segundos después de terminar. |
| `taskflow.metrics.queue-delay=30000` | Lee los contadores de trabajo persistente cada 30 segundos, incluso con los trabajadores detenidos. |
| `taskflow.cleanup.ms=3600000` | Ejecuta la limpieza una vez por hora. |
| `spring.task.scheduling.pool.size=3` | Permite publicar eventos y atender otras tareas mientras el trabajador espera a SMTP. |

Las demoras se expresan en milisegundos. Los límites son por instancia. Las propiedades se pueden pasar al JAR mediante `--taskflow.reminders.enabled=false`, por ejemplo. Desactivar el envío permite seguir recibiendo eventos y medir el trabajo pendiente. Las ventanas de vencimiento siguen avanzando.

- **Eventos.** Una reserva de publicación caduca al minuto. Si falla el consumidor, se esperan 5, 30, 120 y 600 segundos antes de repetir. Después de cinco intentos fallidos la fila conserva `failed_at`. Los eventos posteriores de esa tarea pueden avanzar.
- **Reservas de correo.** La cola recupera una reserva `RESERVED` vencida tras un minuto. Cada nuevo trabajador usa un token distinto. Si el trabajador se interrumpe durante `SENDING` y transcurren dos minutos sin confirmación, la entrega pasa a `UNKNOWN`.
- **Envío.** Después de un fallo temporal se esperan 30 segundos y, si se repite, dos minutos. Se admiten tres intentos en total. El trabajador comprueba que el siguiente intento pueda empezar dentro de los 15 minutos desde la hora del recordatorio. Los intervalos son mínimos. Al vencer la ventana se omiten los avisos sin intento y se dan por fallidos los reintentos pendientes.
- **Consentimiento.** Si aún no se autorizó el primer envío, se puede volver a comprobar en un minuto dentro de la ventana original. Si se revoca el permiso antes de reintentar, el aviso se omite. Cambiar la fecha o el acceso mientras SMTP ya procesa un mensaje no permite retirarlo.

## Paneles y señales

Prometheus consulta `/actuator/prometheus` en el puerto interno 9091 del perfil de producción. El [panel de Grafana](../../infrastructure/ops/dashboards/taskflow.json) combina seis paneles de la API con cuatro de esta fase. Ninguna métrica de notificaciones contiene direcciones, títulos, identificadores de tareas o cuentas. El acceso a las métricas se mantiene en la red de operaciones.

| Serie | Lectura |
| --- | --- |
| `taskflow_queue_items{queue="outbox",state="ready"}` | Eventos aún sin publicar cuya hora de disponibilidad ya llegó. Una operación anterior de la misma tarea puede mantenerlos en espera. |
| `taskflow_queue_items{queue="email",state="ready"}` | Entregas `PENDING` o `RETRY` cuya siguiente hora de intento ya llegó. |
| `taskflow_queue_items{state="failed"}` | Eventos con reintentos agotados y correos fallidos aún retenidos, diferenciados por `queue`. |
| `taskflow_queue_items{queue="email",state="unknown"}` | Correos con confirmación incierta. Requieren revisión. |
| `taskflow_outbox_events_total` | Intentos de publicación por etiqueta `result`. `stale` señala una reserva que ya tiene otro propietario. |
| `taskflow_notification_delivery_total` | Decisiones del trabajador por etiqueta `result`. Un aviso puede generar más de una comprobación o un reintento. |
| `taskflow_notification_smtp_seconds_count` y `taskflow_notification_smtp_seconds_sum` | Número de llamadas y duración acumulada por etiqueta `outcome`. El panel calcula la media por resultado durante los últimos cinco minutos. |

Los contadores de proceso se reinician con la JVM. Las profundidades de cola se reconstruyen con consultas periódicas a PostgreSQL. Grafana usa `max` entre instancias que comparten la base para evitar multiplicar los pendientes y suma los incrementos de los contadores de cada proceso. Un panel de duración vacío es normal cuando falta actividad reciente. Si la cola disponible crece durante varias pasadas, comprueba el estado de la API, los trabajadores y el proveedor antes de aumentar los límites.

## Inspeccionar y recuperar eventos

Desde una sesión autorizada de PostgreSQL puedes localizar eventos que agotaron sus intentos y correos inciertos sin consultar contenido personal.

```sql
SELECT event_id, kind, attempts, failed_at
FROM task_event_outbox
WHERE failed_at IS NOT NULL
ORDER BY failed_at LIMIT 50;

SELECT reminder_id, state, attempts, updated_at
FROM notification_delivery
WHERE state IN ('UNKNOWN','FAILED')
ORDER BY updated_at DESC LIMIT 50;
```

Después de corregir el fallo del consumidor, puedes reactivar **un evento** mediante `psql`. Revisa el UUID y comprueba que `RETURNING` devuelva exactamente una fila. Si devuelve cero, consulta de nuevo el estado del evento. La reactivación conserva su identidad y vuelve a comprobar la vigencia del aviso.

```sql
\prompt 'UUID del evento revisado ' evento
UPDATE task_event_outbox
SET attempts=0, token=NULL, available_at=clock_timestamp(), failed_at=NULL
WHERE event_id=:'evento'::uuid AND failed_at IS NOT NULL AND published_at IS NULL
RETURNING event_id, kind, available_at;
```

Este procedimiento solo actúa sobre la bandeja de eventos. Para `UNKNOWN` revisa el `Message-ID` con el proveedor. Evita cambiarlo a `PENDING` o eliminar entradas de la bandeja de entrada. Si una instalación anterior tenía avisos `CLAIMED`, V11 los conserva sin volver a programarlos. Para encontrarlos consulta las reservas que carecen de una entrega en V12.

```sql
SELECT r.id, r.remind_at
FROM task_reminders r
WHERE r.email_status='CLAIMED'
  AND NOT EXISTS (SELECT 1 FROM notification_delivery d WHERE d.reminder_id=r.id)
ORDER BY r.remind_at LIMIT 50;
```

Los eventos publicados se conservan siete días. La bandeja de entrada y los correos `SENT`, `FAILED`, `SKIPPED` o `CANCELLED` se limpian tras 30 días. Se conservan los eventos sin publicar, los fallos de publicación y los envíos `UNKNOWN` para revisión. La retención de estos últimos requiere una política operativa antes de producción.

## Prueba de reinicio desde el monorepo

Ejecuta `npm run test:recovery` desde la raíz con Java 21, Node 24 y Docker Compose. [La prueba](../../infrastructure/dev/recovery.mjs) crea una base y un buzón desechables en puertos de bucle local. Arranca la API con el buzón detenido y comprueba que dos avisos queden en `RETRY`. Después detiene la JVM, desactiva el canal de una cuenta y adelanta la hora del próximo intento solo en esa base. Vuelve a iniciar Mailpit y la API.

El resultado esperado es una sola copia para Ana con `SENT` y dos intentos, junto con `SKIPPED` y un único intento para Luis. La prueba también verifica el contenido del mensaje y los dos recibos de eventos. El proyecto temporal se retira al terminar. Se comprobó también el cierre de la JVM y la retirada de su red, contenedores y volumen al interrumpir el ensayo con SIGINT y SIGTERM. En las pruebas aisladas se excluyen las variables de opciones globales de Java para impedir que cambien la base de datos o el servidor de correo.
