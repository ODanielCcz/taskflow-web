# RabbitMQ en la pila de TaskFlow

En `compose.stack.yaml`, la API y Notificaciones se conectan a `broker:5671` por AMQPS con TLS 1.2 o 1.3. Cada cliente verifica la cadena del servidor con `/run/tls/ca.pem` y el nombre `broker` en el certificado. La identidad del cliente se valida con usuario y contraseña. El broker admite clientes sin certificado propio.

La pila mantiene cerrados AMQP en claro (5672) y la interfaz de gestión (15672). El complemento de Prometheus sirve métricas HTTP internas en `broker:15692`. Mantén los puertos del broker sin publicar y restringe el acceso a sus redes. El flujo de desarrollo con `npm start` conserva AMQP en la interfaz local.

## Cuentas de servicio

| Aplicación | Usuario | Único permiso en el vhost `/` |
| --- | --- | --- |
| API | `taskflow-publisher` | Escribir en el intercambio `taskflow.tasks` |
| Notificaciones | `taskflow-consumer` | Leer la cola `taskflow.notifications` |

Ninguna cuenta tiene privilegios de administración, permisos de configuración ni acceso directo a `taskflow.notifications.dead`. En cada arranque, RabbitMQ importa las [definiciones](../../infrastructure/ops/broker/definitions.mjs) desde `/run/tls/definitions.json`. El broker crea el intercambio directo, el enlace `task.v1` y las dos colas de cuórum del [contrato de eventos](../architecture/eventos-rabbitmq.md). Las aplicaciones de la pila consumen esa topología sin declararla.

Genera dos contraseñas largas, aleatorias y distintas. Guarda `TASKFLOW_RABBIT_PUBLISHER_PASSWORD` y `TASKFLOW_RABBIT_CONSUMER_PASSWORD` en el archivo privado de entorno de la pila. Compose entrega a cada proceso solo su par `TASKFLOW_RABBIT_USER` y `TASKFLOW_RABBIT_PASSWORD`. Evita pasar contraseñas por argumentos o compartir la salida completa de `docker compose config` y `docker inspect`.

El preparador escribe `definitions.json` con hashes SHA-256 con sal en el formato de RabbitMQ. En el laboratorio, conserva `.local/security` y `.local/internal` privados. En producción protege también `/etc/taskflow/internal`. Cada archivo destinado al broker se monta por separado y en solo lectura. Los permisos de lectura del contenedor dependen de que el archivo montado sea legible por su usuario interno y de que el directorio padre del host esté restringido (0700 en Unix). No publiques el archivo de definiciones ni las claves privadas.

## Actualizar desde 4.1

1. Prepara una [copia de seguridad](copias-recuperacion.md) y una ventana de mantenimiento. Detén los procesos que usen la cuenta anterior. Conserva el proyecto de Compose, el volumen `rabbit-data`, el nombre de host `broker` y el vhost `/`. Evita `down -v`, el borrado de colas y la reinicialización del nodo.
2. Prepara las nuevas credenciales y certificados con el procedimiento de la pila. Recrea el broker y los dos procesos con la misma configuración. La importación preserva las colas existentes y sus mensajes. Si hay una declaración incompatible, revisa los argumentos de las colas antes de reintentar.
3. Comprueba los puertos, usuarios, permisos y colas. Desde la raíz del laboratorio puedes ejecutar lo siguiente.

```sh
docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml exec -T broker rabbitmq-diagnostics -q listeners
docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml exec -T broker rabbitmqctl list_users
docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml exec -T broker rabbitmqctl list_permissions -p /
docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml exec -T broker rabbitmqctl list_queues -p / name type messages consumers
```

4. Confirma que el consumidor está conectado y que una entrega de prueba llega a destino. En el laboratorio con Mailpit puedes usar `./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace`. Revisa ambas colas y los objetivos de Prometheus `broker` y `broker-queues`.
5. Retira la cuenta administradora antigua. La importación conserva los usuarios existentes. La [configuración del nodo](../../infrastructure/ops/broker/99-taskflow.conf) restringe `taskflow` y `guest` a conexiones locales del broker. Si `list_users` muestra `taskflow` y los procesos ya usan las cuentas nuevas, elimínala del volumen actualizado.

```sh
docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml exec -T broker rabbitmqctl delete_user taskflow
```

Si queda una cuenta `guest`, retírala también con `rabbitmqctl delete_user guest` dentro del broker. Revisa y retira las demás cuentas obsoletas según su uso. Vuelve a listar usuarios y permisos. En una instalación nueva se esperan solo las dos cuentas de servicio, ambas sin etiquetas. Elimina la contraseña antigua del archivo de entorno de la pila.

## Rotación y diagnóstico

Al cambiar credenciales o certificados, regenera los archivos y **recrea** los contenedores que los montan. Una sustitución atómica deja el archivo anterior montado en los contenedores existentes, incluso después de reiniciarlos. Conserva el volumen de datos y repite las comprobaciones de entrega y permisos.

- Si falla TLS, revisa la vigencia del certificado, el SAN `broker`, la CA del cliente y los permisos de los archivos montados.
- Si el broker rechaza el inicio de sesión, verifica que se haya recreado con las definiciones correspondientes al archivo de entorno actual.
- Si aparece un error de canal `ACCESS_REFUSED`, revisa la cuenta, el recurso y la operación. Una aplicación que intenta declarar colas en modo seguro necesita corregir su configuración. Mantén los permisos mínimos de cada rol.
