# Fase 3 · Recordatorios como servicio independiente

**TaskFlow · 24 de diciembre de 2026**

La [fase 2](fase-2.md) guardaba los eventos y las entregas en la misma base y los procesaba en una JVM. Ahora **Notificaciones es el primer microservicio del monorepo**. Puede reiniciarse, desplegarse y escalarse por separado. La API conserva el monolito modular de tareas, proyectos, usuarios y sesiones. Angular mantiene su contrato HTTP.

La separación permite estudiar y operar dos procesos con fallos independientes. Las mediciones de laboratorio de la fase 2 no mostraron saturación en producción. El coste de esta decisión incluye otro PostgreSQL, RabbitMQ, más comunicaciones y la necesidad de coordinar copias y despliegues.

## Qué ocurre al programar un aviso

```mermaid
flowchart LR
    W[Angular] --> A[taskflow-api]
    A --> P[(PostgreSQL de la API)]
    A -->|Eventos v1 con confirmación| R[RabbitMQ]
    R -->|Entrega y acuse| N[taskflow-notifications]
    N --> D[(PostgreSQL de Notificaciones)]
    N -->|Autorización y recibos por HTTP privado| A
    N -->|Recordatorios| S[SMTP]
    A -->|Verificación y recuperación| S
```

1. **Guardar.** Tareas registra el aviso y el evento en una transacción local. El publicador de la [API](../backend/taskflow-api/README.md) lee `task_event_outbox` y espera que RabbitMQ confirme la recepción y la ruta. Si se pierde la respuesta puede volver a publicar el mismo identificador.
2. **Programar.** [Notificaciones](../backend/taskflow-notifications/README.md) anota el identificador en `notification_inbox` y aplica el cambio en la misma transacción. Solo entonces confirma el mensaje. Una cancelación o una finalización que llega antes que el alta impide que una copia tardía reactive el aviso.
3. **Autorizar.** Antes de cada intento el trabajador reserva la entrega y consulta a la API. Esta comprueba cuenta activa y verificada, preferencia de correo, tarea pendiente, acceso vigente, identidad y hora. Solo la decisión `READY` proporciona el destinatario y el título actuales. Los mensajes AMQP y las tablas de Notificaciones contienen identificadores, tiempos y estado. El contenido del correo se mantiene en memoria durante el intento.
4. **Enviar.** La reserva tiene un token temporal. El cambio a `SENDING` comprueba que el trabajador todavía tiene la reserva y que está dentro de los 15 minutos permitidos. La llamada SMTP se hace fuera de la transacción. Si el resultado es incierto, se conserva `UNKNOWN` para revisión. Una entrega SMTP ya iniciada puede coincidir con un cambio de permisos.
5. **Confirmar.** El estado terminal y el recibo pendiente se escriben juntos. Si la API está caída, se reintenta el recibo. El mismo identificador de entrega se conserva en todos los intentos. La API ignora un recibo repetido, tardío o de un recordatorio sustituido. La campana puede seguir mostrando `CLAIMED` hasta recibir el resultado.

Las cuentas, los códigos de verificación y recuperación, las preferencias y la campana siguen en la API. Crear tareas o iniciar sesión no requiere que el consumidor de recordatorios esté disponible. Las rutas internas se protegen con una clave de servicio distinta del JWT, quedan fuera de OpenAPI y el proxy HTTPS bloquea su acceso público.

| Para profundizar | Guía |
| --- | --- |
| Módulos, puertos y dependencias | [Arquitectura hexagonal](architecture/monolito-hexagonal.md) |
| Propiedad de tablas y estados públicos | [Contratos de recordatorios](architecture/contratos-recordatorios.md) |
| Formato, confirmaciones y cola de errores | [RabbitMQ](architecture/eventos-rabbitmq.md) y [esquema JSON v1](architecture/contracts/task-event-v1.schema.json) |
| Decisiones y recibos | [API interna](architecture/api-interna-recordatorios.md) |
| Reintentos, métricas y consultas de diagnóstico | [Operación de SMTP](operations/notificaciones-smtp.md) |

## Ejecutar el proyecto

