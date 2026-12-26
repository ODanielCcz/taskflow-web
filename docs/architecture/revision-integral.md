# Revisión integral de TaskFlow

**Base de comparación** · Monorepo `9faaeb9`, 26 de diciembre de 2026 (UTC).

Para comparar las lecturas del tablero, descarga el [informe visual](mediciones/rendimiento.html) y ábrelo en el navegador. Funciona sin conexión. El [archivo de mediciones](mediciones/mediciones.json) permite revisar las muestras y los resultados de la revisión publicada en `4cb5ad4`.

Esta revisión sigue una acción desde lo que ve una persona en Angular hasta el SQL que ejecuta PostgreSQL y los mensajes que pueden salir después. Los cambios de mayor impacto protegen las escrituras, mantienen los permisos coherentes entre vistas y reducen el trabajo que hacen el navegador y la base.

Se inventariaron los 752 archivos de partida. Las comprobaciones automáticas cubren estructura, dependencias, duplicación, pruebas y empaquetado. La revisión manual se concentró en las rutas de lectura, escritura, autorización, sincronización, recordatorios, configuración y recuperación. Las mediciones usan datos sintéticos y contenedores temporales.

## 1. Cómo leer el escritorio

Supón que una persona abre el calendario del 28 de febrero de 2028. Ve tareas del día, cantidades por fecha para todo febrero y los contadores del menú. Al pulsar el 29 solo cambia la primera pregunta. Antes Angular volvía a hacer las tres consultas en el caso general.

| Acción dentro del calendario | Página | Totales del mes | Contadores laterales |
| --- | --- | --- | --- |
| Abrir el calendario | Pedir | Pedir | Pedir |
| Pasar del 28 al 29 de febrero | Pedir | Conservar | Conservar |
| Pasar al 1 de marzo | Pedir | Pedir | Conservar |
| Escribir texto o cambiar prioridad | Pedir | Pedir | Conservar |
| Cambiar proyecto o etiqueta | Pedir | Pedir | Pedir |
| Recargar o sincronizar tareas | Pedir | Pedir | Pedir |

La tabla supone la misma vista y una lectura vigente. [overviewFor](../../frontend/taskflow-web/src/app/features/tasks/application/tasks.ts) define qué campos intervienen en cada petición. [TaskList](../../frontend/taskflow-web/src/app/features/tasks/state/task-list.ts) solo reutiliza los números que ya están en pantalla mientras coincide la consulta y dura la ventana de **15 segundos**. El plazo se mide desde la lectura original. Un filtro nuevo no alarga ese tiempo. Una recarga, una escritura de tarea que actualiza la lista o el cambio de acceso invalidan esa reutilización.

La [prueba en Chromium](../../frontend/taskflow-web/e2e/navigation.spec.ts) registra las URL reales solicitadas por Angular a una API simulada. Al elegir el 29 se observa únicamente `/api/tasks/page`. Al avanzar a marzo se añade `/api/tasks/month`. Las [pruebas del estado](../../frontend/taskflow-web/src/app/features/tasks/state/task-store.spec.ts) cubren la caducidad, los filtros de propietario y los cambios de permisos.

### Qué capa se ocupa de cada cosa

| Capa | Ejemplo de TaskFlow | Decisión que le corresponde |
| --- | --- | --- |
| Átomo | [CatalogMark](../../frontend/taskflow-web/src/app/shared/ui/atoms/catalog-mark.ts) | Representar el icono y el color del catálogo. |
| Molécula | [ChoiceField](../../frontend/taskflow-web/src/app/shared/ui/molecules/choice-field.ts) | Enlazar una etiqueta con un selector y conservar el valor cuando cambian sus opciones. |
| Organismo | [Editor](../../frontend/taskflow-web/src/app/features/tasks/presentation/organisms/editor.ts) | Componer el formulario y emitir el borrador. |
| Plantilla y página | [Shell](../../frontend/taskflow-web/src/app/shared/ui/templates/shell.ts) y [Desk](../../frontend/taskflow-web/src/app/features/tasks/presentation/pages/desk.ts) | Distribuir el escritorio, ocupar el panel de detalle y gestionar el foco del teclado. |
| Estado | [DeskFacade](../../frontend/taskflow-web/src/app/features/tasks/state/desk-facade.ts) y [TaskStore](../../frontend/taskflow-web/src/app/features/tasks/state/task-store.ts) | Coordinar filtros, cambios en vivo, selección, acceso y recargas. |
| Aplicación y modelo de lectura | [TaskReader](../../frontend/taskflow-web/src/app/features/tasks/application/tasks.ts) y [assignment](../../frontend/taskflow-web/src/app/features/tasks/domain/assignment.ts) | Expresar las consultas y consumir las capacidades que comunica la API. |
| Adaptadores | [HttpTasks](../../frontend/taskflow-web/src/app/features/tasks/infrastructure/http-tasks.ts) y [ApiClient](../../frontend/taskflow-web/src/app/core/http/api-client.ts) | Traducir las operaciones a HTTP, propagar cancelaciones, invalidar lecturas y traducir errores. |

