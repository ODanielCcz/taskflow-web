# Copias coordinadas y recuperación de TaskFlow

Usa [backup.mjs](../../infrastructure/ops/backup.mjs) para guardar una pareja de bases de la pila HTTPS durante una ventana sin escrituras. La restauración se realiza en **otro proyecto con dos bases vacías**. El programa no inicia ni detiene servicios, no borra datos y no abre el tráfico. Ante un fallo, conserva la copia y los volúmenes afectados y mantén las aplicaciones detenidas.

## Qué permite recuperar

| Componente | Procedimiento |
| --- | --- |
| PostgreSQL 17 de la API | La base `taskflow` incluye las cuentas, permisos, tareas, recordatorios, eventos de salida, auditoría y el archivo de V12. |
| PostgreSQL 17 de Notificaciones | La base `notifications` conserva la bandeja de entrada, las entregas y los recibos de salida. Ambas bases conservan su historial de Flyway y la misma identidad de traslado. |
| RabbitMQ | Las [definiciones de la pila](seguridad-rabbitmq.md) recrean las dos colas de cuórum vacías y sus enlaces. La copia exige que al tomarla ya estén vacías, incluida la cola de errores. |
| Entorno | Conserva aparte las referencias de las imágenes compatibles, la configuración de Compose, los certificados y los secretos en su almacén protegido. Prepara de nuevo los roles de PostgreSQL y las cuentas del broker al crear el proyecto. |

Quedan fuera los volúmenes de RabbitMQ, la telemetría, el buzón y los registros del proveedor SMTP. La herramienta admite V16, V17, V18 y V19 de la API con V3 o V4 de Notificaciones. Para restaurar desde V17, instala en el servidor PostgreSQL los archivos de la extensión `pg_trgm` antes de importar la copia. La imagen `postgres:17-bookworm` ya los incluye. También en una instalación nueva exige una fila `ready` en cada `taskflow_transfer.pair`, con el mismo UUID y la misma huella de traslado o ambas huellas nulas. Conserva una versión compatible del programa junto con la documentación del formato.

Desde V18, el volcado incluye las funciones y los disparadores de [colaboración](../bloque-g.md). Las conexiones y los avisos en tránsito duran solo mientras la sesión está activa. Después de recuperar la API, comprueba el mensaje `ready` de una sesión nueva y que una segunda sesión vea el cambio de una tarea compartida. V19 añade el índice parcial `tasks_project_with_tags` en la base de la API. `npm run test:restore` comprueba el disparador con una tarea temporal y verifica el índice de V19 al restaurar esa versión.