Desde la raíz, con Node 24, JDK 21 y Docker Compose v2, usa `npm run setup` y `npm start` en una instalación nueva. Si tienes datos previos, revisa primero la siguiente sección. Los [puertos y comandos por aplicación](../README.md#empezar) se pueden configurar. Con `npm run start:api` se ejecutan ambos servicios y sus dependencias sin Angular.

El [configurador local](../infrastructure/dev/environment.mjs) guarda las claves en `.local/dev.env`. Cada aplicación recibe las credenciales de su propia base. Solo la API recibe `TASKFLOW_JWT_SECRET`. Notificaciones necesita `TASKFLOW_API_URL` para las dos solicitudes privadas. El lanzador la construye con el puerto configurado de la API. Ambos procesos reciben `TASKFLOW_SERVICE_KEY`, la dirección y credenciales de RabbitMQ y la conexión SMTP. Usa juegos de secretos distintos para cada instalación.

Para compilar ambos servicios ejecuta `npm run build:backend`. Los comandos `npm run build:api` y `npm run build:notifications` generan un solo ejecutable. [Gradle](../backend/settings.gradle.kts) produce `backend/taskflow-api/build/libs/taskflow.jar` y `backend/taskflow-notifications/build/libs/taskflow-notifications.jar`. Cada uno tiene su imagen y su historial Flyway. Comparten la declaración de la infraestructura AMQP y las herramientas de prueba. Ningún servicio importa el dominio ni las clases de aplicación del otro.

## Actualizar desde V12

**La primera separación requiere una ventana sin escrituras.** En desarrollo se usa por defecto el proyecto `taskflow` de [compose.yaml](../compose.yaml). En la pila HTTPS el proyecto es `taskflow-stack` y se sigue [este procedimiento](operations/modulos-9-14.md#actualizar-desde-v12). Son instalaciones distintas. Identifica el proyecto y los volúmenes antes de cambiar de versión.

1. Detén las JVM antiguas y los procesos que escriben en la base. Deja PostgreSQL activo y cierra DBeaver. Evita `down --volumes`. Conserva el nombre personalizado de Compose, la contraseña del volumen y la clave JWT.
2. Resguarda el archivo de claves y los certificados. Crea una copia de PostgreSQL y ensaya su restauración en una base vacía aislada. Compara las filas con el origen. Si ya existe la segunda base o un intermediario con mensajes pendientes, incluye sus estados en el mismo corte. Mantén las copias fuera de Git y restringe su acceso.
3. En desarrollo, ejecuta `npm run setup` y `npm start` con las claves existentes. La primera actualización incorpora `TASKFLOW_RABBIT_PASSWORD`, `TASKFLOW_NOTIFICATIONS_DB_PASSWORD` y `TASKFLOW_SERVICE_KEY` a `.local/dev.env`. Si faltan solo algunas, el arranque se detiene para que puedas restaurar el archivo correspondiente al volumen. Actualiza la copia privada al terminar.
4. Comprueba la salud de ambas aplicaciones, las versiones y la identidad del par de bases. Inicia sesión, comprueba una tarea conocida y revisa la cola y los registros inciertos. Verifica el consentimiento y el recibo con buzón de prueba antes de habilitar correo externo.

Ejemplo para guardar la base original de desarrollo desde Bash con el nombre predeterminado y el contenedor de PostgreSQL encendido. Confirma primero el nombre con `docker ps`. Usa la ruta privada que corresponda a tu equipo.

```bash
umask 077
mkdir -p .local/backups
backup=".local/backups/taskflow-v12-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker exec taskflow-db-1 pg_dump -U taskflow -d taskflow -Fc --no-owner --no-privileges > "$backup"
docker exec -i taskflow-db-1 pg_restore --list < "$backup"
```

Listar el contenido solo comprueba que el archivo se puede leer. En un **PostgreSQL 17 aislado** con una base vacía, usa `pg_restore --exit-on-error --single-transaction --no-owner --no-privileges -U taskflow -d taskflow` con el archivo de entrada. Comprueba recuentos y valores. Si vienes de V10 sin tablas de entregas, Flyway crea V11 y V12 durante la actualización y la nueva bandeja toma los eventos pendientes. El [historial de V10](fase-2.md#actualizar-desde-v10) explica cómo se trataron los avisos anteriores.

### Cómo se protege el traslado

El [traslado de datos](../infrastructure/dev/transfer.mjs) se ejecuta con `psql` dentro de cada contenedor de PostgreSQL 17 antes de arrancar las aplicaciones. En una base nueva crea la identidad común, sin copiar datos. En V12 o durante una reanudación en V13 comprueba que no haya otros clientes conectados al origen.

- **Identidad.** Las dos bases conservan en `taskflow_transfer.pair` un UUID de instalación. Si falta un volumen ya emparejado, o si el destino pertenece a otro origen, el arranque se detiene.
- **Copia.** Se registra una huella del origen. Las dos tablas de avisos se copian por un flujo binario entre servidores, sin incluir usuarios ni tareas. Se cotejan recuentos y sumas de comprobación independientes del orden de las filas, en UTC. Es una comprobación de integridad operativa. El respaldo verificado sigue siendo necesario.
- **Interrupción.** Si la copia quedó incompleta, vuelve a ejecutar el lanzador con las mismas bases sin escritores. Solo se sustituye la copia provisional sin confirmar. Si ha cambiado el origen o una copia verificada, detén el arranque e identifica qué instalación o respaldo corresponde. Evita borrar marcas o forzar `ready`.
- **Activación.** Una vez verificadas las dos partes, se confirma primero el origen y después el destino. Las migraciones vuelven a comprobar la huella bajo bloqueo. El servicio de notificaciones no necesita credenciales para leer la base de la API.

| Base | Migración | Cambio |
| --- | --- | --- |
| `taskflow` | [V13](../backend/taskflow-api/src/main/resources/db/migration/V13__reminder_delivery_receipts.sql) | Identidad de entrega y marca de cierre. Las reservas históricas sin evidencia de un intento en curso permanecen bloqueadas. |
| `taskflow` | [V14](../backend/taskflow-api/src/main/resources/db/migration/V14__retire_local_notification_worker.sql) | Verifica la instantánea y mueve las tablas anteriores al esquema de archivo `taskflow_v12`. |
| `taskflow` | [V15](../backend/taskflow-api/src/main/resources/db/migration/V15__reschedule_at_first_local_instant.sql) | Una reprogramación en una hora repetida elige el mismo primer instante que un alta directa. El evento y la campana coinciden. No reescribe avisos existentes. |
| `notifications` | [V1 y V2](../backend/taskflow-notifications/src/main/resources/db/migration) | Crea la entrada, las entregas y los recibos. Importa la copia provisional una vez y elimina las tablas de preparación. |

Un `RESERVED` de V12 sin intentos vuelve a `PENDING`. Si ya tenía intentos vuelve a `RETRY`. Un `SENDING` pasa a `UNKNOWN` con un recibo `FAILED`, porque pudo haberse aceptado el correo. Un `SENT` no se reenvía. Las entregas trasladadas conservan el UUID del aviso como identidad.

### Comprobación y recuperación

Ejecuta las siguientes consultas en cada base por separado. La fase 3 terminó en V15 de `taskflow` y V2 de `notifications`. En el [bloque 4.1](fase-4-1.md#actualizar-desde-la-fase-3) las versiones actuales son V16 y V3, respectivamente. El UUID debe coincidir y `ready` debe ser verdadero en ambos lados.

```sql
SELECT max(version::integer) FROM flyway_schema_history WHERE success;
SELECT id, ready, fingerprint FROM taskflow_transfer.pair;
```

En un traslado sin tráfico también puedes cotejar los recuentos. En la base de la API usa `taskflow_v12.notification_inbox` y `taskflow_v12.notification_delivery`. En Notificaciones usa `public.notification_inbox` y `public.notification_delivery`. Después del arranque pueden aparecer nuevos eventos y cambios de estado. Las copias de archivo reflejan el corte original.

Para volver a la versión anterior detén los escritores. Si aún no hubo escrituras ni envíos posteriores al corte, recupera la versión V12 y su copia probada en un entorno separado y confirma datos y accesos antes de servir tráfico. Si ya hubo actividad, concilia primero las nuevas operaciones y los mensajes aceptados por SMTP. Restaurar solo una base o reiniciar un trabajador V12 sobre datos antiguos puede perder cambios o repetir correos. El [manual de operación](operations/notificaciones-smtp.md#inspeccionar-y-recuperar-eventos) explica cómo revisar un identificador sin reactivar un envío incierto.

## Medición de entregas

Desde la raíz, con Docker y JDK 21, ejecuta cada ensayo por separado.

```bash
npm run test:delivery-load -- 30000
npm run test:delivery-load -- 5000
```

[La prueba de carga](../infrastructure/dev/delivery-load.mjs) crea una API, dos instancias de Notificaciones, dos PostgreSQL, RabbitMQ y Mailpit temporales. Se insertan 200 avisos en una transacción. De ellos 50 tienen el correo desactivado y otros 20 se cancelan en esa misma transacción. Se coteja cada identificador, el conjunto exacto de destinatarios, los intentos y los recibos. Se espera una pasada adicional para comprobar que no aparezcan duplicados.

| Pausa entre pasadas | Publicación p95 | Recepción p95 | Aceptación SMTP p95 | Destinatarios únicos | Duplicados |
| --- | ---: | ---: | ---: | ---: | ---: |
| 30 s, inicial | 3,848 s | 3,849 s | 58,454 s | 130 | 0 |
| 5 s | 4,429 s | 4,429 s | 12,658 s | 130 | 0 |

En ambos ensayos se publicaron y recibieron los 220 eventos. Cada uno de los 130 avisos autorizados tuvo un intento. Los otros 70 no llegaron a SMTP. Según el orden de llegada de los eventos, una cancelación puede impedir la creación de la entrega, marcarla `CANCELLED` o acabar en `SKIPPED` si la API ya había retirado el aviso.

Los tiempos se miden desde `occurred_at` hasta `published_at` y `received_at` para los 220 eventos y hasta `updated_at` de las 130 entregas aceptadas para SMTP. La confirmación del publicador puede llegar después de la recepción. Son dos ejecuciones locales, una por intervalo, con servidores que comparten reloj. La demora depende del ritmo de las pasadas de los trabajadores. Se mantienen 30 segundos por defecto. El intervalo de cinco segundos consulta seis veces más a menudo en reposo. Mide la carga y el objetivo de latencia antes de cambiarlo.

Estas pruebas verifican el comportamiento de la cola bajo concurrencia. SMTP puede aceptar el contenido y cortar la conexión antes de confirmar. TaskFlow conserva ese resultado para revisarlo y evita un reenvío automático. La deduplicación observada en el ensayo no constituye una garantía universal de entrega exactamente una vez.

## Verificación

Resultados de laboratorio del 24 de diciembre de 2026. La fase 3 verificó la API y Notificaciones en el entorno de desarrollo. Desde el [bloque 5.1](fase-5-1.md), el [flujo de integración](../.github/workflows/taskflow.yml) conserva también la imagen de Angular para la publicación manual.

| Comprobación | Resultado |
| --- | --- |
| API | 271 pruebas JUnit, incluidas las reglas ArchUnit, con 98,80 % de cobertura de líneas y 83,41 % de ramas. |
| Notificaciones | 59 pruebas JUnit, incluidas las reglas de aislamiento, con 96,85 % de cobertura de líneas y 89,69 % de ramas. |
| Calidad del backend | Los dos proyectos superaron Detekt, ktlint y el mínimo de 85 % de líneas por servicio. Se probaron con PostgreSQL 17 y RabbitMQ 4.2 reales en contenedores. |
| Angular | Lint y tipos, 121 comprobaciones de arquitectura, 96 pruebas unitarias, compilación, seis comprobaciones de rutas y PWA. |
| Navegador e integración | 24 recorridos de Chromium que incluyen casos con API real, más dos ensayos de colaboración con permisos, sesiones simultáneas y correo privado. |
| Entorno | Once comprobaciones de configuración local y cinco de operación. |
| API pública | Comparación completa del JSON de OpenAPI antes y después de migrar. Se mantuvieron 49 rutas y 61 operaciones, sin publicar las rutas internas. |
| Traslado con datos previos | Copia restaurada en PostgreSQL aislado, dos arranques y migración del entorno de desarrollo. Se cotejaron todas las filas de las 20 tablas originales de V12, incluidas las dos archivadas, y las claves anteriores. |
| Traslado con trabajo pendiente | Siete eventos y seis entregas de prueba. Se comprobaron el rechazo de bases mezcladas, clientes activos, cambios en origen o copia y la reanudación de una copia interrumpida. |
| Caídas y reintentos | Registro e inicio de sesión sin RabbitMQ, reinicio del intermediario con trabajo pendiente, autorización aplazada sin API, dos publicaciones del mismo evento y un correo. Tras un fallo de SMTP se respetaron una baja y el título actualizado. La recuperación de recibos no repitió el envío. |
| Fecha local | Alta y reprogramación en horas repetidas en Madrid y en una transición de media hora en Lord Howe. |
| HTTPS y operación | Registro, verificación de cuenta, recordatorio con recibo, recuperación y revocación de sesión. El proxy devolvió 404 al POST de autorización y al PUT de recibos. Prometheus observó API, Notificaciones y RabbitMQ. Grafana cargó 13 paneles. |
| Carga del dashboard | Con 10 000 tareas, cinco usuarios virtuales y 20 segundos de k6, las 728 solicitudes fueron válidas. La media fue de 32,42 ms y el p95 de 91,28 ms. Es una prueba de consulta independiente de la medición de entregas. |

Para repetir el conjunto principal usa `npm test`. Las pruebas de recuperación también se ejecutan con `npm run test:recovery`. Para la configuración de contenedores usa `npm run check:ops` con PowerShell 7.2 o superior. El [procedimiento de HTTPS y carga](operations/modulos-9-14.md) describe las comprobaciones complementarias.

## Alcance de la fase 4

La [hoja de ruta](fase-2.md#hoja-de-ruta) reserva la cuarta fase para operar en producción. Antes de exponer los servicios en redes distintas hay que proteger los enlaces HTTP y AMQP, separar permisos del intermediario y ensayar rotaciones de secretos. Un único nodo RabbitMQ permite probar reinicios y persistencia, pero no tolera la pérdida permanente de ese nodo.

El [bloque 4.1](fase-4-1.md) incorpora métricas, alertas locales por acumulación y mensajes en la cola de errores, registros y trazas. El [bloque 4.2](fase-4-2.md) propone objetivos locales y permite comprobar la puntualidad de los avisos. Consulta el estado de [la fase 4](fase-4.md) para las pruebas restantes. Los ensayos usaron Mailpit y un servidor de prueba. La aceptación SMTP y los rebotes del proveedor elegido requieren validación específica antes de producción.
