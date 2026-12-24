# Bloque E · Organización y planificación

Esta guía sigue la numeración de los capítulos 10 y 11 de TaskFlow.md. Los cambios parten de la versión con Spring JDBC. La API conserva Kotlin, puertos de aplicación, adaptadores SQL, PostgreSQL y Flyway. El cliente mantiene las funcionalidades de Angular y los componentes por nivel de diseño atómico.

La [guía de organización](bloque-e-organizacion.md) contiene la matriz de permisos, las rutas de invitaciones, el catálogo de etiquetas y el detalle de los eventos. La web mantiene las guías `ORGANIZACION.md`, `PLANIFICACION.md` y `PREFERENCIAS-PWA.md` en la raíz de su repositorio.

## Avance y criterios de aceptación

| Entrega | Criterio |
| --- | --- |
| E1 · Proyectos | Crear, cambiar nombre, archivar y filtrar. Mantener las tareas anteriores a V8. |
| E2 · Espacios | Invitar a una cuenta, aceptar, cambiar de rol y retirar acceso con comprobación en el servidor. |
| E3 · Etiquetas | Renombrar y cambiar el color de una etiqueta sin perder sus tareas ni las de otras cuentas. |
| E4 · Preferencias | Conservar tema, semana, vista inicial, zona horaria y canales de avisos entre sesiones. |
| E5 · Recurrencia | Generar una sola tarea pendiente al completar la anterior, incluso con solicitudes simultáneas. |
| E6 · Recordatorios | Reprogramar, cancelar y respetar el canal elegido por cada persona. |
| E7 · Calendario | Cambiar un vencimiento con ratón o teclado y permitir deshacer sin sobrescribir cambios posteriores. |
| E8 · Actividad | Consultar quién hizo qué y cuándo dentro del ámbito de acceso actual. |
| E9 · PWA | Instalar, capturar sin conexión y sincronizar una única vez con la misma sesión. |

## Decisiones de diseño

- El proyecto es la unidad que se puede compartir. Empieza como privado. El propietario controla la membresía. Los editores colaboran sobre las tareas de ese proyecto. Los lectores pueden consultar. Las tareas sin proyecto siguen siendo personales.
- Al archivar se conservan tareas e historial. La API obtiene el usuario del contexto autenticado. El cliente nunca elige el propietario.
- Las fechas de vencimiento representan días civiles. Los avisos se convierten en instantes a partir de una hora local y una zona IANA. El día que se usa para los contadores depende de la preferencia del usuario.
- Las migraciones se aplican después de V7. V8 agrega organización, V9 preferencias y V10 planificación, control de versiones y deduplicación.
- La base de desarrollo de este entorno usa almacenamiento temporal. Se validó una copia antes de actualizar el esquema y se cotejaron los datos después. Para conservar los datos al recrear el contenedor usa el volumen de Compose y configura copias de seguridad.

## Bitácora

