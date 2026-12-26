# Eventos de tareas por RabbitMQ

[La fase 3](../fase-3.md) separa el proceso que envía recordatorios. La API guarda en la misma transacción la operación y su evento en `task_event_outbox`. El servicio de notificaciones confirma la recepción tras guardar el evento y actualizar su propia base PostgreSQL. El envío SMTP tiene lugar después, cuando vence el aviso y la API autoriza ese intento.

```mermaid
sequenceDiagram
    participant T as API de tareas
    participant B as RabbitMQ
    participant N as Notificaciones
    participant P as PostgreSQL de notificaciones
    T->>T: Confirmar cambio y evento en PostgreSQL
    T->>B: Publicar JSON persistente con mandatory
    B-->>T: Confirmación del mensaje enrutado
    T->>T: Marcar el evento publicado
    B->>N: Entregar con acuse manual
    N->>P: Registrar id y aplicar evento en una transacción
    P-->>N: Commit
    N->>B: ACK
```

Una confirmación perdida puede producir varias copias. El identificador del evento se conserva en todas ellas. Las dos aplicaciones se compilan por separado y sus adaptadores intercambian el [contrato JSON v1](contracts/task-event-v1.schema.json). El esquema incluye un ejemplo de cada evento.

## Contrato de transporte

| Recurso | Declaración |
| --- | --- |
| Exchange | `taskflow.tasks`, directo y duradero |
| Clave de enrutamiento | `task.v1` |
| Cola de entrada | `taskflow.notifications`, de cuórum, duradera, sin borrado automático |
| Cola de errores | `taskflow.notifications.dead`, de cuórum y duradera. Se alcanza por el exchange predeterminado con la clave igual al nombre de la cola |
| Cabecera AMQP opcional | `traceparent` de la publicación. [Correlación técnica](trazas-adaptadores.md) independiente del esquema v1 y de la deduplicación. |
| Propiedades de publicación | `mandatory=true`, `delivery_mode=2`, `content_type=application/json`, `content_encoding=UTF-8`, `message_id` igual a `id` |

En desarrollo y pruebas, ambos servicios usan la [declaración común de las colas y el enlace](../../backend/transport/kotlin/com/danidev/taskflow/transport/amqp/TaskTopology.kt). En la pila con [AMQPS](../operations/seguridad-rabbitmq.md), el broker importa esa topología al arrancar. Las cuentas de las aplicaciones no pueden modificarla. Se crea la cola de errores antes de la principal. La cola de entrada usa `x-dead-letter-strategy=at-least-once` y `x-overflow=reject-publish`. RabbitMQ conserva el mensaje mientras espera que la cola de errores confirme su recepción. El límite `x-delivery-limit=5` acota las reentregas por cierre de canales. La cola de errores carece de una ruta automática de vuelta.

Una declaración incompatible con recursos preexistentes cierra el canal. Antes de migrar una cola, comprueba sus argumentos, mensajes pendientes y consumidores. Un nodo de RabbitMQ permite ensayar la persistencia local. La tolerancia a la pérdida de un nodo requiere varias réplicas en nodos distintos y una mayoría disponible.

### Cuerpo

El consumidor acepta un objeto JSON en UTF-8 de hasta 4096 bytes con nombres de propiedad únicos. Los números enteros se escriben sin comillas, fracción ni exponente. Cada variante admite únicamente las propiedades especificadas. La identidad de la cuenta, su correo y el contenido de la tarea quedan fuera del mensaje.

| Campo común | Significado |
| --- | --- |
| `id` | UUID estable de `task_event_outbox.event_id`. Es la clave de deduplicación de `notification_inbox` |
| `sequence` | Entero positivo de 64 bits tomado de `task_event_outbox.id`. Permite comparar dos programaciones de un mismo aviso. Puede haber saltos |
| `occurredAt` | Instante ISO 8601 del evento original, emitido en UTC |
| `schemaVersion` | Entero `1` |
| `taskId` | UUID de la tarea afectada |
| `type` | Una de las tres variantes siguientes |

| Variante | Campos adicionales obligatorios | Efecto |
| --- | --- | --- |
| `REMINDER_SCHEDULED` | `reminderId` (UUID) y `dueAt` (instante ISO 8601 del aviso) | Programa la entrega. Una versión anterior no puede reemplazar a una más reciente |
| `REMINDER_CANCELLED` | `reminderId` (UUID) | Cancela la entrega de esa identidad. La sustitución de un aviso usa otro UUID |
| `TASK_COMPLETED` | Ninguno | Cancela los envíos pendientes de esa tarea. La siguiente ocurrencia de una serie tiene su propia identidad |

