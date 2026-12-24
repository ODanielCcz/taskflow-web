# Bloque 4.3 · Seguridad entre servicios

La [pila de Docker](../compose.stack.yaml) separa quién puede publicar un cambio, quién puede leerlo y quién puede autorizar el envío. El mensaje de RabbitMQ sigue sin llevar correo, título ni clave interna. Notificaciones consulta la API antes de cada intento para conocer el permiso vigente.

| Conexión | Protección | Cómo comprobarla |
| --- | --- | --- |
| Navegador a Nginx | TLS 1.2 o 1.3 con el certificado de la instalación | La [sonda HTTPS](operations/sonda-https.md) valida nombre, confianza, estado HTTP y JSON. |
| Nginx y Notificaciones hacia `api:8080` | HTTPS con CA interna y nombre `api` | [Nginx](../infrastructure/ops/nginx.conf) y el [cliente privado](../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/infrastructure/adapter/output/http/ReminderHttpClient.kt) comprueban TLS. La ruta `/internal` sigue bloqueada al público. |
| Autorización y recibo | Una clave de servicio de al menos 32 caracteres ASCII visibles | La [API](architecture/api-interna-recordatorios.md) valida la identidad antes de aceptar la traza entrante. Rechaza claves duplicadas y solicitudes que mezclen credenciales de servicio y de usuario. |
| Publicador y consumidor hacia `broker:5671` | AMQPS con validación de CA y nombre `broker`. Una cuenta por servicio. | [Permisos y rotación de RabbitMQ](operations/seguridad-rabbitmq.md). Los clientes en esta pila no declaran ni cambian la topología. |
| Cada servicio hacia su PostgreSQL | Red Docker interna separada y contraseña propia | Verifica los puertos y archivos montados con `npm run check:ops`. |

La CA interna se carga en los clientes AMQPS y de HTTP privado. No altera la confianza de SMTP, OpenTelemetry ni del resto de la JVM. El perfil `prod` exige la CA. En el laboratorio de desarrollo de `npm start` se conservan HTTP de loopback y AMQP local. El transporte interno de telemetría, la gestión y los enlaces JDBC aún dependen del aislamiento de la red del host. Antes de cruzar redes hay que proteger también esos enlaces.

## Preparar o actualizar la pila local

