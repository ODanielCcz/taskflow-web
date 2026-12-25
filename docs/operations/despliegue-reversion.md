# Desplegar y revertir TaskFlow

Este procedimiento sirve para una instalación de Docker Compose en **un solo servidor**. El proyecto se llama `taskflow-stack`. Cada cambio interrumpe temporalmente el acceso. Reserva una ventana de mantenimiento. La publicación de Angular y la conmutación entre servidores quedan fuera de este procedimiento.

## Elegir una operación

Usa **Actions → TaskFlow → Run workflow** en la rama predeterminada. Los tres caminos comparten el entorno protegido `production`, el grupo de concurrencia `taskflow-production` y un bloqueo `flock` del servidor. Configura la aprobación del entorno y restringe el runner a flujos de confianza de este repositorio.

| Necesidad | `deploy` | `recovery` | Resultado esperado |
| --- | --- | --- | --- |
| Solo comprobar el código | Desactivado | `none` | Pruebas sin publicación ni acceso al servidor. |
| Actualizar | Activado | `none` | Publica en GHCR las dos imágenes verificadas y despliega sus referencias por digest. |
| Volver a la versión anterior | Desactivado | `rollback` | Recupera las imágenes y la configuración archivadas de `previous` si los esquemas coinciden. |
| Resolver un cambio interrumpido | Desactivado | `recover` | Aísla la operación pendiente y vuelve a comprobar `current` con las bases actuales. |

La combinación de despliegue y recuperación en una misma ejecución es inválida. Una recuperación usa las imágenes guardadas en el motor y no requiere iniciar sesión en GHCR. El historial de GitHub identifica al operador y el resultado de cada trabajo. Protege también el acceso local al servidor y a Docker.

## Antes de actualizar

