# Métricas y alertas de TaskFlow

Abre [Diagnóstico y alertas](http://127.0.0.1:3000/d/taskflow-ops) para comprobar si una incidencia afecta a la API, a Notificaciones, al transporte o a la propia telemetría. El [panel de la API y las entregas](http://127.0.0.1:3000/d/taskflow) conserva el detalle de autenticación, JVM, eventos, reintentos y tiempos medios.

## Primera comprobación

1. Arranca la [pila HTTPS local](bloque-d.md) con `./infrastructure/ops/Start-TaskFlow.ps1`. Entra en Grafana con `admin` y el valor de `GRAFANA_PASSWORD` de `.local/stack.env`. Si cambiaste `GRAFANA_PORT`, ajusta los enlaces. La pila de `npm start` funciona de forma independiente.
2. Tras el arranque, espera al menos dos lecturas. **Recogida de métricas** debe mostrar ocho objetivos accesibles. **Sondas de aplicación** debe mostrar dos servicios disponibles. Si hay alertas, identifica el servicio y la cola en **Incidencias en curso**.
3. Para generar tráfico, ejecuta `./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace -CheckSlo` únicamente en el entorno local con Mailpit. Observa los intentos SMTP, el p95 y el estado de los recibos. En **Operaciones recientes**, despliega una línea y pulsa **Ver traza**. La [guía de Loki y Tempo](telemetria.md) explica cómo seguir un recordatorio entre servicios.

[Prometheus](../../infrastructure/ops/prometheus.yml) recoge las series y evalúa las [reglas](../../infrastructure/ops/alerts/taskflow.rules.yml) cada 10 segundos. Una condición entra en espera (`pending`) y pasa a activa (`firing`) si persiste durante el tiempo indicado. Al dejar de cumplirse desaparece de la tabla. Para investigar una alerta pasada, abre [Explorar](http://127.0.0.1:3000/explore), selecciona **TaskFlow** y consulta `ALERTS{alertname=~"TaskFlow.*",alertstate="firing"}` en el intervalo del incidente.

La vista de [objetivos de servicio](objetivos-servicio.md) incluye ocho alertas adicionales y el estado de la [sonda HTTPS](sonda-https.md). Las alertas se evalúan localmente. No hay Alertmanager ni envío a correo, chat o guardias. Prometheus y los puertos de gestión permanecen dentro de Docker. Si Prometheus deja de funcionar, se interrumpen tanto la recogida como la evaluación. Si el panel muestra «Sin alertas en curso», Prometheus sigue calculando las reglas de disponibilidad. Si faltan datos, comprueba el proceso y la carga de las reglas.

## Qué significa cada señal

| Señal | Cómo leerla |
| --- | --- |
| `up` | Última lectura de cada objetivo. `taskflow` es la API y `notifications` es Notificaciones. `broker` ofrece los totales de RabbitMQ y `broker-queues` separa la cola principal de la de errores. Los otros objetivos son `otel-collector`, `loki`, `tempo` y `taskflow-https`. Para este último distingue `up`, acceso a la sonda, de `probe_success`, prueba de la ruta HTTPS. |
| `taskflow:readiness:success2m` | Un 1 indica que se observó al menos un 2xx de la sonda de Compose en `/readyz` del puerto de aplicación en dos minutos. Se mide aparte del acceso a `/actuator/prometheus` en el puerto 9091. |
| Tráfico HTTP | Se cuentan las rutas identificadas bajo `/api/` e `/internal/`. Se excluyen sondas, lecturas de métricas y solicitudes sin ruta identificada. El porcentaje de error usa solo los 5xx en el numerador. Notificaciones recibe trabajo por RabbitMQ y llama a la API. Es normal que carezca de tráfico HTTP de negocio entrante. |
| Trabajo de Notificaciones | El tráfico SMTP cuenta intentos, incluidos los reintentos. Un intento sin aceptación puede ser temporal, rechazado o incierto. Los recibos notifican el resultado a la API mediante otra operación. |
| Latencia p95 | `histogram_quantile` estima el percentil 95 a partir de los intervalos de los histogramas HTTP y SMTP, agregados por servicio y límite superior. La duración SMTP mide la llamada al proveedor. La espera hasta la fecha programada y el tiempo en cola se investigan aparte. |
| Colas | Los servicios leen su base cada 30 segundos. Se toma el máximo entre réplicas de una misma base para evitar contar dos veces el mismo trabajo. RabbitMQ expone `/metrics/detailed` y Prometheus conserva solo profundidades y consumidores de `taskflow.notifications` y `taskflow.notifications.dead`. |

Los incrementos sobre cinco minutos son estimaciones y pueden tener decimales. La primera lectura de un contador sirve como referencia. Si no hay actividad, los porcentajes y percentiles pueden quedar vacíos. Los identificadores de trazas, cuentas, tareas y entregas, los correos y el contenido de los mensajes quedan fuera de las etiquetas de las reglas.

## Cuándo intervenir

Los umbrales son valores iniciales de operación local. Conviene ajustarlos con tráfico representativo antes de acordar objetivos de servicio. Las condiciones de tráfico, p95 e incrementos usan una ventana móvil de cinco minutos. La columna **Durante** indica cuánto debe persistir la condición después de calcularla.

| Alerta | Condición | Durante | Guía |
| --- | --- | --- | --- |
| `TaskFlowTargetDown` | Un objetivo tiene `up = 0`. | 3 min | [Disponibilidad](#disponibilidad) |
| `TaskFlowNotReady` | Hay métricas pero falta un 2xx reciente en `/readyz`. | 2 min | [Disponibilidad](#disponibilidad) |
| `TaskFlowHttpErrors` | Más del 5 % de 5xx con al menos 100 solicitudes. | 3 min | [HTTP](#http) |
| `TaskFlowHttpSlow` | p95 superior a 1 s con al menos 100 solicitudes. | 5 min | [HTTP](#http) |
| `TaskFlowSmtpErrors` | Más del 20 % sin aceptación con al menos 10 intentos. | 3 min | [SMTP](#smtp) |
| `TaskFlowSmtpSlow` | p95 superior a 5 s con al menos 20 intentos. | 5 min | [SMTP](#smtp) |
| `TaskFlowConsumerDisconnected` | Notificaciones expone métricas pero informa de desconexión o RabbitMQ observa cero consumidores en la cola principal. | 1 min | [RabbitMQ](#rabbitmq) |
| `TaskFlowDeadLetters` | Hay al menos un mensaje en la cola de errores, incluidos los que esperan acuse. | 1 min | [RabbitMQ](#rabbitmq) |
| `TaskFlowQueueBacklog` | Más de 50 elementos listos en una cola de PostgreSQL o en la cola principal de RabbitMQ. | 5 min | [Colas](#colas) |
| `TaskFlowQueueFailures` | Aumento neto de filas `failed` o `unknown` por servicio, cola y estado. | 1 min | [Colas](#colas) |
| `TaskFlowTelemetryFailures` | Aumentan los descartes observados por una JVM o los fallos de exportación del Collector. | 1 min | [Telemetría](#telemetría) |

## Disponibilidad

Consulta `up` y `taskflow:readiness:success2m`. Los tres minutos de tolerancia de recogida permiten arrancar las bases y las dos JVM en orden. Si un objetivo falla, revisa el contenedor, la red y el último error de Prometheus. Desde la raíz del proyecto, esta consulta muestra los objetivos sin publicar el puerto 9090.

```sh
docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml exec -T prometheus wget -Y off -qO- http://127.0.0.1:9090/api/v1/targets
```

Si el puerto de gestión responde pero faltan sondas, comprueba el estado de Compose y que el proceso siga atendiendo en el puerto 8080. Verifica también que la comprobación de salud continúe llamando a `/readyz`. Al recuperarse, confirma ambas señales y prueba el acceso HTTPS. Una sonda satisfactoria por sí sola no prueba el recorrido de un aviso.

## HTTP

El umbral de un segundo sigue la [prueba de carga del panel](../../infrastructure/ops/load/dashboard.js). El mínimo de 100 solicitudes evita alertar por unas pocas respuestas aisladas. El 5 % separa un fallo ocasional de una degradación repetida. Compara `taskflow:http_5xx:ratio5m` con `taskflow:http_duration_seconds:p95_5m`. En el panel de la API, identifica los estados afectados. Comprueba los hilos en espera de HikariCP y la memoria JVM antes de cambiar el tamaño del grupo de conexiones. Repite una lectura y confirma que el porcentaje y el p95 bajan con tráfico.

## SMTP

El límite de cinco segundos toma como referencia los tiempos de espera de cada fase SMTP. Una llamada completa puede abarcar varias fases. El umbral de fallos admite reintentos transitorios y exige varias muestras. Compara `taskflow:smtp_failures:ratio5m` con los resultados de entrega y los recibos. Verifica la conexión, TLS y la respuesta del proveedor. Ante `unknown`, consulta la [guía de investigación](notificaciones-smtp.md#investigación-de-incidencias) antes de considerar otro envío. Comprueba que regresan las aceptaciones y que la API recibe los resultados.

## RabbitMQ

Contrasta `taskflow_rabbit_connected` con `rabbitmq_detailed_queue_consumers{queue="taskflow.notifications"}`. El minuto de margen cubre varios ciclos de reconexión. Comprueba permisos, conexión y declaración de la topología. La cola de errores requiere revisión manual incluso con un solo mensaje. Sigue el [procedimiento de recuperación](../architecture/eventos-rabbitmq.md#interrupciones-y-recuperación) antes de retirar una copia. Conserva la identidad original y evita copiar cuerpos a registros o incidencias. Verifica el retorno del consumidor y la profundidad de ambas colas por separado.

## Colas

Cincuenta elementos equivalen a una pasada completa del trabajador SMTP. Cinco minutos de acumulación permiten intervenir dentro de la ventana de entrega de 15 minutos. Una profundidad pequeña también puede esconder un aviso atascado. Si hay retrasos, revisa la cola aunque no haya alerta.

- En `outbox`, comprueba la publicación de eventos y las confirmaciones del broker.
- En `email`, revisa la autorización de la API, los intentos SMTP y los estados inciertos.
- En `receipts`, comprueba la ruta privada y las credenciales del servicio. Recuperar un recibo solo requiere volver a comunicar el resultado.

La alerta de fallos compara el saldo de filas en cinco minutos. Una retirada puede compensar un alta y los fallos históricos siguen visibles después de que cese la alerta. Consulta las [filas persistentes](notificaciones-smtp.md#inspeccionar-y-recuperar-eventos) y confirma que el trabajo disponible vuelve a bajar.

## Telemetría

Consulta `taskflow:telemetry_failures:increase5m` por `job` y `signal` o `exporter`. Revisa `otelcol_exporter_queue_size` frente a `otelcol_exporter_queue_capacity`. El Collector crea el contador de errores al primer fallo. Prometheus usa la capacidad conocida de cada exportador para establecer una referencia inicial de cero. Revisa los destinos y comprueba que una operación nueva aparece en [Loki y Tempo](telemetria.md#si-falta-un-registro-o-una-traza). Un hueco en la telemetría no justifica repetir una entrega.

## Comprobar cambios sin provocar una caída

Desde la raíz del repositorio, con Node.js 24 y Docker, ejecuta `node --test infrastructure/ops/metrics.test.mjs`. La prueba usa la imagen de Prometheus de la pila en contenedores sin red. Valida la configuración, analiza las consultas PromQL de las tres vistas y ejecuta `promtool test rules` con [series sintéticas de diagnóstico](../../infrastructure/ops/alerts/taskflow.test.yml) y [de objetivos](../../infrastructure/ops/alerts/slo.test.yml). Se comprueban los percentiles, la activación y la recuperación, el tráfico escaso, las réplicas y el reposo. La suite completa de operaciones se ejecuta con `npm run check:ops`.
