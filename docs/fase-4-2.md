# Bloque 4.2 · Disponibilidad y puntualidad

En la [traza del bloque 4.1](fase-4-1.md#resultados-de-laboratorio), el recorrido completo duró 25,90 segundos y la llamada SMTP solo 36,55 milisegundos. Para saber si el recordatorio llegó a tiempo al servidor de correo hay que compararlo con la hora que eligió la persona. Un aviso creado hoy para mañana puede esperar un día y seguir siendo puntual.

## Objetivos de laboratorio

| Indicador | Punto de partida | Qué cuenta |
| --- | --- | --- |
| Disponibilidad por HTTPS | 99,9 % de las observaciones en 24 horas | Una sonda comprueba TLS, el proxy y el estado de la API cada 10 segundos. La cobertura informa cuánto tiempo se ha observado. |
| Puntualidad SMTP | 99 % en 120 segundos o menos | Desde la hora programada hasta la aceptación que observa Notificaciones. Se cuenta una sola vez cada aviso con intento SMTP, incluso si se reintenta. |

Los porcentajes sirven para ensayar las alertas. Hay que contrastarlos con tráfico, costes y necesidades reales antes de comprometerlos en producción. La ventana de negocio para iniciar un envío sigue siendo de 15 minutos. El objetivo de dos minutos no cancela los intentos restantes ni cambia los permisos.

## Actualizar desde el bloque 4.1

Conserva una copia restaurable de ambas bases y el nombre del proyecto. La API permanece en V16. Flyway aplica V4 en Notificaciones al iniciar la nueva versión. Las aceptaciones anteriores carecen de una marca SMTP exacta y se muestran por separado. No se reconstruyen a partir del recibo. La actualización conserva las identidades y los eventos v1.

## Comprobar la instalación

Desde la raíz, con JDK 21, Node.js 24, Docker Compose v2 y PowerShell 7.2 o superior, ejecuta los siguientes comandos. La [guía local](operations/bloque-d.md) explica los puertos y el acceso a Grafana.

```powershell
./infrastructure/ops/Start-TaskFlow.ps1
./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace -CheckSlo
```

1. La [sonda HTTPS](operations/sonda-https.md) exige respuesta 200, JSON con estado `UP` y un certificado de confianza para el nombre esperado. Atraviesa Nginx dentro de la pila. La disponibilidad de cada aplicación incluye su base PostgreSQL. Una interrupción de RabbitMQ o SMTP no impide guardar tareas y se investiga con las señales de transporte. El resultado no incluye el DNS público ni el acceso desde Internet.
2. El [verificador](../infrastructure/ops/check-slo.mjs) comprueba que Grafana tenga el panel, que Prometheus lea los ocho objetivos y que la última muestra de Notificaciones tenga las diez categorías y como máximo 90 segundos de antigüedad.
3. Abre [Objetivos de servicio](http://127.0.0.1:3000/d/taskflow-slo). Una entrega reciente entra en la ventana cuando pasan los 120 segundos de margen. Si no hay volumen, la puntualidad no tiene valor. La disponibilidad diaria necesita 8 640 observaciones. Usa la [guía de indicadores y alertas](operations/objetivos-servicio.md) para interpretar los datos.

Para verificar la configuración y las alertas con series sintéticas ejecuta `npm run check:ops`. Para generar tráfico con dos trabajadores y un buzón de laboratorio ejecuta las dos variantes siguientes de forma consecutiva. Ambas crean y retiran sus propios servicios.

```sh
npm run test:delivery-load -- 30000
npm run test:delivery-load -- 5000
```

## Qué se mide

[DispatchReminders](../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/DispatchReminders.kt) lee el reloj al recibir la aceptación de SMTP. La misma actualización que cambia el estado a `SENT` guarda `smtp_accepted_at` si la reserva sigue vigente. Una respuesta de un trabajador obsoleto no cambia la medición. El recibo de la API y sus reintentos tienen su propia cola.

La [consulta JDBC](../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/infrastructure/adapter/output/persistence/ReminderWindowQuery.kt) lee una fila por recordatorio, con el último horario vigente. Una lectura de la base aporta todos los recuentos, el p95 y la edad del aviso pendiente más antiguo sin aplazamiento por permiso. El [adaptador de métricas](../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/infrastructure/adapter/input/scheduling/ReminderMetrics.kt) refresca esos valores cada 30 segundos. Las consultas de Prometheus no acceden a PostgreSQL. Las métricas no contienen identificadores, direcciones ni títulos.

El indicador es condicional al inicio de SMTP. Un corte de RabbitMQ puede impedir incluso que exista una fila en Notificaciones. Comprueba también las [alertas de transporte y colas](operations/metricas-alertas.md), las autorizaciones aún sin respuesta y las omisiones. Que el proveedor acepte un correo tampoco acredita que el destinatario lo haya recibido en su buzón.

## Resultados con dos trabajadores

Cada ejecución de la [prueba de carga](../infrastructure/dev/delivery-load.mjs) programó 200 avisos con una API, dos procesos de Notificaciones, dos PostgreSQL, RabbitMQ y Mailpit. La hora programada era un segundo anterior a la creación del lote. Los percentiles de esta tabla parten de esa hora. La [prueba de fase 3](fase-3.md#medición-de-entregas) partía de la creación del evento.

| Pausa | Mediana hasta aceptación | p95 | Máximo | En 120 s | Duplicados |
| --- | ---: | ---: | ---: | ---: | ---: |
| 30 s | 31,584 s | 59,383 s | 59,629 s | 130 de 130 | 0 |
| 5 s | 8,565 s | 15,171 s | 15,379 s | 130 de 130 | 0 |

En cada pasada se recibieron 220 eventos. El conjunto de destinatarios coincidió con los 130 autorizados. Se respetaron las 20 cancelaciones y las 50 preferencias de correo desactivadas. Otra pasada de los trabajadores mantuvo el recuento. Se conserva el intervalo habitual de 30 s. Con 5 s la consulta de la cola se repetiría seis veces más en reposo. Son dos muestras locales y el resultado es sensible a la posición del lote en el ciclo de los trabajadores.

## Ensayo de interrupción

El 24 de diciembre de 2026, una instalación desechable completó el registro, el acceso, la verificación de cuenta, un aviso con recibo, la recuperación de contraseña y el cierre de la sesión anterior. Grafana encontró los nueve tramos y sus registros. Prometheus cargó 25 reglas de cálculo y 19 alertas. Los ocho objetivos estaban accesibles.

En esa instalación se detuvo solo la base de la API. El puerto de métricas siguió respondiendo y la sonda de disponibilidad falló. Tras un minuto de fallo sostenido se activó `TaskFlowHttpsUnavailable`. Una fila pendiente sin aplazamiento y con cinco minutos de retraso bastó para activar `TaskFlowReminderOverdue`. Al arrancar la base y resolver la fila de prueba, ambas alertas se despejaron. El ensayo añadió también seis resultados controlados que incluían un fallo y una aceptación incierta. La medición inicial dio 1 de 4 evaluables, con un aviso aplazado y otro todavía sin comprobar fuera del denominador.

Las 81 pruebas de Notificaciones superaron el control de arquitectura y dejaron el 97,93 % de las líneas cubiertas. Pasaron las 25 pruebas de operación. El ensayo de recuperación desde V12 conservó las identidades y distinguió una aceptación antigua sin hora de una nueva tras un reintento. Recuperar el recibo no modificó esa hora. El día completo para comprobar los márgenes se simuló con `promtool`. La ejecución real duró unos minutos.
