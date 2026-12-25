# Bloque 4.4 · Copias y recuperación

TaskFlow guarda las tareas y las entregas de correo en bases distintas. Si se recupera solo la API, puede perderse el recibo de un envío ya aceptado. Si se recupera solo Notificaciones, pueden volver a aparecer avisos cuyo permiso ya cambió. Por eso el [procedimiento de recuperación](operations/copias-recuperacion.md) trata ambas bases como una pareja.

## Qué contiene una copia

La [herramienta de operación](../infrastructure/ops/backup.mjs) identifica los contenedores del proyecto indicado y exige una pausa de escritura. Comprueba que las dos colas de RabbitMQ estén vacías, incluida la de errores. Rechaza entregas en `SENDING` hasta que se aclare si el proveedor pudo aceptar el correo. Con los servicios detenidos, mantiene bloqueos de lectura sobre las tablas de las dos bases mientras `pg_dump` toma las instantáneas.

| Archivo | Uso |
| --- | --- |
| `taskflow.dump` | Datos de la API, incluida la bandeja de eventos de salida. |
| `notifications.dump` | Recepción de eventos, estado de los intentos y recibos pendientes. |
| `manifest.json` | Versión, identidad de la pareja, recuentos, tamaños y huellas de los archivos. |
| `manifest.sha256` | Verificación de integridad del manifiesto. Conserva una huella confiable aparte. |

RabbitMQ recupera colas vacías y sus enlaces a partir de [definiciones declarativas](operations/seguridad-rabbitmq.md). Si queda un mensaje pendiente, el procedimiento se detiene y exige resolverlo. Nunca purgues una cola para que pase la comprobación.

## Verificación y ensayo

Consulta los [comandos de preparación, copia, comprobación y restauración](operations/copias-recuperacion.md) antes de intervenir. El destino debe ser otro proyecto con bases vacías. Una transacción por base protege cada importación. Si falla la segunda, no hay una transacción global que deshaga la primera. Mantén los escritores detenidos y vuelve a empezar en un destino nuevo.

El 24 de diciembre de 2026 se probó en dos proyectos aislados de Docker con PostgreSQL 17 y RabbitMQ. El origen contenía dos envíos aceptados por Mailpit antes y después de rotar la clave del servicio.

1. La herramienta rechazó la copia con escritores activos. Tras detenerlos y comprobar las colas, generó y verificó los cuatro archivos en un directorio privado.
2. La restauración recuperó V16 y V4 en dos bases vacías. Se cotejó aparte el contenido ordenado de las 21 tablas de la API y las 5 de Notificaciones. Coincidieron todas las filas, incluidos los historiales de Flyway y los dos identificadores de entrega. Repetir la restauración sobre el destino ocupado falló antes de importar.
3. Al iniciar el destino, el buzón nuevo estaba vacío. Se completaron el registro y la autenticación y llegó un único recordatorio nuevo. Los dos anteriores no se repitieron. Se verificaron el recibo, los nueve tramos de la traza, los ocho objetivos de Prometheus, la recuperación de contraseña y la revocación.

Con `npm run test:restore` puedes repetir un [segundo escenario](operations/copias-recuperacion.md#ensayar-la-restauración-con-datos-de-prueba) con dos avisos. El primero ya llegó a Mailpit, pero la API todavía espera su recibo. El segundo sigue pendiente de publicación. El ensayo confirmó los dos recibos tras restaurar las bases. Solo el segundo aviso llegó al buzón nuevo. El flujo de integración repite la prueba con los dos JAR ya verificados.

El 25 de diciembre, al repetir la prueba desde una copia limpia, RabbitMQ aún mostraba un consumidor después de detener las dos JVM. En una medición, el contador seguía en uno a los 3,27 segundos de iniciar la medición y ya estaba en cero a los 4,14 segundos. El laboratorio ahora espera la confirmación del broker en ambos proyectos. La herramienta de respaldo mantiene la comprobación estricta antes de escribir. Al repetir el ensayo se confirmaron los dos recibos y solo se envió el aviso pendiente.

Estas comprobaciones cubren un corte planificado. Una pérdida posterior a la copia exige conciliar los envíos, las bajas y los permisos con fuentes independientes. El ensayo no establece un tiempo de recuperación garantizado. Los archivos contienen información privada y requieren almacenamiento cifrado, control de acceso y una política de retención. Los secretos y los certificados se custodian aparte.
