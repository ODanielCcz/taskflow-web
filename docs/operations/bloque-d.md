# TaskFlow local con Docker

Usa Java 21, Docker con Compose y PowerShell 7.2 o superior. Si tienes el entorno de desarrollo activo, detén sus contenedores con `npm stop` para liberar el buzón en el puerto 8025. Desde la raíz del monorepo ejecuta

```powershell
.\infrastructure\ops\Start-TaskFlow.ps1
```

La primera ejecución genera claves y certificado en .local. Las siguientes reutilizan esos archivos y el volumen de PostgreSQL. El script compila el JAR y Docker compila Angular. Abre https://localhost:8443/login. El certificado es autofirmado para desarrollo. El proxy sirve /api/ desde Spring y las rutas de Angular desde Nginx. El perfil local conserva la conexión de DBeaver por 127.0.0.1:55433.

```powershell
.\infrastructure\ops\LocalStack.ps1 status
.\infrastructure\ops\LocalStack.ps1 down
```

## Contrato REST

El perfil prod de Docker mantiene Swagger desactivado. En una ejecución local de Spring con las variables de conexión y firma del proyecto, abre http://localhost:8080/swagger-ui/index.html o descarga http://localhost:8080/v3/api-docs. Usa Authorize con el accessToken obtenido por POST /api/auth/login. En clientes JSON omite X-TaskFlow-Web y envía refreshToken en el cuerpo al renovar o salir. La web envía X-TaskFlow-Web con valor 1 y usa la cookie HttpOnly.

- GET /api/tasks/page?size=30&page=0&priority=HIGH devuelve items y hasMore.
- GET /api/tasks/counters?day=2026-12-18 devuelve totales independientes de la página.
- GET /api/tasks/month?day=2026-12-18 agrupa cantidades por día.

## Comprobaciones

```powershell
.\backend\taskflow-api\gradlew.bat -p backend/taskflow-api check bootJar
.\infrastructure\ops\Test-Load.ps1
```

El segundo comando crea un proyecto Compose temporal con PostgreSQL en memoria y puertos locales dinámicos. Registra una cuenta temporal y genera 10,000 tareas. EXPLAIN ANALYZE muestra los planes para prioridad y próximas tareas. k6 comprueba páginas, búsquedas, contadores y calendario con cinco usuarios virtuales durante veinte segundos. Los umbrales exigen cero errores, respuestas válidas y p95 inferior a un segundo. No se miden TLS ni tiempos de renderizado.

La migración V7 añade dos índices parciales para tareas activas por prioridad y pendientes por vencimiento. La prueba local inicial registró 888 respuestas válidas y p95 de 21,97 ms. Los planes usaron tasks_active_priority y tasks_pending_schedule. Estos valores dependen del equipo y los datos.

## Límites de arquitectura y seguridad

ArchUnit comprueba la independencia del núcleo y evita que los adaptadores HTTP importen directamente persistencia o JDBC. El frontend valida la dirección de las dependencias entre niveles atómicos. La verificación de contraseña devuelve el identificador y la versión que se vuelve a comprobar con bloqueo de fila al crear la sesión. Las operaciones de confirmación comparten diez solicitudes por minuto y por cuenta, incluidas las válidas. El contador se conserva aunque la operación falle. Consulta FeaturesTest para las regresiones de autorización, auditoría, validación de texto y OpenAPI.
