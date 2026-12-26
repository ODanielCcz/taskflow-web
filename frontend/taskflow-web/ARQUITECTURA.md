# Arquitectura de TaskFlow Web

TaskFlow se despliega como una aplicación Angular. Cada funcionalidad reúne sus reglas, su estado y sus vistas. La página compone las dependencias que necesita mediante proveedores locales. Los contratos son clases abstractas de TypeScript que Angular puede usar como identificadores de inyección.

## Qué cambia en el escritorio

| Responsabilidad | Dónde buscarla | Garantía |
| --- | --- | --- |
| Consultas de lista, totales y calendario | `TaskList` | Solo se aplica la última respuesta de la misma sesión. La paginación evita duplicados. |
| Sugerencias de la paleta | `TaskSearch` | Espera 250 ms. Cancela la consulta anterior al escribir, borrar, abrir la papelera o destruir la vista. |
| Detalle de la tarea y subtareas | `TaskSelection` | Descarta respuestas de otra selección. Puede mantener abierto el detalle mientras se revalida una tarea fuera del filtro. |
| Guardado, conflictos y cambios de fecha | `TaskStore` | Conserva la clave de reintento y la versión necesaria para deshacer. Coordina la actualización de los lectores. |
| Deshacer un envío a la papelera | `UndoQueue` | Conserva avisos al navegar y los retira al cambiar de cuenta. |

El adaptador `HttpTasks` implementa cuatro contratos. `useExisting` comparte su instancia en la página. Las sugerencias llevan una señal de cancelación propia para que cancelar la paleta no interrumpa una consulta de lista con el mismo texto. La vista lee las señales públicas y llama a métodos para solicitar cambios. `asReadonly()` oculta `set` y `update`. Los objetos contenidos en una señal se siguen tratando como inmutables por convención.

### Qué se vuelve a consultar

[overviewFor](src/app/features/tasks/application/tasks.ts) define los parámetros de los contadores y del calendario. [TaskList](src/app/features/tasks/state/task-list.ts) distingue un cambio de filtro, una recarga y una sincronización en segundo plano. Solo al filtrar puede conservar los totales que ya están en pantalla y cuyo ámbito coincide. El límite de 15 segundos se cuenta desde la lectura original. Filtrar repetidamente no lo amplía. Cada página tiene sus propios proveedores.

| Acción en calendario | Página | Mes | Contadores |
| --- | --- | --- | --- |
| Elegir otro día del mismo mes | Sí | Se conserva | Se conservan |
| Cambiar el texto, la prioridad o el mes | Sí | Sí | Se conservan |
| Cambiar etiqueta, proyecto o día local | Sí | Sí | Sí |
| Recargar o sincronizar tareas | Sí | Sí | Sí |

La tabla describe el caso de una vista vigente. La [caché](src/app/core/query-cache.ts) también puede compartir solicitudes simultáneas. Tras una escritura, un aviso o un cambio de sesión, la siguiente lectura debe respetar la identidad y los permisos actuales. Los controles de [reconciliación](src/app/features/tasks/domain/assignment.ts) impiden que una página atrasada sustituya un detalle más reciente o reabra la edición que se acaba de retirar.

### Componentes y catálogos

[ChoiceField](src/app/shared/ui/molecules/choice-field.ts) combina la etiqueta y el selector. Recibe opciones por valor, conserva la selección al actualizarse el catálogo y permite indicar que ya no está disponible. Cada funcionalidad decide las opciones. El componente compartido desconoce los roles, los proyectos y el transporte HTTP.

[LabelIndex](src/app/features/labels/domain/label.ts) separa las etiquetas por propietario y nombre. [LabelCatalog](src/app/features/labels/state/label-catalog.ts) lo calcula una vez por cambio del catálogo. Lista, tablero, detalle y editor consumen el mismo índice. El campo de etiquetas monta hasta 20 sugerencias y busca dentro de todo el catálogo del propietario correspondiente. El tablero reutiliza el índice de proyectos de la vista.

Consulta las [mediciones y pruebas de regresión](../../docs/architecture/revision-integral.md).

## Foco y accesibilidad