1. Instala Node.js 24, Git, Bash, `flock` y Docker Compose v2 en un runner Linux etiquetado `taskflow-production`. Usa un único motor local. El socket predeterminado es `unix:///var/run/docker.sock`. Si usas Docker sin privilegios, configura `DOCKER_HOST` con la misma ruta Unix absoluta en todos los trabajos.
2. Prepara `/opt/taskflow` para el usuario del runner con permisos privados. Guarda `/etc/taskflow/production.env` con permisos `0600` y valores exclusivos siguiendo [la plantilla](../../.env.example). Evita cualquier edición concurrente de secretos y certificados. Usa el [procedimiento de rotación](../fase-4-3.md) para las claves internas y las [comprobaciones de correo](proveedor-smtp.md) para el proveedor.
3. Define `TASKFLOW_HEALTH_URL` en el runner, por ejemplo `https://tareas.example.org/actuator/health`. El DNS debe apuntar a esta instalación. Prepara `cert.pem` con la cadena del servidor y `key.pem` en el directorio absoluto `TLS_DIR`. Comprueba los [certificados privados de la API y RabbitMQ](../fase-4-3.md#material-de-una-instalación-real) en `/etc/taskflow/internal`.
4. Conserva una [copia reciente y ensayada de las dos bases](copias-recuperacion.md), los certificados y los secretos en su almacén protegido. Revisa migraciones, cambios de contratos y compatibilidad con los datos escritos por la candidata. Revisa también espacio de disco y disponibilidad de las imágenes antiguas. Evita limpiar imágenes o directorios durante un despliegue.
5. En la primera instalación, usa dos bases vacías o una pareja ya preparada con ambos historiales de Flyway. Para el primer traslado de una API V12 sigue [el corte específico](modulos-9-14.md#actualizar-desde-v12). Una base huérfana o un traslado a medias requiere revisión. Si migras desde el desplegador anterior, guarda sus referencias y configuración. El fichero histórico `deployed-image.txt` por sí solo no acredita compatibilidad. La primera ejecución correcta crea el punto de retorno para la siguiente.

## Qué comprueba el despliegue

Antes de publicar, el [flujo de GitHub](../../.github/workflows/taskflow.yml) repite el [ensayo de despliegue](../fase-4-6.md). Conserva y publica las imágenes de la API y de Notificaciones que pasaron el ensayo HTTPS. El [script del servidor](../../infrastructure/ops/deploy.sh) invoca la [operación de despliegue](../../infrastructure/ops/release.mjs).

- **Preparación.** Las referencias deben pertenecer al repositorio esperado en GHCR y terminar en `@sha256:` con 64 dígitos hexadecimales. El servidor descarga ambas imágenes y los auxiliares ausentes antes del corte. Valida la clave JWT, SMTP, las claves privadas, la identidad de los certificados y las imágenes locales necesarias para el retorno. En una actualización comprueba por TCP la autenticación de cada aplicación en PostgreSQL y compara la pareja de bases antes de detener nada.
- **Corte.** Registra una operación pendiente. Cierra el acceso y detiene en orden el proxy, Notificaciones y la API. Vuelve a leer el historial después de detener los escritores. Se conservan los volúmenes. Las bases existentes se inician sin recrearlas. Se preparan las credenciales actuales de RabbitMQ y se inician los auxiliares, la API y Notificaciones. La sustitución de los auxiliares se realiza por grupos para reducir el espacio transitorio necesario. Prometheus y Blackbox comparten la red y se actualizan juntos.
- **Validación.** Confirma que cada servicio tiene un solo contenedor sano con el identificador de la imagen esperada. En RabbitMQ coteja la cola `taskflow.notifications` y el canal activo del usuario `taskflow-consumer`. [Nginx en mantenimiento](../../compose.release.yaml) permite la sonda y devuelve 503 para el resto de las rutas mientras la versión está sin verificar. Desde el runner se exige HTTPS válido, estado 200 y JSON con `status` igual a `UP`, sin seguir redirecciones. Tras comprobar de nuevo el esquema se permite el acceso y se confirma la pareja.
- **Fallo.** Si la candidata no supera los controles después del corte, se detienen el proxy y ambos escritores. Si la pareja y su historial siguen siendo compatibles, el sistema reactiva la versión inicial, repite los controles y comunica **fallo del cambio** aunque el servicio se haya recuperado. Revisa el registro para distinguir ese caso de una instalación pendiente.

## Consultar el estado sin revelar secretos

Desde el servidor puedes consultar el registro protegido. Ejecútalo con el mismo usuario del runner.

```sh
node -e '
const {current, previous, pending} = require("/opt/taskflow/release-state.json")
for (const [name, item] of Object.entries({current, previous, pending})) {
  if (item) console.log(name, item.id, item.commit, item.images.api, item.images.notifications)
}'
```

Cada directorio `/opt/taskflow/releases/<id>/` contiene la configuración de Compose, Nginx, el broker, las métricas y la observabilidad. Se comprueba su huella antes de usarlo. Conserva los directorios e imágenes de las tres entradas mientras tengan referencia. El registro se reemplaza de forma atómica. No edites su contenido, no crees manualmente el marcador de tráfico y evita imprimir la configuración expandida de Compose.

La vuelta atrás recupera el código y la configuración archivada. **Mantiene los datos, las credenciales y los certificados actuales del servidor.** Antes del corte y de abrir el acceso se comprueba que los archivos de credenciales y certificados no hayan cambiado durante la operación. Sus huellas se conservan solo en memoria. El desplegador nunca recupera secretos retirados. Una rotación de contraseña en PostgreSQL debe coordinarse con el cambio del rol. Una reversión tampoco puede retirar correos que un proveedor ya aceptó ni deshacer escrituras. Las JVM pueden procesar trabajo pendiente durante las comprobaciones internas.

## Si el trabajo se interrumpe

1. Comprueba el estado y que no siga activo otro proceso de cambio. Si hay una operación pendiente, aísla el acceso exterior. `recover` intenta cerrar el marcador de acceso y parar proxy y aplicaciones por las etiquetas exactas del proyecto antes de evaluar la versión confirmada. Comprueba el cierre si el motor o el almacenamiento fallaron.
2. Si el esquema coincide y están disponibles los archivos, certificados e imágenes, elige `recover`. Esta operación necesita una versión confirmada. Con una primera instalación fallida, conserva el registro y los volúmenes y reconstruye la instalación en un destino aislado tras corregir la causa. Si hubo datos previos, aplica el procedimiento de recuperación antes de abrir el tráfico.
3. Si cambió una migración, el identificador de pareja o la marca `ready`, deja los escritores detenidos. Compara las migraciones y los datos reales con la copia. Prepara una corrección compatible en un entorno aislado o restaura las dos bases en otro proyecto y concilia eventos, permisos y entregas. No fuerces un descenso de Flyway, un borrado de volúmenes ni una restauración unilateral.
4. Si la versión ya se registró pero falló la sincronización con el disco, revisa el almacenamiento y confirma el estado y las imágenes que se ejecutan antes de intervenir. Si falla el almacenamiento, conserva las evidencias en otro medio protegido.
5. Tras recuperar el servicio, revisa [las alertas y los paneles](metricas-alertas.md), el consumidor activo, las entregas inciertas y los recibos. La sonda de salud queda accesible durante la validación y puede indicar éxito aun con el tráfico normal restringido. Comprueba también una ruta de usuario autorizada.

La huella de Flyway incluye orden, versión, tipo, archivo, descripción, checksum y resultado de cada migración de los dos servicios. Permite bloquear cambios conocidos de esquema y exige la misma pareja activa. Los cambios SQL manuales fuera de Flyway y los cambios semánticos de los eventos también requieren revisión humana.
