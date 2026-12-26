# Bloque F · Rendimiento del tablero

**Con un millón de tareas y doce clientes, el p95 de la página profunda pasó de 1.668,3 a 71,1 ms.** En la misma mezcla de lecturas, el servidor local pasó de 17,4 a 173,3 solicitudes por segundo. Al preparar la base desde cero, escribir e indexar el millón de filas tomó más tiempo. Consulta [la comparación](#resultados) y [las series individuales](mediciones-bloque-f.csv).

El ensayo `--upgrade` comprueba también V18 del [bloque G](bloque-g.md) y V19 de la [revisión integral](architecture/revision-integral.md). Muestra la duración de cada migración por separado. Los resultados de esta página corresponden al bloque F con V17.

## Qué queremos comprobar

Una persona puede tener tareas privadas y participar en proyectos de otras cuentas. Queremos que pueda buscar y seguir leyendo sin descargar su colección completa, incluso si se insertan tareas nuevas entre dos páginas. El servidor debe volver a comprobar los permisos al leer cada lote.

La referencia es `806ce34`. El ensayo histórico de k6 con 10.000 tareas de una cuenta sigue siendo útil como prueba rápida. Para este bloque medimos también 100.000 y 1.000.000 de tareas en un proyecto local desechable. Cada sesión se registra e inicia sesión con la API real. La carga mezcla prioridades, fechas de vencimiento, búsquedas frecuentes y poco frecuentes, contadores, calendario y páginas profundas.

## Criterios

- Comparar la misma página por ID, orden y permiso de edición. Una tarea visible por dos vías solo puede aparecer una vez.
- Conservar el uso de `page` y `size` y la búsqueda literal en título, descripción, categoría y etiquetas.
- Medir cada operación por separado, sin incluir el arranque ni la preparación de los datos. Contabilizar también el espacio adicional y el coste de escribir.
- Verificar el cambio sobre un esquema previo, el arranque limpio, las copias y el acceso desde Angular en un navegador real.

## Cómo continúa una lista

La primera lectura de Angular pide `GET /api/tasks/page?size=30&priority=HIGH`. Si hay más filas, la respuesta trae `items`, `hasMore=true` y `nextCursor`. **Mostrar más** transmite ese valor codificado en `cursor` junto con el mismo tamaño y los mismos filtros. La última página indica `hasMore=false`.

- La API consulta una fila extra para saber si queda otra página. El cursor apunta a la última tarea mostrada. Ordena por creación descendente con la precisión de PostgreSQL y después por UUID ascendente. En la vista de próximas tareas antepone la fecha de vencimiento ascendente.
- El cursor está firmado con HMAC-SHA256 usando una clave derivada para este uso. La firma cubre cuenta, papelera y filtros, incluido el tamaño. El contenido de búsqueda queda fuera del valor transmitido. La firma acredita integridad y no concede acceso. La consulta comprueba las membresías actuales en cada lectura.
- Un cursor alterado, una cuenta distinta, el cambio de filtros o `page>0` junto con `cursor` producen HTTP 400. Rotar la clave de firma invalida las posiciones anteriores. Angular conserva las filas ya mostradas y permite reintentar por número. Ante una caída de red conserva el cursor para el siguiente intento.
- Un cliente puede pedir `page` sin `cursor` e incluso continuar después con el cursor recibido. El coste de saltar directamente a una página por número sigue creciendo con la cantidad de filas anteriores.

Una inserción más reciente deja de desplazar las páginas pendientes. Las páginas no forman una instantánea de toda la colección. Cambiar la fecha de una tarea puede moverla de un lado a otro de la posición. Para ver los cambios anteriores a la posición actual hay que volver a cargar la lista.

## Qué hace PostgreSQL

[DashboardSql](../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/DashboardSql.kt) construye dos consultas con los mismos filtros y parámetros. Una selecciona las tareas propias. La otra comprueba las membresías, excluye las tareas del propio usuario y lee cada proyecto mediante `LATERAL`. Al no solaparse las dos ramas, `UNION ALL` conserva una sola copia de cada tarea. En la vista sin proyecto solo se necesita la primera rama.

Cada rama limita los candidatos antes de mezclar las listas. Al continuar con un cursor, PostgreSQL puede empezar por la fecha indicada. Dentro de la misma fecha, el UUID determina el orden. La consulta recupera los textos, etiquetas y demás campos de las tareas que quedaron en la página final. El listado original `GET /api/tasks` también usa esta ruta de lectura. Los contadores y el calendario aplican la misma visibilidad sin limitar las filas.

La búsqueda conserva las coincidencias literales en título, descripción, categoría y etiquetas, incluidos los separadores y valores ausentes. La columna calculada `search_document` contiene ese texto en minúsculas. PostgreSQL lo mantiene incluso al renombrar una etiqueta. Con tres letras o cifras consecutivas se puede aprovechar `pg_trgm` y un índice GIN. El adaptador escapa `%`, `_` y `!` para que el texto del usuario no se interprete como patrón. Para términos sin trigramas completos usa `strpos`. Una búsqueda de una letra sin coincidencias todavía puede recorrer las tareas visibles.

| Operación | Índices aprovechados |
| --- | --- |
| Primer lote, prioridad y continuación | `tasks_owner_order`, `tasks_by_project` y `tasks_active_priority` ya existían. |
| Próximas tareas pendientes | `tasks_pending_schedule` para la cuenta y el nuevo `tasks_project_pending_schedule` para las membresías. |
| Texto con pocas coincidencias | El nuevo `tasks_search_document` permite encontrar candidatos sin reconstruir el documento en cada lectura. |
| Totales y calendario | `task_schedule` y los nuevos `tasks_owner_counts` y `tasks_project_counts` contienen los campos necesarios para las consultas habituales. |

El plan depende de la distribución de valores y de las estadísticas. En el primer ensayo con un millón de tareas, separar las lecturas y paginar por posición mejoró la lista, pero el p95 de los contadores con doce clientes empeoró de 860 a 1.106 ms. Esa regresión motivó medir los índices de totales por separado. Los resultados de la versión completa aparecen en la comparación final.

## Actualizar la API

1. Verifica que PostgreSQL disponga de `pg_trgm`. Está incluido en la imagen `postgres:17-bookworm`. En una base V16 ya inicializada, un administrador puede crear la extensión en `public` si el rol de migración carece de ese permiso. En una instalación o restauración nueva, deja vacía la base de destino. El rol que migra o restaura debe poder crear la extensión durante la operación.
2. Para una instalación con datos, prepara una [copia verificada de las dos bases](operations/copias-recuperacion.md) y reserva una ventana sin lecturas ni escrituras. Flyway reescribe la tabla para calcular el texto de búsqueda y construye los índices de [V17](../backend/taskflow-api/src/main/resources/db/migration/V17__dashboard_indexes.sql) en una transacción. Debe haber espacio temporal para las estructuras antiguas, las nuevas y el registro de transacciones. El [despliegue](../infrastructure/ops/release/docker.mjs) espera 180 segundos por el arranque del conjunto. Ensaya el corte primero con una copia representativa. La migración mantiene intactas las filas, sus versiones y el historial de actividad.
3. Una vez confirmada la migración, puedes ejecutar `VACUUM (ANALYZE) tasks` fuera de cualquier transacción. El ensayo hace esto para que el mapa de visibilidad permita contar desde los índices. Antes del primer mantenimiento, PostgreSQL puede necesitar leer más filas de la tabla.
4. Comprueba el arranque, las búsquedas con permisos distintos, los contadores y una segunda página. Notificaciones conserva su esquema V4. Al cambiar el historial de Flyway, el [procedimiento de reversión](operations/despliegue-reversion.md) exige recuperar la pareja compatible si hay que volver a V16.

## Resultados

Ensayo local del 25 de diciembre de 2026 con cuatro CPU virtuales, Node.js 24, JDK 21 y PostgreSQL 17. Las columnas muestran **antes → bloque F** en milisegundos. En cada ejecución se ordenaron los tiempos de una operación y se tomó el valor de la posición del 95 % redondeada hacia arriba. Se presenta la mediana de los tres p95 por versión y volumen.

| Operación | 100.000 · 4 clientes | 100.000 · 12 clientes | 1 millón · 4 clientes | 1 millón · 12 clientes |
| --- | ---: | ---: | ---: | ---: |
| Primera página | 56,4 → 16,5 | 140,1 → 33,0 | 304,8 → 31,9 | 1.196,6 → 63,0 |
| Prioridad alta | 43,9 → 17,8 | 131,1 → 34,2 | 228,9 → 32,2 | 861,2 → 59,2 |
| Próximas tareas | 48,2 → 19,5 | 130,4 → 41,0 | 259,7 → 30,2 | 817,9 → 60,2 |
| Búsqueda frecuente | 72,9 → 34,3 | 195,1 → 33,4 | 544,4 → 37,5 | 1.873,6 → 58,8 |
| Búsqueda selectiva | 61,2 → 23,4 | 163,8 → 40,0 | 392,3 → 68,7 | 1.379,9 → 128,0 |
| Contadores | 54,0 → 38,4 | 146,7 → 64,9 | 304,0 → 143,3 | 1.046,5 → 421,1 |
| Calendario | 50,5 → 20,5 | 112,0 → 38,1 | 289,7 → 81,3 | 735,0 → 190,4 |
| Página profunda | 87,6 → 16,4 | 213,6 → 37,6 | 480,0 → 50,2 | 1.668,3 → 71,1 |

En la mezcla de lecturas, el cliente anterior pidió la página profunda por número y el actualizado usó el cursor recibido. Para aislar la estrategia de paginación hicimos otra prueba en la **misma API del bloque F**, con cuatro clientes y 20 lecturas por método. Comprobamos que ambos métodos devolvieran los mismos 30 identificadores en el mismo orden y con el mismo permiso de edición.

| Tareas en la base | Filas anteriores | p95 por número → con cursor |
| ---: | ---: | ---: |
| 100.000 | 19.980 | 44,6 → 10,2 ms |
| 1.000.000 | 199.980 | 394,8 → 9,6 ms |

### Filtros y costo de escritura

La prueba adicional usó cuatro clientes. El término frecuente fue `informe`, presente en todos los títulos. `Zafiro` aparecía en una de cada 997 descripciones. La letra `x` no coincidía con ninguna fila. La página y los totales se miden por separado, porque encontrar las primeras 30 coincidencias y contar todas las filas requieren trabajo distinto.

| Operación | 100.000 · p95 en ms | 1 millón · p95 en ms |
| --- | ---: | ---: |
| Una letra sin resultados | 65,1 → 57,7 | 378,7 → 369,6 |
| Conteo frecuente | 74,7 → 75,0 | 524,2 → 404,4 |
| Conteo selectivo | 61,4 → 21,8 | 433,1 → 65,2 |
| Listado anterior | 65,7 → 23,1 | 299,1 → 21,3 |
| Alta de tarea privada | 16,6 → 15,3 | 13,2 → 14,2 |

Con 100.000 tareas, el conteo frecuente quedó prácticamente igual. Con un millón, sus tres p95 en el bloque F variaron de 290,1 a 699,4 ms. El [CSV](mediciones-bloque-f.csv) incluye los tres ensayos y sus máximos. Conviene repetir esta consulta con los términos y la distribución de proyectos del entorno de destino.

La preparación masiva del millón de tareas en bases vacías pasó de **38,83 → 54,78 segundos**. El tamaño conjunto de los índices de `tasks` pasó de 474,6 → 595,9 MiB. El tiempo de preparación incluye los disparadores de actividad y etiquetas y el mantenimiento inicial de la tabla. Las altas individuales se midieron aparte con 40 solicitudes en cada ejecución.

### Migración sobre datos existentes

En otra instalación cargamos un millón de tareas en V16 con Flyway y reiniciamos la API para aplicar V17. En este ensayo único, la migración tardó 12,46 s y el arranque completo 16,66 s, incluida la migración. La verificación conservó 1.000.000 de tareas con suma de versiones 1.000.000, 1.000.020 entradas de actividad y ocho membresías. El texto de búsqueda coincidió fila a fila con la expresión original y las cuatro sesiones siguieron funcionando.

La tabla pasó de 169,4 a 216,5 MiB. Al reconstruirse, el conjunto de índices pasó de 474,6 a 405,3 MiB. El espacio final depende de cómo se hayan construido y llenado los índices. Al insertar sobre una base vacía los resultados fueron distintos. Prevé también espacio para los archivos temporales y el registro de escritura de PostgreSQL.

### Cómo interpretar los datos

- Las 12 ejecuciones alternaron las dos versiones y los dos tamaños. Verificamos **8.520 solicitudes medidas** sin incluir preparación, calentamiento, el ensayo de migración o las consultas de control de datos.
- Cuatro personas de prueba comparten proyectos con roles de lectura y edición. Los doce clientes representan tres solicitudes concurrentes por cuenta como máximo. Cada cliente espera su respuesta antes de enviar la siguiente.
- En cada ejecución se midieron 32 lecturas por operación con cuatro clientes y 36 con doce. Hubo 24 muestras por filtro adicional y 20 lecturas por número. En el bloque F también hubo 20 lecturas aisladas con cursor. Las tasas del CSV son de la serie completa y se repiten para cada operación que la compone.
- Las tareas son sintéticas y tienen títulos y descripciones cortos. La prueba mide el cliente HTTP y la API hasta leer el JSON en la misma máquina. No incluye el tiempo de renderizado de Angular, la red pública, TLS ni el envío de recordatorios. El navegador y la pila HTTPS se verifican por separado.

## Repetir la prueba

Con Node.js 24, JDK 21 y Docker Compose v2, ejecuta desde la raíz una escala a la vez.

```bash
npm run test:dashboard-load -- 100000
npm run test:dashboard-load -- 1000000
npm run test:dashboard-load -- 1000000 --upgrade
```

Con `--upgrade` la API prepara V16 con Flyway y carga las tareas antes de arrancar con la versión actual. El ensayo compara las filas, la suma de versiones, el historial y las membresías. Comprueba también el texto de búsqueda fila a fila, distingue los tiempos de Flyway y del arranque completo y vuelve a leer con las sesiones existentes.

[El ensayo](../infrastructure/dev/dashboard-load.mjs) inicia una API y servicios locales con claves, puertos y volúmenes desechables. Genera cuatro cuentas mediante registro e inicio de sesión y ejecuta [el conjunto de datos](../infrastructure/dev/dashboard-fixture.sql) en PostgreSQL con los disparadores activos. Al terminar elimina solo ese proyecto. La prueba de k6 con 10.000 tareas de una sola cuenta se mantiene en `infrastructure/ops/Test-Load.ps1`.

El informe final empieza por `TASKFLOW_DASHBOARD`. Incluye duración de la preparación, peticiones por segundo, tiempos por operación en milisegundos, uso y tamaño de los índices. Las muestras se miden desde el cliente local hasta leer el JSON. El informe omite cuentas, credenciales, cursores y contenido de las tareas.

### Comparar con la revisión anterior

Desde un clon con el historial de Git, este ejemplo en Bash extrae la revisión de referencia en una carpeta temporal y le copia solo el ensayo nuevo. Si trabajas con un archivo ZIP sin historial puedes usar el bundle de la entrega para obtener ese clon.

```bash
base=$(mktemp -d)
git archive 806ce34 | tar -x -C "$base"
cp infrastructure/dev/dashboard-{fixture.sql,load.mjs,upgrade.mjs} "$base/infrastructure/dev/"
(
  cd "$base" || exit 1
  npm run build:api &&
  node infrastructure/dev/dashboard-load.mjs 100000 --baseline &&
  node infrastructure/dev/dashboard-load.mjs 1000000 --baseline
)
```

La opción `--baseline` exige el esquema V16 y la respuesta sin cursor. Para comparar, usa el mismo equipo y alterna las dos revisiones sin ejecutar otras pruebas de carga al mismo tiempo. Las verificaciones abortan si la API devuelve una lista, un permiso o un total distinto del esperado.