La ruta proporciona el título de la pestaña. Al activar una página, `App` espera a que Angular la pinte. Si al salir de la página anterior el foco se perdió, `focusContent` lo lleva al primer `h1` del contenido principal. Un cambio de filtro en la misma página conserva el campo activo.

`Shell` agrupa el enlace de salto, la búsqueda, el menú y la navegación. La página `Desk` decide cuándo el detalle funciona como diálogo. En una ventana estrecha, `inert` retira del recorrido los controles que quedan detrás y `CdkTrapFocus` mantiene el teclado dentro del panel. `DeskFocus` recuerda el control que inició una acción y vuelve a localizarlo por el identificador de la tarea si Angular recrea la lista. Respeta el foco elegido mientras una petición seguía en curso.

La paleta mantiene un identificador estable por destino, acción y tarea. Al llegar sugerencias remotas, `afterRenderEffect` desplaza la opción seleccionada dentro de la lista ya actualizada. El texto visible se actualiza al escribir. La región de estado agrupa los cambios durante 180 ms para que el lector de pantalla alcance a anunciar el estado del buscador.

Cada borrador tiene su propio aviso de guardado. `TaskStore` recarga la versión actual ante un conflicto y comunica el error a la página. `Desk` verifica la identidad del borrador antes de asociarlo a **Guardar**. Si el usuario ya abrió otro, muestra un aviso sobre el guardado anterior sin cambiar el formulario activo.

`TaskTrigger` comparte el nombre y la descripción de cada tarea entre fila y tarjeta. La directiva `DateNavigation` comparte la navegación de días entre el calendario y el selector. Las reglas del negocio, los permisos y los contratos HTTP siguen en sus capas respectivas. Los [recorridos del bloque H](../../docs/bloque-h.md) comprueban el resultado en el navegador.

## Lecturas y escrituras

| Pantalla | Lecturas de catálogos | Escrituras de catálogos |
| --- | --- | --- |
| Escritorio | Proyectos y etiquetas | Ninguna |
| Historial | Proyectos para filtrar los eventos | Ninguna |
| Proyectos | Proyectos, miembros e invitaciones | Proyectos y colaboración |
| Etiquetas | Etiquetas | Etiquetas |

Separar los proveedores reduce el acoplamiento y permite probar los casos de uso con lectores pequeños. La autorización siempre corresponde a la API. La interfaz puede ocultar una acción o reaccionar a una pérdida de acceso.

## Cómo navegar el código

El punto de entrada de las páginas es `src/app/app.routes.ts`. Cada `loadComponent` carga una página independiente. El escritorio sigue resolviendo varias vistas de tareas con los mismos componentes para que se pueda pasar de Hoy a Tablero o Calendario sin descargar un editor nuevo.

