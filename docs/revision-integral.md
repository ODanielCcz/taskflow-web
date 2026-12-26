# Revisión de arquitectura y calidad de TaskFlow

23 de diciembre de 2026 · Backend `46b0cab` · Web `012acc9` · Cambios locales en ambos repositorios.

Para el estado posterior al bloque I consulta la [revisión del monorepo](architecture/revision-integral.md), con el análisis de Angular, PostgreSQL y los dos servicios.

Este informe describe el estado previo al bloque E y conserva sus métricas como referencia histórica. Para las migraciones V8 a V10, las funcionalidades añadidas y las pruebas actualizadas consulta [Bloque E](bloque-e.md). Para trabajar con ambas aplicaciones, usa [la guía del monorepo](../README.md). El código unificado incorpora los parches históricos. El [bloque F](bloque-f.md) retoma la recomendación sobre paginación, búsqueda e índices con mediciones de hasta un millón de tareas.

## Conclusión

El problema de mayor impacto era que un solo clic en Guardar producía varias escrituras. Un fallo en la planificación podía dejar una tarea a medias. También se podía sobrescribir una prioridad actualizada desde otro cliente. La creación y la edición ahora guardan todos los campos en una operación. La edición de la web incluye los valores originales para detectar conflictos.

Se mantienen Kotlin, Spring Boot, PostgreSQL, Flyway, Angular y Tailwind. Las interfaces que separan los casos de uso del almacenamiento permitieron retirar JPA e Hibernate ORM sin cambiar las tablas. La revisión cubrió código de aplicación, modelos, adaptadores, rutas, estilos, migraciones, pruebas y configuración de desarrollo y despliegue. El PDF y los capítulos del ZIP describen el punto de partida. La implementación actual sustituye su descripción de la persistencia mixta y del guardado en dos pasos.

## Hallazgos y cambios

| Impacto | Evidencia en la versión revisada | Intervención y comprobación |
| --- | --- | --- |
| Alto | La web creaba y planificaba por separado. Durante una edición, cambiar de filtro podía hacer desaparecer el destino de la operación. | `Desk` conserva el original y `TaskStore` usa una petición. `EditTaskService` comprueba y aplica los cambios en la misma transacción. `TaskApiTest` y `e2e/editor.spec.ts` cubren planes inválidos, filtros y conflictos. |
| Alto | Dos clientes podían guardar versiones incompatibles. Cambiar la prioridad enviaba de nuevo datos del plan que podían estar obsoletos. | El editor envía `expected`. Dos solicitudes basadas en la misma versión y con cambios diferentes producen un éxito y un 409. El tablero solo envía la prioridad. La web refresca la lista y conserva el borrador rechazado. |
| Alto | La autorización de perfiles dependía del controlador y el adaptador SQL tomaba decisiones de cuenta y devolvía errores HTTP. | `CurrentUser` es un puerto compartido. `UserService` comprueba el titular. `AccountService` coordina confirmación, revocación, códigos y auditoría. Los adaptadores web traducen los errores. Se prueba la autorización sin controlador. |
| Alto | Una renovación o una lectura de perfil tardía podía interferir con una sesión posterior. Los avisos para deshacer podían sobrevivir al cambio de usuario. | `Session` coordina la renovación entre pestañas. `AccountStore` y `TaskStore` comprueban la vigencia de la sesión y de la vista antes de aplicar respuestas. `UndoQueue` descarta los avisos al cambiar de cuenta. Hay pruebas de renovaciones concurrentes, lecturas tardías y avisos tras navegar. |
| Medio | La sesión devolvía la fecha de vencimiento en un formato dependiente de la base. Algunas rutas admitían desplazamientos fuera del límite de la API. | Se devuelven instantes ISO y se comparte la validación de página y tamaño. Se verifican las respuestas en PostgreSQL y se muestra la caducidad en Chromium. |
| Medio | El editor conservaba campos de otra tarea y el panel podía trasladar el texto de una subtarea a otra. Volver después de medianoche dejaba la vista Hoy desactualizada. | Formulario por tarea, borrador de subtarea ligado a la selección y reloj local reactivo. Las pruebas incluyen un cambio de fecha al 29 de febrero. |
| Medio | Un segundo clic al terminar la escritura podía repetir una creación mientras se recargaba la lista. Un fallo al consultar sesiones parecía una lista vacía. | Se mantiene el bloqueo de guardado hasta terminar la recarga. Cuenta permite reintentar las sesiones conservando el nombre en edición. |
| Mantenimiento | Había consultas, decisiones de uso y acceso al usuario en la misma clase. El frontend mezclaba estado de Angular con contratos de aplicación y componentes de ejemplo con tareas reales. | Se separaron consultas, comandos, adaptadores y componentes de muestra. ArchUnit y `checks/layers.test.mjs` comprueban la dirección de las dependencias. TypeScript y las plantillas se compilan en modo estricto. |

