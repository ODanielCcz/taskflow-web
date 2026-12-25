# Bloque G · Colaboración en tiempo real

Dos personas pueden trabajar en un mismo proyecto y ver los cambios sin recargar la página. TaskFlow actualiza las vistas abiertas cuando alguien crea, mueve, edita, completa o elimina una tarea, cambia una subtarea o modifica un permiso. También actualiza los catálogos, las invitaciones y el historial. Las sesiones de una misma cuenta reciben los cambios de sus tareas personales.

## Probar con dos cuentas

1. Desde la raíz, ejecuta `npm run setup` y `npm start`. Abre [TaskFlow](http://127.0.0.1:4200/login) en dos perfiles de navegador. Usa dos perfiles para que las cookies y el almacenamiento de las cuentas sean independientes.
2. Crea dos cuentas. Desde **Mi cuenta**, verifica el correo de la invitada con el mensaje recibido en [Mailpit](http://127.0.0.1:8025). Deja abierta su página **Proyectos**.
3. En la primera cuenta, crea un proyecto, añade una tarea y usa **Miembros** para invitar a la otra persona en modo de lectura. La invitación debe aparecer en la segunda ventana. Acéptala y abre **Ver tareas**.
4. Dale permiso de edición desde la primera ventana. En la segunda, abre el editor de la tarea y escribe un título sin guardar. Añade otra tarea desde la primera. Deben conservarse el texto, el foco y la versión que se abrió para editar.
5. Pasa el permiso a solo lectura. El editor se cierra y la tarea queda visible. Si retiras el acceso, desaparecen también las tareas y el detalle de ese proyecto. La API vuelve a autorizar cada petición aunque un dispositivo aún muestre una versión anterior.
6. Concede el acceso de nuevo. Desconecta de la red la segunda ventana y crea una tarea en la primera. Al recuperar la red, la segunda ventana recupera los cambios sin que el usuario vuelva a iniciar sesión si todavía tiene una sesión válida.

El editor conserva la versión original para detectar cambios simultáneos. Si otra persona modifica la misma tarea antes de guardar, la API puede devolver un conflicto. El usuario conserva su borrador mientras tenga permiso para editar. La captura de títulos sin conexión sigue las reglas de la [PWA](../frontend/taskflow-web/PREFERENCIAS-PWA.md). La edición simultánea de texto carácter por carácter queda fuera de este bloque.

## Recorrido de un cambio

1. La API autoriza una operación HTTP y escribe por Spring JDBC. Los disparadores de [V18](../backend/taskflow-api/src/main/resources/db/migration/V18__live_changes.sql) determinan los destinatarios. Un traslado afecta al proyecto de origen y al de destino. Una baja incluye a la persona que acaba de perder el acceso.
2. PostgreSQL entrega `NOTIFY` después del `COMMIT`. Agrupa avisos idénticos de una misma transacción y descarta los de una transacción revertida. El canal interno `taskflow_live` transporta el tipo de aviso y el UUID del destinatario.
3. Cada instancia de la API con sesiones conectadas mantiene un lector `LISTEN`. [JdbcChangeFeed](../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/JdbcChangeFeed.kt) implementa el puerto [ChangeFeed](../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/port/output/ChangeFeed.kt). [LiveChanges](../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/LiveChanges.kt) selecciona las conexiones de la cuenta. [LiveSocket](../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/input/live/LiveSocket.kt) entrega solo el tipo de cambio al navegador.
4. Angular agrupa los avisos durante 90 ms, invalida la caché de consultas y espera las operaciones locales en curso. La página obtiene los datos vigentes mediante la API. Tareas e Historial vuelven a consultar las páginas que estaban abiertas y quitan duplicados. El detalle utiliza `GET /api/tasks/{id}/plan`, que incluye `task`, `plan` y `subtasks` en una misma instantánea.
5. Tras la primera conexión y cada reconexión, Angular solicita una lectura completa de la vista abierta. Así cubre los cambios confirmados entre la primera lectura y la suscripción, además de los ocurridos durante una interrupción.

Los avisos son efímeros. Cada sesión puede reconstruir su vista a partir de los datos de PostgreSQL. Los recordatorios de correo conservan sus [eventos persistentes y recibos](architecture/eventos-rabbitmq.md) y la campana mantiene su consulta periódica. El servicio de Notificaciones sigue en V4.

## Protocolo y límites

El navegador abre `/api/live` con el mismo origen que la página. En HTTPS utiliza `wss://`. El servidor comprueba protocolo, host y puerto, rechaza parámetros de consulta y exige una credencial antes de suscribir la conexión. El primer y único mensaje del cliente es el JWT de acceso sin prefijo, en texto, con un máximo de 2.048 bytes y un plazo de 8 segundos. La API reutiliza el verificador de credenciales y vuelve a comprobar el acceso después de activar la suscripción. Evita guardar o compartir ese primer mensaje en capturas, registros o incidencias.

| Señal del servidor | Efecto en el cliente |
| --- | --- |
| `ready` | La suscripción está activa. Actualiza la vista completa. |
| `tasks` | Consulta las tareas, su detalle y los totales que se estén mostrando. |
| `projects` | Revalida los catálogos y las invitaciones o el equipo abierto. |
| `access` | Comprueba permisos, descarta los datos que dejaron de estar autorizados y cierra las ediciones que perdieron permiso. |
| `pulse` | Mantiene el canal activo tras 20 segundos completos sin cambios, mientras la credencial siga vigente. |
| Cierre `4401` | La credencial falta, caducó o se revocó. Se usa la renovación habitual de la sesión. |
| Cierre `1013` | La API ha perdido el lector o alcanzó un límite. El navegador reintenta con esperas crecientes. |

Si la credencial caduca antes del siguiente pulso o justo cuando le toca, el servidor cierra el canal con `4401` sin enviar un pulso adicional. La [prueba de expiración](../backend/taskflow-api/src/test/kotlin/com/danidev/taskflow/task/integration/LiveApiTest.kt) abre una conexión con una credencial de tres segundos y comprueba que, tras `ready`, recibe directamente el cierre.

Cada conexión tiene un escritor y una cola limitada a 32 señales. Una cola llena fuerza una nueva sincronización. Por instancia se permiten 64 autenticaciones pendientes, 512 suscripciones y 16 por cuenta. Estos límites protegen los recursos y se deben validar con el tráfico previsto. Al cerrarse la última conexión se devuelve el lector al pool. Cada 15 segundos se comprueba la comunicación con PostgreSQL, incluso con el canal inactivo.

El navegador espera hasta 12 segundos al conectar y 60 segundos entre mensajes. Los reintentos empiezan en medio segundo y aumentan hasta una base de 30 segundos con una variación aleatoria del 20 %. Si pasan cinco segundos sin establecer el canal, **Reconectando cambios…** permite **Actualizar ahora**. Mientras dure el fallo, se repite la lectura cada 30 segundos con la pestaña visible y la red disponible. Se vuelve a consultar al recuperar la visibilidad. Salir de la cuenta o abandonar la última vista suscrita detiene los intentos y descarta los avisos pendientes.

Si también falla HTTP, puede quedar visible el último estado leído hasta recibir una respuesta. Una baja que confirme el catálogo retira las tareas del proyecto incluso si falla su listado. Una denegación del detalle prevalece sobre una lista que llegue tarde. Los permisos efectivos se comprueban en el servidor.

## Actualizar la API y el proxy

1. Prepara una [copia verificable de las dos bases](operations/copias-recuperacion.md) y comprueba la recuperación. Si partes de V16 o anterior, contempla el tiempo, la extensión `pg_trgm` y el espacio que requiere [V17](bloque-f.md#actualizar-la-api).
2. Flyway aplica V18 en la base de la API durante el arranque. Crea funciones y disparadores sobre las tablas existentes. Reserva una ventana sin escrituras concurrentes durante el cambio. Los datos existentes conservan sus versiones.
3. Reserva una conexión de PostgreSQL por instancia con suscriptores, además de las que necesita HTTP. `LISTEN` requiere una sesión estable y un acceso al primario. Si utilizas un intermediario de conexiones, comprueba que mantenga la misma sesión mientras dure la suscripción.
4. Actualiza [Nginx](../infrastructure/ops/nginx.conf) y el cliente junto con la API. El proxy conserva el origen público, admite la actualización a WebSocket mediante HTTP/1.1 y espera 75 segundos entre lecturas. La ruta tiene un límite de cinco aperturas por segundo y por dirección IP con una ráfaga de veinte. El proxy verifica el certificado interno de la API.
5. Verifica la respuesta `101` y el mensaje `ready` en una sesión autenticada. Después, prueba un cambio con una segunda cuenta. Revisa el puerto público y los encabezados de origen si aparece `403`. Ante `1013` repetidos, comprueba el pool, el acceso a PostgreSQL y los límites de conexiones. Si necesitas revertir la migración, sigue [el procedimiento de recuperación de una versión compatible](operations/despliegue-reversion.md).

## Verificación reproducible

Ejecuta desde la raíz con los requisitos del [monorepo](../README.md). Los ensayos utilizan proyectos desechables de Docker y puertos locales independientes.

| Comando | Qué verifica |
| --- | --- |
| `npm run check:api` | Migración desde V17, confirmación y reversión, altas concurrentes, cambios de destinatarios, aislamiento, expiración y cierre de sesiones. |
| `npm run check:web` | Ciclo de vida del canal, reconexión, caché, permisos, formularios, páginas y foco. |
| `npm run test:e2e` | Invitación y cambios de rol entre navegadores, cortes de red y recuperación por HTTP. |
| `npm run test:live` | Doce conexiones, pérdida del lector de PostgreSQL, reconexión, tiempos de entrega y retirada de acceso. |
| `npm run test:restore` | Restauración de ambas bases, señal de una tarea temporal y entrega de recordatorios pendientes. |
| `npm run test:release -- --browser` | Canal WSS autenticado a través del proxy HTTPS en las comprobaciones de versión. |

Consulta también la [arquitectura de las vistas](../frontend/taskflow-web/ARQUITECTURA.md#actualizaciones-en-tiempo-real).

## Mediciones locales

En tres ejecuciones aisladas con Node.js 24, JDK 21, PostgreSQL 17, Chromium y cuatro CPU virtuales, la **mediana de los tres percentiles 95** del cambio visible fue de **135,35 ms**. El [archivo de mediciones](mediciones-bloque-g.csv) conserva las tres series de cada operación.

| Desde el inicio de la edición HTTP hasta… | Cambios por serie | Mediana del p50 | Mediana del p95 |
| --- | ---: | ---: | ---: |
| el último de los ocho avisos autorizados | 40 | 7,85 ms | 13,62 ms |
| la lectura del detalle actualizado por la cuenta invitada | 40 | 13,91 ms | 20,73 ms |
| el título visible en la segunda ventana de Chromium | 20 | 133,37 ms | 135,35 ms |

En cada serie se descartaron cinco ediciones iniciales. Se ordenaron los tiempos y se tomó la posición del percentil redondeada hacia arriba. Las filas miden recorridos completos desde el mismo punto de partida. Sumar sus tiempos contaría varias veces el trabajo compartido.

- `npm run test:live` abre cuatro conexiones por cuenta con el mismo token de prueba en cada grupo. Dos cuentas tienen acceso al proyecto y la tercera queda fuera. El laboratorio interrumpe únicamente el lector de su propia base desechable. Verifica el cierre 1013, abre de nuevo las doce conexiones y lee el cambio realizado durante el corte. Tras las mediciones, retira el permiso, comprueba el aislamiento, espera el pulso de cada conexión y hace una última escritura.
- `npm run test:e2e` usa dos contextos de Chromium. El ensayo de la fila visible se ejecuta en el recorrido de permisos con una ventana de 390 × 844 px para la invitada. Cada edición tiene un título distinto. Se espera a que el botón de la tarea muestre el nuevo valor y esté visible. Este tiempo incluye el trabajo de Playwright y la agrupación de avisos de Angular.
- `npm run test:dashboard-load -- 1000000 --upgrade` pasó de V16 a V18 con un millón de tareas. Se conservaron la cantidad de filas, la suma de versiones, las 1.000.020 entradas de actividad y los ocho permisos. Flyway registró 15.307 ms para V17 y 13 ms para V18. El arranque completo tomó 21.318 ms.

Los tiempos corresponden a una red local y ediciones secuenciales. Para estimar capacidad en producción hay que repetir las pruebas con usuarios concurrentes, latencia externa, el proxy de destino y una distribución representativa de proyectos y páginas abiertas.
