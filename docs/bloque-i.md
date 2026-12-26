# Bloque I · Una política para la API y el escritorio

Imagina que Ana comparte un proyecto con Luis. Luis abre una tarea para editarla y Ana cambia su permiso a solo lectura. Queremos que la fila, el detalle, la paleta y el editor reflejen ese cambio. Una petición atrasada tampoco debe poder guardar cambios con el permiso anterior.

El punto de partida es el [bloque G](bloque-g.md) para sincronización y el [bloque H](bloque-h.md) para accesibilidad. La [decisión de arquitectura](decisions/001-capacidades-y-adaptadores.md) explica las alternativas. Los [diagramas](architecture/capacidades-y-dashboard.md) separan las dependencias del código de la secuencia de ejecución.

## I.1 · Separar identidad, rol y acciones

El actor es la cuenta autenticada que envía la petición. El propietario es la cuenta dueña de la tarea. Un editor puede crear una tarea en un proyecto de otra persona sin convertirse en su propietario. La aplicación debe conservar esa diferencia al registrar quién realizó el cambio.

En `backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/TaskPermissions.kt`, la función `task` determina si una persona puede editar y si puede trasladar la tarea. `project` añade el estado de archivo. `member` distingue entre gestionar a otra persona y salir del proyecto.

| Acción | Propietario | Editor | Lector |
| --- | --- | --- | --- |
| Consultar tareas visibles | Sí | Sí | Sí |
| Programar un aviso privado en una tarea pendiente | Sí | Sí | Sí |
| Editar las tareas existentes | Sí | Sí | No |
| Crear en un proyecto activo | Sí | Sí | No |
| Mover una tarea propia a otro proyecto propio activo | Sí | No | No |
| Editar o archivar el proyecto | Sí | No | No |
| Gestionar colaboradores | Sí | No | No |
| Invitar a un proyecto activo | Sí | No | No |
| Salir como colaborador | No | Sí | Sí |

Cuando el proyecto se archiva, dejan de admitirse altas, traslados hacia él e invitaciones. Las tareas que ya tenía siguen editables para propietario y editor. Una cuenta ajena queda fuera de esta matriz porque el proyecto no es visible.

## I.2 · Leer las capacidades del actor

Cada permiso se refiere al recurso de la respuesta y a la cuenta que hizo la consulta. Por ejemplo, al pedir `GET /api/projects`, un editor puede obtener este fragmento.

```json
{
  "role": "EDITOR",
  "archived": false,
  "capabilities": {
    "createTask": true,
    "editTasks": true,
    "receiveTask": false,
    "reassignTasks": false,
    "manageProject": false,
    "manageMembers": false,
    "invite": false
  }
}
```

La lista de miembros indica `manage` y `leave` en cada persona. En `GET /api/tasks`, `GET /api/tasks/{id}`, el listado paginado, la búsqueda y el detalle de planificación, la tarea incluye `capabilities.edit` y `capabilities.reassign`. El resumen mantiene además `editable` para clientes anteriores.

```json
{
  "title": "Reservar billetes",
  "editable": true,
  "capabilities": { "edit": true, "reassign": false }
}
```

El cliente nunca debe adjuntar estos permisos para solicitar una escritura. El servidor obtiene la identidad de la sesión y vuelve a comprobar la operación.

## I.3 · Sustituir comparaciones de roles en Angular

El directorio de la funcionalidad es `frontend/taskflow-web/src/app/features/tasks`. Antes, el selector de proyecto evaluaba el rol y el archivo.

```ts
return !!project && !project.archived && (project.role === 'OWNER' || project.role === 'EDITOR');
```

Ahora `domain/assignment.ts` consulta el dato publicado.

```ts
return project?.capabilities?.createTask === true;
```

El selector distingue un alta de una edición. Al editar, el destino original sigue disponible, aunque ahora esté archivado. Para mover se comprueban tanto la capacidad de reasignar el origen como la de recibir la tarea en el destino. El rol se conserva para mostrar etiquetas y elegir el valor solicitado al cambiar el rol de un tercero.

## I.4 · Mantener la decisión dentro de la transacción

En `task/infrastructure/adapter/output/persistence`, lee en orden `TaskAccess.kt`, `JdbcTaskRepository.kt`, `DashboardSql.kt` y `JdbcPlanning.kt`.

1. El SQL restringe los datos a las filas visibles. Para la lectura obtiene el rol junto con los campos de la tarea. Así evita una consulta extra de permisos por fila.
2. En una creación, el adaptador bloquea el proyecto y, cuando corresponde, la pertenencia con `FOR SHARE`. En una modificación bloquea la tarea con `FOR UPDATE`.
3. El código Kotlin comprueba el acceso vigente y el destino. Una cuenta que no tiene acceso obtiene 404. Un lector que intenta escribir recibe 403. Un editor que intenta crear en un proyecto archivado recibe 409.
4. La escritura mantiene la versión, la reserva de la clave de idempotencia y el registro del actor. Si algo falla, se revierte la transacción.

### Cómo se generan las conversiones

El módulo `taskflow-api` usa MapStruct mediante kapt. `TaskProjectionMapper` genera la transformación a `TaskResult` y aplana `Plan` en `TaskSummary`. `TaskResponseMapper` transforma la consulta en la respuesta de REST. El controlador recibe el mapper por constructor. El lector JDBC se ocupa de leer tipos SQL, liberar el arreglo de etiquetas y reconstruir la entidad con `Task.restore`.

Para inspeccionar el código generado desde la raíz, ejecuta lo siguiente.

```powershell
Push-Location backend
.\gradlew.bat :taskflow-api:compileJava
Get-ChildItem .\taskflow-api\build\generated\source\kapt -Recurse -Filter '*MapperImpl.java'
Pop-Location
```