## Backend y JDBC

Los paquetes Kotlin se encuentran bajo `src/main/kotlin/com/danidev/taskflow`.

- **Tareas.** `task/domain/Task.kt` conserva estado, identidad y plan. `Plan.kt` normaliza categorías y etiquetas. `TaskText.kt` comparte validación entre tareas y subtareas. Los cambios pasan por los servicios de `task/application`.
- **Escritura.** `JdbcTaskRepository` filtra por propietario y por borrado lógico. El bloqueo de fila cubre lectura, comparación, cambio y escritura. Un guardado con un identificador ya ocupado por otra cuenta o en papelera no puede apropiarse de esa fila ni restaurarla. Solo el caso de uso de restauración revierte el borrado lógico.
- **Lectura.** `JdbcDashboard` aplica los filtros antes de paginar y devuelve resultados tipados. `JdbcPlanning` lee plan y subtareas en una transacción de solo lectura con una instantánea consistente. La conversión desde `text[]` se comparte con el repositorio de tareas.
- **Usuarios y sesiones.** `JdbcUserRepository` usa la restricción de correo único de PostgreSQL. El inicio de sesión lee versión y hash en la misma consulta. Spring Security verifica la contraseña y `JdbcSessions` comprueba la versión al abrir la sesión. Los códigos de recuperación y verificación se consumen dentro de la transacción y el correo se entrega después de confirmar.
- **Dependencias.** Se usa `spring-boot-starter-jdbc` con `JdbcTemplate`, SQL parametrizado y el gestor de transacciones de Spring. El JAR conserva Hibernate Validator para validar entradas. Se retiraron Spring Data JPA, Hibernate ORM, el gestor de entidades y la configuración JPA. El adaptador en memoria y la paginación en colecciones quedaron en las pruebas.

El coste de JDBC es mantener explícitamente las columnas, los mapeos y los límites de las transacciones. Flyway valida las migraciones aplicadas. La correspondencia entre el SQL y el modelo se verifica mediante pruebas de integración. Para modificar el esquema se debe añadir una migración y probarla con PostgreSQL.

## Frontend y diseño atómico

Dentro de `taskflow-web/src/app`, la primera división corresponde a funcionalidades. Los niveles de diseño atómico organizan la interfaz dentro de esas funcionalidades y de `shared`.

| Nivel | Ejemplos y límites |
| --- | --- |
| Átomos | `Brand`, `Skeleton` y `MenuButton` son controles o piezas visuales reutilizables. |
| Moléculas | `PasswordField`, `DatePicker`, `Row` y `TaskMenu` combinan controles. Emiten eventos y reciben datos. |
| Organismos | `Editor`, `Detail`, `TaskBoard`, `TaskCalendar` y `TaskStats` componen secciones independientes. |
| Plantillas | `Shell` y `Workspace` organizan navegación, cabecera y contenido. |
| Páginas | `Desk`, `AuthPage` y `AccountPage` conectan vistas con acciones y estado. Las rutas de `design` conservan la galería con datos de ejemplo. |

El estado de Angular vive en `state`, los tipos y puertos en `application` y las llamadas HTTP en `infrastructure`. La coordinación de sesión y la caché por perfil se comparten en `core`. Se reutilizan el campo de contraseña, la regla de longitud en puntos de código, el calendario, la navegación y las etiquetas de prioridad.

## Compatibilidad y puesta en marcha

1. Actualizar primero la API. Una API antigua puede ignorar `plan` al crear y carece de las nuevas rutas de edición. Los clientes anteriores conservan las rutas individuales.
2. Arrancar la web con su proxy hacia el puerto 8080. El inicio de sesión del navegador utiliza la cookie de renovación y guarda el token de acceso en memoria.
3. Probar la creación con un plan y una edición simultánea. Ante un 409 conviene conservar el borrador y volver a abrir la versión actual. El borrador abierto se guarda solo en memoria.

El [contrato de planificación](operations/modulos-9-14.md) incluye ejemplos. La [guía de propiedad y persistencia](architecture/modulos-7-8.md) explica el aislamiento por usuario. La guía `WEB.md` del repositorio web contiene los comandos del frontend.

## Evidencia de la revisión

