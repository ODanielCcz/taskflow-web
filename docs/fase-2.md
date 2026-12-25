# Fase 2 · Eventos y entrega de notificaciones

> Documento histórico de la versión V12, integrada en `3e08a1c`. Sus instrucciones de arranque y consultas describen esa revisión. Para trabajar con el código actual consulta [la fase 3 y su procedimiento de actualización](fase-3.md#actualizar-desde-v12).

TaskFlow conserva Angular, una API de Spring Boot y PostgreSQL 17. Los recordatorios por correo ya tienen un módulo propio, una cola persistente y métricas. El usuario puede seguir creando tareas y consultando la campana durante una interrupción de SMTP. El registro y la recuperación de cuenta conservan su circuito de correo.

## Qué cambió

En la [fase 1](fase-1.md) una reserva confirmada en `CLAIMED` podía quedar sin respuesta tras un reinicio. El proceso también mantenía abierta una transacción mientras hablaba con SMTP. Ahora distingue una reserva que todavía puede recuperarse de un envío cuyo resultado ya es incierto.

```mermaid
sequenceDiagram
    participant A as Angular
    participant T as Tareas
    participant B as PostgreSQL
    participant N as Notificaciones
    participant U as Usuarios
    participant M as SMTP
    A->>T: Programar un recordatorio
    T->>B: Guardar el aviso y su evento juntos
    T-->>A: Confirmar la programación
    T->>N: Publicar ReminderScheduled
    N->>T: Comprobar que el aviso sigue vigente
    N->>B: Confirmar la recepción y la entrega pendiente
    N-->>T: Confirmar el evento
    T->>B: Marcar el evento como publicado
    Note over N,B: Cuando llega la hora del aviso
    N->>B: Reservar la entrega
    N->>T: Comprobar el acceso y el título vigentes
    N->>U: Consultar cuenta, dirección y consentimiento
    alt Envío autorizado
        N->>B: Confirmar el inicio y liberar los bloqueos
        N->>M: Enviar un mensaje
        M-->>N: Resultado del intento
        N->>B: Guardar la decisión y actualizar el recibo mediante Tareas
    else Falta autorización
        N->>B: Posponer la primera comprobación u omitir el envío
    end
```

### De la tarea al evento

[Task.complete](../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/domain/Task.kt) genera `TaskCompleted`. La transacción guarda la tarea y su posible sucesora junto con la actividad, la cancelación de avisos y el evento. Si el registro del evento falla, se revierte el cambio completo.

[V11](../backend/taskflow-api/src/main/resources/db/migration/V11__task_event_outbox.sql) incorpora `task_event_outbox`. El patrón **Transactional Outbox** consiste en guardar el hecho pendiente de comunicar dentro de la misma transacción que modifica los datos. Un disparador registra las altas y cancelaciones de avisos, incluidas las que proceden del cambio de fecha, la eliminación o la salida de un miembro. Al mover una tarea se comprueba la hora después de adquirir los bloqueos, para evitar trasladar al futuro un recordatorio vencido durante la edición.

Los eventos conservan el orden por tarea mientras están pendientes. Si un consumidor falla, las demás tareas pueden avanzar. Una reserva expirada se vuelve a ofrecer con el mismo identificador de mensaje y un token distinto. El token impide que un trabajador anterior confirme el trabajo del nuevo.

### Del evento al envío

[V12](../backend/taskflow-api/src/main/resources/db/migration/V12__notification_inbox_and_delivery.sql) crea `notification_inbox` y `notification_delivery`. El consumidor confirma la recepción del evento y su efecto en una sola transacción. El identificador del evento evita aplicar dos veces la operación. La identidad del recordatorio evita duplicar la entrega. Si se vuelve a procesar el alta de un aviso que ya se canceló, el contrato de Tareas detecta que dejó de estar vigente.

La publicación admite repeticiones. Para SMTP, una desconexión después de transmitir el mensaje puede impedir conocer el resultado. TaskFlow conserva ese intento como `UNKNOWN` para revisión. El usuario ve que el envío no pudo confirmarse. **SMTP no garantiza una entrega exactamente una vez.**

La [guía de contratos](architecture/contratos-recordatorios.md) explica la propiedad de datos, los eventos de versión 1 y los cuatro estados visibles en [Angular](../frontend/taskflow-web/PLANIFICACION.md). El [manual de operación](operations/notificaciones-smtp.md) recoge las demoras, la retención, las métricas y la recuperación de incidentes. El [mapa de arquitectura](architecture/monolito-hexagonal.md) muestra cómo recorrer los casos de uso.

## Actualizar desde V10

1. Identifica la base y el proyecto Compose de origen. El perfil de desarrollo usa por defecto `taskflow` y el volumen `data`. La pila HTTPS usa `taskflow-stack` y el volumen `postgres`. Son instalaciones independientes. Conserva los nombres personalizados si los cambiaste.
2. Detén todas las instancias que escriban en esa base, incluidas las que usen otros puertos. Mantén PostgreSQL activo. Guarda una copia con `pg_dump` y comprueba su restauración en una base separada. Conserva el volumen, las credenciales y la clave JWT. Si partías de dos repositorios, usa únicamente los pasos 1 a 3 de [la guía del monorepo](fase-1.md#usar-una-instalación-anterior) para trasladar la configuración privada.
3. Arranca solo el perfil que utilizabas. Para desarrollo ejecuta `npm run setup` y `npm start` desde la raíz. Para HTTPS utiliza [el procedimiento de PowerShell](operations/modulos-9-14.md#elegir-el-entorno) con los certificados y las claves existentes. Flyway valida V1 a V10 y aplica V11 y V12. Evita ejecutar a la vez el trabajador antiguo y el nuevo sobre la misma base.
4. Comprueba `/actuator/health`, inicia sesión y revisa las tareas y los avisos de una cuenta conocida. Si los datos no coinciden, detén las escrituras y verifica el volumen. En V12 la primera consulta debe indicar 12 migraciones correctas. La segunda identifica las reservas `CLAIMED` sin una entrega correspondiente en V12, separándolas de los reintentos nuevos.

```sql
SELECT count(*) FROM flyway_schema_history WHERE success;
SELECT count(*) FROM task_reminders r
WHERE r.email_status='CLAIMED' AND NOT EXISTS (
    SELECT 1 FROM notification_delivery d WHERE d.reminder_id=r.id
);
```

V11 incorpora a la cola los avisos futuros y los vencidos en los últimos 15 minutos sin estado de correo. Los ya reclamados, fallidos y enviados se conservan fuera de la nueva programación. El [procedimiento de revisión](operations/notificaciones-smtp.md#inspeccionar-y-recuperar-eventos) permite identificar los `CLAIMED` anteriores a V12.

Para volver a V10 en un ensayo, detén la versión nueva, restaura la copia en otra base y arranca el código anterior contra esa restauración. Antes de hacerlo con actividad real, concilia los cambios posteriores a la copia y los mensajes que hayan podido salir. Recuperar la base por sí solo no revierte los correos aceptados por SMTP.

## Verificación

Desde una copia nueva, con Node 24, JDK 21, Docker Compose y Chrome o Chromium, ejecuta lo siguiente.

```bash
npm run setup
npm test
```

Para repetir solo el ensayo con dos arranques de la JVM, ejecuta `npm run test:recovery`. Para comprobar únicamente la persistencia y la entrega, desde `backend/taskflow-api` ejecuta lo siguiente.

```bash
bash gradlew test --tests '*TaskEvent*' --tests '*EventProjectionTest' --tests '*DeliveryStoreTest' --tests '*ReminderWorkerTest' --tests '*DispatchRemindersTest' --tests '*SmtpReminderMailerTest'
```

| Escenario | Resultado verificado |
| --- | --- |
| Finalización simultánea | Una sucesora mensual y un solo evento de finalización. Una escritura fallida revierte también la actividad y los avisos. |
| Repetición y orden | Dos publicadores no reservan el mismo evento. Los consumidores concurrentes aplican el cambio una vez. La recuperación de un alta atrasada respeta una cancelación posterior. |
| Acceso y consentimiento | Se comprueban los permisos al iniciar cada intento, incluso después de esperar por un bloqueo. Si se retira el permiso durante la espera, no se contacta con SMTP. |
| Recuperación | Tras dos conexiones rechazadas, un reinicio y una retirada de consentimiento, Mailpit recibió solo el aviso autorizado. El otro quedó omitido. |
| Trabajo acumulado | 1.500 registros caducados y, en otro caso, 50 comprobaciones sin permiso dejaron pasar un aviso válido en la misma ejecución. |
| Interrupción durante SMTP | Una reserva abandonada se recupera. Un intento sin confirmación queda en revisión. Un resultado tardío no altera el recordatorio sustituto. |
| Datos y contrato | La copia de V10 y los dos arranques de V12 conservaron todas las filas de las 17 tablas originales, entre ellas cinco cuentas de prueba y dos tareas. OpenAPI conservó 49 rutas y 61 operaciones, excluyendo la dirección del servidor al comparar. |
| HTTPS local | Nginx sirvió Angular y la PWA. Se comprobó registro, inicio de sesión, verificación, recuperación, permisos, recurrencia, programación por HTTP y recepción en Mailpit. Grafana cargó diez paneles y Prometheus devolvió las cuatro consultas nuevas. |

### Resultados de la suite

| Área | Resultado |
| --- | --- |
| API | 287 pruebas en 35 grupos, con 23 reglas de arquitectura. Cero fallos y cero omisiones. Detekt, ktlint y compilación del JAR correctos. |
| Cobertura JaCoCo | 2.094 de 2.117 líneas y 574 de 681 ramas. |
| Angular | 96 pruebas unitarias, 121 comprobaciones de dependencias, cinco de carga por rutas y una de PWA. Lint, tipos y compilación de producción correctos. |
| Navegador | 24 recorridos de Chromium, cinco de ellos contra la API real. Los demás cubren las vistas de acceso y escenarios con respuestas simuladas. |
| Integración adicional | Dos escenarios de colaboración con cuentas y SMTP locales y un ensayo de reinicio con dos arranques del JAR. |
| Infraestructura | Siete pruebas de configuración, comprobación de la imagen de Angular y validación de los dos flujos de GitHub Actions con `actionlint`. |

### Ensayo de dos instancias

Se iniciaron dos JVM con el mismo JAR, una base PostgreSQL 17 temporal y un único buzón Mailpit. Una transacción creó 200 cuentas de laboratorio con una tarea y un aviso ya vencido por persona. De las 200 cuentas, 50 tenían desactivado el canal. Se cancelaron 20 avisos de las restantes en la misma transacción. La cola recibió por tanto 200 altas y 20 cancelaciones.

La primera ejecución se interrumpió por esperas en el saludo SMTP. En una prueba separada de 20 conexiones por configuración, el buzón predeterminado agotó el tiempo de espera de nueve segundos en 17 conexiones. Con `MP_SMTP_DISABLE_RDNS=true` las 20 operaciones terminaron en menos de 15 ms cada una. Se desactivó el DNS inverso solo en Mailpit local. La API mantuvo sus tiempos de espera y la política para resultados inciertos.

| Intervalo entre pasadas de correo | Publicación p95 | Confirmación SMTP p95 | Destinatarios distintos | Duplicados |
| --- | ---: | ---: | ---: | ---: |
| 30 s, valor predeterminado | 1,514 s | 56,387 s | 130 | 0 |
| 5 s, ajuste de laboratorio | 2,149 s | 11,832 s | 130 | 0 |

En ambas pasadas se publicaron 220 eventos y se conservaron 220 identificadores de recepción, sin fallos de publicación. Se cotejó el conjunto exacto de 130 destinatarios. Los 50 avisos sin permiso siguieron sin intentos y las 20 cancelaciones no produjeron correos. Una pasada adicional de los trabajadores mantuvo el total.

El percentil 95 de publicación se calculó desde `occurred_at` hasta `published_at` sobre los 220 eventos. El de confirmación se calculó desde el alta hasta `updated_at` de las 130 entregas aceptadas. La publicación se revisó cada segundo. Se realizó una ejecución de cada configuración, sin carga de producción ni servidor de correo externo. Los resultados dependen, entre otros factores, de la posición del lote en el ciclo de los dos planificadores.

Si se necesita reducir la demora, prueba `--taskflow.reminders.delay=5000` y mide también la carga de PostgreSQL. En reposo, pasar de 30 a 5 segundos multiplica por seis la frecuencia de consulta de la cola de correo. Estas mediciones respaldan probar ese ajuste antes de introducir otro servicio.

## Hoja de ruta

| Fase | Estado y alcance |
| --- | --- |
| 1 · Monorepo y arquitectura hexagonal modular | Completada. Arranque conjunto, límites entre módulos, JDBC, pruebas de integración y documentación. |
| 2 · Eventos y notificaciones | Implementada. Propiedad de datos, contratos, bandejas de salida y entrada, despacho recuperable y métricas en un único proceso. |
| 3 · Primer servicio independiente | [Implementada](fase-3.md). Notificaciones tiene proceso y base propios, recibe eventos por RabbitMQ y usa autorización y recibos privados con la API. |
| 4 · Operación en producción | [Verificada en laboratorio](fase-4.md). Observabilidad, objetivos de servicio, protección de comunicaciones, copias restaurables, correo y despliegue reversible. |
| 5 · Preparación de un piloto privado | [En curso por bloques](fase-5.md). Despliegue conjunto de la web y los dos servicios, seguido de las validaciones previas al piloto. |

La [medición de la fase 3](fase-3.md#medición-de-entregas) repite la población anterior con dos instancias del servicio de notificaciones. La separación permite practicar la operación independiente. La carga local por sí sola no demuestra saturación en producción.
