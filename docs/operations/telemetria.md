# Seguir un recordatorio con Loki y Tempo

La [pila HTTPS](bloque-d.md) permite seguir un recordatorio desde la API hasta el envío de correo y el acuse de la API. Las dos JVM exportan por OTLP/HTTP al [OpenTelemetry Collector](../../infrastructure/ops/observability/collector.yaml). Este envía los registros a Loki y las trazas a Tempo. Prometheus recoge las [métricas y alertas](metricas-alertas.md) por separado. `npm start` sigue funcionando sin esta pila.

## Encontrar una entrega en Grafana

1. Desde la raíz del repositorio, inicia la pila en PowerShell con `./infrastructure/ops/Start-TaskFlow.ps1`. En el **entorno local con Mailpit**, ejecuta `./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace` para generar una entrega, verificar los enlaces y recibir el identificador de la traza comprobada. Deja unos segundos para que se exporten los lotes.
2. Entra en [Grafana Explore](http://127.0.0.1:3000/explore) con `admin` y la contraseña `GRAFANA_PASSWORD` de `.local/stack.env`. Elige **Loki**, los últimos 15 minutos y el editor de código. Esta consulta LogQL localiza los intentos que el servidor de correo aceptó.

   ```logql
   {service_name="taskflow-notifications"} |= "taskflow.reminders.smtp" | taskflow_result="accepted"
   ```

3. Despliega una línea y elige **Ver traza** junto a `TraceID`. El [enlace configurado](../../infrastructure/ops/grafana/datasources/telemetry.yaml) usa `trace_id` para abrir esa traza en **Tempo**. Despliega un tramo y abre sus registros. Grafana filtra por servicio e identificador de traza, con un minuto de margen a cada lado del tramo.
4. Para ver ambos servicios en **Loki**, sustituye `ID_DE_TRAZA` por los 32 caracteres hexadecimales de `trace_id`. Si tienes la respuesta HTTP de la solicitud muestreada, también puedes copiar el valor de `X-Trace-Id`. Amplía el intervalo si programaste el recordatorio con antelación.

   ```logql
   {service_name=~"taskflow-api|taskflow-notifications"} | trace_id="ID_DE_TRAZA"
   ```

También puedes empezar en **Tempo**. En el editor TraceQL, busca los intentos SMTP que terminaron en error. La búsqueda puede tardar unos segundos más que la consulta directa por identificador.

```traceql
{ resource.service.name = "taskflow-notifications" && name = "taskflow.reminders.smtp" && status = error }
```

## Interpretar los tramos

El identificador de traza enlaza la programación, el paso por RabbitMQ, el trabajo diferido y las llamadas HTTP internas. Cada tramo tiene su propio `span_id`. El siguiente fragmento muestra las operaciones y el valor de `taskflow.result` en una entrega sin reintentos.

```text
taskflow.reminders.schedule   ok
└─ taskflow.events.publish   confirmed
   └─ taskflow.events.consume   ack
      └─ taskflow.reminders.dispatch   sent
         ├─ taskflow.reminders.authorize   ready
         │  └─ taskflow.internal.authorize   ok
         ├─ taskflow.reminders.smtp   accepted
         └─ taskflow.reminders.receipt   accepted
            └─ taskflow.internal.receipt   ok
```

El tiempo entre la programación y el envío incluye la espera hasta la hora elegida. Para medir el servidor SMTP, consulta la duración del tramo `taskflow.reminders.smtp`. `accepted` indica que el servidor aceptó el correo. Todavía podría producirse un rebote. Ante un resultado incierto, sigue la [guía de recuperación de SMTP](notificaciones-smtp.md#investigación-de-incidencias) antes de considerar otro envío.

## Configuración, privacidad y retención

`compose.stack.yaml` usa estos valores si no los defines en `.local/stack.env` o en `/etc/taskflow/production.env`.

| Variable | Valor inicial | Efecto |
| --- | --- | --- |
| `TASKFLOW_OTLP_ENDPOINT` | `http://otel-collector:4318` | URL base privada. Con `TASKFLOW_OTLP_ENDPOINT=` las dos JVM dejan de exportar trazas y registros. Las métricas de Prometheus siguen activas. |
| `TASKFLOW_TRACE_SAMPLE_RATE` | `1.0` | Proporción de trazas nuevas que se registran. `0.1` selecciona aproximadamente una de cada diez. Las operaciones que reciben contexto conservan la decisión de su padre. |

Tras cambiar el archivo, ejecuta `./infrastructure/ops/LocalStack.ps1 up` en local o aplica el despliegue habitual en el servidor. Mantén el muestreo en `1.0` para comprobar una entrega concreta. La exportación solo incluye operaciones instrumentadas. El registro contiene el nombre fijo de la operación, gravedad, resultado e identificadores técnicos. Loki convierte `service.name` en `service_name` y `taskflow.result` en `taskflow_result`. Solo el servicio se usa como etiqueta de índice OTLP. Los identificadores se consultan como metadatos.

Las redes internas separan las JVM de los almacenes. El Collector, Loki y Tempo no publican puertos. No necesitan el socket de Docker ni recopilan la salida completa de los contenedores. Conserva Grafana en la interfaz local. Evita introducir direcciones de correo, títulos, cuerpos, cabeceras de autorización o secretos en atributos, consultas y capturas de diagnóstico.

[Loki](../../infrastructure/ops/observability/loki.yaml) y [Tempo](../../infrastructure/ops/observability/tempo.yaml) usan los volúmenes `loki-data` y `tempo-data`. La retención configurada es de siete días en cada almacén. Los compactadores eliminan datos en segundo plano, por lo que la ocupación puede tardar en bajar. `LocalStack.ps1 down` conserva los volúmenes. Vigila el espacio libre del host. Si falla su disco, esta instalación de una sola réplica puede perder los datos.

## Si falta un registro o una traza

- Comprueba el intervalo, el muestreo y la URL de exportación. Un aviso programado hace más de siete días puede conservar solo los tramos recientes.
- En Grafana, usa la fuente **TaskFlow** y consulta `up{job=~"otel-collector|loki|tempo"}`. Un `0` indica que Prometheus no puede leer ese objetivo. Durante el arranque, los almacenes pueden tardar unos segundos en estar listos.
- Revisa `otelcol_exporter_queue_size` y `taskflow:telemetry_failures:increase5m`. El Collector mantiene hasta 64 lotes en memoria por destino y reintenta fallos transitorios durante un máximo de un minuto. Si se agotan los reintentos, se satura una cola o se reinicia un proceso, puede perderse telemetría. Las JVM no esperan al Collector para arrancar.
- Confirma el estado de entrega en la API y en los [registros persistentes de notificaciones](notificaciones-smtp.md#inspeccionar-y-recuperar-eventos). Una traza incompleta por sí sola nunca justifica repetir un envío.