La bandeja de entrada conserva las cancelaciones y finalizaciones para impedir que una programación tardía reactive un aviso. El orden de llegada por la red puede variar entre consumidores. La hora de publicación y la etiqueta de entrega AMQP son inadecuadas para deduplicar. Conserva la precisión completa de `sequence` al transportar el JSON. Para cambiar el conjunto de campos, introduce otra versión y su ruta antes de emitirla.

## Interrupciones y recuperación

1. **RabbitMQ inaccesible o ruta inexistente.** El [publicador](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/messaging/RabbitTaskPublisher.kt) abre la conexión en el primer envío. Espera hasta cinco segundos por la confirmación. Una devolución `basic.return` invalida el envío aunque llegue la confirmación después. Ante fallo descarta el canal y durante dos segundos evita repetir la conexión por cada fila del lote. La bandeja de salida limita las esperas sucesivas a 5, 30, 120 y 600 segundos. [OutboxBackoff](../../backend/transport/kotlin/com/danidev/taskflow/shared/application/OutboxBackoff.kt) usa el identificador aleatorio de cada reserva para distribuir los reintentos entre el 90 % y el 100 % de cada límite. Tras el quinto fallo la fila queda en `failed_at` para revisión.
2. **Consumidor detenido.** La cola retiene las entregas. El [receptor](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/infrastructure/adapter/input/messaging/RabbitTaskListener.kt) comprueba su suscripción cada tres segundos. Si pierde la conexión, el canal o la suscripción, vuelve a declarar la topología y se suscribe. Cada consumidor mantiene como máximo un mensaje sin confirmar.
3. **Error del contrato.** El receptor rechaza el mensaje sin reencolarlo y RabbitMQ lo deriva a la cola de errores. Se conserva el cuerpo original, que podría contener datos privados si procediera de un emisor incorrecto. Restringe el acceso a esta cola y evita copiar cuerpos y credenciales en registros o incidencias.
4. **Fallo al guardar el evento.** El receptor espera 250 ms y después un segundo para un máximo de tres intentos locales por entrega. Si se agotan, rechaza el mensaje sin reencolarlo. Un corte entre el commit y el ACK permite la reentrega. La restricción única por `id` evita repetir el cambio.
5. **Revisión manual.** Comprueba primero si el fallo está en la bandeja de salida o en la cola de errores. Corrige la indisponibilidad, el contrato o la configuración antes de volver a publicar un evento válido. Conserva sus campos originales, incluido `id`. Verifica la confirmación y la ruta antes de retirar la copia de diagnóstico. No reenvíes automáticamente un correo con resultado SMTP incierto.

Las aplicaciones leen `TASKFLOW_RABBIT_HOST`, `TASKFLOW_RABBIT_PORT`, `TASKFLOW_RABBIT_USER` y `TASKFLOW_RABBIT_PASSWORD`. En el perfil de producción, `TASKFLOW_INTERNAL_CA` es obligatorio. El cliente usa AMQPS en `broker:5671`, comprueba la cadena y el nombre y limita cada usuario a un recurso. En desarrollo se conserva AMQP por loopback con una contraseña propia de ese entorno. Los avisos de conexión de los adaptadores identifican el tipo de excepción y omiten el mensaje original.

## Métricas y pruebas

| Serie de Prometheus | Lectura |
| --- | --- |
| `taskflow_rabbit_publish_total` | En la API, `result` distingue `confirmed`, `returned` y `failed`. Los fallos incluyen el rechazo rápido durante una interrupción |
| `taskflow_rabbit_connected` | En notificaciones, 1 indica suscripción activa y 0 indica desconexión |
| `taskflow_rabbit_consume_total` | En notificaciones, `result` distingue `ack`, `retry`, `invalid` y `exhausted`. Un ACK puede corresponder a un duplicado ya procesado |

Al investigar retrasos comprueba también la profundidad de las dos colas en RabbitMQ y las filas fallidas de la bandeja de salida. Una confirmación de transporte todavía no indica que se haya enviado un correo.

Desde `backend/`, con JDK 21 y Docker disponibles, estas pruebas levantan contenedores temporales de RabbitMQ 4.2 con credenciales aleatorias. Un puerto abierto puede aceptar conexiones antes de que RabbitMQ esté listo. Por eso [la preparación de las pruebas](../../backend/test-support/kotlin/com/danidev/taskflow/testing/RabbitBroker.kt) espera a que el cliente se autentique, abra un canal y consulte el exchange integrado `amq.direct`.

```sh
bash gradlew :taskflow-api:test --tests '*RabbitTaskPublisherTest'
bash gradlew :taskflow-notifications:test --tests '*RabbitTaskListenerTest' --tests '*TaskEventJsonTest'
```

Las pruebas verifican el JSON de cada evento, el envío sin consumidor, la pérdida de la ruta, el acuse tras guardar, la recuperación de un fallo temporal y el desvío de mensajes inválidos o agotados. También cancelan una suscripción en el servidor para comprobar que el receptor puede restablecerla.
