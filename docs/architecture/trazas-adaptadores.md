# Trazas de eventos y recordatorios

Para seguir un recordatorio entre la API y Notificaciones, copia el `X-Trace-Id` de la respuesta que lo programó, si está disponible. En Grafana, abre **Explorar**, selecciona Tempo y busca ese identificador. Cada intercambio tiene su propio *span*, que mide su duración. El atributo `taskflow.result` aparece tanto en el span como en su registro de OpenTelemetry. Permite distinguir, por ejemplo, una autorización aplazada de un correo ya aceptado cuyo recibo sigue pendiente. La [guía de observabilidad](../fase-4-1.md) explica la configuración de la pila.

## Cómo se conserva el contexto

1. La API recupera el contexto guardado con el evento en la bandeja de salida. Al publicar, pone el contexto del nuevo span en la cabecera AMQP `traceparent`. El [JSON v1 y las propiedades de entrega](eventos-rabbitmq.md) se mantienen.
2. Notificaciones abre un span por entrega de RabbitMQ. Incluye la validación del JSON, los intentos locales de proyección y el acuse o rechazo. Si RabbitMQ vuelve a entregar el mensaje, se abre otro span. La deduplicación sigue usando el identificador del evento.
3. Cada llamada a la [API interna](api-interna-recordatorios.md) envía su propio `traceparent` por HTTP. La autorización usa el contexto activo del intento de entrega. El recibo recupera el que se guardó con él, incluso al reintentarlo en otro hilo. Un recibo sin contexto inicia una traza nueva. La autenticación sigue dependiendo de la clave de servicio.
4. El span de SMTP termina en Notificaciones. El correo conserva el `Message-ID` habitual y queda libre de cabeceras de trazado.

En AMQP se acepta texto de 55 caracteres o un `LongString` de 55 bytes, cuyo tamaño se comprueba antes de convertirlo. La [instrumentación común](../../backend/transport/kotlin/com/danidev/taskflow/transport/telemetry/Telemetry.kt) valida el formato W3C de versión `00`. Si la cabecera falta, está mal formada o tiene otro tipo, se inicia una traza nueva y se procesa el cuerpo con las reglas habituales.

El último byte de `traceparent` contiene las marcas de la traza. Se admiten los valores `00`, `01`, `02` y `03`. Al emitir se conserva la decisión de muestreo, con `01` para una traza seleccionada y `00` para una que se propaga sin exportar spans ni registros. Con la telemetría desactivada se omite la cabecera de salida.

Solo se propaga `traceparent`. Los adaptadores omiten `baggage` y `tracestate`. Las trazas y sus registros excluyen credenciales, identificadores de negocio, direcciones, títulos, cuerpos de mensajes y textos de excepciones.

## Cómo interpretar los resultados

| Span | Tipo | Valores de `taskflow.result` |
| --- | --- | --- |
| `taskflow.reminders.schedule` | `SERVER` | `ok` al programar el aviso. Los errores HTTP se distinguen con `client_error` y `server_error` |
| `taskflow.events.publish` | `PRODUCER` | `confirmed` si RabbitMQ confirma el enrutamiento, `returned` si devuelve el evento y `failed` si falla la publicación |
| `taskflow.events.consume` | `CONSUMER` | `ack` tras confirmar la transacción, incluso para duplicados, `invalid` para un cuerpo inválido, `exhausted` al agotar los intentos e `interrupted` al perder la entrega antes del acuse |
| `taskflow.reminders.dispatch` | `INTERNAL` | `sent`, `retry`, `failed`, `unknown`, `skipped`, `deferred`, `unavailable` o `stale` según la decisión de la reserva |
| `taskflow.reminders.authorize` | `CLIENT` | `ready` permite el intento, `defer` lo aplaza, `stop` lo detiene y `unavailable` impide enviar por falta de una respuesta válida |
| `taskflow.reminders.smtp` | `CLIENT` | `accepted` si SMTP acepta el mensaje, `retryable` ante un fallo temporal seguro de reintentar, `rejected` para un fallo definitivo y `unknown` si la aceptación es incierta |
| `taskflow.reminders.receipt` | `CLIENT` | `accepted` al recibir HTTP 204, `retry` si debe repetirse el recibo y `rejected` ante un rechazo definitivo |
| `taskflow.internal.authorize` y `taskflow.internal.receipt` | `SERVER` | El resultado HTTP de la operación privada. La decisión de envío aparece en el tramo de cliente |

En la API pública, `taskflow.auth.register` y `taskflow.auth.login` distinguen las dos operaciones de acceso. Otras solicitudes usan `taskflow.http.request`. Los tramos de servidor describen `http.request.method`, `http.response.status_code` y la plantilla `http.route` de Spring cuando existe. Los resultados de HTTP pueden ser `ok`, `redirect`, `client_error` o `server_error`. Una excepción que abandona una operación sin resultado explícito se registra como `error` sin copiar su contenido.

Para investigar un retraso, consulta también el contador `taskflow_rabbit_consume_total` con `result="retry"`. Varios intentos locales pueden desembocar en un único `ack`. Si SMTP ya devolvió `accepted` y el recibo figura como `retry`, corresponde repetir solo el recibo. Ante `unknown`, repetir el correo podría duplicarlo. La [guía de operación de SMTP](../operations/notificaciones-smtp.md) detalla la revisión de entregas inciertas.

## Verificación local

Desde `backend/`, con JDK 21 y Docker disponibles, ejecuta las pruebas de transporte. Usan RabbitMQ en contenedores temporales, servidores HTTP y SMTP locales y un exportador en memoria.

```sh
bash gradlew :taskflow-api:test --tests '*RabbitTaskPublisherTest'
bash gradlew :taskflow-notifications:test --tests '*RabbitTaskListenerTest' \
  --tests '*ReminderHttpClientTest' --tests '*SmtpReminderMailerTest'
```
