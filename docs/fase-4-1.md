# Bloque 4.1 · Observabilidad de TaskFlow

**24 de diciembre de 2026 · Fase 4**

El [bloque 4.2](fase-4-2.md) añade la sonda HTTPS y la medición de puntualidad. Las cifras de esta página corresponden al cierre del 4.1.

Un aviso pendiente puede estar esperando la hora elegida, el permiso de la API, la aceptación SMTP o el registro del resultado. El [servicio de Notificaciones de la fase 3](fase-3.md) ejecuta estos pasos en momentos distintos. El bloque 4.1 permite identificar el último paso observado y decidir qué comprobar antes de reintentar.

## Probar un recordatorio

Desde la raíz del proyecto, con JDK 21, Node.js 24, PowerShell 7.2 o posterior y Docker Compose v2, sigue la [guía de la pila HTTPS local](operations/bloque-d.md). Si conservas datos de una versión anterior, revisa primero la [actualización](#actualizar-desde-la-fase-3).

```powershell
./infrastructure/ops/Start-TaskFlow.ps1
./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace
```

1. La prueba crea una cuenta, inicia sesión, verifica el correo, activa los avisos y programa una tarea. Guarda el `X-Trace-Id` de la respuesta, comprueba un único mensaje en Mailpit y el estado `SENT` en la API. También comprueba la recuperación de contraseña y elimina la cuenta de prueba.
2. [El verificador](../infrastructure/ops/check-trace.mjs) consulta las fuentes de Grafana, comprueba los enlaces entre ambas y sigue los nueve tramos de una misma entrega. Cada uno debe tener un registro con el mismo servicio, operación, resultado e identificadores de traza y tramo. Un acuse adicional de RabbitMQ no invalida la entrega.
3. Copia el identificador que imprime PowerShell en **Tempo** en [Explorar](http://127.0.0.1:3000/explore). El usuario local es `admin` y la contraseña está en `GRAFANA_PASSWORD` de `.local/stack.env`. También puedes abrir [Diagnóstico y alertas](http://127.0.0.1:3000/d/taskflow-ops), desplegar un registro de Loki y pulsar **Ver traza**.

La opción `-CheckTrace` presupone la exportación local activa y muestreo `1.0`. Sin ella puedes probar el funcionamiento de la aplicación incluso con la exportación desactivada. Al terminar, `./infrastructure/ops/LocalStack.ps1 down` conserva los volúmenes.

## Qué consultar

| Pregunta | Dónde mirar |
| --- | --- |
| ¿Responden los procesos y se pueden leer sus métricas? | [Diagnóstico y alertas](operations/metricas-alertas.md). Siete objetivos de Prometheus y dos sondas de aplicación. |
| ¿Qué pasó con una petición concreta? | [Loki y Tempo](operations/telemetria.md). Busca el identificador de traza y comprueba el árbol de operaciones. |
| ¿Hubo un rechazo, una espera o un reintento? | [Resultados por adaptador](architecture/trazas-adaptadores.md). Distingue las ramas de autorización, SMTP y recibo. |
| ¿Es seguro reenviar? | [Estado duradero y recuperación](operations/notificaciones-smtp.md). Ante un resultado SMTP incierto, concilia con el proveedor antes de actuar. |

## Arquitectura

```mermaid
flowchart LR
    A[API] -->|traceparent| B[RabbitMQ]
    B --> N[Notificaciones]
    N -->|Autorización y recibo| A
    A -->|OTLP HTTP| O[OpenTelemetry Collector]
    N -->|OTLP HTTP| O
    O --> L[(Loki)]
    O --> T[(Tempo)]
    P[Prometheus] -->|Métricas| A & B & N & O & L & T
    G[Grafana] --> P & L & T
```

- **HTTP.** La API inicia una traza nueva para cada petición pública instrumentada. En las [rutas internas](architecture/api-interna-recordatorios.md) solo acepta un padre válido tras comprobar la clave de servicio. Las respuestas muestreadas incluyen `X-Trace-Id`. La API usa el método, el código de respuesta y la plantilla de ruta de Spring cuando está disponible. Omite las sondas y los endpoints de gestión.
- **Entrega asíncrona.** La transacción de Tareas registra el contexto con el evento. El publicador coloca `traceparent` en la cabecera AMQP, fuera del [JSON v1](architecture/eventos-rabbitmq.md). Notificaciones guarda el contexto de la programación vigente. El trabajador lo recupera al iniciar el intento. El recibo puede continuar desde otra conexión o proceso sin repetir SMTP.
- **Límites del código.** El [SDK compartido](../backend/transport/kotlin/com/danidev/taskflow/transport/telemetry) permanece detrás de los adaptadores. Las pruebas de arquitectura de ambos servicios impiden que el dominio, los casos de uso y los contratos publicados dependan del SDK.
- **Métricas.** Prometheus evalúa 11 alertas y 9 reglas de cálculo. Grafana conserva los 13 paneles de `taskflow` y añade 17 en `taskflow-ops`. Se observan, entre otros, el percentil 95 de HTTP y SMTP, los errores, las colas de RabbitMQ y los fallos de exportación. Los umbrales iniciales deben contrastarse con tráfico representativo. La evaluación es local y no envía avisos externos.

## Actualizar desde la fase 3

1. Conserva las claves y las copias restaurables de ambas bases. Si todavía usas V12, completa el [procedimiento de separación](fase-3.md#actualizar-desde-v12). Desde V15 y V2, mantén el nombre de proyecto, los volúmenes y la pareja de bases existentes.
2. Arranca las dos aplicaciones actualizadas con el procedimiento habitual. Flyway añade `trace_parent` opcional en [V16 de la API](../backend/taskflow-api/src/main/resources/db/migration/V16__trace_outbox_publications.sql) y en [V3 de Notificaciones](../backend/taskflow-notifications/src/main/resources/db/migration/V3__trace_delivery_attempts.sql). Las filas anteriores sin contexto se procesan con una nueva raíz cuando la exportación está activa.
3. Ejecuta `SELECT max(version::integer) FROM flyway_schema_history WHERE success;` en cada base. Espera `16` en `taskflow` y `3` en `notifications`. Comprueba ambas sondas y los avisos pendientes antes de probar una entrega nueva.

## Privacidad y límites

La pila HTTPS dirige OTLP/HTTP a `http://otel-collector:4318`. Collector, Loki y Tempo permanecen en redes privadas. Grafana escucha en loopback. El arranque habitual con `npm start` deja OTLP desactivado salvo que indiques un receptor accesible en `TASKFLOW_OTLP_ENDPOINT` en `.local/dev.env` o en la terminal. La [guía de telemetría](operations/telemetria.md#configuración-privacidad-y-retención) explica el muestreo y la retención.

Los registros centralizados son resúmenes de operaciones instrumentadas. La salida completa de las JVM permanece en cada proceso. Se excluyen títulos, destinatarios, identificadores de negocio, cuerpos, credenciales, parámetros de consulta y mensajes de excepciones. Los identificadores técnicos se consultan como metadatos. No se usan como etiquetas de Prometheus.

Cada JVM exporta trazas y registros en segundo plano, con una cola de 2048 elementos por señal y lotes de hasta 256. Un fallo definitivo del exportador incrementa `taskflow_observations_dropped_total` por cada elemento afectado. El contador no incluye las decisiones de muestreo, la saturación de la cola del SDK ni los fallos posteriores en Collector. La retención configurada de Loki y Tempo es de siete días. Si la espera de un aviso es más larga o el servicio de telemetría falla, la traza puede estar incompleta.

## Verificación

- `npm test` comprueba la aplicación, sus contratos, el navegador, las migraciones y la recuperación. `npm run check:ops` valida Compose, las configuraciones de las imágenes, los paneles, las consultas, la activación y recuperación de alertas y los casos de correlación.
- La [integración continua](../.github/workflows/taskflow.yml) ejecuta la prueba HTTPS con `-CheckTrace` y verifica los siete objetivos. Se emplean cuentas y volúmenes de laboratorio.
- En un proyecto local aislado se detuvo únicamente el colector. Ambas JVM siguieron disponibles y se confirmó un único correo. Los contadores de exportación aumentaron en ambas JVM y Prometheus activó `TaskFlowTelemetryFailures`. Al reiniciar el colector, Grafana recuperó las nueve operaciones de una nueva entrega con sus registros.
- Al restaurar una pareja V15 y V2, se cotejaron 20 tablas de la API y 4 de Notificaciones. Se añadieron un evento y una entrega de prueba en la copia. Las dos aplicaciones migraron a V16 y V3 y conservaron los datos en dos arranques. El entorno de desarrollo mantuvo sus datos originales tras aplicar las migraciones.
- La comprobación usa Mailpit y un certificado de laboratorio. Quedan fuera de este bloque el despliegue en Internet, la integración con guardias, la validación de un proveedor SMTP externo y los objetivos de servicio de producción.

### Resultados de laboratorio

| Comprobación | Resultado del 24 de diciembre de 2026 |
| --- | --- |
| Backend | 289 pruebas de API y 75 de Notificaciones. Cobertura de líneas del 98,79 % y 97,79 % respectivamente. ArchUnit, Detekt y ktlint superados. |
| Entorno y operación | 13 pruebas del entorno y 20 de operación. Siete objetivos accesibles, dos sondas de disponibilidad y las 20 reglas de Prometheus en buen estado. |
| Cliente y colaboración | 121 controles, 96 pruebas unitarias, 6 comprobaciones de rutas y PWA, 24 recorridos de navegador y 2 pruebas de colaboración. |
| Entrega HTTPS | Un mensaje de recordatorio en Mailpit, estado `SENT`, nueve tramos y nueve registros correlacionados en las dos JVM. |
| Carga del dashboard | 909 respuestas válidas, 0 errores HTTP y p95 de 18,58 ms con 5 usuarios virtuales durante 20 segundos, 10 000 tareas y OTLP desactivado en la pila de carga. |

En la entrega HTTPS, pasaron **25,90 s** desde la entrada en la API hasta el último tramo del recibo. Hubo **25,41 s** entre el final del consumo de RabbitMQ y el inicio del intento. El aviso se programó unos segundos por adelantado y el trabajador consulta la cola cada 30 s. La operación SMTP duró **36,55 ms**. Para evaluar la puntualidad se debe medir desde la hora solicitada y reunir varias muestras. Esta observación ilustra cómo distinguir la espera programada de la latencia de SMTP.