Las implementaciones viven en `build`. Edita las interfaces si cambia el contrato. `ReportingPolicy.ERROR` hace fallar la generación si se deja un destino sin mapear. El paquete de aplicación sigue libre de anotaciones de MapStruct y Spring.

## I.5 · Seguir una actualización en el escritorio

`presentation/pages/desk.ts` conserva el foco, la navegación y los eventos del teclado. `state/desk-facade.ts` combina los cambios de la sesión, la consulta y los eventos en vivo. El formulario proporciona su destino actual mediante una función. Esto permite comprobar el proyecto elegido después de abrir el editor.

Ante un cambio de permisos se solicitan en paralelo catálogo, tareas y recordatorios. En cuanto el catálogo confirma una baja se restringen las vistas. Cuando terminan las respuestas se comprueba otra vez que el editor sea el mismo. De esa forma, una operación iniciada en una tarea no cierra un borrador que el usuario abrió después.

## I.6 · Revisar la responsabilidad de los almacenes

| Archivo en `tasks/state` | Responsabilidad |
| --- | --- |
| `task-store.ts` | Coordina escrituras y mantiene la coherencia entre vistas y acciones de deshacer. |
| `task-list.ts` | Páginas, cursores, contadores, calendario y cambios optimistas. |
| `task-selection.ts` | Selección y detalle. Descarta respuestas de selecciones anteriores. |
| `task-search.ts` | Espera, cancelación y respuesta de la paleta. Aplica las restricciones confirmadas incluso si la búsqueda ya salió. |
| `task-catalog.ts` | Agrupa las lecturas de proyectos y etiquetas. |
| `undo-queue.ts` | Conserva los avisos temporales de eliminación por sesión. |

La lista y la búsqueda comparten `restrictTasks`. Si una página antigua contenía dos tareas personales y una compartida que ya no es visible, permanecen las dos personales. Si solo se revoca la edición, la fila se conserva en modo de lectura. El cliente no amplía permisos con una copia antigua.

## I.7 · Reutilizar componentes con diseño atómico

`shared/ui/atoms/progress-bar.ts` encapsula un elemento HTML `progress`. Con cero elementos usa un máximo válido y muestra cero avance. Recibe una etiqueta y, cuando aporta contexto, una descripción para el lector de pantalla.

- `TaskStats` muestra la proporción completada y la distribución por prioridad.
- `Detail` anuncia cuántas subtareas están terminadas.
- `ProjectCard` incluye el nombre del proyecto en la etiqueta.

`ProjectSelect` es una molécula que compone etiqueta, selector y opciones. `Editor` es el organismo que conserva el formulario. La página conecta estos componentes a los almacenes. El átomo desconoce el proyecto, el servicio HTTP y el usuario.

## I.8 · Probar el contrato entre servicios

`backend/test-support/kotlin/com/danidev/taskflow/testing/ReminderContract.kt` contiene ejemplos de solicitudes y respuestas de la versión 1. `ReminderDeliveryApiTest` los envía a la API real con PostgreSQL de prueba. `ReminderHttpClientTest` comprueba lo que envía e interpreta el cliente de Notificaciones con un servidor HTTP local.

El ejemplo parte de una autorización `READY`. Al retirar el consentimiento, la API responde `DEFER` sin devolver el correo ni el título. El acuse `SENT` de una entrega ya iniciada debe aceptarse. Una nueva autorización de esa entrega recibe `STOP`. Ningún servicio importa el código de producción del otro.

## I.9 · Proteger los límites

ArchUnit comprueba la dirección de dependencias, la ubicación de las implementaciones generadas y que persistencia no construya las excepciones de permiso o proyecto cerrado. `checks/layers.test.mjs` analiza dependencias, ciclos, niveles de componentes, señales públicas y comparaciones directas de roles en el núcleo del cliente. La página de tareas delega las conexiones en vivo y la sincronización en la fachada.

## I.10 · Verificar en Windows y Linux

El trabajo `windows` de GitHub Actions usa Node 24 y Java 21. Comprueba el ejecutable de Java, rutas, certificados, arquitectura, generación y capas. El trabajo Linux conserva las pruebas con contenedores. La integración espera los resultados de ambos entornos. Un envío ordinario a GitHub no despliega producción.

## I.11 · Revisar las decisiones

Consulta el [ADR 001](decisions/001-capacidades-y-adaptadores.md) antes de añadir un rol. Por ejemplo, si un colaborador pudiera editar pero nunca mover tareas, empieza por la política y sus pruebas. El selector seguirá leyendo las capacidades existentes. Si aparece una operación totalmente nueva, amplía el contrato y comprueba el comportamiento cuando la propiedad no esté presente.

## I.12 · Repetir la verificación

Desde la raíz del monorepo con JDK 21, Node 24 y Docker en ejecución, usa estos comandos de PowerShell. En una copia nueva, ejecuta primero `npm.cmd run setup`.

```powershell
npm.cmd run check:dev
npm.cmd run check:backend
npm.cmd run check:web
npm.cmd run check:ops
npm.cmd run test:e2e
npm.cmd run test:recovery
```

Las pruebas de integración usan recursos temporales. Algunas verificaciones de copias y despliegue requieren Linux. El bloque no modifica el esquema de PostgreSQL. Si ya tenías la aplicación en ejecución, usa la API actualizada junto al cliente.

Para comprobarlo visualmente, abre el mismo proyecto en dos sesiones. Concede edición a la segunda cuenta, inicia una edición y cambia el permiso a lectura desde la primera. Debe cerrarse únicamente el editor afectado y mantenerse el detalle. Retira ahora el acceso. La fila, el panel y las sugerencias de esa tarea deben desaparecer. Las tareas personales de la segunda cuenta deben seguir visibles.