```text
src/app/
  app.config.ts
  app.routes.ts
  core/                 sesión, preferencias, avisos, borradores y caché
    http/               cliente común y traducción de errores de acceso
    live.ts             agrupación de eventos y suscripciones de las vistas
    live-channel.ts     conexión WebSocket y recuperación de la sesión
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

Las carpetas se crean cuando hay responsabilidades que alojar. Una funcionalidad pequeña puede tener solo presentación y un modelo. Los alias `@core`, `@shared` y `@features` identifican las dependencias que cruzan un límite. Las importaciones internas son relativas.

### Una lectura y una escritura

1. Al abrir Historial, `ActivityPage` lee los filtros de la ruta y llama a `ActivityStore`. La operación `ActivityReader.activity` se implementa en `HttpActivity`. La respuesta se aplica si sigue vigente la misma consulta y sesión. El filtro de proyectos usa su propio lector.
2. Al guardar una tarea, `Editor` entrega el borrador a `Desk`. `TaskStore` coordina el estado de guardado. Para un alta, `CreateTask` mantiene la clave mientras se reintenta el mismo borrador. Para una edición, `HttpTasks` envía la versión que se abrió. El servidor comprueba los permisos y la versión. Una respuesta de conflicto conserva la edición y retira el aviso de fecha que ya puede estar obsoleto.
3. Si se retira el acceso al paginar, `TaskList` descarta los datos y `TaskStore` retira la selección y las sugerencias. Un error temporal al solicitar la página siguiente permite reintentar desde la misma página. Una respuesta tardía de otro filtro no altera la lista vigente.

### «Mostrar más» en Tareas

Cada carga de la lista empieza con `GET /api/tasks/page?page=0&size=30` y los filtros activos. Si `hasMore` es verdadero, «Mostrar más» envía `nextCursor` como parámetro `cursor` en lugar de `page`. `HttpTasks` codifica la cadena sin interpretarla y conserva el tamaño y los filtros. Si la API omite el cursor, la lista continúa por número de página.

`TaskList` conserva la posición en memoria para la consulta y la sesión vigentes. Un fallo de red o del servidor permite reintentar con el mismo cursor. Si la API rechaza el cursor con HTTP 400, el siguiente intento usa el número de página correspondiente. Al llegar al final se descarta el cursor. Un cambio de filtro reinicia la paginación.

### Colaboración y catálogos

`projects` incorpora los componentes y el estado de `collaboration`. Al aceptar una invitación o abandonar un equipo, `SharingStore` solicita actualizar los proyectos mediante el contrato `MembershipChanges`. La página vincula ese contrato a la instancia de `ProjectCatalog` con `useExisting`. Así se evita una dependencia circular.

Los módulos de lectura `catalog-providers.ts` registran el lector HTTP y el catálogo. Los módulos `providers.ts` de los editores añaden el escritor. Separar estas importaciones mantiene el código de edición fuera del JavaScript de Historial y del escritorio. Las consultas de eventos, permisos y contadores de proyectos se hacen al servidor.

### Actualizaciones en tiempo real

`LiveUpdates` comparte una conexión WebSocket a `/api/live` por pestaña y sesión. La credencial se envía en el primer mensaje. Al recibir `ready`, tanto al conectar como al reconectar, solicita una sincronización completa. El canal comunica qué ha cambiado. Cada vista obtiene los datos y los permisos vigentes mediante sus lectores HTTP.

Las páginas registran `watch` en su constructor. El servicio agrupa los avisos, invalida `QueryCache` y espera a que terminen las lecturas o escrituras pendientes que indica cada página. Combina eventos de distinto tipo en `sync` y retira la suscripción al destruir la vista. El canal se cierra cuando deja de haber vistas suscritas.

| Evento | Escritorio | Proyectos | Historial |
| --- | --- | --- | --- |
| `tasks` | Lista, contadores, calendario, detalle, sugerencias abiertas, catálogos y recordatorios | Contadores del catálogo | Actividad del filtro actual |
| `projects` | Proyectos y etiquetas | Catálogo, invitaciones y equipo abierto | Actividad y proyectos |
| `access` o `sync` | Todas las lecturas y permisos de la edición abierta | Catálogo, invitaciones y equipo abierto | Actividad y proyectos |

La página Etiquetas vuelve a consultar su catálogo en cada aviso. Los botones conservan su identidad por etiqueta mientras llega la respuesta. Si el canal tarda más de cinco segundos, el panel de sincronización ofrece **Actualizar ahora** y explica la lectura cada 30 segundos con la pestaña visible. Los borradores pendientes y el estado sin red tienen prioridad en ese panel. Consulta el [protocolo y los límites](../../docs/bloque-g.md#protocolo-y-límites).

Tareas e Historial conservan las filas visibles mientras vuelven a consultar desde la primera página hasta la última abierta. Cada página adicional de tareas utiliza el cursor recién recibido. Si el servidor lo rechaza, se reintenta esa página por número. Los resultados se deduplican por identificador antes de publicarlos juntos.

El detalle usa `GET /api/tasks/{id}/plan`. Su campo `task` permite revalidar una tarea abierta desde la paleta aunque no aparezca en la lista. Una edición remota conserva el formulario, el foco y la versión original que se enviará al guardar. Perder el permiso de edición cierra el formulario. Perder el acceso retira el detalle y prevalece sobre una respuesta tardía de la lista. El diálogo de miembros también conserva el correo escrito durante una actualización y se cierra si el proyecto deja de estar disponible.

## Criterios para modificar una funcionalidad

- Coloca las reglas de negocio puras en `domain`. Por ejemplo, `features/tasks/domain/assignment.ts` decide qué proyectos admiten una tarea nueva. El editor y el botón de creación comparten la misma regla.
- En `application`, define las operaciones que necesita el caso de uso. Pon las llamadas HTTP y la conversión de los datos en `infrastructure`. La composición de las dependencias pertenece a `providers.ts`.
- Mantén el estado de la vista en servicios locales. Para las lecturas que se pueden solapar usa `LatestQuery` o un control explícito de versión si la consulta combina varios resultados. `MutationState` separa los errores de escritura de los de actualización del catálogo.
- Usa componentes de presentación con entradas y salidas. `ProjectSelect` pertenece a Tareas porque conoce las reglas de asignación. `CatalogEditor` es compartido porque recibe las etiquetas, las reglas de validación y las opciones de cada formulario.
- Mantén los elementos compartidos libres de dependencias hacia las funcionalidades. Un átomo puede formar parte de una molécula, un organismo o una plantilla. Las páginas conectan la composición visual con el estado.
- Al añadir una relación entre áreas, incluye el punto de entrada permitido en `checks/layers.test.mjs` y prueba el comportamiento. El análisis revisa archivos de producción, alias, reexportaciones, importaciones dinámicas y ciclos entre archivos y entre áreas.

## Verificar el cambio

Desde `frontend/taskflow-web`, con Node 24 y las dependencias instaladas, ejecuta

```sh
npm run lint
node --test checks/layers.test.mjs
npm test -- --watch=false
npm run build -- --stats-json
node --test checks/lazy-routes.mjs
```

Las pruebas de alcance en `src/app/feature-scope.spec.ts` comprueban las dependencias de cada pantalla. Las pruebas de carga recorren las importaciones estáticas del grafo de producción en `dist/taskflow-web/browser-stats.json`. Para verificar el canal y la reacción de las vistas, consulta `core/live.spec.ts` y los archivos `*-live.spec.ts` de las páginas. La guía [WEB.md](WEB.md) incluye los recorridos de Chromium y las pruebas con la API real.

## Alcance y coste

Se conserva una sola aplicación Angular con Signals, RxJS y carga diferida de páginas. El canal usa la API WebSocket del navegador. Las mismas dependencias de Angular permiten probar los casos de uso con lectores pequeños. La tabla recoge las mediciones de la modularización anterior a las actualizaciones en tiempo real.

| Medición en Chromium | Bloque E | Versión modular |
| --- | ---: | ---: |
| JS acumulado en Inicio de sesión | 473,0 kB | 473,8 kB |
| JS acumulado al llegar a Hoy | 721,8 kB | 725,8 kB |
| Estimación gzip en Hoy | 185,7 kB | 187,2 kB |
| Archivos JS acumulados en Hoy | 11 | 13 |

Se repitió dos veces el mismo recorrido con un perfil limpio, la API simulada y el *service worker* deshabilitado. Se sumó el tamaño de los archivos JavaScript únicos solicitados desde Inicio de sesión. La estimación gzip usa el nivel 6 y kB decimales. Abrir editor, detalle, calendario, tablero y estadísticas después de Hoy conservó los mismos totales. El incremento es de unos 1,5 kB comprimidos. La medición describe el volumen de código. La latencia depende de la red y del dispositivo.

## Referencias

La [guía de estilo de Angular](https://github.com/angular/angular/blob/22.0.x/adev/src/content/best-practices/style-guide.md#organize-your-project-by-feature-areas) recomienda organizar por funcionalidades. Las guías de [inyección de dependencias](https://github.com/angular/angular/blob/main/adev/src/content/guide/di/defining-dependency-providers.md), [Signals](https://github.com/angular/angular/blob/main/adev/src/content/guide/signals/overview.md) y [carga de rutas](https://github.com/angular/angular/blob/main/adev/src/content/guide/routing/loading-strategies.md) explican los mecanismos utilizados. La distribución de responsabilidades y los contratos son decisiones de TaskFlow. La jerarquía de UI sigue [Atomic Design](https://github.com/bradfrost/atomic-design/blob/master/chapter-2.md).