Los [resultados del ensayo](../fase-4-4.md#verificación-y-ensayo) incluyen una comparación de todas las filas y una entrega después de la restauración.

## Preparar el corte

Necesitas Node.js 24, Docker Compose v2 y acceso autorizado al contexto Docker de la pila. Para crear y restaurar usa Linux o WSL con almacenamiento POSIX privado y cifrado. En WSL usa el sistema de archivos Linux, fuera de `/mnt/c`. Elige una carpeta padre de confianza, fuera del repositorio y con espacio para los dos volcados. El proceso usa los binarios de cada contenedor y el socket local de PostgreSQL. No necesita leer el archivo de secretos.

1. Identifica el proyecto y el contexto de Docker. Reserva la operación para un único operador. Suspende despliegues, reinicios automáticos externos y clientes ajenos a la pila durante toda la ventana.
2. Cierra el acceso de usuarios y detén `proxy`. Deja terminar los envíos y los acuses. Comprueba las dos colas antes de parar los trabajadores. El ejemplo usa Bash desde la raíz de la pila local. En producción usa la ruta privada de configuración correspondiente.

```bash
umask 077
origen=taskflow-stack
pila=(docker compose -p "$origen" --env-file .local/stack.env -f compose.stack.yaml)
docker context show
"${pila[@]}" stop proxy
"${pila[@]}" exec -T broker rabbitmqctl -q list_queues -p / name type state messages messages_ready messages_unacknowledged consumers
"${pila[@]}" exec -T notifications-db psql -XAtw -U notifications -d notifications \
  -c "SELECT count(*) FROM notification_delivery WHERE state='SENDING'"
```

3. Cuando no queden mensajes ni envíos en curso, detén `notifications` y `api`. Cierra DBeaver y las demás conexiones a PostgreSQL y AMQP. Mantén en marcha `db`, `notifications-db` y `broker`. Comprueba que `taskflow.notifications` y `taskflow.notifications.dead` sigan en ejecución sin mensajes ni consumidores.

```bash
"${pila[@]}" stop -t 90 notifications api
"${pila[@]}" exec -T broker rabbitmqctl -q list_queues -p / name type state messages messages_ready messages_unacknowledged consumers
```

Tras detener las aplicaciones, RabbitMQ puede seguir mostrando el último consumidor durante varios segundos. Repite la consulta de `list_queues` y comprueba con `rabbitmqctl -q list_connections state` dentro del broker que ya no haya conexiones. Si persiste algún cliente o hay mensajes, investiga la causa antes de copiar.

Si llega un evento entre las comprobaciones, recupera el funcionamiento de los dos servicios bajo mantenimiento, espera que se procese y vuelve a comprobar. Para mensajes retenidos o en la cola de errores sigue la [recuperación de RabbitMQ](../architecture/eventos-rabbitmq.md#interrupciones-y-recuperación). **No purgues las colas**. Si persiste un `SENDING`, sigue la [conciliación SMTP](notificaciones-smtp.md#investigación-de-incidencias) y deja que el trabajador resuelva la reserva. Un envío sin confirmación puede quedar en `UNKNOWN`. Evita forzar un reintento.

## Crear y verificar

El siguiente ejemplo crea una carpeta nueva dentro de un almacén ya preparado. Guarda la ruta y el SHA-256 del manifiesto por un canal independiente de confianza.

```bash
copia="/srv/respaldos/taskflow/$(date -u +%Y%m%dT%H%M%SZ)"
node infrastructure/ops/backup.mjs create --project "$origen" --dir "$copia"
node infrastructure/ops/backup.mjs verify --dir "$copia"
sha256sum "$copia/manifest.json"
```

Comprueba el resultado de cada comando antes de avanzar. Un código de salida distinto de cero requiere investigación. La herramienta rechaza directorios existentes y deja cualquier copia interrumpida para revisión. Repite en una ruta nueva. Solo tras verificar el corte y decidir que el origen seguirá siendo la instalación activa, reanuda los servicios y valida su salud antes de admitir tráfico.

- El programa localiza los contenedores por etiquetas de Compose y comprueba sus identidades y estados. Exige un broker dedicado al vhost `/`, sin conexiones, y las dos bases primarias sin otros clientes ni transacciones preparadas. Comprueba el estado de Flyway y los recuentos por tabla.
- Abre dos lecturas repetibles, toma bloqueos `SHARE` sin esperar sobre las tablas conocidas y mantiene ambos mientras `pg_dump -Fc` importa las instantáneas. Repite las comprobaciones de servicios y recuentos al terminar. La pausa de escritores es imprescindible. PostgreSQL proporciona una instantánea por servidor y RabbitMQ queda fuera de ambas transacciones.
- El directorio se crea con modo `0700` y los archivos con `0600`. `taskflow.dump` y `notifications.dump` contienen datos personales y de seguridad. `pg_restore` decodifica ambos a `/dev/null` antes de publicar `manifest.json` y `manifest.sha256`. El manifiesto contiene la fecha UTC de inicio, proyecto, pareja, versiones, recuentos, tamaños y huellas SHA-256.
- `verify` funciona sin Docker y en Windows nativo también. Exige los cuatro archivos exactos, comprueba las huellas y el formato del manifiesto y rechaza enlaces. En POSIX comprueba propietario y permisos privados, incluidos archivos de solo lectura `0400`. En Windows restringe las ACL por separado. Al copiar el conjunto conserva los permisos y guarda las notas fuera de su directorio.

SHA-256 permite detectar daños. Quien pueda sustituir los cuatro archivos también puede recalcular las huellas. Antes de restaurar, verifica la procedencia y contrasta el manifiesto con el registro externo. Mantén el conjunto inmutable. Un volcado de PostgreSQL puede ejecutar SQL con los permisos del usuario de restauración.

## Restaurar en un entorno aislado

1. Prepara un proyecto nuevo con redes y volúmenes independientes. Genera su propia configuración protegida, incluidos [certificados internos y definiciones de RabbitMQ](seguridad-rabbitmq.md). Para un simulacro usa datos de laboratorio y Mailpit, puertos locales libres y sin salida a SMTP real. Mantén cerrados los accesos públicos. El ejemplo supone un archivo `.local/recuperacion.env` ya preparado y un nombre de proyecto sin uso.
2. Comprueba la copia y la huella externa. Arranca **solo** las bases y el broker. No ejecutes aún los preparadores que inicializan la pareja, `transfer.mjs`, Flyway ni las aplicaciones.

```bash
destino=taskflow-recuperacion
recuperacion=(docker compose -p "$destino" --env-file .local/recuperacion.env -f compose.stack.yaml)
node infrastructure/ops/backup.mjs verify --dir "$copia"
sha256sum "$copia/manifest.json"
"${recuperacion[@]}" up -d --wait --wait-timeout 120 db notifications-db broker
node infrastructure/ops/backup.mjs restore --project "$destino" --dir "$copia"
```

3. `restore` verifica los archivos antes de consultar Docker. Rechaza el nombre de origen, las bases con objetos de aplicación y los servicios activos que podrían escribir. Ensaya la decodificación completa de **ambos** archivos y vuelve a comprobar el destino antes de cada escritura. Cada `pg_restore` usa `--exit-on-error --single-transaction --no-owner --no-privileges`. Al terminar se cotejan la pareja, las versiones de Flyway y los recuentos de todas las tablas antes de iniciar una migración.
4. Si falla cualquier paso, **mantén cerradas las escrituras**. Una transacción por base permite que la primera se haya confirmado cuando falle la segunda. Una interrupción del cliente también deja el resultado pendiente de comprobar. Conserva los volúmenes para diagnóstico, corrige la causa y repite en otro proyecto nuevo. Evita superponer volcados o mezclar fechas.
5. Con el destino aún aislado, revisa las [entregas y los recibos](notificaciones-smtp.md#inspeccionar-y-recuperar-eventos). Comprueba las operaciones posteriores al corte con el proveedor y con el origen si se conserva. Un mensaje aceptado después del corte puede figurar como pendiente. El `Message-ID` permite investigarlo, pero SMTP no garantiza deduplicación. Evita reenviar un `SENT` o un `UNKNOWN`. Si solo falta el recibo, recupera el recibo. Antes de reabrir producción, concilia también bajas, revocaciones de permisos y sesiones, cambios de contraseña y consentimientos posteriores a la copia. Mantén las entregas bloqueadas mientras haya dudas.
6. Prueba en aislamiento las imágenes compatibles y cualquier migración prevista. Comprueba autenticación, aislamiento entre cuentas, permisos de proyectos, tareas y estados de avisos. Con Mailpit verifica un aviso nuevo, una sola aceptación, el recibo en la API y ausencia de reenvíos anteriores. Confirma que disminuye el trabajo de salida y que la cola de errores sigue vacía. Revisa [salud y alertas](metricas-alertas.md). Para cambiar de instalación activa, asegura que el origen siga fuera de servicio y que solo exista un conjunto de escritores y consumidores.

## Protección y ensayo periódico

- Usa cifrado en reposo y en tránsito y limita el acceso y la restauración a operadores autorizados. Mantén tres copias en dos soportes, una fuera del entorno principal e inmutable. Custodia las claves de recuperación por separado y prueba su disponibilidad.
- Como punto de partida, acuerda siete copias diarias y cuatro semanales, además de un corte antes de cada migración. Ajusta el plazo a la clasificación de los datos y las obligaciones de borrado. La herramienta no programa copias ni elimina archivos, tampoco los incompletos.
- El objetivo de pérdida máxima de datos (RPO) depende del último corte válido disponible fuera del entorno afectado. Con una copia diaria verificada puede perderse hasta un día, o más si una ejecución falla. No hay reproducción de WAL ni recuperación a un instante arbitrario.
- Ensaya al menos una vez al mes y antes de una actualización. Registra fecha del corte, duración sin escrituras, versiones, recuentos, incidencias y tiempo hasta recuperar el acceso y la entrega segura. Compara este último con el objetivo de recuperación (RTO) acordado. No publiques volcados, secretos ni datos de usuarios en los informes.
- Ejecuta `node --test infrastructure/ops/backup.test.mjs` para las pruebas de archivos y decisiones de seguridad con servicios simulados. Un ensayo de restauración aislado comprueba además los binarios, las configuraciones, los datos y los tiempos reales.

## Ensayar la restauración con datos de prueba

Desde la raíz, ejecuta `npm run test:restore` en Linux o WSL con almacenamiento POSIX, Node.js 24, JDK 21, PowerShell 7.2 o superior y un motor local de Docker con Compose v2.24.4 o posterior. El comando compila los dos JAR. Si ya los tienes, puedes ejecutar directamente `node infrastructure/ops/lab/restore.mjs`. Necesitas las imágenes de PostgreSQL 17, RabbitMQ, Mailpit y `eclipse-temurin:21-jre` en caché o acceso para descargarlas.

El [ensayo](../../infrastructure/ops/lab/restore.mjs) crea dos proyectos aleatorios consecutivos con certificados, credenciales, redes y volúmenes temporales. Ningún servicio publica puertos en el host. Ambas JVM ejecutan Flyway, RabbitMQ carga sus definiciones y el correo permanece en Mailpit.

1. En el origen, un mensaje llega a Mailpit con la confirmación de la API todavía pendiente. Se comprueba que la herramienta rechace una copia con los escritores activos. Después se detienen las JVM y se programa un segundo aviso de prueba directamente en la base para dejar su evento sin publicar.
2. El laboratorio espera a que RabbitMQ muestre cero conexiones y las dos colas de cuórum en ejecución, vacías y sin consumidores. Repite la consulta con un límite de un minuto, tanto en origen como en destino. El comprobador de PostgreSQL usa la base de mantenimiento `postgres` para no interferir con las bases de la aplicación. La herramienta de copia vuelve a validar todas las condiciones y rechaza la operación ante actividad nueva.
3. Se crea y verifica la copia. Tras retirar el origen, se restauran las dos bases en el destino vacío. Un segundo intento sobre el destino ocupado debe fallar. El ensayo coteja las identidades de tareas, eventos y entregas y la hora de aceptación del primer correo.
4. Al iniciar el destino, la API debe registrar los dos recibos y marcar los dos eventos como publicados. El buzón nuevo debe contener solo el segundo aviso. Si la prueba falla, el proceso intenta retirar los recursos que creó. Ante una interrupción forzada, comprueba el nombre del proyecto temporal antes de cualquier limpieza.

La prueba utiliza datos sintéticos. Programa también ensayos con copias protegidas y representativas del tamaño y la configuración que necesites recuperar.