1. Se documentaron los contratos y se definieron pruebas para usuarios separados, reintentos de creación, dos finalizaciones simultáneas, meses cortos, ediciones obsoletas y recordatorios privados.
2. La migración V8 se comprobó con PostgreSQL 17 y tareas previas. La clave compuesta conserva el propietario. La prueba de V10 sin V8 detectó la dependencia de `project_id`. Flyway debe recibir las migraciones completas y en orden.
3. PostgreSQL 17 recibió las migraciones V1 a V7 y datos previos. Tras aplicar V8 a V10 se conservaron las etiquetas `APP`, `app` y `web`, se comprobaron 20 eventos y no quedaron eventos huérfanos al eliminar las cuentas de ensayo. El traslado entre proyectos y la baja de un miembro cancelaron sus alarmas manteniendo la del propietario.
4. El editor y el tablero consumen los mismos catálogos que los filtros. Los enlaces `/tareas?projectId=UUID` y `/tareas?tag=nombre` también preseleccionan el proyecto o la etiqueta al crear. La opción «Sin proyecto» usa `projectId=none` en Angular y `unassigned=true` en la API. Los filtros de proyecto y etiqueta se aplican a los contadores y al calendario.
5. En el calendario, arrastra la tarea por el asa situada a su izquierda y suéltala sobre un día del mes. La opción «Cambiar fecha» permite usar el teclado y elegir un día de otro mes. «Deshacer cambio de fecha» comprueba la versión en el servidor y se descarta si hubo una modificación concurrente.
6. El historial resuelve tanto al actor como al miembro afectado por su identificador. La segunda simulación de la migración comprobó que las cuatro referencias al miembro eliminado quedaron anonimizadas y el propietario conservó sus 20 eventos.
7. La primera ejecución integrada de Angular pasó 67 pruebas. La prueba de la PWA con servicio de caché real y API simulada verificó que un reintento tras un 503 reutiliza la clave, que una cuenta distinta nunca recibe un borrador y que la caché contiene únicamente recursos públicos.
8. La primera comprobación completa de la API pasó las 204 pruebas, sin omisiones. JaCoCo midió 1797 de 1829 líneas y 451 de 538 ramas. La verificación incluye formato, análisis estático, arquitectura, integración con PostgreSQL, arranque de Spring y empaquetado.
9. Se restauró una copia de la base de desarrollo en PostgreSQL 17 aislado. Se compararon todas las filas con la versión V7 y luego se aplicaron V8, V9 y V10 en la copia. Las cinco cuentas de prueba, dos tareas y sus subtareas conservaron los campos previos. Las dos tareas permanecieron sin proyecto, con versión inicial 1.
10. Se probó el flujo de colaboración con el buzón local Mailpit. Una persona sin verificar no pudo aceptar la invitación. Tras verificar el correo, pudo leer, editar al cambiar su rol y recibir un único correo al reprogramar. Retirar el acceso la dejó sin el aviso ni el historial del proyecto.
11. La interfaz evita reutilizar respuestas de tareas compartidas entre visitas. Si el servidor deniega una operación, retira el detalle, el editor y los avisos de la tarea afectada y vuelve a pedir los datos. Una escritura posterior sobre la misma tarea también descarta la opción de deshacer su fecha.
12. Se corrigió una reconexión que podía dejar al navegador en la página de captura cuando la red volvía antes que el servidor. La página comprueba la disponibilidad de la aplicación y espera a que se guarde cualquier título a medio escribir. La prueba reproduce la caída sin un segundo evento de red.
13. En desarrollo se restauró la copia verificada y se arrancó Spring Boot. Flyway pasó de V7 a V10, la API devolvió `UP` y se cotejaron los datos de las cinco cuentas y las dos tareas con los originales. Se repitió la prueba de invitaciones y correo en Mailpit con el intervalo normal del programador.
14. Se verificó con dos ventanas de Chromium que un editor pierde el acceso mientras tiene abierta una tarea compartida. La escritura se rechazó, el editor retiró el contenido y el propietario conservó los valores anteriores.
15. La validación de zonas horarias ahora es común a preferencias y recordatorios. PostgreSQL 17 no reconoce los nombres `SystemV/` que admite la JVM. La API los rechaza con un 400 en ambos recursos y admite, entre otras zonas, `America/Mexico_City`.
16. El ensayo HTTPS con Nginx comprobó rutas directas, caché de recursos públicos, registro, sesión, verificación de correo, recuperación de cuenta, revocación y un recorrido de planificación. Se verificaron las métricas en Prometheus y el estado de Grafana.
17. En una instalación limpia se verificó la persistencia de dos cuentas, el proyecto, la tarea y sus permisos al recrear PostgreSQL con volumen y reiniciar la API.
18. La prueba de acceso espera el resultado del cierre de sesión antes de comprobar la cookie y la renovación. La prueba de la PWA consulta los criterios de instalación de Chromium con un perfil temporal que permite instalar aplicaciones.

## Preferencias y uso sin conexión

`GET` y `PUT /api/users/me/preferences` leen y reemplazan los ajustes de la cuenta. El menú usa `PATCH /api/users/me/preferences/theme` para conservar los demás valores. La API admite `timeZone` como nombre IANA o `null`, `firstDayOfWeek` como 0 para domingo o 1 para lunes, `initialView`, `theme`, `inAppNotifications` y `emailNotifications`. El cliente calcula el día local y lo envía a `counters`. El recurso histórico `stats` usa la zona de la cuenta cuando existe y la fecha del servidor en su ausencia.

La PWA permite capturar títulos de tareas personales sin conexión. Se guardan de forma local y se asocian a la sesión y al perfil. Al volver la red la web restaura la identidad y envía cada título con un UUID persistente. El servidor devuelve el mismo identificador si ya se confirmó la creación y se perdió la respuesta. El cierre de sesión y el cambio de perfil descartan los borradores de la sesión anterior. Las consultas de tareas y los datos privados se excluyen de la caché del servicio.

## Contrato de planificación

