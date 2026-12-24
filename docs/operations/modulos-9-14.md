# TaskFlow · Operación de los módulos 9 a 14

## Elegir el entorno

- Para desarrollo desde la raíz usa `npm start`. La configuración de desarrollo se guarda en `.local/dev.env` y los servicios auxiliares se definen en `compose.yaml`.
- La [pila HTTPS](bloque-d.md) usa `compose.stack.yaml` y sus propios volúmenes de PostgreSQL y RabbitMQ. La variante local añade Angular, Mailpit y acceso por DBeaver. Si el desarrollo ocupa el puerto 8025, detenlo antes con `npm stop`. Las cuentas de un entorno permanecen separadas de las del otro.

**Si ya tienes una instalación de fase 2**, sigue [la preparación para V12](#actualizar-desde-v12) antes de iniciar la nueva versión.

Con PowerShell 7.2 o superior, Node.js 24, Java 21 y Docker Compose v2, ejecuta los siguientes comandos desde la raíz del repositorio.

```powershell
.\infrastructure\ops\Start-TaskFlow.ps1
.\infrastructure\ops\Test-LocalStack.ps1
.\infrastructure\ops\LocalStack.ps1 status
```

El [ensayo de correo](../fase-4-5.md) añade `compose.smtp.yaml` y credenciales independientes en `.local/smtp.env` y `.local/smtp/` para exigir STARTTLS y autenticación en Mailpit.

El archivo ignorado `.local/stack.env` contiene claves independientes para las bases, RabbitMQ, la comunicación entre servicios, JWT y Grafana. El certificado autofirmado para `localhost` y `127.0.0.1` dura 60 días. La prueba de HTTPS acepta ese certificado solo en el equipo local. El script comprueba que el proxy bloquee las rutas internas, registra una cuenta temporal, verifica su correo y comprueba un recordatorio de extremo a extremo. Después de las pruebas de recuperación y revocación elimina esa cuenta.

| Servicio | Acceso en la pila HTTPS local |
| --- | --- |
| Web y API | `https://localhost:8443/login` y `https://localhost:8443/api` |
| Disponibilidad de la API | `https://localhost:8443/actuator/health` |
| Mailpit | `http://127.0.0.1:8025` |
| Grafana | [Operación](http://127.0.0.1:3000/d/taskflow) y [diagnóstico y alertas](http://127.0.0.1:3000/d/taskflow-ops) |
| OpenTelemetry Collector | `otel-collector:4318`, receptor OTLP/HTTP privado de ambas JVM |
| Loki y Tempo | `loki:3100` y `tempo:3200`, acceso por Grafana en la red de telemetría |
| DBeaver con `taskflow` | `127.0.0.1:55433` y `TASKFLOW_DB_PASSWORD` |
| DBeaver con `notifications` | `127.0.0.1:55435` y `TASKFLOW_NOTIFICATIONS_DB_PASSWORD` |
| Prometheus | `prometheus:9090` en la red de métricas |
| Métricas de las dos JVM | `api:9091` y `notifications:9091` en la red de métricas |
| RabbitMQ | [AMQPS](seguridad-rabbitmq.md) en `broker:5671` y métricas en `broker:15692`, sin puertos publicados |

Para apagar la pila local usa `.\infrastructure\ops\LocalStack.ps1 down`. Se conservan las dos bases, RabbitMQ, Grafana, Prometheus y los volúmenes de Loki y Tempo. Estos dos últimos tienen una retención configurada de siete días. Tras cambiar el código usa `Start-TaskFlow.ps1` para volver a compilar las dos aplicaciones. Conserva los secretos junto a sus respaldos. Cambiar solo las variables del entorno no cambia las contraseñas almacenadas en volúmenes existentes.

## Actualizar desde V12

La actualización separa el historial de notificaciones del resto de los datos. Acuerda una ventana de mantenimiento antes de activar la versión nueva.

1. Detén todas las instancias que escriben en las bases, incluida la API anterior. En la pila local, antes de cambiar el código de la fase 2, usa `docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml stop api`. Deja PostgreSQL activo para el respaldo. Evita `down --volumes` en instalaciones con datos.
2. Guarda las claves y los certificados en un almacén restringido. Crea una copia de la base de la API con `pg_dump` y prueba su restauración en PostgreSQL aislado. Si ya existe una base de notificaciones, respáldala en el mismo corte. Cierra DBeaver y las demás conexiones antes del traslado. Conserva también el estado del volumen de RabbitMQ si tienes mensajes persistentes.
3. En local, `New-LocalStack.ps1` añade las tres claves que faltaban en los archivos antiguos sin sustituir las existentes. Si detecta una actualización parcial, recupera el archivo de respaldo correspondiente a los volúmenes. En producción prepara las claves nuevas según la sección de despliegue y conserva las anteriores.
4. Inicia la versión nueva mediante `Start-TaskFlow.ps1` en local o el flujo de despliegue autorizado en producción. Ambos esperan a que `db` y `notifications-db` estén disponibles antes de invocar `node infrastructure/dev/transfer.mjs --stack <archivo-de-entorno>`. El procedimiento comprueba la pareja de bases y realiza el traslado cuando corresponde. Si falla, el script se detiene antes de iniciar los dos servicios nuevos. Investiga el error con los escritores detenidos.
5. Comprueba ambas aplicaciones y el estado de las colas según la [guía de la fase 3](../fase-3.md). En laboratorio, verifica la entrega y el recibo en la API con `Test-LocalStack.ps1`. Antes de volver a una versión anterior confirma la compatibilidad de los esquemas y el estado de los envíos ya aceptados por SMTP.

## Módulo 9 · Planificación

Usa el JWT como Bearer. Crea la tarea con `POST /api/tasks` y guarda su identificador. Puedes enviar solamente el título o incluir descripción y planificación en la misma petición.

```json
{
  "title": "Estudiar JDBC",
  "description": null,
  "plan": { "priority": "HIGH", "dueDate": "2028-02-29", "category": "Estudio", "tags": ["kotlin", "api"] }
}
```

Para editar título, descripción y planificación juntos, envía la misma estructura a `PUT /api/tasks/{id}`. Incluye siempre `description` y `plan`. Usa `null` para borrar la descripción y `{}` para restablecer el plan. La web añade `expected`, una copia de esos tres campos con los valores al abrir el editor, y `expectedVersion`, el número de versión de la fila. Un cambio previo produce 409 y se conserva la versión almacenada. Un cliente que omite ambos controles puede reemplazar los valores vigentes. La edición conserva el estado de finalización.

| Operación | Ruta y cuerpo |
| --- | --- |
| Cambiar solo prioridad | PATCH /api/tasks/{id}/priority con {"priority":"HIGH","expectedVersion":1} |
| Mover fecha | PATCH /api/tasks/{id}/due-date con {"dueDate":"2028-03-01","expectedVersion":1} |
| Reemplazar planificación | PUT /api/tasks/{id}/plan con el JSON de abajo |
| Detalle y subtareas | GET /api/tasks/{id}/plan |
| Nueva subtarea | POST /api/tasks/{id}/subtasks con {"title":"Leer capítulo"} |
| Completar o reabrir | PATCH /api/tasks/{id}/subtasks/{item} con {"done":true} o {"done":false} |
| Quitar subtarea | DELETE /api/tasks/{id}/subtasks/{item} |
| Filtros | GET /api/tasks/search?q=leer&priority=HIGH&category=Estudio&tag=kotlin&dueBefore=2027-01-01&status=PENDING&page=0&size=20 |
| Estadísticas de tareas visibles | GET /api/tasks/stats |
| Enviar a papelera | DELETE /api/tasks/{id} |
| Consultar papelera | GET /api/tasks/trash con los mismos filtros |
| Restaurar | POST /api/tasks/{id}/restore |

```json
{
  "priority": "HIGH",
  "dueDate": "2026-12-31",
  "category": "Estudio",
  "tags": ["kotlin", "api"]
}
```

Prioridades LOW, NORMAL y HIGH. El vencimiento es una fecha sin hora. dueBefore excluye la fecha indicada. La búsqueda de texto ignora mayúsculas en título, descripción, categoría y etiquetas. Categoría y etiqueta requieren coincidencia exacta. Máximo 20 etiquetas sin comas y páginas de 1 a 100 resultados. Las etiquetas forman un conjunto sin orden garantizado. El borrado conserva el plan y las subtareas hasta la restauración o la eliminación definitiva de la cuenta.

## Módulos 10 y 11 · Cuentas y seguridad

| Operación | Petición |
| --- | --- |
| Consultar correo, verificación y rol | GET /api/users/me/settings |
| Solicitar verificación | POST /api/users/me/verification |
| Confirmar código | POST /api/auth/verify con {"code":"…"} |
| Solicitar recuperación | POST /api/auth/recovery con {"email":"ana@example.org"} |
| Restablecer | POST /api/auth/reset con {"code":"…","newPassword":"…"} |
| Cambiar contraseña | PUT /api/users/me/password con {"currentPassword":"…","newPassword":"…"} |
| Listar sesiones activas | GET /api/users/me/sessions |
| Revocar una renovación | DELETE /api/users/me/sessions/{id} |
| Revocar todas las sesiones y JWT | DELETE /api/users/me/sessions |
| Eliminar cuenta, tareas y sesiones definitivamente | DELETE /api/users/me con {"currentPassword":"…"} |
| Consultar últimos 100 eventos como ADMIN | GET /api/admin/audit |

Los códigos llegan por correo, vencen en 15 minutos y admiten un uso. Cada solicitud sustituye el código anterior del mismo tipo. Un 202 indica aceptación de la solicitud. La entrega depende de SMTP. Los códigos de cuenta se envían tras confirmar la transacción. Desde la [fase 3](../fase-3.md) un servicio independiente entrega los recordatorios personales. La verificación es opcional para mantener compatible el login actual.

Cambiar o recuperar la contraseña incrementa la versión de credenciales e invalida todas las sesiones y JWT anteriores. Revocar una sola sesión conserva la vigencia restante del JWT. El registro asigna USER. La promoción a ADMIN es una operación controlada de base de datos sobre un UUID verificado. No se promociona automáticamente a ninguna cuenta. El administrador tiene acceso al registro de auditoría y sigue sujeto al aislamiento de tareas.

El filtro admite por defecto 30 peticiones POST de autenticación por IP y minuto. Se configura con TASKFLOW_AUTH_LIMIT. Nginx añade un límite de 10 por minuto con ráfaga de 10. Cada hora se retiran códigos, sesiones y contadores vencidos y registros de auditoría de más de 90 días. Los eventos de login incluyen el resultado sin guardar la contraseña, el token ni el correo.

## Calidad y pruebas

Desde la raíz en Windows puedes verificar los dos módulos con la misma ejecución de Gradle.

```powershell
.\backend\gradlew.bat -p backend check jacocoTestReport bootJar
node --test infrastructure/ops/stack.test.mjs
.\infrastructure\ops\Test-Load.ps1
```

En Linux o macOS usa `bash backend/gradlew -p backend check jacocoTestReport bootJar`. Cada módulo aplica JUnit, las reglas de arquitectura, Detekt, ktlint y un mínimo del 85 % de líneas con JaCoCo. Los informes se conservan en `backend/taskflow-api/build/reports` y `backend/taskflow-notifications/build/reports`. Testcontainers necesita Docker. La [prueba de carga](bloque-d.md#comprobaciones-y-carga) se ejecuta en un proyecto independiente.

## Módulos 12 a 14 · Despliegue y mantenimiento

En el perfil `prod`, Nginx termina TLS, sobrescribe las cabeceras de reenvío y publica la API y su comprobación de disponibilidad. Las aplicaciones escuchan en el puerto interno 8080 y sirven métricas en el 9091. La comunicación privada de `notifications` hacia `https://api:8080/internal/` requiere `TASKFLOW_SERVICE_KEY`. [La CA interna](../fase-4-3.md) autentica a la API para Nginx y Notificaciones y al broker para ambos procesos. Nginx devuelve 404 para `/internal` y sus subrutas. Solo la API recibe la clave JWT. Las conexiones de PostgreSQL usan redes y credenciales independientes. Mantén cerrados los puertos de Spring, las bases y RabbitMQ.

### Integración y publicación

El flujo `.github/workflows/taskflow.yml` se ejecuta en solicitudes de cambio y envíos a GitHub. Comprueba Angular, los dos módulos de Gradle, el aislamiento de Compose, las consultas y la activación y recuperación de alertas con `promtool`. Después prueba la pila HTTPS, la carga con datos desechables y la integración de Chromium y recuperación con los dos JAR verificados. Conserva los informes de ambos servicios y los JAR como artefactos.

La publicación es opcional. Requiere `Run workflow` en la rama predeterminada con `deploy` activado. El trabajo `publish` carga las dos imágenes probadas, las publica en GHCR y obtiene sus referencias por digest. La imagen de la API conserva el nombre del repositorio. La del segundo servicio añade `-notifications`. La publicación de imágenes se limita a estos dos servicios. La web Angular de laboratorio se añade con `compose.web.yaml`.

Antes de habilitar el despliegue prepara los siguientes elementos.

1. Configura permisos de escritura de paquetes para `publish`. Protege el entorno `production` con aprobación y limita el runner privado Linux etiquetado `taskflow-production` a trabajos de confianza.
2. Instala Node.js 24, Docker Compose, Bash y curl en ese runner. Habilita acceso a `/opt/taskflow` y define la URL pública de estado en `TASKFLOW_HEALTH_URL` con el formato `https://dominio/actuator/health`.
3. Prepara `/etc/taskflow/production.env` con permisos restringidos siguiendo `.env.example`. Usa secretos aleatorios distintos para `TASKFLOW_DB_PASSWORD`, `TASKFLOW_NOTIFICATIONS_DB_PASSWORD`, `TASKFLOW_RABBIT_PUBLISHER_PASSWORD`, `TASKFLOW_RABBIT_CONSUMER_PASSWORD`, `TASKFLOW_JWT_SECRET`, `TASKFLOW_SERVICE_KEY` y `GRAFANA_PASSWORD`. La clave JWT requiere 32 bytes en Base64 y la clave interna al menos 32 caracteres. Configura un directorio TLS absoluto con `cert.pem`, su cadena completa y `key.pem`. Configura `SMTP_TLS=true` y `SMTP_AUTH=true`. Usa una contraseña SMTP exclusiva y [comprueba el proveedor y el remitente](proveedor-smtp.md). Mailpit queda fuera de producción.
4. Prepara [las claves y los certificados internos](../fase-4-3.md#material-de-una-instalación-real) antes de iniciar la instalación. Comprueba [los respaldos](copias-recuperacion.md) y las migraciones antes de aprobar el trabajo. El nombre `taskflow-stack` pertenece a una única instalación. Para la primera separación de bases aplica el [procedimiento de V12](#actualizar-desde-v12).

El script `infrastructure/ops/deploy.sh` valida la configuración, los nombres de los dos paquetes GHCR y sus digest completos. Descarga las dos imágenes y los auxiliares ausentes antes de preparar las bases. Actualiza las JVM respetando el orden de disponibilidad de PostgreSQL, la API y el broker. Después recrea el proxy y los servicios de observabilidad para que lean las configuraciones montadas. Solo registra la pareja en `/opt/taskflow/deployed-image.txt` al obtener un estado `UP` por HTTPS. Ante un fallo, revisa los servicios y los datos antes de intentar una reversión manual.

### Observabilidad

Grafana usa el usuario `admin` y `GRAFANA_PASSWORD`. Mantén esa contraseña separada de la clave de servicio, JWT, RabbitMQ y las bases. En producción la exportación HTTP se dirige a `http://otel-collector:4318` o se desactiva mediante `TASKFLOW_OTLP_ENDPOINT=`. Elige `TASKFLOW_TRACE_SAMPLE_RATE` entre `0` y `1`. Los puertos de Collector, Loki y Tempo quedan sin publicar.

Consulta [diagnóstico y alertas](metricas-alertas.md) y [cómo seguir un envío](telemetria.md). Con el muestreo local predeterminado, `./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace -CheckSlo` comprueba la respuesta de la API, el aviso en Mailpit, las dos fuentes, los enlaces y la correlación en Grafana.

En el panel original se conservan los diez paneles de la API, las colas y la entrega SMTP. Tres paneles adicionales muestran los mensajes listos y sin confirmar en RabbitMQ, la conexión y los consumidores, y la publicación y el consumo por resultado.

- En Prometheus consulta `up` con los trabajos `taskflow`, `notifications`, `broker`, `broker-queues`, `otel-collector`, `loki` y `tempo`. Si desaparece una serie, confirma primero el estado del contenedor y la red de métricas.
- El arranque de la API solo depende de su PostgreSQL. Si RabbitMQ está caído, revisa el contador de eventos pendientes, la conexión del consumidor y la cola del broker al recuperarse.
- En notificaciones, `taskflow_queue_items` separa envíos y recibos. Si se acumulan recibos, revisa la comunicación privada con la API antes de reenviar un correo. Consulta la [guía SMTP](notificaciones-smtp.md) para los resultados inciertos y los reintentos.
