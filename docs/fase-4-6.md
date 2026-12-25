# Bloque 4.6 · Despliegue y reversión

El [bloque 5.1](fase-5-1.md) amplía este procedimiento para incluir Angular. Esta página conserva el diseño de la fase 4 y las mediciones del ensayo original.

En el bloque 4.6 la unidad de despliegue era la pareja **API y Notificaciones**. Cada servicio usa una imagen y una base propias. Para volver a una versión anterior hace falta saber qué dos imágenes funcionaron juntas, qué configuración cargaban y qué cambios se aplicaron en las bases.

## Cómo decide el sistema

| Situación | Decisión |
| --- | --- |
| Falta una imagen previa o la configuración es inválida antes de una actualización | Se cancela el cambio antes de interrumpir a los usuarios. |
| La candidata arranca y los servicios, la cola y la ruta HTTPS responden | Se abre el acceso y se registra la nueva pareja. |
| La candidata falla y las dos bases conservan la misma identidad e historial | Se intenta recuperar automáticamente la pareja que funcionaba. El trabajo de actualización informa del fallo. |
| Una migración impide volver al esquema anterior o falla la recuperación | Se impide una vuelta automática incompatible. Se conservan el registro, los volúmenes y la información del incidente. |
| Se solicita `rollback` | El sistema compara las dos versiones y recupera la anterior solo si sigue siendo compatible. |
| Queda una operación pendiente | `recover` intenta detener primero el proxy y las aplicaciones, después comprueba la última pareja confirmada. |

El [procedimiento de producción](operations/despliegue-reversion.md) detalla la configuración, las aprobaciones, los límites y las acciones ante incidentes. La [estrategia de cambio](../infrastructure/ops/release/strategy.mjs) separa las decisiones del [manejo de Docker](../infrastructure/ops/release/docker.mjs), el [registro de versiones](../infrastructure/ops/release/store.mjs), la [comprobación de Flyway](../infrastructure/ops/release/schema.mjs) y las [pruebas de disponibilidad](../infrastructure/ops/release/health.mjs).

## Repetir el ensayo local

En la revisión histórica `eb16989`, usa Linux o WSL con almacenamiento POSIX, Node.js 24, JDK 21, PowerShell 7.2 o posterior, curl y Docker Compose v2 con un motor local. Los comandos actuales incluyen la compilación de Angular y un fallo adicional. Sigue las [instrucciones del ensayo actual](fase-5-1.md#repetir-el-ensayo-local) desde una copia reciente.

```sh
npm run check:ops
npm run test:release
```

Si ya compilaste los JAR, ejecuta `node infrastructure/ops/lab/release.mjs`. La [prueba](../infrastructure/ops/lab/release.mjs) usa un nombre de proyecto aleatorio, puertos libres en la interfaz local, claves temporales y Mailpit. Necesita las imágenes de la pila o acceso para descargarlas. Reserva espacio para los dos pares de imágenes, los contenedores temporales y las sustituciones. En motores con el controlador `vfs`, el coste puede ser de varios gigabytes por cambio.

1. A y B empaquetan los mismos JAR verificados con etiquetas de imagen distintas. Se comprueba que Docker les asigne identificadores diferentes. En el servidor real, el flujo exige referencias de GHCR con digest completo.
2. Se activa A y se conserva un identificador de usuario sintético como testigo. Una candidata de prueba devuelve 503 en la ruta de salud de Nginx. El cambio debe fallar y recuperar A.
3. Se activa B correctamente y se vuelve a A mediante `rollback`. Se comprueban los identificadores de las imágenes, el consumidor de RabbitMQ, la configuración, el esquema y la persistencia del usuario.
4. Se deja B arrancada con una operación sin confirmar. `recover` debe aislarla y restablecer A. En cada validación se comprueba que una petición de inicio de sesión reciba 503 durante el mantenimiento y que la API vuelva a exigir sesión al abrir el acceso.
5. Se prueba el registro, el acceso, la confirmación por correo, el envío de un aviso y el diagnóstico en Grafana. Al terminar se retiran los contenedores, las imágenes y los volúmenes del proyecto temporal.

## Cómo interpretar el tiempo de cambio

El ensayo mide desde la orden de corte hasta la comprobación de la versión activa. Incluye parte de los controles y proporciona una referencia para planificar el mantenimiento. El arranque inicial empieza con una instalación vacía. Los casos incompatibles de historial y los fallos de almacenamiento se prueban de forma controlada en las pruebas unitarias. La publicación en GHCR y la activación en un servidor externo requieren una ejecución autorizada aparte.

## Resultados del ensayo con Docker

El 24 de diciembre de 2026 se completó el recorrido en un proyecto aislado con PostgreSQL 17, RabbitMQ, Nginx, Mailpit y las dos aplicaciones. Se configuró Nginx para devolver 503 en la ruta de salud de la candidata defectuosa. La prueba comprobó que también se rechazara el inicio de sesión durante la validación y que la versión recuperada volviera a exigir credenciales con HTTP 401.

| Operación | Pareja activa al terminar | Tiempo observado |
| --- | --- | ---: |
| Primera instalación | A | 69,1 s |
| Candidata con HTTP 503 y retorno automático | A | 122,6 s |
| Actualización correcta | B | 70,0 s |
| Reversión manual | A | 62,7 s |
| Recuperación de la actualización sin confirmar | A | 68,7 s |

El identificador de usuario se conservó tras los cambios. La última prueba confirmó el registro, el acceso, la entrega autenticada, los recibos y la consulta de métricas y trazas. Durante la preparación del ensayo, la recreación simultánea de todos los contenedores de observabilidad agotó el disco con el controlador `vfs`. El flujo ahora sustituye esos servicios por grupos y mantiene juntos Prometheus y su sonda, que comparten la red. Antes de una ejecución real comprueba el espacio libre y reserva tiempo para una reversión completa.

Una actualización válida de 70 segundos ya ocuparía buena parte del margen diario de 86,4 segundos de un objetivo del 99,9 % si el acceso estuviera indisponible durante todo ese intervalo. La medición de esta tabla incluye verificaciones. Para evaluar el impacto real mide una ruta de usuario desde fuera de la pila y registra también el mantenimiento.