| Método y ruta | Uso |
| --- | --- |
| `POST /api/tasks` | Se admite la cabecera opcional `Idempotency-Key` con un UUID. La misma cuenta y clave con los mismos datos normalizados recuperan el identificador original. Cambiar el contenido con esa clave produce un 409. |
| `PUT /api/tasks/{id}` | Edición completa. El cliente envía `expectedVersion` y los valores originales `expected` junto con el nuevo borrador. Una versión antigua produce un 409. |
| `PATCH /api/tasks/{id}/due-date` | Cambia solo la fecha con `dueDate` y `expectedVersion`. Deshacer realiza otra escritura condicionada a la versión siguiente. |
| `PATCH /api/tasks/{id}/complete` | El servidor bloquea la tarea, la completa e inserta la siguiente ocurrencia en la misma transacción. Repetir la petición sobre una tarea ya completada produce un 409. |
| `GET /api/tasks/page`, `month`, `counters` y `stats` | Admiten `projectId`, `unassigned=true` para las tareas sin proyecto y `tag`. Los dos primeros filtros son excluyentes. El servidor aplica el acceso antes de contar o paginar. |

Ejemplo de creación de una tarea mensual sin proyecto. Para asignarla se sustituye `null` por el UUID de un proyecto editable.

```json
{
  "title": "Cierre mensual",
  "description": "Revisar el mes",
  "plan": {
    "priority": "HIGH",
    "dueDate": "2028-01-31",
    "projectId": null,
    "recurrence": "MONTHLY",
    "tags": ["finanzas"]
  }
}
```

La recurrencia puede ser `DAILY`, `WEEKLY`, `MONTHLY` o `null`. Requiere fecha y avanza desde el vencimiento previsto. Al completar tarde solo se genera una ocurrencia, aunque también esté vencida. Una serie iniciada el 31 de enero de 2028 pasa al 29 de febrero y vuelve al 31 de marzo. Cambiar manualmente la fecha redefine el día de referencia. La nueva tarea conserva el título, la descripción y el plan. Las subtareas, el historial y los recordatorios personales pertenecen a la ocurrencia anterior. Los vínculos ya existentes se conservan al archivar un proyecto.

### Avisos personales

- `PUT /api/tasks/{id}/reminder` crea o sustituye el aviso propio. Admite por ejemplo `{"localTime":"2028-01-31T09:30","timeZone":"America/Mexico_City"}`. El servidor rechaza fechas pasadas y horas inexistentes por un cambio de horario. Para horas duplicadas toma el primer instante.
- `GET /api/tasks/reminders` consulta avisos programados y vencidos del usuario. `DELETE /api/tasks/reminders/{id}` descarta solo esa versión del aviso. Una pestaña que conserva el identificador anterior no puede borrar el nuevo.
- Cada persona puede programar un aviso sobre una tarea pendiente que pueda leer. Mover un vencimiento desplaza el aviso pendiente la misma cantidad de días, manteniendo su hora local. Quitar un vencimiento, completar, eliminar o perder acceso cancela los avisos afectados. Una restauración nunca vuelve a enviar avisos.
- El correo requiere una dirección verificada y la preferencia activada. El servidor reclama cada entrega antes de contactar por SMTP y comprueba de nuevo el acceso. Solo considera avisos vencidos durante los últimos 15 minutos. Evita reenvíos automáticos en caso de resultado incierto. Una caída tras la reserva puede dejar un correo sin enviar. La bandeja sigue disponible.

## Verificación de la entrega · 24 de diciembre de 2026

| Verificación | Resultado |
| --- | --- |
| API y persistencia | 204 de 204 pruebas en 22 suites. Ninguna omitida. |
| JaCoCo | 1.796 de 1.830 líneas (98,14 %) y 450 de 538 ramas (83,64 %). |
| Angular | 75 de 75 pruebas en 17 archivos. Lint, tipos y compilación de producción correctos. |
| Arquitectura web y diseño atómico | 148 de 148 comprobaciones. |
| Playwright | 24 de 24 recorridos en Chromium. 5 con API real y 19 con datos simulados. |
| Colaboración | 2 pruebas adicionales con cuentas temporales y Mailpit. Una por HTTP y otra con dos ventanas de Chromium. |
| PWA | 1 prueba adicional de instalación con perfil temporal de Chromium y el servicio de caché real. Incluye recarga sin red, respuesta 503, recuperación del servidor y cambio de cuenta. |
| Pantallas | 12 comprobaciones sin desbordamiento horizontal. Incluyen escritorio y anchos de 320 y 390 píxeles. |
| Despliegue de prueba | HTTPS local con Nginx, API, web, PostgreSQL 17, Mailpit, Prometheus y Grafana. |

### Cómo repetir las comprobaciones

