# Objetivos de servicio de TaskFlow

Abre [Objetivos de servicio](http://127.0.0.1:3000/d/taskflow-slo) en Grafana después de arrancar la [pila HTTPS](bloque-d.md). La vista separa dos preguntas. ¿Puede la sonda acceder a la API mediante Nginx? ¿Se aceptan los avisos por correo dentro del plazo previsto?

| Objetivo local propuesto | Qué se evalúa | Cuándo hay datos suficientes |
| --- | --- | --- |
| Disponibilidad HTTPS ≥ 99,9 % | Comprobaciones satisfactorias en las últimas 24 horas. | 8 640 observaciones válidas, una cada 10 s. |
| Puntualidad ≥ 99 % | Avisos evaluables aceptados por SMTP entre 0 y 120 s después de la hora solicitada, ambos extremos incluidos. | Desde 100 avisos evaluables en la ventana diaria. Con menos volumen se muestra la proporción observada. |

Son referencias iniciales para contrastar con tráfico representativo. El **margen** indica cuántos fallos adicionales caben con el volumen actual. Cero significa que el siguiente fallo agotaría el objetivo si el volumen se mantuviera. Un valor negativo expresa cuántos fallos superan el límite. Las ventanas se desplazan continuamente, sin reinicio a medianoche.

## HTTPS

La [sonda](sonda-https.md) recorre la red privada de Docker hasta `https://proxy/actuator/health`, valida el certificado y exige HTTP 200 con JSON de estado `UP`. Mide la ruta hasta la API. El DNS público, la conexión desde Internet y el envío de correo quedan fuera.

- **Fallo de HTTPS.** Si `probe_success = 0`, revisa `probe_http_status_code`, TLS, Nginx y la disponibilidad de la API.
- **Fallo de recogida.** Si `up{job="taskflow-https"} = 0`, Prometheus intentó leer el exportador. Se contabiliza una observación fallida. Comprueba Blackbox y su conexión con Prometheus.
- **Hueco de datos.** Si falta el intento de recogida o el exportador responde sin el resultado de la sonda, la cobertura disminuye. Las reglas cuentan muestras originales. No prolongan el último éxito para rellenar un reinicio o una interrupción.

En [Explorar](http://127.0.0.1:3000/explore), elige **TaskFlow**. Consulta `taskflow:https_probe:success` para el resultado reciente y `taskflow:https_coverage:ratio24h` para la cobertura. El resultado queda vacío tras 30 s sin sondeos. Mientras falte historial, la vista indica **Parcial** o **Sin datos** y omite la disponibilidad y el margen diarios. Tras un arranque sin historial hacen falta 24 horas de medición. Una interrupción puede afectar a la cobertura hasta que el hueco salga de la ventana.

Con cobertura completa, `taskflow:https_availability:ratio24h` se calcula como uno menos los fallos divididos por las observaciones. Con 8 640 sondeos se admiten **ocho fallos**. El noveno deja `taskflow:https_budget:remaining24h` en −1. La recuperación de la ruta puede preceder a la del margen.

| Alerta local | Condición mantenida | Comprobación de recuperación |
| --- | --- | --- |
| `TaskFlowHttpsUnavailable` | Un minuto de fallos. | Verifica que `up` y `probe_success` vuelvan a 1. |
| `TaskFlowHttpsProbeMissing` | Dos minutos sin resultado reciente. | Comprueba el trabajo de Prometheus y que vuelvan a llegar muestras emparejadas. |
| `TaskFlowHttpsCoverageGap` | Cinco minutos con cobertura parcial, sondeo actual e historial entre 24 y 25 horas atrás. | Revisa reinicios y continuidad de la recogida. Confirma que la cobertura vuelve al 100 %. |
| `TaskFlowHttpsBudgetExhausted` | Dos minutos por debajo del objetivo con ventana completa. | Localiza el tramo de fallos y comprueba cómo evoluciona el margen al desplazarse la ventana. |

## Puntualidad

[Notificaciones](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/infrastructure/adapter/output/persistence/ReminderWindowQuery.kt) clasifica cada entrega una sola vez por lectura. Si la consulta se ejecuta a las 12:00 UTC, considera los vencimientos posteriores a las 11:58 del día anterior y hasta las 11:58 de hoy, inclusive. Los dos minutos de margen permiten que venza el plazo de los avisos más recientes.

La demora se mide desde `due_at` hasta `smtp_accepted_at`. Excluye la espera programada antes del vencimiento. La aceptación SMTP puede ir seguida de un rebote. El recibo que actualiza la API es una operación posterior. El p95 del panel usa solo los envíos aceptados con demora válida, mientras que el [tiempo de llamada SMTP](metricas-alertas.md#smtp) mide cada intento.

| Clasificación en `taskflow:reminder_window:count24h` | Tratamiento |
| --- | --- |
| `on_time` | Aceptación dentro de los 120 s. Cuenta en numerador y denominador. |
| `late`, `failed`, `unknown`, `pending` | Aceptación tardía, fallo, resultado incierto o aviso abierto con intento. Cuentan solo en el denominador. |
| `unconfirmed`, `deferred` | Avisos abiertos sin primer intento. Se distinguen los aplazados por decisión explícita de la API. |
| `omitted` | Cancelados u omitidos, incluidos los caducados que se clasificaron como omitidos, aunque hubiera un intento anterior. |
| `unmeasured`, `clock_skew` | Aceptación sin marca histórica o con demora negativa. No permiten calcular una demora válida. |

Las cinco categorías de las tres últimas filas se muestran aparte. Una buena proporción puede coincidir con incidencias anteriores al primer intento. Revisa también las [colas de publicación y RabbitMQ](metricas-alertas.md#colas) para detectar eventos que aún no han llegado a Notificaciones.

Con 99 avisos puntuales y uno tardío se alcanza el 99 % y queda un margen de cero. Sin avisos evaluables, el volumen es cero y se omiten la proporción y el margen. Entre 1 y 99 avisos se muestra **Muestra pequeña**.

- `TaskFlowReminderBudgetExhausted` se activa tras cinco minutos por debajo del objetivo con al menos 100 avisos. Compara los resultados por categoría y sigue una [traza de entrega](telemetria.md).
- `TaskFlowReminderOverdue` se activa si durante un minuto el aviso abierto más antiguo supera los 120 s. Basta un aviso, incluso sin intento o fuera de la ventana diaria. Se excluyen los aplazamientos explícitos. Comprueba autorización, trabajadores y proveedor. Verifica que baje `taskflow:reminder_oldest:seconds`. Ante un resultado incierto, [concilia con el proveedor](notificaciones-smtp.md#investigación-de-incidencias) antes de considerar otro envío.

## Mediciones

Cada réplica consulta su base cada 30 s. Prometheus toma una sola lectura completa, la más reciente de una réplica accesible, con antigüedad máxima de 90 s y sin fecha futura. Así evita mezclar categorías de distintos instantes o sumar dos veces la misma base. Cuando falta una lectura válida, el panel deja de mostrar los volúmenes y porcentajes anteriores.

- `TaskFlowReminderSnapshotMissing` avisa tras dos minutos sin lectura válida o sin p95 cuando hay aceptaciones medibles. Revisa la conexión a PostgreSQL, la ejecución del muestreo y `taskflow_reminder_sample_timestamp_seconds`. Confirma que vuelven las diez categorías y que avanza la marca de tiempo.
- `TaskFlowReminderClockSkew` avisa tras un minuto con demoras negativas o una marca de lectura más de 10 s en el futuro. Comprueba los relojes de los servidores y la procedencia de las marcas. Un caso histórico seguirá visible hasta salir de la ventana.

Las ocho alertas aparecen en [Diagnóstico y alertas](http://127.0.0.1:3000/d/taskflow-ops). La evaluación es local y depende de Prometheus. Si este se detiene, también se detiene la evaluación.

## Ajustar y probar

Las [reglas de objetivos](../../infrastructure/ops/alerts/slo.rules.yml) definen `taskflow:https_target:ratio` y `taskflow:reminder_target:ratio`. Al cambiar esas proporciones, se actualizan la comparación, el margen y las alertas. Para modificar el plazo, cambia también los 120 s de [MaintainQueues](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/MaintainQueues.kt), la alerta de antigüedad y el [panel](../../infrastructure/ops/dashboards/taskflow-slo.json). Si cambias el intervalo del sondeo o el mínimo de 100 avisos, revisa la cobertura esperada y los límites de evaluación.

Desde la raíz, ejecuta `node --test infrastructure/ops/metrics.test.mjs` con Node.js 24 y Docker. [Las pruebas de Prometheus](../../infrastructure/ops/alerts/slo.test.yml) simulan más de un día sin esperar en tiempo real. Cubren fallos y huecos, recuperación del margen, réplicas con datos discordantes, lecturas obsoletas, ausencia de actividad y retrasos aislados. Actualiza los casos límite al modificar un objetivo.
