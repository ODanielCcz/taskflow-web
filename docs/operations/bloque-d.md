# TaskFlow local con Docker y HTTPS

Necesitas Java 21, Node.js 24, Docker Compose v2 con `--wait` y `start_interval`, y PowerShell 7.2 o superior. Usa Docker Engine 25 o posterior para que se respete el intervalo inicial de la comprobación web. Si ya usas el entorno de desarrollo, ejecuta `npm stop` para liberar el puerto 8025 de Mailpit. Si conservas una base de la fase 2, sigue primero el [procedimiento de actualización desde V12](modulos-9-14.md#actualizar-desde-v12).

Desde la raíz del monorepo, ejecuta el siguiente comando.

```powershell
.\infrastructure\ops\Start-TaskFlow.ps1
```

Gradle genera los JAR de `taskflow-api` y `taskflow-notifications`. La primera ejecución prepara las claves y un certificado autofirmado en `.local`. El arranque prepara las dos bases de datos y verifica el traslado antes de levantar las aplicaciones. Docker compila Angular y las dos imágenes de Java. La comprobación del contenedor web espera una respuesta válida de `/login`. Para probar también los recursos de Angular, la continuidad de una sesión y la vuelta a la versión anterior, sigue el [ensayo aislado del bloque 5.1](../fase-5-1.md#repetir-el-ensayo-local).

Abre [TaskFlow en HTTPS](https://localhost:8443/login). Nginx sirve Angular, envía `/api/` a la API y rechaza las rutas `/internal` con HTTP 404. El servicio de notificaciones usa estas últimas solo dentro de Docker. El panel de [Grafana](http://127.0.0.1:3000/d/taskflow) muestra la actividad de los dos procesos y de RabbitMQ. [Mailpit](http://127.0.0.1:8025) recoge los correos de prueba.

La composición local permite conectar DBeaver a `127.0.0.1`. La base y el usuario de la API se llaman `taskflow` y usan el puerto 55433. La base y el usuario de notificaciones se llaman `notifications` y usan el 55435. Consulta las claves correspondientes en `.local/stack.env`. La composición de producción mantiene ambas bases en redes privadas.

```powershell
.\infrastructure\ops\LocalStack.ps1 status
.\infrastructure\ops\Test-LocalStack.ps1
.\infrastructure\ops\LocalStack.ps1 down
```

La prueba registra una cuenta temporal, verifica el correo, activa los avisos, programa uno y comprueba que llegue una sola copia a Mailpit y que la API muestre `SENT`. Después comprueba la recuperación de contraseña, la revocación y la eliminación de la cuenta. El apagado conserva los volúmenes. Guarda las claves junto con sus copias de seguridad.

Los bloques [4.1](../fase-4-1.md) y [4.2](../fase-4-2.md) añaden los paneles de [diagnóstico](http://127.0.0.1:3000/d/taskflow-ops) y [objetivos](http://127.0.0.1:3000/d/taskflow-slo). Usa la comprobación conjunta `./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace -CheckSlo`. Ejecútala **antes** de detener la pila y conserva el identificador que imprime. Comprueba la [traza de nueve tramos](telemetria.md) con sus registros, las fuentes de Grafana y sus enlaces. La prueba requiere el muestreo local de `1.0` y la exportación activa. La variante sin `-CheckTrace` sigue siendo útil si se ha desactivado OTLP.

En la pila HTTPS las dos aplicaciones se autentican con Mailpit por STARTTLS. Consulta [cómo se preparan y renuevan los archivos privados del buzón](../fase-4-5.md#probar-con-el-buzón-privado).

## Contrato REST

El perfil `prod` usado en la pila desactiva Swagger. Al ejecutar Spring en desarrollo, abre [Swagger UI](http://localhost:8080/swagger-ui/index.html) o descarga [OpenAPI](http://localhost:8080/v3/api-docs). Usa `Authorize` con el `accessToken` de `POST /api/auth/login`. En clientes JSON omite `X-TaskFlow-Web` y envía el `refreshToken` en el cuerpo al renovar o salir. La web envía `X-TaskFlow-Web` con valor 1 y usa la cookie HttpOnly.

- `GET /api/tasks/page?size=30&page=0&priority=HIGH` devuelve `items` y `hasMore`.
- `GET /api/tasks/counters?day=2026-12-18` devuelve totales independientes de la página.
- `GET /api/tasks/month?day=2026-12-18` agrupa cantidades por día.

## Comprobaciones y carga

En Windows, desde la raíz del repositorio, ejecuta los siguientes comandos. En Linux o macOS puedes sustituir la primera línea por `bash backend/gradlew -p backend check jacocoTestReport bootJar`.

```powershell
.\backend\gradlew.bat -p backend check jacocoTestReport bootJar
npm run check:ops
.\infrastructure\ops\Test-Load.ps1
```

El último comando combina `compose.stack.yaml` y `compose.load.yaml` en un proyecto temporal con nombre aleatorio, imágenes de aplicación propias, dos PostgreSQL en memoria, RabbitMQ, un buzón interno y un puerto local dinámico para la API. Al terminar retira únicamente los recursos del proyecto de carga.

La prueba registra una cuenta de laboratorio y genera 10 000 tareas. `EXPLAIN ANALYZE` muestra los planes para prioridad y próximas tareas. k6 mide páginas, búsquedas, contadores y calendario con cinco usuarios virtuales durante veinte segundos. Los umbrales exigen cero errores, respuestas válidas y p95 inferior a un segundo. La medición se limita a consultas de la API. Quedan fuera TLS, el renderizado de Angular y el tiempo de entrega de avisos.

La migración V7 añade dos índices parciales para tareas activas por prioridad y pendientes por vencimiento. La prueba local inicial registró 888 respuestas válidas y p95 de 21,97 ms. Los planes usaron `tasks_active_priority` y `tasks_pending_schedule`. En el ensayo de la fase 3 del 24 de diciembre de 2026, con las dos JVM y el broker activos, las 728 solicitudes fueron válidas. El p95 fue de 91,28 ms y la media de 32,42 ms. Estas cifras locales dependen del equipo y los datos.

## Límites de arquitectura y seguridad

ArchUnit comprueba la independencia del núcleo y evita que los adaptadores HTTP importen directamente persistencia o JDBC. El frontend valida la dirección de las dependencias entre niveles atómicos. La verificación de contraseña devuelve el identificador y la versión que se vuelve a comprobar con bloqueo de fila al crear la sesión. Las operaciones de confirmación comparten diez solicitudes por minuto y por cuenta, incluidas las válidas. El contador se conserva aunque la operación falle. Consulta `FeaturesTest` para las regresiones de autorización, auditoría, validación de texto y OpenAPI.