1. Conserva una copia de las dos bases, las claves y el nombre del proyecto. Para pasar de 4.1 o 4.2 detén la pila anterior con `./infrastructure/ops/LocalStack.ps1 down`. Este comando mantiene sus volúmenes. Sigue el [procedimiento de RabbitMQ](operations/seguridad-rabbitmq.md#actualizar-desde-41) para revisar la cuenta antigua.
2. Ejecuta `./infrastructure/ops/Start-TaskFlow.ps1` desde la raíz. [New-LocalStack](../infrastructure/ops/New-LocalStack.ps1) conserva las claves completas de una instalación previa y crea las dos de RabbitMQ si ambas faltan. Una pareja incompleta obliga a revisar el respaldo.
3. Prueba el recorrido de [registro y recordatorio](operations/bloque-d.md) con `./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace -CheckSlo`. Para ver los protocolos y los usuarios, sin mostrar las claves, ejecuta el siguiente comando.

```sh
docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml exec -T broker rabbitmqctl -q list_connections user ssl ssl_protocol
```

El [generador de certificados locales](../infrastructure/ops/New-InternalTls.ps1) crea en `.local/internal` dos pares distintos válidos durante 90 días. Descarta la clave privada de la CA de laboratorio. El [instalador](../infrastructure/ops/internal-tls.mjs) verifica nombre de servicio, uso de servidor, vigencia, CA, correspondencia de la clave y permisos de los originales. Los archivos para los contenedores están en `.local/security`. El directorio privado tiene permisos `0700` en Unix. Los archivos de montaje son legibles por los usuarios sin privilegios de los contenedores. Se montan por separado y en modo de solo lectura. No copies esta carpeta a una ubicación compartida.

Para renovar la CA del laboratorio conserva una copia del conjunto anterior, detén la pila y mueve la carpeta `.local/internal` completa a una ubicación privada de respaldo. Al arrancar se crea un conjunto nuevo. Para aplicar de manera coordinada cambios de certificados o claves de RabbitMQ a la pila local puedes usar `./infrastructure/ops/LocalStack.ps1 up -RefreshTransport`. Este procedimiento recrea contenedores y puede interrumpir la aplicación.

## Rotar la clave de servicio

Usa dos valores aleatorios e independientes. Los ejemplos siguientes describen el orden sin incluir material de autenticación. No pegues los valores en el historial de la terminal.

1. En el archivo privado o gestor de secretos, conserva la clave actual como `TASKFLOW_PREVIOUS_SERVICE_KEY` y coloca la nueva en `TASKFLOW_SERVICE_KEY`. Solo la API recibe las dos. La clave anterior debe ser válida y distinta de la nueva. No dejes una variable vacía.
2. Actualiza primero la API. Verifica que tanto un trabajador previo como uno actualizado pueden comunicar un recibo de prueba. Una clave ajena debe obtener 401. En la pila de un nodo habrá pausas mientras se sustituye la JVM.
3. Actualiza Notificaciones. Comprueba que no quedan procesos con la clave anterior y que los recibos pendientes se confirman sin volver a enviar correos.
4. Quita por completo `TASKFLOW_PREVIOUS_SERVICE_KEY` y vuelve a desplegar la API. Comprueba que la clave retirada recibe 401 y que la nueva funciona. Si la anterior se ha filtrado, revócala directamente y planifica el corte sin solapamiento.

## Material de una instalación real

La instalación de producción usa una CA propia del operador. Prepara en `/etc/taskflow/internal` un `ca.pem` y las parejas `api.pem` con `api-key.pem` y `broker.pem` con `broker-key.pem`. Se admite un certificado PEM por archivo, firmado directamente por esa CA, con clave PKCS#8 sin cifrar y protegida por permisos `0600`. Usa nombres SAN `api` y `broker` respectivamente. La API también necesita `127.0.0.1` para su control local. El certificado público de Nginx pertenece a `TLS_DIR` y se renueva por separado. No uses las claves de laboratorio fuera de ese entorno.

Configura las dos contraseñas de servicio de RabbitMQ indicadas en [la plantilla de producción](../.env.example). La red del broker no publica AMQP sin cifrar ni la administración web. El cambio de claves y la conservación de las colas se ensayaron en una instalación desechable. La guía de [la fase 4](fase-4.md) distingue las pruebas de laboratorio de los pasos que dependen de un operador real.

## Verificaciones del 24 de diciembre

- En el proyecto de prueba, ambas conexiones de RabbitMQ negociaron TLS 1.3. El publicador y el consumidor realizaron las operaciones permitidas. El broker rechazó diez intentos de usar otros permisos. Un volumen con un mensaje pendiente y otro en la cola de errores conservó ambos al migrar.
- Con dos JVM se cambió la clave por etapas. Al principio solo se aceptaba la original. Durante el solapamiento las dos devolvieron 204 al comunicar un recibo sintético. Tras retirar la anterior, la API devolvió 401 para esa clave y 204 para la nueva. Se verificaron los recorridos completos de registro, acceso, verificación, correo y recuperación antes y después del cambio.
- La prueba de k6 contra la API por HTTPS completó 876 solicitudes sobre 10 000 tareas, con cinco usuarios virtuales durante 20 segundos, cero errores HTTP y p95 de 24,76 ms. Es una medición local de lectura, independiente de la [puntualidad del correo](fase-4-2.md).
- Pasaron 299 pruebas de la API y 90 de Notificaciones con cobertura de líneas del 98,81 % y el 98,05 % respectivamente. Las 31 pruebas de operación incluyeron preparación desde versiones anteriores y validación del material TLS.
