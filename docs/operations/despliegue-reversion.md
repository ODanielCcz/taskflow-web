# Desplegar y revertir TaskFlow

Este procedimiento sirve para una instalación de Docker Compose en **un solo servidor**. El proyecto se llama `taskflow-stack`. Cada cambio interrumpe temporalmente el acceso. Reserva una ventana de mantenimiento. Cada versión incluye el cliente Angular, la API y Notificaciones. Los tres componentes se despliegan y revierten juntos. El servicio depende de ese servidor mientras dure el cambio.

Antes de reservar la ventana, revisa los [criterios de seguridad y de salida](seguridad-produccion.md#antes-de-admitir-usuarios-reales). Comprueba la renovación del certificado del dominio. La política HSTS que envía el proxy en una entrega tiene vigencia de un año.

## Antes de actualizar a V19

Prepara una copia verificada de las dos bases y detén las escrituras antes de arrancar la API. [V19](../../backend/taskflow-api/src/main/resources/db/migration/V19__shared_tag_lookup.sql) crea un índice parcial con el `CREATE INDEX` transaccional de Flyway. Mientras se construye, [PostgreSQL bloquea escrituras en la tabla](https://www.postgresql.org/docs/17/sql-createindex.html). El tiempo depende del volumen de `tasks`, del almacenamiento y de otras transacciones. Ensaya primero con una copia representativa.

Confirma que Flyway registró V19 correctamente y que `public.tasks_project_with_tags` figura como válido en `pg_index`. Prueba una cuenta con un proyecto compartido y otra sin acceso. Si el esquema cambió, sigue el procedimiento de recuperación de esta guía. El despliegue comprueba el historial de migraciones incluso cuando la única diferencia es un índice.

## Elegir una operación

Usa **Actions → TaskFlow → Run workflow** en la rama predeterminada. Los tres caminos comparten el entorno protegido `production`, el grupo de concurrencia `taskflow-production` y un bloqueo `flock` del servidor. Configura la aprobación del entorno y restringe el runner a flujos de confianza de este repositorio.

| Necesidad | `deploy` | `recovery` | Resultado esperado |
| --- | --- | --- | --- |
| Solo comprobar el código | Desactivado | `none` | Pruebas sin publicación ni acceso al servidor. |
| Actualizar | Activado | `none` | Publica en GHCR las tres imágenes verificadas y despliega sus referencias por digest. |
| Volver a la versión anterior | Desactivado | `rollback` | Recupera las imágenes y la configuración archivadas de `previous` si los esquemas coinciden. |
| Resolver un cambio interrumpido | Desactivado | `recover` | Aísla la operación pendiente y vuelve a comprobar `current` con las bases actuales. |

La combinación de despliegue y recuperación en una misma ejecución es inválida. Una recuperación usa las imágenes guardadas en el motor y no requiere iniciar sesión en GHCR. El historial de GitHub identifica al operador y el resultado de cada trabajo. Protege también el acceso local al servidor y a Docker.

## Antes de actualizar

1. Instala Node.js 24, Git, Bash, `flock`, Docker Engine 25 o posterior y Docker Compose v2 con soporte de `!reset` y `start_interval`. Mantén actualizado el runner Linux etiquetado `taskflow-production`. Las acciones basadas en Node.js 24 requieren al menos la versión `2.327.1` del runner. Usa un único motor local. El socket predeterminado es `unix:///var/run/docker.sock`. Si usas Docker sin privilegios, configura `DOCKER_HOST` con la misma ruta Unix absoluta en todos los trabajos.
2. Prepara `/opt/taskflow` para el usuario del runner con permisos privados. Guarda `/etc/taskflow/production.env` con permisos `0600` y valores exclusivos siguiendo [la plantilla](../../.env.example). Evita cualquier edición concurrente de secretos y certificados. Usa el [procedimiento de rotación](../fase-4-3.md) para las claves internas y las [comprobaciones de correo](proveedor-smtp.md) para el proveedor.
3. Define `TASKFLOW_HEALTH_URL` en el runner, por ejemplo `https://tareas.example.org/actuator/health`. El DNS debe apuntar a esta instalación. Prepara `cert.pem` con la cadena del servidor y `key.pem` en el directorio absoluto `TLS_DIR`. Comprueba los [certificados privados de la API y RabbitMQ](../fase-4-3.md#material-de-una-instalación-real) en `/etc/taskflow/internal`.
4. Conserva una [copia reciente y ensayada de las dos bases](copias-recuperacion.md), los certificados y los secretos en su almacén protegido. Revisa migraciones, cambios de contratos y compatibilidad con los datos escritos por la candidata. Revisa también espacio de disco y disponibilidad de las imágenes antiguas. Evita limpiar imágenes o directorios durante un despliegue.
5. En la primera instalación, usa dos bases vacías o una pareja ya preparada con ambos historiales de Flyway. Para el primer traslado de una API V12 sigue [el corte específico](modulos-9-14.md#actualizar-desde-v12). Una base huérfana o un traslado a medias requiere revisión. Si migras desde el desplegador anterior, guarda sus referencias y configuración. El fichero histórico `deployed-image.txt` por sí solo no acredita compatibilidad. La primera ejecución correcta crea el punto de retorno para la siguiente.

## Qué comprueba el despliegue

El [flujo de la web](../../.github/workflows/web.yml) empaqueta la compilación verificada de Angular. Conserva la imagen y su identificador para el [flujo principal](../../.github/workflows/taskflow.yml), que los compara al cargarla. La prueba integrada comprueba los tres contenedores y los archivos de la PWA por HTTPS. Antes de publicar, una actualización manual ejecuta el [ensayo con fallos](../fase-5-1.md) y verifica en Chrome que una tarea guardada siga visible después de cada cambio. Se contrastan los identificadores al guardar y al volver a cargar las imágenes.

En GHCR, cada referencia termina en `@sha256:` y 64 dígitos hexadecimales. Los nombres se generan con el propietario y el repositorio en minúsculas.

| Componente | Paquete de este repositorio | Variable del trabajo de despliegue |
| --- | --- | --- |
| API | `ghcr.io/odanielccz/taskflow-web` | `TASKFLOW_IMAGE` |
| Notificaciones | `ghcr.io/odanielccz/taskflow-web-notifications` | `TASKFLOW_NOTIFICATIONS_IMAGE` |
| Angular | `ghcr.io/odanielccz/taskflow-web-web` | `TASKFLOW_WEB_IMAGE` |

El sufijo `-web` se añade incluso si el nombre del repositorio ya termina en `-web`. El [script del servidor](../../infrastructure/ops/deploy.sh) invoca el [desplegador](../../infrastructure/ops/release.mjs) con esos valores. Este combina por orden `compose.stack.yaml`, `compose.web.yaml` y `compose.release.yaml` desde el archivo de la versión. El propio desplegador establece `TASKFLOW_SECURITY_DIR` y `TASKFLOW_TRAFFIC_DIR`. Deja las referencias de versión y estos directorios fuera de `production.env`.

- **Preparación.** El desplegador exige el paquete y digest de cada aplicación. El servidor descarga las tres imágenes y los auxiliares ausentes antes del corte. Valida la clave JWT, SMTP, las claves privadas, la identidad de los certificados y las imágenes locales necesarias para el retorno. En una actualización comprueba por TCP la autenticación de cada aplicación en PostgreSQL y compara la pareja de bases antes de detener nada.
- **Corte.** Registra una operación pendiente. Cierra el acceso y detiene en orden el proxy, Notificaciones, la API y la web. Vuelve a leer el historial después de detener los escritores. Se conservan los volúmenes. Las bases existentes se inician sin recrearlas. Se preparan las credenciales actuales de RabbitMQ y se inician los auxiliares, la API, Notificaciones y la web. La sustitución de los auxiliares se realiza por grupos para reducir el espacio transitorio necesario. Prometheus y Blackbox comparten la red y se actualizan juntos.
- **Validación.** Confirma que cada servicio tiene un solo contenedor sano con el identificador de la imagen esperada. En RabbitMQ coteja la cola `taskflow.notifications` y el canal activo del usuario `taskflow-consumer`. [Nginx en mantenimiento](../../compose.release.yaml) permite la sonda y devuelve 503 para el resto de las rutas mientras la versión está sin verificar. Desde el runner se exige HTTPS válido, estado 200 y JSON con `status` igual a `UP`, sin seguir redirecciones. La sonda de salud puede responder correctamente aunque un navegador todavía reciba 503.
- **Web.** Una [sonda privada](../../infrastructure/ops/release/web-probe.conf) dentro del contenedor del proxy comparte la misma configuración del sitio. Escucha en `127.0.0.1:8081` sin publicar un puerto. Comprueba que `/` y `/login` sirvan el mismo índice, los archivos con nombre versionado de Angular, el manifiesto, el servicio sin conexión, los borradores y los dos iconos PNG. Rechaza redirecciones, archivos truncados y tipos de contenido incorrectos. Tras comprobar de nuevo el esquema se permite el acceso y se confirma la versión.
- **Fallo.** Si la candidata no supera los controles después del corte, se detienen el proxy y las tres aplicaciones. Si la pareja y su historial siguen siendo compatibles, el sistema reactiva la versión inicial, repite los controles y comunica **fallo del cambio** aunque el servicio se haya recuperado. Revisa el registro para distinguir ese caso de una instalación pendiente.

## Actualizar desde el bloque 4.6

El formato `2` de cada nueva entrada exige las tres imágenes. Las entradas históricas sin campo `format` mantienen las dos imágenes originales y usan sus propios archivos de Compose. Conserva el registro completo de la versión anterior antes de actualizar. El desplegador comprueba la huella de la configuración archivada antes de usarla. Una referencia web vacía o la pérdida del archivo de Compose de la web impide activar una versión nueva.

**Volver a 4.6 recupera únicamente la API y Notificaciones.** Antes del primer cambio deja preparado el procedimiento anterior para servir Angular. Si vuelves a esa versión, verifica también el alojamiento previo de la web. La reversión conjunta de tres componentes requiere que la entrada de destino ya sea de formato `2`. Evita modificar el registro a mano para añadir o quitar componentes.

## Consultar el estado sin revelar secretos

Desde el servidor puedes consultar el registro protegido. Ejecútalo con el mismo usuario del runner.

```sh
node -e '
const {current, previous, pending} = require("/opt/taskflow/release-state.json")
for (const [name, item] of Object.entries({current, previous, pending})) {
  if (item) console.log(name, item.id, item.commit, item.images.api, item.images.notifications, item.images.web ?? "web externa de 4.6")
}'
```

Cada directorio `/opt/taskflow/releases/<id>/` contiene la configuración de Compose, Nginx, el broker, las métricas y la observabilidad. Se comprueba su huella antes de usarlo. Conserva los directorios e imágenes de las tres entradas mientras tengan referencia. El registro se reemplaza de forma atómica. No edites su contenido, no crees manualmente el marcador de tráfico y evita imprimir la configuración expandida de Compose.

La vuelta atrás recupera el código y la configuración archivada. **Mantiene los datos, las credenciales y los certificados actuales del servidor.** Antes del corte, al arrancar y antes de abrir el acceso se repite la comprobación de la configuración archivada y de los archivos de credenciales y certificados. Las huellas de los secretos y certificados se conservan solo en memoria. El desplegador nunca recupera secretos retirados. Una rotación de contraseña en PostgreSQL debe coordinarse con el cambio del rol. Una reversión tampoco puede retirar correos que un proveedor ya aceptó ni deshacer escrituras. Las JVM pueden procesar trabajo pendiente durante las comprobaciones internas.

## Si el trabajo se interrumpe

1. Comprueba el estado y que no siga activo otro proceso de cambio. Si hay una operación pendiente, aísla el acceso exterior. `recover` intenta cerrar el marcador de acceso y parar proxy y aplicaciones por las etiquetas exactas del proyecto antes de evaluar la versión confirmada. Comprueba el cierre si el motor o el almacenamiento fallaron.
2. Si el esquema coincide y están disponibles los archivos, certificados e imágenes, elige `recover`. Esta operación necesita una versión confirmada. Con una primera instalación fallida, conserva el registro y los volúmenes y reconstruye la instalación en un destino aislado tras corregir la causa. Si hubo datos previos, aplica el procedimiento de recuperación antes de abrir el tráfico.
3. Si cambió una migración, el identificador de pareja o la marca `ready`, deja los escritores detenidos. Compara las migraciones y los datos reales con la copia. Prepara una corrección compatible en un entorno aislado o restaura las dos bases en otro proyecto y concilia eventos, permisos y entregas. No fuerces un descenso de Flyway, un borrado de volúmenes ni una restauración unilateral.
4. Si la versión ya se registró pero falló la sincronización con el disco, revisa el almacenamiento y confirma el estado y las imágenes que se ejecutan antes de intervenir. Si falla el almacenamiento, conserva las evidencias en otro medio protegido.
5. Tras recuperar el servicio, revisa [las alertas y los paneles](metricas-alertas.md), el consumidor activo, las entregas inciertas y los recibos. La sonda de salud queda accesible durante la validación y puede indicar éxito aun con el tráfico normal restringido. Abre `/login` en una sesión limpia y comprueba que inicia Angular. Con una cuenta de prueba autorizada verifica el acceso y la renovación de una sesión existente. En una pestaña que seguía abierta puede ser necesaria una recarga para obtener los archivos de la versión activa.
6. Desde V18 comprueba que el proxy de entrada conserva el origen y el puerto público en `/api/live`. En una sesión de prueba debe aparecer una respuesta `101` seguida del mensaje `ready`. Confirma también el cambio en otra sesión. El ensayo `npm run test:release -- --browser` verifica el canal WSS en cada versión comprobada. Evita capturar o compartir el primer mensaje del cliente porque contiene la credencial de acceso. Consulta [el procedimiento del bloque G](../bloque-g.md#actualizar-la-api-y-el-proxy).

La huella de Flyway incluye orden, versión, tipo, archivo, descripción, checksum y resultado de cada migración de los dos servicios. Permite bloquear cambios conocidos de esquema y exige la misma pareja activa. Los cambios SQL manuales fuera de Flyway y los cambios semánticos de los eventos también requieren revisión humana.