1. Usa una base de pruebas y un buzón local. Prepara Java 21, Node 24, Docker y Chromium. En la carpeta de la API ejecuta `bash gradlew check jacocoTestReport bootJar`. Las pruebas de integración levantan PostgreSQL mediante Testcontainers.
2. Sigue el [arranque local](../README.md) para iniciar la API, la base de desarrollo y Mailpit. `GET /actuator/health` debe devolver `UP`.
3. En `taskflow-web` ejecuta `npm ci`, `npm run lint`, `node --test checks/layers.test.mjs`, `npm test -- --watch=false` y `npm run build`.
4. Para el navegador usa `node --test checks/pwa.mjs` y `npx playwright test --workers=1`. Playwright inicia su propio servidor en el puerto 4291. Si usas Chromium en Linux configura `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` con la ruta del ejecutable.
5. Para comprobar los permisos y el correo arranca también `npm start` en el puerto 4200 y ejecuta `node --test --test-concurrency=1 checks/collaboration.mjs checks/roles-browser.mjs` desde otra terminal de la web.

El primer intento de repetir las pruebas de la API encontró un puerto temporal ocupado al iniciar un contenedor. La repetición completa con el puerto libre pasó las 204 pruebas. Las comprobaciones se realizaron en la nube de desarrollo. La integración en las ramas remotas, la comprobación de GitHub Actions y la publicación en Internet siguen pendientes.

### Reproducción desde el paquete de código

La extracción de `TaskFlow-Bloque-E.zip` partió de 394 archivos de ambos proyectos sin directorios de compilación, dependencias instaladas ni configuración privada. Usó Java 21, Node 24 y las cachés de descarga del entorno. Gradle generó el ejecutable desde las fuentes y `npm ci` instaló las dependencias del archivo de bloqueo. Se compararon los 346 archivos de clases, recursos y bibliotecas internos del JAR con la compilación de referencia y los 43 archivos de la web de producción. Todos coincidieron byte por byte.

Los parches completos sobre las revisiones Git de partida y los incrementales sobre la entrega `TaskFlow-JDBC.zip` reconstruyeron los mismos árboles de código.

### Persistencia y cierre de sesión

En una instalación de prueba con un volumen nuevo, Flyway aplicó V1 a V10. Desde Chromium se registró una cuenta, se inició sesión y se renovó su cookie. El propietario creó un proyecto y una tarea etiquetada y la compartió con una segunda cuenta verificada en Mailpit. Se cerró la API, se recreó el contenedor de PostgreSQL 17 conservando el volumen y se inició un proceso nuevo de Java con las mismas claves.

Al volver a entrar, el navegador renovó la sesión. La segunda cuenta conservó el permiso de edición, completó la tarea y figuró como autora del cambio en el historial. Al pulsar **Salir**, se comprobó la respuesta HTTP 204, la desaparición de la cookie y la respuesta 401 al intentar renovar la sesión sin ella. Las dos cuentas y el volumen de esta prueba se eliminaron al terminar.

La aplicación de desarrollo de la nube usa una base temporal independiente. Tras reiniciar la máquina se recuperó una copia verificada de V10 y se cotejaron las 17 tablas con una segunda restauración aislada. Se conservaron las cinco cuentas, dos tareas y una subtarea originales. El mantenimiento automático descartó ocho contadores de intentos de autenticación ya vencidos.

### Rendimiento del bloque E con k6

Se ejecutó el escenario de lectura de `ops/load/dashboard.js` en la red local de Compose con PostgreSQL 17, 10.000 tareas de una sola cuenta, 5 usuarios virtuales y 20 segundos por serie. Se utilizaron páginas por prioridad y vencimiento, búsqueda de texto, contadores y calendario.

| Serie | Solicitudes válidas | Mediana | p95 | p99 | Máximo |
| --- | ---: | ---: | ---: | ---: | ---: |
| Primer arranque | 423 de 423 | 69,11 ms | 282,19 ms | 2,06 s | 3,08 s |
| Segundo arranque | 431 de 431 | 70,15 ms | 324,04 ms | 1,28 s | 2,14 s |
| Nueva serie sobre la misma API del segundo arranque | 553 de 553 | 27,76 ms | 232,36 ms | 454,64 ms | 1,89 s |

Las tres series cumplieron los umbrales del proyecto, con cero errores HTTP, todas las respuestas válidas y p95 inferior a un segundo. Se observaron peticiones lentas, en especial durante el arranque. La segunda instancia compartió recursos con la fase final de una compilación. La diferencia entre series no permite atribuir la mejora a una causa concreta. Este ensayo excluye TLS, navegador, escrituras y proyectos compartidos entre muchas cuentas. Para estimar capacidad en producción se necesita una carga representativa de esos flujos.