La [guía de Angular](../../frontend/taskflow-web/ARQUITECTURA.md) explica cómo navegar por los paquetes. Las [pruebas de capas](../../frontend/taskflow-web/checks/layers.test.mjs) detectan ciclos, importaciones invertidas y llamadas directas al transporte desde los componentes. Autenticación y cuenta conservan el tratamiento específico de sus credenciales y errores de sesión.

### Menos trabajo al dibujar

Una etiqueta llamada *Web* puede ser azul para una persona y roja para otra. Buscar únicamente por nombre mezcla colores. Recorrer el catálogo entero por cada etiqueta de cada fila también multiplica el trabajo. [LabelIndex](../../frontend/taskflow-web/src/app/features/labels/domain/label.ts) agrupa por propietario y después por nombre. [LabelCatalog](../../frontend/taskflow-web/src/app/features/labels/state/label-catalog.ts) calcula el índice cuando cambia el catálogo. Tablero, lista, detalle y editor comparten el resultado. El tablero también consume el índice de proyectos de la página.

En el [ensayo con 1.000 etiquetas](../../frontend/taskflow-web/src/app/features/tasks/presentation/molecules/organization-fields.spec.ts) se pasó de montar 1.000 opciones a un máximo de 20 sugerencias visibles. Escribir el nombre de la última localiza esa etiqueta. Los nombres escritos a mano siguen admitidos. Las señales calculadas de Angular [conservan el resultado hasta que cambian sus dependencias](https://angular.dev/guide/signals) y [web.dev explica el coste de los árboles DOM grandes](https://web.dev/articles/dom-size-and-interactivity). El límite de 20 es una decisión local de interfaz.

### Cuando las respuestas llegan en otro orden

1. El listado empieza a descargar la versión 1 de una tarea. El detalle devuelve la versión 2 y señala que ahora es de solo lectura.
2. La versión 1 llega tarde. [reconcileTask](../../frontend/taskflow-web/src/app/features/tasks/domain/assignment.ts) mantiene los datos más recientes y respeta la restricción de edición. La versión de la tarea por sí sola no expresa un cambio de permisos.
3. Si el catálogo confirma que se perdió el proyecto, la vista retira su contenido y cierra la edición afectada. Un lote pendiente o una fila duplicada al pulsar **Mostrar más** no debe reabrir el editor.
4. En recordatorios, un 403 o 404 retira el contenido que ya no está disponible. Un 503 permite conservar temporalmente la última lectura y mostrar el error. El servidor sigue comprobando la autorización para cada operación.

Las [pruebas de sincronización](../../frontend/taskflow-web/src/app/features/tasks/presentation/pages/desk-live.spec.ts) también verifican que una actualización compatible conserve el borrador y el foco.


## 2. Los límites de la arquitectura hexagonal

### Crear y actualizar una tarea son operaciones diferentes

La interfaz [TaskWriter](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/port/output/TaskWriter.kt) expone una creación explícita. Antes, una inserción que chocaba con el identificador de una tarea en versión 1 podía actualizarla por la vía de guardado. La [prueba con PostgreSQL](../../backend/taskflow-api/src/test/kotlin/com/danidev/taskflow/task/integration/PostgresTaskTest.kt) fuerza la colisión y comprueba que la fila original siga intacta.

| Solicitud | Qué ocurre en [JdbcTaskRepository](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/JdbcTaskRepository.kt) |
| --- | --- |
| Crear | El adaptador reserva la clave de idempotencia cuando llega una y ejecuta un `INSERT` para la entidad. Una colisión de identidad no puede editar una tarea existente. |
| Repetir un alta | La misma clave, actor y contenido pueden devolver el identificador ya creado si la tarea sigue visible. Cambiar el contenido con esa clave da conflicto. |
| Editar | Se bloquea la tarea visible, se comprueba el permiso y se aplica el cambio en una transacción. La escritura contrasta identificador, propietario, estado activo y versión. |
| Completar una serie | Se actualiza la tarea, se inserta la siguiente ocurrencia cuando corresponde y se guarda el evento en la bandeja de salida dentro de la misma transacción. |

El propietario de una tarea compartida y la persona que la edita pueden ser distintos. La API comprueba al actor con [TaskPermissions](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/TaskPermissions.kt) y conserva el propietario de la entidad. La validación de permisos no depende de que Angular oculte un botón.

El repositorio de pruebas ahora conserva la versión y el día de referencia de una recurrencia mensual. Una serie que empieza el 31 de enero de 2028 pasa por el 29 de febrero y recupera el 31 en marzo. Sin el ancla original, el doble de pruebas podía producir un 29 de marzo. Véase [la regresión de reconstrucción](../../backend/taskflow-api/src/test/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/InMemoryTaskRepositoryTest.kt).

### Entrega y confirmación de notificaciones

[DispatchReminders](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/DispatchReminders.kt) decide cuándo detenerse, aplazar por falta de autorización o respetar el retiro del permiso. [JdbcDeliveryQueue](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/infrastructure/adapter/output/persistence/JdbcDeliveryQueue.kt) aplica la decisión con el token y el reloj de la base. La reserva, la autorización remota y el envío son pasos separados. La llamada al correo ocurre con los bloqueos de la reserva ya liberados.

Se comparan dos candidatos, la entrega pendiente más antigua que se puede intentar y la reserva vencida más antigua. Cada rama elige una fila disponible y la sentencia reserva una sola. [PostgreSQL explica el uso de `SKIP LOCKED` para varios consumidores](https://www.postgresql.org/docs/17/sql-select.html). La técnica admite una vista incompleta de elementos bloqueados y queda acotada a la cola.

Los publicadores de [eventos](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/PublishTaskEvents.kt) y [recibos](../../backend/taskflow-notifications/src/main/kotlin/com/danidev/taskflow/notification/application/PublishReceipts.kt) usan [una política de espera común](../../backend/transport/kotlin/com/danidev/taskflow/shared/application/OutboxBackoff.kt). Los máximos sucesivos son 5, 30, 120 y 600 segundos. El identificador aleatorio de la reserva dispersa los reintentos entre el 90 % y el 100 % de cada máximo. Por ejemplo, el primer reintento queda entre 4,5 y 5 segundos. Cada flujo conserva su política de terminación.

- **Eventos de la API.** El quinto fallo se registra para revisión.
- **Recibos.** Los fallos transitorios mantienen el recibo pendiente, con un máximo de diez minutos entre intentos. Este flujo puede seguir reintentando sin límite de intentos. Hay que vigilar la antigüedad de la cola y corregir una indisponibilidad prolongada.
- **Correo.** Un resultado incierto queda para conciliación. Reintentar un recibo ya registrado no implica volver a enviar el mensaje. Los límites de envío se detallan en [la guía SMTP](../operations/notificaciones-smtp.md).

Estas decisiones siguen la recomendación de [Google SRE](https://sre.google/sre-book/addressing-cascading-failures/) y [AWS](https://docs.aws.amazon.com/wellarchitected/latest/framework/rel05-bp03.html) de espaciar los reintentos y evitar ráfagas coordinadas. Los intervalos y la política de conservar recibos pendientes son decisiones de TaskFlow.


## 3. Cómo se optimizaron las consultas

El objetivo fue preguntar cuánto trabajo hace la base para devolver el mismo conjunto ordenado y autorizado. Las referencias siguientes describen prácticas publicadas. Los tiempos de las tablas proceden de TaskFlow.

| Fuente | Aplicación en este proyecto |
| --- | --- |
| [Google Cloud SQL y Query Insights](https://docs.cloud.google.com/sql/docs/postgres/using-query-insights) | Separar la frecuencia y el coste de cada consulta. En local se midieron las rutas HTTP y los planes con herramientas de PostgreSQL. |
| [GitHub Engineering](https://github.blog/engineering/engineering-principles/how-we-improved-availability-through-iterative-simplification/) | Comparar resultados y coste de candidatos. Los permisos se resuelven dentro de la consulta y se evita un viaje de red por elemento. |
| [GitLab y la paginación por posición](https://docs.gitlab.com/development/database/keyset_pagination/) | Comprobar inicio y continuación de la página con orden estable, datos repetidos y cambios de membresía. |
| [PostgreSQL 17 y EXPLAIN](https://www.postgresql.org/docs/17/using-explain.html) | Revisar las filas que pasan por cada nodo, las repeticiones, los bloques visitados y el coste de ordenar. |
| [AWS y operaciones idempotentes](https://docs.aws.amazon.com/wellarchitected/latest/framework/rel04-bp04.html) | Separar la clave de una petición del identificador de la entidad y verificar reintentos tras interrupciones. |

### Proyectos, etiquetas y contadores

- [Proyectos](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/organization/JdbcProjects.kt) calcula el total y las completadas de cada proyecto visible con una subconsulta `LATERAL`. La respuesta mantiene los proyectos vacíos. El adaptador envía una única consulta a PostgreSQL. El motor puede hacer una búsqueda por cada proyecto dentro de ese plan.
- [Etiquetas](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/organization/JdbcTagCatalog.kt) lee directamente las del titular y busca las de otros propietarios solo entre las tareas compartidas activas que contienen etiquetas. Se eliminan duplicados por propietario y nombre. [V19](../../backend/taskflow-api/src/main/resources/db/migration/V19__shared_tag_lookup.sql) añade un [índice parcial](https://www.postgresql.org/docs/17/indexes-partial.html) por proyecto. El arreglo de etiquetas queda fuera del índice para evitar entradas grandes.
- [Contadores](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/DashboardSql.kt) separa los dos caminos de visibilidad cuando bastan columnas indexadas. Se excluye al dueño de la rama compartida y se suman los resultados parciales. Una tarea personal sin proyecto solo requiere la rama propia. Las [lecturas que usan únicamente el índice](https://www.postgresql.org/docs/17/indexes-index-only-scans.html) dependen de la visibilidad de las páginas en cada instalación.
- [Counters.fromTotals](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/Dashboard.kt) conserva la definición de *Hoy* en la aplicación. Con 10 pendientes, 3 próximas y 2 completadas que vencían hoy, el escritorio muestra `10 − 3 + 2 = 9`. El total incluye las pendientes vencidas y sin fecha. Un cálculo independiente en el [ensayo de carga](../../infrastructure/dev/dashboard-load.mjs) clasifica las tareas de una en una y verifica cada contador devuelto.

Para texto, categoría y etiqueta hay que consultar campos fuera de los índices de totales. Se mantiene una sola relación de tareas, con una condición por propietario o pertenencia a proyecto. En el ensayo, PostgreSQL pudo combinar dos índices mediante `BitmapOr` antes de visitar las filas. Así se evita contar dos veces la misma fila y se reduce el trabajo en la tabla. La prueba con 1.000 membresías adicionales mostró que explicitar `project_id IS NOT NULL` ayudó a elegir el índice parcial. El plan concreto depende de los datos y de las estadísticas.

### Historial con actividad intercalada

Con historiales ordenados por identificador descendente, un alta entre la primera y la segunda página puede mover las posiciones. Si se recibieron `105, 104, 103` y otra persona genera el evento `106`, pedir la página siguiente con desplazamiento 3 devolvería `103` otra vez.

```http
GET /api/activity?size=3
GET /api/activity?size=3&beforeId=103
```

[ActivityHistory](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/organization/activity/ActivityHistory.kt) pide un registro adicional para calcular `hasMore` y entrega `nextBeforeId` como texto cuando queda otra página. [ActivityStore](../../frontend/taskflow-web/src/app/features/activity/state/activity-store.ts) lo conserva sin convertirlo a número. Sigue admitiendo una respuesta anterior que solo ofrece paginación numérica. La API rechaza un `beforeId` no positivo o combinado con una página distinta de cero.

[JdbcActivity](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/organization/JdbcActivity.kt) limita los candidatos del propietario y de cada proyecto compartido, comprueba la pertenencia actual de la tarea y solo entonces añade los nombres de la página. Cada petición vuelve a validar la visibilidad. El cursor fija la posición y los permisos vigentes determinan qué resultados pueden entrar. El historial sigue siendo una vista de datos vivos.

### Comparación directa de SQL

PostgreSQL 17 en un contenedor desechable, con cuatro cuentas, 100.000 tareas y 100.020 eventos. Los escenarios de cola usan 100.000 entregas en otra base. Se recogió la mediana de diez ejecuciones alternando el orden de las variantes con `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)`, estadísticas actualizadas y JIT desactivado. Cada prueba de reserva se revirtió. Los bloques suman accesos a memoria compartida y lecturas, por lo que pueden incluir visitas repetidas al mismo bloque. Los milisegundos corresponden a la ejecución en la base.

| Operación | Antes, ms | Después, ms | Bloques antes | Bloques después |
| --- | ---: | ---: | ---: | ---: |
| Listar proyectos | 30,772 | 1,951 | 2.768 | 68 |
| Listar etiquetas | 15,027 | 3,684 | 2.767 | 1.554 |
| Contadores sin filtros | 20,899 | 6,406 | 65 | 65 |
| Contadores con etiqueta | 25,874 | 12,298 | 5.568 | 2.828 |
| Contadores con texto frecuente | 19,641 | 15,416 | 5.603 | 2.828 |
| Contadores con texto poco frecuente | 0,258 | 0,203 | 75 | 38 |
| Contadores con categoría | 17,551 | 13,755 | 5.603 | 2.828 |
| Contadores de texto en cuenta vacía | 0,046 | 0,053 | 3 | 3 |
| Historial de un identificador sin actividad | 46,952 | 0,075 | 52.107 | 4 |
| Historial con un solo evento | 45,421 | 0,107 | 52.108 | 7 |
| Historial activo, primera página | 0,172 | 0,463 | 81 | 306 |
| Historial tras 15.000 filas, desplazamiento en ambos | 36,076 | 22,390 | 32.889 | 4.193 |
| Historial en esa misma posición, ahora con cursor | 38,433 | 0,457 | 32.889 | 294 |
| Reservar entre 20.000 entregas listas | 7,865 | 0,271 | 590 | 29 |
| Reservar con 500 reservas vencidas en el conjunto | 8,395 | 0,403 | 648 | 43 |

Para comparar contadores se incluye la proyección que produce las mismas columnas finales. Las comparaciones de datos usan `EXCEPT ALL` en los dos sentidos para detectar diferencias de contenido y multiplicidad. Las pruebas de integración y carga verifican también el orden, la visibilidad y los identificadores. En el historial se midieron dos controles independientes para la misma posición profunda.

**Coste observado.** Para un usuario muy activo, la primera página de historial pasó de 0,172 a 0,463 ms. El plan nuevo consulta varios índices aun cuando los eventos más recientes ya serían visibles. Se mantuvo por la reducción del trabajo en cuentas vacías, historiales escasos y páginas profundas. En instalaciones con muchas membresías conviene volver a medir ambos extremos.

**Alternativas descartadas.** Agrupar primero por fecha tenía peor comportamiento con fechas muy dispersas. Recorrer una vez el catálogo a partir de cada etiqueta empeoró al añadir etiquetas sin uso. En páginas con texto corto, combinar todo antes de ordenar aceleró una búsqueda vacía, pero en otra con coincidencias frecuentes se pasó de 0,21 a 26,16 ms. Las páginas conservan la búsqueda ordenada y limitada por origen.


## 4. La prueba de un millón de tareas

Se crearon cuatro cuentas sintéticas y ocho membresías. El [generador de tareas](../../infrastructure/dev/dashboard-fixture.sql) mezcla propietarios, proyectos, tareas sin proyecto, fechas repetidas, papelera y distintos niveles de acceso. Los identificadores que debe ver cada cuenta se calculan en JavaScript desde los datos de entrada. Esto permite detectar una respuesta que haya omitido tareas, mezclado usuarios o cambiado el orden.

Se hicieron 384 lecturas con 4 clientes y 432 lecturas con 12 clientes, después de calentar las rutas. Cada fila resume 32 y 36 peticiones, respectivamente. Las cifras son milisegundos de respuesta local.

| Ruta | Mediana con 4 | p95 con 4 | p95 con 12 |
| --- | ---: | ---: | ---: |
| Primera página de tareas | 14,46 | 19,84 | 43,29 |
| Proyectos | 41,36 | 56,54 | 97,37 |
| Etiquetas | 84,45 | 115,51 | 206,80 |
| Contadores de la barra lateral | 101,65 | 116,15 | 229,44 |
| Mes del calendario | 41,39 | 75,68 | 129,75 |
| Primera página de historial | 13,40 | 18,68 | 45,83 |
| Página siguiente de historial | 13,31 | 20,07 | 42,45 |
| Página profunda de tareas con cursor | 12,68 | 18,29 | 40,67 |

En otra serie se pidió exactamente el mismo conjunto de tareas tras 199.980 posiciones. Cada modalidad tuvo 20 peticiones. El p95 fue de **590,94 ms con desplazamiento** y **9,85 ms con cursor**. El cursor para tareas ya existía. La revisión añade la opción de continuar por posición al historial. El ensayo también realizó 40 altas con p95 de 13,45 ms.

### Qué sigue siendo costoso

La búsqueda de una letra ausente obligó a examinar muchas filas. Alcanzó 530,67 ms de p95 en esta muestra. Conviene mantener el retardo de escritura, la cancelación de sugerencias y las pruebas con términos breves. El índice por trigramas aporta poco para una sola letra.

La prueba adicional de contadores compara dos ejecuciones del laboratorio de un millón de tareas, una justo antes del cambio de SQL filtrado y otra después. Cada ruta recibió 24 peticiones en cada ejecución, con cuatro clientes. La palabra *Informe* figura en todos los títulos y *Zafiro* solo en algunas descripciones.

| Filtro de contadores | Mediana previa | Mediana final | p95 previo | p95 final |
| --- | ---: | ---: | ---: | ---: |
| Informe | 341,63 ms | 197,50 ms | 955,14 ms | 568,76 ms |
| Zafiro | 10,75 ms | 8,14 ms | 18,27 ms | 28,31 ms |

La mediana de *Zafiro* mejoró, pero su p95 empeoró. Con solo 24 observaciones, ese percentil describe la segunda respuesta más lenta de la serie. Para atribuir un cambio al plan, consulta también las medianas y los bloques de la sección anterior. El escritorio evita pedir estos contadores de texto al escribir, porque los totales laterales se calculan por día, proyecto y etiqueta.

**Cómo interpretar el percentil 95.** Se ordenan las duraciones de las peticiones y se toma la que deja al menos el 95 % de la muestra por debajo o en ese valor. Los tiempos incluyen el recorrido por HTTP en el equipo de pruebas. El coste de red pública y la carga real de una instalación pueden cambiarlos.

### Migración

El [ensayo de actualización](../../infrastructure/dev/dashboard-upgrade.mjs) recorrió V16 → V17 → V18 → V19. Antes y después coincidieron el millón de tareas, la suma de versiones de 1.000.000, los 1.000.020 eventos y las ocho membresías. También se comprobó el texto de búsqueda generado. La comparación de cantidades se complementa con los casos de lectura por actor.

Flyway registró 20.546 ms en V17, 28 ms en V18 y **146 ms en V19**. El arranque completo de la API, incluidas las tres migraciones, tardó 28,668 segundos. El índice `tasks_project_with_tags` ocupó 496 KiB y PostgreSQL registró 72 usos del índice en el ensayo. Tras la migración se ejecutó `VACUUM (ANALYZE)` en la tabla de prueba. La actividad de escritura posterior afecta a la visibilidad de sus páginas.

Para una instalación existente consulta [la guía de despliegue](../operations/despliegue-reversion.md#antes-de-actualizar-a-v19). V19 añade un índice con `CREATE INDEX` normal. [PostgreSQL bloquea escrituras durante su construcción](https://www.postgresql.org/docs/17/sql-createindex.html). Conviene reservar una ventana de mantenimiento. Una duración observada en el laboratorio no predice la de otra máquina.

## 5. Reutilización e infraestructura

Se compararon secuencias de al menos ocho líneas significativas y 230 caracteres de código, configuración y migraciones. Se normalizó el espacio y se omitieron líneas vacías, comentarios simples, importaciones y signos de cierre. Se excluyeron los conjuntos de pruebas y los documentos de esta comparación. Las coincidencias candidatas pasaron de 11 a 9. Este recuento ayuda a localizar bloques para revisar, no mide un porcentaje de calidad.

| Hallazgo | Decisión |
| --- | --- |
| Configuración de SMTP y del transporte repetida entre la API y Notificaciones | Compartir [la configuración base](../../backend/transport/resources/taskflow-transport.yaml) por el classpath de ambos JAR. Los destinos, las credenciales y las bases siguen separados. |
| Normalización de etiquetas en plan y catálogo | Aplicar una función del [dominio](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/domain/Plan.kt) y mantener el error que corresponde a cada operación. |
| Peticiones HTTP, errores y cancelación repetidos en Angular | Compartir el cliente y mantener en cada adaptador sus rutas y errores específicos. La cancelación de la paleta es independiente de la lista principal. |
| Cinco coincidencias entre migraciones históricas | Conservar el historial y las sumas de verificación de Flyway. Los cambios de esquema se agregan en una versión nueva. |
| Tres coincidencias entre trabajos de CI | Mantener visibles las versiones y la configuración local de cada trabajo. Las plataformas, las cachés y los artefactos difieren. |
| Una coincidencia entre representaciones de eventos | Conservar el límite entre productor y consumidor. Los [contratos de eventos](contratos-recordatorios.md) permiten comprobar compatibilidad sin que un servicio importe las clases del otro. |

Las licencias y los lanzadores de Gradle repetidos se revisaron aparte. Se conservan por la distribución de los proyectos y la compatibilidad de los comandos locales.

### Verificaciones

| Área | Resultado de la revisión |
| --- | --- |
| Backend | 347 pruebas de la API y 106 de Notificaciones. Cobertura de líneas de JaCoCo de 98,38 % y 98,19 %, respectivamente. Sin pruebas omitidas en estos reportes. |
| Angular | 155 pruebas, 130 comprobaciones de capas y 6 de carga diferida y PWA. Pasaron lint, tipos y compilación de producción. |
| Navegador | 78 escenarios de Playwright, con pruebas de accesibilidad, teclado, pantallas estrechas y escritorio. Dos recorridos adicionales con cuentas reales del laboratorio verificaron invitación, permisos durante una edición y entrega privada de correo. |
| Entorno y operaciones | 14 pruebas del entorno. De 129 comprobaciones de operaciones, 109 pasaron en Windows y 20 requerían Linux. En un contenedor Linux aislado pasaron las 27 de los tres archivos que incluyen esas 20. |
| Imágenes | Se construyeron las dos imágenes de Java y la imagen de distribución de Angular con Nginx. Se cotejaron los JAR con sus copias locales, el usuario de ejecución, la ruta directa al calendario y las cabeceras de caché. |
| Vista de producción | Login, escritorio y detalle con API simulada en Chromium a 1440 × 900, 390 × 844 y 320 × 568. Sin desbordamiento horizontal ni desplazamiento adicional del documento en esas nueve combinaciones. |
| Cambios en vivo | Las 12 conexiones recuperaron su estado después del corte. Se comprobó la retirada de acceso al detalle y el aislamiento de avisos. |
| Recuperación | Traslado de V12 y recuperación de API, RabbitMQ, SMTP y recibos. Se observaron dos publicaciones de prueba y un recordatorio recibido. |
| Dos trabajadores | 220 eventos, 20 cancelaciones, 50 sin permiso, 130 destinatarios distintos y ningún duplicado en el ensayo con demora de cinco segundos. El p95 entre vencimiento y aceptación SMTP local fue de 14,176 s. |
| Copias | En el laboratorio local, `pg_dump` y `pg_restore` en dos bases nuevas conservaron las 100.000 tareas, las 100.020 actividades, los índices de búsqueda y etiquetas, los disparadores y las 100.000 entregas en sus estados correspondientes. |

En Windows, [StackTools.ps1](../../infrastructure/ops/StackTools.ps1) dependía de la página de códigos de la consola para enviar el guion de carga. Se reprodujo un fallo de k6 al leer la palabra *válida* con IBM850. Se especificó [UTF-8 para la entrada del proceso](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.processstartinfo.standardinputencoding) y se añadió una [prueba de regresión que compara los bytes](../../infrastructure/ops/stack-tools.test.mjs). Se ejecuta en el [trabajo de Windows](../../.github/workflows/taskflow.yml) sin usar Docker. La corrección se aplica también a los archivos SQL enviados por esa vía.

El [ensayo HTTPS](../../infrastructure/ops/Test-Load.ps1) con 10.000 tareas sintéticas, cinco usuarios virtuales y 20 segundos de carga registró **925 comprobaciones correctas de 925**, cero errores HTTP, mediana de 5,54 ms y p95 de 11,06 ms. El [guion de k6](../../infrastructure/ops/load/dashboard.js) alterna cinco consultas y comprueba el contenido de cada respuesta. Esta carga se ejecuta en un entorno diferente al ensayo de un millón de tareas.

El ensayo de copia en PostgreSQL comprueba esquema y datos. Los recorridos de publicación, reversión y restauración completa del servidor (`test:release` y `test:restore`) requieren Linux y acceso a su motor de Docker. Quedan fuera de la verificación de este equipo Windows. Ninguna prueba aplicó migraciones en desarrollo o producción.


## 6. Cómo repetirlo en PowerShell

Usa PowerShell 7.2 o superior, Node 24 o superior, JDK 21, Docker Desktop con contenedores Linux y Chrome. Sigue la [preparación del repositorio](../../README.md) si todavía faltan dependencias. Desde la raíz, ejecuta primero la verificación ordinaria.

```powershell
Set-Location 'D:\opt\Proyectos\taskflow-monorepo'
npm run check
npm run test:e2e
```

Para revisar una regresión concreta del frontend puedes ejecutar solo los archivos de estado y presentación. Este ejemplo usa la misma configuración de pruebas que el proyecto.

```powershell
npm --prefix frontend/taskflow-web test -- --watch=false --include='**/task-store.spec.ts' --include='**/desk-live.spec.ts' --include='**/organization-fields.spec.ts'
```

Las pruebas siguientes crean su propia instalación temporal. Para comparar tiempos, ejecútalas de una en una y evita construir imágenes durante la medición.

```powershell
npm run test:dashboard-load -- 100000 --upgrade
npm run test:dashboard-load -- 1000000 --upgrade
npm run test:live
npm run test:recovery
npm run test:delivery-load -- 5000
.\infrastructure\ops\Test-Load.ps1
```

Busca `TASKFLOW_DASHBOARD` al final de la carga. `normal` y `burst` muestran las distribuciones por ruta, `control` y `cursor` comparan la misma posición, `filtered` reúne búsquedas adicionales y `migration` informa de los conteos y tiempos de Flyway. La comparación histórica de SQL de la sección 3 procede de planes tomados durante la auditoría. El comando mide las rutas de la versión que se tenga instalada.

Para aprender a leer el plan en un laboratorio con datos de prueba, sustituye el identificador del ejemplo por uno de ese laboratorio. El nombre del índice, las visitas a la tabla y las filas que realmente se leyeron permiten explicar diferencias entre ejecuciones.

```sql
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT count(*) AS total,
       count(*) FILTER (WHERE status = 'COMPLETED') AS completed
FROM tasks
WHERE project_id = '00000000-0000-0000-0000-000000000001'::uuid
  AND deleted_at IS NULL;
```

Esta consulta ilustra la rama de recuento de un proyecto. Para comprobar la visibilidad entre usuarios usa los casos de integración de la API. `EXPLAIN ANALYZE` ejecuta la sentencia. Las mediciones sobre reservas de la cola se hicieron exclusivamente con filas sintéticas y reversión de la transacción.

## 7. Qué vigilar al crecer

1. **Selectividad del texto.** Registra por separado búsquedas frecuentes, términos cortos y búsquedas raras. Conserva métricas agregadas sin copiar títulos, búsquedas privadas, correos ni credenciales a los registros.
2. **Número de proyectos visibles.** Repite las pruebas con cuentas de muchos proyectos compartidos. Observa los bloques visitados y el coste de cada rama del historial. Un plan con menos bloques puede seguir tardando más en otro reparto de datos.
3. **Entregas.** Vigila la edad de los recibos pendientes y concilia estados inciertos antes de reenviar. Un ensayo sin duplicados describe esa ejecución concreta y no garantiza entrega única ante cualquier fallo.
4. **Validación antes de publicar.** En el servidor Linux de pruebas, ensaya restauración y reversión con la versión exacta de las imágenes y una copia representativa de ambas bases. Consulta [copias y recuperación](../operations/copias-recuperacion.md) y [despliegue y reversión](../operations/despliegue-reversion.md).