| Comprobación en el entorno de desarrollo | Resultado |
| --- | --- |
| `bash gradlew check jacocoTestReport bootJar` con Java 21 y PostgreSQL 17 | 180 pruebas en 19 suites. Cero fallos, errores u omisiones. Pasaron ArchUnit, Detekt y ktlint. JaCoCo registró 98,94 % de líneas y 81,76 % de ramas. |
| Artefacto de Spring Boot | Se comprobó que el JAR incluye `spring-jdbc` y que no contiene Hibernate ORM, Spring Data JPA ni la API de persistencia de Jakarta. Se recuperaron los datos previos del entorno local y Flyway validó las siete migraciones sin aplicar cambios de esquema. |
| API real en el puerto 8080 | Registro 201, correo repetido 409, contraseña incorrecta 401, inicio de sesión 200, perfil 200 y renovación 200 con rotación de la cookie. La creación con plan devolvió 201. La edición devolvió 204 y la escritura obsoleta 409. Al eliminar la cuenta temporal, el acceso anterior devolvió 401. |
| Angular con Node 24 | Pasaron ESLint, el control de tipos de las pruebas de navegador, 86 comprobaciones de dependencias y 36 pruebas unitarias en 12 archivos. La compilación local produjo 332,67 kB iniciales, con 88,77 kB de transferencia estimada. |
| Chromium y Playwright | Pasaron 14 recorridos con el servidor de Angular optimizado. Uno ejercita registro, sesión, renovación, tareas, subtareas, papelera, perfil y cierre de sesión contra la API real. Los otros 13 cubren presentación, calendario, filtros, teclado, errores y dispositivos móviles con datos simulados o sin sesión. |
| Imágenes locales | Se construyeron las dos imágenes. Nginx sirvió las rutas de Angular con acceso directo. El documento principal pide revalidación y los archivos con huella de contenido se almacenan como inmutables. Las llamadas a `/api/` en el contenedor estático aislado dan 404. |
| HTTPS y correo local | Se probó el perfil `prod` en un proyecto Compose desechable con certificado local y Mailpit. La verificación y el restablecimiento devolvieron 204. Repetir el código devolvió 400. El acceso anterior quedó invalidado y el inicio con la nueva contraseña funcionó. Se borró la cuenta temporal. |
| Métricas | El estado de la base interna de Grafana fue `ok` y Prometheus devolvió `up{job="taskflow"} = 1` para la API de prueba. |

La prueba de navegador usa la configuración optimizada de Angular porque la primera carga de componentes e iconos en modo de desarrollo excedía el tiempo de espera. Para probar manualmente se mantiene el servidor de desarrollo. En redes con una autoridad de certificación privada, `taskflow-web/README.md` explica cómo proporcionar el certificado a Docker durante la instalación de npm.

El entorno en la nube de esta revisión conserva una base temporal mientras está activo el contenedor de desarrollo. Se comprobaron los dos servicios en la instancia actual. El borrador de configuración guarda los repositorios en las revisiones base, la instalación y las instrucciones de inicio. Para reproducir la versión JDBC en una copia nueva hay que aplicar los dos parches o usar los proyectos completos de la entrega.

### Prueba de carga

La prueba usa `compose.load.yaml`, `ops/load/fixture.sql` y `ops/load/dashboard.js`. El PostgreSQL de la prueba se crea por separado. Con 10.000 tareas, cinco usuarios virtuales y 20 segundos de k6, las 494 solicitudes cumplieron las comprobaciones de respuesta. El percentil 95 fue de 354,81 ms y el máximo de 2,11 s. El umbral del proyecto exige un percentil 95 inferior a un segundo y cero errores.

El plan de ejecución de las dos consultas de referencia utilizó los índices `tasks_active_priority` y `tasks_pending_schedule`. Las mediciones corresponden a esta máquina compartida y a datos sintéticos. Para comparar tecnologías hace falta medir las mismas operaciones en la misma máquina, con el mismo conjunto de datos y condiciones de carga equivalentes. Las consultas del tablero ya usaban JDBC en la versión de partida.

En este entorno Linux se ejecutaron los pasos de Compose y k6 directamente porque PowerShell no estaba disponible. El script de carga debe ser legible para el usuario del contenedor. La configuración de k6 excluye únicamente el nombre interno `api` del proxy para que el tráfico local permanezca en la red de Compose.

## Límites y siguientes decisiones

1. **Escrituras desde clientes externos.** El campo `expected` es opcional. Un cliente que lo omite acepta sustituir los valores actuales. Antes de incorporar edición colaborativa, evaluar una versión persistida y precondiciones HTTP para todos los clientes.
2. **Reintentos tras una interrupción.** El bloqueo del botón evita dobles envíos desde la interfaz. Si la red se corta después de confirmar una creación, sigue existiendo incertidumbre para el cliente. Para reintentos automáticos, incorporar una clave de idempotencia por cuenta.
3. **Consultas y escala.** La búsqueda de texto inspecciona título, descripción, categoría y etiquetas. Las páginas profundas usan desplazamiento. Si el volumen o la latencia crecen, medir planes de ejecución y comparar paginación por cursor e índices de búsqueda con una carga representativa.
4. **Sesiones y correo.** La revocación individual bloquea futuras renovaciones. El JWT emitido conserva su vigencia restante según el contrato actual. Los códigos se han probado con un buzón de pruebas. La entrega por un proveedor SMTP externo requiere validación en el entorno de despliegue.
5. **Datos antiguos.** Esta revisión conserva V1 a V7. Una instalación con tareas anteriores a V4 sigue necesitando una asignación verificada de propietario antes de imponer la restricción.
