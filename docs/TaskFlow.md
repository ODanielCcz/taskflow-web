# TaskFlow · Del primer caso de uso al monorepo

**Memoria del proyecto · Bloque H · 25 de diciembre de 2026**

TaskFlow nació como una aplicación pequeña para aprender arquitectura hexagonal. Hoy reúne en un monorepo el cliente Angular y dos aplicaciones Kotlin. Tareas publica eventos persistentes en RabbitMQ. Notificaciones gestiona el envío de recordatorios en otro proceso y consulta a la API para confirmar el permiso antes de cada intento. Cada servicio administra su propia base PostgreSQL.

Para trabajar con el código, empieza por [la guía de la raíz](../README.md), [observabilidad entre servicios](fase-4-1.md), [la separación de Notificaciones](fase-3.md) y [la arquitectura hexagonal](architecture/monolito-hexagonal.md). El [curso de 14 módulos](TaskFlow.pdf) conserva la primera versión. Las secciones históricas describen los pasos previos, incluidos los ensayos de rendimiento realizados en su momento.

## Índice

1. [Estado y decisiones](#1-estado-y-decisiones)
2. [Backend por módulos](#2-backend-por-módulos)
3. [Cómo evolucionó el código](#3-cómo-evolucionó-el-código)
4. [TaskFlow Web](#4-taskflow-web)
5. [Bloque C](#5-bloque-c)
6. [Bloque D](#6-bloque-d)
7. [Arranque y diagnóstico](#7-arranque-y-diagnóstico)
8. [Pruebas y rendimiento](#8-pruebas-y-rendimiento)
9. [Git, documentación y publicación](#9-git-documentación-y-publicación)
10. [Bloque E](#10-bloque-e)
11. [Rendimiento, colaboración y próximos pasos](#11-rendimiento-colaboración-y-próximos-pasos)

## 1. Estado y decisiones

| Componente | Revisión de partida | Ubicación actual |
| --- | --- | --- |
| API | `46b0cab` y cambios locales de JDBC y del bloque E | [backend/taskflow-api](../backend/taskflow-api/README.md) |
| Notificaciones | Módulo de avisos de la fase 2, integrado en `3e08a1c` | [backend/taskflow-notifications](../backend/taskflow-notifications/README.md) |
| Web | `012acc9` y cambios locales de Angular modular y del bloque E | [frontend/taskflow-web](../frontend/taskflow-web/README.md) |

### Cómo empezar

1. Abre la raíz del monorepo. Si tienes una instalación anterior, sigue [la actualización desde V12](fase-3.md#actualizar-desde-v12) antes de ejecutar los comandos siguientes.
2. Instala las dependencias con `npm run setup` y ejecuta `npm start`. El [inicio rápido](../README.md) explica los requisitos.
3. Para probar las funciones del [bloque E](#10-bloque-e), usa dos cuentas locales y el buzón de Mailpit. Las invitaciones están dentro de la aplicación.

### Cómo decidimos trabajar

- Elegimos Kotlin para el backend y Gradle con Kotlin DSL para configurar la compilación. Spring Boot proporciona el entorno de ejecución.
- Primero construimos el dominio sin depender de Spring. Añadimos persistencia, seguridad y HTTP conforme surgieron necesidades concretas.
- Al principio se escribía el código paso a paso y se revisaba cada prueba. Después agrupamos el trabajo en módulos completos, con pruebas automatizadas y teoría al cierre.
- En la web elegimos Angular, TypeScript y Tailwind CSS. El diseño atómico organiza componentes. Las reglas de negocio y la autorización pertenecen al backend.
- El monorepo unifica el arranque, las pruebas y las guías. Cada aplicación conserva su compilación y sus dependencias.
- Para explorar el backend usamos CodeGraph y Codebase Memory. Sus índices son herramientas locales de desarrollo. No se necesitan para ejecutar la aplicación.

## 2. Backend por módulos

Los números de pruebas son hitos históricos de las lecciones. La cifra vigente está en la sección 8.

| Módulo | Qué construimos | Qué aprendimos |
|---|---|---|
| 1. Dominio | Task, TaskStatus, validación, comportamiento, identidad y excepciones | Una entidad protege sus invariantes. Su identidad permanece aunque cambie de estado. Cerramos con 34 pruebas. |
| 2. Aplicación | CreateTaskCommand, CreateTaskUseCase, CreateTaskService, TaskRepository, adaptador en memoria y TaskSnapshot | La aplicación coordina al dominio y sus puertos. Los dobles permiten probar sin base de datos. Llegamos a 54 pruebas. |
| 3. Consulta individual | FindTaskByIdQuery, TaskResult, FindTaskByIdUseCase y servicio | La consulta devuelve una representación y distingue una tarea inexistente de un fallo de infraestructura. |
| 4. Listado | ListTasksQuery, ListTasksUseCase, ListTasksService, TaskReader y TaskWriter | Separamos lectura y escritura por las necesidades de cada consumidor. Probamos colecciones vacías, múltiples tareas y propagación de errores. |

Después de estas lecciones reorganizamos la numeración en módulos de entrega. Por eso aparecen dos módulos 2 en la conversación.

| Entrega | Resultado |
|---|---|
| 2. Gestión de tareas | Completamos las operaciones de edición, cambio de estado y eliminación. El conjunto llegó a 90 pruebas. |
| 3. Spring Boot y REST | Controladores, DTO, validaciones, traducción de errores y comprobaciones HTTP. 98 pruebas. |
| 4. PostgreSQL | En la primera versión usamos JPA, Hibernate y Flyway. Los adaptadores actuales usan Spring JDBC y se prueban con PostgreSQL real. |
| 5. Usuarios | Registro, identidad, correo, contraseña protegida, consulta y edición de perfil. 119 pruebas. |
| 6. Autenticación | Refactorización, Spring Security, inicio de sesión, JWT, renovación, revocación y revisión de seguridad. 142 pruebas al cierre de esa etapa. |
| 7. Propiedad | Cada tarea pertenece a una cuenta. V8 incorporó miembros con permisos en los proyectos compartidos. |
| 8. Arquitectura | Revisamos dependencias, límites de los adaptadores y separación entre autorización e identidad. |
| 9. Planificación | Prioridad, vencimiento, categoría, etiquetas, subtareas, filtros, papelera, restauración y estadísticas. |
| 10 y 11. Cuenta y seguridad | Verificación de correo, recuperación, cambio de contraseña, gestión de sesiones, permisos, auditoría y límites de solicitudes. |
| 12 a 14. Operación y calidad | Docker, proxy HTTPS, métricas, observabilidad, automatización, empaquetado y procedimientos de despliegue. La instalación pública sigue pendiente. |

### Dónde vive cada responsabilidad

Las rutas de Kotlin de esta sección parten de `backend/taskflow-api`. El paquete base está en `src/main/kotlin/com/danidev/taskflow`. Consulta [el recorrido de una petición](architecture/monolito-hexagonal.md) para seguir el código actual.

```text
task/
  domain/                                 Entidad, estados y excepciones
  application/                            Casos de uso y contratos de consulta
    port/input/                           Operaciones ofrecidas
    port/output/                          Dependencias solicitadas por la aplicación
  infrastructure/
    adapter/input/rest/                   HTTP y validación del transporte
    adapter/output/persistence/           Adaptadores de Spring JDBC
  api/                                    Consultas, recibos y eventos de tareas
delivery/                                 Autorizaciones y recibos de los recordatorios
  application/                            Consultar permisos y registrar resultados
  infrastructure/adapter/                 HTTP privado y acceso a task.api y user.api
user/                                     Usuarios y preferencias de cuenta
shared/                                   Identidad actual, reloj y validaciones comunes
auth/                                     Autenticación, sesiones y seguridad
infrastructure/                           Configuración de OpenAPI
```

En `backend/taskflow-notifications`, el paquete `notification` contiene la programación de avisos, la entrega y los recibos. Sus adaptadores se conectan a RabbitMQ, PostgreSQL, la API interna y SMTP. La [guía de Notificaciones](../backend/taskflow-notifications/README.md) relaciona casos de uso y clases.

En cada proyecto los scripts de base de datos residen en `src/main/resources/db/migration`. Las pruebas se organizan en `src/test/kotlin`. La configuración en Spring enlaza las implementaciones con los contratos.

### Persistencia después de la revisión

- **Spring JDBC** ofrece `JdbcTemplate` para parametrizar las consultas SQL. Los adaptadores reconstruyen el dominio a partir de las filas. `JdbcTaskRepository` guarda tareas, `JdbcDashboard` resuelve las consultas agregadas y `JdbcPlanning` gestiona detalles, subtareas y restauraciones.
- **Puertos y transacciones.** Mantener los contratos de aplicación permitió retirar JPA y Hibernate ORM. La creación incluye el plan en una sola transacción. La edición de la web envía el estado original y `expectedVersion` para detectar modificaciones concurrentes.
- **Flyway** registra las migraciones ejecutadas. Para cambiar un esquema ya aplicado se añade una nueva versión.
- **Las transacciones** agrupan operaciones que deben confirmarse juntas. Al abrir una sesión, por ejemplo, se comprueba la versión de credenciales bajo bloqueo antes de guardar la sesión.

| Migración | Cambio |
|---|---|
| V1 | Tabla de tareas y ordenación inicial |
| V2 | Usuarios |
| V3 | Sesiones y registro de renovación |
| V4 | Propietario obligatorio e índices por usuario |
| V5 | Planificación, papelera y subtareas |
| V6 | Seguridad de cuenta, roles, códigos, auditoría y límites |
| V7 | Índices parciales para prioridad y vencimientos pendientes |
| V8 | Proyectos, invitaciones, miembros, etiquetas con color y registro de actividad |
| V9 | Preferencias de cuenta, zona horaria, vista inicial, semana, tema y canales |
| V10 | Versiones, recurrencia, creación idempotente y recordatorios privados |
| V11 | Eventos de tareas y actualización segura de avisos al mover una fecha |
| V12 | Bandeja de entrada y entregas de correo dentro de la antigua API |
| V13 | Identidad de entrega y cierre de recibos de la API |
| V14 | Validación del traslado y archivo de las dos tablas de V12 en `taskflow_v12` |
| V15 | Al mover un aviso a una hora repetida, usar la primera aparición tanto en la tarea como en el evento |
| V16 | Contexto de la petición guardado junto al evento de salida de Tareas |
| V17 | Texto de búsqueda calculado, extensión `pg_trgm` e índices del tablero |
| V18 | Avisos de cambios por destinatario al confirmar las transacciones de la API |
| V19 | Índice parcial de las tareas activas con proyecto y etiquetas para las consultas compartidas |

La base de Notificaciones tiene su propio historial Flyway. V1 crea la entrada, las entregas y la salida de recibos. V2 importa el estado de V12 si existe una copia verificada. V3 conserva el contexto de la entrega para el trabajador y los recibos. V4 registra la hora de aceptación SMTP y la última decisión de aplazamiento. Consulta [el procedimiento de actualización](fase-3.md#actualizar-desde-v12).

V4 se preparó teniendo en cuenta que las tareas previas necesitarían propietario. La base de desarrollo estaba vacía de tareas en esa etapa. V7 se verificó con un usuario y una tarea antes y después.

Para comprobar la transición se restauró una base V7 en PostgreSQL aislado. Se cotejaron todas las filas y se aplicaron V8 a V10. Las cinco cuentas de prueba conservaron sus datos. Las dos tareas siguieron sin proyecto. Se mantuvieron las subtareas, y una prueba con etiquetas anteriores comprobó que `APP` y `app` seguían siendo nombres distintos.

Para la fase 2, se verificaron las filas de las 17 tablas de V10 antes y después de migrar a V12 en una copia restaurada, en un segundo arranque y en el entorno de desarrollo. Se añadieron las tres tablas descritas en [los contratos de recordatorios](architecture/contratos-recordatorios.md).

### Cómo se envía ahora un aviso

Al programar un aviso, Tareas guarda el recordatorio y el evento en la misma transacción. El publicador espera la confirmación de RabbitMQ. Notificaciones registra el evento en su base y confirma al intermediario que lo procesó. El identificador estable permite reconocer una publicación repetida. Los detalles están en [Eventos de tareas](architecture/eventos-rabbitmq.md).

A la hora indicada, Notificaciones pide autorización a la [API interna](architecture/api-interna-recordatorios.md). Tareas comprueba la fecha y el acceso. Usuarios valida la cuenta y su preferencia de correo. Solo una autorización vigente proporciona la dirección y el título. Después del intento SMTP, Notificaciones registra el resultado y guarda el recibo pendiente en una transacción local. Si el recibo se retrasa, puede volver a comunicarlo sin repetir el envío. El [manual de operación](operations/notificaciones-smtp.md) explica cómo revisar un resultado incierto.

## 3. Cómo evolucionó el código

Los siguientes fragmentos ilustran las refactorizaciones. Son ejemplos reducidos para explicar el cambio. El curso y el monorepo contienen los archivos completos.

### De un contenedor de datos a una entidad

Al principio resultaba natural representar una tarea con propiedades mutables.

```kotlin
data class Task(val id: UUID, var title: String, var status: TaskStatus)
```

El inconveniente aparece cuando cualquier consumidor puede asignar un título inválido o cambiar el estado sin ejecutar las reglas. Pasamos a una clase con propiedades de escritura restringida y métodos de comportamiento.

```kotlin
class Task(val id: UUID, initialTitle: String) {
    var title: String = initialTitle
        private set

    init { validateTitle(initialTitle) }

    fun rename(value: String) {
        validateTitle(value)
        title = value
    }

    private fun validateTitle(value: String) {
        require(value.isNotBlank() && value.length <= 150)
    }

    override fun equals(other: Any?) = other is Task && id == other.id
    override fun hashCode() = id.hashCode()
}
```

En la implementación final se utilizan excepciones de dominio específicas, una constante para el límite, comprobaciones de texto y otras propiedades. Probamos los extremos del título, los casos inválidos, las transiciones y la identidad dentro de un HashSet. Si renombrar una tarea cambiara su hash, la colección podría dejar de encontrarla.

### Del repositorio general a puertos específicos

```kotlin
interface TaskWriter {
    fun save(task: Task)
}

interface TaskReader {
    fun findById(id: UUID): Task?
}
```

El ejemplo omite el propietario para mostrar el primer paso. Más adelante, la aplicación incorporó la identidad autenticada. Un servicio de creación recibe las dependencias necesarias por constructor. Una consulta utiliza el contrato de lectura. Cambiar de la memoria a PostgreSQL se resuelve en los adaptadores y la configuración.

**Command y Query.** Crear o completar modifica el sistema. Buscar y listar leen información. Separarlos permite diseñar respuestas de lectura como TaskResult sin exponer directamente la entidad.

### De guardar referencias a reconstruir entidades

El repositorio inicial en memoria podía devolver el mismo objeto que se había guardado. Si el consumidor cambiaba ese objeto, el cambio aparecía en el repositorio incluso sin guardar de nuevo.

La solución fue guardar un TaskSnapshot y reconstruir una instancia al leer. La reconstrucción conserva la identidad y el estado históricos. La creación normal establece los valores iniciales de una tarea nueva.

### El ciclo de pruebas que seguimos

1. **RED.** Escribir una prueba que exprese un comportamiento ausente y comprobar el motivo del fallo.
2. **GREEN.** Implementar el comportamiento mínimo que satisface el contrato.
3. **REFACTOR.** Mejorar nombres, extraer fixtures y reducir duplicación con las pruebas en verde.

Usamos fixtures para construir objetos válidos por defecto, un repositorio que falla para probar propagación de errores y un adaptador en memoria para comprobar colaboración entre clases. Después añadimos PostgreSQL real con Testcontainers y recorridos HTTP completos.

### De guardar por partes a guardar el plan completo

La web enviaba la tarea y luego su planificación. Una desconexión entre ambas solicitudes podía dejar una tarea sin vencimiento ni prioridad. Ahora `POST /api/tasks` puede incluir `plan`. Un UUID en `Idempotency-Key` identifica el intento. Si se pierde la respuesta y el cliente repite la creación con el mismo contenido y la misma clave, recibe el identificador original. Si cambia el contenido con esa clave, recibe 409.

Para editar, `EditTaskService` recibe el borrador y sus precondiciones. El adaptador comprueba quién puede escribir, bloquea la tarea y aplica el cambio con la versión esperada. Dos personas pueden leer la misma tarea sin que la segunda sobrescriba silenciosamente la primera edición.

## 4. TaskFlow Web

Las rutas de esta sección parten de `frontend/taskflow-web`. Consulta [los límites de cada funcionalidad](../frontend/taskflow-web/ARQUITECTURA.md).

### Identidad visual

Comparamos varias propuestas, incluida una combinación de las alternativas A, D y E. La referencia elegida utiliza fondo oscuro, verde menta, texto claro, geometría lineal y una ilustración de tareas apiladas. La pantalla de acceso presenta marca y formulario. El dashboard combina navegación lateral, lista central y detalle de la tarea.

Se revisaron los desbordamientos de página, la adaptación a pantallas estrechas, las transiciones, los menús contextuales y el uso mediante teclado. El desplazamiento debe quedar en la zona de contenido cuando realmente haga falta.

### Estructura y entregas

```text
src/app/
  app.config.ts
  app.routes.ts
  core/                 sesión, preferencias, avisos, borradores y caché
    http/               cliente común y traducción de errores de acceso
    state/              LatestQuery y MutationState
  shared/
    ui/                 atoms, molecules, organisms y templates
  features/
    auth/               acceso y recuperación
    account/            perfil, dispositivos y preferencias
    tasks/              escritorio, planificación y subtareas
      domain/           Task, Draft y reglas de asignación
      application/      CreateTask y contratos de lectura y escritura
      infrastructure/   HttpTasks
      state/            TaskStore, TaskList, TaskSearch y TaskSelection
      presentation/     controles específicos y páginas
      providers.ts
    projects/           catálogo y edición de proyectos
    labels/             catálogo y edición de etiquetas
    collaboration/      invitaciones, roles y miembros
    activity/           eventos y paginación
    reminders/          bandeja y programación de avisos
    design/             galería con ejemplos aislados
```

| Etapa | Entregable |
|---|---|
| 1 y 2 | Entorno Angular y componentes de diseño atómico. Vistas de diseño con ejemplos. |
| 3 | Flujo de creación y edición desde el editor hasta el adaptador HTTP. |
| 4 y 5 | Formularios, sesión, interceptor y protección de rutas. |
| 6 y 7 | Crear, editar, completar, eliminar, restaurar, gestionar subtareas y buscar. |
| 8 a 10 | Estadísticas, tablero por prioridad con arrastre y calendario. |
| 11 | Cuenta, perfil y sesiones. |
| 12 y 13 | Pruebas, revisión de capas, compilación y empaquetado. |

### Interacciones añadidas durante el refinamiento

- Menú contextual de tareas, menú de cuenta, tema claro y oscuro y navegación con teclado.
- Paleta de comandos con Ctrl+K, acciones rápidas y búsqueda de tareas.
- Notificaciones con opción de deshacer al mover una tarea a la papelera.
- Estados vacíos específicos para una vista sin datos y una búsqueda sin resultados.
- Skeleton loaders durante las consultas y menú lateral expandible con contadores.
- Selector de fechas con navegación por teclado, hoy, mañana y opción de eliminar la fecha.
- Comprobaciones de acceso en móvil y escritorio para evitar desplazamiento innecesario.

### Arquitectura Angular por funcionalidad

Angular carga las páginas de una sola aplicación mediante `loadComponent`. Los contratos de aplicación y las reglas del dominio se pueden probar sin iniciar Angular. Los adaptadores HTTP conectan cada área con Spring. Cada página registra el estado de su vista y los contratos que necesita. La sesión, los avisos y las preferencias permanecen en `core`.

| Si vas a cambiar… | Empieza por… |
| --- | --- |
| Guardado y reintentos | `features/tasks/application/create-task.ts` y `TaskWriter`. |
| Permisos al asignar un proyecto | `features/tasks/domain/assignment.ts`. La API confirma la autorización. |
| Búsqueda con Ctrl K | `TaskSearch`. La paleta cancela su petición sin cancelar la del listado. |
| Paginación o detalle | `TaskList` y `TaskSelection`. `TaskStore` coordina los efectos de una escritura y los cambios de acceso. |
| Filtros comunes | `TaskCatalog`, que compone `ProjectCatalog` y `LabelCatalog`. |
| Invitaciones, miembros o historial | `SharingStore` en Colaboración y `ActivityStore` en Historial. El contrato `ActivityReader` tiene una sola operación. |
| Recordatorios | `features/reminders`, con estado y adaptador propios. |

El antiguo contrato `Organization` reunía quince operaciones. El escritorio y el historial ahora cargan los catálogos de lectura que requieren. Los editores de proyectos y etiquetas incorporan sus propios escritores. La prueba `src/app/feature-scope.spec.ts` comprueba la separación al inyectar dependencias, y `checks/lazy-routes.mjs` analiza el JavaScript generado.

Las decisiones, las fuentes y la comparación de tamaño están en [Arquitectura Angular](../frontend/taskflow-web/ARQUITECTURA.md). Se conservan Signals para el estado local y RxJS para las peticiones HTTP. La distribución actual permite desplegar y verificar toda la web con el mismo proyecto de Angular.

### Cómo se compone la interfaz del bloque E

`Desk` reúne el estado y conecta las acciones. `ScopeFilters` combina proyecto y etiqueta. `TaskListItem` compone `Row`, `TaskMenu` y `MoveDate`. El tablero y la lista reutilizan `TaskLabels`. El editor usa `ProjectSelect` para limitar las asignaciones y `ModalDialog` devuelve el foco al cerrar formularios y avisos. Los servicios de estado aíslan el transporte HTTP y descartan respuestas tardías de otra sesión.

## 5. Bloque C

### Sesión persistente

Antes, recargar la página eliminaba el acceso de la aplicación. Ahora el inicio de sesión web devuelve el token de acceso al cliente y entrega el token de renovación en una cookie con HttpOnly, Secure y SameSite=Strict.

1. Angular envía `X-TaskFlow-Web: 1` en las operaciones de sesión web.
2. El token de acceso permanece en memoria. Un marcador aleatorio en almacenamiento local coordina las pestañas.
3. Al abrir una ruta protegida, el cliente intenta restaurar la sesión existente.
4. La renovación rota la cookie. Web Locks coordina la operación cuando el navegador lo admite.
5. Al salir, el cliente borra su estado, comunica el cambio a otras pestañas y solicita la revocación en el servidor.

Los clientes JSON que omiten el encabezado web conservan el contrato de renovación mediante el cuerpo. La API de tareas usa Bearer. Las credenciales reales y las claves de firma se mantienen fuera de este documento.

### Del listado completo a consultas paginadas

Angular pide 30 tareas por página. `hasMore` indica si hay otro lote y `nextCursor` permite continuar en la posición de la última tarea mostrada. La primera vista descarga hasta 30 filas, incluso si la cuenta tiene miles. Los contadores y el calendario tienen solicitudes independientes. Mientras la vista siga abierta, los cambios de filtro aprovechan los totales visibles durante un máximo de 15 segundos desde la consulta original. Cambiar de día dentro del mismo mes requiere solo la página. Cambiar de prioridad recalcula el calendario, y cambiar de proyecto o etiqueta renueva también los contadores. Una sincronización de tareas o de permisos vuelve a pedir los datos.

| Consulta | Finalidad |
|---|---|
| `GET /api/tasks/page?page=0&size=30&priority=HIGH` | Primera página por prioridad |
| `GET /api/tasks/page?cursor={nextCursor}&size=30&priority=HIGH` | Continuar con el valor recibido en la página anterior |
| `GET /api/tasks/page?q=informe&size=30` | Buscar coincidencias |
| `GET /api/tasks/page?trash=true` | Consultar la papelera |
| `GET /api/tasks/counters?day=2026-12-18` | Totales por usuario, fecha y prioridad |
| `GET /api/tasks/month?day=2026-12-18` | Cantidad de tareas por fecha del mes |

El caso de uso `Dashboard` obtiene la identidad de `CurrentUser`. `DashboardReader` define las consultas y `JdbcDashboard` las ejecuta. `TaskCursors` permite verificar que la posición corresponde a la cuenta y a los filtros actuales. La base de datos comprueba los permisos en cada lectura. El cliente espera 250 ms al escribir una búsqueda. Ctrl+K puede encontrar una tarea que todavía no está en la lista descargada.

La caché de Angular mantiene hasta 48 entradas por perfil durante 15 segundos. Una respuesta que contenga tareas compartidas solo se utiliza para las peticiones simultáneas. El detalle y los listados de tareas personales sin proyecto pueden reutilizarse entre visitas. La API vuelve a comprobar la membresía con la identidad de cada petición. El [historial](architecture/revision-integral.md) continúa con el identificador de texto `nextBeforeId` de la última respuesta como parámetro `beforeId`. Si una API anterior omite ese valor, la aplicación continúa por número de página.

## 6. Bloque D

### Qué se corrigió en seguridad

| Hallazgo del informe inicial | Solución incorporada |
|---|---|
| Confirmaciones de contraseña sin límite | Diez solicitudes por minuto y por cuenta, incluidas las válidas. Cambio de nombre, cambio de contraseña y borrado comparten el límite. Se auditan denegaciones y bloqueos. |
| Una verificación antigua podía abrir una sesión tras cambiar la contraseña | Se conserva la versión de credenciales y se vuelve a comprobar con bloqueo de fila al crear la sesión. |
| Faltaba atribuir eventos de renovación y acceso | Registro de reutilización con el usuario afectado y asociación del usuario al login cuando se conoce. |
| Texto con carácter nulo llegaba a PostgreSQL | Validación de campos de tarea y filtros para responder con un error del cliente. |
| Errores de cuenta vacíos o con mensajes ajenos | Tratamiento de ProblemDetail y mensajes de cuenta para las operaciones revisadas. |

Se añadieron regresiones en FeaturesTest. El informe histórico describe los cinco casos concretos. Su corrección no equivale a una auditoría exhaustiva de todo el sistema.

### Infraestructura y automatización

```text
Navegador
  └── HTTPS localhost:8443 · Nginx de entrada
        ├── / y rutas de la SPA → Nginx web → Angular
        ├── /api/               → Spring Boot → PostgreSQL
        │                                     → Mailpit en desarrollo
        └── /actuator/health    → disponibilidad de la API

Prometheus obtiene métricas de Spring Boot → Grafana
DBeaver accede a PostgreSQL mediante 127.0.0.1:55433 en la pila HTTPS
```

El Dockerfile web compila Angular en una etapa Node y sirve los archivos con Nginx. El proxy de entrada mantiene el mismo origen para web y API. Los recursos versionados admiten caché larga y el documento de entrada se revalida.

La primera compilación reveló un error de sintaxis en una expresión de Nginx. Se corrigió y se incorporó `nginx -t` durante la construcción. Después GitHub Actions intentó consultar la aplicación demasiado pronto. La verificación actual espera a que la ruta devuelva el documento de Angular y muestra registros si no lo consigue.

El backend incorpora comprobaciones ArchUnit, análisis estático, cobertura, empaquetado, pruebas de servicios y una prueba de carga. El frontend comprueba dependencias atómicas, lint, pruebas, compilación, Docker y recorridos de navegador con API simulada. El recorrido que crea una cuenta real se ejecutó localmente con una base aislada.

### Documentación de la API

Con Spring Boot iniciado en el perfil local y puerto 8080, consulta [Swagger UI](http://localhost:8080/swagger-ui/index.html) o [OpenAPI JSON](http://localhost:8080/v3/api-docs). Se documentaron el esquema Bearer, los filtros individuales y las modalidades de sesión. El perfil de producción de Docker mantiene estas rutas desactivadas.

Se verificó el documento OpenAPI local del bloque E. Incluye las rutas de organización, los parámetros de proyecto y etiqueta, la planificación y la cabecera `Idempotency-Key`. La actividad de producto permanece separada de la auditoría de seguridad.

## 7. Arranque y diagnóstico

### Desarrollo local

Usa JDK 21, Node 24 y Docker con Compose v2. Ejecuta los comandos desde la raíz. Con Windows puedes invocar `npm.cmd`.

```bash
npm run setup
npm start
```

| Servicio de desarrollo | Dirección local |
| --- | --- |
| Web con recarga automática | `http://127.0.0.1:4200/login` |
| Estado de la API | `http://127.0.0.1:8080/actuator/health` |
| Estado de Notificaciones | `http://127.0.0.1:8081/actuator/health` |
| PostgreSQL 17 de API y Notificaciones | `127.0.0.1:55432` y `127.0.0.1:55436` |
| RabbitMQ | `127.0.0.1:5672` |
| SMTP y buzón de Mailpit | `127.0.0.1:1025` y `http://127.0.0.1:8025` |

Pulsa Ctrl+C y luego ejecuta `npm stop`. Los dos PostgreSQL y RabbitMQ conservan sus volúmenes. Resguarda `.local/dev.env` y revisa [la migración](fase-3.md#actualizar-desde-v12) antes de actualizar una instalación anterior.

### Aplicación completa por HTTPS

Desde la raíz, ejecuta `./infrastructure/ops/Start-TaskFlow.ps1` con PowerShell 7.2 o posterior. Abre `https://localhost:8443/login`. La [guía de operación](operations/modulos-9-14.md) describe la configuración local y el apagado. Este entorno usa sus propias claves, certificado y volúmenes. Si mantienes también desarrollo, elige otro puerto para uno de los buzones.

### Ejemplo de registro y acceso por PowerShell

Ejemplo opcional para una base de pruebas. El registro crea un usuario. Usa un correo distinto si ya existe. En las primeras pruebas se recibió HTTP 400 porque la contraseña tenía menos de 15 caracteres. El intervalo admitido es de 15 a 128.

```powershell
$base = 'https://localhost:8443/api'
$email = "demo-$([guid]::NewGuid())@example.com"
$password = [guid]::NewGuid().ToString()
$registro = @{ name = 'Daniel'; email = $email; password = $password } | ConvertTo-Json
$acceso = @{ email = $email; password = $password } | ConvertTo-Json
$opciones = @{ Method = 'Post'; ContentType = 'application/json'; SkipCertificateCheck = $true }

Invoke-RestMethod @opciones -Uri "$base/auth/register" -Body $registro
$sesion = Invoke-RestMethod @opciones -Uri "$base/auth/login" -Body $acceso
$cabeceras = @{ Authorization = "Bearer $($sesion.accessToken)" }
$fecha = Get-Date -Format yyyy-MM-dd
Invoke-RestMethod -Uri "$base/tasks/counters?day=$fecha" -Headers $cabeceras -SkipCertificateCheck
$salida = @{ refreshToken = $sesion.refreshToken } | ConvertTo-Json
Invoke-RestMethod @opciones -Uri "$base/auth/logout" -Body $salida
```

Este ejemplo usa el contrato JSON. La aplicación Angular gestiona su propia cookie. La omisión de la comprobación del certificado se limita al entorno local de este ejemplo.

### Problemas que encontramos

| Síntoma | Qué comprobar |
|---|---|
| 502 Bad Gateway | Nginx puede estar listo mientras Spring sigue iniciándose. Consulta el estado y los registros de API, web y proxy. Si persiste, revisa la conexión de la base y la resolución de los contenedores. |
| 401 al consultar tareas | Comprueba la sesión o el Bearer. Una petición anónima a una ruta protegida debe ser rechazada. |
| 400 al registrarte | Revisa longitud de contraseña, correo y formato del JSON. |
| Recarga que devuelve al login | Comprueba que el backend contiene el bloque C y que se utiliza el mismo host. Una sesión anterior al cambio puede necesitar un nuevo login. |
| No llegan correos de prueba | Revisa Mailpit. Tras una pausa se encontró detenido y se volvió a iniciar. |
| DBeaver no conecta | Para API y Notificaciones los puertos son 55432 y 55436 en desarrollo o 55433 y 55435 en HTTPS. Revisa el usuario de cada base y los puertos configurados en Compose. |
| Desplazamiento accidental | Reproduce la vista en escritorio y móvil, comprueba el ancho del documento y distingue desplazamiento interno de desbordamiento de toda la página. |

```powershell
docker logs taskflow-stack-api-1 --tail 60
docker logs taskflow-stack-proxy-1 --tail 30
docker logs taskflow-stack-web-1 --tail 30
docker exec taskflow-stack-web-1 nginx -t
docker start taskflow-stack-mail-1
```

## 8. Pruebas y rendimiento

### Observabilidad entre servicios

El [bloque 4.1](fase-4-1.md) incorpora trazas y registros de operación con OpenTelemetry. La API crea el contexto de la solicitud. V16 en Tareas y V3 en Notificaciones conservan el identificador técnico a través de los cambios de trabajador, incluida la entrega diferida. La autorización de envíos sigue comprobando la clave de servicio. El esquema JSON de eventos mantiene la versión 1.

El [bloque 4.3](fase-4-3.md) exige HTTPS hacia la API y AMQPS en la pila, con dos cuentas de RabbitMQ de permisos distintos. Permite rotar la clave interna mientras Notificaciones sigue usando la anterior. Los procesos que se ejecutan con `npm start` conservan la configuración de desarrollo.

Prometheus observa ocho objetivos y evalúa once [alertas de diagnóstico](operations/metricas-alertas.md) y ocho [de disponibilidad y puntualidad](operations/objetivos-servicio.md). Grafana permite pasar de un registro de Loki a una traza de Tempo y volver a los registros del servicio. La [guía de diagnóstico](operations/telemetria.md) muestra cómo localizar un envío y cómo distinguir un problema de telemetría de un problema de entrega.

El [bloque 4.5](fase-4-5.md) prueba la negociación de STARTTLS y la autenticación en las dos aplicaciones. El [comprobador de SMTP](operations/proveedor-smtp.md) verifica la sesión sin entregar mensajes. La pila HTTPS usa un buzón de laboratorio con credenciales propias.

El [bloque 4.6](fase-4-6.md) introdujo la reversión coordinada de la API y Notificaciones. El [bloque 5.1](fase-5-1.md) incorpora Angular. Mientras Nginx mantiene el acceso cerrado, se comprueban las tres imágenes, el consumidor, la API por HTTPS, la página de acceso, el JavaScript, los estilos y los recursos de la PWA. La [guía de operación](operations/despliegue-reversion.md) explica cómo recuperar una versión compatible y cómo resolver una interrupción.

### Verificación del monorepo

Usa `npm run check:ops` para validar las configuraciones, los paneles y las reglas. Con la pila HTTPS local activa, `./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace -CheckSlo` comprueba en Grafana el recorrido completo de un recordatorio enviado a Mailpit.

La [bitácora de fase 3](fase-3.md#verificación) recoge las pruebas del contrato HTTP, la migración desde V12, la recuperación ante fallos, el navegador, las dos JVM y el ensayo de carga con varios consumidores. Los resultados previos se conservan en [fase 2](fase-2.md#verificación) y [fase 1](fase-1.md#comprobaciones-de-la-integración).

En una copia nueva usa `npm run setup` y `npm test`. La suite levanta ambos servicios, dos bases temporales, RabbitMQ y Mailpit, abre Chromium y libera los recursos que creó al terminar.

### Medición histórica de la migración de Angular

Se repitió el recorrido de Inicio de sesión a Hoy, editor, detalle, calendario, tablero y estadísticas. Al llegar a Hoy se pasó de 721.824 a 725.784 bytes de JavaScript. Con gzip de nivel 6, la estimación subió de 185.656 a 187.179 bytes y se solicitaron dos archivos adicionales. El código de colaboración y los adaptadores de escritura de catálogos se cargan al visitar sus editores.

En Chromium, el primer pase detectó diferencias de rasterización en dos capturas de escritorio. Al desactivar la rasterización parcial y la aceleración gráfica y fijar la fecha y los datos, coincidieron los píxeles de las 36 parejas de capturas. Esta comparación no sustituye las pruebas en dispositivos físicos.

### Persistencia y cierre de sesión

En una instalación de prueba con un volumen nuevo, Flyway aplicó V1 a V10. Desde Chromium se registró una cuenta, se inició sesión y se renovó su cookie. El propietario creó un proyecto y una tarea etiquetada y la compartió con una segunda cuenta verificada en Mailpit. Se cerró la API, se recreó el contenedor de PostgreSQL 17 conservando el volumen y se inició un proceso nuevo de Java con las mismas claves.

Al volver a entrar, el navegador renovó la sesión. La segunda cuenta conservó el permiso de edición, completó la tarea y figuró como autora del cambio en el historial. Al pulsar **Salir**, se comprobó la respuesta HTTP 204, la desaparición de la cookie y la respuesta 401 al intentar renovar la sesión sin ella. Las dos cuentas y el volumen de esta prueba se eliminaron al terminar.

Durante el bloque E, la aplicación de desarrollo de la nube usaba una base temporal independiente. Tras reiniciar la máquina se recuperó una copia verificada de V10 y se cotejaron las 17 tablas con una segunda restauración aislada. Se conservaron las cinco cuentas, dos tareas y una subtarea originales. El mantenimiento automático descartó ocho contadores de intentos de autenticación ya vencidos.

### Mediciones históricas del backend del bloque E con k6

Se ejecutó el escenario de lectura de `infrastructure/ops/load/dashboard.js` en la red local de Compose con PostgreSQL 17, 10.000 tareas de una sola cuenta, 5 usuarios virtuales y 20 segundos por serie. Se utilizaron páginas por prioridad y vencimiento, búsqueda de texto, contadores y calendario.

| Serie | Solicitudes válidas | Mediana | p95 | p99 | Máximo |
| --- | ---: | ---: | ---: | ---: | ---: |
| Primer arranque | 423 de 423 | 69,11 ms | 282,19 ms | 2,06 s | 3,08 s |
| Segundo arranque | 431 de 431 | 70,15 ms | 324,04 ms | 1,28 s | 2,14 s |
| Nueva serie sobre la misma API del segundo arranque | 553 de 553 | 27,76 ms | 232,36 ms | 454,64 ms | 1,89 s |

Las tres series cumplieron los umbrales del proyecto, con cero errores HTTP, todas las respuestas válidas y p95 inferior a un segundo. Se observaron peticiones lentas, en especial durante el arranque. La segunda instancia compartió recursos con la fase final de una compilación. La diferencia entre series no permite atribuir la mejora a una causa concreta. Este ensayo excluye TLS, navegador, escrituras y proyectos compartidos entre muchas cuentas. Para estimar capacidad en producción se necesita una carga representativa de esos flujos.

### Reproducir las comprobaciones de la web

Desde la raíz, ejecuta `npm run check:web` para verificar tipos, dependencias, unitarias, compilación y PWA. Ejecuta `npm run test:e2e` para los recorridos con API real, simulaciones y colaboración. En Linux puedes configurar `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` con la ruta del navegador.

### Recorridos de navegador

El recorrido principal utiliza Chromium, Angular y la API local real con PostgreSQL. Se comprobaron el registro, el acceso, la renovación de sesión, las tareas y el cierre. Otras pruebas usan dos contextos de navegador aislados, dos zonas horarias y dos cuentas. La verificación de correo emplea Mailpit, que entrega los mensajes dentro del laboratorio.

Consulta los pasos de [organización](../frontend/taskflow-web/ORGANIZACION.md), [planificación](../frontend/taskflow-web/PLANIFICACION.md) y [preferencias e instalación](../frontend/taskflow-web/PREFERENCIAS-PWA.md). La [bitácora de la API](bloque-e.md) reúne las pruebas de migración y los límites de la entrega.

### Mediciones históricas del bloque D

Estos resultados y comandos corresponden al cierre del bloque D. Los resultados de la separación están en [fase 3](fase-3.md) y la comprobación de observabilidad en el [bloque 4.1](fase-4-1.md). Para probar la solución actual usa las guías de cada funcionalidad.

| Comprobación local | Resultado |
|---|---:|
| Backend | 164/164 |
| Pruebas unitarias de Angular | 13/13 |
| Reglas de capas y diseño atómico | 37/37 |
| Recorridos de navegador | 7/7 |
| **Total de comprobaciones** | **221/221** |

También pasaron las verificaciones de Gradle, Detekt, Ktlint, JaCoCo, lint, compilación e imagen web. La [ejecución final de GitHub Actions del frontend](https://github.com/ODanielCcz/taskflow-web/actions/runs/51263808457) terminó correctamente.

Para repetir las pruebas actuales desde la raíz usa `npm test`. La carga del dashboard se ejecuta con `./infrastructure/ops/Test-Load.ps1` después de generar ambos JAR con `npm run build:backend`.

En el bloque D se ejecutaron siete recorridos de Playwright con Chrome y una API de pruebas en 127.0.0.1:8080 con una base desechable. El flujo completo crea una cuenta y datos.

```powershell
npx.cmd playwright test --workers=2
```

### Experimento histórico con k6

Se creó una base temporal de PostgreSQL 17 con 10,000 tareas de una cuenta sintética. Cinco usuarios virtuales consultaron páginas, filtros, búsqueda, contadores y calendario durante 20 segundos.

| Métrica | Valor |
|---|---:|
| Solicitudes válidas | 888 de 888 |
| Rendimiento observado | 44.23 solicitudes/s |
| Promedio | 11.78 ms |
| Mediana | 9.55 ms |
| Percentil 95 | 21.97 ms |
| Máximo | 297.87 ms |
| Errores HTTP | 0 % |

EXPLAIN ANALYZE utilizó `tasks_active_priority` en la consulta de prioridad y `tasks_pending_schedule` en la consulta de próximos vencimientos. Las ejecuciones concretas tardaron 0.102 ms y 0.069 ms. Estos tiempos corresponden a las consultas SQL medidas. El ensayo de k6 no incluyó TLS, renderizado, escrituras concurrentes ni una combinación realista de muchas cuentas. Tampoco estableció la capacidad máxima.

## 9. Git, documentación y publicación

### Alcance de la entrega actual

La rama de trabajo principal es `main`. El monorepo conserva la licencia de TaskFlow en la raíz y en cada aplicación. El código de desarrollo y el de los contenedores comparten los contratos de transporte y las migraciones.

El [flujo de GitHub Actions](../.github/workflows/taskflow.yml) usa acciones compatibles con Node.js 24. La integración recibe los dos JAR verificados. La configuración de pruebas limita la caché de Spring a tres contextos para liberar antes los contenedores de PostgreSQL. Si falla la verificación de Gradle, el flujo publica anotaciones con los nombres de las pruebas que fallaron. Angular se empaqueta desde la compilación probada y su imagen se reutiliza en la prueba HTTPS. Solo una ejecución manual autorizada en la rama predeterminada permite publicar las tres imágenes por digest y desplegarlas. El servidor guarda la configuración y las referencias para la reversión. El ensayo local se ejecuta con `npm run test:release`.

### Commits relevantes del backend

| Commit | Alcance |
|---|---|
| 9410d17 | Acceso de DBeaver |
| 5c11d97 | Informe inicial de fallos |
| 4e08114 | Sesiones web y auditoría |
| 1cec414 | Paginación, contadores y calendario |
| c2c06e9 | Correcciones de seguridad, validación y OpenAPI |
| 93d3cfa | V7, planes de ejecución y k6 |
| 46b0cab | Integración de Angular en Compose |

### Commits relevantes del frontend

| Commit | Alcance |
|---|---|
| bb3cdac | Versión inicial consolidada de la web |
| 0162ba8 | Restauración de sesión y coordinación de pestañas |
| 7797e4d | Confirmación de fecha por teclado |
| 30a4758 | Dashboard paginado y caché |
| 8f016d5 | Integración de Angular con el proxy |
| da5e64e | Comprobaciones de arquitectura y CI |
| 06eb3a9 | Validación de la configuración Nginx |
| 012acc9 | Espera de disponibilidad de Nginx en CI |
| 90524f4 | Referencia documental de la licencia del frontend, posterior a la revisión de partida. |

### Licencia y materiales

- [Guía del monorepo](../README.md)
- [Seguridad entre servicios](fase-4-3.md) · [Copias y recuperación](fase-4-4.md)
- [Fase 4 y sus seis bloques](fase-4.md) · [Puntualidad y disponibilidad](fase-4-2.md)
- [Bloque 4.1 y observabilidad](fase-4-1.md) · [Métricas y alertas](operations/metricas-alertas.md) · [Telemetría](operations/telemetria.md)
- [Fase 3 y migración de notificaciones](fase-3.md)
- [Cambios de fase 2 y hoja de ruta](fase-2.md)
- [Contratos de notificaciones](architecture/contratos-recordatorios.md)
- [Colas, reintentos y operación de SMTP](operations/notificaciones-smtp.md)
- [Cambios de fase 1](fase-1.md)
- [Prototipo original de organización y decisiones](architecture/prototipo-backend.md)
- [Arquitectura hexagonal de ambos servicios](architecture/monolito-hexagonal.md)

El backend contiene [MIT + NO CLAUDE, MITNC-1.0](../backend/taskflow-api/LICENSE). El texto incluye una exclusión expresa para las partes definidas en su sección 2, entre ellas Anthropic. Se identifica mediante `LicenseRef-MITNC-1.0`. Conviene consultar el texto íntegro antes de redistribuir. La [licencia de la web](../frontend/taskflow-web/LICENSE) adjunta al material original contiene el mismo texto.

- [Curso original del backend en PDF](TaskFlow.pdf)
- [Propiedad y arquitectura, módulos 7 y 8](architecture/modulos-7-8.md)
- [Operación, módulos 9 a 14](operations/modulos-9-14.md)
- [Bloque C](bloque-c.md)
- [Bloque D](operations/bloque-d.md)
- [Informe histórico de hallazgos](fallos-confirmados.md)
- [Guía de TaskFlow Web](../frontend/taskflow-web/WEB.md)
- [Arquitectura modular de Angular](../frontend/taskflow-web/ARQUITECTURA.md)
- [Revisión de arquitectura y JDBC](revision-integral.md)
- [Bloque E y migraciones](bloque-e.md)
- [Roles, permisos y eventos](bloque-e-organizacion.md)
- [Organización y colaboración](../frontend/taskflow-web/ORGANIZACION.md)
- [Calendario, recurrencia y avisos](../frontend/taskflow-web/PLANIFICACION.md)
- [Preferencias y uso sin red](../frontend/taskflow-web/PREFERENCIAS-PWA.md)

Las rutas de Windows corresponden al entorno local original. Los documentos del ZIP usan enlaces relativos.

## 10. Bloque E

La distribución modular conserva las funciones E1 a E9, sus rutas y los contratos HTTP. Para localizar el estado y los adaptadores de cada área, consulta [Arquitectura Angular](../frontend/taskflow-web/ARQUITECTURA.md).

Las nueve entregas de producto de la propuesta original están implementadas en los proyectos locales. Esta tabla vincula cada función con una comprobación que se puede repetir.

| Entrega | Cómo probarla | Qué se debe observar |
| --- | --- | --- |
| E1 · Proyectos personales | Crea «Aprender Angular», añade una tarea, cambia el nombre, filtra y archiva. | La tarea conserva su vínculo al archivar y restaurar el proyecto. |
| E2 · Espacios compartidos | Invita a una cuenta verificada como lectora, dale edición y retírale el acceso con el editor abierto. | El servidor impide guardar después de retirar el permiso. La cuenta propietaria conserva el texto anterior. |
| E3 · Etiquetas con color | Crea «Curso», cambia el nombre a «Estudio» y elige azul. | Las asociaciones se conservan y el cambio se limita al catálogo del propietario. |
| E4 · Preferencias | Elige zona horaria, domingo, calendario y tema claro. Inicia sesión en un dispositivo con otro huso horario. | La fecha de Hoy y la primera columna se calculan según la cuenta. |
| E5 · Recurrencia | Desde dos sesiones intenta completar la misma tarea mensual con vencimiento el 31 de enero de 2028. | Solo hay una sucesora para el 29 de febrero. Al completarla se genera la del 31 de marzo. |
| E6 · Recordatorios | Programa un aviso, cámbialo y prueba a cancelar la versión anterior desde otra pestaña. | La versión vigente se conserva. El correo se entrega solo al destinatario verificado que lo activó. |
| E7 · Calendario interactivo | Arrastra el asa a otro día, deshaz y repite con «Cambiar fecha» y el teclado. | Se actualizan fecha y contadores. El control de versión evita sobrescribir una edición posterior. |
| E8 · Historial | Consulta la actividad del proyecto y el historial de una tarea antes y después de quitar los permisos. | Se ven el actor, la acción y la hora mientras la persona tenga acceso. |
| E9 · PWA | Abre la versión de producción, guarda un título sin conexión, recarga y vuelve a conectarte. | Con la misma sesión se crea una tarea personal sin fecha. Una cuenta distinta nunca recibe ese borrador. |

### Un ejemplo para recorrer el bloque

1. En **Proyectos**, crea «Aprender Angular». Entra y guarda «Revisar formularios» con la etiqueta «Curso». Elige una fecha y repetición semanal.
2. Desde **Mi cuenta → Preferencias**, configura tu zona y activa los canales que quieras probar. Verifica tu correo en el buzón local si vas a usar avisos por ese medio.
3. Abre el detalle de la tarea y programa un recordatorio personal. Cambia el vencimiento desde el calendario. Comprueba que el aviso se desplazó el mismo número de días civiles y deshaz el movimiento.
4. En **Miembros**, invita a otra cuenta de pruebas. Abre una sesión distinta, verifica el correo de esa cuenta y acepta la invitación en **Proyectos**. Cambia su rol desde la primera cuenta y vuelve a abrir la tarea.
5. Completa la tarea como editor. Consulta el historial, busca la siguiente ocurrencia y comprueba que los avisos personales de la anterior no se copiaron.
6. Archiva el proyecto y consulta **Archivados**. Las tareas y la actividad se conservan, y se detienen las nuevas asignaciones e invitaciones.

### Alcance de esta versión

- Un proyecto es la unidad compartida. Una invitación se muestra en TaskFlow cuando el destinatario verifica su dirección. Caduca después de 14 días y no genera un correo de invitación.
- Cada persona dispone de un aviso por tarea pendiente. La campana funciona dentro de TaskFlow. El correo requiere SMTP, verificación y activación. La entrega se intenta hasta tres veces en los primeros 15 minutos si hay rechazos temporales. Si se desconoce la respuesta del servidor se conserva el caso para revisión y se detienen los reintentos.
- El trabajo sin red cubre la captura de títulos. Las consultas de tareas, los cambios de permisos y la edición requieren conexión. La cola se guarda en texto claro en el dispositivo. Cerrar la sesión o cambiar de cuenta descarta los borradores de la sesión anterior.

## 11. Rendimiento, colaboración y próximos pasos

### Rendimiento del tablero

El [bloque F](bloque-f.md) mide la consulta con 100.000 y 1.000.000 de tareas, cuentas distintas y proyectos compartidos. La API puede entregar un `nextCursor` junto a la página. Angular lo usa al pulsar **Mostrar más**. El servidor vuelve a comprobar los permisos en cada petición y conserva la consulta por número para clientes anteriores.

### Colaboración en tiempo real

El [bloque G](bloque-g.md) conecta las sesiones abiertas mediante WebSocket. Al confirmar un cambio, PostgreSQL señala qué cuentas deben volver a consultar. El navegador recibe el tipo de cambio y solicita los datos con los permisos actuales. La edición mantiene el borrador y su versión original ante una modificación simultánea. Al perder el permiso de escritura se cierra el editor. Si se retira el acceso, también desaparecen las tareas del proyecto.

Para verlo, abre el mismo proyecto en dos perfiles del navegador. Crea una tarea desde un perfil, abre la edición en el otro y cambia los permisos desde el primero. Prueba después con una sesión sin red y vuelve a conectarla. Al restablecerse el canal se vuelve a consultar la vista aunque se hayan perdido avisos. El envío de recordatorios sigue su circuito independiente con RabbitMQ.

### Navegación con teclado, lector de pantalla y tacto

El [bloque H](bloque-h.md) incorpora el enlace **Saltar al contenido** al principio de cada vista privada. **Ctrl + K** o **⌘ + K** abre la paleta. Busca una acción, usa las flechas para elegirla y confirma con **Enter**. Si llegan resultados adicionales, la selección sigue a la tarea elegida por su identificador. Si la lista se queda vacía, el buscador comunica qué ha pasado. **Esc** cierra la paleta y devuelve el foco.

Abre una tarea con **Enter** y recorre sus controles con **Tab**. En una ventana estrecha, el panel ocupa el primer plano y el resto de la vista queda inactivo. Abre el selector de fecha, muévete con las flechas y pulsa **Esc** para volver al editor sin aplicar la nueva fecha. Otra pulsación cierra la edición. Si una escritura entra en conflicto, el borrador se conserva y **Guardar** describe el problema. También puedes cambiar la prioridad desde **Acciones** y usar **Cambiar fecha** sin arrastrar.

### Operación por bloques

Consulta [el estado de la fase 4](fase-4.md). El [bloque 4.2](fase-4-2.md) añade la sonda HTTPS y mide la aceptación SMTP desde la hora elegida. El diagnóstico separa correos tardíos, resultados inciertos y problemas de autorización.

La [hoja de ruta](fase-2.md#hoja-de-ruta) recoge las cuatro fases iniciales y la [preparación del piloto privado](fase-5.md). La [recuperación de las dos bases](fase-4-4.md) y el [despliegue conjunto](fase-5-1.md) se ensayan por separado. Queda por validar el tráfico representativo y acordar tolerancias de recuperación y una política de retención.

El [registro del bloque H](mediciones-bloque-h.csv) conserva la comparación en 108 estados. Queda validar la navegación con lectores de pantalla en dispositivos físicos y con personas usuarias.

El ensayo sintético del bloque F cubre páginas profundas y permisos compartidos. Queda medir otras distribuciones de datos y comprobar la instalación de la PWA en dispositivos físicos. Antes de poner el servicio en Internet hay que ensayar con copias representativas, medir desde una red externa, conectar las alertas con una guardia y validar la entrega con el proveedor SMTP elegido.

### Decisiones de producto pendientes

Si los usuarios necesitan invitaciones externas, avisos del sistema, varios avisos por tarea o edición sin red, conviene definir reglas de entrega, privacidad y resolución de conflictos antes de ampliar esos flujos.

### Producción

La prueba HTTPS se realizó en un entorno local con certificado de laboratorio, Mailpit, Grafana, Prometheus, OpenTelemetry Collector, Loki y Tempo. Una publicación en Internet requiere destino de alojamiento, dominio, DNS, certificados renovables, claves exclusivas, SMTP y una política de respaldo y recuperación. El [procedimiento de operación](operations/modulos-9-14.md) documenta el punto de partida.
